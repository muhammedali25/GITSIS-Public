// ============================================================================
//  ingestion.js — Faz 1 (IP-1.5): musteri belgesinden madde cikarma onerisi,
//  ayiklama (triage) ve kesinlestirme (commit); yeni revizyonda fark.
//
//  Yollar (/api/projects/:pid altinda; izin: ingest_document):
//    POST   /ingestions                    { sourceDocumentId, previousDocumentId?, ruleSetId? | rules?, tableMaps? } -> oneri
//    POST   /ingestion/tables              { sourceDocumentId } -> belgedeki baslikli tablolar + sutun rol onerisi (2.2)
//    GET    /ingestions                    oneri listesi (aday maddeler olmadan; sinirli)
//    GET    /ingestions/:id                oneri + aday maddeler
//    PATCH  /ingestions/:id/candidates     { ops:[...], expectedVersion? } ayiklama
//    POST   /ingestions/:id/commit         { typeKey?, title?, code?, clearanceLevel?, versionLabel?, undecided? }
//    DELETE /ingestions/:id                oneriyi at (status=discarded)
//
//  Akis: kutuphanedeki dosyanin KARARLI metni (extractedText) clauseSplitter
//  ile aday maddelere bolunur (DOCX baslik stili ve PDF sayfa ipuclariyla).
//  Metin katmani yoksa (taranmis PDF) oneri `ocr_required` olur; kayitli bir
//  OCR saglayicisi (textProviders.js) varsa metin oradan alinir. Kesinlestirme
//  tek transaction'da (proje kilidi) "Musteri Isterleri" belgesini kaynak
//  yapisiyla olusturur: basliklar heading, kabul edilen maddeler User
//  Requirement (sourceDocumentId/sourceQuote/sourceStart/sourceEnd +
//  `clause_no` ozniteligi), bilgi maddeleri text, karar verilmemisler clause
//  dugumu. previousDocumentId verilirse (yeni revizyon) madde numarasi / metin
//  ile eslenir: yeni / degisen / ayni / kaldirilan; mevcut belge guncellenir,
//  kopya olusturulmaz.
// ============================================================================
import { documentClassFor } from './documentClassification.js';
import { recordImportTx } from './importUndoRecord.js';
import express from 'express';
import { createHash } from 'node:crypto';
import { decodeEntities } from './richText.js';
import { logger } from './logger.js';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  authorNameOf,
  createRequirementTx,
  reasonOf,
  DEFAULT_DOCUMENT_VERSION_LABEL,
} from './chainCommon.js';
import { splitClauses, normalizeForMatch, deriveTitle, classifyText, describeTables } from './clauseSplitter.js';
import { runExtractTask } from './extractWorker.js';
import { EXTRACT_LIMITS } from './documentText.js';
import { getOcrProvider, needsOcr } from './textProviders.js';
import { canReplaceText, loadDocForOcr, requestOcr, ocrResultOf } from './ocrJobs.js';
import {
  assertTypeRepeatable,
  buildOutline,
  resolveCode,
  registerCode,
  siblings,
  createCustomDocumentTypeTx,
  ensureRulesAfterPlacementTx,
  assertNarrativeEditable,
  narrativeLocks,
  assertNodeKindAllowed,
  DOC_NODE_MAX,
  MAX_NODE_DEPTH,
} from './specDocuments.js';
import { assertEditable, assertEditableMany } from './editLocks.js';
import { revisionDocumentForWrite } from './revisionDocument.js';
import { notifyAppendixRevisionTx } from './documentAppendix.js';
import { headingForWrite, matchHeadings } from './ingestionHeadings.js';
import { keyAfter } from './sortKey.js';
import { createTestCaseTx } from './itemCreate.js';
import { validateAndMergeAttributes } from './attributes.js';
import { nextTextIdBatch } from './idGen.js';
import { nextTdk28Ids } from './tdk28.js';
import { componentKeyOf, currentModel, setCurrentModel } from './dataModel.js';
import {
  captureRevisionScope,
  guardedIngestion,
  guardedIngestions,
  withIngestionReader,
} from './ingestionRevisionScope.js';
import { withAccessScope } from './access.js';
import { markSuspectForContentChange } from './versioning.js';
import { recomputeStatusesBulk } from './cascade.js';
import { wordDiff } from './wordDiff.js';
import { itemUpdater } from './itemUpdaters.js';
import { computeImpact } from './impactEngine.js';
import { allowedTypes, permits, userPermissions } from './permissions.js';
import { createDraftChangeRequest } from './changeRequests.js';
import { normalizeRules, unmatchedOf, MAX_TABLE_MAPS } from './captureRules.js';
import {
  candidateRichPlan,
  compareImageUses,
  imageDigestAt,
  markRichCandidates,
  invalidateCandidateRich,
  summarizeCandidateRich,
} from './docxIngestionRich.js';
import {
  candidateBody,
  loadDocxMaterial,
  lockDocxMaterial,
  readDocxMaterial,
  withRichCandidate,
} from './docxIngestionAssets.js';
import { containsRetainedRich } from './roundTripRich.js';
import { featuresOf } from './docTypeFeatures.js';
import { prepareCmsNumber, consumeCmsNumber } from './cmsNumbers.js';
import { planPictures } from './ingestionPictures.js';
import { effective, sourceInventory, transferPlan, transferSummary, UNDECIDED_MODES } from './ingestionTransfer.js';
import { testRevisionRows } from './ingestionTestRows.js';
import { reviewTests, applyTestRevision } from './ingestionTestRevision.js';

export const INGEST_MAX_CANDIDATES = 5000;
export const INGEST_LIST_MAX = 200;
export const CLAUSE_NO_ATTRIBUTE = 'clause_no';
const DECISIONS = ['requirement', 'information', 'heading', 'reject', 'clause'];

// --- 7a: yakalama kurallari ------------------------------------------------------
/** Istekteki kural kaynagi: { rules } (satir ici) | { ruleSetId } | onceki belgenin kural seti. */
export async function resolveCaptureRules(db, pid, body, previous) {
  const base = await resolveBaseRules(db, pid, body, previous);
  // 2.2: içe aktarma ekranında seçilen sütun eşlemeleri kural kaynağının ÜSTÜNE eklenir (kural seti
  // kaydetmek gerekmez). Eşleme yoksa davranış öncekiyle birebir aynıdır.
  if (body.tableMaps === undefined || body.tableMaps === null) return base;
  if (!Array.isArray(body.tableMaps) || body.tableMaps.length > MAX_TABLE_MAPS)
    throw bad(`tableMaps en fazla ${MAX_TABLE_MAPS} öğeli dizi olmalı.`, 400, 'INVALID_RULES');
  if (!body.tableMaps.length) return base;
  const raw = base.rules ? { ...base.rules } : {};
  const ownTables = Array.isArray(raw.tables) ? raw.tables : [];
  const maps = body.tableMaps.map((t, i) => ({
    ...(t && typeof t === 'object' ? t : {}),
    id: `map-${i + 1}`,
    strictHeaders: true,
    rowsAreClauses: t?.rowsAreClauses !== false,
  }));
  try {
    return { rules: normalizeRules({ ...raw, tables: [...maps, ...ownTables] }), set: base.set };
  } catch (e) {
    throw bad(e.message, 400, 'INVALID_RULES');
  }
}

async function resolveBaseRules(db, pid, body, previous) {
  if (body.rules !== undefined && body.rules !== null) {
    try {
      return { rules: normalizeRules(body.rules), set: null };
    } catch (e) {
      throw bad(e.message, 400, 'INVALID_RULES');
    }
  }
  const id = body.ruleSetId || previous?.captureRuleSetId || null;
  if (!id) return { rules: null, set: null };
  const set = await db.captureRuleSet.findFirst({ where: { id: String(id), projectId: pid } });
  if (!set) {
    if (body.ruleSetId) throw bad('Yakalama kural seti bulunamadı.', 404, 'RULE_SET_NOT_FOUND');
    return { rules: null, set: null };
  }
  return { rules: normalizeRules(set.rules), set };
}

/** Özel kurallar ve büyük belgeler zaman ve bellek sınırıyla işçi sürecinde ayrıştırılır. */
export async function runSplit(text, hints, rules) {
  const opts = { lineMeta: hints.lineMeta, pageStarts: hints.pageStarts, maxCandidates: INGEST_MAX_CANDIDATES };
  try {
    if (!rules && text.length < 65536 && (opts.lineMeta?.length || 0) < 1000) return splitClauses(text, opts);
    return await runExtractTask(
      'split-clauses',
      { text, ...opts, rules },
      { timeoutMs: EXTRACT_LIMITS.timeoutMs, maxMemoryMb: EXTRACT_LIMITS.maxMemoryMb },
    );
  } catch (e) {
    if (e.code === 'TOO_MANY_CANDIDATES') throw bad(e.message, 413, 'TOO_MANY_CANDIDATES');
    if (e.code === 'EXTRACT_LIMIT')
      throw bad(`Kurallar süre veya bellek sınırını aştı: ${e.message}`, 422, 'RULES_TIMEOUT');
    throw e;
  }
}

/** Yakalanan oznitelikler icin eksik tanimlari (text) ayni transaction'da olusturur. */
async function ensureCapturedAttributes(tx, pid, candidates, actor, entityType = 'requirement') {
  const keys = new Set();
  // 2.2: içe aktarma ekranında seçilen sütun başlığı yeni tanımın görünen adı olur.
  const labels = new Map();
  for (const c of candidates) {
    for (const k of Object.keys(c.attributes || {})) keys.add(k);
    for (const [k, v] of Object.entries(c.attributeLabels || {}))
      if (typeof v === 'string' && v.trim() && !labels.has(k)) labels.set(k, v.trim().slice(0, 100));
  }
  if (!keys.size) return new Map();
  const existing = await tx.attributeDefinition.findMany({
    where: { projectId: pid, key: { in: [...keys] } },
  });
  const have = new Map(existing.map((d) => [d.key, d]));
  for (const def of existing) {
    if (def.entityType !== 'both' && def.entityType !== entityType) {
      throw bad(
        `“${def.label}” özniteliği bu madde türüne uygulanamaz. Sütun için başka bir anahtar seçin.`,
        409,
        'ATTRIBUTE_KEY_CONFLICT',
      );
    }
  }
  let order = await tx.attributeDefinition.count({ where: { projectId: pid } });
  for (const key of keys) {
    if (have.has(key)) continue;
    const created = await tx.attributeDefinition.create({
      data: {
        projectId: pid,
        entityType,
        key,
        label: labels.get(key) || key,
        dataType: 'text',
        order: order++,
      },
    });
    have.set(key, created);
    await audit(tx, pid, {
      action: 'ATTRIBUTE_CREATE',
      entityType: 'attribute',
      entityId: created.id,
      actor,
      message: `Öznitelik oluşturuldu: ${labels.get(key) || key} (yakalama kuralı).`,
    });
  }
  return have;
}
const capturedAttrs = (c) => (c.attributes && typeof c.attributes === 'object' ? c.attributes : {});

function capturedTestAttributes(candidate, definitions) {
  const attrs = capturedAttrs(candidate);
  const defs = Object.keys(attrs).map((key) => definitions.get(key));
  try {
    return validateAndMergeAttributes(defs, attrs);
  } catch (error) {
    if (!error.attributeCode) throw error;
    throw bad(error.message, error.status, error.attributeCode);
  }
}

/**
 * K2-3: revizyon onerisinde hedef belge anlati kilitli mi (`previousDocumentLocked`; kesinlestirme
 * 409 DOCUMENT_APPROVED verir). Taslak olmayan ya da revizyon olmayan oneride alan yazilmaz.
 */
async function withRevisionLock(pid, view) {
  if (!view.previousDocumentId || view.status !== 'draft') return view;
  const doc = await prisma.document.findFirst({
    where: { id: view.previousDocumentId, projectId: pid },
    select: { id: true, typeKey: true },
  });
  const locked = doc ? ((await narrativeLocks(prisma, pid, [doc])).get(doc.id) ?? false) : false;
  return { ...view, previousDocumentLocked: locked };
}

const publicSummary = ({
  _docxSourceDigest,
  _targetDigest,
  _revisionReadScope,
  _revisionDiscardReason,
  ...summary
} = {}) => summary;
const proposalView = (p, { withCandidates = false } = {}) => ({
  id: p.id,
  projectId: p.projectId,
  status: p.status,
  sourceDocumentId: p.sourceDocumentId,
  sourceFileName: p.sourceFileName,
  previousDocumentId: p.previousDocumentId,
  targetDocumentId: p.targetDocumentId,
  textSource: p.textSource,
  captureRuleSetId: p.captureRuleSetId ?? null,
  captureRuleSetVersion: p.captureRuleSetVersion ?? null,
  summary: {
    ...publicSummary(p.summary),
    ...(withCandidates && p.summary?.rich && !p.summary.transfer && p.candidates
      ? transferSummary(p.candidates, { warnings: p.summary.rich.warnings })
      : {}),
  },
  version: p.version,
  clearanceLevel: p.clearanceLevel,
  createdBy: p.createdBy,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
  committedAt: p.committedAt,
  committedBy: p.committedBy,
  ...(withCandidates ? { candidates: p.candidates } : {}),
});

function summarize(candidates, extra = {}) {
  // requirement / information / heading / rejected / undecided = KULLANICI KARARLARI (triyaj);
  // suggested = siniflandiricinin onerisi; decided = kararlarin ayni sayilari acik adla (6. madde).
  const s = {
    total: candidates.length,
    requirement: 0,
    information: 0,
    heading: 0,
    undecided: 0,
    rejected: 0,
    ...extra,
  };
  const sug = { requirement: 0, information: 0, heading: 0 };
  for (const c of candidates) {
    sug[c.classification] = (sug[c.classification] || 0) + 1;
    if (!c.decision) s.undecided += 1;
    else if (c.decision === 'reject') s.rejected += 1;
    else if (s[c.decision] !== undefined) s[c.decision] += 1;
  }
  s.suggested = sug;
  s.decided = {
    requirement: s.requirement,
    information: s.information,
    heading: s.heading,
    rejected: s.rejected,
    undecided: s.undecided,
  };
  return s;
}

/** PDF sayfa baslangiclari: sayfa metinleri birlesik metinde sirayla aranir. */
function pageStartsOf(text, pages) {
  const starts = [];
  let cursor = 0;
  for (const p of pages) {
    const probe = String(p || '')
      .trim()
      .slice(0, 40);
    if (!probe) {
      starts.push(cursor);
      continue;
    }
    const at = text.indexOf(probe, cursor);
    if (at < 0) return null;
    starts.push(at);
    cursor = at + probe.length;
  }
  return starts;
}

async function structureHints(file, text, preserveOffsets = false) {
  try {
    const limits = { maxTextChars: EXTRACT_LIMITS.maxTextChars, maxPdfPages: EXTRACT_LIMITS.maxPdfPages };
    if (file.ext === '.docx') {
      const r = await runExtractTask(
        'docx-rich-source',
        { buffer: new Uint8Array(file.content), limits, ...(preserveOffsets ? { storedText: text } : {}) },
        { timeoutMs: EXTRACT_LIMITS.timeoutMs, maxMemoryMb: EXTRACT_LIMITS.maxMemoryMb },
      );
      // Yalniz ayni metni uretiyorsa (kararli metin) ipuclari kullanilir.
      const fresh = String(r.text).replace(/\r\n/g, '\n');
      if (fresh === text) return { lineMeta: r.lineMeta, rich: r.rich || unverifiedDocx() };
      // 2.3: okuyucu iyileşti (ör. iç içe tablo); saklı metin eski okuyucunun. Çağıran tazeleyebilir.
      return {
        rich: unverifiedDocx(),
        freshText: fresh,
        freshHints: { lineMeta: r.lineMeta, rich: r.rich || unverifiedDocx() },
      };
    }
    if (file.ext === '.pdf') {
      const r = await runExtractTask(
        'pdf-pages',
        { buffer: new Uint8Array(file.content), limits },
        { timeoutMs: EXTRACT_LIMITS.timeoutMs, maxMemoryMb: EXTRACT_LIMITS.maxMemoryMb },
      );
      const empty = r.pagesWithoutText ?? r.pages.flatMap((p, i) => (p.trim() ? [] : [i + 1]));
      return {
        pageStarts: r.pageStarts && r.pages.join('\n\n') === text ? r.pageStarts : null,
        numPages: r.numPages,
        pdf: {
          pageCount: r.numPages,
          emptyPages: empty.length,
          pagesWithoutText: empty.slice(0, 20),
          unverified: !r.pageStarts || r.pages.join('\n\n') !== text,
        },
      };
    }
  } catch {
    // Ipucu alinamazsa bolme yine yapilir (yalniz duz metinle).
  }
  return file.ext === '.docx' ? { rich: unverifiedDocx() } : file.ext === '.pdf' ? { pdf: { unverified: true } } : {};
}

const unverifiedDocx = () => ({ warnings: ['DOCX_RICH_UNVERIFIED'], units: [] });

/**
 * 2.3: dosyanın metni + yapı ipuçları. Word dosyasının saklı metni eski okuyucuyla çıkarılmışsa (ör. iç içe
 * tablo satırları dağılmış) ve dosyadan henüz gereksinim oluşturulmamışsa saklı metin yenisiyle değiştirilir.
 * Gereksinim ya da kesinleşmiş içe alma varsa dokunulmaz: kaynak alıntılarının konumları saklı metne bağlıdır.
 */
async function textAndHints(file) {
  const text = String(file.extractedText || '');
  const hints = await structureHints(file, text);
  const hiddenMismatch = hints.freshHints?.rich?.warnings?.includes('DOCX_HIDDEN_CONTENT');
  const hiddenError = () =>
    bad(
      'Eski Word metninde gizli içerik bulunabilir. Dosyayı yeni bir kaynak olarak yükleyin.',
      409,
      'DOCX_HIDDEN_CONTENT',
    );
  if (hiddenMismatch && !hints.freshText?.trim()) throw hiddenError();
  if (hints.freshText === undefined || !hints.freshText.trim()) {
    const { freshText: _t, freshHints: _h, ...rest } = hints;
    return { text, hints: rest };
  }
  const upd = await projectTx(file.projectId, async (tx) => {
    // Existence only. Even a draft or a hidden/deleted item can depend on the old offsets.
    if (!(await withAccessScope(5, () => canReplaceText(tx, file.projectId, file.id)))) return { count: 0 };
    return tx.projectDocument.updateMany({
      where: { id: file.id, projectId: file.projectId, extractedText: file.extractedText },
      data: { extractedText: hints.freshText },
    });
  });
  if (!upd.count) {
    if (hiddenMismatch) throw hiddenError();
    const preserved = await structureHints(file, text, true);
    if (preserved.freshHints?.rich?.warnings?.includes('DOCX_HIDDEN_CONTENT')) throw hiddenError();
    return { text, hints: { lineMeta: preserved.lineMeta, rich: preserved.rich || unverifiedDocx() } };
  }
  file.extractedText = hints.freshText;
  return { text: hints.freshText, hints: hints.freshHints };
}

// --- Revizyon farki (7a: kararli anahtar, benzerlik, tasima / bolme / birlestirme) --------
const matchKey = (no, text) => (no ? `no:${normalizeForMatch(no)}` : `tx:${normalizeForMatch(text)}`);
export const REVISION_SIMILARITY = 0.6;
const tokensOf = (s) =>
  normalizeForMatch(s)
    .split(' ')
    .filter((w) => w.length > 1);
function dice(a, b) {
  if (!a.length || !b.length) return 0;
  const B = new Map();
  for (const w of b) B.set(w, (B.get(w) || 0) + 1);
  let common = 0;
  for (const w of a) {
    const n = B.get(w);
    if (n) {
      common += 1;
      B.set(w, n - 1);
    }
  }
  return (2 * common) / (a.length + b.length);
}
/** a'nin kelimelerinin b icinde bulunma orani. */
function containment(a, b) {
  if (!a.length) return 0;
  const B = new Set(b);
  return a.filter((w) => B.has(w)).length / a.length;
}
const flat = (t) =>
  String(t)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Revision matching uses every placement; filtering the previous document would
// turn omitted matches into false additions and removals.
async function assertRichRevisionAccess(tx, pid, docId, rich) {
  const writable = new Set(allowedTypes(rich.permissions, 'write', 'requirement'));
  const types = allowedTypes(rich.permissions, 'read', 'requirement').filter((key) => writable.has(key));
  const [scope] = await tx.$queryRaw`
    WITH placements AS MATERIALIZED (
      SELECT n."projectId",n.kind,n."clearanceLevel",n."requirementId" FROM "DocumentNode" n
      WHERE n."documentId"=${docId} AND n.kind IN ('requirement','text','clause','heading') FOR SHARE
    ), subjects AS MATERIALIZED (
      SELECT r.id,r.type,r."clearanceLevel",r."deletedAt",r."projectId" FROM "Requirement" r
      WHERE r.id IN (SELECT "requirementId" FROM placements) FOR SHARE
    )
    SELECT EXISTS(SELECT id FROM "Document" WHERE id=${docId} AND "projectId"=${pid}
      AND "clearanceLevel"<=${rich.level} FOR SHARE) AND NOT EXISTS (
      SELECT 1 FROM placements n LEFT JOIN subjects r ON r.id=n."requirementId"
      WHERE n."projectId"<>${pid} OR n."clearanceLevel">${rich.level}
        OR ((n.kind='requirement' OR n."requirementId" IS NOT NULL)
          AND (r.id IS NULL OR r."projectId"<>${pid} OR r."deletedAt" IS NOT NULL
            OR r."clearanceLevel">${rich.level} OR NOT (r.type=ANY(${types}::text[]))))
    ) AS authorized`;
  if (!scope.authorized) throw bad('Önceki belgeye erişim doğrulanamadı.', 403, 'PERMISSION_DENIED');
}

async function previousItems(db, docId) {
  const nodes = await db.documentNode.findMany({
    where: { documentId: docId, kind: { in: ['requirement', 'text', 'clause', 'heading'] } },
    orderBy: { id: 'asc' },
    include: {
      requirement: {
        select: {
          id: true,
          text_id: true,
          type: true,
          title: true,
          description: true,
          clearanceLevel: true,
          locked: true,
          attributes: true,
          version: true,
        },
      },
    },
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return nodes.map((n) => ({
    node: n,
    clauseNo: n.clauseNo || n.requirement?.attributes?.[CLAUSE_NO_ATTRIBUTE] || '',
    text: n.kind === 'heading' ? n.heading || '' : n.requirement ? n.requirement.description : n.body || '',
    section: n.parentNodeId ? normalizeForMatch(byId.get(n.parentNodeId)?.heading || '') : '',
  }));
}

// Compare the exact projection the user reviewed. Scope proofs control visibility,
// not content identity. Keep this independent from their immutable database contract.
function targetDigest(items) {
  const hash = createHash('sha256');
  for (const { node, text, clauseNo } of items) {
    hash.update(
      JSON.stringify([
        node.id,
        node.parentNodeId,
        node.kind,
        node.sortKey,
        node.version,
        node.requirementId,
        node.requirement?.version,
        node.requirement?.title,
        node.attributes?.sourceRemoved,
        clauseNo,
        text,
      ]),
    );
  }
  return hash.digest('hex');
}

function requireSameTarget(proposal, items) {
  if (!proposal.summary?._targetDigest || targetDigest(items) !== proposal.summary._targetDigest)
    throw bad(
      'Hedef belge önizlemeden sonra değişti. Yeni bir karşılaştırma oluşturun.',
      409,
      'REVISION_TARGET_CHANGED',
    );
}

/**
 * Adaylari onceki belgeyle karsilastirir; candidate.diff ve kaldirilanlar.
 * Eslesme sirasi: (1) madde numarasi, (2) ayni metin (numara degismis = yeniden numaralanmis),
 * (3) benzerlik >= threshold (Dice, kelime), (4) bolme: onceki madde birden cok yeni adaya,
 * (5) birlestirme: birden cok onceki madde tek adaya. Eslesen ama bolumu (ust baslik) degisen
 * madde `moved: true` tasir. Degisen her madde kelime duzeyi fark (wordDiff) icerir.
 */
function computeDiff(candidates, prev, { threshold = REVISION_SIMILARITY } = {}) {
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1)
    throw bad('Benzerlik eşiği 0’dan büyük ve en fazla 1 olmalıdır.', 400, 'INVALID_FIELD');
  const items = prev.filter((p) => p.node.kind !== 'heading' && !p.node.attributes?.sourceRemoved);
  const byNo = new Map();
  const byText = new Map();
  const index = (map, key, item) => map.set(key, map.has(key) ? null : item);
  const incoming = new Map();
  for (const p of items) {
    p.tokens = tokensOf(flat(p.text));
    if (p.clauseNo) index(byNo, matchKey(p.clauseNo), p);
    index(byText, matchKey('', flat(p.text)), p);
  }
  const matched = new Set();
  const counts = { new: 0, changed: 0, unchanged: 0, removed: 0, moved: 0, renumbered: 0, split: 0, merged: 0 };
  const eligible = (c) =>
    !(c.classification === 'heading' && !c.decision) && c.decision !== 'heading' && c.decision !== 'reject';
  const open = [];
  const setMatch = (c, p, how) => {
    matched.add(p.node.id);
    // Normalisation is useful for locating a clause but would equate ≤ with ≥,
    // +40 with -40 and engineering units such as mV and MV.
    const same =
      decodeEntities(flat(p.text)).replace(/\s+/g, ' ').trim() === String(c.text).replace(/\s+/g, ' ').trim();
    const section = normalizeForMatch(c.section || '');
    const moved = Boolean(p.section && section && p.section !== section);
    const renumbered = Boolean(
      p.clauseNo && c.fullClauseNo && normalizeForMatch(p.clauseNo) !== normalizeForMatch(c.fullClauseNo),
    );
    c.diff = {
      status: same ? 'unchanged' : 'changed',
      match: how,
      nodeId: p.node.id,
      requirementId: p.node.requirementId,
      textId: p.node.requirement?.text_id ?? null,
      previousClauseNo: p.clauseNo || '',
      ...(moved ? { moved: true } : {}),
      ...(renumbered ? { renumbered: true } : {}),
      ...(how === 'similarity' ? { similarity: Math.round(dice(tokensOf(c.text), p.tokens) * 100) / 100 } : {}),
      previousText: same ? undefined : flat(p.text).slice(0, 2000),
      ...(!same && (flat(p.text).length > 20000 || c.text.length > 20000) ? { diffTruncated: true } : {}),
      ...(same
        ? {}
        : { wordDiff: wordDiff(flat(p.text).slice(0, 20000), String(c.text).slice(0, 20000), { html: false }) }),
      locked: Boolean(p.node.requirement?.locked),
    };
    counts[same ? 'unchanged' : 'changed'] += 1;
    if (moved || renumbered) counts.moved += 1;
  };
  for (const c of candidates) {
    if (eligible(c) && c.fullClauseNo) index(incoming, matchKey(c.fullClauseNo), c);
  }
  const headingReview = matchHeadings(candidates, prev);
  let ambiguous = headingReview.ambiguous;
  if (headingReview.changes.length) counts.headingChanges = headingReview.changes;
  if (threshold !== REVISION_SIMILARITY) counts.similarityThreshold = threshold;
  // A rejection of a similarity/merge match must retain its confirmed target even
  // after more PATCHes, when the diff itself no longer exists. Never trust UI IDs.
  const itemIds = new Set(items.map((p) => p.node.id));
  for (const c of candidates) {
    if (c.decision !== 'reject') {
      delete c.retainedNodeIds;
      continue;
    }
    const kept = c.retainedNodeIds ?? [c.diff?.nodeId, ...(c.diff?.mergedFrom ?? [])];
    c.retainedNodeIds = kept.filter((id) => itemIds.has(id));
    for (const id of c.retainedNodeIds) matched.add(id);
  }
  for (const c of candidates) {
    c.diff = null;
    if (!eligible(c)) {
      // Rejecting a proposed replacement keeps the old placement and its links.
      if (c.decision === 'reject' && !c.retainedNodeIds.length) {
        const keep = (c.fullClauseNo && byNo.get(matchKey(c.fullClauseNo))) || byText.get(matchKey('', c.text));
        if (keep) matched.add(keep.node.id);
      }
      continue;
    }
    const noKey = c.fullClauseNo ? matchKey(c.fullClauseNo) : null;
    if (noKey && (byNo.get(noKey) === null || incoming.get(noKey) === null)) {
      c.diff = { status: 'new', ambiguous: true };
      ambiguous++;
      continue;
    }
    let p = noKey ? byNo.get(noKey) : null;
    if (p && matched.has(p.node.id)) p = null;
    if (p) {
      setMatch(c, p, 'clauseNo');
      continue;
    }
    const t = byText.get(matchKey('', c.text));
    if (t === null) {
      c.diff = { status: 'new', ambiguous: true };
      ambiguous++;
      continue;
    }
    if (t && !matched.has(t.node.id)) {
      setMatch(c, t, 'text');
      continue;
    }
    open.push(c);
  }
  const rest = () => items.filter((x) => !matched.has(x.node.id));
  // Unmatched rows alone need a quadratic fuzzy comparison. Stop before allocating
  // an unbounded list of pairs rather than guessing additions and removals.
  if (open.length * rest().length > 250000)
    throw bad(
      'Karşılaştırılacak çok fazla eşleşmemiş madde var. Madde numaralarını kontrol edin veya kaynak dosyayı bölün.',
      413,
      'REVISION_MATCH_LIMIT',
    );
  let remaining = open;
  // (3) bolme: onceki maddenin metni birden cok yeni adaya dagilmis
  for (const p of rest()) {
    const parts = remaining.filter((c) => {
      const ct = tokensOf(c.text);
      return ct.length >= 3 && containment(ct, p.tokens) >= 0.8;
    });
    if (parts.length < 2) continue;
    const cover = containment(
      p.tokens,
      parts.flatMap((c) => tokensOf(c.text)),
    );
    if (cover < 0.7) continue;
    setMatch(parts[0], p, 'split');
    parts[0].diff.status = 'split';
    parts[0].diff.splitInto = parts.map((c) => c.id);
    if (parts[0].diff.previousText === undefined) counts.unchanged -= 1;
    else counts.changed -= 1;
    counts.split += 1;
    for (const c of parts.slice(1)) {
      c.diff = { status: 'new', splitFrom: p.node.id, splitFromTextId: p.node.requirement?.text_id ?? null };
      counts.new += 1;
    }
    remaining = remaining.filter((c) => !parts.includes(c));
  }
  // (4) birlestirme: birden cok onceki madde tek adayda
  const mergedAway = new Map();
  let outlineRank;
  for (const c of remaining) {
    const ct = tokensOf(c.text);
    const parts = rest().filter((p) => p.tokens.length >= 3 && containment(p.tokens, ct) >= 0.8);
    if (parts.length < 2) continue;
    if (
      containment(
        ct,
        parts.flatMap((p) => p.tokens),
      ) < 0.7
    )
      continue;
    // Keep the first placement in document order. UUID order is only for the target digest.
    if (!outlineRank) {
      const outline = buildOutline(prev.map((p) => p.node));
      outlineRank = new Map(outline.map((node, i) => [node.id, i]));
    }
    if (parts.some((p) => !outlineRank.has(p.node.id)))
      throw bad('Birleştirilecek maddelerin sırası doğrulanamadı.', 409, 'REVISION_AMBIGUOUS');
    parts.sort((a, b) => outlineRank.get(a.node.id) - outlineRank.get(b.node.id));
    setMatch(c, parts[0], 'merge');
    if (c.diff.previousText === undefined) counts.unchanged -= 1;
    else counts.changed -= 1;
    c.diff.status = 'merged';
    c.diff.mergedFrom = parts.map((p) => p.node.id);
    counts.merged += 1;
    for (const p of parts.slice(1)) {
      matched.add(p.node.id);
      mergedAway.set(p.node.id, c.id);
    }
  }
  remaining = remaining.filter((c) => !c.diff);
  // (5) benzerlik: en iyi ciftler once
  const pairs = [];
  const unpaired = rest();
  for (const c of remaining) {
    const ct = tokensOf(c.text);
    for (const p of unpaired) {
      const sim = dice(ct, p.tokens);
      if (sim >= threshold) pairs.push({ c, p, sim });
    }
  }
  pairs.sort((a, b) => b.sim - a.sim);
  const used = new Set();
  for (const { c, p } of pairs) {
    if (used.has(c.id) || matched.has(p.node.id)) continue;
    used.add(c.id);
    setMatch(c, p, 'similarity');
  }
  remaining = remaining.filter((c) => !used.has(c.id));
  for (const c of remaining) {
    if (c.diff) continue;
    c.diff = { status: 'new' };
    counts.new += 1;
  }
  const removed = items
    .filter((p) => !matched.has(p.node.id) || mergedAway.has(p.node.id))
    .map((p) => ({
      nodeId: p.node.id,
      requirementId: p.node.requirementId,
      textId: p.node.requirement?.text_id ?? null,
      clauseNo: p.clauseNo || '',
      text: flat(p.text).slice(0, 300),
      ...(mergedAway.has(p.node.id) ? { mergedInto: mergedAway.get(p.node.id) } : {}),
    }));
  // Sayaclar son durumlardan (bolme/birlestirme ara sayaclari burada kesinlesir).
  for (const k of ['new', 'changed', 'unchanged', 'split', 'merged', 'moved', 'renumbered']) counts[k] = 0;
  for (const c of candidates) {
    if (!c.diff) continue;
    counts[c.diff.status] += 1;
    // `moved` (geriye uyumlu): bolumu ya da numarasi degisen; `renumbered`: yalniz numarasi degisen.
    if ((c.diff.moved || c.diff.renumbered) && ['changed', 'unchanged'].includes(c.diff.status)) counts.moved += 1;
    if (c.diff.renumbered && ['changed', 'unchanged'].includes(c.diff.status)) counts.renumbered += 1;
  }
  counts.removed = removed.length;
  if (ambiguous) counts.ambiguous = ambiguous;
  return { counts, removed };
}

function loadProposal(req, pid, id) {
  return prisma.$transaction((tx) =>
    withIngestionReader(tx, req, pid, (scoped) => guardedIngestion(tx, scoped, pid, id)),
  );
}
const assertDraft = (p) => {
  if (p.status !== 'draft')
    throw bad(`Öneri “${p.status}” durumunda. Yalnızca taslak öneriler değiştirilebilir.`, 409, 'INGESTION_NOT_DRAFT');
};

async function ensureClauseAttribute(tx, pid) {
  const have = await tx.attributeDefinition.findFirst({
    where: { projectId: pid, key: CLAUSE_NO_ATTRIBUTE, entityType: { in: ['requirement', 'both'] } },
  });
  if (!have)
    await tx.attributeDefinition.create({
      data: {
        projectId: pid,
        entityType: 'requirement',
        key: CLAUSE_NO_ATTRIBUTE,
        label: 'Müşteri Madde No',
        dataType: 'text',
        order: 90,
      },
    });
}

// --- Ayiklama islemleri ------------------------------------------------------------
function applyOps(candidates, ops, sourceText) {
  const list = candidates.map((c) => ({ ...c }));
  // Decisions change frequently, order changes only on split/merge.
  let positions;
  const find = (id) => {
    positions ??= new Map(list.map((c, i) => [c.id, i]));
    const i = positions.get(id);
    if (i === undefined) throw bad(`Aday bulunamadı: ${String(id).slice(0, 40)}`, 400, 'CANDIDATE_NOT_FOUND');
    return i;
  };
  let nextSeq = list.reduce((m, c) => Math.max(m, Number(String(c.id).slice(1)) || 0), 0) + 1;
  const setDecision = (c, d) => {
    if (d !== null && !DECISIONS.includes(d))
      throw bad(`decision değeri ${DECISIONS.join(' | ')} veya null olmalıdır.`, 400, 'INVALID_DECISION');
    c.decision = d;
  };
  for (const op of ops) {
    if (!op || typeof op !== 'object') throw bad('Geçersiz işlem.', 400, 'INVALID_OP');
    if (op.op === 'set') {
      const c = list[find(op.id)];
      if (op.decision !== undefined) setDecision(c, op.decision);
      if (op.level !== undefined) {
        if (!Number.isInteger(op.level) || op.level < 1 || op.level > 9)
          throw bad('Başlık düzeyi 1 ile 9 arasında olmalıdır.', 400, 'INVALID_FIELD');
        c.level = op.level;
      }
      if (op.title !== undefined) {
        if (typeof op.title !== 'string' || op.title.length > 500)
          throw bad('Başlık (title) en fazla 500 karakter olabilir.', 400, 'INVALID_FIELD');
        c.title = op.title.trim();
        c.explicitTitle = Boolean(c.title);
      }
      if (op.text !== undefined) {
        if (typeof op.text !== 'string' || !op.text.trim() || op.text.length > 20000)
          throw bad('Metin (text) 1 ile 20.000 karakter arasında olmalıdır.', 400, 'INVALID_FIELD');
        if (c.originalText === undefined) c.originalText = c.text;
        if (c.text !== op.text.trim() && c.rich) c.rich = invalidateCandidateRich(c);
        c.text = op.text.trim();
      }
      if (op.clauseNo !== undefined) {
        if (op.clauseNo !== null && (typeof op.clauseNo !== 'string' || op.clauseNo.length > 60))
          throw bad('Madde numarası (clauseNo) en fazla 60 karakter olabilir.', 400, 'INVALID_FIELD');
        const clauseNo = (op.clauseNo || '').trim();
        if (c.clauseNo !== clauseNo && c.rich) c.rich = invalidateCandidateRich(c);
        c.clauseNo = clauseNo;
        c.fullClauseNo = c.clauseNo;
      }
    } else if (op.op === 'bulk') {
      if (!Array.isArray(op.ids) || op.ids.length > INGEST_MAX_CANDIDATES)
        throw bad('ids değeri bir dizi olmalıdır.', 400, 'INVALID_OP');
      for (const id of op.ids) setDecision(list[find(id)], op.decision ?? null);
    } else if (op.op === 'acceptSuggestions') {
      const min = op.minConfidence == null ? 0 : Number(op.minConfidence);
      for (const c of list) if (!c.decision && c.confidence >= min) c.decision = c.classification;
    } else if (op.op === 'merge') {
      const i = find(op.id);
      const a = list[i];
      const b = list[i + 1];
      if (!b) throw bad('Son aday bir sonrakiyle birleştirilemez.', 400, 'CANNOT_MERGE');
      const text = `${a.text} ${b.text}`.trim();
      if (text.length > 20000) throw bad('Birleştirilen metin 20.000 karakteri geçemez.', 400, 'INVALID_FIELD');
      positions = null;
      const cls = classifyText(text, { numbered: Boolean(a.clauseNo) });
      list.splice(i, 2, {
        ...a,
        text,
        end: Math.max(a.end, b.end),
        title: deriveTitle(text),
        explicitTitle: false,
        classification:
          a.classification === 'heading' && b.classification === 'heading' ? 'heading' : cls.classification,
        confidence: cls.confidence,
        rule: cls.rule,
        rules: [...new Set([...(cls.rules || []), 'merged'])],
        merged: [...(a.merged || [a.id]), ...(b.merged || [b.id])],
        ...(a.rich || b.rich ? { rich: invalidateCandidateRich(a, b) } : {}),
      });
    } else if (op.op === 'split') {
      if (list.length >= INGEST_MAX_CANDIDATES)
        throw bad('Bölme işlemi aday sınırını aşıyor.', 413, 'TOO_MANY_CANDIDATES');
      const i = find(op.id);
      const c = list[i];
      positions = null;
      const at = Number(op.at);
      if (!Number.isInteger(at) || at <= 0 || at >= c.text.length || /[\uD800-\uDBFF]/.test(c.text[at - 1]))
        throw bad('at değeri metin içinde bir konumu göstermelidir.', 400, 'INVALID_SPLIT');
      const left = c.text.slice(0, at).trim();
      const right = c.text.slice(at).trim();
      if (!left || !right) throw bad('Bölme sonucunda iki parçada da metin olmalıdır.', 400, 'INVALID_SPLIT');
      // Kaynak capasi: sag parcanin basini kaynak pasajda ara (bulunamazsa oransal).
      const src = String(sourceText || '').slice(c.start, c.end);
      const probe = right.slice(0, 24);
      let cut = src.indexOf(probe);
      if (cut <= 0) cut = Math.round((src.length * at) / c.text.length);
      const mk = (text, start, end, extra) => {
        const cls = classifyText(text, { numbered: Boolean(extra.clauseNo) });
        return {
          ...c,
          ...extra,
          text,
          start,
          end,
          title: deriveTitle(text),
          explicitTitle: false,
          classification: cls.classification,
          confidence: cls.confidence,
          rule: cls.rule,
          rules: [...new Set([...(cls.rules || []), 'split'])],
          decision: null,
          originalText: undefined,
          ...(c.rich ? { rich: invalidateCandidateRich(c) } : {}),
        };
      };
      list.splice(
        i,
        1,
        mk(left, c.start, c.start + cut, { id: c.id }),
        mk(right, c.start + cut, c.end, { id: `c${nextSeq++}`, clauseNo: '', fullClauseNo: '' }),
      );
    } else throw bad(`Bilinmeyen işlem: ${String(op.op).slice(0, 20)}`, 400, 'INVALID_OP');
  }
  list.forEach((c, k) => {
    c.seq = k;
  });
  return list;
}

// Sistem / alt sistem tipleri de icerik alir (hazir SGD / ASGD belgesi) ama varsayilan hedef OLMAZ:
// typeKey verilmediginde bugunku gibi musteri (ya da ozel) tip secilir.
const LOWER_LEVEL_ROLES = ['system', 'subsystem', 'test-description'];

// Test belgesi tipi (TAD): madde kararlari test senaryosu + test maddesi uretir.
const isTestDocType = (t) =>
  Boolean(t) &&
  (t.role === 'test-description' || (t.nodeKinds?.includes('testItem') && !t.nodeKinds?.includes('requirement')));

const isTestRevisionType = (type) => isTestDocType(type) || type?.authoringPurpose === 'test';

// Both preview surfaces use the same physical rows, mapping and comparison.
// A fresh import keeps its existing capture rules and creation path.
async function extractCandidates(pid, previous, file, text, hints, body, preview = false) {
  if (previous && isTestRevisionType(await targetTypeRow(pid, previous.typeKey))) {
    const candidates = await testRevisionRows(file, text, hints, body.tableMaps, INGEST_MAX_CANDIDATES);
    return { candidates, testRevision: true, capture: {}, split: { stats: {} } };
  }
  const capture = await resolveCaptureRules(prisma, pid, body, previous);
  const split = await runSplit(text, hints, capture.rules || (preview ? normalizeRules({}) : null));
  return { candidates: markRichCandidates(split.candidates, hints.rich), capture, split };
}

// Hedef tipin izin kontrolu: gereksinim tipi icin add_requirement bileseni; test belgesinde add_test.
async function assertIngestPerm(req, pid, typeKey, proposalId, message, db = prisma) {
  const t = await targetTypeRow(pid, typeKey, proposalId, db);
  let grant;
  if (isTestDocType(t)) {
    const testType = t.testTypes?.[0] || currentModel().testTypes?.({ active: true })?.[0];
    if (!testType) throw bad('Bu belge tipinde test türü tanımlı değil.', 400, 'INVALID_TYPE');
    grant = ['add_test', componentKeyOf('testcase', testType)];
  } else {
    grant = ['add_requirement', await targetReqComponent(pid, typeKey, proposalId, db)];
  }
  if (!permits(await userPermissions(db, req), ...grant))
    throw bad(message || 'Hedefe madde ekleme yetkisi gerekir.', 403, 'PERMISSION_DENIED');
  return grant;
}

async function targetTypeRow(pid, typeKey, proposalId, db = prisma) {
  if (!typeKey && proposalId) {
    const p = await db.ingestionProposal.findFirst({
      where: { id: proposalId, projectId: pid },
      select: { previousDocumentId: true },
    });
    const d = p?.previousDocumentId
      ? await db.document.findFirst({
          where: { id: p.previousDocumentId, projectId: pid },
          select: { typeKey: true },
        })
      : null;
    typeKey = d?.typeKey;
  }
  if (!typeKey) return null;
  return db.documentType.findUnique({ where: { projectId_key: { projectId: pid, key: String(typeKey) } } });
}

// Hedef tipin gereksinim tipinin izin bileseni; tip verilmediyse (varsayilan musteri tipi) 'req-user'.
async function targetReqComponent(pid, typeKey, proposalId, db = prisma) {
  if (!typeKey && proposalId) {
    // Revizyon: hedef, onceki belgenin tipidir.
    const p = await db.ingestionProposal.findFirst({
      where: { id: proposalId, projectId: pid },
      select: { previousDocumentId: true },
    });
    const d = p?.previousDocumentId
      ? await db.document.findFirst({
          where: { id: p.previousDocumentId, projectId: pid },
          select: { typeKey: true },
        })
      : null;
    typeKey = d?.typeKey;
  }
  if (!typeKey) return 'req-user';
  const t = await db.documentType.findUnique({
    where: { projectId_key: { projectId: pid, key: String(typeKey) } },
  });
  const reqType = t?.reqTypes?.[0] || currentModel().requirementTypes({ active: true })[0];
  return reqType ? componentKeyOf('requirement', reqType) : 'req-user';
}

// --- Kesinlestirme ------------------------------------------------------------------
async function commitNew(tx, req, pid, proposal, file, body, ctx) {
  const { actor } = ctx;
  const types = await tx.documentType.findMany({
    where: { projectId: pid },
    orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
  });
  // Sablonsuz belge: belgeye ozel tipler (DocumentType.dedicated) varsayilan hedef OLMAZ; kendi belgesinin tipidir.
  const dedicated = (t) => t.dedicated === true;
  let type = body.typeKey
    ? types.find((t) => t.key === body.typeKey)
    : // V6 (S7): varsayilan hedef tip, icerik alan ilk etkin tip (featuresOf().acceptsIngestion; rol
      // varsayilani yalniz musteri tipi) — rol dali yerine tip verisi.
      types.find(
        (t) => t.isActive && featuresOf(t).acceptsIngestion && !LOWER_LEVEL_ROLES.includes(t.role) && !dedicated(t),
      );
  const title = (typeof body.title === 'string' && body.title.trim()) || file.fileName.replace(/\.[^.]+$/, '');
  // Projede hazir (belgeye ozel olmayan) hic belge tipi yoksa hedef tip kendiliginden kurulur: icerik alinan
  // belge yalniz bir blok olur (tip secimi gerekmez). Hazir tipler olup hicbiri uygun degilse bugunku hata.
  // Kurulan tip rol 'customer' tasir: uyum takibi (compliance), musteri kapsami ve icerik alma rol
  // varsayilanlarindan gelir (eski musteri tipiyle ayni davranis); tip yine yalniz bu belgeye aittir.
  if (!type && !body.typeKey && types.every(dedicated)) {
    type = await createCustomDocumentTypeTx(
      tx,
      pid,
      { name: title.slice(0, 120) || 'Müşteri Belgesi', shortCode: 'MB', content: 'requirement', role: 'customer' },
      actor,
    );
    ctx.createdTypeId = type.id;
  }
  if (!type)
    throw bad('Müşteri isterleri için belge tipi bulunamadı. typeKey değerini belirtin.', 400, 'NO_CUSTOMER_TYPE');
  // Sahip kararı 5: tekrarlanamaz tipte (varsayılan müşteri tipi) ikinci belge içe almayla da oluşmaz;
  // yeni sürüm aynı belgenin revizyonudur (previousDocumentId).
  await assertTypeRepeatable(tx, pid, type);
  const level = await documentClassFor(
    tx,
    pid,
    body.clearanceLevel,
    Math.max(file.clearanceLevel, proposal.clearanceLevel),
  );
  const code = await resolveCode(tx, pid, body.code, type, null);
  if (ctx.cmsProof?.requestId && level !== ctx.cmsProof.level)
    throw bad('Gizlilik derecesi değişti. Doküman numarasını yeniden doğrulayın.', 409, 'CMS_ALLOCATION_REQUIRED');
  const numbering = await consumeCmsNumber(tx, req, ctx.cmsProof);
  const doc = await tx.document.create({
    data: {
      projectId: pid,
      typeKey: type.key,
      ...numbering,
      code,
      title: title.slice(0, 300),
      versionLabel:
        (typeof body.versionLabel === 'string' && body.versionLabel.trim().slice(0, 40)) ||
        DEFAULT_DOCUMENT_VERSION_LABEL,
      clearanceLevel: level,
      sourceDocumentId: file.id,
      ownerId: actor,
      createdBy: actor,
      description: `Kaynak: ${file.fileName}`,
      captureRuleSetId: proposal.captureRuleSetId ?? null,
    },
  });
  await registerCode(tx, pid, code);
  await audit(tx, pid, {
    action: 'DOCUMENT_CREATE',
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    actor,
    message: `Müşteri belgesinden belge oluşturuldu: ${doc.code} "${doc.title}" (${file.fileName}).`,
  });
  return writeNewNodes(tx, req, pid, proposal, file, body, ctx, doc, type);
}

// Append only to an explicitly reviewed proposal target. Unlike revision, this never matches,
// moves, flags removals, renumbers the document or replaces its original source.
async function commitAppend(tx, req, pid, proposal, file, body, ctx) {
  const doc = await revisionDocumentForWrite(pid, proposal.previousDocumentId, req, tx);
  await assertNarrativeEditable(tx, pid, doc);
  if (body.append.updatedAt !== doc.updatedAt.toISOString())
    throw bad('Hedef belge değişti. Eklemek istediğiniz konumu yeniden seçin.', 409, 'VERSION_CONFLICT');
  if (doc.clearanceLevel < Math.max(file.clearanceLevel, proposal.clearanceLevel))
    throw bad('Hedef dokümanın gizlilik derecesi kaynak dosyanın altında.', 409, 'DOCX_DESTINATION_CLEARANCE');
  const type = await tx.documentType.findUnique({ where: { projectId_key: { projectId: pid, key: doc.typeKey } } });
  if (!type?.isActive) throw bad('Bu belge tipi etkin değil.', 409, 'INVALID_TYPE');
  const parent = body.append.parentNodeId ?? null;
  let id = parent;
  let depth = 0;
  if (parent !== null && (typeof parent !== 'string' || !parent))
    throw bad('Geçerli bir başlık seçin.', 400, 'INVALID_NODE_PARENT');
  while (id) {
    const node = await tx.documentNode.findFirst({
      where: { projectId: pid, documentId: doc.id, id, kind: 'heading' },
      select: { parentNodeId: true, version: true, clearanceLevel: true },
    });
    if (!node || (id === parent && node.version !== body.append.parentVersion))
      throw bad('Seçilen başlık değişti veya kaldırıldı. Konumu yeniden seçin.', 409, 'VERSION_CONFLICT');
    if (node.clearanceLevel > doc.clearanceLevel)
      throw bad('Başlık için gizlilik seviyesini kontrol edin.', 409, 'DOCX_DESTINATION_CLEARANCE');
    await assertEditable(tx, 'documentNode', id, ctx.actor);
    if (++depth >= MAX_NODE_DEPTH) throw bad('Belge derinlik sınırı aşıldı.', 409, 'NODE_TOO_DEEP');
    id = node.parentNodeId;
  }
  const [count] =
    await tx.$queryRaw`SELECT count(*)::int AS n FROM "DocumentNode" WHERE "documentId"=${doc.id} AND "projectId"=${pid}`;
  const append = { parent, depth, total: count.n };
  const result = await writeNewNodes(tx, req, pid, proposal, file, body, ctx, doc, type, append);
  await tx.document.update({ where: { id: doc.id }, data: { updatedAt: new Date() } });
  return { ...result, appended: true };
}

async function writeNewNodes(tx, req, pid, proposal, file, body, ctx, doc, type, append = null) {
  const { actor, author, project } = ctx;
  const level = doc.clearanceLevel;
  const asTests = isTestDocType(type);
  const reqType = type.reqTypes?.[0] || currentModel().requirementTypes({ active: true })[0];
  const testType = asTests ? type.testTypes?.[0] || currentModel().testTypes?.({ active: true })?.[0] : null;
  if (asTests && !testType) throw bad('Bu belge tipinde test türü tanımlı değil.', 400, 'INVALID_TYPE');
  const plan = proposal.candidates
    .map((c) => ({ c, d: effective(c, body.undecided) }))
    .filter((x) => x.d !== 'reject' && !ctx.rich?.pictures?.empty.has(x.c.id));
  if (!plan.length) throw bad('Eklenecek içerik seçin.', 400, 'INGESTION_EMPTY');
  if (append) {
    if (append.total + plan.length > DOC_NODE_MAX)
      throw bad('Ekleme işlemi belge kapasitesini aşıyor.', 413, 'TOO_MANY_CANDIDATES');
  }
  if (plan.length > DOC_NODE_MAX) throw bad('Belge kapasitesi aşıldı.', 413, 'TOO_MANY_CANDIDATES');
  for (const row of plan) {
    if (row.d === 'clause' && type.nodeKinds?.includes('text') && !type.nodeKinds.includes('clause'))
      row.d = 'information';
    const { d } = row;
    assertNodeKindAllowed(type, d === 'information' ? 'text' : asTests && d === 'requirement' ? 'testItem' : d);
  }
  const nReq = plan.filter((x) => x.d === 'requirement').length;
  if (nReq && !asTests) await assertPerm(req, 'add_requirement', componentKeyOf('requirement', reqType));
  if (nReq && asTests) await assertPerm(req, 'add_test', componentKeyOf('testcase', testType));
  const ids =
    (await nextTdk28Ids(tx, pid, doc, { count: nReq, test: asTests })) ??
    (await nextTextIdBatch(tx, pid, asTests ? testType : reqType, asTests, nReq));
  if (nReq && !asTests) await ensureClauseAttribute(tx, pid);
  const capturedDefs = await ensureCapturedAttributes(
    tx,
    pid,
    plan.filter((x) => x.d === 'requirement').map((x) => x.c),
    actor,
    asTests ? 'testcase' : 'requirement',
  );
  const stack = []; // { level, nodeId }
  const lastKey = new Map(); // parentId|null -> son sortKey
  if (append) lastKey.set(append.parent, (await siblings(tx, doc.id, append.parent)).at(-1)?.sortKey);
  const created = { headings: 0, requirements: 0, texts: 0, clauses: 0, ...(asTests ? { tests: 0 } : {}) };
  const createNode = async (args) => {
    const node = await tx.documentNode.create(args);
    ctx.nodeIds.push(node.id);
    return node;
  };
  for (const { c, d } of plan) {
    if (d === 'heading') {
      const lvl = c.level || 1;
      while (stack.length && stack[stack.length - 1].level >= lvl) stack.pop();
    }
    const parentId = stack.at(-1)?.nodeId ?? append?.parent ?? null;
    if ((append?.depth ?? 0) + stack.length >= MAX_NODE_DEPTH)
      throw bad('Belge derinlik sınırı aşıldı.', 409, 'NODE_TOO_DEEP');
    const sortKey = keyAfter(lastKey.get(parentId) || null);
    lastKey.set(parentId, sortKey);
    const anchor = {
      clauseNo: c.fullClauseNo || c.clauseNo || null,
      sourcePage: c.page ?? null,
      sourceStart: c.start,
      sourceEnd: c.end,
    };
    // Node offsets are relative to Document.sourceDocumentId. Do not point them
    // at the wrong file when adding another source to an existing document.
    const origin =
      append && doc.sourceDocumentId !== file.id ? { ingestionOrigin: { proposalId: proposal.id, ...anchor } } : {};
    if (origin.ingestionOrigin) {
      anchor.sourceStart = null;
      anchor.sourceEnd = null;
      anchor.sourcePage = null;
      anchor.attributes = origin;
    }
    if (d === 'heading') {
      const n = await createNode({
        data: {
          projectId: pid,
          documentId: doc.id,
          parentNodeId: parentId,
          sortKey,
          kind: 'heading',
          heading: headingForWrite(c),
          ...anchor,
          createdBy: actor,
        },
      });
      stack.push({ level: c.level || 1, nodeId: n.id });
      created.headings += 1;
      continue;
    }
    const content = await candidateBody(tx, pid, c, level, ctx.rich);
    if (d === 'requirement' && asTests) {
      const tc = await createTestCaseTx(tx, pid, {
        textId: ids.shift(),
        type: testType,
        title: (c.title || deriveTitle(c.text || '') || '').slice(0, 500),
        description: content,
        clearanceLevel: level,
        attributes: capturedTestAttributes(c, capturedDefs),
        author,
        actor,
        message: `Test maddesi: ${anchor.clauseNo ? `§${anchor.clauseNo} ` : ''}— ${doc.code} (${file.fileName}${c.page ? `, s.${c.page}` : ''}).`,
      });
      await createNode({
        data: {
          projectId: pid,
          documentId: doc.id,
          parentNodeId: parentId,
          sortKey,
          kind: 'testItem',
          testCaseId: tc.id,
          ...anchor,
          createdBy: actor,
        },
      });
      created.tests += 1;
      continue;
    }
    if (d === 'requirement') {
      const quote =
        String(file.extractedText || '')
          .slice(c.start, c.end)
          .trim()
          .slice(0, 5000) || null;
      const reqRow = await createRequirementTx(tx, pid, project, {
        textId: ids.shift(),
        type: reqType,
        title: (c.title || '').slice(0, 500),
        description: content,
        clearanceLevel: level,
        attributes: { ...capturedAttrs(c), ...(anchor.clauseNo ? { [CLAUSE_NO_ATTRIBUTE]: anchor.clauseNo } : {}) },
        plannedVerificationMethod: c.plannedVerificationMethod || null,
        source: {
          sourceDocumentId: file.id,
          sourceDocumentName: file.fileName,
          sourceStart: c.start,
          sourceEnd: c.end > c.start ? c.end : null,
          sourceQuote: quote,
        },
        author,
        actor,
        message: `Müşteri maddesi: ${anchor.clauseNo ? `§${anchor.clauseNo} ` : ''}— ${doc.code} (${file.fileName}${c.page ? `, s.${c.page}` : ''}).`,
      });
      await createNode({
        data: {
          projectId: pid,
          documentId: doc.id,
          parentNodeId: parentId,
          sortKey,
          kind: 'requirement',
          requirementId: reqRow.id,
          ...anchor,
          createdBy: actor,
        },
      });
      created.requirements += 1;
      continue;
    }
    await createNode({
      data: {
        projectId: pid,
        documentId: doc.id,
        parentNodeId: parentId,
        sortKey,
        kind: d === 'information' ? 'text' : 'clause',
        body: content,
        ...anchor,
        attributes:
          d === 'clause' ? { ...origin, suggested: c.classification, confidence: c.confidence, rule: c.rule } : origin,
        createdBy: actor,
      },
    });
    created[d === 'information' ? 'texts' : 'clauses'] += 1;
  }
  return { documentId: doc.id, code: doc.code, created };
}

export const SOURCE_STATUS_ATTRIBUTE = 'source_status';
async function ensureSourceStatusAttribute(tx, pid, actor) {
  const have = await tx.attributeDefinition.findFirst({ where: { projectId: pid, key: SOURCE_STATUS_ATTRIBUTE } });
  if (have) return;
  const created = await tx.attributeDefinition.create({
    data: {
      projectId: pid,
      entityType: 'requirement',
      key: SOURCE_STATUS_ATTRIBUTE,
      label: 'Kaynak Durumu',
      dataType: 'text',
      order: 91,
    },
  });
  await audit(tx, pid, {
    action: 'ATTRIBUTE_CREATE',
    entityType: 'attribute',
    entityId: created.id,
    actor,
    message: 'Öznitelik oluşturuldu: Kaynak Durumu (müşteri revizyonu).',
  });
}

const conflictOf = (e) => ({
  code: typeof e?.code === 'string' && /^[A-Z_]+$/.test(e.code) ? e.code : e?.status === 423 ? 'ITEM_LOCKED' : 'ERROR',
  message: String(e?.message || e).slice(0, 300),
});

// Each native destination keeps its own label. Only the source file contributes
// to copied quote, anchor and filename classification; the proposal additionally
// protects the previous document and other subjects used for comparison.
function prepareRevisionDestinations(
  file,
  doc,
  proposal,
  proof,
  priorById,
  headingsByKey,
  plan,
  removed,
  writableTypes,
) {
  const assertFloor = (destination, source) => {
    if (destination < source)
      throw bad('Hedef dokümanın gizlilik derecesi kaynak dosyanın altında.', 409, 'DOCX_DESTINATION_CLEARANCE');
  };
  assertFloor(doc.clearanceLevel, file.clearanceLevel); // Document.sourceDocumentId
  const originalFileLevels = proof.refs.filter(([kind, id]) => kind === 'file' && id === file.id).map((ref) => ref[5]);
  const captureLevel = Math.max(
    file.clearanceLevel,
    ...originalFileLevels,
    // A legacy proposal has no separate original file label until recaptured.
    proof.legacy ? proposal.clearanceLevel : 1,
  );
  const assertExisting = (node) => {
    assertFloor(node.clearanceLevel, captureLevel);
    if (node.requirement) {
      if (!writableTypes.has(node.requirement.type))
        throw bad('Hedef maddeye yazma yetkisi gerekir.', 403, 'PERMISSION_DENIED');
      assertFloor(node.requirement.clearanceLevel, captureLevel);
    }
  };
  const headings = [];
  const newContentLevel = Math.max(doc.clearanceLevel, captureLevel);
  for (const planned of plan) {
    const { c, d } = planned;
    if (d === 'heading') {
      const depth = c.level || 1;
      while (headings.at(-1)?.depth >= depth) headings.pop();
      planned.heading = c.headingTarget ? headingsByKey.get(c.headingTarget) : undefined;
      if (
        planned.heading &&
        (planned.heading.heading !== headingForWrite(c) ||
          (planned.heading.clauseNo || '') !== (c.fullClauseNo || c.clauseNo || ''))
      )
        assertExisting(planned.heading);
      planned.placementLevel = Math.max(newContentLevel, headings.at(-1)?.label ?? 1);
      headings.push({
        depth,
        id: planned.heading?.id,
        label: planned.heading?.clearanceLevel ?? planned.placementLevel,
      });
      continue;
    }
    const parent = headings.at(-1);
    planned.placementLevel = Math.max(newContentLevel, parent?.label ?? 1);
    const entry = priorById.get(c.diff?.nodeId);
    if (entry && !containsRetainedRich(entry.text)) {
      assertExisting(entry.node);
      if (c.diff.moved && parent && parent.id !== entry.node.parentNodeId)
        assertFloor(entry.node.clearanceLevel, parent.label);
    }
  }
  for (const item of removed) assertExisting(priorById.get(item.nodeId).node);
  return newContentLevel;
}

async function commitRevision(tx, req, pid, proposal, file, body, ctx) {
  const { project, author, actor } = ctx;
  const doc = await revisionDocumentForWrite(pid, proposal.previousDocumentId, req, tx);
  // K2-3: onayli (anlati kilitli) belgenin yeni surumu baslik / metin / madde dugumlerini olusturur,
  // tasir ve degistirir: hicbir yazmadan once 409 DOCUMENT_APPROVED (once POST .../reopen).
  await assertNarrativeEditable(tx, pid, doc);
  const docType = await tx.documentType.findUnique({ where: { projectId_key: { projectId: pid, key: doc.typeKey } } });
  if (proposal.summary?.testRevision && isTestRevisionType(docType) && docType.isActive)
    return applyTestRevision(tx, req, pid, doc, file, proposal, body, ctx);
  if (proposal.summary?.testRevision || isTestRevisionType(docType))
    throw bad('Test belgesinin güncel sürümüyle yeniden karşılaştırın.', 400, 'REVISION_UNSUPPORTED_TYPE');
  const reqType = docType?.reqTypes?.[0] || currentModel().requirementTypes({ active: true })[0];
  if (ctx.rich) await assertRichRevisionAccess(tx, pid, doc.id, ctx.rich);
  const prev = await previousItems(tx, doc.id);
  requireSameTarget(proposal, prev);
  const previousById = new Map(prev.map((entry) => [entry.node.id, entry]));
  const candidates = proposal.candidates.map((c) => ({ ...c }));
  const threshold = proposal.summary?.diff?.similarityThreshold ?? REVISION_SIMILARITY;
  if (body.similarityThreshold !== undefined && body.similarityThreshold !== threshold)
    throw bad('Benzerlik eşiği değişti. Yeniden karşılaştırın.', 409, 'REVISION_TARGET_CHANGED');
  const { removed, counts } = computeDiff(candidates, prev, { threshold });
  // A draft reviewed before the ordering fix may have selected a different surviving item.
  if (candidates.some((c, i) => c.diff?.status === 'merged' && c.diff.nodeId !== proposal.candidates[i].diff?.nodeId))
    throw bad('Birleşimde korunacak madde değişti. Karşılaştırmayı yenileyin.', 409, 'REVISION_TARGET_CHANGED');
  if (counts.ambiguous)
    throw bad(
      'Birden fazla aday aynı maddeyle eşleşiyor. Tekrarlanan numaraları ve metinleri kontrol edin.',
      409,
      'REVISION_AMBIGUOUS',
    );
  const headingsByKey = new Map();
  for (const p of prev.filter((x) => x.node.kind === 'heading')) {
    headingsByKey.set(p.node.id, p.node);
  }
  const plan = candidates.map((c) => ({ c, d: effective(c, body.undecided) })).filter((x) => x.d !== 'reject');
  const permissions = ctx.rich?.permissions ?? (await userPermissions(tx, req));
  const writableTypes = new Set(allowedTypes(permissions, 'write', 'requirement'));
  const newContentLevel = prepareRevisionDestinations(
    file,
    doc,
    proposal,
    ctx.revisionProof,
    previousById,
    headingsByKey,
    plan,
    removed,
    writableTypes,
  );
  const affected = new Set([
    ...removed.map((r) => r.nodeId),
    ...plan.map(({ c, heading }) => heading?.id || c.diff?.nodeId).filter(Boolean),
  ]);
  await assertEditableMany(tx, 'documentNode', [...affected], actor);
  await assertEditableMany(
    tx,
    'requirement',
    [...affected].map((id) => previousById.get(id)?.node.requirementId).filter(Boolean),
    actor,
  );
  const nNew = plan.filter((x) => x.d === 'requirement' && (!x.c.diff || x.c.diff.status === 'new')).length;
  if (nNew) await assertPerm(req, 'add_requirement', componentKeyOf('requirement', reqType));
  const ids =
    (await nextTdk28Ids(tx, pid, doc, { count: nNew })) ?? (await nextTextIdBatch(tx, pid, reqType, false, nNew));
  if (nNew) await ensureClauseAttribute(tx, pid);
  await ensureCapturedAttributes(
    tx,
    pid,
    plan.filter((x) => x.d === 'requirement').map((x) => x.c),
    actor,
  );
  const stack = [];
  const result = {
    new: 0,
    changed: 0,
    unchanged: 0,
    removed: 0,
    moved: 0,
    renumbered: 0,
    split: 0,
    merged: 0,
    conflicts: [],
  };
  const appendKey = async (parentId) => {
    const sibs = await siblings(tx, doc.id, parentId);
    return keyAfter(sibs.at(-1)?.sortKey || null);
  };
  const changedReqIds = [];
  const removedReqIds = [];
  const posts = [];
  const update = itemUpdater('requirement');
  const label = ctx.revisionProof ? 'Belge revizyonu' : `musteri revizyonu: ${file.fileName}`;
  const appliedMerges = new Set();
  const appliedSplits = new Set();
  const blockedPlacements = { images: 0, tables: 0 };
  const recordBlocked = (c, conflict) => {
    const images = c.rich?.images || 0;
    const tables = c.rich?.tables || 0;
    blockedPlacements.images += images;
    blockedPlacements.tables += tables;
    result.conflicts.push({ ...conflict, candidateId: c.id, images, tables });
  };
  for (const { c, d, heading, placementLevel } of plan) {
    if (c.diff?.splitFrom && !appliedSplits.has(c.diff.splitFrom)) {
      recordBlocked(c, {
        reason: 'SPLIT_BLOCKED',
        textId: c.diff.splitFromTextId,
        message: 'Bölünen maddenin ana değişikliği uygulanamadı.',
      });
      continue;
    }
    const anchor = {
      clauseNo: c.fullClauseNo || c.clauseNo || null,
      sourcePage: c.page ?? null,
      sourceStart: c.start,
      sourceEnd: c.end,
    };
    const quote =
      String(file.extractedText || '')
        .slice(c.start, c.end)
        .trim()
        .slice(0, 5000) || null;
    const source = {
      sourceDocumentId: file.id,
      sourceDocumentName: file.fileName,
      sourceStart: c.start,
      sourceEnd: c.end > c.start ? c.end : null,
      sourceQuote: quote,
    };
    if (d === 'heading') {
      const lvl = c.level || 1;
      while (stack.length && stack[stack.length - 1].level >= lvl) stack.pop();
      const parentId = stack.at(-1)?.nodeId ?? null;
      let h = heading;
      if (!h) {
        h = await tx.documentNode.create({
          data: {
            projectId: pid,
            documentId: doc.id,
            parentNodeId: parentId,
            sortKey: await appendKey(parentId),
            kind: 'heading',
            clearanceLevel: placementLevel,
            heading: headingForWrite(c),
            ...anchor,
            createdBy: actor,
          },
        });
      }
      if (c.headingTarget && (h.heading !== headingForWrite(c) || (h.clauseNo || '') !== (anchor.clauseNo || ''))) {
        await tx.documentNode.update({
          where: { id: h.id },
          data: { heading: headingForWrite(c), ...anchor, version: { increment: 1 } },
        });
        result.updatedHeadings = (result.updatedHeadings || 0) + 1;
      }
      stack.push({ level: lvl, nodeId: h.id });
      continue;
    }
    const parentId = stack.at(-1)?.nodeId ?? null;
    const diff = c.diff;
    if (diff && diff.status !== 'new') {
      const node = await tx.documentNode.findFirst({ where: { id: diff.nodeId } });
      if (!node) throw bad('Revizyon hedefi değişti.', 409, 'REVISION_TARGET_CHANGED');
      // Tasinan madde: yeni bolumun sonuna (yapi; bag ve ust gereksinim degismez).
      const moveTo =
        diff.moved && parentId && parentId !== node.parentNodeId
          ? { parentNodeId: parentId, sortKey: await appendKey(parentId) }
          : {};
      const previousEntry = previousById.get(node.id);
      if (
        previousEntry?.node.requirement?.locked ||
        diff.mergedFrom?.some((id) => previousById.get(id)?.node.requirement?.locked)
      ) {
        recordBlocked(c, {
          requirementId: node.requirementId,
          textId: diff.textId,
          reason: 'locked',
          message: 'Kilitli madde korundu.',
        });
        continue;
      }
      if (containsRetainedRich(previousEntry?.text)) {
        recordBlocked(c, {
          ...(node.requirementId ? { requirementId: node.requirementId, textId: diff.textId } : {}),
          reason: 'DOCX_RICH_REVISION_REVIEW',
          message:
            'Bu maddenin tablo, görsel veya başvuru içeriğini kaynak belgeyle karşılaştırın. Mevcut içerik ve kaynak aralığı korundu.',
        });
        continue;
      }
      const rich = c.rich?.state === 'ready' ? ctx.rich : null;
      if (diff.status === 'unchanged' && !rich) {
        await tx.documentNode.update({ where: { id: node.id }, data: { ...anchor, ...moveTo } });
        if (node.requirementId) await tx.requirement.updateMany({ where: { id: node.requirementId }, data: source });
        if (moveTo.parentNodeId) result.moved += 1;
        if (diff.renumbered) result.renumbered += 1;
        result.unchanged += 1;
        continue;
      }
      if (node.requirementId) {
        try {
          const r = await withRichCandidate(tx, rich, async () => {
            const destination = Math.min(doc.clearanceLevel, previousEntry?.node.requirement?.clearanceLevel ?? 1);
            const description = await candidateBody(tx, pid, c, destination, rich);
            const updated = await update(
              req,
              pid,
              node.requirementId,
              {
                description,
                changeNote: `Müşteri revizyonu (${file.fileName}), madde ${anchor.clauseNo || ''}`.trim(),
              },
              { tx, extraData: source, proposalLabel: label },
            );
            await tx.documentNode.update({
              where: { id: node.id },
              data: { ...anchor, ...moveTo, version: { increment: 1 } },
            });
            return updated;
          });
          if (r.changed) {
            changedReqIds.push(node.requirementId);
            posts.push(r.post);
          }
        } catch (e) {
          if (
            ![409, 423].includes(e.status) ||
            e.code?.startsWith('DOCX_') ||
            ['IMAGE_CLEARANCE', 'INVALID_CLEARANCE'].includes(e.code)
          )
            throw e;
          const cf = conflictOf(e);
          recordBlocked(c, {
            requirementId: node.requirementId,
            textId: diff.textId,
            reason: cf.code === 'APPROVAL_LOCKED' ? 'locked' : cf.code,
            message: cf.message,
          });
          continue;
        }
      } else {
        const content = await candidateBody(tx, pid, c, doc.clearanceLevel, rich);
        await tx.documentNode.update({
          where: { id: node.id },
          data: { ...anchor, ...moveTo, body: content, version: { increment: 1 } },
        });
      }
      if (moveTo.parentNodeId) result.moved += 1;
      if (diff.renumbered) result.renumbered += 1;
      if (diff.status === 'merged') appliedMerges.add(c.id);
      if (diff.status === 'split') appliedSplits.add(node.id);
      if (diff.status === 'split') result.split += 1;
      else if (diff.status === 'merged') result.merged += 1;
      else result.changed += 1;
      continue;
    }
    // Yeni madde
    const content = await candidateBody(tx, pid, c, d === 'requirement' ? newContentLevel : placementLevel, ctx.rich);
    const sortKey = await appendKey(parentId);
    if (d === 'requirement') {
      const reqRow = await createRequirementTx(tx, pid, project, {
        textId: ids.shift(),
        type: reqType,
        title: (c.title || '').slice(0, 500),
        description: content,
        clearanceLevel: newContentLevel,
        attributes: { ...capturedAttrs(c), ...(anchor.clauseNo ? { [CLAUSE_NO_ATTRIBUTE]: anchor.clauseNo } : {}) },
        plannedVerificationMethod: c.plannedVerificationMethod || null,
        source,
        author,
        actor,
        message: ctx.revisionProof
          ? 'Belge revizyonunda gereksinim oluşturuldu.'
          : `Müşteri maddesi (yeni revizyon): ${anchor.clauseNo ? `§${anchor.clauseNo} ` : ''}— ${doc.code} (${file.fileName}).${diff?.splitFrom ? ` (${diff.splitFromTextId || ''} maddesinden bölündü)` : ''}`,
      });
      await tx.documentNode.create({
        data: {
          projectId: pid,
          documentId: doc.id,
          parentNodeId: parentId,
          sortKey,
          kind: 'requirement',
          clearanceLevel: placementLevel,
          requirementId: reqRow.id,
          ...anchor,
          createdBy: actor,
        },
      });
    } else {
      await tx.documentNode.create({
        data: {
          projectId: pid,
          documentId: doc.id,
          parentNodeId: parentId,
          sortKey,
          kind: d === 'information' ? 'text' : 'clause',
          clearanceLevel: placementLevel,
          body: content,
          ...anchor,
          createdBy: actor,
        },
      });
    }
    result.new += 1;
  }
  // Kaynakta kaldirilan maddeler: ASLA silinmez — dugum + gereksinim isareti, uyum kaydi notu, supheli.
  if (removed.some((r) => r.requirementId)) await ensureSourceStatusAttribute(tx, pid, actor);
  for (const r of removed) {
    if (r.mergedInto && !appliedMerges.has(r.mergedInto)) continue;
    const node = await tx.documentNode.findFirst({ where: { id: r.nodeId } });
    if (!node) throw bad('Revizyon hedefi değişti.', 409, 'REVISION_TARGET_CHANGED');
    if (node.requirementId) {
      if (previousById.get(node.id)?.node.requirement?.locked) {
        result.conflicts.push({
          requirementId: node.requirementId,
          textId: r.textId,
          reason: 'locked',
          removed: true,
          message: 'Kilitli madde korundu.',
        });
        continue;
      }
      try {
        const u = await withRichCandidate(tx, null, () =>
          update(
            req,
            pid,
            node.requirementId,
            {
              attributes: { [SOURCE_STATUS_ATTRIBUTE]: 'kaynakta kaldırıldı' },
            },
            { tx, proposalLabel: label },
          ),
        );
        if (u.changed) posts.push(u.post);
      } catch (e) {
        if (r.mergedInto || ![409, 423].includes(e.status)) throw e;
        const cf = conflictOf(e);
        result.conflicts.push({
          requirementId: node.requirementId,
          textId: r.textId,
          reason: cf.code === 'APPROVAL_LOCKED' ? 'locked' : cf.code,
          message: cf.message,
          removed: true,
        });
        continue;
      }
      removedReqIds.push(node.requirementId);
      const note = `Kaynakta kaldırıldı (${file.fileName}${r.mergedInto ? ', başka maddeyle birleşti' : ''}).`;
      const cr = await tx.complianceRecord.findFirst({ where: { requirementId: node.requirementId } });
      if (cr)
        await tx.complianceRecord.update({
          where: { id: cr.id },
          data: {
            remark: `${cr.remark ? `${cr.remark}\n` : ''}${note}`.slice(0, 5000),
            version: { increment: 1 },
            updatedBy: actor,
          },
        });
      else
        await tx.complianceRecord.create({
          data: {
            projectId: pid,
            requirementId: node.requirementId,
            remark: note,
            updatedBy: actor,
            clearanceLevel: Math.max(1, node.clearanceLevel || 1),
          },
        });
    }
    await tx.documentNode.update({
      where: { id: node.id },
      data: {
        version: { increment: 1 },
        attributes: {
          ...(node.attributes || {}),
          sourceRemoved: true,
          sourceRemovedIn: file.fileName,
          ...(r.mergedInto ? { mergedInto: r.mergedInto } : {}),
        },
      },
    });
    result.removed += 1;
  }
  if (removedReqIds.length)
    await markSuspectForContentChange(tx, pid, removedReqIds, 'requirement', {
      actor,
      code: removed.length === 1 ? removed[0].textId : null,
    });
  const revisedDocument = await tx.document.update({
    where: { id: doc.id },
    data: result.conflicts.length
      ? { updatedAt: new Date() }
      : {
          sourceDocumentId: file.id,
          ...(proposal.captureRuleSetId ? { captureRuleSetId: proposal.captureRuleSetId } : {}),
          ...(typeof body.versionLabel === 'string' ? { versionLabel: body.versionLabel.slice(0, 40) } : {}),
        },
  });
  if (!result.conflicts.length) await notifyAppendixRevisionTx(tx, pid, actor, doc, revisedDocument);
  await audit(tx, pid, {
    action: 'DOCUMENT_REVISION',
    entityType: 'spec-document',
    entityId: doc.id,
    textId: ctx.revisionProof ? null : doc.code,
    actor,
    newValue: ctx.revisionProof ? null : auditValue({ ...result, conflicts: result.conflicts.length }),
    message: result.conflicts.length
      ? 'Revizyon kısmen uygulandı. Belgenin kaynak dosyası ve sürüm etiketi korundu.'
      : ctx.revisionProof
        ? 'Belge revizyonu uygulandı.'
        : `Müşteri belgesi revizyonu uygulandı (${file.fileName}): yeni ${result.new}, değişen ${result.changed}, aynı ${result.unchanged}, kaldırılan ${result.removed}, taşınan ${result.moved}, bölünen ${result.split}, birleşen ${result.merged}.`,
  });
  return {
    documentId: doc.id,
    code: doc.code,
    revision: result,
    blockedPlacements,
    changedRequirementIds: changedReqIds,
    removedRequirementIds: removedReqIds,
    posts,
  };
}

/** 7a: revizyonun asagi akis etkisi (etki motoru; gizli ogeler yalniz sayi). */
async function revisionImpact(req, pid, ids) {
  if (!ids.length) return { origins: 0, total: 0, totals: null, byDocument: [], items: [], redacted: 0 };
  const perms = await userPermissions(prisma, req);
  const out = await computeImpact(
    prisma,
    pid,
    ids.slice(0, 500).map((id) => ({ kind: 'requirement', id })),
    { direction: 'down', depth: 10, perms, include: [], limit: 200, offset: 0 },
  );
  return {
    origins: ids.length,
    total: out.total,
    totals: {
      requirements: out.totals.requirements,
      tests: out.totals.tests,
      documents: out.totals.documents,
      testsToRerun: out.totals.testsToRerun,
    },
    byDocument: (out.groups?.byDocument || [])
      .filter((g) => g.documentId)
      .map((g) => ({ documentId: g.documentId, code: g.code, title: g.title, count: g.count })),
    items: (out.nodes || []).map((n) => ({
      entityType: n.entityType,
      id: n.id,
      code: n.code,
      title: n.title,
      depth: n.depth,
      document: n.document?.code || null,
    })),
    redacted: out.redacted?.total ?? 0,
  };
}

// --- Yollar ---------------------------------------------------------------------------
export function ingestionRouter() {
  const r = express.Router({ mergeParams: true });

  // Rescan the original bytes without changing old text offsets or user edits.
  r.post(
    '/ingestion/rescan-images',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'ingest_document');
      await assertPerm(req, 'read');
      const { sourceDocumentId: fid, previousDocumentId: did } = req.body || {};
      if (typeof fid !== 'string' || typeof did !== 'string')
        throw bad('Kaynak ve hedef belge seçin.', 400, 'INVALID_FIELD');
      const missing = () => bad('Belgenin özgün Word kaynağına erişilemedi.', 404, 'SOURCE_NOT_FOUND');
      const file = await prisma.projectDocument.findFirst({ where: { projectId: pid, id: fid, ext: '.docx' } });
      if (!file) throw missing();
      const hints = await structureHints(file, file.extractedText);
      const scan = hints.freshHints?.rich ?? hints.rich;
      const result = await projectTx(pid, (tx) =>
        withIngestionReader(tx, req, pid, async (scoped) => {
          await captureRevisionScope(tx, scoped, pid, fid, did);
          const doc = await tx.document.findFirst({
            where: { projectId: pid, id: did, sourceDocumentId: fid },
            select: { id: true },
          });
          if (!doc) throw missing();
          if (!scan?.inventory || !scan.digest)
            throw bad('Kaynak görseller doğrulanamadı.', 409, 'DOCX_RICH_UNVERIFIED');
          await lockDocxMaterial(tx, pid, file, { id: fid, digest: scan.digest, text: file.extractedText });
          const tests = await tx.documentNode.count({ where: { projectId: pid, documentId: did, kind: 'testItem' } });
          if (tests)
            throw bad(
              'Test içeren belgenin görselleri için karşılaştırma desteklenmiyor.',
              400,
              'REVISION_UNSUPPORTED_TYPE',
            );
          const linked = await tx.$queryRaw`SELECT f.id, encode(sha256(f.content),'hex') AS digest
        FROM "DocxDerivedImage" d JOIN "ProjectDocument" f ON d."imageDocumentId"=f.id AND d."projectId"=f."projectId"
        WHERE d."projectId"=${pid} AND d."sourceDocumentId"=${fid} AND f."clearanceLevel"<=${scoped.auth.clearanceLevel}::int`;
          const byId = new Map(linked.map((x) => [x.id, x.digest]));
          const retained = [];
          for (const { text } of await previousItems(tx, did)) {
            for (const m of String(text).matchAll(/<img\b[^>]*\bdata-file-id="([^"]+)"/gi)) {
              const digest = byId.get(m[1]);
              if (digest) retained.push(digest);
            }
          }
          return compareImageUses(scan, retained);
        }),
      );
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );

  r.post(
    '/ingestions',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const b = req.body || {};
      if (typeof b.sourceDocumentId !== 'string')
        throw bad('Kaynak dosya kimliği (sourceDocumentId) zorunludur.', 400, 'INVALID_FIELD');
      const file = await prisma.projectDocument.findFirst({ where: { id: b.sourceDocumentId, projectId: pid } });
      if (!file) throw bad('Kaynak dosya bulunamadı.', 404, 'SOURCE_NOT_FOUND');
      let previous = null;
      if (b.previousDocumentId) {
        previous = await prisma.document.findFirst({ where: { id: String(b.previousDocumentId), projectId: pid } });
        if (!previous) throw bad('Önceki belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
        if (
          b.similarityThreshold !== undefined &&
          (!Number.isFinite(b.similarityThreshold) || b.similarityThreshold <= 0 || b.similarityThreshold > 1)
        )
          throw bad('Benzerlik eşiği 0’dan büyük ve en fazla 1 olmalıdır.', 400, 'INVALID_FIELD');
      }
      if (file.textStatus === 'unsupported')
        throw bad(
          'Bu dosya biçiminden metin çıkarılamıyor. .xls dosyasını .xlsx olarak kaydedin.',
          422,
          'UNSUPPORTED_FORMAT',
        );
      if (file.textStatus === 'failed') throw bad('Dosyanın metni çıkarılamadı.', 422, 'EXTRACT_FAILED');
      if (file.textStatus === 'pending') throw bad('Dosyanın metni henüz hazır değil.', 409, 'TEXT_NOT_READY');
      let { text, hints } = await textAndHints(file);
      let textSource = 'text-layer';
      let ocrInfo = null;
      const actor = actorOf(req);
      // Arka plan OCR'i (tesseract) bu belge icin TAMAMLANMIS ise metin OCR'dandir: kaynak, sayfa baslangiclari, guven.
      const ocrProvider = getOcrProvider();
      const ocrDone = ocrProvider?.async ? await ocrResultOf(pid, file) : null;
      if (ocrDone) {
        // Page positions in a recognised scan belong to OCR, not its empty native text layer.
        hints.pdf = {
          imageSource: file.ext !== '.pdf',
          pageCount: ocrDone.pagesTotal,
          emptyPages: ocrDone.pagesWithoutText?.length || 0,
          pagesWithoutText: (ocrDone.pagesWithoutText || []).slice(0, 20),
          unscoredPages: ocrDone.unscoredPages || [],
          retainedLayerPages: ocrDone.retainedLayerPages || [],
          lowConfidencePages: ocrDone.lowConfidencePages || [],
        };
        textSource = `ocr:${ocrProvider.name}`;
        if (Array.isArray(ocrDone.pageStarts)) hints.pageStarts = ocrDone.pageStarts;
        ocrInfo = {
          pagesTotal: ocrDone.pagesTotal ?? null,
          pagesOcr: ocrDone.pagesOcr ?? null,
          meanConfidence: ocrDone.meanConfidence ?? null,
          lowConfidencePages: ocrDone.lowConfidencePages || [],
          pagesWithoutText: ocrDone.pagesWithoutText || [],
          retainedLayerPages: ocrDone.retainedLayerPages || [],
          unscoredPages: ocrDone.unscoredPages || [],
        };
      } else if (
        needsOcr({ ext: file.ext, text, numPages: hints.numPages || 1 }) ||
        (ocrProvider?.async && hints.pdf?.emptyPages > 0)
      ) {
        const provider = getOcrProvider();
        if (!provider) {
          const persistOcr = async (tx, scoped) => {
            const proof = previous ? await captureRevisionScope(tx, scoped, pid, file.id, previous.id) : null;
            const row = await tx.ingestionProposal.create({
              data: {
                projectId: pid,
                sourceDocumentId: file.id,
                sourceFileName: file.fileName,
                previousDocumentId: previous?.id ?? null,
                status: 'ocr_required',
                textSource: 'none',
                clearanceLevel: file.clearanceLevel || 1,
                summary: {
                  code: 'OCR_REQUIRED',
                  ...(previous && b.similarityThreshold !== undefined
                    ? { diff: { similarityThreshold: b.similarityThreshold } }
                    : {}),
                  pages: hints.numPages ?? null,
                  total: 0,
                  ...(proof ? { _revisionReadScope: proof } : {}),
                },
                createdBy: actor,
              },
            });
            await audit(tx, pid, {
              action: 'INGEST_PROPOSE',
              entityType: 'ingestion',
              entityId: row.id,
              actor,
              message: proof
                ? 'Belge revizyonu önerisi oluşturuldu.'
                : `Madde çıkarmak için OCR gerekli. “${file.fileName}” metin katmanı içermiyor.`,
            });
            return row;
          };
          const p = previous
            ? await projectTx(pid, (tx) => withIngestionReader(tx, req, pid, (scoped) => persistOcr(tx, scoped)))
            : await prisma.$transaction((tx) => persistOcr(tx, req));
          return res.status(201).json({ ...proposalView(p, { withCandidates: true }), code: 'OCR_REQUIRED' });
        }
        if (provider.async) {
          // Uzun suren OCR (tesseract): ARKA PLAN isi (ocrJobs.js). Bitene kadar 202 + ilerleme; arayuz
          // GET /documents/:id/ocr ile izler ve bitince AYNI cagriyi tekrarlar (metin artik hazir).
          const doc = await loadDocForOcr(pid, file.id);
          if (!doc) throw bad('Kaynak dosya bulunamadı.', 404, 'SOURCE_NOT_FOUND');
          const view = await requestOcr({
            projectId: pid,
            doc,
            actor: req.auth?.userId ?? null,
            tokenVersion: req.auth?.tv,
            pagesWithoutText: hints.pdf?.pagesWithoutText,
          });
          if (view.state === 'ocr_failed')
            throw bad(view.error?.message || 'OCR başarısız.', 422, view.error?.code || 'OCR_FAILED');
          if (!['ocr_running', 'ocr_pending'].includes(view.state))
            throw bad('Dosya metni güncellendi. Kaynağı yeniden seçin.', 409, 'VERSION_CONFLICT');
          const { pageStarts: _ps, ...pub } = view;
          return res.status(202).json({ code: 'OCR_IN_PROGRESS', sourceDocumentId: file.id, ocr: pub });
        }
        const ocr = await provider.recognize({
          buffer: file.content,
          ext: file.ext,
          fileName: file.fileName,
          languages: ['tur', 'eng'],
        });
        const ocrText = String(ocr?.text || '').replace(/\r\n?/g, '\n');
        if (!ocrText.trim()) throw bad('OCR metin üretemedi.', 422, 'OCR_FAILED');
        if (!text.trim()) {
          // Kararli metin kurali: bos metin BIR KEZ doldurulur.
          const stored = await prisma.projectDocument.updateMany({
            where: { id: file.id, projectId: pid, extractedText: file.extractedText },
            data: { extractedText: ocrText, textStatus: 'ready' },
          });
          if (!stored.count) throw bad('Kaynak metni değişti. Belgeyi yeniden açın.', 409, 'OCR_TEXT_EXISTS');
          text = ocrText;
          file.extractedText = ocrText;
        } else text = ocrText;
        textSource = `ocr:${provider.name}`;
        delete hints.pdf;
        if (Array.isArray(ocr.pages)) hints.pageStarts = pageStartsOf(text, ocr.pages);
      }
      const { capture, split, candidates, testRevision } = await extractCandidates(pid, previous, file, text, hints, b);
      const persist = async (tx, scoped) => {
        const currentSource = await tx.projectDocument.findFirst({
          where: { id: file.id, projectId: pid },
          select: { extractedText: true, clearanceLevel: true },
        });
        if (
          !currentSource ||
          currentSource.extractedText !== file.extractedText ||
          currentSource.clearanceLevel !== file.clearanceLevel
        )
          throw bad('Kaynak değişti. Belgeyi yeniden açın.', 409, 'INGESTION_SOURCE_CHANGED');
        let diffSummary = null;
        let proof;
        let digest;
        let testLevel = 1;
        if (previous) {
          proof = await captureRevisionScope(tx, scoped, pid, file.id, previous.id);
          if (testRevision) {
            const review = await reviewTests(tx, scoped, pid, proof, candidates, { file });
            digest = review.hash;
            diffSummary = review.counts;
            testLevel = review.clearanceLevel;
          } else {
            const prior = await previousItems(tx, previous.id);
            digest = targetDigest(prior);
            const d = computeDiff(candidates, prior, { threshold: b.similarityThreshold });
            diffSummary = { ...d.counts, removedItems: d.removed };
          }
        }
        const summary = summarize(candidates, {
          ...(testRevision ? { testRevision } : {}),
          hints: { docxStyles: Boolean(hints.lineMeta), pages: hints.pageStarts ? hints.pageStarts.length : null },
          ...transferSummary(candidates, sourceInventory(hints, candidates)),
          ...(hints.rich ? { rich: summarizeCandidateRich(candidates, hints.rich.warnings) } : {}),
          ...(hints.rich?.digest ? { _docxSourceDigest: hints.rich.digest } : {}),
          ...(diffSummary ? { diff: diffSummary, _revisionReadScope: proof, _targetDigest: digest } : {}),
          ...(capture.rules ? { rules: split.stats.rules, ignored: split.stats.ignoredTotal || 0 } : {}),
        });
        if (ocrInfo) summary.ocr = ocrInfo; // triyaj ekraninda dusuk guvenli sayfa uyarisi
        const row = await tx.ingestionProposal.create({
          data: {
            projectId: pid,
            sourceDocumentId: file.id,
            sourceFileName: file.fileName,
            previousDocumentId: previous?.id ?? null,
            status: 'draft',
            textSource,
            clearanceLevel: Math.max(file.clearanceLevel || 1, previous?.clearanceLevel || 1, testLevel),
            captureRuleSetId: capture.set?.id ?? null,
            captureRuleSetVersion: capture.set?.version ?? null,
            candidates,
            summary,
            createdBy: actor,
          },
        });
        await audit(tx, pid, {
          action: 'INGEST_PROPOSE',
          entityType: 'ingestion',
          entityId: row.id,
          actor,
          newValue: proof
            ? null
            : auditValue({
                total: summary.total,
                suggested: summary.suggested,
                diff: diffSummary && { ...diffSummary, removedItems: undefined },
              }),
          message: proof
            ? 'Belge revizyonu önerisi oluşturuldu.'
            : `Madde çıkarma önerisi: "${file.fileName}" — ${summary.total} aday (${summary.suggested.requirement || 0} gereksinim önerisi)${previous ? `, ${previous.code} ile karşılaştırıldı` : ''}.`,
        });
        return row;
      };
      const p = previous
        ? await projectTx(pid, (tx) => withIngestionReader(tx, req, pid, (scoped) => persist(tx, scoped)))
        : await projectTx(pid, (tx) => persist(tx, req));
      res.status(201).json(await withRevisionLock(pid, proposalView(p, { withCandidates: true })));
    }),
  );

  // 2.2: "Tablo sütunları" bölümü: belgedeki başlık satırlı tablolar ve sütun rol önerisi. Yalnız okur.
  r.post(
    '/ingestion/tables',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const b = req.body || {};
      if (typeof b.sourceDocumentId !== 'string')
        throw bad('Kaynak dosya kimliği (sourceDocumentId) zorunludur.', 400, 'INVALID_FIELD');
      const file = await prisma.projectDocument.findFirst({ where: { id: b.sourceDocumentId, projectId: pid } });
      if (!file) throw bad('Kaynak dosya bulunamadı.', 404, 'SOURCE_NOT_FOUND');
      res.set('Cache-Control', 'no-store');
      // Metni hazır olmayan (OCR bekleyen, desteklenmeyen) dosyada tablo önerisi yoktur; akış yerleşik sürer.
      if (file.textStatus !== 'ready') return res.json({ sourceDocumentId: file.id, tables: [], truncated: false });
      const { text, hints } = await textAndHints(file);
      const { tables, truncated } = describeTables(text, { lineMeta: hints.lineMeta });
      res.json({ sourceDocumentId: file.id, tables, truncated });
    }),
  );

  // 7a: kural setini kutuphane dosyasinda DENE (hicbir sey yazmaz): oneri + kural basina isabet,
  // yok sayilan satirlar ve eslesmeyen metin.
  r.post(
    '/ingestion/preview',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const b = req.body || {};
      if (typeof b.sourceDocumentId !== 'string')
        throw bad('Kaynak dosya kimliği (sourceDocumentId) zorunludur.', 400, 'INVALID_FIELD');
      const file = await prisma.projectDocument.findFirst({ where: { id: b.sourceDocumentId, projectId: pid } });
      if (!file) throw bad('Kaynak dosya bulunamadı.', 404, 'SOURCE_NOT_FOUND');
      if (file.textStatus !== 'ready')
        throw bad('Dosyanın metni hazır değil ya da çıkarılamadı.', 422, 'TEXT_NOT_READY');
      let previous = null;
      if (b.previousDocumentId) {
        previous = await prisma.document.findFirst({ where: { id: String(b.previousDocumentId), projectId: pid } });
        if (!previous) throw bad('Önceki belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      }
      const { text, hints } = await textAndHints(file);
      if (needsOcr({ ext: file.ext, text, numPages: hints.numPages || 1 }))
        throw bad('Dosya metin katmanı içermediği için önce OCR çalıştırılmalıdır.', 422, 'OCR_REQUIRED');
      const { capture, split, candidates, testRevision } = await extractCandidates(
        pid,
        previous,
        file,
        text,
        hints,
        b,
        true,
      );
      let diff = null;
      if (previous) {
        const d = await projectTx(pid, (tx) =>
          withIngestionReader(tx, req, pid, async (scoped) => {
            const proof = await captureRevisionScope(tx, scoped, pid, file.id, previous.id);
            if (testRevision) {
              const review = await reviewTests(tx, scoped, pid, proof, candidates, { file });
              return { counts: review.counts, removed: [] };
            }
            return computeDiff(candidates, await previousItems(tx, previous.id), { threshold: b.similarityThreshold });
          }),
        );
        diff = { ...d.counts, removedItems: d.removed, ...(d.extra || {}) };
      }
      const limit = Math.min(Math.max(Number(b.limit) || 1000, 1), INGEST_MAX_CANDIDATES);
      res.set('Cache-Control', 'no-store').json({
        sourceDocumentId: file.id,
        ruleSetId: capture.set?.id ?? null,
        ruleSetVersion: capture.set?.version ?? null,
        summary: summarize(candidates, {
          ...(testRevision ? { testRevision } : {}),
          hints: { docxStyles: Boolean(hints.lineMeta), pages: hints.pageStarts ? hints.pageStarts.length : null },
          ...transferSummary(candidates, sourceInventory(hints, candidates)),
          ...(diff ? { diff } : {}),
          ...(hints.rich ? { rich: summarizeCandidateRich(candidates, hints.rich.warnings) } : {}),
        }),
        stats: {
          rules: split.stats.rules || [],
          builtinRules: split.stats.builtinRules || {},
          ignoredTotal: split.stats.ignoredTotal || 0,
        },
        ignored: split.stats.ignored || [],
        unmatched: unmatchedOf(candidates),
        candidates: candidates.slice(0, limit),
        truncated: candidates.length > limit,
      });
    }),
  );

  r.get(
    '/ingestions',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const rows = await prisma.$transaction((tx) =>
        withIngestionReader(tx, req, pid, (scoped) =>
          guardedIngestions(tx, scoped, pid, {
            sourceDocumentId: req.query.sourceDocumentId,
            status: req.query.status,
            limit: INGEST_LIST_MAX,
            headers: true,
          }),
        ),
      );
      res.json({ data: rows.map((p) => proposalView(p)) });
    }),
  );

  r.get(
    '/ingestions/:id',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const view = proposalView(await loadProposal(req, req.params.pid, req.params.id), { withCandidates: true });
      if (view.status === 'committed' && view.committedBy === actorOf(req) && !view.summary.undoneAt) {
        const receipt = await prisma.importUndoBatch.findFirst({
          where: { id: view.id, projectId: view.projectId, actorId: actorOf(req), undoneAt: null },
          select: { id: true },
        });
        if (receipt) view.undoId = receipt.id;
      }
      res.json(await withRevisionLock(req.params.pid, view));
    }),
  );

  // Retrieve a single, verified image. No draft media is published to the
  // library and no client-supplied digest or ZIP member is ever accepted.
  r.get(
    '/ingestions/:id/candidates/:candidateId/images/:index',
    wrap(async (req, res) => {
      const { pid, id, candidateId, index } = req.params;
      const version = req.query.version;
      if (typeof version !== 'string' || !/^\d{1,10}$/.test(version) || !/^\d{1,6}$/.test(index))
        throw bad('Geçersiz görsel veya öneri sürümü.', 400, 'INVALID_INPUT');
      await assertPerm(req, 'ingest_document');
      await assertPerm(req, 'read');
      const missing = () => bad('Görsel bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      const select = (proposal) => {
        assertDraft(proposal);
        if (proposal.version !== Number(version))
          throw bad('Madde önerisi değişti. Sayfayı yenileyin.', 409, 'VERSION_CONFLICT');
        const c = proposal.candidates.find((item) => item.id === candidateId);
        if (c?.rich?.state !== 'ready' || !(Number(index) < c.rich.images)) throw missing();
        return c;
      };
      const pre = await loadProposal(req, pid, id);
      const material = await readDocxMaterial(prisma, pid, pre, [select(pre)]);
      // Parsing runs outside the lock. Recheck session, version, source bytes,
      // clearance and item visibility before releasing even a single image.
      const asset = await prisma.$transaction((tx) =>
        withIngestionReader(tx, req, pid, async (scoped) => {
          if (!permits(await userPermissions(tx, scoped), 'read')) throw missing();
          const current = await guardedIngestion(tx, scoped, pid, id);
          const candidate = select(current);
          if (current.summary?._docxSourceDigest !== material.digest) throw missing();
          const source = await lockDocxMaterial(tx, pid, { id: current.sourceDocumentId }, material);
          const blocks = candidateRichPlan(candidate, material.units);
          const image = blocks && material.images.get(imageDigestAt(blocks, Number(index)));
          if (!image || !['image/jpeg', 'image/png'].includes(image.mime)) throw missing();
          await audit(tx, pid, {
            action: 'DOCUMENT_DOWNLOAD',
            entityType: 'document',
            entityId: source.id,
            actor: actorOf(scoped),
            message: 'Word içe aktarma önerisinde bir görsel önizlendi.',
          });
          return image;
        }),
      );
      res.set({
        'Content-Type': asset.mime,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, no-store',
      });
      res.send(Buffer.from(asset.data));
    }),
  );

  r.patch(
    '/ingestions/:id/candidates',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const b = req.body || {};
      if (!Array.isArray(b.ops) || !b.ops.length || b.ops.length > 2000)
        throw bad('ops listesi 1 ile 2.000 arasında işlem içermelidir.', 400, 'INVALID_OP');
      const out = await projectTx(pid, (tx) =>
        withIngestionReader(tx, req, pid, async (scoped) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ingestion:${req.params.id}`}))`;
          const p = await guardedIngestion(tx, scoped, pid, req.params.id);
          assertDraft(p);
          if (b.expectedVersion !== undefined && b.expectedVersion !== p.version)
            throw Object.assign(bad('Öneri başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
              currentVersion: p.version,
            });
          const testRevision = p.summary?.testRevision;
          if (testRevision) {
            // The source rows form one ordered definition. Only selection can
            // change here. Splitting, merging or retargeting would lose steps.
            for (const op of b.ops) {
              const keys =
                op?.op === 'set'
                  ? ['op', 'id', 'decision']
                  : op?.op === 'bulk'
                    ? ['op', 'ids', 'decision']
                    : op?.op === 'acceptSuggestions'
                      ? ['op', 'minConfidence']
                      : [];
              if (
                !keys.length ||
                Object.keys(op).some((k) => !keys.includes(k)) ||
                ![undefined, null, 'requirement', 'reject'].includes(op.decision)
              )
                throw bad('Test revizyonunda yalnızca test seçimi değiştirilebilir.', 400, 'INVALID_OP');
            }
          }
          const needsSource = b.ops.some((o) => o?.op === 'split');
          const file =
            needsSource && p.sourceDocumentId
              ? await tx.projectDocument.findFirst({
                  where: { id: p.sourceDocumentId },
                  select: { extractedText: true },
                })
              : null;
          const candidates = applyOps(p.candidates, b.ops, file?.extractedText);
          let diff = p.summary?.diff;
          let proof = p.summary?._revisionReadScope;
          let digest;
          if (p.previousDocumentId) {
            proof = await captureRevisionScope(
              tx,
              scoped,
              pid,
              p.sourceDocumentId,
              p.previousDocumentId,
              proof,
              !proof,
            );
            if (testRevision) {
              const review = await reviewTests(tx, scoped, pid, proof, candidates, { proposal: p });
              digest = review.hash;
              diff = review.counts;
            } else {
              const prior = await previousItems(tx, p.previousDocumentId);
              requireSameTarget(p, prior);
              digest = targetDigest(prior);
              const d = computeDiff(candidates, prior, { threshold: p.summary?.diff?.similarityThreshold });
              diff = { ...d.counts, removedItems: d.removed };
            }
          }
          const summary = summarize(candidates, {
            ...(testRevision ? { testRevision } : {}),
            hints: p.summary?.hints,
            ...(p.summary?.ocr ? { ocr: p.summary.ocr } : {}),
            ...transferSummary(
              candidates,
              p.summary?.transfer?.source ?? (p.summary?.rich ? { warnings: p.summary.rich.warnings } : null),
            ),
            ...(diff ? { diff, _revisionReadScope: proof, _targetDigest: digest } : {}),
            ...(p.summary?.rules ? { rules: p.summary.rules, ignored: p.summary.ignored ?? 0 } : {}),
            ...(p.summary?.rich ? { rich: summarizeCandidateRich(candidates, p.summary.rich.warnings) } : {}),
            ...(p.summary?._docxSourceDigest ? { _docxSourceDigest: p.summary._docxSourceDigest } : {}),
          });
          return tx.ingestionProposal.update({
            where: { id: p.id },
            data: { candidates, summary, version: { increment: 1 } },
          });
        }),
      );
      res.json(proposalView(out, { withCandidates: true }));
    }),
  );

  r.post(
    '/ingestions/:id/commit',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const b = req.body || {};
      let undecided = b.undecided ?? 'clause';
      if (!UNDECIDED_MODES.includes(undecided))
        throw bad(`undecided ${UNDECIDED_MODES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
      const author = await authorNameOf(req);
      const actor = actorOf(req);
      const project = await prisma.project.findUnique({ where: { id: pid } });
      // 7a: revizyonda "kaynakta kaldirildi" isareti normal guncelleme yolundan yazilir; yol oznitelik
      // tanimlarini transaction disindan okudugu icin tanim ONCEDEN (ayri islemde, bir kez) olusturulur.
      const pre = await loadProposal(req, pid, req.params.id);
      assertDraft(pre);
      if (pre.summary?.testRevision) {
        if (!pre.previousDocumentId || b.append !== undefined || b.expectedVersion === undefined)
          throw bad('Mevcut test revizyonunu ve önizleme sürümünü kontrol edin.', 400, 'INVALID_FIELD');
        undecided = 'skip';
      } else await assertIngestPerm(req, pid, b.typeKey, req.params.id, 'Madde oluşturma yetkiniz yok.');
      if (
        b.append !== undefined &&
        (!pre.previousDocumentId ||
          !b.append ||
          b.append.documentId !== pre.previousDocumentId ||
          b.typeKey ||
          b.expectedVersion === undefined)
      )
        throw bad('Ekleme için seçilen hedefi yeniden kontrol edin.', 400, 'INVALID_FIELD');
      if (b.expectedVersion !== undefined && b.expectedVersion !== pre.version)
        throw Object.assign(bad('Öneri başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
          currentVersion: pre.version,
        });
      const selected = pre.candidates.filter((c) => {
        const decision = effective(c, undecided);
        return decision !== 'reject' && decision !== 'heading' && c.rich?.state === 'ready';
      });
      const material = selected.length ? await readDocxMaterial(prisma, pid, pre, selected) : null;
      const cmsProof = pre.previousDocumentId
        ? null
        : await prepareCmsNumber(req, await documentClassFor(prisma, pid, b.clearanceLevel, pre.clearanceLevel));

      let commitRequest = req;
      const commit = async (tx, scoped) => {
        commitRequest = scoped;
        // Existing test revisions use the native test write and owner gates.
        // Creation and append still require the separate add permission.
        const grant = pre.summary?.testRevision
          ? null
          : await assertIngestPerm(
              scoped,
              pid,
              pre.previousDocumentId ? null : b.typeKey,
              req.params.id,
              undefined,
              tx,
            );
        await assertPerm(scoped, 'manage_documents');
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ingestion:${req.params.id}`}))`;
        const p = await guardedIngestion(tx, scoped, pid, req.params.id);
        assertDraft(p);
        if (!grant && (!p.summary?.testRevision || !p.previousDocumentId || b.append !== undefined))
          throw bad('Revizyon hedefi değişti.', 409, 'REVISION_TARGET_CHANGED');
        if (p.version !== pre.version || (b.expectedVersion !== undefined && b.expectedVersion !== p.version))
          throw Object.assign(bad('Öneri başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
            currentVersion: p.version,
          });
        const inventory = p.summary?.transfer?.source ?? { warnings: p.summary?.rich?.warnings ?? [] };
        const plan = transferPlan(p.candidates, undecided, inventory);
        if (plan.requiresReview && (b.confirmTextFallback !== true || b.expectedVersion !== p.version))
          throw bad(
            'Aktarılamayan içerikleri inceleyin ve devam etmek istiyorsanız bu sürüm için onay verin.',
            409,
            'TRANSFER_REVIEW_REQUIRED',
          );
        const [file] = await tx.$queryRaw`SELECT id,"fileName","extractedText","clearanceLevel"
          FROM "ProjectDocument" WHERE "projectId"=${pid} AND id=${p.sourceDocumentId}
          AND "clearanceLevel"<=${scoped.auth.clearanceLevel}::int FOR SHARE`;
        if (!file) throw bad('Kaynak dosya silindiği için öneri kesinleştirilemez.', 409, 'SOURCE_NOT_FOUND');
        const check =
          material ??
          (p.summary?._docxSourceDigest
            ? { id: file.id, text: file.extractedText, digest: p.summary._docxSourceDigest }
            : null);
        const source = check ? await lockDocxMaterial(tx, pid, file, check) : file;
        const proof = p.previousDocumentId
          ? await captureRevisionScope(
              tx,
              scoped,
              pid,
              source.id,
              p.previousDocumentId,
              p.summary?._revisionReadScope,
              !p.summary?._revisionReadScope,
            )
          : null;
        const rich = material ? await loadDocxMaterial(tx, scoped, material, source, author, grant) : null;
        if (b.pictureEdits !== undefined) {
          if (!rich || b.expectedVersion !== p.version || (p.previousDocumentId && !b.append))
            throw bad('Görseller yalnızca yeni içerik eklerken düzenlenebilir.', 409, 'INVALID_IMAGE_SELECTION');
          const pictures = planPictures(b.pictureEdits, p.candidates, undecided, rich);
          if ((pictures.excluded || pictures.emptyTables) && b.confirmTextFallback !== true)
            throw bad('Dışarıda bırakılan görselleri inceleyin.', 409, 'TRANSFER_REVIEW_REQUIRED');
          rich.pictures = pictures;
          plan.images -= pictures.excluded;
          plan.excludedImages += pictures.excluded;
          plan.movedImages = pictures.moved;
          plan.tables -= pictures.emptyTables;
          plan.excludedTables += pictures.emptyTables;
          plan.skipped += pictures.empty.size;
          if (pictures.excluded || pictures.emptyTables) plan.requiresReview = true;
        }
        const ctx = { project, author, actor, rich, revisionProof: proof, cmsProof, nodeIds: [] };
        b.fileName = source.fileName;
        const apply = !p.previousDocumentId ? commitNew : b.append ? commitAppend : commitRevision;
        const result = await apply(tx, scoped, pid, p, source, { ...b, undecided }, ctx);
        const receipt = {
          ...plan,
          savedImages: rich?.saved.images ?? 0,
          savedTables: rich?.saved.tables ?? 0,
          blockedImages: result.blockedPlacements?.images ?? 0,
          blockedTables: result.blockedPlacements?.tables ?? 0,
          source: inventory,
          conflicts: result.revision?.conflicts?.length ?? 0,
          ignored: p.summary?.ignored ?? 0,
        };
        if (
          receipt.savedImages + receipt.blockedImages !== receipt.images ||
          receipt.savedTables + receipt.blockedTables !== receipt.tables
        )
          throw bad('Aktarılan içerik adetleri beklenenle eşleşmedi.', 409, 'DOCX_RICH_UNVERIFIED');
        // Belge haritasi: belgeye yeni madde tipleri girdiyse belgenin belge baglari icin madde
        // kurallari yeniden saglanir (bag kurmayla ayni yetki; yetkisizde eksikler missingRules).
        const { missingRules } = p.summary?.testRevision
          ? { missingRules: [] }
          : await ensureRulesAfterPlacementTx(tx, scoped, pid, result.documentId);
        const committedScope = proof
          ? await captureRevisionScope(tx, scoped, pid, source.id, p.previousDocumentId, proof)
          : null;
        await tx.ingestionProposal.update({
          where: { id: p.id },
          data: {
            status: 'committed',
            targetDocumentId: result.documentId,
            committedAt: new Date(),
            committedBy: actor,
            summary: {
              ...(p.summary || {}),
              ...(committedScope ? { _revisionReadScope: committedScope } : {}),
              commit: result.created || result.revision,
              receipt,
            },
            version: { increment: 1 },
          },
        });
        await audit(tx, pid, {
          action: 'INGEST_COMMIT',
          entityType: 'ingestion',
          entityId: p.id,
          textId: proof ? null : result.code,
          actor,
          newValue: proof ? null : auditValue(result.created || result.revision),
          message: result.appended
            ? 'Belgeye yeni içerik eklendi. Mevcut maddeler korundu.'
            : proof
              ? 'Belge revizyonu önerisi kesinleştirildi.'
              : `Madde çıkarma kesinleştirildi: "${file.fileName}" -> ${result.code}.`,
        });
        if (ctx.nodeIds.length) {
          result.undoId = await recordImportTx(tx, pid, actor, {
            id: p.id,
            kind: result.appended ? 'append' : 'document',
            documentId: result.documentId,
            proposalId: p.id,
            nodeIds: ctx.nodeIds,
            grant,
            createdTypeId: ctx.createdTypeId,
          });
        }
        return { ...result, fileName: file.fileName, missingRules, receipt };
      };
      const out = await projectTx(pid, (tx) => withIngestionReader(tx, req, pid, (scoped) => commit(tx, scoped)));
      const finish = async () => {
        setCurrentModel(commitRequest.dataModel);
        const pending = [];
        try {
          if (out.posts?.length) await out.posts[0]();
          else if (out.changedRequirementIds?.length) await recomputeStatusesBulk(prisma, pid, { actor });
        } catch {
          pending.push('status');
          logger.warn('ingestion.status_failed', { proposalId: pre.id });
        }
        let impact;
        let changeRequest;
        if (out.revision && !pre.summary?.testRevision) {
          const touched = [...new Set([...(out.changedRequirementIds || []), ...(out.removedRequirementIds || [])])];
          try {
            impact = await revisionImpact(commitRequest, pid, touched);
            if (touched.length > 500) pending.push('limitedImpact');
          } catch {
            pending.push('impact');
            logger.warn('ingestion.impact_failed', { proposalId: pre.id });
          }
          if (b.createChangeRequest === true && touched.length) {
            try {
              changeRequest = await createDraftChangeRequest(commitRequest, pid, {
                title: 'Belge revizyonunun gözden geçirilmesi',
                description: 'Seçili maddeler belge revizyonu kapsamında gözden geçirilecektir.',
                category: 'requirement',
                originKind: 'customer',
                originRef: null,
                targets: touched.map((id) => ({
                  entityType: 'requirement',
                  entityId: id,
                  intendedChange: 'Müşteri revizyonuna göre gözden geçir',
                })),
              });
            } catch (e) {
              changeRequest = { error: 'Değişiklik talebi oluşturulamadı.', code: e.code || 'CHANGE_REQUEST_FAILED' };
            }
          }
        }
        res.status(201).json({
          ok: true,
          ...out,
          changedRequirementIds: undefined,
          removedRequirementIds: undefined,
          posts: undefined,
          ...(pending.length ? { pending } : {}),
          ...(impact ? { impact } : {}),
          ...(changeRequest ? { changeRequest } : {}),
        });
      };
      return withAccessScope(commitRequest.auth.clearanceLevel, finish, actor);
    }),
  );

  r.delete(
    '/ingestions/:id',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const reason = reasonOf(req, 'Öneri atma gerekçesi');
      await projectTx(pid, (tx) =>
        withIngestionReader(tx, req, pid, async (scoped) => {
          const p = await guardedIngestion(tx, scoped, pid, req.params.id);
          if (p.status === 'committed') throw bad('Kesinleşmiş öneri atılamaz.', 409, 'INGESTION_NOT_DRAFT');
          await tx.ingestionProposal.update({
            where: { id: p.id },
            data: {
              status: 'discarded',
              candidates: [],
              ...(p.previousDocumentId ? { summary: { ...p.summary, _revisionDiscardReason: reason } } : {}),
              version: { increment: 1 },
            },
          });
          await audit(tx, pid, {
            action: 'INGEST_DISCARD',
            entityType: 'ingestion',
            entityId: p.id,
            actor: actorOf(req),
            reason: p.previousDocumentId ? null : reason,
            message: p.previousDocumentId
              ? 'Belge revizyonu önerisi atıldı.'
              : `Madde çıkarma önerisi atıldı: "${p.sourceFileName}".`,
          });
        }),
      );
      res.json({ ok: true });
    }),
  );

  return r;
}
