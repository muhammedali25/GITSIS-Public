// ============================================================================
//  linkMatrix.js — V6 "Bağ matrisi": satır modeli (saf; veritabanı yok).
//
//  Girdi `g` = chainGraph.loadProjectGraph(...) sonucu (ya da auditPackageBuild'in
//  dondurulmuş grafiği). g yalnız SQL gizlilik + çöp kutusu + okuma izni
//  süzgecinden geçmiş satırları taşır; burada hiçbir şey okunup Express'te
//  süzülmez. Gizli bir üst / alt / bağ ucu / test sessizce yoktur.
//
//  Mevcut saf üreticiler KOPYALANMAZ, çağrılır:
//    - verificationRows (chainReports.js): yöntem, doğrulayan maddeler, doğrulama,
//      etkinlikler, işaretler — her gereksinim çapası için.
//    - traceabilityRows (chainReports.js): "Her zincir bir satır" satırları (çok seviyeli
//      ayrıştırma, seviye atlayan bağ, 'other' hariç, alt sistem gruplaması).
//    - complianceRowFields (compliance.js): gereksinimin uyum alanları ve uyarıları.
//
//  rows: 'item'  -> çapa başına bir satır (gereksinim ya da test maddesi)
//  rows: 'chain' -> madde -> sistem -> alt sistem -> test yolu başına bir satır
//
//  Özet, eksik ve uyum süzgeçlerinden ÖNCE hesaplanır (bugünkü doğrulama ve uyum
//  matrisi kuralı); yöntem süzgeci bugünkü doğrulama matrisinde olduğu gibi kapsamı
//  daraltır (özetten önce).
// ============================================================================
import { bad, PLANNED_METHODS, plannedMethodKeys } from './chainCommon.js';
import { byTextId } from './chainGraph.js';
import { traceabilityRows, verificationRows } from './chainReports.js';
import { complianceRowFields, COMPLIANCE_STATUSES } from './compliance.js';
import { featuresOf } from './docTypeFeatures.js';
import {
  gapOf,
  expectsChild,
  GAP_KEYS,
  ITEM_FLAG_KEYS,
  cellsFor,
  printedHeadingLevel,
  resolveColumns,
  rowContributors,
} from './matrixColumns.js';

const MAX_SCOPE_DOCUMENTS = 200;
const LEVELS = ['user', 'system', 'subsystem', 'other'];
const DOCUMENT_COLUMN = /(^|\.)document$|\.ref$/;

/**
 * Belge tipinin uyum izlenip izlenmediği: docTypeFeatures.featuresOf(type).complianceTracked
 * (rol varsayılanı: yalnız müşteri rolü; tip satırının `features` alanı ezebilir).
 */
export function complianceTrackedType(g, typeKey) {
  const t = g.typeByKey?.get(typeKey) || { role: g.roleOf?.get(typeKey) };
  return featuresOf(t).complianceTracked === true;
}
const complianceTrackedDoc = (g, documentId) => {
  const d = documentId ? g.docById.get(documentId) : null;
  return Boolean(d && complianceTrackedType(g, d.typeKey));
};

/**
 * Belge çifti kapsamı (hazır görünüm `pair`): `documentIds = [satır belgesi, karşı belge]` ya da
 * `{ fromDocumentId, toDocumentId, reverse? }` (varsayılan satırlar TO belgesi; reverse ile FROM).
 * Çift olmayan kapsam olduğu gibi döner.
 */
export function pairScope(scope) {
  const s = scope || {};
  const explicit = s.fromDocumentId != null || s.toDocumentId != null;
  if (!s.pair && !explicit) return s;
  let ids = s.documentIds;
  if (explicit) {
    const ok = (x) => typeof x === 'string' && x.length > 0 && x.length <= 128;
    if (!ok(s.fromDocumentId) || !ok(s.toDocumentId))
      throw bad('Belge çifti için fromDocumentId ve toDocumentId gerekir.', 400, 'MATRIX_BAD_SCOPE');
    ids = s.reverse === true ? [s.fromDocumentId, s.toDocumentId] : [s.toDocumentId, s.fromDocumentId];
  }
  if (!Array.isArray(ids) || ids.length !== 2 || ids.some((x) => typeof x !== 'string' || !x) || ids[0] === ids[1])
    throw bad('Belge çifti matrisi iki ayrı belge ister.', 400, 'MATRIX_BAD_SCOPE');
  return {
    ...s,
    pair: true,
    documentIds: [...ids],
    includeDescendants: false,
    customer: false,
    requirementDocs: false,
  };
}

function checkScope(spec) {
  const s = pairScope(spec.scope);
  if (s.documentIds != null) {
    if (
      !Array.isArray(s.documentIds) ||
      s.documentIds.length > MAX_SCOPE_DOCUMENTS ||
      s.documentIds.some((x) => typeof x !== 'string' || !x)
    )
      throw bad('Kapsamdaki belge listesi geçersiz.', 400, 'MATRIX_BAD_SCOPE');
  }
  const hasDocs = Array.isArray(s.documentIds) && s.documentIds.length > 0;
  if (s.mine && (hasDocs || !s.requirementDocs || s.customer || s.includeTests))
    throw bad('Kişisel kapsam yalnız gereksinim belgeleriyle kullanılabilir.', 400, 'MATRIX_BAD_SCOPE');
  if (!hasDocs && !s.customer && !s.requirementDocs)
    throw bad('Kapsam seçilmelidir (belge, müşteri belgeleri ya da gereksinim belgeleri).', 400, 'MATRIX_BAD_SCOPE');
  if (s.level != null && !LEVELS.includes(s.level)) throw bad('Kapsam seviyesi geçersiz.', 400, 'MATRIX_BAD_SCOPE');
  if (s.type != null && typeof s.type !== 'string') throw bad('Kapsam tipi geçersiz.', 400, 'MATRIX_BAD_SCOPE');
  const method = spec.filters?.method ?? null;
  if (method != null && !PLANNED_METHODS.includes(method))
    throw bad('Doğrulama yöntemi geçersiz.', 400, 'INVALID_METHOD');
  if ((spec.rows || 'item') === 'chain' && !s.customer)
    throw bad('"Her zincir bir satır" yalnız müşteri belgeleri kapsamında kullanılır.', 400, 'MATRIX_BAD_SCOPE');
  return { s, hasDocs, method };
}

/** Kapsamdaki belgeler (+ alt belgeler, döngüye dayanıklı); görünmeyen belge 404. */
export function scopeDocuments(g, documentIds, { includeDescendants = false } = {}) {
  for (const id of documentIds) if (!g.docById.has(id)) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  const out = new Set(documentIds);
  if (includeDescendants) {
    const kids = new Map();
    for (const d of g.docs) {
      if (!d.parentDocumentId) continue;
      if (!kids.has(d.parentDocumentId)) kids.set(d.parentDocumentId, []);
      kids.get(d.parentDocumentId).push(d.id);
    }
    const stack = [...documentIds];
    while (stack.length) {
      const id = stack.pop();
      for (const k of kids.get(id) || []) {
        if (out.has(k)) continue;
        out.add(k);
        stack.push(k);
      }
    }
  }
  return out;
}

const rank = (g, docId) => g.docOrder?.get(docId) ?? Number.MAX_SAFE_INTEGER;

/** Test -> onu doğrulayan görünür gereksinimler (text_id sırası; belge tablosu kuralı). */
function verifiedByMap(g) {
  const m = new Map();
  for (const [reqId, list] of g.verifiers)
    for (const v of list) {
      if (!g.testById.has(v.testId) || !g.reqById.has(reqId)) continue;
      if (!m.has(v.testId)) m.set(v.testId, new Set());
      m.get(v.testId).add(reqId);
    }
  const out = new Map();
  for (const [t, set] of m)
    out.set(
      t,
      [...set]
        .map((id) => g.reqById.get(id))
        .sort(byTextId)
        .map((r) => r.id),
    );
  return out;
}

/**
 * Satırlar.
 * @param {object} g     grafik
 * @param {{rows?:'item'|'chain', scope:object, filters?:object}} spec
 * @param {{activityCoverage?:Map, openDefects?:Map, unassigned?:Set, openComments?:Set, tbd?:Set, mineDocumentIds?:Set}} extras
 * @returns {{rows:object[], meta:{trace?:object, userIds:string[], documentIds:string[]}}}
 */
export function matrixRows(g, spec, extras = {}) {
  const { s, hasDocs, method } = checkScope(spec);
  const users = new Map();
  const shape = spec.rows === 'chain' ? 'chain' : 'item';
  const docSet = hasDocs
    ? scopeDocuments(g, s.documentIds, { includeDescendants: Boolean(s.includeDescendants) })
    : null;
  const meta = { userIds: [], documentIds: docSet ? [...docSet] : [] };
  const complianceCache = new Map();
  const complianceFor = (reqId, node = null) => {
    if (!complianceCache.has(reqId)) complianceCache.set(reqId, complianceRowFields(g, reqId, users, node));
    return complianceCache.get(reqId);
  };
  const openDefectsOf = (id) => extras.openDefects?.get(id) || 0;
  const itemMarks = (id) => ({
    unassigned: Boolean(extras.unassigned?.has(id)),
    openComments: Boolean(extras.openComments?.has(id)),
    tbd: Boolean(extras.tbd?.has(id)),
  });
  const levelOk = (x) => !s.level || (g.model?.levelOf?.(x.type) ?? null) === s.level;
  const typeOk = (x) => !s.type || x.type === s.type;

  if (shape === 'chain') {
    // Müşteri belgeleri; belge süzgeci varsa her belge için traceabilityRows (bugünkü tek-belge kuralı).
    const targets = docSet ? g.docs.filter((d) => docSet.has(d.id)).map((d) => d.id) : [null];
    const rows = [];
    const trace = { clauses: 0, clausesWithoutSystem: 0, systemWithoutSubsystem: 0, leavesWithoutTest: 0, rows: 0 };
    const keys = new Map();
    for (const customerDocumentId of targets) {
      const out = traceabilityRows(g, { customerDocumentId });
      for (const k of Object.keys(trace)) trace[k] += out.summary[k] || 0;
      for (const x of out.rows) {
        const leaf = x.subsystemRequirement || x.system || x.clause;
        if (method && !plannedMethodKeys(x.method || '').includes(method)) continue;
        const base = `c:${x.clause.id}:${x.system?.id || '-'}:${x.subsystemRequirement?.id || '-'}:${x.test?.id || '-'}`;
        const n = (keys.get(base) || 0) + 1;
        keys.set(base, n);
        const p = g.placement.get(x.clause.id);
        const isClause = complianceTrackedDoc(g, p?.documentId);
        rows.push({
          rowKey: n > 1 ? `${base}#${n}` : base,
          mode: 'chain',
          kind: 'requirement',
          itemId: x.clause.id,
          nodeId: p?.nodeId ?? null,
          documentId: p?.documentId ?? null,
          item: g.reqById.get(x.clause.id),
          isCustomerClause: isClause,
          compliance: isClause ? complianceFor(x.clause.id) : null,
          clauseNo: x.clause.clauseNo ?? null,
          chain: x,
          span: { clause: x.clause.id, system: x.system?.id ?? null, subsystem: x.subsystemRequirement?.id ?? null },
          openDefects: openDefectsOf(leaf.id),
        });
      }
    }
    meta.trace = trace;
    meta.userIds = [...users.keys()];
    return { rows, meta };
  }

  // --- Öğe modu: çapalar -----------------------------------------------------
  const pairDoc = s.pair ? s.documentIds[1] : null;
  if (s.pair) meta.pair = { documentId: s.documentIds[0], otherDocumentId: pairDoc };
  const anchors = []; // { kind, id, node? }
  const seen = new Set();
  const add = (kind, id, node = null) => {
    const key = `${kind}:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    anchors.push({ kind, id, node });
  };
  if (s.customer) {
    // Uyum matrisi kuralı: uyum izlenen belgelerdeki gereksinim düğümleri, belge düğüm sırası.
    const customerDocs = g.docs.filter((d) => complianceTrackedType(g, d.typeKey) && (!docSet || docSet.has(d.id)));
    if (docSet && !customerDocs.length) {
      throw bad('Uyum matrisi yalnız müşteri isterleri belgesi için üretilir.', 400, 'NOT_CUSTOMER_DOCUMENT');
    }
    for (const d of customerDocs)
      for (const n of g.outlines.get(d.id) || []) {
        if (n.kind !== 'requirement' || !n.requirementId || !g.reqById.has(n.requirementId)) continue;
        add('requirement', n.requirementId, n);
      }
  } else if (docSet) {
    // Belge çifti: yalnız satır belgesi (ilk belge) çapadır; karşı belge sütunlardadır.
    const docs = s.pair
      ? g.docs.filter((d) => d.id === s.documentIds[0])
      : g.docs.filter((d) => docSet.has(d.id)).sort((a, b) => rank(g, a.id) - rank(g, b.id));
    for (const d of docs)
      for (const n of g.outlines.get(d.id) || []) {
        if (n.kind === 'requirement' && n.requirementId && g.reqById.has(n.requirementId))
          add('requirement', n.requirementId, n);
        else if (s.includeTests && n.kind === 'testItem' && n.testCaseId && g.testById.has(n.testCaseId))
          add('testItem', n.testCaseId, n);
      }
  } else {
    // Doğrulama matrisi kuralı: tüm görünür gereksinimler, öğe sırası (yerleşmemişler sonda).
    let reqs = [...g.reqs];
    if (s.mine) reqs = reqs.filter((r) => extras.mineDocumentIds?.has(g.placement.get(r.id)?.documentId));
    if (s.placedOnly) reqs = reqs.filter((r) => g.placement.get(r.id)?.documentId);
    reqs.sort(g.itemOrder);
    for (const r of reqs) add('requirement', r.id);
  }

  const vrows = new Map(verificationRows(g, { activityCoverage: extras.activityCoverage }).rows.map((x) => [x.id, x]));
  const verifiedBy = verifiedByMap(g);
  const rows = [];
  for (const a of anchors) {
    const p = g.placement.get(a.id);
    if (a.kind === 'requirement') {
      const r = g.reqById.get(a.id);
      if (!levelOk(r) || !typeOk(r)) continue;
      const ver = vrows.get(r.id) || null;
      if (method && !(ver?.effectiveMethods || []).includes(method)) continue;
      const isClause = complianceTrackedDoc(g, p?.documentId);
      // Belge TİDM'si salt okunur uyum hücrelerini de taşır. isCustomerClause
      // yalnız izlenen tiplerde doğru kalır (editHandles yazma kapısı).
      const showCompliance = isClause || (spec.preset === 'tidm' && docSet?.has(p?.documentId));
      rows.push({
        rowKey: `r:${r.id}`,
        mode: 'item',
        kind: 'requirement',
        itemId: r.id,
        nodeId: p?.nodeId ?? null,
        documentId: p?.documentId ?? null,
        item: r,
        isCustomerClause: isClause,
        compliance: showCompliance ? complianceFor(r.id, a.node) : null,
        clauseNo: (a.node ? a.node.clauseNo : p?.clauseNo) || r.attributes?.clause_no || null,
        ver,
        openDefects: openDefectsOf(r.id),
        marks: itemMarks(r.id),
        ...(pairDoc ? { pairDocumentId: pairDoc } : {}),
      });
    } else {
      const t = g.testById.get(a.id);
      if (!levelOk(t) || !typeOk(t)) continue;
      if (method && !plannedMethodKeys(t.verificationMethod || '').includes(method)) continue;
      rows.push({
        rowKey: `t:${t.id}`,
        mode: 'item',
        kind: 'testItem',
        itemId: t.id,
        nodeId: p?.nodeId ?? null,
        documentId: p?.documentId ?? null,
        item: t,
        isCustomerClause: false,
        compliance: null,
        clauseNo: p?.clauseNo ?? null,
        ver: null,
        verifiedReqIds: verifiedBy.get(t.id) || [],
        openDefects: openDefectsOf(t.id),
        marks: itemMarks(t.id),
        ...(pairDoc ? { pairDocumentId: pairDoc } : {}),
      });
    }
  }
  meta.userIds = [...users.keys()];
  return { rows, meta };
}

function complianceSummary(rows) {
  const clauseRows = [];
  const seen = new Set();
  for (const r of rows)
    if (r.compliance && !seen.has(r.itemId)) {
      seen.add(r.itemId);
      clauseRows.push(r);
    }
  if (!clauseRows.length) return null;
  const byStatus = Object.fromEntries(COMPLIANCE_STATUSES.map((s) => [s, 0]));
  const warnings = {};
  for (const r of clauseRows) {
    byStatus[r.compliance.compliance.status] += 1;
    for (const w of r.compliance.warnings) warnings[w] = (warnings[w] || 0) + 1;
  }
  return { total: clauseRows.length, byStatus, warnings };
}

/**
 * Özet (eksik ve uyum süzgeçlerinden önce; yalnız görünür satırlar).
 * Öğe modunda gereksinim alanları verificationRows özetiyle aynıdır.
 */
export function matrixSummary(rows, spec, meta = {}, g = null) {
  const compliance = complianceSummary(rows);
  if ((spec?.rows || 'item') === 'chain') {
    const counts = { noMethod: 0, noTest: 0, noChild: 0, suspect: 0, anyGap: 0, openDefects: 0 };
    const keys = Object.keys(counts);
    for (const row of rows) {
      for (const key of keys) if (gapOf(row, key, g)) counts[key] += 1;
    }
    return {
      chains: rows.length,
      ...(meta.trace || {}),
      ...counts,
      ...(compliance ? { compliance } : {}),
    };
  }
  const summary = {
    anchors: rows.length,
    requirements: 0,
    testItems: 0,
    noMethod: 0,
    noTest: 0,
    noVerifyingItem: 0,
    noChild: 0,
    noParent: 0,
    noLink: 0,
    anyGap: 0,
    ...(g ? { suspect: 0 } : {}),
    openDefects: 0,
    ...Object.fromEntries(ITEM_FLAG_KEYS.map((k) => [k, 0])),
    byMethod: Object.fromEntries(PLANNED_METHODS.map((k) => [k, 0])),
    byRequirementStatus: {},
    byVerification: {},
  };
  for (const r of rows) {
    if (r.openDefects > 0) summary.openDefects += 1;
    for (const k of ITEM_FLAG_KEYS) if (gapOf(r, k, g)) summary[k] += 1;
    if (g && gapOf(r, 'noChild', g)) summary.noChild += 1;
    if (g && gapOf(r, 'noParent', g)) summary.noParent += 1;
    if (g && gapOf(r, 'noLink', g)) summary.noLink += 1;
    if (g && gapOf(r, 'suspect', g)) summary.suspect += 1;
    if (gapOf(r, 'anyGap', g)) summary.anyGap += 1;
    if (r.kind !== 'requirement') {
      summary.testItems += 1;
      continue;
    }
    summary.requirements += 1;
    const v = r.ver;
    if (!v) continue;
    if (v.flags.noMethod) summary.noMethod += 1;
    if (v.flags.noVerifyingItem) {
      summary.noTest += 1;
      summary.noVerifyingItem += 1;
    }
    for (const m of v.effectiveMethods) if (summary.byMethod[m] !== undefined) summary.byMethod[m] += 1;
    summary.byRequirementStatus[v.requirementStatus] = (summary.byRequirementStatus[v.requirementStatus] || 0) + 1;
    summary.byVerification[v.verification] = (summary.byVerification[v.verification] || 0) + 1;
  }
  summary.byStatus = summary.byRequirementStatus;
  // Kapsamda altı beklenen madde yoksa ekran "alt maddesi yok" süzgecini göstermez.
  if (g) summary.expectsChild = rows.some((r) => expectsChild(g, r));
  // Belge çifti: karşı belgede bağı olmayan satırlar (yalnız çift kapsamında sayılır).
  if (meta.pair && g) summary.noPair = rows.filter((r) => gapOf(r, 'noPair', g)).length;
  if (compliance) summary.compliance = compliance;
  return summary;
}

/** Eksik süzgeçleri (VE). Bilinmeyen -> 400 MATRIX_BAD_GAP. */
export function applyGaps(rows, gaps, g) {
  if (gaps == null) return rows;
  if (!Array.isArray(gaps)) throw bad('gaps bir liste olmalıdır.', 400, 'MATRIX_BAD_GAP', { unknown: [] });
  const unknown = gaps.filter((x) => !GAP_KEYS.includes(x));
  if (unknown.length)
    throw bad(`Bilinmeyen eksik süzgeci: ${unknown.join(', ')}.`, 400, 'MATRIX_BAD_GAP', {
      unknown: unknown.map(String),
    });
  if (!gaps.length) return rows;
  return rows.filter((r) => gaps.every((gap) => gapOf(r, gap, g)));
}

/** Uyum süzgeçleri (bugünkü /compliance kuralı): durum listesi, uyarı, sorumlu. */
export function applyFilters(rows, filters = {}) {
  let out = rows;
  const f = filters || {};
  if (f.complianceStatus != null) {
    const want = Array.isArray(f.complianceStatus) ? f.complianceStatus : String(f.complianceStatus).split(',');
    if (want.some((x) => !COMPLIANCE_STATUSES.includes(x)))
      throw bad(`Uyum durumu ${COMPLIANCE_STATUSES.join(' | ')} olmalıdır.`, 400, 'INVALID_STATUS');
    out = out.filter((r) => r.compliance && want.includes(r.compliance.compliance.status));
  }
  if (f.responsibleId)
    out = out.filter((r) => r.compliance && r.compliance.compliance.responsibleId === String(f.responsibleId));
  if (f.warning) out = out.filter((r) => r.compliance && r.compliance.warnings.includes(String(f.warning)));
  return out;
}

/** Seçilen sütunlara hücre veren TÜM öğeler (çapa, üstler, altlar, bağ uçları, yol uğrakları, testler). */
export function contributingItemIds(rows, columns, ctx) {
  const ids = new Set();
  for (const r of rows) for (const id of rowContributors(r, columns, ctx)) ids.add(id);
  return ids;
}

/** `*.document` / `*.ref` sütunlarında adı geçen belgeler. */
export function contributingDocumentIds(rows, columns, ctx) {
  const docCols = columns.filter((c) => DOCUMENT_COLUMN.test(c.key));
  const out = new Set();
  for (const r of rows)
    for (const c of docCols) {
      const ids = c.key === 'item.document' ? [r.itemId] : c.contributes(r, ctx) || [];
      for (const id of ids) {
        const d = ctx.g.placement.get(id)?.documentId;
        if (d) out.add(d);
      }
    }
  return out;
}

/**
 * Çıktı damgası: katkıda bulunan öğelerin, onların düğümlerinin, yazılan bölüm başlıklarının ve adı geçen belgelerin EN YÜKSEK
 * etiketi (uyum kaydının etiketi maddesininkidir; çapa her zaman katkıdadır). En az 1.
 * Test / belge / düğüm etiketi için grafik `withLabels` ile okunmuş olmalıdır.
 */
export function matrixMarking(rows, columns, ctx) {
  const { g } = ctx;
  let level = 1;
  const bump = (v) => {
    if (Number.isInteger(v) && v > level) level = v;
  };
  for (const id of contributingItemIds(rows, columns, ctx)) {
    bump((g.reqById.get(id) || g.testById.get(id))?.clearanceLevel);
    bump(g.placement.get(id)?.nodeClearance);
  }
  for (const d of contributingDocumentIds(rows, columns, ctx)) bump(g.docById.get(d)?.clearanceLevel);
  for (const r of rows) bump(printedHeadingLevel(r, columns, ctx));
  return Math.min(level, 5);
}

/** Tıklama için referanslar: sütun -> [{ id, text_id, documentId, nodeId }]. */
function refsFor(row, columns, ctx) {
  const refs = {};
  for (const c of columns) {
    const ids = c.contributes(row, ctx) || [];
    if (!ids.length) continue;
    refs[c.key] = ids.map((id) => {
      const x = ctx.g.reqById.get(id) || ctx.g.testById.get(id);
      const p = ctx.g.placement.get(id);
      return { id, text_id: x?.text_id ?? null, documentId: p?.documentId ?? null, nodeId: p?.nodeId ?? null };
    });
  }
  return refs;
}

/**
 * Metin sütununda tablo ya da görsel olan maddenin zengin (sunucuca temizlenmiş) HTML'i: düz metin hücresi
 * tabloyu ve görseli düşürür. Yalnız bunlar varsa gönderilir (yükü büyütmez).
 */
/** Fix 12: hücre başına zengin HTML üst sınırı; aşarsa `rich` yerine `richTruncated: true` gider (düz metne düşülür). */
export const MAX_RICH_CELL_HTML = 20000;

function richCellsFor(row, columns) {
  const x = row.mode === 'chain' ? null : row.item;
  const html = x && typeof x.description === 'string' ? x.description : '';
  if (!html || !/<(table|img)/i.test(html)) return null;
  if (!columns.some((c) => c.key === 'item.text')) return null;
  if (html.length > MAX_RICH_CELL_HTML) return { truncated: true };
  return {
    rich: { 'item.text': { html, entityType: row.kind === 'testItem' ? 'testcase' : 'requirement', id: row.itemId } },
  };
}

/** JSON satır görünümü (hücreler + tıklama referansları). */
export function rowView(row, columns, ctx) {
  const richInfo = richCellsFor(row, columns);
  return {
    ...(richInfo?.rich ? { rich: richInfo.rich } : {}),
    ...(richInfo?.truncated ? { richTruncated: true } : {}),
    rowKey: row.rowKey,
    itemId: row.itemId,
    nodeId: row.nodeId,
    documentId: row.documentId,
    kind: row.kind,
    isCustomerClause: row.isCustomerClause,
    ...(row.span ? { span: row.span } : {}),
    cells: cellsFor(row, columns, ctx),
    refs: refsFor(row, columns, ctx),
  };
}

/**
 * Tam boru hattı (saf): sütunları doğrula, satırları kur, özeti çıkar, eksik ve uyum süzgeçlerini uygula.
 * @param {object} g
 * @param {{rows:string, scope:object, columns:string[], gaps?:string[], filters?:object, display?:object}} spec
 * @param {object} extras  { activityCoverage?, openDefects?, workflowStates? }
 * @param {{lang?:string, userNames?:Map, lifecycleInUse?:boolean, attributes?:object[]}} opts
 */
export function buildMatrix(g, spec, extras = {}, opts = {}) {
  const columns = resolveColumns(spec.columns, {
    rows: spec.rows,
    model: g.model,
    attributes: opts.attributes,
    lifecycleInUse: opts.lifecycleInUse,
  });
  const { rows, meta } = matrixRows(g, spec, extras);
  const summary = matrixSummary(rows, spec, meta, g);
  const filtered = applyFilters(applyGaps(rows, spec.gaps ?? [], g), spec.filters);
  const ctx = {
    g,
    lang: opts.lang === 'en' ? 'en' : 'tr',
    display: spec.display || {},
    userNames: opts.userNames || new Map(),
    extras,
  };
  return { columns, rows: filtered, summary, meta, ctx };
}
