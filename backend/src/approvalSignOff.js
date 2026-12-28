// ============================================================================
//  approvalSignOff.js — 50 madde (33): belge onay imza ozeti.
//
//    GET /api/projects/:pid/spec-documents/:docId/approval/sign-off?format=json|html|xlsx&lang=tr|en
//
//  Yeni belgelerde kaynak onay turu ve saklanan surumlerdir. Eski, tursuz belgelerde
//  madde oylari kullanilir. Gorunurluk hem canli kapsama hem tarihsel etikete uygulanir.
// ============================================================================
import { prisma, bad, actorOf, projectTx, safeFileName } from './chainCommon.js';
import { currentClearance } from './access.js';
import { allowedTypes, userPermissions } from './permissions.js';
import { assertDocumentExport } from './documentExportAccess.js';
import { DECISION, getApprovalPolicy } from './approvals.js';
import { itemKey } from './approverLists.js';
import { loadDocument } from './specDocuments.js';
import { L as DOC_L, markText } from './docExport.js';
import { localDay, localMinute } from './localTime.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { documentItems, poolsFor, summaries } from './documentApproval.js';
import { deadlineOf } from './approvalDeadlines.js';
import { snapshotOf } from './documentRounds.js';

const BATCH_RE = /\[Toplu işlem: ([A-Za-z0-9_.:-]{1,64})\]/;
const VOTE_ACTIONS = ['APPROVAL_VOTE', 'APPROVAL_REJECT_VOTE', 'APPROVAL_CHANGES_VOTE'];

const T = {
  tr: {
    title: 'Onay İmza Özeti',
    document: 'Doküman',
    project: 'Proje',
    date: 'Rapor tarihi',
    sentBy: 'Onaya gönderen',
    sentAt: 'Gönderim',
    due: 'Son tarih',
    round: 'Onay turu',
    itemVersion: 'Anlık görüntüdeki madde sürümü',
    signedAt: 'İmza tarihi',
    approvers: 'Onaylayanlar',
    item: 'Madde',
    itemTitle: 'Başlık',
    status: 'Madde onayı',
    approver: 'Onaylayan',
    decision: 'Karar',
    decidedAt: 'Karar tarihi',
    signature: 'E-imza',
    batch: 'Toplu işlem',
    comment: 'Açıklama',
    totals: 'Toplamlar',
    printHint: 'PDF için tarayıcıda Yazdır > PDF olarak kaydet.',
    none: '—',
    dec: { approve: 'Onayladı', reject: 'Reddetti', changes: 'Düzenleme istedi', pending: 'Bekliyor' },
    sig: { signed: 'İmzalı', unsigned: 'İmzasız', stale: 'İmzadan sonra değişti', none: '—' },
    st: { Approved: 'Onaylı', Pending: 'Onay bekliyor' },
    tot: {
      items: 'Madde',
      approved: 'Onaylı madde',
      open: 'Açık madde',
      decisions: 'Karar',
      signed: 'İmzalı karar',
      batched: 'Toplu işlemle verilen karar',
    },
  },
  en: {
    title: 'Approval Sign-off Summary',
    document: 'Document',
    project: 'Project',
    date: 'Report date',
    sentBy: 'Sent for approval by',
    sentAt: 'Sent',
    due: 'Due date',
    round: 'Approval round',
    itemVersion: 'Snapshot item version',
    signedAt: 'Signed at',
    approvers: 'Approvers',
    item: 'Item',
    itemTitle: 'Title',
    status: 'Item approval',
    approver: 'Approver',
    decision: 'Decision',
    decidedAt: 'Decided',
    signature: 'E-signature',
    batch: 'Bulk action',
    comment: 'Comment',
    totals: 'Totals',
    printHint: 'For PDF use the browser: Print > Save as PDF.',
    none: '—',
    dec: { approve: 'Approved', reject: 'Rejected', changes: 'Changes requested', pending: 'Pending' },
    sig: { signed: 'Signed', unsigned: 'Not signed', stale: 'Changed after signing', none: '—' },
    st: { Approved: 'Approved', Pending: 'Awaiting approval' },
    tot: {
      items: 'Items',
      approved: 'Approved items',
      open: 'Open items',
      decisions: 'Decisions',
      signed: 'Signed decisions',
      batched: 'Decisions from bulk actions',
    },
  },
};

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
// Son tarih gün olarak girilir ve UTC saklanır. Yerel saate çevrilirse ertesi gün görünür.
const dueDay = (d) => new Date(d).toISOString().slice(0, 10);

/** Oy satiri basina son toplu islem kimligi: `${tip}:${kayit}:${oyVeren}` -> kimlik. */
async function batchIds(db, pid, items) {
  const ids = items.map((x) => x.row.id);
  const out = new Map();
  if (!ids.length) return out;
  const rows = await db.auditLog.findMany({
    where: { projectId: pid, entityId: { in: ids }, action: { in: VOTE_ACTIONS } },
    select: { entityType: true, entityId: true, actor: true, message: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  // Sonraki tekil oy onceki toplu islemi gecersiz kilar (en son oy esas).
  for (const r of rows) out.set(`${r.entityType}:${r.entityId}:${r.actor}`, r.message?.match(BATCH_RE)?.[1] ?? null);
  return out;
}

async function versionsOf(db, pid, items) {
  const out = new Map();
  for (const [entityType, model] of [
    ['requirement', db.requirement],
    ['testcase', db.testCase],
  ]) {
    const ids = items.filter((x) => x.entityType === entityType).map((x) => x.row.id);
    if (!ids.length) continue;
    const rows = await model.findMany({
      where: { projectId: pid, id: { in: ids } },
      select: { id: true, version: true },
    });
    for (const r of rows) out.set(itemKey(entityType, r.id), r.version);
  }
  return out;
}

async function roundItems(req, pid, docId, versions, visibleItems) {
  const visible = new Set(visibleItems.map(({ entityType, row }) => itemKey(entityType, row.id)));
  const refs = [];
  for (const [nodeId, snapshot] of Object.entries(versions)) {
    const entityType =
      snapshot.kind === 'requirement' ? 'requirement' : snapshot.kind === 'testItem' ? 'testcase' : null;
    if (entityType && snapshot.itemVersion != null && visible.has(itemKey(entityType, snapshot.itemId)))
      refs.push({
        nodeId,
        entityType,
        itemId: snapshot.itemId,
        itemVersion: snapshot.itemVersion,
        nodeVersion: snapshot.version,
      });
  }
  if (!refs.length) return [];
  const level = currentClearance() ?? 1;
  const perms = await userPermissions(prisma, req);
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  return prisma.$queryRaw`
    SELECT s."entityType", s."itemId" AS "entityId", s."itemVersion", v.data->>'text_id' AS code,
           COALESCE(v.data->>'title', '') AS title,
           GREATEST(n."clearanceLevel", nv."clearanceLevel", v."clearanceLevel", r."clearanceLevel", t."clearanceLevel") AS "clearanceLevel"
      FROM jsonb_to_recordset(${JSON.stringify(refs)}::jsonb)
        AS s("nodeId" text, "entityType" text, "itemId" text, "itemVersion" integer, "nodeVersion" integer)
      JOIN "DocumentNode" n ON n."documentId" = ${docId} AND n."projectId" = ${pid}
       AND (CASE WHEN s."entityType" = 'requirement' THEN n."requirementId" ELSE n."testCaseId" END) = s."itemId"
      JOIN "ItemVersion" v ON v."projectId" = n."projectId" AND v."itemKind" = s."entityType"
       AND v."itemId" = s."itemId" AND v.version = s."itemVersion"
      JOIN "ItemVersion" nv ON nv."projectId" = n."projectId" AND nv."itemKind" = 'documentNode'
       AND nv."itemId" = s."nodeId" AND nv.version = s."nodeVersion"
      LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."projectId" = n."projectId" AND r."deletedAt" IS NULL
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."projectId" = n."projectId" AND t."deletedAt" IS NULL
     WHERE GREATEST(n."clearanceLevel", nv."clearanceLevel", v."clearanceLevel", r."clearanceLevel", t."clearanceLevel") <= ${level}
       AND (CASE WHEN s."entityType" = 'requirement' THEN r.type = ANY(${reqTypes}::text[]) AND v.data->>'type' = ANY(${reqTypes}::text[])
                 ELSE t.type = ANY(${testTypes}::text[]) AND v.data->>'type' = ANY(${testTypes}::text[]) END)
     ORDER BY code, s."itemId"`;
}

async function roundSignOff(req, pid, doc, round, visibleItems) {
  const ids = [...new Set([round.sentById, ...round.approverIds].filter(Boolean))];
  const [users, rows] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    roundItems(req, pid, doc.id, round.reportVersions, visibleItems),
  ]);
  const names = new Map(users.map(({ id, name }) => [id, name]));
  const byUser = new Map(round.decisions.map((decision) => [decision.userId, decision]));
  const approvers = round.approverIds.map((id) => {
    const d = byUser.get(id);
    return {
      id,
      name: names.get(id) ?? id,
      decision: d?.decision ?? DECISION.PENDING,
      decidedAt: d?.decidedAt ?? null,
      signature: !d ? 'none' : !d.signedAt ? 'unsigned' : d.invalidatedAt ? 'stale' : 'signed',
      signedAt: d?.signedAt ?? null,
      signatureMeaning: d?.signatureMeaning ?? null,
      invalidatedAt: d?.invalidatedAt ?? null,
      batchId: null,
      comment: d?.comment ?? null,
    };
  });
  const completed = round.status === 'completed';
  return {
    round: { id: round.id, no: round.no, status: round.status, completedAt: round.completedAt },
    sentAt: round.sentAt,
    sentByName: names.get(round.sentById) ?? null,
    dueAt: round.dueAt,
    approverNames: approvers.map((a) => a.name),
    clearanceLevel: rows.reduce((level, row) => Math.max(level, row.clearanceLevel), doc.clearanceLevel ?? 1),
    rows: rows.map(({ clearanceLevel: _clearance, ...row }) => ({
      ...row,
      approvalStatus: completed ? 'Approved' : 'Pending',
      approvers,
    })),
    totals: {
      items: rows.length,
      approved: completed ? rows.length : 0,
      open: completed ? 0 : rows.length,
      decisions: approvers.filter((a) => a.decision !== DECISION.PENDING).length,
      signed: approvers.filter((a) => a.signature === 'signed').length,
      batched: 0,
    },
  };
}

/** Ozetin verisi (json bicimi; html / xlsx bundan uretilir). */
export async function buildSignOff(req, pid, docId) {
  const doc = await loadDocument(pid, docId);
  const [items, round, project] = await Promise.all([
    documentItems(req, pid, doc),
    prisma.$transaction(
      async (tx) => {
        const found = await tx.documentApprovalRound.findFirst({
          where: { projectId: pid, documentId: doc.id },
          orderBy: { no: 'desc' },
          include: { decisions: { where: { projectId: pid, documentId: doc.id } } },
        });
        if (!found) return null;
        // Açık turun içeriği kararlarla aynı okuma anından gelir. Kapalı turun kanıtı sabittir.
        const reportVersions =
          found.status === 'open' ? await snapshotOf(tx, doc.id) : (found.endVersions ?? found.startVersions ?? {});
        return { ...found, reportVersions };
      },
      { isolationLevel: 'RepeatableRead' },
    ),
    prisma.project.findUnique({ where: { id: pid }, select: { name: true } }),
  ]);
  const meta = {
    documentId: doc.id,
    documentCode: doc.code,
    documentTitle: doc.title,
    projectName: project?.name ?? '',
    generatedAt: new Date(),
  };
  if (round) return { ...meta, ...(await roundSignOff(req, pid, doc, round, items)) };

  const [policy, { pools }, deadline] = await Promise.all([
    getApprovalPolicy(prisma, pid),
    poolsFor(prisma, pid, items),
    deadlineOf(prisma, pid, 'document', doc.id),
  ]);
  const list = doc.approverIds || [];
  const evaluated = await summaries(prisma, pid, items, list, policy, pools);
  const [batches, versions] = await Promise.all([batchIds(prisma, pid, items), versionsOf(prisma, pid, items)]);
  const sender = doc.approvalSentById
    ? await prisma.user.findUnique({ where: { id: doc.approvalSentById }, select: { name: true } })
    : null;
  const totals = { items: 0, approved: 0, open: 0, decisions: 0, signed: 0, batched: 0 };
  let level = doc.clearanceLevel ?? 1;
  const rows = [];
  for (const x of evaluated) {
    const votes = new Map(x.votes.map((v) => [v.voterId, v]));
    const approvers = x.summary.rows
      .filter((r) => r.required || r.decision !== DECISION.PENDING)
      .map((r) => {
        const vote = votes.get(r.voterId);
        const decided = r.decision !== DECISION.PENDING;
        const version = versions.get(itemKey(x.entityType, x.row.id));
        const signature = !decided
          ? 'none'
          : !vote?.signedAt
            ? 'unsigned'
            : vote.signedContentVersion != null && version != null && vote.signedContentVersion !== version
              ? 'stale'
              : 'signed';
        const batchId = decided ? (batches.get(`${x.entityType}:${x.row.id}:${r.voterId}`) ?? null) : null;
        if (decided) totals.decisions += 1;
        if (signature === 'signed') totals.signed += 1;
        if (batchId) totals.batched += 1;
        return {
          id: r.voterId,
          name: r.name,
          decision: r.decision,
          decidedAt: decided ? r.votedAt : null,
          signature,
          signedAt: r.signedAt ?? null,
          batchId,
          comment: r.comment ?? null,
        };
      });
    totals.items += 1;
    if (x.row.approvalStatus === 'Approved') totals.approved += 1;
    else totals.open += 1;
    level = Math.max(level, x.row.clearanceLevel ?? 1);
    rows.push({
      entityType: x.entityType,
      entityId: x.row.id,
      code: x.row.text_id,
      title: x.row.title || '',
      approvalStatus: x.row.approvalStatus === 'Approved' ? 'Approved' : 'Pending',
      approvers,
    });
  }
  return {
    ...meta,
    sentAt: doc.approvalSentAt,
    sentByName: sender?.name ?? null,
    dueAt: deadline?.dueAt ?? null,
    approverNames: list.map((id) => evaluated.flatMap((x) => x.summary.rows).find((r) => r.voterId === id)?.name ?? id),
    clearanceLevel: level,
    rows,
    totals,
  };
}

function signOffHtml(data, lang) {
  const t = T[lang];
  const mk = esc(markText(DOC_L[lang], data.clearanceLevel));
  const meta = [
    [t.project, data.projectName],
    [t.document, `${data.documentCode} — ${data.documentTitle}`],
    [t.date, localMinute(data.generatedAt)],
    [t.sentBy, data.sentByName || t.none],
    [t.sentAt, localMinute(data.sentAt) || t.none],
    [t.due, data.dueAt ? dueDay(data.dueAt) : t.none],
    ...(data.round ? [[t.round, data.round.no]] : []),
    [t.approvers, data.approverNames.join(', ') || t.none],
  ];
  let body = '';
  for (const r of data.rows) {
    const n = Math.max(1, r.approvers.length);
    const head = `<td rowspan="${n}" class="code">${esc(r.code)}</td><td rowspan="${n}">${esc(r.title)}</td><td rowspan="${n}">${esc(r.itemVersion ?? t.none)}</td><td rowspan="${n}">${esc(t.st[r.approvalStatus])}</td>`;
    if (!r.approvers.length) {
      body += `<tr>${head}<td colspan="6">${t.none}</td></tr>`;
      continue;
    }
    r.approvers.forEach((a, i) => {
      body +=
        `<tr>${i === 0 ? head : ''}<td>${esc(a.name)}</td><td>${esc(t.dec[a.decision] || a.decision)}</td>` +
        `<td>${esc(localMinute(a.decidedAt) || t.none)}</td><td>${esc(t.sig[a.signature])}${a.signedAt ? ` (${esc(localMinute(a.signedAt))})` : ''}</td>` +
        `<td class="code">${esc(a.batchId || t.none)}</td><td>${esc(a.comment || '')}</td></tr>`;
    });
  }
  const totals = Object.entries(data.totals)
    .map(([k, v]) => `<tr><td class="k">${esc(t.tot[k])}</td><td>${v}</td></tr>`)
    .join('');
  return (
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${esc(`${data.documentCode} — ${t.title}`)}</title><style>` +
    ':root{color-scheme:light}*{box-sizing:border-box}' +
    'body{font:11pt/1.45 Calibri,Arial,sans-serif;color:#111;margin:0;padding:36px 32px 60px;background:#fff}' +
    '.mark{position:fixed;left:0;right:0;text-align:center;color:#c00000;font-weight:700;font-size:9pt;letter-spacing:.04em;background:#fff}' +
    '.mark.top{top:0;padding:6px 0}.mark.bottom{bottom:0;padding:6px 0}' +
    'h1{color:#1f3864;font-size:17pt;margin:.4em 0}h2{color:#1f3864;font-size:13pt;margin:1em 0 .3em}' +
    'table{border-collapse:collapse;width:100%;margin:.3em 0 .8em;font-size:9.5pt}' +
    'th,td{border:1px solid #a6a6a6;padding:3px 6px;text-align:left;vertical-align:top}' +
    'thead th{background:#d9e2f3}td.k{background:#ededed;font-weight:700;width:30%}.meta{width:70%}' +
    '.code{font-family:Consolas,monospace;white-space:nowrap}.hint{color:#666;font-size:9pt}' +
    '@page{size:A4 landscape;margin:18mm 12mm}' +
    '@media print{body{padding:0}.hint{display:none}tr{break-inside:avoid}thead{display:table-header-group}}' +
    `</style></head><body><div class="mark top">${mk}</div><div class="mark bottom">${mk}</div>` +
    `<div class="hint">${esc(t.printHint)}</div><h1>${esc(t.title)}</h1>` +
    `<table class="meta"><tbody>${meta.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` +
    `<table><thead><tr><th>${esc(t.item)}</th><th>${esc(t.itemTitle)}</th><th>${esc(t.itemVersion)}</th><th>${esc(t.status)}</th><th>${esc(t.approver)}</th>` +
    `<th>${esc(t.decision)}</th><th>${esc(t.decidedAt)}</th><th>${esc(t.signature)}</th><th>${esc(t.batch)}</th><th>${esc(t.comment)}</th></tr></thead>` +
    `<tbody>${body}</tbody></table><h2>${esc(t.totals)}</h2><table class="meta"><tbody>${totals}</tbody></table></body></html>`
  );
}

async function writeXlsx(res, data, lang) {
  const t = T[lang];
  const sheet = lang === 'en' ? 'Sign-off' : 'İmza özeti';
  const sumSheet = lang === 'en' ? 'Totals' : 'Toplamlar';
  const xlsx = new XlsxStreamWriter(res, [sheet, sumSheet]);
  await xlsx.start();
  await xlsx.addSheet(
    sheet,
    { widths: [16, 40, 16, 22, 18, 18, 22, 24, 40, 16, 18], freezeHeader: true },
    async (s) => {
      await s.addRow([markText(DOC_L[lang], data.clearanceLevel)]);
      await s.addRow(
        [
          t.item,
          t.itemTitle,
          t.status,
          t.approver,
          t.decision,
          t.decidedAt,
          t.signature,
          t.batch,
          t.comment,
          t.itemVersion,
          t.signedAt,
        ],
        XLSX_STYLE.HEADER_BLUE,
      );
      for (const r of data.rows) {
        const list = r.approvers.length ? r.approvers : [null];
        for (const a of list)
          await s.addRow([
            r.code,
            r.title,
            t.st[r.approvalStatus],
            a?.name ?? '',
            a ? t.dec[a.decision] || a.decision : '',
            a ? localMinute(a.decidedAt) : '',
            a ? t.sig[a.signature] : '',
            a?.batchId ?? '',
            a?.comment ?? '',
            r.itemVersion ?? '',
            localMinute(a?.signedAt),
          ]);
      }
    },
  );
  await xlsx.addSheet(sumSheet, { widths: [32, 12] }, async (s) => {
    await s.addRow([t.totals, ''], XLSX_STYLE.HEADER_BLUE);
    if (data.round) await s.addRow([t.round, data.round.no]);
    await s.addRow([t.due, data.dueAt ? dueDay(data.dueAt) : t.none]);
    for (const [k, v] of Object.entries(data.totals)) await s.addRow([t.tot[k], v]);
  });
  await xlsx.finish();
}

export async function signOffReport(req, res) {
  const pid = req.params.pid;
  const format = String(req.query.format || 'json').toLowerCase();
  if (!['json', 'html', 'xlsx'].includes(format))
    throw bad("format 'json', 'html' ya da 'xlsx' olmalıdır.", 400, 'INVALID_FORMAT');
  const lang = req.query.lang === 'en' ? 'en' : 'tr';
  if (format !== 'json') await assertDocumentExport(prisma, req, req.params.docId);
  const data = await buildSignOff(req, pid, req.params.docId);
  res.setHeader('Cache-Control', 'no-store');
  if (format === 'json') return res.json(data);
  await projectTx(pid, async (tx) => {
    const project = await tx.project.findUnique({ where: { id: pid }, select: { archivedAt: true } });
    if (!project || project.archivedAt) return;
    await tx.auditLog.create({
      data: {
        projectId: pid,
        action: 'EXPORT',
        entityType: 'spec-document',
        entityId: data.documentId,
        textId: data.documentCode,
        actor: actorOf(req),
        field: format,
        clearanceLevel: data.clearanceLevel,
        message: `${data.documentCode} onay imza özeti dışa aktarıldı (${format}).`,
      },
    });
  });
  const base = `Onay_Imza_Ozeti_${safeFileName(data.documentCode)}_${localDay()}`;
  if (format === 'html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `inline; filename="${base}.html"`);
    return res.send(signOffHtml(data, lang));
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  await writeXlsx(res, data, lang);
}
