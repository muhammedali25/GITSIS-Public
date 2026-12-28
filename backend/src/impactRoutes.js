import { maskVersionSources, sourceAssociationVisible } from './whatIfPublication.js';
// ============================================================================
//  impactRoutes.js — Faz 3 yollari (/api/projects/:pid altinda):
//    GET  /impact/:entityType/:id                  uctan uca etki (JSON | XLSX | DOCX)
//    POST /impact/:entityType/:id/preview          onerilen degisikligin etkisi + supheli onizlemesi (yazmaz)
//    GET  /suspects                                supheli baglar + nedenleri (sayfali)
//    GET  /links/:id/suspect-causes                bir bagin nedenleri
//    POST /suspects/clear                          toplu / kismi temizleme (gerekce + cozum)
//    GET  /spec-documents/:docId/baselines/impact-report   baseline araligi "neye dokunuyor" raporu
//  Sozlesme: denetim/yol-haritasi/12-etki-ve-degisiklik-talebi-api-sozlesmesi.md
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, projectTx, actorOf, audit, auditValue, reasonOf, safeFileName } from './chainCommon.js';
import { userPermissions, permits } from './permissions.js';
import { getModel, componentKeyOf } from './dataModel.js';
import { loadItem, itemOwnersBulk } from './reviewCommon.js';
import {
  computeImpact,
  impactOrigins,
  walkGraph,
  loadRows,
  placements,
  customerClauseOf,
  sentence,
  IMPACT_DIRECTIONS,
  IMPACT_INCLUDE,
  IMPACT_MAX_DEPTH,
  IMPACT_DEFAULT_DEPTH,
} from './impactEngine.js';
import { planSuspect, clearSuspectTx, reviewEnds, CLEAR_RESOLUTIONS, suspectSettings } from './suspectEngine.js';
import { contentFieldsChanged, suspectContentChangedTx } from './versioning.js';
import { TEST_CONTENT_FIELDS } from './testRuns.js';
import { sameValue } from './docBaselineCapture.js';
import { cleanRichText } from './sanitize.js';
import { tadValues } from './tadFields.js';
import { loadDocument } from './specDocuments.js';
import { documentDiff } from './docBaselines.js';
import { buildTablesDocx } from './docxTables.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { recomputeStatusesBulk } from './cascade.js';
import { MARKS, markText } from './markLabels.js';

export const IMPACT_ENTITY_TYPES = ['requirement', 'testcase', 'documentNode', 'glossary'];
const DIR_TR = { origin: 'Başlangıç', up: 'Yukarı', down: 'Aşağı', side: 'Yanal' };
const LEVEL_TR = {
  user: 'Kullanıcı',
  system: 'Sistem',
  subsystem: 'Alt sistem',
  other: 'Diğer',
  test: 'Test',
  glossary: 'Sözlük',
};
const uniq = (a) => [...new Set(a)];

export function parseOpts(q) {
  const direction = q.direction === undefined ? 'both' : String(q.direction);
  if (!IMPACT_DIRECTIONS.includes(direction)) throw bad('direction up | down | both olmalıdır.', 400, 'INVALID_FIELD');
  let depth = IMPACT_DEFAULT_DEPTH;
  if (q.depth !== undefined && q.depth !== '') {
    depth = Number(q.depth);
    if (!Number.isInteger(depth) || depth < 1 || depth > IMPACT_MAX_DEPTH)
      throw bad(`depth 1 ile ${IMPACT_MAX_DEPTH} arasında tam sayı olmalıdır.`, 400, 'INVALID_FIELD');
  }
  const list = (v) =>
    v === undefined || v === null || v === ''
      ? null
      : (Array.isArray(v) ? v : String(v).split(',')).map((x) => String(x).trim()).filter(Boolean);
  const include = list(q.include);
  if (include) {
    const badKey = include.find((k) => !IMPACT_INCLUDE.includes(k));
    if (badKey) throw bad(`include geçersiz: ${badKey}. Geçerli: ${IMPACT_INCLUDE.join(', ')}.`, 400, 'INVALID_FIELD');
  }
  const offset = q.offset === undefined ? 0 : Number(q.offset);
  const limit = q.limit === undefined ? 200 : Number(q.limit);
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 1000)
    throw bad('offset en az 0, limit 1-1000 arasında olmalıdır.', 400, 'INVALID_PAGINATION');
  return { direction, depth, linkTypes: list(q.linkTypes), include, offset, limit };
}

/** Baslangic(lar): oge okunur olmali (404 / 403). Belge dugumu ogesine; ogesiz dugum alt maddelerine cozulur. */
async function resolveOrigins(req, pid, entityType, id) {
  if (!IMPACT_ENTITY_TYPES.includes(entityType))
    throw bad(`entityType geçersiz (${IMPACT_ENTITY_TYPES.join(' | ')}).`, 400, 'INVALID_ENTITY_TYPE');
  const item = await loadItem(prisma, pid, entityType, id);
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, 'read', item.component ?? null))
    throw bad('Bu öğeyi okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  if (entityType !== 'documentNode') return { item, perms, origins: [{ kind: entityType, id }], node: null };
  const { origins, hiddenOrigins, originLimitReached } = await impactOrigins(prisma, pid, [item], perms);
  return { item, perms, origins, node: item.row, scope: { hiddenOrigins, originLimitReached } };
}

function nodeHeader(node) {
  return node
    ? {
        nodeId: node.id,
        documentId: node.documentId,
        kind: node.kind,
        heading: node.heading ?? null,
        clauseNo: node.clauseNo ?? null,
      }
    : null;
}

// ---------------------------------------------------------------------------
//  Onerilen degisiklik: icerik degisimi mi? (gercek guncelleme yoluyla ayni kural)
// ---------------------------------------------------------------------------
const tadPart = (row) => tadValues(row.attributes);

function proposedChange(entityType, row, changes) {
  const c = changes && typeof changes === 'object' && !Array.isArray(changes) ? changes : {};
  const fields = [];
  if (entityType === 'requirement') {
    const data = {};
    for (const k of ['title', 'description', 'field', 'text_id', 'plannedVerificationMethod'])
      if (typeof c[k] === 'string') data[k] = k === 'description' ? cleanRichText(c[k].trim()) : c[k].trim();
    if (c.plannedVerificationMethod === null) data.plannedVerificationMethod = null;
    if (c.attributes && typeof c.attributes === 'object')
      data.attributes = { ...(row.attributes || {}), ...c.attributes };
    for (const k of ['priority', 'dal_level'])
      if (c[k] !== undefined) data.attributes = { ...(data.attributes || row.attributes || {}), [k]: c[k] };
    for (const k of Object.keys(data)) if (k !== 'attributes' && (data[k] ?? '') !== (row[k] ?? '')) fields.push(k);
    for (const k of ['priority', 'dal_level'])
      if (data.attributes && data.attributes[k] !== undefined && data.attributes[k] !== row.attributes?.[k])
        fields.push(`attributes.${k}`);
    return { contentChange: contentFieldsChanged(row, data), fields, data };
  }
  if (entityType === 'testcase') {
    const data = {};
    for (const k of TEST_CONTENT_FIELDS) {
      if (c[k] === undefined) continue;
      data[k] = k === 'description' && typeof c[k] === 'string' ? cleanRichText(c[k].trim()) : c[k];
      if (!sameValue(data[k], row[k])) fields.push(k);
    }
    if (typeof c.text_id === 'string' && c.text_id.trim() !== (row.text_id ?? '')) {
      data.text_id = c.text_id.trim();
      fields.push('text_id');
    }
    // Test tanımının bölüm alanları da içeriktir (gerçek kayıt yolu aynı karşılaştırmayı yapar).
    if (c.attributes && typeof c.attributes === 'object' && !Array.isArray(c.attributes)) {
      data.attributes = { ...(row.attributes || {}), ...c.attributes };
      const was = tadPart(row);
      const now = tadPart(data);
      for (const k of uniq([...Object.keys(was), ...Object.keys(now)]))
        if (!sameValue(was[k], now[k])) fields.push(`attributes.${k}`);
    }
    return { contentChange: fields.length > 0, fields, data };
  }
  if (entityType === 'documentNode') {
    for (const k of ['heading', 'body', 'kind', 'clauseNo'])
      if (c[k] !== undefined && !sameValue(c[k], row[k])) fields.push(k);
    return { contentChange: fields.some((k) => k === 'heading' || k === 'body'), fields };
  }
  return { contentChange: Object.keys(c).length > 0, fields: Object.keys(c) };
}

const contentMoved = (entityType, a, b) => {
  if (entityType === 'requirement') return contentFieldsChanged(a, b);
  if (entityType === 'testcase')
    return (
      (a.text_id ?? '') !== (b.text_id ?? '') ||
      TEST_CONTENT_FIELDS.some((k) => !sameValue(a[k], b[k])) ||
      !sameValue(tadPart(a), tadPart(b))
    );
  return !sameValue(a.heading, b.heading) || !sameValue(a.body, b.body);
};

/**
 * Madde açıldıktan sonra otomatik kaydedilen sürümler de kullanıcının değişikliğidir. `since` sürümünden
 * bugüne satırları verir. Zincir okunamıyorsa (eski sunucu verisi, derece) "etki olabilir" sayılır.
 * Sürüm içeriği yanıta yazılmaz.
 */
const SINCE_MAX = 200;
async function openedVersion(pid, entityType, row, since) {
  if (entityType === 'glossary' || !Number.isInteger(since) || since < 1 || since >= (row.version ?? 0)) return null;
  const rows = await prisma.itemVersion.findMany({
    where: { projectId: pid, itemKind: entityType, itemId: row.id, version: { gte: since, lte: row.version } },
    orderBy: { version: 'asc' },
    select: { version: true, data: true },
    take: SINCE_MAX,
  });
  if (rows[0]?.version !== since || rows.at(-1).version !== row.version) return { row, moved: true, steps: null };
  return {
    row: { ...row, ...rows[0].data },
    moved: rows.some((v, i) => i > 0 && contentMoved(entityType, rows[i - 1].data, v.data)),
    steps: rows.map((v) => v.data),
  };
}

/** K1: yalnız biçim değiştiyse bağlar şüpheli olmaz. Önizleme kayıtla aynı kuralı söyler. */
async function wouldSuspect(entityType, row, data, opened) {
  if (!data || (opened && !opened.steps)) return true;
  const steps = [...(opened?.steps || [row]), { ...row, ...data }];
  for (let i = 1; i < steps.length; i++) {
    const before = steps[i - 1];
    if (
      contentMoved(entityType, before, steps[i]) &&
      (await suspectContentChangedTx(prisma, entityType, before, steps[i]))
    )
      return true;
  }
  return false;
}

async function suspectPreview(pid, origin, perms) {
  const settings = await suspectSettings(prisma, pid);
  const plan = await planSuspect(prisma, pid, [{ id: origin.id, kind: origin.kind }], {
    mode: settings.suspectPropagation,
    maxDepth: settings.suspectMaxDepth,
  });
  const ids = uniq(plan.map((p) => p.linkId));
  const visible = ids.length
    ? await prisma.traceabilityLink.findMany({ where: { projectId: pid, id: { in: ids } }, select: { id: true } })
    : [];
  const vis = new Set(visible.map((l) => l.id));
  const shown = plan.filter((p) => vis.has(p.linkId));
  const ends = uniq(shown.flatMap((p) => [p.fromId, p.toId]));
  const rows = await loadRows(
    prisma,
    pid,
    ends.flatMap((id) => [
      { kind: 'requirement', id },
      { kind: 'testcase', id },
      { kind: 'glossary', id },
    ]),
  );
  const readable = (id) => {
    const r = rows.get(id);
    if (!r) return false;
    if (r.kind === 'glossary') return true;
    return permits(perms, 'read', componentKeyOf(r.kind, r.row.type));
  };
  const list = shown.filter((p) => readable(p.fromId) && readable(p.toId));
  return {
    mode: settings.suspectPropagation,
    maxDepth: settings.suspectMaxDepth,
    links: list.map((p) => ({
      linkId: p.linkId,
      type: p.type,
      fromId: p.fromId,
      toId: p.toId,
      fromCode: rows.get(p.fromId)?.row.text_id ?? null,
      toCode: rows.get(p.toId)?.row.text_id ?? null,
      side: p.side,
      depth: p.depth,
      hop: p.hop,
      viaLinkId: p.viaLinkId,
    })),
    total: list.length,
    hidden: uniq(plan.map((p) => p.linkId)).length - uniq(list.map((p) => p.linkId)).length,
  };
}

// ---------------------------------------------------------------------------
//  Disa aktarma (etki raporu)
// ---------------------------------------------------------------------------
function impactRows(nodes) {
  return nodes.map((n) => [
    DIR_TR[n.direction] || n.direction,
    String(n.depth),
    n.code,
    n.title,
    n.typeName || n.type,
    LEVEL_TR[n.level] || n.level,
    n.document ? `${n.document.documentCode}${n.document.sectionNumber ? ` §${n.document.sectionNumber}` : ''}` : '',
    n.reason?.sentenceTr || '',
    (n.path || []).map((p) => (p.redacted ? '[gizli]' : p.code)).join(' → '),
    n.approvalStatus || '',
    n.customerClause ? `Müşteri maddesi ${n.customerClause.clauseNo || ''}`.trim() : '',
    (n.baselines || []).map((b) => `${b.name}${b.signed ? ' (imzalı)' : ''}`).join(', '),
  ]);
}

const IMPACT_HEAD = [
  'Yön',
  'Derinlik',
  'ID',
  'Başlık',
  'Tip',
  'Seviye',
  'Doküman §',
  'Neden',
  'Yol',
  'Onay',
  'Müşteri',
  'Baseline',
];

export async function writeImpactExport(req, res, pid, result, format, label, { hazard, scopePartial } = {}) {
  const all = result._all();
  const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true } });
  const marking = Math.max(
    1,
    hazard?.clearanceLevel ?? 1,
    ...result.origins.map((o) => o.clearanceLevel || 1),
    ...all.map((n) => n.clearanceLevel || 1),
  );
  await audit(prisma, pid, {
    action: 'EXPORT',
    entityType: hazard ? 'hazard' : 'impact-report',
    entityId: hazard?.id ?? result.origins[0]?.id ?? pid,
    textId: label,
    actor: actorOf(req),
    field: hazard ? `hazard-impact-${format}` : `impact-${format}`,
    ...(hazard ? { clearanceLevel: marking } : {}),
    newValue: auditValue(hazard ? { format } : { nodes: all.length, direction: result.direction, depth: result.depth }),
    message: hazard
      ? `Tehlike etki raporu dışa aktarıldı (${format}): ${label}.`
      : `Etki raporu dışa aktarıldı (${format}): ${label}, ${all.length} etkilenen.`,
  });
  const base = safeFileName(`Etki_Raporu_${label}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Classification-Level', String(marking));
  const summary = [
    ['Proje', project?.name || ''],
    ...(hazard ? [['Kayıt', `${hazard.code} — ${hazard.title}`]] : []),
    ['Başlangıç', result.origins.map((o) => o.code).join(', ')],
    ...(scopePartial ? [['Kapsam', 'Sınırlı görünüm']] : []),
    ['Yön / derinlik', `${result.direction} / ${result.depth}${result.truncated ? ' (kesildi)' : ''}`],
    [
      'Etkilenen',
      `${result.totals.nodes} (yukarı ${result.totals.up}, aşağı ${result.totals.down}, yanal ${result.totals.side})`,
    ],
    ['Müşteri maddesi', String(result.totals.customerClauses)],
    ['Doküman', String(result.totals.documents)],
    ['Baseline (imzalı)', `${result.totals.baselines} (${result.totals.signedBaselines})`],
    [
      'Açık gözden geçirme / öneri / bulgu',
      `${result.totals.openCampaigns} / ${result.totals.openProposals} / ${result.totals.openFindings}`,
    ],
    ['Sıfırlanacak onay', String(result.totals.approvalsToReset)],
    ['Gizli (sayı)', String(result.redacted.total)],
  ];
  if (format === 'docx') {
    const buf = buildTablesDocx({
      title: 'Etki Raporu',
      subtitle: label,
      info: summary,
      tables: [
        {
          heading: 'Etkilenen öğeler',
          columns: [
            { head: 'Yön', width: 900 },
            { head: 'D.', width: 500 },
            { head: 'Kod', width: 1700 },
            { head: 'Başlık', width: 3300 },
            { head: 'Seviye', width: 1100 },
            { head: 'Doküman §', width: 1500 },
            { head: 'Neden', width: 2800 },
            { head: 'Yol', width: 2770 },
          ],
          rows: impactRows(all).map((r) => [r[0], r[1], r[2], r[3], r[5], r[6], r[7], r[8]]),
          emptyText: 'Etkilenen öğe yok.',
        },
        {
          heading: 'Dokümanlara göre',
          columns: [
            { head: 'Doküman', width: 2500 },
            { head: 'Başlık', width: 6000 },
            { head: 'Yukarı', width: 1500 },
            { head: 'Aşağı', width: 1500 },
            { head: 'Yanal', width: 1500 },
            { head: 'Toplam', width: 1570 },
          ],
          rows: result.groups.byDocument.map((g) => [
            g.code || '(dokümansız)',
            g.title || '',
            String(g.up),
            String(g.down),
            String(g.side),
            String(g.count),
          ]),
        },
        {
          heading: "Baseline'lar",
          columns: [
            { head: 'Baseline', width: 5000 },
            { head: 'Doküman', width: 2500 },
            { head: 'Sürüm', width: 2000 },
            { head: 'İmza', width: 2500 },
            { head: 'Öğe', width: 2570 },
          ],
          rows: result.sideways.baselines.map((b) => [
            b.name,
            b.documentCode || '',
            b.versionLabel || '',
            b.signatureStatus,
            String(b.itemCount),
          ]),
          emptyText: 'Etkilenen öğeleri içeren baseline yok.',
        },
        {
          heading: 'Açık gözden geçirme, öneri ve bulgular',
          columns: [
            { head: 'Tür', width: 2500 },
            { head: 'Kod', width: 2500 },
            { head: 'Ayrıntı', width: 9570 },
          ],
          rows: [
            ...result.sideways.campaigns.map((c) => [
              'Gözden geçirme',
              c.code,
              `${c.title} (${c.status}, ${c.items} öğe)`,
            ]),
            ...result.sideways.proposals.map((p) => ['Öneri', p.code, p.field]),
            ...result.sideways.findings.map((f) => ['Bulgu', f.code, `${f.severity} / ${f.status}`]),
          ],
          emptyText: '-',
        },
        {
          heading: 'Bildirilecek sahipler',
          columns: [
            { head: 'Kişi', width: 8000 },
            { head: 'Öğe sayısı', width: 2000 },
          ],
          rows: result.sideways.owners.map((o) => [o.name || o.userId, String(o.itemCount)]),
          emptyText: '-',
        },
      ],
      marking: markText(MARKS.tr, marking),
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.docx"`);
    return res.end(buf);
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  const x = new XlsxStreamWriter(res, ['Özet', 'Etkilenenler', 'Dokümanlar', 'Baselineler', 'Sahipler']);
  await x.start();
  await x.addSheet('Özet', { widths: [36, 80] }, async (s) => {
    await s.addRow(['Alan', 'Değer'], XLSX_STYLE.HEADER_BLUE);
    for (const r of summary) await s.addRow(r);
  });
  await x.addSheet(
    'Etkilenenler',
    { widths: [10, 8, 18, 50, 22, 12, 18, 40, 60, 12, 20, 40], freezeHeader: true },
    async (s) => {
      await s.addRow(IMPACT_HEAD, XLSX_STYLE.HEADER_BLUE);
      for (const r of impactRows(all)) await s.addRow(r);
    },
  );
  await x.addSheet('Dokümanlar', { widths: [18, 50, 10, 10, 10, 10], freezeHeader: true }, async (s) => {
    await s.addRow(['Doküman', 'Başlık', 'Yukarı', 'Aşağı', 'Yanal', 'Toplam'], XLSX_STYLE.HEADER_BLUE);
    for (const g of result.groups.byDocument)
      await s.addRow([g.code || '(dokümansız)', g.title || '', g.up, g.down, g.side, g.count]);
  });
  await x.addSheet('Baselineler', { widths: [40, 18, 14, 14, 10], freezeHeader: true }, async (s) => {
    await s.addRow(['Baseline', 'Doküman', 'Sürüm', 'İmza', 'Öğe'], XLSX_STYLE.HEADER_BLUE);
    for (const b of result.sideways.baselines)
      await s.addRow([b.name, b.documentCode || '', b.versionLabel || '', b.signatureStatus, b.itemCount]);
  });
  await x.addSheet('Sahipler', { widths: [40, 12] }, async (s) => {
    await s.addRow(['Kişi', 'Öğe sayısı'], XLSX_STYLE.HEADER_BLUE);
    for (const o of result.sideways.owners) await s.addRow([o.name || o.userId, o.itemCount]);
  });
  await x.finish();
}

// ---------------------------------------------------------------------------
//  Supheli listesi
// ---------------------------------------------------------------------------
const SUSPECT_SCAN_MAX = 10000;

/** Satir sayaclari (server.js withSuspectCounts ile AYNI kural). */
export function suspectCountsFor(model, links, id) {
  const c = { fromChildren: 0, fromParent: 0, verifies: 0, linked: 0 };
  for (const l of links) {
    const dirSrc = l.suspectFromSource || (!l.suspectFromSource && !l.suspectFromTarget);
    const dirTgt = l.suspectFromTarget;
    if (l.type === model.treeLinkType) {
      if (dirTgt && l.fromId === id) c.fromChildren += 1;
      if (dirSrc && l.toId === id) c.fromParent += 1;
    } else if (model.verificationLinkTypes.includes(l.type)) {
      if (l.fromId === id) c.verifies += 1;
    } else {
      if (dirTgt && l.fromId === id) c.linked += 1;
      if (dirSrc && l.toId === id) c.linked += 1;
    }
  }
  return { ...c, needsReview: c.fromChildren + c.fromParent + c.linked > 0 };
}

async function suspectList(req, pid, q) {
  const model = await getModel(prisma, pid);
  const perms = await userPermissions(prisma, req);
  const where = { projectId: pid, isSuspect: true };
  if (q.type) where.type = { in: String(q.type).split(',') };
  if (q.itemId) where.OR = [{ fromId: String(q.itemId) }, { toId: String(q.itemId) }];
  if (q.side === 'source') where.suspectFromSource = true;
  if (q.side === 'target') where.suspectFromTarget = true;
  if (q.originId) where.suspectCauses = { some: { originId: String(q.originId), status: 'open' } };
  if (q.changeRequestId) {
    const cr = String(q.changeRequestId);
    if (await sourceAssociationVisible(prisma, pid, 'changeRequest', cr))
      where.suspectCauses = { some: { changeRequestId: cr, status: 'open' } };
    else where.id = { in: [] };
  }
  const links = await prisma.traceabilityLink.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: SUSPECT_SCAN_MAX,
  });
  const ends = uniq(links.flatMap((l) => [l.fromId, l.toId]));
  const rows = await loadRows(
    prisma,
    pid,
    ends.flatMap((id) => [
      { kind: 'requirement', id },
      { kind: 'testcase', id },
      { kind: 'glossary', id },
    ]),
  );
  const readable = (id) => {
    const r = rows.get(id);
    if (!r) return false;
    return r.kind === 'glossary' || permits(perms, 'read', componentKeyOf(r.kind, r.row.type));
  };
  const visible = links.filter((l) => readable(l.fromId) && readable(l.toId));
  const offset = Math.max(0, Number.parseInt(q.offset, 10) || 0);
  const limit = Math.min(Math.max(Number.parseInt(q.limit, 10) || 100, 1), 500);
  const page = visible.slice(offset, offset + limit);
  const ids = page.map((l) => l.id);
  const [causes, totals] = ids.length
    ? await Promise.all([
        prisma.suspectCause.findMany({
          where: { projectId: pid, linkId: { in: ids }, status: 'open' },
          orderBy: { changedAt: 'asc' },
        }),
        prisma.$queryRaw`SELECT "linkId", COUNT(*)::int AS n FROM "SuspectCause"
           WHERE "projectId" = ${pid} AND status = 'open' AND "linkId" = ANY(${ids}::text[]) GROUP BY "linkId"`,
      ])
    : [[], []];
  await maskVersionSources(prisma, pid, causes);
  const totalOf = new Map(totals.map((t) => [t.linkId, t.n]));
  const reviewRefs = page.flatMap((l) =>
    reviewEnds(l)
      .map((e) => (e === 'from' ? l.fromId : l.toId))
      .filter((id) => rows.get(id) && rows.get(id).kind !== 'glossary')
      .map((id) => ({ entityType: rows.get(id).kind, entityId: id })),
  );
  const owners = reviewRefs.length ? await itemOwnersBulk(prisma, pid, reviewRefs) : new Map();
  const userIds = uniq([...causes.map((c) => c.changedBy), ...[...owners.values()].flat()].filter(Boolean));
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const ref = (id) => {
    const r = rows.get(id);
    return {
      id,
      entityType: r.kind,
      code: r.row.text_id,
      title: r.row.title || r.row.term || '',
      type: r.row.type,
      version: r.row.version ?? null,
    };
  };
  const lt = (k) => model.linkType(k);
  const data = page.map((l) => {
    const mine = causes.filter((c) => c.linkId === l.id);
    const review = reviewEnds(l);
    return {
      linkId: l.id,
      type: l.type,
      linkTypeNameTr: lt(l.type)?.forwardNameTr ?? l.type,
      from: ref(l.fromId),
      to: ref(l.toId),
      isSuspect: l.isSuspect,
      suspectFromSource: l.suspectFromSource,
      suspectFromTarget: l.suspectFromTarget,
      reviewEnds: review,
      reviewers: review.flatMap((e) => {
        const id = e === 'from' ? l.fromId : l.toId;
        const r = rows.get(id);
        return r && r.kind !== 'glossary'
          ? (owners.get(`${r.kind}:${id}`) || []).map((u) => ({ userId: u, name: nameOf.get(u) ?? null, end: e }))
          : [];
      }),
      legacy: mine.length === 0 && !(totalOf.get(l.id) > 0),
      causes: mine.map((c) => ({
        id: c.id,
        side: c.side,
        originType: c.originType,
        originId: c.originId,
        originCode: c.originCode,
        fromVersion: c.fromVersion,
        toVersion: c.toVersion,
        depth: c.depth,
        mode: c.mode,
        viaLinkId: c.viaLinkId,
        path: c.path,
        changeRequestId: c.changeRequestId,
        changedBy: c.changedBy,
        changedByName: nameOf.get(c.changedBy) ?? null,
        changedAt: c.changedAt,
      })),
      hiddenCauses: (totalOf.get(l.id) || 0) - mine.length,
    };
  });
  const byType = {};
  for (const l of visible) byType[l.type] = (byType[l.type] || 0) + 1;
  const out = {
    total: visible.length,
    offset,
    limit,
    nextOffset: offset + limit < visible.length ? offset + limit : null,
    summary: {
      links: visible.length,
      bySide: {
        source: visible.filter((l) => l.suspectFromSource && !l.suspectFromTarget).length,
        target: visible.filter((l) => l.suspectFromTarget && !l.suspectFromSource).length,
        both: visible.filter((l) => l.suspectFromSource && l.suspectFromTarget).length,
        unknown: visible.filter((l) => !l.suspectFromSource && !l.suspectFromTarget).length,
      },
      byType,
    },
    data,
  };
  if (q.itemId) out.counts = suspectCountsFor(model, visible, String(q.itemId));
  return out;
}

/** Temizleme yetkisi: incelemesi gereken ucun (yoksa kaynak ucun) bileseninde `approve`. */
async function assertCanClear(req, pid, links) {
  const perms = await userPermissions(prisma, req);
  const ends = uniq(links.flatMap((l) => [l.fromId, l.toId]));
  const rows = await loadRows(
    prisma,
    pid,
    ends.flatMap((id) => [
      { kind: 'requirement', id },
      { kind: 'testcase', id },
    ]),
  );
  const denied = [];
  for (const l of links) {
    const review = reviewEnds(l).map((e) => (e === 'from' ? l.fromId : l.toId));
    const cand = [...review, l.fromId].filter((id) => rows.has(id));
    const ok = cand.some((id) => permits(perms, 'approve', componentKeyOf(rows.get(id).kind, rows.get(id).row.type)));
    if (!ok) denied.push(l.id);
  }
  if (denied.length)
    throw bad('Bu bağlantıları temizleme yetkiniz yok (approve).', 403, 'PERMISSION_DENIED', {
      linkIds: denied.slice(0, 200),
    });
}

// ---------------------------------------------------------------------------
//  Baseline araligi etki raporu (IP-3.7 + IP-3.2)
// ---------------------------------------------------------------------------
export async function baselineImpactReport(req, pid, doc, q) {
  const depth = q.depth === undefined ? IMPACT_DEFAULT_DEPTH : Number(q.depth);
  if (!Number.isInteger(depth) || depth < 1 || depth > IMPACT_MAX_DEPTH)
    throw bad(`depth 1 ile ${IMPACT_MAX_DEPTH} arasında olmalıdır.`, 400, 'INVALID_FIELD');
  const diff = await documentDiff(req, pid, doc, q.from, q.to);
  const changes = diff.changes.filter((c) => c.kind === 'item');
  const nodeChanges = diff.changes.filter((c) => c.kind === 'node' && c.entityType === 'documentNode');
  const perms = await userPermissions(prisma, req);
  const model = await getModel(prisma, pid);
  // Canli ve gorunur olan degismis ogelerden yuruyus (kaldirilanlar yalniz listelenir).
  const liveRows = await loadRows(
    prisma,
    pid,
    changes.map((c) => ({ kind: c.entityType, id: c.entityId })),
  );
  const origins = changes.filter((c) => liveRows.has(c.entityId)).map((c) => ({ kind: c.entityType, id: c.entityId }));
  const [up, down] = await Promise.all([
    walkGraph(prisma, pid, origins, { direction: 'up', maxDepth: depth, model }),
    walkGraph(prisma, pid, origins, { direction: 'down', maxDepth: depth, model }),
  ]);
  const reachedIds = uniq([
    ...up.results.flatMap((r) => [...r.reached.values()].map((e) => e.id)),
    ...down.results.flatMap((r) => [...r.reached.values()].map((e) => e.id)),
  ]);
  const rows = await loadRows(
    prisma,
    pid,
    reachedIds.flatMap((id) => [
      { kind: 'requirement', id },
      { kind: 'testcase', id },
    ]),
  );
  const readable = (id) => {
    const r = rows.get(id);
    return Boolean(r) && permits(perms, 'read', componentKeyOf(r.kind, r.row.type));
  };
  const reqIds = [...rows.values()].filter((r) => r.kind === 'requirement').map((r) => r.row.id);
  const place = await placements(prisma, pid, reqIds, []);
  const levelOf = (r) => (r.kind === 'testcase' ? 'test' : (model.levelOf(r.row.type) ?? 'other'));
  const customerOf = (id) => {
    const r = rows.get(id);
    return r ? customerClauseOf(r.kind, r.row, levelOf(r), place.byItem.get(id), place.docOf) : null;
  };
  const testIds = uniq(
    down.results.flatMap((r) => [...r.reached.values()].filter((e) => e.kind === 'testcase').map((e) => e.id)),
  );
  const lastRuns = testIds.length
    ? await prisma.$queryRaw`SELECT DISTINCT ON ("testCaseId") "testCaseId", result, "executedAt", "testVersion"
        FROM "TestRun" WHERE "projectId" = ${pid} AND "testCaseId" = ANY(${testIds}::text[]) ORDER BY "testCaseId", seq DESC`
    : [];
  const runOf = new Map(lastRuns.map((r) => [r.testCaseId, r]));
  const pathTo = (res, e) => {
    const steps = [];
    let cur = e;
    let guard = 0;
    while (cur && guard++ < IMPACT_MAX_DEPTH + 2) {
      const s = sentence(model.linkType(cur.linkType), cur.walkerIsFrom);
      steps.unshift(
        readable(cur.id)
          ? { id: cur.id, code: rows.get(cur.id).row.text_id, linkType: cur.linkType, ...s }
          : { redacted: true, linkType: cur.linkType, ...s },
      );
      cur = cur.parentKey ? res.reached.get(cur.parentKey) : null;
    }
    const o = res.origin;
    steps.unshift({ id: o.id, code: liveRows.get(o.id)?.row.text_id ?? null, entityType: o.kind, origin: true });
    return steps;
  };
  const items = changes.map((c) => {
    const ui = up.results.findIndex((r) => r.origin.id === c.entityId);
    const di = down.results.findIndex((r) => r.origin.id === c.entityId);
    const ur = ui >= 0 ? up.results[ui] : null;
    const dr = di >= 0 ? down.results[di] : null;
    const upNodes = ur ? [...ur.reached.values()] : [];
    const downNodes = dr ? [...dr.reached.values()] : [];
    const upShown = upNodes.filter((e) => readable(e.id));
    const clauses = upShown.filter((e) => customerOf(e.id));
    const tests = downNodes.filter((e) => e.kind === 'testcase' && readable(e.id));
    return {
      change: {
        entityType: c.entityType,
        entityId: c.entityId,
        code: c.code,
        title: c.title,
        change: c.change,
        fromVersion: c.fromVersion ?? null,
        toVersion: c.toVersion ?? null,
        fields: (c.fields || []).map((f) => f.field),
        attributes: (c.attributes || []).map((a) => a.key),
        live: liveRows.has(c.entityId),
      },
      upward: {
        items: upShown
          .sort((a, b) => a.depth - b.depth)
          .map((e) => ({
            id: e.id,
            code: rows.get(e.id).row.text_id,
            level: levelOf(rows.get(e.id)),
            depth: e.depth,
            linkType: e.linkType,
          })),
        customerClauses: clauses.map((e) => ({
          id: e.id,
          code: rows.get(e.id).row.text_id,
          title: rows.get(e.id).row.title,
          depth: e.depth,
          ...customerOf(e.id),
          path: pathTo(ur, e),
        })),
        redacted: upNodes.length - upShown.length,
        truncated: Boolean(ur?.truncated),
      },
      downstreamTests: tests.map((e) => {
        const t = rows.get(e.id).row;
        const run = runOf.get(e.id);
        return {
          id: e.id,
          code: t.text_id,
          title: t.title,
          depth: e.depth,
          verificationStatus: t.verificationStatus,
          lastRun: run ? { result: run.result, executedAt: run.executedAt, testVersion: run.testVersion } : null,
          rerunNeeded: true,
        };
      }),
      downstreamRedacted: downNodes.length - downNodes.filter((e) => readable(e.id)).length,
    };
  });
  const clauseIds = uniq(items.flatMap((i) => i.upward.customerClauses.map((c) => c.id)));
  const testSet = uniq(items.flatMap((i) => i.downstreamTests.map((t) => t.id)));
  return {
    documentId: doc.id,
    code: doc.code,
    from: diff.from.meta,
    to: diff.to.meta,
    depth,
    summary: {
      changedItems: items.length,
      changedNodes: nodeChanges.length,
      withCustomerImpact: items.filter((i) => i.upward.customerClauses.length).length,
      customerClauses: clauseIds.length,
      testsToRerun: testSet.length,
      diff: diff.summary,
    },
    items,
    nodes: nodeChanges.map((n) => ({
      nodeId: n.nodeId,
      nodeKind: n.nodeKind,
      change: n.change,
      label: n.label,
      fromSection: n.fromSection,
      toSection: n.toSection,
    })),
  };
}

// ---------------------------------------------------------------------------
//  Yollar
// ---------------------------------------------------------------------------
export function impactRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/impact/:entityType/:id',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const q = req.query || {};
      const opts = parseOpts(q);
      const { origins, perms, item, node, scope } = await resolveOrigins(
        req,
        pid,
        req.params.entityType,
        req.params.id,
      );
      const format = q.format === undefined ? 'json' : String(q.format);
      if (!['json', 'xlsx', 'docx'].includes(format))
        throw bad('format json | xlsx | docx olmalıdır.', 400, 'INVALID_FORMAT');
      const result = await computeImpact(prisma, pid, origins, { ...opts, perms });
      if (format !== 'json')
        return writeImpactExport(req, res, pid, result, format, item.code || req.params.id, {
          scopePartial: Boolean(scope?.hiddenOrigins || scope?.originLimitReached),
        });
      const { _all, ...json } = result;
      res.json({
        entityType: req.params.entityType,
        entityId: req.params.id,
        node: nodeHeader(node),
        ...scope,
        ...json,
      });
    }),
  );

  r.post(
    '/impact/:entityType/:id/preview',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const opts = parseOpts({ ...b, offset: b.offset, limit: b.limit, include: b.include, linkTypes: b.linkTypes });
      const { origins, perms, item, node, scope } = await resolveOrigins(
        req,
        pid,
        req.params.entityType,
        req.params.id,
      );
      const row = item.row;
      const full =
        req.params.entityType === 'requirement'
          ? await prisma.requirement.findFirst({ where: { id: row.id, projectId: pid } })
          : req.params.entityType === 'testcase'
            ? await prisma.testCase.findFirst({ where: { id: row.id, projectId: pid } })
            : row;
      // `sinceVersion`: istemcinin maddeyi açtığı sürüm. Verilmezse yalnız bekleyen değişiklik sorulur.
      const opened = await openedVersion(pid, req.params.entityType, full, b.sinceVersion);
      const change = proposedChange(req.params.entityType, opened?.row ?? full, b.changes);
      const { fields } = change;
      const contentChange = change.contentChange || Boolean(opened?.moved);
      const cosmetic = b.cosmetic === true;
      const base = {
        entityType: req.params.entityType,
        entityId: req.params.id,
        node: nodeHeader(node),
        proposed: { contentChange, changedFields: fields, cosmetic, locked: Boolean(full?.locked) },
      };
      if (!contentChange)
        return res.json({
          ...base,
          impact: 'none',
          reason: fields.length ? 'NO_CONTENT_CHANGE' : 'NO_CHANGE',
          suspectPreview: { links: [], total: 0, hidden: 0 },
          totals: null,
          nodes: [],
        });
      const result = await computeImpact(prisma, pid, origins, { ...opts, perms, contentChange: true });
      const { _all, ...json } = result;
      const sp =
        cosmetic ||
        !['requirement', 'testcase'].includes(origins[0]?.kind) ||
        origins.length !== 1 ||
        (['requirement', 'testcase'].includes(req.params.entityType) &&
          !(await wouldSuspect(req.params.entityType, full, change.data, opened)))
          ? { links: [], total: 0, hidden: 0, cosmetic, mode: null }
          : await suspectPreview(pid, origins[0], perms);
      res.json({ ...base, impact: 'some', ...scope, ...json, suspectPreview: sp });
    }),
  );

  r.get(
    '/suspects',
    wrap(async (req, res) => {
      res.json(await suspectList(req, req.params.pid, req.query || {}));
    }),
  );

  r.get(
    '/links/:linkId/suspect-causes',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const link = await prisma.traceabilityLink.findFirst({ where: { id: req.params.linkId, projectId: pid } });
      if (!link) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
      const status = req.query.status === 'all' ? undefined : req.query.status === 'cleared' ? 'cleared' : 'open';
      const causes = await prisma.suspectCause.findMany({
        where: { projectId: pid, linkId: link.id, ...(status ? { status } : {}) },
        orderBy: { changedAt: 'asc' },
      });
      await maskVersionSources(prisma, pid, causes);
      res.json({
        linkId: link.id,
        type: link.type,
        isSuspect: link.isSuspect,
        suspectFromSource: link.suspectFromSource,
        suspectFromTarget: link.suspectFromTarget,
        reviewEnds: reviewEnds(link),
        causes,
      });
    }),
  );

  r.post(
    '/suspects/clear',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const reason = reasonOf(req, 'Şüpheli temizleme gerekçesi');
      const resolution = b.resolution === undefined ? 'not_affected' : b.resolution;
      if (!CLEAR_RESOLUTIONS.includes(resolution))
        throw bad(`resolution ${CLEAR_RESOLUTIONS.join(' | ')} olmalıdır.`, 400, 'INVALID_FIELD');
      const linkIds = Array.isArray(b.linkIds) ? uniq(b.linkIds.map(String)) : [];
      const causeIds = Array.isArray(b.causeIds) ? uniq(b.causeIds.map(String)) : [];
      if (typeof b.itemId === 'string' && b.itemId) {
        // Ogenin incelemesi gereken tum supheli baglari.
        const links = await prisma.traceabilityLink.findMany({
          where: { projectId: pid, isSuspect: true, OR: [{ fromId: b.itemId }, { toId: b.itemId }] },
        });
        for (const l of links) {
          const review = reviewEnds(l).map((e) => (e === 'from' ? l.fromId : l.toId));
          if (review.includes(b.itemId)) linkIds.push(l.id);
        }
      }
      if (!linkIds.length && !causeIds.length)
        throw bad('linkIds, causeIds ya da itemId zorunludur.', 400, 'INVALID_FIELD');
      if (linkIds.length + causeIds.length > 2000)
        throw bad('Tek istekte en çok 2000 bağlantı veya neden gönderilebilir.', 400, 'TOO_MANY');
      const causeLinks = causeIds.length
        ? await prisma.suspectCause.findMany({
            where: { projectId: pid, id: { in: causeIds } },
            select: { id: true, linkId: true },
          })
        : [];
      if (causeLinks.length !== causeIds.length) throw bad('Neden bulunamadı.', 404, 'CAUSE_NOT_FOUND');
      const allLinkIds = uniq([...linkIds, ...causeLinks.map((c) => c.linkId)]);
      const links = await prisma.traceabilityLink.findMany({ where: { projectId: pid, id: { in: allLinkIds } } });
      if (links.length !== allLinkIds.length) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
      await assertCanClear(req, pid, links);
      const actor = actorOf(req);
      const out = await projectTx(pid, async (tx) => {
        const r0 = await clearSuspectTx(tx, pid, { linkIds: uniq(linkIds), causeIds, resolution, reason, actor });
        const byId = new Map(links.map((l) => [l.id, l]));
        for (const x of r0.links) {
          const l = byId.get(x.linkId);
          await audit(tx, pid, {
            action: 'SUSPECT_CLEAR',
            entityType: 'link',
            entityId: x.linkId,
            textId: l ? `${l.fromId} -> ${l.toId}` : x.linkId,
            actor,
            reason,
            field: linkIds.includes(x.linkId) ? 'suspectDirection' : 'suspectCauses',
            oldValue: auditValue({ ...x.before, resolution }),
            newValue: auditValue({ ...x.after, closedCauses: x.closedCauses }),
            message: `Şüpheli ${linkIds.includes(x.linkId) ? 'bağlantı' : 'nedeni'} temizlendi (${resolution === 'updated' ? 'güncellendi' : 'gözden geçirildi, etkilenmiyor'}, ${l?.type ?? ''}).`,
          });
        }
        return r0;
      });
      await recomputeStatusesBulk(prisma, pid, { actor: actorOf(req) });
      res.json({
        ok: true,
        resolution,
        links: out.links.map((x) => ({ linkId: x.linkId, after: x.after, closedCauses: x.closedCauses })),
        clearedLinks: out.links.filter((x) => !x.after.isSuspect).length,
        causes: out.causes,
      });
    }),
  );

  r.get(
    '/spec-documents/:docId/baselines/impact-report',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const doc = await loadDocument(pid, req.params.docId);
      const q = req.query || {};
      const format = q.format === undefined ? 'json' : String(q.format);
      if (!['json', 'xlsx'].includes(format)) throw bad('format json | xlsx olmalıdır.', 400, 'INVALID_FORMAT');
      if (format !== 'json') {
        const { assertDocumentExport } = await import('./documentExportAccess.js');
        await assertDocumentExport(prisma, req, doc.id);
      }
      const report = await baselineImpactReport(req, pid, doc, q);
      if (format === 'json') return res.json(report);
      await audit(prisma, pid, {
        action: 'EXPORT',
        entityType: 'spec-document',
        entityId: doc.id,
        textId: doc.code,
        actor: actorOf(req),
        field: 'baseline-impact-xlsx',
        newValue: auditValue(report.summary),
        message: `Baseline aralığı etki raporu dışa aktarıldı (${doc.code}).`,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName(`Etki_${doc.code}`)}.xlsx"`);
      const x = new XlsxStreamWriter(res, ['Özet', 'Değişenler', 'Testler']);
      await x.start();
      await x.addSheet('Özet', { widths: [36, 40] }, async (s) => {
        await s.addRow(['Alan', 'Değer'], XLSX_STYLE.HEADER_BLUE);
        await s.addRow(['Doküman', `${doc.code} — ${doc.title}`]);
        await s.addRow(['Eski taraf', report.from.name || report.from.ref]);
        await s.addRow(['Yeni taraf', report.to.name || report.to.ref]);
        await s.addRow(['Değişen öğe', report.summary.changedItems]);
        await s.addRow(['Müşteri maddesine ulaşan', report.summary.withCustomerImpact]);
        await s.addRow(['Etkilenen müşteri maddesi', report.summary.customerClauses]);
        await s.addRow(['Yeniden koşulacak test', report.summary.testsToRerun]);
      });
      await x.addSheet('Değişenler', { widths: [18, 40, 12, 14, 30, 18, 14, 60], freezeHeader: true }, async (s) => {
        await s.addRow(
          ['ID', 'Başlık', 'Değişiklik', 'Sürüm', 'Alanlar', 'Müşteri maddesi', 'Madde no', 'Zincir'],
          XLSX_STYLE.HEADER_BLUE,
        );
        for (const it of report.items) {
          const base = [
            it.change.code,
            it.change.title,
            it.change.change,
            `${it.change.fromVersion ?? '-'} → ${it.change.toVersion ?? '-'}`,
            it.change.fields.join(', '),
          ];
          if (!it.upward.customerClauses.length) await s.addRow([...base, '', '', '']);
          for (const c of it.upward.customerClauses)
            await s.addRow([
              ...base,
              c.code,
              c.clauseNo || '',
              c.path.map((p) => (p.redacted ? '[gizli]' : p.code)).join(' → '),
            ]);
        }
      });
      await x.addSheet('Testler', { widths: [18, 18, 40, 16, 12], freezeHeader: true }, async (s) => {
        await s.addRow(['Değişen öğe', 'Test', 'Başlık', 'Doğrulama', 'Son koşum'], XLSX_STYLE.HEADER_BLUE);
        for (const it of report.items)
          for (const t of it.downstreamTests)
            await s.addRow([it.change.code, t.code, t.title, t.verificationStatus || '', t.lastRun?.result || '']);
      });
      await x.finish();
    }),
  );

  return r;
}
