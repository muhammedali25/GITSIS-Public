// ============================================================================
//  auditPackageBuild.js — Adim 13 (denetim paketi): plan (on kontrol) ve paket
//  dosyalarinin uretimi. Sozlesme: denetim/yol-haritasi/21-denetim-paketi-api-sozlesmesi.md
//
//  Kaynak = belge baseline'i (scope 'document', isBaseline). Paket DONMUS
//  icerikten uretilir (SnapshotItem satirlari): belge Word / HTML (docExport.js,
//  baseline modu, imza tablosu kapakta), izlenebilirlik ve dogrulama matrisi
//  (chainReports.js'in SAF satir fonksiyonlari, baseline'in yakaladigi baglardan
//  kurulan grafikle), uyum matrisi (yakalanan uyum kayitlari), gozden gecirme
//  kayitlari (reviewReport.js, degistirilemez kayit), test kosumlari, kirmizi
//  cizgili fark (docBaselines.js router'i, baseline <-> baseline), yazim kalitesi
//  (quality.js saf cozumleyici, donmus metin), yakalanan tehlikeler.
//  Baseline'da olmayan parcalar (acik kusurlar, degisiklik talepleri, denetim izi,
//  canli bulgular) dosyanin ICINDE "Paket anındaki durum (<zaman>)" diye ve
//  manifestte basis: 'live' olarak isaretlenir.
//
//  Gizlilik: tum okumalar istek kapsamli istemciden (db.js) ve cagiranin
//  izinleriyle; plan asamasinda baseline icerigi cagiranin goremedigi bir oge
//  tasiyorsa uretim reddedilir (403 HIDDEN_CONTENT). Paket hicbir proje verisini
//  degistirmez (yalniz kendi kaydini ve denetim satirlarini yazar).
// ============================================================================
import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { auditPublicationGate } from './whatIfPublication.js';
import { readFileSync } from 'node:fs';
import { prisma, bad, safeFileName, plainText, isProjectLead } from './chainCommon.js';
import { currentClearance, getScopeValue, withAccessScope } from './access.js';
import { userPermissions, allowedTypes, permits } from './permissions.js';
import { getModel } from './dataModel.js';
import { integrityOfItems } from './baselines.js';
import { stateFromItems } from './docBaselineCapture.js';
import { signatureSummary, signatureRolesOf, docBaselineRouter } from './docBaselines.js';
import { traceabilityRows, verificationRows } from './chainReports.js';
import { byTextId } from './chainGraph.js';
import { COMPLIANCE_LABELS } from './compliance.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { CaptureResponse, runInternal, jsonOf } from './internalExport.js';
import { exportDocumentHandler } from './docExport.js';
import { changeLog } from './changeRequests.js';
import { writeReviewReport } from './reviewReport.js';
import { analyzeItem } from './quality.js';
import { loadQualityContext } from './qualityRoutes.js';
import { DEFECT_OPEN } from './verification.js';
import { runIsCurrent } from './testRuns.js';
import { enumLabel } from './reportLabels.js';
import {
  loadCatalog,
  latestAssessments,
  computeChecks,
  objectiveResult,
  summarizeObjectives,
  RESULT_LABELS,
} from './auditObjectives.js';

// ---------------------------------------------------------------------------
//  Sinirlar ve sabitler
// ---------------------------------------------------------------------------
const MB = 1024 * 1024;
export function packageLimits(env = process.env) {
  const num = (v, def, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : def;
  };
  return {
    maxBytes: Math.round(num(env.AUDIT_PACKAGE_MAX_MB, 200, 1, 2000) * MB),
    chunkBytes: 4 * MB,
    maxBaselines: 10,
    attachmentMaxMbCap: 100,
  };
}
export const DEFAULT_OPTIONS = Object.freeze({
  includeHtml: true,
  template: 'auto',
  lang: 'tr',
  includeAttachments: true,
  attachmentMaxMb: 25,
  includeDefects: true,
  includeRedline: true,
  includeChangeRequests: true,
  includeQuality: true,
  includeHazards: true,
  includeAuditTrail: true,
  auditTrailLimit: 5000,
  level: null,
});
export const DO330_NOTICE =
  'Bu araç (GITSIS) DO-330’a göre nitelendirilmemiştir (araç nitelendirmesi yapılmamıştır). ' +
  'Paketteki otomatik denetim sonuçları kanıtın bağımsız olarak doğrulanmasının yerini tutmaz.';
const MARKS = ['Tasnif Dışı', 'Hizmete Özel', 'Gizli', 'Çok Gizli', 'Çok Gizli'];
export const markLabel = (level) => MARKS[level - 1] || String(level);

let TOOL_VERSION = null;
export function toolVersion() {
  if (TOOL_VERSION) return TOOL_VERSION;
  try {
    TOOL_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || '0';
  } catch {
    TOOL_VERSION = '0';
  }
  return TOOL_VERSION;
}

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const iso = (d) => (d ? new Date(d).toISOString() : '');
const liveTitle = (at) => `Paket anındaki durum (${iso(at)}) — baseline’da yer almaz.`;

/** Secenekleri dogrular (eksik alan varsayilan). */
export function normalizeOptions(raw, limits = packageLimits()) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = { ...DEFAULT_OPTIONS };
  for (const k of [
    'includeHtml',
    'includeAttachments',
    'includeDefects',
    'includeRedline',
    'includeChangeRequests',
    'includeQuality',
    'includeHazards',
    'includeAuditTrail',
  ]) {
    if (src[k] === undefined) continue;
    if (typeof src[k] !== 'boolean') throw bad(`options.${k} mantıksal olmalı.`, 400, 'INVALID_OPTIONS');
    out[k] = src[k];
  }
  if (src.template !== undefined) {
    if (!['auto', 'default', 'none'].includes(src.template))
      throw bad("options.template 'auto', 'default' ya da 'none' olmalı.", 400, 'INVALID_OPTIONS');
    out.template = src.template;
  }
  if (src.lang !== undefined) {
    if (!['tr', 'en'].includes(src.lang)) throw bad("options.lang 'tr' ya da 'en' olmalı.", 400, 'INVALID_OPTIONS');
    out.lang = src.lang;
  }
  if (src.attachmentMaxMb !== undefined) {
    const n = Number(src.attachmentMaxMb);
    if (!Number.isFinite(n) || n <= 0 || n > limits.attachmentMaxMbCap)
      throw bad(`options.attachmentMaxMb 0..${limits.attachmentMaxMbCap} arasında olmalı.`, 400, 'INVALID_OPTIONS');
    out.attachmentMaxMb = n;
  }
  if (src.auditTrailLimit !== undefined) {
    const n = Number(src.auditTrailLimit);
    if (!Number.isInteger(n) || n < 1 || n > 20000)
      throw bad('options.auditTrailLimit 1..20000 tam sayı olmalı.', 400, 'INVALID_OPTIONS');
    out.auditTrailLimit = n;
  }
  if (src.level !== undefined && src.level !== null && src.level !== '') {
    if (typeof src.level !== 'string' || src.level.length > 20)
      throw bad('options.level geçersiz.', 400, 'INVALID_OPTIONS');
    out.level = src.level;
  }
  return out;
}

// ---------------------------------------------------------------------------
//  Plan (on kontrol ve uretim ortak)
// ---------------------------------------------------------------------------
const docIdsOf = (s) => (Array.isArray(s.documentIds) && s.documentIds.length ? s.documentIds : [s.documentId]);

/**
 * Onceki baseline. Acik kimlik verilmisse gorunur olmali (404). Otomatik aramada
 * gercek onceki baseline cagiranin seviyesini asiyorsa SESSIZCE daha eski bir
 * baseline'a gecilmez: { hiddenAt } (yalniz zaman siniri; icerik okunmaz) doner.
 * @returns {Promise<{ prev: object|null, hiddenAt: Date|null }>}
 */
async function previousBaselineOf(s, explicitId, level) {
  if (explicitId) {
    const p = await prisma.projectSnapshot.findFirst({
      where: { id: String(explicitId), projectId: s.projectId, scope: 'document', isBaseline: true },
    });
    if (!p || (p.documentId !== s.documentId && !docIdsOf(p).includes(s.documentId)))
      throw bad('Önceki baseline bulunamadı.', 404, 'PREVIOUS_BASELINE_NOT_FOUND');
    if (p.id === s.id) throw bad('Önceki baseline paketin baseline’ı olamaz.', 400, 'INVALID_PREVIOUS_BASELINE');
    return { prev: p, hiddenAt: null };
  }
  // Etiket suzgecsiz tek satir: yalniz kimlik, etiket ve zaman (gizliyse icerik okunmaz).
  const rows = await prisma.$queryRaw`
    SELECT id, "clearanceLevel", "createdAt" FROM "ProjectSnapshot"
     WHERE "projectId" = ${s.projectId} AND scope = 'document' AND "documentId" = ${s.documentId}
       AND "isBaseline" = true AND "createdAt" < ${s.createdAt}
     ORDER BY "createdAt" DESC, id DESC LIMIT 1`;
  if (!rows.length) return { prev: null, hiddenAt: null };
  if (rows[0].clearanceLevel > level) return { prev: null, hiddenAt: rows[0].createdAt };
  const prev = await prisma.projectSnapshot.findFirst({ where: { id: rows[0].id, projectId: s.projectId } });
  return prev ? { prev, hiddenAt: null } : { prev: null, hiddenAt: rows[0].createdAt };
}

/** Snapshot satirlarinda cagiranin goremedigi icerigi sayar (etiket + tip okuma izni). */
function countHidden(items, level, readReq, readTest, hidden) {
  for (const it of items) {
    const d = it.data || {};
    if (Number.isInteger(d.clearanceLevel) && d.clearanceLevel > level) hidden.items += 1;
    if (it.entityType === 'requirement' && !readReq.has(d.type)) hidden.unreadable += 1;
    if (it.entityType === 'testcase' && !readTest.has(d.type)) hidden.unreadable += 1;
    if (it.entityType === 'externalLink') {
      const t = d.outsideEntityType === 'requirement' ? readReq : d.outsideEntityType === 'testcase' ? readTest : null;
      if (t && !t.has(d.outsideType)) hidden.links += 1;
    }
  }
  return hidden;
}

/**
 * Plan: baseline'lari yukler, gizli icerigi sayar, birlesik donmus durumu kurar.
 * Gizli icerik varsa 403 HIDDEN_CONTENT; baseline yoksa 404 BASELINE_NOT_FOUND.
 */
export async function buildPlan(req, pid, body, { requireLead = true, previousSelection } = {}) {
  if (requireLead && !isProjectLead(req))
    throw bad('Denetim paketi yalnız Proje Yürütücüsü tarafından üretilebilir.', 403, 'PROJECT_LEAD_REQUIRED');
  const limits = packageLimits();
  const b = body && typeof body === 'object' ? body : {};
  const ids = Array.isArray(b.baselineIds) ? [...new Set(b.baselineIds.map(String))] : [];
  if (!ids.length) throw bad('baselineIds en az bir belge baseline’ı içermeli.', 400, 'BASELINE_REQUIRED');
  if (ids.length > limits.maxBaselines)
    throw bad(`En fazla ${limits.maxBaselines} baseline seçilebilir.`, 400, 'TOO_MANY_BASELINES');
  if (b.previousBaselineId && ids.length > 1)
    throw bad('previousBaselineId yalnız tek baseline seçildiğinde verilebilir.', 400, 'INVALID_PREVIOUS_BASELINE');
  const options = normalizeOptions(b.options, limits);
  const title = typeof b.title === 'string' ? b.title.trim().slice(0, 200) : '';
  const level = currentClearance() ?? 1;
  const perms = await userPermissions(prisma, req);
  const readReq = new Set(allowedTypes(perms, 'read', 'requirement'));
  const readTest = new Set(allowedTypes(perms, 'read', 'testcase'));
  const project = await prisma.project.findUnique({
    where: { id: pid },
    select: {
      id: true,
      name: true,
      profile: true,
      codePrefix: true,
      baselineSignatureRoles: true,
      hazardsEnabled: true,
    },
  });
  if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  const roles = signatureRolesOf(project);
  const hidden = { items: 0, unreadable: 0, links: 0, records: 0 };
  const baselines = [];
  const merged = {
    items: new Map(),
    nodes: new Map(),
    docs: new Map(),
    links: new Map(),
    compliance: new Map(),
    reviewRecords: new Map(),
    testRuns: new Map(),
    hazards: new Map(),
  };
  let clearance = 1;
  const raise = (l) => {
    if (Number.isInteger(l) && l > clearance) clearance = l;
  };
  const usedReqTypes = new Set();
  const usedTestTypes = new Set();
  const seenDocs = new Map();
  const planWarnings = [];
  for (const id of ids) {
    const s = await prisma.projectSnapshot.findFirst({
      where: { id, projectId: pid, scope: 'document', isBaseline: true },
    });
    if (!s) throw bad('Belge baseline’ı bulunamadı.', 404, 'BASELINE_NOT_FOUND');
    // Ayni belgeyi iki kez kapsayan baseline'lar (ayni belge ya da alt belgeleriyle ust +
    // alt belgenin ayri baseline'i) reddedilir: hangi surumun gecerli oldugu belirsiz kalir.
    const overlap = docIdsOf(s).filter((d) => seenDocs.has(d));
    if (overlap.length)
      throw bad(
        'Seçilen baseline’lar aynı belgeyi birden çok kez kapsıyor; her belge için tek baseline seçin.',
        400,
        'OVERLAPPING_BASELINES',
        { documentIds: overlap, baselineIds: [...new Set(overlap.map((d) => seenDocs.get(d)))].concat(s.id) },
      );
    for (const d of docIdsOf(s)) seenDocs.set(d, s.id);
    raise(s.clearanceLevel);
    const items = await prisma.snapshotItem.findMany({
      where: { snapshotId: s.id },
      select: { entityType: true, entityId: true, data: true },
    });
    countHidden(items, level, readReq, readTest, hidden);
    for (const it of items) {
      const d = it.data || {};
      if (it.entityType === 'requirement') usedReqTypes.add(d.type);
      if (it.entityType === 'testcase') usedTestTypes.add(d.type);
    }
    const st = stateFromItems(items);
    const integrity = integrityOfItems(items);
    const [signatories, signatures] = await Promise.all([
      prisma.baselineSignatory.findMany({
        where: { snapshotId: s.id },
        orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.baselineSignature.findMany({ where: { snapshotId: s.id }, orderBy: { signedAt: 'asc' } }),
    ]);
    const pinned = previousSelection?.[s.id];
    const { prev, hiddenAt } = pinned
      ? pinned.id
        ? await previousBaselineOf(s, pinned.id, level)
        : { prev: null, hiddenAt: pinned.hiddenAt ? new Date(pinned.hiddenAt) : null }
      : options.includeRedline || options.includeChangeRequests || options.includeAuditTrail
        ? await previousBaselineOf(s, ids.length === 1 ? b.previousBaselineId : null, level)
        : { prev: null, hiddenAt: null };
    // Kirmizi cizgili fark onceki baseline'in icerigini de tasir: gizlilik + tip okuma
    // denetimi ve etiket ona da uygulanir. Cagiranin goremedigi bir parca varsa fark
    // uretilmez (uyari); aralik siniri yalniz zaman olarak kullanilir.
    let redline = false;
    let prevHidden = Boolean(hiddenAt);
    if (prev && options.includeRedline) {
      const prevItems = await prisma.snapshotItem.findMany({
        where: { snapshotId: prev.id },
        select: { entityType: true, entityId: true, data: true },
      });
      const ph = countHidden(prevItems, level, readReq, readTest, { items: 0, unreadable: 0, links: 0 });
      if (ph.items + ph.unreadable + ph.links > 0 || prev.clearanceLevel > level) prevHidden = true;
      else {
        redline = true;
        raise(prev.clearanceLevel);
        for (const it of prevItems) {
          const d = it.data || {};
          raise(d.clearanceLevel);
          if (it.entityType === 'requirement') usedReqTypes.add(d.type);
          if (it.entityType === 'testcase') usedTestTypes.add(d.type);
        }
      }
    }
    if (prevHidden && options.includeRedline)
      planWarnings.push({
        code: 'PREVIOUS_BASELINE_HIDDEN',
        baselineId: s.id,
        message: 'Önceki baseline’ın bir kısmını göremiyorsunuz: kırmızı çizgili fark üretilmez.',
      });
    const rootDoc = st.documents.get(s.documentId) || null;
    baselines.push({
      snap: s,
      st,
      integrity,
      prev: redline || !prevHidden ? prev : null,
      prevHidden,
      prevAt: prev?.createdAt ?? hiddenAt ?? null,
      redline,
      rootDoc,
      signature: signatureSummary(roles, signatories, signatures),
      signatories: signatories.map((x) => {
        const sig = signatures.find((y) => y.meaning === x.meaning && y.signerId === x.userId);
        return {
          meaning: x.meaningLabel,
          userId: x.userId,
          signerName: sig?.signerName ?? null,
          decision: sig?.decision ?? null,
          signedAt: sig?.signedAt ?? null,
          integrityHash: sig?.integrityHash ?? null,
          valid: Boolean(sig && integrity.ok === true && sig.integrityHash === integrity.hash),
        };
      }),
    });
    for (const [k, v] of st.documents) merged.docs.set(k, v);
    for (const [k, v] of st.nodes) merged.nodes.set(k, v);
    for (const [k, v] of st.items) merged.items.set(k, v);
    for (const v of st.links.values()) {
      raise(v.clearanceLevel);
      merged.links.set(v.id, v);
    }
    for (const [k, v] of st.compliance) {
      raise(v.clearanceLevel);
      merged.compliance.set(k, v);
    }
    for (const r of st.reviewRecords) merged.reviewRecords.set(r.recordId, r);
    for (const r of st.testRuns) merged.testRuns.set(r.id, r);
    for (const it of items) if (it.entityType === 'hazard') merged.hazards.set(it.entityId, it.data);
  }
  for (const d of merged.docs.values()) raise(d.clearanceLevel);
  for (const n of merged.nodes.values()) raise(n.clearanceLevel);
  for (const i of merged.items.values()) raise(i.data?.clearanceLevel);
  for (const h of merged.hazards.values()) raise(h.clearanceLevel);
  // Yuklenen Word sablonu belge ciktisina girer (logo, ust bilgi, kapak): docExport
  // damgayi sablonun etiketine yukseltir; plan da ayni etiketi tasir (db.js suzgecli:
  // goremedigi sablonu docExport da kullanmaz).
  if (options.template === 'auto') {
    const typeKeys = [...new Set([...merged.docs.values()].map((d) => d.typeKey).filter(Boolean))];
    if (typeKeys.length) {
      const tpls = await prisma.documentTemplate.findMany({
        where: { projectId: pid, isActive: true, typeKey: { in: typeKeys } },
        select: { clearanceLevel: true },
      });
      for (const t of tpls) raise(t.clearanceLevel);
    }
  }
  // Gozden gecirme kayitlarinin etiketi (kaydin kendisi pakete girer).
  const recordIds = [...merged.reviewRecords.keys()];
  const records = recordIds.length
    ? await prisma.reviewRecord.findMany({ where: { projectId: pid, id: { in: recordIds } } })
    : [];
  hidden.records = recordIds.length - records.length;
  for (const r of records) raise(r.clearanceLevel);
  // Kaydin icerigi kampanyanin TUM ogelerini tasir (baska belgelerdekiler dahil): bu
  // ogelerin tipleri de okunabilir olmali ve paketin tip kumesine girer.
  const recReq = new Set();
  const recTest = new Set();
  for (const r of records)
    for (const it of r.content?.items || []) {
      if (it.entityType === 'requirement') recReq.add(String(it.entityId));
      else if (it.entityType === 'testcase') recTest.add(String(it.entityId));
    }
  for (const [table, idSet, readable, used] of [
    ['Requirement', recReq, readReq, usedReqTypes],
    ['TestCase', recTest, readTest, usedTestTypes],
  ]) {
    if (!idSet.size) continue;
    const idList = [...idSet];
    const [vis, hid] = await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT id, type FROM "${table}" WHERE "projectId" = $1 AND id = ANY($2::text[]) AND "clearanceLevel" <= $3`,
        pid,
        idList,
        level,
      ),
      prisma.$queryRawUnsafe(
        `SELECT count(*)::int AS n FROM "${table}" WHERE "projectId" = $1 AND id = ANY($2::text[]) AND "clearanceLevel" > $3`,
        pid,
        idList,
        level,
      ),
    ]);
    hidden.records += hid[0]?.n || 0;
    for (const row of vis) {
      if (!readable.has(row.type)) hidden.unreadable += 1;
      used.add(row.type);
    }
  }
  const hiddenTotal = hidden.items + hidden.unreadable + hidden.links + hidden.records;
  if (hiddenTotal > 0 || clearance > level)
    throw bad('Baseline içeriğinin bir kısmını göremiyorsunuz; eksik paket üretilmez.', 403, 'HIDDEN_CONTENT', {
      hidden,
    });
  const model = await getModel(prisma, pid);
  const roleInfo = await loadRoleInfo(pid);
  return {
    ...roleInfo,
    pid,
    project,
    level,
    perms,
    options,
    title,
    baselines,
    merged,
    records,
    model,
    clearance,
    limits,
    planWarnings,
    contentTypes: { requirement: [...usedReqTypes].sort(), testcase: [...usedTestTypes].sort() },
  };
}

/** Plandaki eklerin ve tahmini boyutun hesaplanmasi (preflight + uretim ortak). */
async function attachmentPlan(plan) {
  const { pid, merged, options } = plan;
  if (!options.includeAttachments) return { included: [], skipped: [], all: [] };
  const runIds = [...merged.testRuns.keys()];
  const testIds = [...merged.items.values()].filter((x) => x.entityType === 'testcase').map((x) => x.id);
  if (!runIds.length && !testIds.length) return { included: [], skipped: [], all: [] };
  const latestAt = new Date(Math.max(...plan.baselines.map((x) => new Date(x.snap.createdAt).getTime())));
  // Ek satiri gizlilik suzgecli (db.js); dosyanin etiketi ayrica SQL'de okunur.
  const rows = await prisma.attachment.findMany({
    where: {
      projectId: pid,
      createdAt: { lte: latestAt },
      OR: [
        { entityType: 'testrun', entityId: { in: runIds } },
        { entityType: 'testcase', entityId: { in: testIds } },
      ],
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const docIds = [...new Set(rows.map((r) => r.documentId))];
  const level = currentClearance() ?? 1;
  // Gizlilik SQL'de: okuyanin seviyesini asan dosya Express'e hic gelmez (adi da gorunmez).
  const files = docIds.length
    ? await prisma.$queryRaw`
        SELECT id, "fileName", ext, "mimeType", size, "clearanceLevel" FROM "ProjectDocument"
         WHERE "projectId" = ${pid} AND id = ANY(${docIds}::text[]) AND "clearanceLevel" <= ${level}`
    : [];
  // Yalniz kimlik (zaten gorunur ek satirinda bilinen): gizli dosya ile silinmis dosyayi ayirmak icin.
  const existing = docIds.length
    ? new Set(
        (
          await prisma.$queryRaw`
            SELECT id FROM "ProjectDocument" WHERE "projectId" = ${pid} AND id = ANY(${docIds}::text[])`
        ).map((r) => r.id),
      )
    : new Set();
  const fileOf = new Map(files.map((f) => [f.id, f]));
  const maxBytes = options.attachmentMaxMb * MB;
  const included = [];
  const skipped = [];
  const seen = new Set();
  for (const a of rows) {
    const f = fileOf.get(a.documentId);
    const base = {
      attachmentId: a.id,
      entityType: a.entityType,
      entityId: a.entityId,
      documentId: a.documentId,
      fileName: f?.fileName ?? null,
      size: f?.size ?? null,
      invalidated: Boolean(a.invalidatedAt),
      summary: a.summary,
    };
    if (!f && existing.has(a.documentId))
      skipped.push({ ...base, reason: 'Dosyanın gizlilik etiketi okuyanın seviyesini aşıyor.', code: 'FILE_HIDDEN' });
    else if (!f) skipped.push({ ...base, reason: 'Kütüphane dosyası bulunamadı.', code: 'FILE_NOT_FOUND' });
    else if (f.clearanceLevel > plan.clearance)
      skipped.push({ ...base, reason: 'Dosyanın etiketi paketin etiketini aşıyor.', code: 'FILE_ABOVE_PACKAGE' });
    else if (a.invalidatedAt)
      skipped.push({ ...base, reason: 'Ek geçersiz kılınmış.', code: 'ATTACHMENT_INVALIDATED' });
    else if (f.size > maxBytes)
      skipped.push({
        ...base,
        reason: `Dosya boyut sınırını (${options.attachmentMaxMb} MB) aşıyor.`,
        code: 'FILE_TOO_LARGE',
      });
    else if (seen.has(f.id)) included.push({ ...base, duplicateOf: f.id });
    else {
      seen.add(f.id);
      included.push(base);
    }
  }
  return { included, skipped, all: rows };
}

/** On kontrol (yazmaz): { view, plan }. */
export async function preflightView(req, pid, body, planOptions) {
  const plan = await buildPlan(req, pid, body, planOptions);
  const att = await attachmentPlan(plan);
  const catalog = await loadCatalog(prisma, pid);
  const warnings = [...plan.planWarnings];
  for (const b of plan.baselines) {
    if (b.signature.status !== 'signed')
      warnings.push({
        code: 'SIGNATURES_INCOMPLETE',
        baselineId: b.snap.id,
        message: `“${b.snap.name}” baseline’ının imzaları tamamlanmamış (${b.signature.status}).`,
      });
    if (b.integrity.ok !== true)
      warnings.push({ code: 'INTEGRITY_FAILED', baselineId: b.snap.id, message: 'Baseline bütünlük özeti tutmuyor.' });
    if (!b.prevAt && (plan.options.includeRedline || plan.options.includeChangeRequests))
      warnings.push({
        code: 'NO_PREVIOUS_BASELINE',
        baselineId: b.snap.id,
        message: 'Önceki baseline yok: kırmızı çizgili fark üretilmez; değişiklik talepleri baseline’a kadar alınır.',
      });
  }
  if (att.skipped.length)
    warnings.push({ code: 'ATTACHMENTS_SKIPPED', count: att.skipped.length, message: 'Bazı ekler pakete girmeyecek.' });
  if (!catalog.objectives.length)
    warnings.push({ code: 'NO_OBJECTIVES', message: 'Amaç kataloğu boş: amaç tablosu boş üretilir.' });
  if (plan.options.level && catalog.levels.length && !catalog.levels.includes(plan.options.level))
    warnings.push({ code: 'UNKNOWN_LEVEL', message: `“${plan.options.level}” katalogdaki seviyelerden biri değil.` });
  const items = [...plan.merged.items.values()];
  const counts = {
    baselines: plan.baselines.length,
    documents: plan.merged.docs.size,
    requirements: items.filter((x) => x.entityType === 'requirement').length,
    testcases: items.filter((x) => x.entityType === 'testcase').length,
    links: plan.merged.links.size,
    reviewRecords: plan.merged.reviewRecords.size,
    testRuns: plan.merged.testRuns.size,
    complianceRecords: plan.merged.compliance.size,
    hazards: plan.merged.hazards.size,
    attachments: att.included.filter((x) => !x.duplicateOf).length,
    attachmentsSkipped: att.skipped.length,
  };
  const attachmentBytes = att.included.filter((x) => !x.duplicateOf).reduce((s, x) => s + (x.size || 0), 0);
  // Kaba tahmin: DOCX/HTML ~ 6 KB / oge / bicim, tablolar ~ 0.5 KB / satir, sabit 64 KB.
  const docFactor = plan.options.includeHtml ? 2 : 1;
  const estimatedBytes = Math.round(
    64 * 1024 +
      (counts.requirements + counts.testcases + plan.merged.nodes.size) * 6 * 1024 * docFactor * 0.35 +
      (counts.links + counts.testRuns + counts.complianceRecords) * 512 +
      attachmentBytes,
  );
  if (estimatedBytes > plan.limits.maxBytes)
    warnings.push({
      code: 'PACKAGE_TOO_LARGE',
      blocking: true,
      message: `Tahmini boyut sınırı (${Math.round(plan.limits.maxBytes / MB)} MB) aşıyor; ekleri hariç tutmayı deneyin.`,
    });
  const files = plannedFiles(plan, att);
  const view = {
    canCreate: !warnings.some((w) => w.blocking),
    clearanceLevel: plan.clearance,
    clearanceLabel: markLabel(plan.clearance),
    options: plan.options,
    baselines: plan.baselines.map(baselineSummary),
    counts,
    estimatedBytes,
    maxBytes: plan.limits.maxBytes,
    files,
    attachments: { included: att.included, skipped: att.skipped },
    objectives: {
      source: catalog.source,
      materialized: catalog.materialized,
      count: catalog.objectives.filter((x) => x.isActive).length,
      levels: catalog.levels,
      level: plan.options.level,
    },
    warnings,
  };
  return { view, plan };
}

export function baselineSummary(b) {
  return {
    id: b.snap.id,
    name: b.snap.name,
    versionLabel: b.snap.documentVersionLabel,
    documentId: b.snap.documentId,
    documentIds: docIdsOf(b.snap),
    documentCode: b.rootDoc?.code ?? null,
    documentTitle: b.rootDoc?.title ?? null,
    createdAt: b.snap.createdAt,
    clearanceLevel: b.snap.clearanceLevel,
    contentHash: b.snap.contentHash,
    integrity: { ok: b.integrity.ok, hash: b.integrity.hash ?? null },
    signature: b.signature,
    signatories: b.signatories,
    previousBaseline: b.prev
      ? { id: b.prev.id, name: b.prev.name, versionLabel: b.prev.documentVersionLabel, createdAt: b.prev.createdAt }
      : b.prevHidden
        ? { hidden: true }
        : null,
    redline: Boolean(b.redline),
  };
}

const docSlugBase = (d) => safeFileName(`${d?.code || 'BELGE'}_${d?.versionLabel || ''}`);
// ZIP ici belge adi plan basina TEK olmali (T2-E, belge 25 aday 8): indirgeme iki belgeyi ayni ada dusurebilir
// (ornegin "X-1" + "A_2" ile "X-1_A" + "2"); cakisan ikinci belgeye kimliginin ilk 8 karakteri eklenir.
const slugMaps = new WeakMap();
function docSlug(docId, plan) {
  let m = slugMaps.get(plan);
  if (!m) {
    m = new Map();
    const owner = new Map();
    for (const b of plan.baselines)
      for (const docId of docIdsOf(b.snap)) {
        const doc = b.st.documents.get(docId);
        const base = docSlugBase(doc);
        const holder = owner.get(base);
        let slug = base;
        if (holder && holder !== docId) {
          slug = `${base}_${String(docId).slice(0, 8)}`;
          while (owner.has(slug)) slug = `${slug}x`;
        }
        owner.set(slug, docId);
        m.set(docId, slug);
      }
    slugMaps.set(plan, m);
  }
  return m.get(docId);
}

/** Planlanan dosya listesi (on kontrol icin; uretimde atlanan olursa manifestte skipped). */
function plannedFiles(plan, att) {
  const o = plan.options;
  const out = [];
  const add = (path, kind, basis) => out.push({ path, kind, basis });
  for (const b of plan.baselines)
    for (const docId of docIdsOf(b.snap)) {
      add(`01-belgeler/${docSlug(docId, plan)}.docx`, 'documents', 'baseline');
      if (o.includeHtml) add(`01-belgeler/${docSlug(docId, plan)}.html`, 'documents', 'baseline');
    }
  add('02-matrisler/izlenebilirlik-matrisi.xlsx', 'traceability', 'baseline');
  add('02-matrisler/dogrulama-matrisi.xlsx', 'verification', 'baseline');
  if (complianceDocs(plan).length) add('02-matrisler/uyum-matrisi.xlsx', 'compliance', 'baseline');
  for (const r of plan.merged.reviewRecords.values()) {
    add(`03-gozden-gecirme/${safeFileName(r.campaignCode)}.docx`, 'reviews', 'baseline');
    add(`03-gozden-gecirme/${safeFileName(r.campaignCode)}.xlsx`, 'reviews', 'baseline');
  }
  add('04-test-kanitlari/test-kosumlari.xlsx', 'testRuns', 'baseline');
  for (const a of att.included.filter((x) => !x.duplicateOf))
    add(`04-test-kanitlari/ekler/${attachmentName(a)}`, 'attachments', 'baseline');
  if (o.includeDefects) add('05-kusurlar/acik-kusurlar.xlsx', 'defects', 'live');
  for (const b of plan.baselines) {
    if (o.includeRedline && b.redline) {
      add(`06-degisiklik/${redlineName(b)}.docx`, 'redline', 'baseline');
      add(`06-degisiklik/${redlineName(b)}.xlsx`, 'redline', 'baseline');
    }
  }
  if (o.includeChangeRequests) add('06-degisiklik/degisiklik-talepleri.xlsx', 'changeRequests', 'live');
  if (o.includeQuality) add('07-kalite/yazim-kalitesi.xlsx', 'quality', 'baseline');
  if (o.includeHazards && plan.project.hazardsEnabled && plan.merged.hazards.size)
    add('08-tehlike/tehlike-kutugu.xlsx', 'hazards', 'baseline');
  if (o.includeAuditTrail) add('09-denetim-izi/denetim-izi-ozeti.xlsx', 'auditTrail', 'live');
  add('10-amaclar/amac-kanit-tablosu.xlsx', 'objectives', 'baseline');
  add('10-amaclar/amac-kanit-tablosu.json', 'objectives', 'baseline');
  add('00-icindekiler.html', 'index', 'package');
  add('manifest.json', 'manifest', 'package');
  return out;
}
const attachmentName = (a) => safeFileName(`${a.documentId.slice(0, 8)}_${a.fileName || 'ek'}`);
const redlineName = (b) =>
  safeFileName(
    `fark_${b.rootDoc?.code || 'BELGE'}_${b.prev?.documentVersionLabel || 'onceki'}_${b.snap.documentVersionLabel || 'guncel'}`,
  );

function complianceDocs(plan) {
  const out = [];
  for (const d of plan.merged.docs.values()) if (plan.roleOf?.get(d.typeKey) === 'customer') out.push(d);
  return out;
}

// ---------------------------------------------------------------------------
//  Yardimcilar: XLSX tamponu, yakalanan cikti
// ---------------------------------------------------------------------------
async function capture(fn) {
  const res = new CaptureResponse(null);
  const finished = new Promise((resolve, reject) => {
    res.on('finish', resolve);
    res.on('error', reject);
  });
  await fn(res);
  if (!res.writableEnded) res.end();
  await finished;
  return { status: res.statusCode, body: res.body(), headers: res.getHeaders() };
}

/** sheets: [{ name, widths, title?, header, rows }] */
export async function xlsxBuffer(sheets) {
  const out = await capture(async (res) => {
    const x = new XlsxStreamWriter(
      res,
      sheets.map((s) => s.name),
    );
    await x.start();
    for (const s of sheets)
      await x.addSheet(s.name, { widths: s.widths }, async (sh) => {
        if (s.title) await sh.addRow([s.title], XLSX_STYLE.TITLE);
        if (s.note) await sh.addRow([s.note]);
        if (s.header) await sh.addRow(s.header, XLSX_STYLE.HEADER_BLUE);
        for (const row of s.rows || []) await sh.addRow(row.map((v) => (v === undefined || v === null ? '' : v)));
      });
    await x.finish();
  });
  return out.body;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

// ---------------------------------------------------------------------------
//  Donmus grafik (chainReports.js satir fonksiyonlari icin)
// ---------------------------------------------------------------------------
async function loadRoleInfo(pid) {
  const [types, comps] = await Promise.all([
    prisma.documentType.findMany({ where: { projectId: pid }, select: { key: true, role: true, sortIndex: true } }),
    prisma.component.findMany({ where: { projectId: pid }, select: { id: true, name: true } }),
  ]);
  return {
    roleOf: new Map(types.map((t) => [t.key, t.role])),
    typeSort: new Map(types.map((t) => [t.key, t.sortIndex])),
    compName: new Map(comps.map((c) => [c.id, c.name])),
  };
}

export function frozenGraph(plan) {
  const { merged, model } = plan;
  const reqs = [];
  const tests = [];
  for (const it of merged.items.values()) {
    const d = it.data || {};
    if (it.entityType === 'requirement')
      reqs.push({
        id: it.id,
        text_id: d.text_id,
        title: d.title,
        type: d.type,
        status: d.status,
        approvalStatus: d.approvalStatus,
        componentId: d.componentId,
        plannedVerificationMethod: d.plannedVerificationMethod,
        clearanceLevel: d.clearanceLevel,
        attributes: d.attributes || {},
        description: d.description,
        version: d.version,
      });
    else if (it.entityType === 'testcase')
      tests.push({
        id: it.id,
        text_id: d.text_id,
        title: d.title,
        type: d.type,
        verificationMethod: d.verificationMethod,
        verificationStatus: d.verificationStatus,
        approvalStatus: d.approvalStatus,
      });
  }
  const placement = new Map();
  const outside = new Set();
  for (const l of merged.links.values()) {
    if (!l.external) continue;
    const id = l.outsideId;
    if (merged.items.has(id) || outside.has(id)) continue;
    outside.add(id);
    if (l.outsideEntityType === 'requirement')
      reqs.push({
        id,
        text_id: l.outsideTextId,
        title: l.outsideTitle,
        type: l.outsideType,
        status: null,
        approvalStatus: null,
        attributes: {},
        description: '',
        version: l.outsideVersion,
        outside: true,
      });
    else if (l.outsideEntityType === 'testcase')
      tests.push({
        id,
        text_id: l.outsideTextId,
        title: l.outsideTitle,
        type: l.outsideType,
        verificationMethod: null,
        verificationStatus: null,
        approvalStatus: null,
        outside: true,
      });
    else continue;
    placement.set(id, {
      documentId: l.outsideDocumentId ?? null,
      documentCode: l.outsideDocumentCode ?? null,
      documentTitle: null,
      role: 'generic',
      componentId: null,
      sectionNumber: null,
      order: 1e9,
      nodeId: null,
      clauseNo: null,
      sourceRemoved: false,
    });
  }
  const docs = [...merged.docs.values()].map((d, i) => ({
    id: d.id,
    code: d.code,
    title: d.title,
    typeKey: d.typeKey,
    componentId: d.componentId,
    createdAt: new Date(i),
  }));
  const docById = new Map(docs.map((d) => [d.id, d]));
  const outlines = new Map();
  for (const n of [...merged.nodes.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    if (!outlines.has(n.documentId)) outlines.set(n.documentId, []);
    outlines.get(n.documentId).push(n);
  }
  for (const [docId, list] of outlines) {
    const d = docById.get(docId);
    list.forEach((n, order) => {
      const itemId = n.requirementId || n.testCaseId;
      if (!itemId) return;
      placement.set(itemId, {
        documentId: docId,
        documentCode: d?.code ?? null,
        documentTitle: d?.title ?? null,
        role: plan.roleOf.get(d?.typeKey) || 'generic',
        componentId: d?.componentId ?? null,
        sectionNumber: n.sectionNumber ?? n.number ?? null,
        order,
        nodeId: n.id,
        clauseNo: n.clauseNo,
        sourceRemoved: Boolean(n.attributes?.sourceRemoved),
      });
    });
  }
  const reqById = new Map(reqs.map((r) => [r.id, r]));
  const testById = new Map(tests.map((t) => [t.id, t]));
  const satChildren = new Map();
  const satParents = new Map();
  const verifiers = new Map();
  const verificationTypes = model.verificationLinkTypes;
  for (const l of merged.links.values()) {
    if (l.type === model.treeLinkType) {
      if (!reqById.has(l.fromId) || !reqById.has(l.toId)) continue;
      if (!satChildren.has(l.fromId)) satChildren.set(l.fromId, []);
      satChildren.get(l.fromId).push(l.toId);
      if (!satParents.has(l.toId)) satParents.set(l.toId, []);
      satParents.get(l.toId).push(l.fromId);
    } else if (verificationTypes.includes(l.type) && reqById.has(l.fromId) && testById.has(l.toId)) {
      if (!verifiers.has(l.fromId)) verifiers.set(l.fromId, []);
      verifiers.get(l.fromId).push({ testId: l.toId, suspect: l.isSuspect });
    }
  }
  const docOrder = new Map(
    [...docs]
      .sort(
        (a, b) =>
          (plan.typeSort.get(a.typeKey) ?? 999) - (plan.typeSort.get(b.typeKey) ?? 999) || a.createdAt - b.createdAt,
      )
      .map((d, i) => [d.id, i]),
  );
  const itemOrder = (a, b) => {
    const pa = placement.get(a.id);
    const pb = placement.get(b.id);
    const oa = pa ? (docOrder.get(pa.documentId) ?? 1e6) : null;
    const ob = pb ? (docOrder.get(pb.documentId) ?? 1e6) : null;
    if (pa && pb) return oa - ob || pa.order - pb.order || byTextId(a, b);
    if (pa) return -1;
    if (pb) return 1;
    return byTextId(a, b);
  };
  const subsystemOf = (r) => {
    const p = placement.get(r.id);
    if (r.componentId && plan.compName.has(r.componentId))
      return { key: `c:${r.componentId}`, name: plan.compName.get(r.componentId), componentId: r.componentId };
    if (p?.componentId && plan.compName.has(p.componentId))
      return { key: `c:${p.componentId}`, name: plan.compName.get(p.componentId), componentId: p.componentId };
    if (p?.documentId) return { key: `d:${p.documentId}`, name: p.documentTitle, documentId: p.documentId };
    return { key: 'unfiled', name: null };
  };
  return {
    model,
    reqs,
    tests,
    reqById,
    testById,
    docs,
    docById,
    roleOf: plan.roleOf,
    outlines,
    placement,
    satChildren,
    satParents,
    verifiers,
    itemOrder,
    complianceOf: merged.compliance,
    compName: plan.compName,
    subsystemOf,
    shortText: (r, max = 1000) => plainText(r.description ?? '', max),
  };
}

const mLabel = (k) => (k ? `${k}` : '');

async function traceabilityXlsx(g, frozenNote) {
  const { rows, summary } = traceabilityRows(g);
  const H = [
    'Müşteri maddesi',
    'Madde kodu',
    'Madde metni',
    'Uyum',
    'Sistem belgesi',
    'Sistem §',
    'Sistem gereksinimi',
    'Sistem başlığı',
    'Alt sistem',
    'Alt sistem belgesi',
    'Alt sistem §',
    'Alt sistem gereksinimi',
    'Alt sistem başlığı',
    'Test belgesi',
    'Test maddesi',
    'Test başlığı',
    'Yöntem',
    'Doğrulama durumu',
    'Gereksinim doğrulaması',
  ];
  const buf = await xlsxBuffer([
    {
      name: 'İzlenebilirlik Matrisi',
      widths: [12, 20, 50, 16, 12, 9, 20, 30, 18, 12, 9, 20, 30, 12, 20, 30, 16, 16, 14],
      title: 'Gereksinim izlenebilirlik matrisi',
      note: frozenNote,
      header: H,
      rows: rows.map((x) => [
        x.clause.clauseNo || x.clause.sectionNumber || '',
        x.clause.text_id,
        x.clause.text,
        COMPLIANCE_LABELS[x.compliance]?.tr || x.compliance,
        x.system?.documentCode || '',
        x.system?.sectionNumber || '',
        x.system?.text_id || '',
        x.system?.title || '',
        x.subsystem?.name || '',
        x.subsystemRequirement?.documentCode || '',
        x.subsystemRequirement?.sectionNumber || '',
        x.subsystemRequirement?.text_id || '',
        x.subsystemRequirement?.title || '',
        x.test?.documentCode || '',
        x.test?.text_id || '',
        x.test?.title || '',
        mLabel(x.method),
        x.verificationStatus ? enumLabel('testVerdict', x.verificationStatus, 'tr') : '',
        x.requirementStatus ? enumLabel('requirementStatus', x.requirementStatus, 'tr') : '',
      ]),
    },
    {
      name: 'Özet',
      widths: [30, 12],
      header: ['Ölçüt', 'Değer'],
      rows: Object.entries(summary).map(([k, v]) => [enumLabel('metric', k, 'tr'), v]),
    },
  ]);
  return { buf, summary };
}

async function verificationXlsx(g, frozenNote) {
  const { rows, summary } = verificationRows(g);
  const own = rows.filter((x) => !g.reqById.get(x.id)?.outside);
  const H = [
    'Belge',
    '§',
    'Gereksinim',
    'Başlık',
    'Tip',
    'Planlanan yöntem',
    'Etkin yöntem(ler)',
    'Doğrulayan maddeler',
    'Madde durumu',
    'Doğrulama',
    'Gereksinim doğrulaması',
    'Yöntem yok',
    'Doğrulayan yok',
  ];
  const buf = await xlsxBuffer([
    {
      name: 'Doğrulama Matrisi',
      widths: [12, 8, 22, 36, 20, 16, 18, 30, 22, 16, 16, 10, 12],
      title: 'Doğrulama matrisi',
      note: frozenNote,
      header: H,
      rows: own.map((x) => [
        x.documentCode || '',
        x.sectionNumber || '',
        x.text_id,
        x.title,
        g.model.itemType?.(x.type)?.nameTr ?? x.type,
        mLabel(x.plannedVerificationMethod),
        x.effectiveMethods.join(', '),
        x.verifyingItems.map((i) => `${i.text_id}${i.documentCode ? ` (${i.documentCode})` : ''}`).join('\n'),
        x.verifyingItems
          .map(
            (i) =>
              `${i.text_id}: ${
                i.suspect
                  ? enumLabel('testVerdict', 'Suspect', 'tr')
                  : i.verificationStatus
                    ? enumLabel('testVerdict', i.verificationStatus, 'tr')
                    : 'baseline dışında'
              }`,
          )
          .join('\n'),
        enumLabel('verification', x.verification, 'tr'),
        x.requirementStatus ? enumLabel('requirementStatus', x.requirementStatus, 'tr') : '',
        x.flags.noMethod ? 'X' : '',
        x.flags.noVerifyingItem ? 'X' : '',
      ]),
    },
    {
      name: 'Özet',
      widths: [30, 12],
      header: ['Ölçüt', 'Değer'],
      rows: [
        ['Gereksinim', own.length],
        ['Yöntem yok', own.filter((x) => x.flags.noMethod).length],
        ['Doğrulayan yok', own.filter((x) => x.flags.noVerifyingItem).length],
      ],
    },
  ]);
  return { buf, summary };
}

// ---------------------------------------------------------------------------
//  Test kosumlari: baseline anindaki gecerlilik (icerik parmak izi, tek SQL)
// ---------------------------------------------------------------------------
/** Live findings: both the child and campaign labels apply; hidden content is count-only. */
export async function packageBlockingFindings(db, pid, itemIds) {
  if (!itemIds.length) return { findings: [], hidden: 0 };
  const level = currentClearance() ?? 1;
  const rows = await db.$queryRaw`
    WITH findings AS (
      SELECT f.id, f.seq, f."entityType", f."entityId", f.severity, f.status,
        GREATEST(f."clearanceLevel", c."clearanceLevel") AS level
      FROM "ReviewFinding" f
      JOIN "ReviewCampaign" c ON c.id = f."campaignId" AND c."projectId" = f."projectId"
      WHERE f."projectId" = ${pid} AND f."entityId" = ANY(${itemIds}::text[]) AND c.status <> 'cancelled'
        AND f.severity IN ('blocking', 'major') AND f.status NOT IN ('closed', 'withdrawn')
    )
    SELECT id, seq, "entityType", "entityId", severity, status, 0::int AS hidden FROM findings WHERE level <= ${level}
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, NULL, NULL, count(*)::int FROM findings WHERE level > ${level}`;
  return {
    findings: rows.filter((r) => r.id !== null).map(({ hidden: _hidden, ...r }) => r),
    hidden: rows.find((r) => r.id === null)?.hidden ?? 0,
  };
}

async function frozenTestHashes(tests) {
  if (!tests.length) return new Map();
  const ids = tests.map((t) => t.id);
  const s = (v) => (v === undefined || v === null ? null : String(v));
  const rows = await prisma.$queryRaw`
    SELECT x.id,
           gitsis_test_hash(x.title, gitsis_rich_content(x.description), x.pre, x.vm, x.steps::jsonb, x.attrs::jsonb) AS h,
           gitsis_test_hash(x.title, x.description, x.pre, x.vm, x.steps::jsonb, x.attrs::jsonb) AS lh,
           gitsis_test_key(x.title, x.description, x.pre, x.vm, x.steps::jsonb, x.attrs::jsonb) AS k
      FROM unnest(${ids}::text[], ${tests.map((t) => s(t.data.title))}::text[],
                  ${tests.map((t) => s(t.data.description))}::text[], ${tests.map((t) => s(t.data.preconditions))}::text[],
                  ${tests.map((t) => s(t.data.verificationMethod))}::text[],
                  ${tests.map((t) => JSON.stringify(t.data.steps ?? []))}::text[],
                  ${tests.map((t) => JSON.stringify(t.data.attributes ?? {}))}::text[])
           AS x(id, title, description, pre, vm, steps, attrs)`;
  return new Map(rows.map(({ id, ...cur }) => [id, cur]));
}

/** Yakalanan koşum anahtar taşımaz, koşulan tanımın kopyasından hesaplanır. Biçim değişikliği koşumu bayatlatmaz. */
async function frozenRunKeys(runs) {
  const input = runs
    .filter((r) => r.definitionSnapshot)
    .map((r) => ({ id: r.id, def: r.definitionSnapshot, hash: r.contentHash }));
  if (!input.length) return new Map();
  const rows = await prisma.$queryRaw`SELECT r.id, gitsis_run_key(r.def, r.hash) AS k
    FROM jsonb_to_recordset(${JSON.stringify(input)}::jsonb) AS r(id text, def jsonb, hash text)`;
  return new Map(rows.map((r) => [r.id, r.k]));
}

// ---------------------------------------------------------------------------
//  Paket uretimi
// ---------------------------------------------------------------------------
/**
 * Paket dosyalarini sirayla uretir ve `sink.add(path, buffer, meta)` ile ZIP'e yazar.
 * @param {object} plan buildPlan ciktisi (+ roleOf / typeSort / compName)
 * @param {object} ctx  cloneRequestContext(req)
 * @param {{ add: Function, progress: Function, liveAt: Date, code: string, pkgMeta: object }} io
 */
export async function generateFiles(plan, ctx, io) {
  const { pid, merged, options: o } = plan;
  const liveAt = io.liveAt;
  const skipped = [];
  const warnings = [];
  const filesByKind = {};
  let clearance = plan.clearance;
  const raise = (l) => {
    if (Number.isInteger(l) && l > clearance) clearance = l;
  };
  const add = async (path, buf, meta) => {
    await io.add(path, buf, meta);
    (filesByKind[meta.kind] ||= []).push(path);
  };
  const frozenNote = (b) =>
    `Kaynak: donmuş baseline içeriği (${plan.baselines.map((x) => `${x.snap.name} ${x.snap.documentVersionLabel || ''}`.trim()).join(', ')})${b ? ` — ${b}` : ''}.`;
  const okBuf = (r) => r.status >= 200 && r.status < 300;
  // Ic uretecilerin (belge, kirmizi cizgili fark) koydugu gizlilik damgasi paketin
  // etiketine yansir (sablon etiketi, farkin iki tarafi).
  const raiseFrom = (r) => raise(Number(r.headers?.['x-classification-level']));
  const extraTestTypes = new Set();
  let hasDefects = false;
  const internalFail = (path, kind, r, basis = 'baseline') => {
    const j = jsonOf(r) || {};
    skipped.push({
      path,
      kind,
      basis,
      status: r.status,
      code: j.code || 'EXPORT_FAILED',
      reason: j.error || 'Dışa aktarma başarısız.',
    });
  };
  const steps = [];
  const step = (name, fn) => steps.push({ name, fn });

  // 1) Belgeler (Word + HTML; baseline modu, imza tablosu kapakta)
  step('documents', async () => {
    for (const b of plan.baselines)
      for (const docId of docIdsOf(b.snap)) {
        const slug = docSlug(docId, plan);
        const formats = o.includeHtml ? ['docx', 'html'] : ['docx'];
        for (const format of formats) {
          const path = `01-belgeler/${slug}.${format}`;
          const r = await runInternal(exportDocumentHandler, ctx, {
            path: '/document',
            params: { pid },
            query: { format, baselineId: b.snap.id, documentId: docId, template: o.template, lang: o.lang },
            maxBytes: plan.limits.maxBytes,
          });
          if (!okBuf(r)) internalFail(path, 'documents', r);
          else {
            raiseFrom(r);
            await add(path, r.body, { kind: 'documents', basis: 'baseline', baselineId: b.snap.id, documentId: docId });
          }
        }
      }
  });

  // 2) Matrisler (donmus baglardan)
  const g = frozenGraph(plan);
  step('matrices', async () => {
    const tr = await traceabilityXlsx(g, frozenNote());
    await add('02-matrisler/izlenebilirlik-matrisi.xlsx', tr.buf, { kind: 'traceability', basis: 'baseline' });
    const vr = await verificationXlsx(g, frozenNote('test hükümleri baseline anındaki hâliyle'));
    await add('02-matrisler/dogrulama-matrisi.xlsx', vr.buf, { kind: 'verification', basis: 'baseline' });
    const cdocs = complianceDocs(plan);
    if (cdocs.length) {
      const rows = [];
      for (const d of cdocs) {
        const nodes = (g.outlines.get(d.id) || []).filter((n) => n.requirementId);
        for (const n of nodes) {
          const r = g.reqById.get(n.requirementId);
          const c = merged.compliance.get(n.requirementId);
          const children = (g.satChildren.get(n.requirementId) || [])
            .map((id) => g.reqById.get(id)?.text_id)
            .filter(Boolean);
          rows.push([
            n.clauseNo || r?.attributes?.clause_no || '',
            r?.text_id || '',
            plainText(r?.description || r?.title || '', 500),
            COMPLIANCE_LABELS[c?.status || 'not_assessed']?.tr || c?.status,
            c?.justification || '',
            c?.remark || '',
            children.join(', '),
            d.code,
          ]);
        }
      }
      const buf = await xlsxBuffer([
        {
          name: 'Uyum Matrisi',
          widths: [12, 20, 60, 18, 40, 30, 30, 14],
          title: 'Uyum matrisi (müşteri belgeleri)',
          note: frozenNote(),
          header: [
            'Madde No',
            'Madde ID',
            'Madde metni',
            'Durum',
            'Gerekçe',
            'Açıklama',
            'Karşılayan gereksinimler',
            'Belge',
          ],
          rows,
        },
      ]);
      await add('02-matrisler/uyum-matrisi.xlsx', buf, { kind: 'compliance', basis: 'baseline' });
    }
  });

  // 3) Gozden gecirme kayitlari (degistirilemez kayit)
  step('reviews', async () => {
    for (const rec of plan.records) {
      const code = merged.reviewRecords.get(rec.id)?.campaignCode || rec.id.slice(0, 8);
      const meta = {
        draft: false,
        contentHash: rec.contentHash,
        signed: rec.signed,
        clearanceLevel: rec.clearanceLevel,
      };
      for (const format of ['docx', 'xlsx']) {
        const out = await capture((res) => writeReviewReport(res, rec.content, meta, { format, lang: o.lang }));
        await add(`03-gozden-gecirme/${safeFileName(code)}.${format}`, out.body, {
          kind: 'reviews',
          basis: 'baseline',
          recordId: rec.id,
          recordHash: rec.contentHash,
        });
      }
    }
  });

  // 4) Test kanitlari
  const att = await attachmentPlan(plan);
  step('testRuns', async () => {
    const tests = [...merged.items.values()].filter((x) => x.entityType === 'testcase');
    const hashes = await frozenTestHashes(tests);
    const runs = [...merged.testRuns.values()].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const keys = await frozenRunKeys(runs);
    const cycleIds = [...new Set(runs.map((r) => r.cycleId).filter(Boolean))];
    const envIds = [...new Set(runs.map((r) => r.environmentId).filter(Boolean))];
    const [cycles, envs] = await Promise.all([
      cycleIds.length
        ? prisma.testCycle.findMany({
            where: {
              projectId: pid,
              id: { in: cycleIds },
              plan: { clearanceLevel: { lte: currentClearance() ?? 1 } },
            },
            select: { id: true, name: true, seq: true },
          })
        : [],
      envIds.length
        ? prisma.testEnvironment.findMany({
            where: { projectId: pid, id: { in: envIds } },
            select: { id: true, name: true },
          })
        : [],
    ]);
    const cyc = new Map(cycles.map((c) => [c.id, c]));
    const env = new Map(envs.map((e) => [e.id, e]));
    const testOf = new Map(tests.map((t) => [t.id, t]));
    const latestValid = new Map();
    const runRows = runs.map((r) => {
      const t = testOf.get(r.testCaseId);
      const h = hashes.get(r.testCaseId);
      const valid = Boolean(h && runIsCurrent({ contentHash: r.contentHash, contentKey: keys.get(r.id) }, h));
      if (valid) latestValid.set(r.testCaseId, r);
      return [
        r.testTextId || t?.data?.text_id || '',
        t?.data?.title || '',
        r.seq ?? '',
        enumLabel('testVerdict', r.result, 'tr'),
        r.executedByName || '',
        iso(r.executedAt),
        r.testVersion ?? '',
        valid ? 'Geçerli' : 'Bayat (test içeriği değişmiş)',
        r.contentHash || '',
        r.cycleId ? `${cyc.get(r.cycleId)?.name ?? r.cycleId}` : '',
        r.environmentId ? (env.get(r.environmentId)?.name ?? r.environment) : r.environment || '',
        r.build || '',
        r.definitionApproved ? 'evet' : 'hayır',
        plainText(r.notes || '', 500),
      ];
    });
    const verdictRows = tests.map((t) => {
      const lv = latestValid.get(t.id);
      return [
        t.data.text_id,
        t.data.title,
        t.data.version ?? '',
        t.data.verificationStatus ? enumLabel('testVerdict', t.data.verificationStatus, 'tr') : '',
        lv ? lv.seq : '',
        lv ? iso(lv.executedAt) : '',
        hashes.get(t.id)?.h || '',
      ];
    });
    const attRows = [...att.included, ...att.skipped].map((a) => [
      a.entityType,
      a.entityType === 'testrun'
        ? merged.testRuns.get(a.entityId)?.testTextId || a.entityId
        : merged.items.get(a.entityId)?.data?.text_id || a.entityId,
      a.fileName || '',
      a.size ?? '',
      a.summary || '',
      a.invalidated ? 'geçersiz kılınmış' : '',
      a.code ? `pakete girmedi: ${a.reason}` : a.duplicateOf ? 'aynı dosya pakette' : `ekler/${attachmentName(a)}`,
    ]);
    const buf = await xlsxBuffer([
      {
        name: 'Koşumlar',
        widths: [18, 36, 8, 12, 20, 22, 8, 26, 34, 18, 18, 14, 10, 40],
        title: 'Test koşumları (baseline’ın yakaladığı kanıt)',
        note: frozenNote(
          'geçerlilik baseline anındaki test içeriğine göre; döngü / ortam adları paket anındaki adlardır',
        ),
        header: [
          'Test',
          'Başlık',
          'Sıra',
          'Sonuç',
          'Koşan',
          'Tarih',
          'Test sürümü',
          'İçerik özeti geçerliliği',
          'Koşum içerik özeti',
          'Döngü',
          'Ortam',
          'Yapı',
          'Tanım onaylı',
          'Notlar',
        ],
        rows: runRows,
      },
      {
        name: 'Hükümler',
        widths: [18, 40, 10, 16, 10, 22, 34],
        header: ['Test', 'Başlık', 'Sürüm', 'Hüküm (baseline anı)', 'Son geçerli koşum', 'Tarih', 'Test içerik özeti'],
        rows: verdictRows,
      },
      {
        name: 'Ekler',
        widths: [12, 20, 40, 12, 40, 18, 50],
        note: 'Ek listesi baseline anına kadar eklenmiş eklerdir; geçersiz kılınma durumu paket anındaki hâldir.',
        header: ['Tür', 'Öğe', 'Dosya', 'Boyut', 'Özet', 'Durum', 'Paketteki yer'],
        rows: attRows,
      },
    ]);
    await add('04-test-kanitlari/test-kosumlari.xlsx', buf, { kind: 'testRuns', basis: 'baseline' });
    for (const a of att.included.filter((x) => !x.duplicateOf)) {
      const rows = await prisma.$queryRaw`
        SELECT content, "clearanceLevel" FROM "ProjectDocument"
         WHERE id = ${a.documentId} AND "projectId" = ${pid} AND "clearanceLevel" <= ${currentClearance() ?? 1}`;
      if (!rows.length) {
        skipped.push({
          path: `04-test-kanitlari/ekler/${attachmentName(a)}`,
          kind: 'attachments',
          code: 'FILE_HIDDEN',
          reason: 'Dosya okunamadı.',
        });
        continue;
      }
      raise(rows[0].clearanceLevel);
      io.observe?.('ProjectDocument', [{ id: a.documentId, clearanceLevel: rows[0].clearanceLevel }]);
      await add(`04-test-kanitlari/ekler/${attachmentName(a)}`, Buffer.from(rows[0].content), {
        kind: 'attachments',
        basis: 'baseline',
        attachmentId: a.attachmentId,
        documentId: a.documentId,
      });
    }
    for (const a of att.skipped)
      skipped.push({
        path: null,
        kind: 'attachments',
        code: a.code,
        reason: a.reason,
        attachmentId: a.attachmentId,
        fileName: a.fileName,
      });
  });

  const itemIds = [...merged.items.keys()];
  const testIds = [...merged.items.values()].filter((x) => x.entityType === 'testcase').map((x) => x.id);

  // 5) Acik kusurlar (CANLI)
  if (o.includeDefects)
    step('defects', async () => {
      if (!['test-acceptance', 'test-system', 'test-subsystem'].some((c) => permits(plan.perms, 'read', c))) {
        skipped.push({
          path: '05-kusurlar/acik-kusurlar.xlsx',
          kind: 'defects',
          code: 'PERMISSION_DENIED',
          reason: 'Test okuma izni yok.',
        });
        return;
      }
      const runIds = [...merged.testRuns.keys()];
      const scopeIds = [...itemIds, ...runIds];
      const found = await prisma.defect.findMany({
        where: {
          projectId: pid,
          status: { in: DEFECT_OPEN },
          OR: [
            { testCaseId: { in: testIds } },
            { testRunId: { in: runIds } },
            { links: { some: { entityId: { in: scopeIds } } } },
          ],
        },
        include: { links: { select: { kind: true, entityType: true, entityId: true } } },
        orderBy: { code: 'asc' },
        take: 5000,
      });
      // GET /defects ile ayni kural: kusurun testi okunamiyorsa satir pakete girmez.
      const defTestIds = [...new Set(found.map((d) => d.testCaseId).filter(Boolean))];
      const defTests = new Map(
        (defTestIds.length
          ? await prisma.testCase.findMany({
              where: { projectId: pid, id: { in: defTestIds } },
              select: { id: true, type: true, clearanceLevel: true },
            })
          : []
        ).map((t) => [t.id, t]),
      );
      const readTest = new Set(allowedTypes(plan.perms, 'read', 'testcase'));
      const defects = found.filter(
        (d) => !d.testCaseId || (defTests.has(d.testCaseId) && readTest.has(defTests.get(d.testCaseId).type)),
      );
      for (const d of defects) if (d.testCaseId) extraTestTypes.add(defTests.get(d.testCaseId).type);
      io.observe?.('Defect', defects);
      io.observe?.('TestCase', defects.map((d) => defTests.get(d.testCaseId)).filter(Boolean));
      // Uretenin goremedigi acik kusurlar yalniz SAYI olarak bildirilir (icerik okunmaz).
      const hiddenRows = await prisma.$queryRaw`
        SELECT count(*)::int AS n FROM "Defect" d
         WHERE d."projectId" = ${pid} AND d.status = ANY(${DEFECT_OPEN}::text[])
           AND d."clearanceLevel" > ${currentClearance() ?? 1}
           AND (d."testCaseId" = ANY(${testIds}::text[]) OR d."testRunId" = ANY(${runIds}::text[])
                OR EXISTS (SELECT 1 FROM "DefectLink" l WHERE l."defectId" = d.id AND l."entityId" = ANY(${scopeIds}::text[])))`;
      const hiddenDefects = (hiddenRows[0]?.n || 0) + (found.length - defects.length);
      hasDefects = true;
      for (const d of defects) raise(d.clearanceLevel);
      if (hiddenDefects)
        warnings.push({
          code: 'DEFECTS_HIDDEN',
          count: hiddenDefects,
          message: `Göremediğiniz ${hiddenDefects} açık kusur kusur listesine alınmadı; liste eksiktir.`,
        });
      const code = (id) => merged.items.get(id)?.data?.text_id || merged.testRuns.get(id)?.testTextId || '';
      const buf = await xlsxBuffer([
        {
          name: 'Açık kusurlar',
          widths: [10, 40, 12, 14, 30, 30, 22],
          title: 'Açık kusurlar (baseline öğelerine bağlı)',
          note: `${liveTitle(liveAt)}${
            hiddenDefects
              ? ` UYARI: üretenin göremediği ${hiddenDefects} açık kusur bu listede yok; liste eksiktir.`
              : ''
          }`,
          header: ['Kod', 'Başlık', 'Önem', 'Durum', 'Ortaya çıkaran', 'Etkilediği', 'Açılış'],
          rows: defects.map((d) => [
            d.code,
            d.title,
            d.severity,
            d.status,
            d.links
              .filter((l) => l.kind === 'reveals')
              .map((l) => code(l.entityId))
              .filter(Boolean)
              .join(', '),
            d.links
              .filter((l) => l.kind === 'affects')
              .map((l) => code(l.entityId))
              .filter(Boolean)
              .join(', '),
            iso(d.createdAt),
          ]),
        },
      ]);
      await add('05-kusurlar/acik-kusurlar.xlsx', buf, {
        kind: 'defects',
        basis: 'live',
        liveAt,
        count: defects.length,
        hidden: hiddenDefects,
      });
    });

  // 6) Degisiklik gunlugu: kirmizi cizgili fark (baseline <-> baseline) + talepler (CANLI durum)
  step('changes', async () => {
    if (o.includeRedline) {
      const router = docBaselineRouter();
      for (const b of plan.baselines) {
        if (!b.redline) continue;
        for (const format of ['docx', 'xlsx']) {
          const path = `06-degisiklik/${redlineName(b)}.${format}`;
          const r = await runInternal(router, ctx, {
            path: `/spec-documents/${b.snap.documentId}/baselines/diff/export`,
            params: { pid },
            query: { from: b.prev.id, to: b.snap.id, format, lang: o.lang },
            maxBytes: plan.limits.maxBytes,
          });
          if (!okBuf(r)) internalFail(path, 'redline', r);
          else {
            raiseFrom(r);
            await add(path, r.body, {
              kind: 'redline',
              basis: 'baseline',
              fromBaselineId: b.prev.id,
              toBaselineId: b.snap.id,
            });
          }
        }
      }
    }
    if (o.includeChangeRequests) {
      const reqRows = [];
      const verRows = [];
      for (const b of plan.baselines) {
        // Yalniz bu baseline'in ogeleri / dugumleri (proje geneli degil); alt sinir zaman olarak.
        // A portable package may outlive the originating reader's source grants.
        // Keep ordinary change history, excluding publication-only associations.
        const log = await withAccessScope(
          currentClearance(),
          () =>
            changeLog({ ...ctxReq(ctx) }, pid, {
              fromAt: b.prevAt || undefined,
              toBaselineId: b.snap.id,
              scopeIds: [...b.st.items.keys(), ...b.st.nodes.keys()],
            }),
          null,
        );
        for (const c of log.requests) {
          raise(c.clearanceLevel);
          io.observe?.('ChangeRequest', [c]);
          reqRows.push([
            b.snap.name,
            c.code,
            c.title,
            c.status,
            c.decision || '',
            iso(c.decidedAt),
            iso(c.implementedAt),
            iso(c.closedAt),
            c.items,
            c.versions,
          ]);
        }
        // Surum satirlarinin etiketi raise edilmez: kapsam baseline ogeleri ve baseline'dan
        // onceki surumlerdir; ogenin etiketi hic dusmediginden (degismez 20 / 27) surumun
        // etiketi baseline'daki ogenin etiketini (paketin etiketine zaten dahil) asamaz.
        for (const v of log.versions) {
          verRows.push([
            b.snap.name,
            v.changeRequestCode || '',
            v.code || '',
            v.itemKind || '',
            v.version ?? '',
            iso(v.changedAt),
            v.changedByName || v.changedBy || '',
            v.changeNote || '',
          ]);
        }
      }
      const buf = await xlsxBuffer([
        {
          name: 'Talepler',
          widths: [24, 12, 40, 16, 14, 22, 22, 22, 10, 10],
          title: 'Değişiklik talepleri (önceki baseline → bu baseline aralığı)',
          note: liveTitle(liveAt) + ' Talep durumları paket anındaki hâlidir.',
          header: [
            'Baseline',
            'Kod',
            'Başlık',
            'Durum',
            'Karar',
            'Karar tarihi',
            'Uygulandı',
            'Kapandı',
            'Öğe',
            'Sürüm',
          ],
          rows: reqRows,
        },
        {
          name: 'Sürümler',
          widths: [24, 12, 18, 14, 8, 22, 22, 40],
          header: ['Baseline', 'Talep', 'Öğe', 'Tür', 'Sürüm', 'Tarih', 'Değiştiren', 'Değişiklik notu'],
          rows: verRows,
        },
      ]);
      await add('06-degisiklik/degisiklik-talepleri.xlsx', buf, {
        kind: 'changeRequests',
        basis: 'live',
        liveAt,
        revisionScope: 'portable-v1',
      });
    }
  });

  // 7) Yazim kalitesi (donmus metin, paket anindaki ayarlarla) + TBD listesi
  const tbdItems = new Map();
  step('quality', async () => {
    const qc = await loadQualityContext(prisma, pid);
    const findingsRows = [];
    const tbdRows = [];
    const summaryRows = [];
    let i = 0;
    for (const it of merged.items.values()) {
      const d = it.data || {};
      const level = it.entityType === 'requirement' ? (plan.model.levelOf(d.type) ?? null) : null;
      const res = analyzeItem(
        {
          title: d.title,
          description: d.description,
          plannedVerificationMethod: d.plannedVerificationMethod,
          attributes: d.attributes,
        },
        { settings: qc.settings, glossary: qc.glossary, level, kind: it.entityType },
      );
      // TBD baslikta da aranir (yasam dongusu noOpenTbd ile ayni kapsam).
      const titleTbd = analyzeItem(
        { description: d.title || '' },
        { settings: qc.settings, kind: 'documentNode' },
      ).findings.filter((f) => f.ruleId === 'QA-TBD');
      const tbd = [...res.findings.filter((f) => f.ruleId === 'QA-TBD'), ...titleTbd];
      tbdItems.set(it.id, tbd.length);
      summaryRows.push([d.text_id, d.title, it.entityType, res.score, res.findings.length, tbd.length]);
      for (const f of res.findings)
        findingsRows.push([d.text_id, f.ruleId, f.severity, f.message || '', f.excerpt || '']);
      for (const f of tbd) tbdRows.push([d.text_id, d.title, f.excerpt || '']);
      if (++i % 100 === 0) await tick();
    }
    if (!o.includeQuality) return;
    const buf = await xlsxBuffer([
      {
        name: 'Özet',
        widths: [18, 40, 14, 10, 10, 10],
        title: 'Yazım kalitesi özeti',
        note: frozenNote(
          'metinler baseline anındaki hâliyle, kurallar paket anındaki proje ayarlarıyla; muafiyetler uygulanmadı',
        ),
        header: ['Öğe', 'Başlık', 'Tür', 'Puan', 'Bulgu', 'TBD'],
        rows: summaryRows,
      },
      {
        name: 'Bulgular',
        widths: [18, 18, 12, 60, 40],
        header: ['Öğe', 'Kural', 'Önem', 'İleti', 'Alıntı'],
        rows: findingsRows,
      },
      { name: 'TBD', widths: [18, 40, 40], header: ['Öğe', 'Başlık', 'TBD ifadesi'], rows: tbdRows },
    ]);
    await add('07-kalite/yazim-kalitesi.xlsx', buf, { kind: 'quality', basis: 'baseline' });
  });

  // 8) Tehlike kutugu (modul aciksa; baseline'in yakaladigi tehlikeler)
  if (o.includeHazards && plan.project.hazardsEnabled && merged.hazards.size)
    step('hazards', async () => {
      const code = (id) => merged.items.get(id)?.data?.text_id || id;
      const buf = await xlsxBuffer([
        {
          name: 'Tehlikeler',
          widths: [10, 40, 14, 16, 16, 50],
          title: 'Tehlike kütüğü (baseline öğelerine bağlı tehlikeler)',
          note: frozenNote('baseline anındaki hâliyle'),
          header: ['Kod', 'Başlık', 'Durum', 'İlk risk sınıfı', 'Kalan risk sınıfı', 'Bağlı öğeler'],
          rows: [...merged.hazards.values()].map((h) => [
            h.code,
            h.title,
            h.status,
            h.initialRiskClass || '',
            h.residualRiskClass || '',
            (h.via || []).map((v) => `${code(v.entityId)} (${v.kind})`).join(', '),
          ]),
        },
      ]);
      await add('08-tehlike/tehlike-kutugu.xlsx', buf, { kind: 'hazards', basis: 'baseline' });
    });

  // 9) Denetim izi ozeti (CANLI okuma; onceki baseline -> bu baseline araligi; sinirli)
  if (o.includeAuditTrail)
    step('auditTrail', async () => {
      const ids = [...itemIds, ...merged.docs.keys(), ...merged.nodes.keys(), ...plan.baselines.map((b) => b.snap.id)];
      const rows = [];
      let truncated = false;
      let excluded = 0;
      for (const b of plan.baselines) {
        // Portable audit rows need the native historical subject in the package.
        // A revision stub has no subject, so omit its row before counting or limiting.
        const readerLevel = currentClearance() ?? 1;
        const portable = Prisma.sql`a."projectId"=${pid} AND a."entityId"=ANY(${ids}::text[])
          AND a."createdAt"<=${b.snap.createdAt} ${b.prevAt ? Prisma.sql`AND a."createdAt">${b.prevAt}` : Prisma.empty}
          AND a."clearanceLevel"<=${readerLevel}
          AND a."entityType" IS DISTINCT FROM 'verificationActivity'
          AND a."entityType" IS DISTINCT FROM 'hazard' AND a."entityType" IS DISTINCT FROM 'hazard-log'
          AND ${auditPublicationGate(Prisma.sql`a.id`, pid, getScopeValue('readerId'), readerLevel)}
          AND NOT gitsis_ingestion_audit_carrier(a.action,a."entityType",a."newValue")`;
        const [summary] = await prisma.$queryRaw`SELECT count(*)::int AS excluded FROM "AuditLog" a
          WHERE ${portable} AND a."clearanceLevel">${plan.clearance}`;
        excluded += summary.excluded;
        const part =
          await prisma.$queryRaw`SELECT a.id,a."createdAt",a.actor,a.action,a."entityType",a."textId",a.field,
          CASE WHEN gitsis_revision_split(a.action,a."entityType",a.field,a."oldValue",a."newValue",a.message) THEN gitsis_revision_split_message(a.message) ELSE a.message END AS message,a.reason,a."clearanceLevel" FROM "AuditLog" a WHERE ${portable} AND a."clearanceLevel"<=${plan.clearance}
          ORDER BY a."createdAt",a.id LIMIT ${o.auditTrailLimit + 1}`;
        if (part.length > o.auditTrailLimit) truncated = true;
        for (const a of part.slice(0, o.auditTrailLimit)) rows.push({ ...a, baseline: b.snap.name });
      }
      const actorIds = [...new Set(rows.map((r) => r.actor).filter(Boolean))];
      const names = new Map(
        (actorIds.length
          ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
          : []
        ).map((u) => [u.id, u.name]),
      );
      for (const r of rows) raise(r.clearanceLevel);
      io.observe?.('AuditLog', rows);
      const buf = await xlsxBuffer([
        {
          name: 'Denetim izi',
          widths: [24, 22, 20, 22, 16, 18, 16, 60, 30],
          title: 'Denetim izi özeti (önceki baseline → bu baseline aralığı)',
          note: `${liveTitle(liveAt)}${truncated ? ` Baseline başına ilk ${o.auditTrailLimit} satır alındı (kesildi).` : ''}${
            excluded ? ` Etiketi paketin etiketini aşan ${excluded} satır alınmadı.` : ''
          }`,
          header: ['Baseline', 'Zaman', 'Kişi', 'İşlem', 'Varlık', 'Kod', 'Alan', 'İleti', 'Gerekçe'],
          rows: rows.map((r) => [
            r.baseline,
            iso(r.createdAt),
            names.get(r.actor) || r.actor || '',
            r.action,
            r.entityType || '',
            r.textId || '',
            r.field || '',
            r.message || '',
            r.reason || '',
          ]),
        },
      ]);
      if (truncated) warnings.push({ code: 'AUDIT_TRAIL_TRUNCATED', message: 'Denetim izi özeti sınırda kesildi.' });
      if (excluded)
        warnings.push({
          code: 'AUDIT_TRAIL_FILTERED',
          count: excluded,
          message: `Denetim izinden etiketi paketin etiketini aşan ${excluded} satır alınmadı.`,
        });
      await add('09-denetim-izi/denetim-izi-ozeti.xlsx', buf, {
        kind: 'auditTrail',
        revisionAuditProjection: 'portable-v1',
        revisionSplitProjection: 'portable-v1',
        basis: 'live',
        liveAt,
        rows: rows.length,
        truncated,
        excluded,
      });
    });

  // 10) Amac bazinda kanit tablosu (otomatik denetimler + elle degerlendirmeler)
  let objectives = null;
  step('objectives', async () => {
    const catalog = await loadCatalog(prisma, pid);
    const latest = await latestAssessments(prisma, pid);
    for (const a of latest.values()) raise(a.clearanceLevel);
    io.observe?.('AuditObjectiveAssessment', [...latest.values()]);
    // Gozden gecirme kapsami: ogenin BASELINE'daki surumu kapanmis kampanyada gozden
    // gecirilen surum (ReviewItem.versionAtClose) olmali (reviewGate.js ile ayni kural).
    const reviewedVersions = new Map();
    for (const rec of plan.records)
      for (const it of rec.content?.items || []) {
        if (it.inScope === false || it.versionAtClose === null || it.versionAtClose === undefined) continue;
        const key = String(it.entityId);
        if (!reviewedVersions.has(key)) reviewedVersions.set(key, new Set());
        reviewedVersions.get(key).add(Number(it.versionAtClose));
      }
    const reviewCoverage = new Set();
    for (const it of merged.items.values())
      if (reviewedVersions.get(it.id)?.has(Number(it.data?.version))) reviewCoverage.add(it.id);
    const { findings: openFindings, hidden: hiddenFindings } = await packageBlockingFindings(prisma, pid, itemIds);
    if (hiddenFindings)
      warnings.push({
        code: 'FINDINGS_HIDDEN',
        count: hiddenFindings,
        message: `Göremediğiniz ${hiddenFindings} açık engelleyici / büyük bulgu var; ilgili denetim karşılanmadı sayıldı.`,
      });
    const checks = computeChecks({
      placement: g.placement,
      model: plan.model,
      items: merged.items,
      links: [...merged.links.values()],
      reviewCoverage,
      tbdItems,
      openFindings,
      hiddenFindings,
      signatures: plan.baselines.map((b) => ({
        baselineId: b.snap.id,
        name: b.snap.name,
        versionLabel: b.snap.documentVersionLabel,
        status: b.signature.status,
      })),
      baselineAt: iso(plan.baselines[0]?.snap.createdAt),
      liveAt: iso(liveAt),
    });
    const rows = catalog.objectives
      .filter((x) => x.isActive)
      .map((obj) =>
        objectiveResult(obj, checks, {
          level: o.level,
          assessment: latest.get(obj.key) || null,
          evidencePaths: {
            ...filesByKind,
            objectives: ['10-amaclar/amac-kanit-tablosu.xlsx', '10-amaclar/amac-kanit-tablosu.json'],
          },
        }),
      );
    objectives = {
      catalogSource: catalog.source,
      catalogVersion: catalog.version,
      level: o.level,
      levels: catalog.levels,
      generatedAt: iso(liveAt),
      notice:
        'Amaç kimlikleri yalnız tablo / sıra numarasıdır; özetler aracın kendi sözcükleridir, standart metni değildir. ' +
        'Süreç amaçlarının çoğu araçla ölçülemez: “Elle değerlendirilecek” durumu bir eksiklik değil, insan değerlendirmesi gerektiğini gösterir.',
      summary: summarizeObjectives(rows),
      checks,
      objectives: rows,
    };
    const json = Buffer.from(JSON.stringify(objectives, null, 2), 'utf8');
    const buf = await xlsxBuffer([
      {
        name: 'Amaçlar',
        widths: [8, 6, 60, 12, 16, 10, 22, 50, 40, 30],
        title: `Amaç bazında kanıt tablosu${o.level ? ` — seviye ${o.level}` : ''}`,
        note: objectives.notice,
        header: [
          'Tablo',
          'Sıra',
          'Özet',
          'Seviyeler',
          'Otomatik sonuç',
          'Oran',
          'Sonuç (elle değerlendirme dahil)',
          'Kanıt dosyaları',
          'Elle değerlendirme',
          'Eksik öğe (ilk 10)',
        ],
        rows: rows.map((r) => [
          r.tableRef,
          r.rowRef,
          r.summary,
          r.levels.join(', '),
          RESULT_LABELS[r.status],
          r.ratio === null ? '' : `%${Math.round(r.ratio * 100)}`,
          RESULT_LABELS[r.effectiveStatus],
          r.evidence.flatMap((e) => e.files).join('\n'),
          r.assessment
            ? `${r.assessment.statusLabel} — ${r.assessment.note} (${r.assessment.assessedByName}, ${iso(r.assessment.createdAt)})`
            : '',
          r.missing
            .slice(0, 10)
            .map((m) => `${m.redacted ? 'erişilemeyen öğe' : m.code || m.id} [${m.check}]`)
            .join(', '),
        ]),
      },
      {
        name: 'Denetimler',
        widths: [32, 16, 10, 10, 10, 12, 22],
        header: ['Denetim', 'Sonuç', 'Toplam', 'Uygun', 'Oran', 'Dayanak', 'Zaman'],
        rows: Object.values(checks).map((c) => [
          c.label,
          RESULT_LABELS[c.status] || c.status,
          c.total,
          c.ok,
          c.ratio === null ? '' : `%${Math.round(c.ratio * 100)}`,
          c.basis === 'live' ? 'paket anındaki durum' : 'baseline',
          c.at || '',
        ]),
      },
    ]);
    await add('10-amaclar/amac-kanit-tablosu.xlsx', buf, { kind: 'objectives', basis: 'baseline' });
    await add('10-amaclar/amac-kanit-tablosu.json', json, { kind: 'objectives', basis: 'baseline' });
  });

  for (let i = 0; i < steps.length; i++) {
    await io.progress({ step: steps[i].name, done: i, total: steps.length });
    await steps[i].fn();
    await tick();
  }
  await io.progress({ step: 'index', done: steps.length, total: steps.length });
  // Paketin okunmasi icin gereken tipler: plandakiler + kusurlarin testleri (+ kusur dosyasi).
  const contentTypes = {
    requirement: plan.contentTypes.requirement,
    testcase: [...new Set([...plan.contentTypes.testcase, ...extraTestTypes])].sort(),
    ...(hasDefects ? { defects: true } : {}),
  };
  return { skipped, warnings, clearance, objectives, filesByKind, attachments: att, contentTypes };
}

/** Istek baglami (changeLog gibi req alan saf fonksiyonlar icin). */
function ctxReq(ctx) {
  const req = { auth: ctx.auth, projectAccess: ctx.projectAccess, params: {}, query: {} };
  for (const [sym, value] of Object.values(ctx.symbols || {})) req[sym] = value;
  return req;
}

// ---------------------------------------------------------------------------
//  Okunur icindekiler (HTML) ve manifest
// ---------------------------------------------------------------------------
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const SIG_LABELS = {
  unsigned: 'İmzasız',
  pending: 'İmza bekliyor',
  partial: 'Kısmen imzalı',
  signed: 'İmzalandı',
  rejected: 'Reddedildi',
};
const BASIS_LABELS = { baseline: 'Baseline (donmuş)', live: 'Paket anındaki durum', package: 'Paket' };

export function indexHtml(manifest) {
  const banner = `<div class="banner">${esc(String(manifest.clearanceLabel).toLocaleUpperCase('tr-TR'))}</div>`;
  const rows = manifest.files
    .map(
      (f) =>
        `<tr><td>${esc(f.path)}</td><td>${esc(BASIS_LABELS[f.basis] || f.basis)}${
          f.basis === 'live' ? ` (${esc(f.liveAt || manifest.liveAt)})` : ''
        }</td><td class="num">${f.size}</td><td class="hash">${esc(f.sha256)}</td></tr>`,
    )
    .join('\n');
  const bl = manifest.baselines
    .map(
      (b) =>
        `<tr><td>${esc(b.documentCode || '')} ${esc(b.documentTitle || '')}</td><td>${esc(b.name)}</td><td>${esc(
          b.versionLabel || '',
        )}</td><td>${esc(b.createdAt)}</td><td class="hash">${esc(b.integrity.hash || '')} ${
          b.integrity.ok === true ? '✓' : '✗'
        }</td><td>${esc(SIG_LABELS[b.signature.status] || b.signature.status)} (${b.signature.signed}/${b.signature.total})</td></tr>`,
    )
    .join('\n');
  const sk = (manifest.skipped || [])
    .map((s) => `<li>${esc(s.path || s.fileName || s.kind)} — ${esc(s.reason)} (${esc(s.code)})</li>`)
    .join('');
  const wr = (manifest.warnings || []).map((w) => `<li>${esc(w.message)} (${esc(w.code)})</li>`).join('');
  const obj = manifest.objectives
    ? Object.entries(manifest.objectives.summary.byStatus)
        .map(([k, v]) => `<li>${esc(RESULT_LABELS[k] || k)}: ${v}</li>`)
        .join('')
    : '';
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>${esc(manifest.code)} — Denetim paketi</title>
<style>
body{font-family:Calibri,Arial,sans-serif;margin:24px;color:#111}
.banner{background:#7a1f1f;color:#fff;font-weight:bold;text-align:center;padding:6px;margin:8px 0}
table{border-collapse:collapse;width:100%;margin:8px 0 16px}
th,td{border:1px solid #999;padding:4px 6px;font-size:12px;vertical-align:top;text-align:left}
th{background:#e7e6e6}.num{text-align:right}.hash{font-family:Consolas,monospace;font-size:11px;word-break:break-all}
.notice{border:2px solid #b45309;background:#fff7ed;padding:8px;margin:12px 0}
</style></head><body>
${banner}
<h1>${esc(manifest.code)} — Denetim paketi${manifest.title ? `: ${esc(manifest.title)}` : ''}</h1>
<p class="notice"><strong>Uyarı:</strong> ${esc(manifest.tool.qualification)}</p>
<table><tbody>
<tr><th>Proje</th><td>${esc(manifest.project.name)} (${esc(manifest.project.profile)})</td></tr>
<tr><th>Üreten</th><td>${esc(manifest.generatedBy.name)}</td></tr>
<tr><th>Üretim zamanı</th><td>${esc(manifest.generatedAt)}</td></tr>
<tr><th>Canlı parçaların okunduğu an</th><td>${esc(manifest.liveAt)}</td></tr>
<tr><th>Gizlilik etiketi</th><td>${esc(manifest.clearanceLabel)}</td></tr>
<tr><th>Araç sürümü</th><td>${esc(manifest.tool.name)} ${esc(manifest.tool.version)}</td></tr>
<tr><th>Seçenekler</th><td class="hash">${esc(JSON.stringify(manifest.options))}</td></tr>
</tbody></table>
<h2>Baseline’lar</h2>
<table><thead><tr><th>Belge</th><th>Baseline</th><th>Sürüm etiketi</th><th>Zaman</th><th>Bütünlük özeti (SHA-256)</th><th>İmza durumu</th></tr></thead>
<tbody>${bl}</tbody></table>
${obj ? `<h2>Amaç bazında kanıt tablosu</h2><ul>${obj}</ul><p>Ayrıntı: 10-amaclar/amac-kanit-tablosu.xlsx</p>` : ''}
<h2>Dosyalar</h2>
<p>“Paket anındaki durum” işaretli dosyalar baseline’da yer almaz; paketin üretildiği anda canlı veriden okunmuştur.</p>
<table><thead><tr><th>Dosya</th><th>Dayanak</th><th>Boyut (bayt)</th><th>SHA-256</th></tr></thead><tbody>
${rows}
</tbody></table>
<p>manifest.json bu listedeki her dosyanın özetini içerir; manifest.json’un kendi özeti paket kaydında (manifestHash) saklanır.</p>
${sk ? `<h2>Pakete girmeyenler</h2><ul>${sk}</ul>` : ''}
${wr ? `<h2>Uyarılar</h2><ul>${wr}</ul>` : ''}
${banner}
</body></html>
`;
}
