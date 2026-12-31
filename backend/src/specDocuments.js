// ============================================================================
//  specDocuments.js — Faz 1 (IP-1.3 belge kabi, IP-1.1 kucultulmus: belge
//  tipleri ve proje profili).
//
//  Yollar (/api/projects/:pid altinda; :pid guard'i IDOR'u denetler):
//    GET    /document-types                       belge tipleri
//    POST   /document-types                       tip ekle            (manage_documents)
//    PATCH  /document-types/:key                  tip duzenle         (manage_documents)
//    DELETE /document-types/:key                  kullanilmayan tipi sil (manage_documents)
//    POST   /document-types/apply-profile         profilin eksik tiplerini ekle (proje lideri)
//    GET    /spec-documents                       belge listesi (sinirli)
//    POST   /spec-documents                       belge olustur       (manage_documents)
//         multipart: metadata + file               serbest DOCX/XLSX   (+ read, write, ingest_document)
//    GET    /spec-documents/unfiled               hicbir belgede olmayan gereksinimler (sayfali);
//                                                 ?kind=testcase testleri listeler; totals ikisinin sayisi
//    GET    /spec-documents/:docId                belge + dugum agaci (duz DFS listesi)
//    PATCH  /spec-documents/:docId                belge alanlari      (manage_documents)
//    DELETE /spec-documents/:docId                belgeyi sil (gerekce; ogeler belgesiz kalir)
//    POST   /spec-documents/:docId/nodes          dugum ekle / gereksinim yerlestir / yeni gereksinim
//    POST   /spec-documents/:docId/place          belgesiz gereksinimleri ya da testleri toplu yerlestir
//    PATCH  /spec-documents/:docId/nodes/:nodeId  heading/text/clause icerigi
//    POST   /spec-documents/:docId/nodes/:nodeId/move | indent | outdent | transfer | promote
//    DELETE /spec-documents/:docId/nodes/:nodeId  dugum (+alt agac) sil; ogeler belgesiz kalir
//  Proje disi: GET /api/document-profiles (profil katalogu).
//
//  Kurallar: yapi islemleri proje kilidi altinda tek transaction; denetim satiri
//  ayni transaction'da; bir gereksinim/test en fazla bir dugumde (409
//  ALREADY_PLACED); belgeye yerlestirme parentId / Satisfies baglarini
//  DEGISTIRMEZ; bolum numaralari okumada hesaplanir.
// ============================================================================
import { documentClassFor } from './documentClassification.js';
import { readWordCover, saveWordCover, wordCoverState } from './wordCover.js';
import { mountCompatibilityRoutes } from './documentCompatibility.js';
import { purposeSummary, purposeView, requestedPurpose } from './documentPurpose.js';
import { officeSettings } from './euroOfficeProtocol.js';
import { MAX_OFFICE_BYTES, officeHash, readOfficeBytes, validateOfficeBytes } from './euroOfficeStorage.js';
import { replaceCoverTitle } from './officeCoverTitle.js';
import { recordImportTx } from './importUndoRecord.js';
import { prepareFreeSpreadsheet } from './freeSpreadsheet.js';
import { prepareFreeWord } from './freeWordImport.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { cmsConfig } from './cmsAdapter.js';
import express from 'express';
import multer from 'multer';
import { promisify } from 'node:util';
import { createHash, randomBytes } from 'node:crypto';
import { profileModelRows } from './dataModelProfiles.js';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  hasPerm,
  isProjectLead,
  authorNameOf,
  optString,
  createRequirementTx,
  normalizePlannedMethod,
  labelOf,
  DEFAULT_DOCUMENT_VERSION_LABEL,
} from './chainCommon.js';
import {
  NODE_KINDS,
  DOCUMENT_ROLES,
  DOCUMENT_STATUSES,
  PROFILE_KEYS,
  PROJECT_PROFILES,
  profileSummary,
  seedProfile,
} from './docProfiles.js';
import { keyAfter, keyBefore, keyBetween, sequentialKeys, compareKeys } from './sortKey.js';
import { storedFeatures, normalizeFeatures, roleDefaults, sameFeatures } from './docTypeFeatures.js';
import { isValidClearanceLevel } from './constants.js';
import { componentKeyOf, currentModel } from './dataModel.js';
import { decodeEntities, richPlainText } from './richText.js';
import { cleanRichText } from './sanitize.js';
import { prepareRichText } from './richRefs.js';
import {
  assertChangeNoteTx,
  assertReviewReasonTx,
  documentSubmittedTx,
  removalReasonRequiredTx,
} from './changeNotePolicy.js';
import { lastDocuments } from './placementHistory.js';
import { validateParentType } from './logic.js';
import { listDefs, validateAndMergeAttributes, extractAttributeInput } from './attributes.js';
import { assertClearance, withAccessScope } from './access.js';
import { userPermissions, allowedTypes, canClassify, permits } from './permissions.js';
import { lockMap, assertEditable, assertEditableMany, releaseEditLock } from './editLocks.js';
import { buildDocumentOrder } from './docExport.js';
import { registerItemUpdater } from './itemUpdaters.js';
import { setVersionMeta, versionSourceOf } from './versionMeta.js';
import { optionalChangeNote, normalizeReason, isMeaningfulReason, requireReason, scopeReason } from './reason.js';
import { afterItemChangeTx } from './proposals.js';
import { prepareNewTestCase, createTestCaseTx } from './itemCreate.js';
import { tadValues } from './tadFields.js';
import { createTadCategoryTx, nextTadId, tadParentTx } from './tadCategories.js';
import { tadCategoryPairs } from './tadCategoryPairs.js';
import { syncTadLinksTx } from './tadLinks.js';
import { mountAbbreviations } from './documentAbbreviations.js';
import { mountDocumentQualityChecks } from './documentQualityChecks.js';
import { documentReferenceView } from './documentReferences.js';
import { mountDocumentStandards } from './documentStandards.js';
import { documentRequirementIds, nextTdk28Ids, readDeletedRequirements, rememberRequirement } from './tdk28.js';
import { assertMayUnlistTx } from './approverLists.js';
import { moveToTrash } from './trashPlus.js';
import { archiveNodesTx } from './trashNodes.js';
import { recomputeProjectApprovals } from './approvals.js';
import { softDeleteTx } from './softDelete.js';
import {
  setParentDocumentTx,
  createDocumentLinkTx,
  linkCustomName,
  DOCUMENT_LINK_KINDS,
  STRUCTURAL_LINK_KINDS,
} from './documentMap.js';
import { filterReadableTypes } from './documentTypeAccess.js';
import { ensureComponentLink } from './components.js';
import { ensureRulesForDocumentTx } from './documentLinkRules.js';
import {
  rightsForDocs,
  rightsFrom,
  canTransferOwnership,
  assertDocumentEdit,
  isDocumentManager,
  isDocumentCompleted,
  proposeRemovalTx,
  nodeFlags,
  approvalStamp,
  writeRemovalAuditTx,
  openRoundOf,
} from './documentRounds.js';
import { assertQdmsEdit, qdmsContentLocked, qdmsDisplayStatus, qdmsGuardOf, qdmsGuardsFor } from './qdmsGuard.js';
import { documentMilestones, effectiveVersion, lastPublicationSql } from './documentMilestones.js';
import { cmsNumberRouter, consumeCmsNumber, prepareCmsNumber } from './cmsNumbers.js';
import { applyOutlineTx, applyPurposeTx, mountOutlineRoutes, prepareOutline } from './outlineStart.js';
import { invalidPlan, limitError as outlineLimit } from './outlinePlan.js';
import { TEMPLATE_LIMITS } from './docxTemplate.js';
import { uploadGate } from './uploadGate.js';

export const DOC_NODE_MAX = 20000;
export const DOC_LIST_MAX = 500;
export const MAX_NODE_DEPTH = 20;
export const MIGRATION_KEY = 'documents-v1';
const CONTAINER_KINDS = new Set(['heading', 'requirement', 'clause', 'testItem']);
const CODE_RE = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,39}$/u;
const KEY_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;
// Kısaltma belge kodunun önekidir (resolveCode): CODE_RE ile aynı alfabe, en fazla 20 karakter.
const SHORT_CODE_RE = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,19}$/u;
/** Kısaltma karşılaştırması: Türkçe büyük harfe katlanır ("tid" = "TİD", "TID" ≠ "TİD"). */
const foldShortCode = (s) => String(s).toLocaleUpperCase('tr-TR');

/**
 * Belge tipinin ad / kısaltma alanlarını doğrular (belge tipi POST / PATCH ucu ve proje oluşturma AYNI
 * kuralı kullanır): verilen ad boş olamaz (≤ 200), verilen kısaltma boş olamaz, harf ya da rakamla başlar,
 * en fazla 20 karakterdir ve yalnız harf, rakam, nokta, tire, alt çizgi içerir (Türkçe harfler geçerlidir).
 * @returns {{name?: string, shortCode?: string}} yalnız verilen alanlar (kırpılmış)
 */
export function documentTypeNameFields(b) {
  const out = {};
  const name = optString(b?.name, 'name', 200);
  if (name !== undefined) {
    if (!name) throw bad('Doküman türü adı (name) boş olamaz.', 400, 'INVALID_FIELD');
    out.name = name;
  }
  const shortCode = optString(b?.shortCode, 'shortCode', 20);
  if (shortCode !== undefined) {
    if (!shortCode || !SHORT_CODE_RE.test(shortCode))
      throw bad(
        'Kısaltma (shortCode) bir harf veya rakamla başlamalı, en fazla 20 karakter olmalı ve yalnızca harf, rakam, nokta, tire veya alt çizgi içermelidir.',
        400,
        'INVALID_FIELD',
      );
    out.shortCode = shortCode;
  }
  return out;
}

/** POST /api/projects `documentTypeNames` gövdesi -> [[tipAnahtarı, { name?, shortCode? }]] (boş giriş atlanır). */
export function normalizeDocumentTypeNames(input) {
  if (input === undefined || input === null) return [];
  if (typeof input !== 'object' || Array.isArray(input))
    throw bad(
      'documentTypeNames { "<doküman türü>": { "name": "…", "shortCode": "…" } } biçiminde olmalıdır.',
      400,
      'INVALID_DOCUMENT_TYPE_NAMES',
    );
  const out = [];
  for (const [key, raw] of Object.entries(input).slice(0, 200)) {
    if (raw === null || raw === undefined) continue;
    if (typeof raw !== 'object' || Array.isArray(raw))
      throw bad(
        `"${String(key).slice(0, 48)}" için { "name": "…", "shortCode": "…" } bekleniyor.`,
        400,
        'INVALID_DOCUMENT_TYPE_NAMES',
      );
    const fields = documentTypeNameFields(raw);
    if (Object.keys(fields).length) out.push([key, fields]);
  }
  return out;
}

/**
 * Yeni projenin belge tiplerine seçilen ad / kısaltmaları yazar (profil tohumlandıktan sonra, aynı
 * transaction). Bilinmeyen tip ve iki tipte aynı kısaltma reddedilir: kısaltma belge kodu önekidir.
 * @returns {Promise<string[]>} denetim iletisi için değişiklik özetleri
 */
export async function applyDocumentTypeNamesTx(tx, projectId, pairs) {
  if (!pairs.length) return [];
  const types = await tx.documentType.findMany({
    where: { projectId },
    select: { id: true, key: true, name: true, shortCode: true },
  });
  const byKey = new Map(types.map((t) => [t.key, t]));
  for (const [key] of pairs)
    if (!byKey.has(key))
      throw bad(`"${String(key).slice(0, 48)}" doküman türü bu projede yok.`, 400, 'UNKNOWN_DOCUMENT_TYPE');
  const next = new Map(types.map((t) => [t.key, t.shortCode]));
  for (const [key, f] of pairs) if (f.shortCode !== undefined) next.set(key, f.shortCode);
  const touched = new Set(pairs.filter(([, f]) => f.shortCode !== undefined).map(([key]) => key));
  const seen = new Map();
  for (const [key, code] of next) {
    const folded = foldShortCode(code);
    const other = seen.get(folded);
    // Yalnız bu istekte verilen bir kısaltmanın yol açtığı çakışma reddedilir.
    if (other !== undefined && (touched.has(key) || touched.has(other)))
      throw bad(
        `"${code}" kısaltması birden fazla doküman türünde kullanılamaz (${other}, ${key}).`,
        409,
        'DUPLICATE_SHORT_CODE',
      );
    if (other === undefined) seen.set(folded, key);
  }
  const changes = [];
  for (const [key, f] of pairs) {
    const before = byKey.get(key);
    const data = {};
    if (f.name !== undefined && f.name !== before.name) data.name = f.name;
    if (f.shortCode !== undefined && f.shortCode !== before.shortCode) data.shortCode = f.shortCode;
    if (!Object.keys(data).length) continue;
    await tx.documentType.update({ where: { id: before.id }, data });
    changes.push(`${key} → ${data.name ?? before.name} (${data.shortCode ?? before.shortCode})`);
  }
  return changes;
}

// ---------------------------------------------------------------------------
//  Şablonsuz belge (Belge haritası): belgeye ÖZEL belge tipi
// ---------------------------------------------------------------------------
/** Belgenin içeriği -> belge tipinin eklenebilir düğüm türleri. Madde tipi listeleri boş = projedeki tümü serbest. */
export const CUSTOM_CONTENT_NODE_KINDS = Object.freeze({
  requirement: ['heading', 'text', 'requirement', 'clause'],
  design: ['heading', 'text'],
  analysis: ['heading', 'text'],
  structured: ['heading', 'text'],
  test: ['heading', 'text', 'testItem'],
  mixed: ['heading', 'text', 'requirement', 'clause', 'testItem'],
  text: ['heading', 'text'],
  cloud: [],
});
export const CUSTOM_CONTENTS = Object.keys(CUSTOM_CONTENT_NODE_KINDS);

// Preserve Nextcloud file IDs, query and fragment. No request is sent to the URL.
function cloudAddress(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  const invalid = () => bad('Geçerli bir HTTPS bulut bağlantısı girin.', 400, 'INVALID_CLOUD_URL');
  if (!/^https:\/\/[^/?#\\]/i.test(raw) || /[\s\\\p{Cc}]/u.test(raw) || raw.length > 4096) throw invalid();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw invalid();
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.href.length > 4096)
    throw invalid();
  return url.href;
}

/**
 * POST /spec-documents `custom` gövdesini doğrular: ad 1–120 karakter, kısaltma mevcut kural
 * (documentTypeNameFields), içerik desteklenen bir yazım türü.
 * @returns {{name: string, shortCode: string, content: string}}
 */
export function normalizeCustomDocument(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input))
    throw bad('custom { name, shortCode, content } biçiminde olmalıdır.', 400, 'INVALID_FIELD');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 120)
    throw bad('Doküman adı (custom.name) 1 ile 120 karakter olmalıdır.', 400, 'INVALID_FIELD');
  if (typeof input.shortCode !== 'string') throw bad('Kısa kod (custom.shortCode) zorunludur.', 400, 'INVALID_FIELD');
  const { shortCode } = documentTypeNameFields({ shortCode: input.shortCode });
  if (!shortCode) throw bad('Kısa kod (custom.shortCode) zorunludur.', 400, 'INVALID_FIELD');
  if (!CUSTOM_CONTENTS.includes(input.content))
    throw bad(`custom.content ${CUSTOM_CONTENTS.join(' | ')} olmalıdır.`, 400, 'INVALID_FIELD');
  return { name, shortCode, content: input.content };
}

/**
 * Belgeye özel tip anahtarı ASLA yeniden kullanılmaz: silinen bir tipin anahtarına bağlı eski atıflar
 * (yaşam döngüsü `appliesTo: 'document:<anahtar>'`, kayıtlı görünümler, şablonlar) yeni belgeye miras
 * kalmasın. Anahtar = gövde + kısa rastgele ek; kullanılan anahtar UsedIdentifier (kind 'documentTypeKey')
 * defterine yazılır ve defterdeki / mevcut anahtarlar atlanır. Rastgele ek, bu düzeltmeden ÖNCE silinmiş
 * (deftere yazılmamış) anahtarların da tekrar üretilmemesini sağlar.
 */
const DEDICATED_KEY_KIND = 'documentTypeKey';
async function freshDedicatedKey(tx, pid, base) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const key = `${base}-${randomBytes(3).toString('hex')}`;
    const [type, used] = await Promise.all([
      tx.documentType.findUnique({ where: { projectId_key: { projectId: pid, key } }, select: { id: true } }),
      tx.$queryRaw`SELECT 1 FROM "UsedIdentifier" WHERE "projectId" = ${pid} AND kind = ${DEDICATED_KEY_KIND} AND value = ${key}`,
    ]);
    if (!type && !used.length) {
      await tx.$executeRaw`INSERT INTO "UsedIdentifier" ("projectId", kind, value) VALUES (${pid}, ${DEDICATED_KEY_KIND}, ${key}) ON CONFLICT DO NOTHING`;
      return key;
    }
  }
  throw bad('Doküman türü anahtarı üretilemedi. Yeniden deneyin.', 409, 'DOCUMENT_TYPE_EXISTS');
}

/** Kısa koddan belge tipi anahtarı gövdesi (ASCII, küçük harf, tire). */
function customKeyBase(shortCode) {
  const slug = String(shortCode)
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
  return `ozel-${slug || 'belge'}`;
}

/** Sırası verilmeyen tip sona eklenir: listede öne geçen uygun tip içe aktarmanın varsayılanı olur. */
async function lastSortIndex(tx, projectId) {
  const { _max } = await tx.documentType.aggregate({ where: { projectId }, _max: { sortIndex: true } });
  return (_max.sortIndex ?? 0) + 10;
}

/**
 * Belgeye ÖZEL belge tipi (rol 'generic', tekil anahtar, içeriğe göre düğüm türleri) — çağıranın transaction'ında.
 * Gereksinim / test tipi listeleri BOŞ bırakılır: boş = projenin veri modelindeki her tip serbest (arayüz ve
 * sunucu aynı kuralı okur), böylece belgede madde oluşturmak hazır tip gerektirmez. Dosyadan içe alma serbest
 * metin ve bulut bağlantısı dışında açıktır. `dedicated` sütunu belge silinince tipin temizlenmesini ve tipin yalnız
 * belgesini okuyabilen üyelere listelenmesini sağlar (documentTypeAccess.js).
 * `role`: varsayılan 'generic'; tipsiz projede müşteri belgesi içe alma 'customer' verir (uyum takibi,
 * müşteri kapsamı rol varsayılanlarından gelir — eski müşteri tipiyle aynı davranış).
 */
export async function createCustomDocumentTypeTx(
  tx,
  pid,
  { name, shortCode, content, role = 'generic' },
  actor = null,
) {
  const key = await freshDedicatedKey(tx, pid, customKeyBase(shortCode));
  const sortIndex = await lastSortIndex(tx, pid);
  const t = await tx.documentType.create({
    data: {
      projectId: pid,
      key,
      name,
      shortCode,
      role,
      description: '',
      nodeKinds: [...CUSTOM_CONTENT_NODE_KINDS[content]],
      authoringPurpose: content,
      reqTypes: [],
      testTypes: [],
      repeatable: true,
      features: normalizeFeatures(
        { acceptsIngestion: ['requirement', 'test', 'mixed', 'structured'].includes(content) },
        bad,
      ),
      dedicated: true,
      sortIndex,
    },
  });
  await audit(tx, pid, {
    action: 'DOCTYPE_CREATE',
    entityType: 'document-type',
    entityId: t.id,
    actor,
    newValue: auditValue(typeView(t)),
    message: `Doküman tipi eklendi (dokümana özel): ${t.name} (${t.key}).`,
  });
  return t;
}

/**
 * Tekrarlanamaz tipte ikinci belge reddi (belge oluşturma ve müşteri belgesi içe alma aynı kuralı kullanır).
 * Müşteri rolünde ileti kullanıcıyı revizyon içe alma yoluna yönlendirir (sahip kararı 5).
 */
export async function assertTypeRepeatable(db, pid, type, allowDuplicateType = false) {
  if (type.repeatable) return;
  const n = await db.document.count({ where: { projectId: pid, typeKey: type.key } });
  if (n > 0 && allowDuplicateType !== true)
    throw bad(
      `Projede “${type.name}” tipinde zaten bir doküman var. Bu tipte yalnızca bir doküman oluşturabilirsiniz.` +
        (type.role === 'customer' ? ' Müşteriden gelen yeni sürüm için mevcut dokümanı revizyon olarak içe alın.' : ''),
      409,
      'DOCUMENT_TYPE_NOT_REPEATABLE',
    );
}

// ---------------------------------------------------------------------------
//  Bolum numaralari (saf)
// ---------------------------------------------------------------------------
/**
 * Dugumleri DFS sirasina dizer; heading dugumleri ana hat numarasi ("3.2.1")
 * alir, diger dugumler icinde bulunduklari basligin numarasini (sectionNumber)
 * tasir. Ust dugumu gorunmeyen dugumler koke eklenir.
 * @returns {Array<node & {depth, number, sectionNumber, position, childCount}>}
 */
export function buildOutline(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map();
  for (const n of nodes) {
    const p = n.parentNodeId && byId.has(n.parentNodeId) && n.parentNodeId !== n.id ? n.parentNodeId : null;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(n);
  }
  for (const list of kids.values()) list.sort((a, b) => compareKeys(a.sortKey, b.sortKey) || compareKeys(a.id, b.id));
  const out = [];
  const seen = new Set();
  const walk = (parentId, depth, parentNumber) => {
    const list = kids.get(parentId) || [];
    let hc = 0;
    list.forEach((n, position) => {
      if (seen.has(n.id) || depth > MAX_NODE_DEPTH + 5) return;
      seen.add(n.id);
      let number = null;
      if (n.kind === 'heading') {
        hc += 1;
        number = parentNumber ? `${parentNumber}.${hc}` : String(hc);
      }
      const entry = {
        ...n,
        depth,
        number,
        sectionNumber: number || parentNumber || '',
        position,
        childCount: (kids.get(n.id) || []).length,
      };
      out.push(entry);
      walk(n.id, depth + 1, number || parentNumber);
    });
  };
  walk(null, 0, '');
  return out;
}

// ---------------------------------------------------------------------------
//  Yardimcilar
// ---------------------------------------------------------------------------
export const typeView = (t) => ({
  id: t.id,
  key: t.key,
  name: t.name,
  shortCode: t.shortCode,
  role: t.role,
  description: t.description,
  authoringPurpose: t.authoringPurpose ?? null,
  nodeKinds: t.nodeKinds,
  reqTypes: t.reqTypes,
  testTypes: t.testTypes,
  idPrefix: t.idPrefix,
  repeatable: t.repeatable,
  optional: t.optional,
  generated: t.generated,
  sortIndex: t.sortIndex,
  isActive: t.isActive,
  // 7a: kayitli cikti profili (bos nesne = varsayilan).
  exportProfile: t.exportProfile || {},
  // V6: role gore degistirilmis tip ozellikleri (bos nesne = rol varsayilanlari; etkin degerler
  // docTypeFeatures.featuresOf ile cozulur, frontend aynasi utils/docTypeFeatures.js).
  features: storedFeatures(t.features),
  // Belge haritasi: yalniz bir belgeye ait (sablonsuz) tip; belge silinince temizlenir.
  dedicated: t.dedicated === true,
});

/**
 * Belge DTO'larindaki `parentDocumentId`, cagiranin OKUYAMADIGI bir belgeyi gostermez (null olur).
 * parentDocumentId baglardan ham SQL ile esitlenir (documentMap.syncPrimaryParentTx: tum baglar
 * sayilir), bu yuzden gizli bir belgenin kimligi DTO'ya sizmasin. Alan ve bicimi ayni kalir.
 * @param {object} db istek kapsamli Prisma (Document gizlilik / cop kutusu suzgeci)
 * @param {Array<{parentDocumentId?:string|null}>} docs yerinde degistirilir
 */
export async function redactHiddenParents(db, pid, docs) {
  const ids = [...new Set(docs.map((d) => d?.parentDocumentId).filter(Boolean))];
  if (!ids.length) return docs;
  const seen = new Set(
    (await db.document.findMany({ where: { projectId: pid, id: { in: ids } }, select: { id: true } })).map((d) => d.id),
  );
  for (const d of docs) if (d?.parentDocumentId && !seen.has(d.parentDocumentId)) d.parentDocumentId = null;
  return docs;
}

export function documentView(d, extra = {}) {
  return {
    ...(d.cloudUrl ? { cloudUrl: d.cloudUrl } : {}),
    ...(d.euroOfficeFormat === 'xlsx'
      ? { officeFormat: 'xlsx', nativeSpreadsheet: true, officeBytes: d.euroOfficeSize }
      : d.euroOfficeHash
        ? { nativeWord: true, wordBytes: d.euroOfficeSize }
        : {}),
    id: d.id,
    projectId: d.projectId,
    typeKey: d.typeKey,
    code: d.code,
    documentNumber: d.documentNumber ?? '',
    ...(d.cmsNumberRequestId ? { cmsNumberAllocated: true } : {}),
    stockNumber: d.stockNumber ?? '',
    title: d.title,
    versionLabel: d.versionLabel,
    status: d.status,
    description: d.description,
    clearanceLevel: d.clearanceLevel,
    ownerId: d.ownerId,
    parentDocumentId: d.parentDocumentId,
    sourceDocumentId: d.sourceDocumentId,
    componentId: d.componentId,
    captureRuleSetId: d.captureRuleSetId ?? null,
    // Belge onay listesi (documentApproval.js); bos = onaya gonderilmedi.
    approverIds: extra.rights?.qdmsManaged ? [] : (d.approverIds ?? []),
    // 07-belge-onayi: her zaman duzenleyenler (onaylayanla kesisim = "her zaman duzenleyebilir").
    editorIds: [],
    createdBy: d.createdBy,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    ...extra,
  };
}

// Saklanan durumu "butun maddeler onayli" bilgisiyle gosterimde "approved" olabilen degerler.
const DERIVABLE_STATUSES = ['draft', 'in_review'];

/**
 * Belge basina GOSTERILEN durum (`displayStatus`): yasam dongusu olmayan belgede, okuyanin gorebildigi
 * gereksinim / test maddelerinin tamami onayliysa "approved"; yoksa saklanan durum. Salt okunur; saklanan
 * `status`, PATCH ve ciktilar degismez. Liste icin de belge sayisindan bagimsiz sayida sorgu.
 */
async function displayStatuses(req, pid, docs, guards) {
  const out = new Map(docs.map((d) => [d.id, d.status]));
  for (const [id, process] of guards) out.set(id, qdmsDisplayStatus(process));
  const derivable = docs.filter((d) => !guards.has(d.id) && DERIVABLE_STATUSES.includes(d.status));
  if (!derivable.length) return out;
  const { documentApprovalStatuses, getWorkflowModel } = await import('./workflowRoutes.js');
  const wfm = await getWorkflowModel(prisma, pid);
  const ids = derivable.filter((d) => !wfm.workflowForDocument(d.typeKey)).map((d) => d.id);
  if (!ids.length) return out;
  const statuses = await documentApprovalStatuses(prisma, pid, ids, await userPermissions(prisma, req));
  for (const id of ids) if (statuses.get(id) === 'Approved') out.set(id, 'approved');
  return out;
}

/** B2-3: anlati (baslik / metin / madde metni) dugum turleri. */
export const NARRATIVE_NODE_KINDS = ['heading', 'text', 'clause'];

/**
 * B2-3 / Dongu 2 (K2-2, K2-5, K2-8): yasam dongusu OLMAYAN belge onayli (anlati kilitli) mi: saklanan
 * durum 'approved' ya da belge duzeyinde SAKLANAN `approvalCompletedAt` (onay oylamayla tamamlandiginda
 * ya da durum 'approved' saklandiginda yazilir; yalniz POST .../reopen temizler). Maddelerin canli
 * durumundan turetilmez: sonradan giren bekleyen madde kilidi acmaz, onayli maddelerle kurulan yeni
 * taslak kilitlenmez. Okuyandan bagimsiz; satir her cagrida (verilen transaction'da) yeniden okunur.
 * Tamamlanmış turun kilidi yaşam döngüsünden bağımsızdır; eski durum kilitleri yaşam döngüsüne tabidir.
 */
export async function documentApprovalState(db, pid, doc) {
  const { documentHasWorkflow } = await import('./workflowRoutes.js');
  const [row] = await db.$queryRaw`
    SELECT "status", "approvalCompletedAt" FROM "Document" WHERE id = ${doc.id} AND "projectId" = ${pid}`;
  const cur = row ?? doc;
  if (cur.approvalCompletedAt) return { managed: false, approved: true, stored: cur.status === 'approved' };
  if (await documentHasWorkflow(db, pid, doc.typeKey)) return { managed: true, approved: false, stored: false };
  if (cur.status === 'approved') return { managed: false, approved: true, stored: true };
  return { managed: false, approved: false, stored: false };
}

/**
 * K1-F3: belge basina `narrativeLocked` (assertNarrativeEditable'in reddettigi kosulun aynisi; okuyandan
 * bagimsiz). Liste icin belge sayisindan bagimsiz sorgu.
 */
export async function narrativeLocks(db, pid, docs, guards) {
  const out = new Map(docs.map((d) => [d.id, false]));
  if (!docs.length) return out;
  const { getWorkflowModel } = await import('./workflowRoutes.js');
  const wfm = await getWorkflowModel(db, pid);
  const unmanaged = new Set(docs.filter((d) => !wfm.workflowForDocument(d.typeKey)).map((d) => d.id));
  const ids = docs.map((d) => d.id);
  const processes = guards ?? (await qdmsGuardsFor(db, ids));
  const rows = await db.$queryRaw`
    SELECT id, "status", "approvalCompletedAt" FROM "Document" WHERE id = ANY(${ids}::text[]) AND "projectId" = ${pid}`;
  for (const r of rows)
    if (
      qdmsContentLocked(processes.get(r.id)) ||
      r.approvalCompletedAt ||
      (unmanaged.has(r.id) && r.status === 'approved')
    )
      out.set(r.id, true);
  return out;
}

/** B2-3: onayli belgede anlati dugumu degismez (409 DOCUMENT_APPROVED; once yeniden acilir). */
export async function assertNarrativeEditable(db, pid, doc) {
  if (qdmsContentLocked(await qdmsGuardOf(db, doc.id)))
    throw bad('Bu aşamada QDMS dokümanı değiştirilemez.', 409, 'QDMS_CONTENT_LOCKED');
  if (!(await documentApprovalState(db, pid, doc)).approved) return;
  throw bad(
    'Doküman onaylı. Başlık ve metin düğümlerini değiştirmek için önce dokümanı yeniden açın.',
    409,
    'DOCUMENT_APPROVED',
    { documentId: doc.id },
  );
}

/** V4: belge yanitindaki surum alanlari (`documentRevisions` sonucu; yoksa saklanan etiket, taslak). */
export const revisionFields = (rev, d) => ({
  versionLabel: rev?.versionLabel ?? d.versionLabel,
  versionState: rev?.versionState ?? 'draft',
  lastBaselineLabel: rev?.lastBaselineLabel ?? null,
  storedVersionLabel: rev?.storedVersionLabel ?? d.versionLabel,
});

// Proje kilidini beklerken üyelik, oturum, rol ve veri modeli değişebilir.
export function withDocumentWriter(tx, req, pid, write) {
  return withDocxWriteScope(tx, req, pid, async (fresh) => {
    const key = fresh.projectAccess.roleKey;
    const role =
      key && key !== 'admin' ? await tx.systemRole.findUnique({ where: { key }, select: { isActive: true } }) : null;
    if (!role?.isActive) throw bad('Etkin rol gerekiyor.', 403, 'PROJECT_ACCESS_DENIED');
    const project = await tx.project.findUnique({
      where: { id: pid },
      select: { id: true, codePrefix: true, archivedAt: true },
    });
    if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
    if (project.archivedAt) throw bad('Proje arşivlendi.', 409, 'PROJECT_ARCHIVED');
    return write(tx, fresh, project);
  });
}

function assertNumberProof(project, proof, level) {
  if (!proof) return;
  if (cmsConfig(project).enabled !== Boolean(proof.requestId) || (proof.requestId && proof.level !== level))
    throw bad('Doküman numarasını güncel sınıfla yeniden doğrulayın.', 409, 'CMS_ALLOCATION_REQUIRED');
}

async function assertDocumentManagerOrPermission(req, doc, body) {
  const manager = isDocumentManager(req, doc);
  if (body.ownerId !== undefined && (body.ownerId ?? null) !== (doc.ownerId ?? null) && !manager)
    throw bad(
      'Doküman sahipliğini yalnız doküman sahibi, Proje Yürütücüsü, Teknik Yürütücü ve Yönetici devredebilir.',
      403,
      'DOCUMENT_PERMISSIONS_FORBIDDEN',
    );
  if (!manager) await assertPerm(req, 'manage_documents');
}

export async function loadDocument(pid, docId, db = prisma) {
  const d = await db.document.findFirst({ where: { id: String(docId), projectId: pid } });
  if (!d) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  return d;
}

/**
 * Adim 10 (5b kalani): yazma yollarinda belge + yasam dongusu kapisi. Saklanan durum
 * yoksa (bugun her belge) ek sorgu yok; icerik kilitleyen durumda 409 WORKFLOW_LOCKED,
 * durumun yazma rolu disinda 403 WORKFLOW_STATE_ROLE.
 */
/**
 * Tur 3 (11): istegi yapan bu belgenin componentId'sini PATCH ile degistirebilir mi (belge yoneticisi ya da
 * manage_documents; onayi tamamlanmamis; yasam dongusu duzenlemeye izin veriyor).
 */
export async function mayPatchDocumentComponent(req, pid, d) {
  if (d.status === 'approved' || d.approvalCompletedAt) return false;
  const process = await qdmsGuardOf(prisma, d.id);
  if (!d.ownerId || d.ownerId !== req.auth?.userId || qdmsContentLocked(process)) return false;
  if (!isDocumentManager(req, d) && !(await hasPerm(req, 'manage_documents'))) return false;
  if (d.workflowState) {
    try {
      const { assertDocumentWorkflowAllowsEdit } = await import('./workflowRoutes.js');
      await assertDocumentWorkflowAllowsEdit(prisma, pid, d, req);
    } catch {
      return false;
    }
  }
  return true;
}

function assertDocumentOpen(doc) {
  if (isDocumentCompleted(doc))
    throw bad('Doküman onaylı. Değişiklik için önce dokümanı yeniden açın.', 409, 'DOCUMENT_APPROVED', {
      documentId: doc.id,
    });
}

export async function loadDocumentForWrite(pid, docId, req, db = prisma) {
  const d = await loadDocument(pid, docId, db);
  await assertQdmsEdit(db, d, req.auth?.userId);
  assertDocumentOpen(d);
  if (d.workflowState) {
    const { assertDocumentWorkflowAllowsEdit } = await import('./workflowRoutes.js');
    await assertDocumentWorkflowAllowsEdit(db, pid, d, req);
  }
  return d;
}
async function loadType(db, pid, key) {
  const t = await db.documentType.findUnique({ where: { projectId_key: { projectId: pid, key: String(key) } } });
  if (!t) throw bad('Doküman türü bulunamadı.', 404, 'DOCUMENT_TYPE_NOT_FOUND');
  return t;
}
/**
 * Belgeye madde girdikten sonra (aynı transaction): belgenin belge bağları için madde kuralları
 * (documentLinkRules.ensureRulesForDocumentTx; yetki kuralı belge bağı kurmayla aynı). Bağsız belgede
 * tek sorgu; izin yalnız bağ varken okunur.
 */
export function ensureRulesAfterPlacementTx(tx, req, pid, documentId) {
  return ensureRulesForDocumentTx(tx, pid, documentId, {
    actor: actorOf(req),
    canManageModel: () => hasPerm(req, 'manage_data_model'),
  });
}

/** loadType + belgeye özel tipin okunabilir belgesi yoksa yokmuş gibi 404 (istemciye dönen yollar). */
async function loadVisibleType(db, pid, key) {
  const t = await loadType(db, pid, key);
  if (!(await filterReadableTypes(db, pid, [t])).length)
    throw bad('Doküman türü bulunamadı.', 404, 'DOCUMENT_TYPE_NOT_FOUND');
  return t;
}
async function loadNode(db, docId, nodeId) {
  const n = await db.documentNode.findFirst({ where: { id: String(nodeId), documentId: docId } });
  if (!n) throw bad('Doküman düğümü bulunamadı.', 404, 'NODE_NOT_FOUND');
  return n;
}
const shortText = (html) => {
  const text = richPlainText(String(html ?? '').replace(/<img\b[^>]*>/gi, ''))
    .replace(/[\s|]+/g, ' ')
    .trim();
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
};
/** Görsel, tablo ve çizgi de içeriktir. */
const blankBody = (html) =>
  !/<(img|table|hr)\b/i.test(html || '') && !(html || '').replace(/<[^>]*>|&nbsp;/g, '').trim();

/**
 * İçeriğin denetim iletisindeki adı. `level` iletinin okunacağı gizlilik düzeyidir, onu aşan
 * içeriğin kodu ve metni yazılmaz.
 */
export function nodePhrase(n, item = null, level = null) {
  const isItem = n.kind === 'requirement' || n.kind === 'testItem';
  if (level != null && Math.max(n.clearanceLevel ?? 1, item?.clearanceLevel ?? 1) > level)
    return isItem ? 'bir madde' : 'bir içerik';
  if (isItem)
    return [item?.text_id, item?.title && String(item.title).slice(0, 120)].filter(Boolean).join(' · ') || 'bir madde';
  if (n.kind === 'heading') return `“${(n.heading || '').slice(0, 120)}” başlığı`;
  if (n.clauseNo) return `kaynak madde ${n.clauseNo}`;
  if (blankBody(n.body)) return 'boş bir paragraf';
  const text = shortText(n.body);
  return text ? `“${text}” paragrafı` : 'bir görsel veya tablo';
}
const startUpper = (text) => text.charAt(0).toLocaleUpperCase('tr') + text.slice(1);

/** Maddenin ileti için gereken alanları. */
const phraseItemTx = (tx, n) => {
  const select = { text_id: true, title: true, clearanceLevel: true };
  if (n.requirementId) return tx.requirement.findFirst({ where: { id: n.requirementId }, select });
  if (n.testCaseId) return tx.testCase.findFirst({ where: { id: n.testCaseId }, select });
  return null;
};

/** Kaldırılan içeriğin iletisi. Kök, dokümanın düzeyini aşıyorsa adı yazılmaz. */
function removalMessage(doc, n, root, count, items) {
  const closed = (root?.clearanceLevel ?? n.clearanceLevel ?? 1) > (doc.clearanceLevel ?? 1);
  const item = root?.code ? { text_id: root.code, title: root.title } : null;
  const parts = [];
  if (closed) parts.push(`${doc.code} dokümanından içerik kaldırıldı.`);
  else if (n.kind === 'requirement' || n.kind === 'testItem')
    parts.push(`${startUpper(nodePhrase(n, item))}, ${doc.code} dokümanından kaldırıldı.`);
  else if (n.kind === 'heading') parts.push(`${nodePhrase(n)} ${doc.code} dokümanından kaldırıldı.`);
  else if (blankBody(n.body)) parts.push(`${doc.code} dokümanından boş bir paragraf kaldırıldı.`);
  else {
    const text = shortText(n.body);
    parts.push(
      text
        ? `${doc.code} dokümanından bir paragraf kaldırıldı: “${text}”`
        : `${doc.code} dokümanından bir görsel veya tablo kaldırıldı.`,
    );
  }
  if (count > 1) parts.push(`Altındaki ${count - 1} içerik de kaldırıldı.`);
  if (items) parts.push(`${items} madde “Dokümansız maddeler” bölümüne taşındı.`);
  return parts.join(' ');
}

/**
 * 2b-2: var olan bir gereksinim / testi belgeye tek dugum olarak yerlestirir (cagiranin
 * transaction'inda; proje kilidi cagirandadir). `place` = { parentNodeId, afterNodeId } ya da
 * { position }. Tekillik (bir oge en fazla bir dugum) denetlenir; NODE_ADD denetim satiri yazilir.
 */
export async function placeItemNodeTx(tx, pid, doc, { kind, item, place = {}, actor }) {
  const current = await loadDocument(pid, doc.id, tx);
  await assertQdmsEdit(tx, current, actor);
  assertDocumentOpen(current);
  const parentId =
    kind === 'testItem' ? await tadParentTx(tx, null, current, place.parentNodeId || null) : place.parentNodeId || null;
  const parent = await assertParent(tx, doc, parentId, kind);
  const field = kind === 'testItem' ? 'testCaseId' : 'requirementId';
  const raw =
    kind === 'testItem'
      ? await tx.$queryRaw`SELECT 1 FROM "DocumentNode" WHERE "testCaseId" = ${item.id} LIMIT 1`
      : await tx.$queryRaw`SELECT 1 FROM "DocumentNode" WHERE "requirementId" = ${item.id} LIMIT 1`;
  if (raw.length) throw await placedError(tx, field, item.id);
  await assertReviewReasonTx(tx, doc.id);
  const sortKey = await keyFor(tx, doc.id, parent?.id ?? null, place);
  const n = await tx.documentNode.create({
    data: {
      projectId: pid,
      documentId: doc.id,
      parentNodeId: parent?.id ?? null,
      sortKey,
      kind,
      [field]: item.id,
      createdBy: actor,
    },
  });
  await audit(tx, pid, {
    action: 'NODE_ADD',
    entityType: 'document-node',
    entityId: n.id,
    textId: item.text_id,
    actor,
    message: `Dokümana eklendi (${doc.code}): ${nodePhrase(n, item, current.clearanceLevel)}.`,
  });
  return n;
}

/**
 * Tablodan ice alma: YENI (henuz belgesiz) gereksinimleri belgenin SONUNA (kok duzey), verilen
 * sirayla ekler. Cagiranin transaction'inda calisir; proje kilidi, izin ve belge denetimi
 * cagirandadir. Binlerce satir icin tek kardes sorgusu, tek ekleme ve tek denetim satiri.
 * @param {Array<{id:string, text_id:string}>} items
 * @returns {Promise<number>} eklenen dugum sayisi
 */
export async function appendRequirementNodesTx(tx, pid, doc, items, actor) {
  if (!items.length) return 0;
  const current = await loadDocument(pid, doc.id, tx);
  await assertQdmsEdit(tx, current, actor);
  assertDocumentOpen(current);
  await assertReviewReasonTx(tx, doc.id);
  const last = (await siblings(tx, doc.id, null)).at(-1);
  // Anahtarlar sabit genislikli ve sirali: ardisik keyAfter zinciri uzun listede sinsi uzar.
  const base = last ? keyAfter(last.sortKey) : '';
  const keys = sequentialKeys(items.length);
  await tx.documentNode.createMany({
    data: items.map((item, i) => ({
      projectId: pid,
      documentId: doc.id,
      parentNodeId: null,
      sortKey: `${base}${keys[i]}`,
      kind: 'requirement',
      requirementId: item.id,
      createdBy: actor,
    })),
  });
  await audit(tx, pid, {
    action: 'NODE_PLACE',
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    actor,
    newValue: auditValue(items.map((item) => item.text_id)),
    message: `${items.length} gereksinim dokümana yerleştirildi (${doc.code}).`,
  });
  return items.length;
}

export async function siblings(db, docId, parentNodeId) {
  const rows = await db.documentNode.findMany({
    where: { documentId: docId, parentNodeId: parentNodeId ?? null },
    select: { id: true, sortKey: true },
  });
  return rows.sort((a, b) => compareKeys(a.sortKey, b.sortKey) || compareKeys(a.id, b.id));
}

/** Yerlesim -> sortKey. { afterNodeId | beforeNodeId | position:'first'|'last' } */
async function keyFor(db, docId, parentNodeId, place = {}, excludeId = null) {
  const list = (await siblings(db, docId, parentNodeId)).filter((s) => s.id !== excludeId);
  if (place.afterNodeId) {
    const i = list.findIndex((s) => s.id === place.afterNodeId);
    if (i < 0)
      throw bad('afterNodeId ile belirtilen düğüm aynı üst düğümün altında olmalıdır.', 400, 'INVALID_POSITION');
    const next = list[i + 1];
    return next && next.sortKey > list[i].sortKey
      ? keyBetween(list[i].sortKey, next.sortKey)
      : keyAfter(list[i].sortKey);
  }
  if (place.beforeNodeId) {
    const i = list.findIndex((s) => s.id === place.beforeNodeId);
    if (i < 0)
      throw bad('beforeNodeId ile belirtilen düğüm aynı üst düğümün altında olmalıdır.', 400, 'INVALID_POSITION');
    const prev = list[i - 1];
    return prev && prev.sortKey < list[i].sortKey
      ? keyBetween(prev.sortKey, list[i].sortKey)
      : keyBefore(list[i].sortKey);
  }
  if (place.position === 'first') return list.length ? keyBefore(list[0].sortKey) : 'i';
  return list.length ? keyAfter(list[list.length - 1].sortKey) : 'i';
}

// Dosya panelinden eklenen görsel de normal metin düğümüyle aynı yerleşim kurallarına uyar.
export async function imagePlacementTx(tx, doc, headingId) {
  const type = await loadType(tx, doc.projectId, doc.typeKey);
  assertNodeKindAllowed(type, 'text');
  await assertParent(tx, doc, headingId, 'text');
  // Dar işlem kapsamında görünmeyen düğümler de kapasiteye dahildir.
  const [state] = await tx.$queryRaw`
    SELECT COUNT(*)::int AS n FROM "DocumentNode"
    WHERE "projectId" = ${doc.projectId} AND "documentId" = ${doc.id}`;
  if (state.n >= DOC_NODE_MAX) throw bad('Dokümanın düğüm sınırına ulaşıldı.', 413, 'DOCUMENT_TOO_LARGE');
  return { parentNodeId: headingId, sortKey: await keyFor(tx, doc.id, headingId) };
}

/** Ust dugum kurali + derinlik + dongu. */
export async function assertParent(db, doc, parentNodeId, kind, movingId = null) {
  if (!parentNodeId) return null;
  const parent = await db.documentNode.findFirst({ where: { id: String(parentNodeId), documentId: doc.id } });
  if (!parent) throw bad('Üst düğüm bu dokümanda bulunamadı.', 400, 'INVALID_NODE_PARENT');
  if (kind === 'heading' && parent.kind !== 'heading')
    throw bad('Başlık yalnızca başka bir başlığın altına konabilir.', 400, 'INVALID_NODE_PARENT');
  if (['requirement', 'testItem'].includes(kind) && ['requirement', 'testItem'].includes(parent.kind))
    throw bad('Bir madde başka bir maddenin içine yerleştirilemez.', 400, 'INVALID_NODE_PARENT');
  if (!CONTAINER_KINDS.has(parent.kind))
    throw bad(`“${parent.kind}” türündeki düğümün altına düğüm eklenemez.`, 400, 'INVALID_NODE_PARENT');
  // Dongu + derinlik: ust zinciri yukari yuru.
  let cur = parent;
  let depth = 1;
  while (cur) {
    if (movingId && cur.id === movingId) throw bad('Düğüm kendi alt ağacına taşınamaz.', 400, 'NODE_CYCLE');
    if (!cur.parentNodeId) break;
    depth += 1;
    if (depth > MAX_NODE_DEPTH)
      throw bad(`Doküman derinliği en fazla ${MAX_NODE_DEPTH} olabilir.`, 400, 'NODE_TOO_DEEP');
    cur = await db.documentNode.findFirst({ where: { id: cur.parentNodeId, documentId: doc.id } });
  }
  return parent;
}

const cleanBody = (v) => (v == null ? null : cleanRichText(String(v)));

/**
 * Tur 3 (1): rol izni (manage_documents) olmadan, yalniz belge hakkiyla (duzenleyen / onaydaki onaylayan)
 * var olan bir madde belgeye alinamaz: maddenin bileseninde `write` gerekir (aksi halde belge hakki,
 * yazma izni olmayan maddeyi duzenlemeye acardi). Yeni madde olusturmak belge hakkiyla serbesttir.
 */
export async function assertMayAdoptItems(req, entity, types, roleEdit) {
  if (roleEdit) return;
  for (const t of new Set(types)) {
    if (!(await hasPerm(req, 'write', componentKeyOf(entity, t))))
      throw bad(
        'Doküman düzenleme izniyle yeni madde ekleyebilirsiniz. Mevcut bir maddeyi eklemek için o maddeyi düzenleme yetkiniz de olmalı.',
        403,
        'PLACE_REQUIRES_WRITE',
      );
  }
}

async function placedError(db, field, id) {
  const other = await db.documentNode.findFirst({
    where: { [field]: id },
    select: { id: true, documentId: true, document: { select: { code: true } } },
  });
  return bad(
    other ? `Bu öğe zaten "${other.document.code}" dokümanında.` : 'Bu öğe zaten bir dokümanda.',
    409,
    'ALREADY_PLACED',
    other ? { documentId: other.documentId, nodeId: other.id, documentCode: other.document.code } : undefined,
  );
}

export async function readableTypes(req, db = prisma) {
  const perms = await userPermissions(db, req);
  return { req: allowedTypes(perms, 'read', 'requirement'), test: allowedTypes(perms, 'read', 'testcase') };
}

/** Okunamayan türdeki madde dokümanda görünmez; sayaçlar da onu saymaz. */
export const readableNodeWhere = (types) => ({
  AND: [
    { OR: [{ requirementId: null }, { requirement: { type: { in: types.req } } }] },
    { OR: [{ testCaseId: null }, { testCase: { type: { in: types.test } } }] },
  ],
});

const REQ_NODE_SELECT = {
  id: true,
  text_id: true,
  title: true,
  description: true,
  type: true,
  status: true,
  approvalStatus: true,
  locked: true,
  version: true,
  clearanceLevel: true,
  plannedVerificationMethod: true,
  componentId: true,
  parentId: true,
  attributes: true,
  sourceDocumentId: true,
  sourceQuote: true,
  sourceStart: true,
  sourceEnd: true,
};
// Belgesiz liste: tur basina model, okunabilir tip listesi ve satir alanlari.
const UNFILED_KINDS = {
  requirement: {
    model: 'requirement',
    typesKey: 'req',
    select: {
      id: true,
      text_id: true,
      title: true,
      // Basliksiz kayit secicide metniyle gorunur (satir zaten okunabilir tip/seviyede).
      description: true,
      type: true,
      status: true,
      approvalStatus: true,
      // Tur 2 (R7): kilit simgesi belgesiz listede de gorunur.
      locked: true,
      clearanceLevel: true,
      componentId: true,
    },
  },
  testcase: {
    model: 'testCase',
    typesKey: 'test',
    select: {
      id: true,
      text_id: true,
      title: true,
      description: true,
      type: true,
      approvalStatus: true,
      locked: true,
      clearanceLevel: true,
      verificationStatus: true,
    },
  },
};
// Toplu yerlestirme: istek govdesindeki liste alani -> dugum sutunu, dugum turu ve metinler.
const PLACE_KINDS = {
  requirement: {
    idsKey: 'requirementIds',
    field: 'requirementId',
    model: 'requirement',
    nodeKind: 'requirement',
    noun: 'gereksinim',
    missing: 'Gereksinimlerden biri bulunamadı.',
    taken: (db, ids) =>
      db.$queryRaw`SELECT "requirementId" AS id FROM "DocumentNode" WHERE "requirementId" = ANY(${ids}::text[])`,
  },
  testcase: {
    idsKey: 'testCaseIds',
    field: 'testCaseId',
    model: 'testCase',
    nodeKind: 'testItem',
    noun: 'test',
    missing: 'Testlerden biri bulunamadı.',
    taken: (db, ids) =>
      db.$queryRaw`SELECT "testCaseId" AS id FROM "DocumentNode" WHERE "testCaseId" = ANY(${ids}::text[])`,
  },
};
const TEST_NODE_SELECT = {
  attributes: true,
  id: true,
  text_id: true,
  title: true,
  description: true,
  type: true,
  verificationMethod: true,
  verificationStatus: true,
  approvalStatus: true,
  locked: true,
  version: true,
  clearanceLevel: true,
  preconditions: true,
  steps: true,
};

/** Bir belgenin gorunur dugumleri (istek kapsami: gizlilik + cop kutusu + okuma izni SQL'de). */
export async function loadDocumentNodes(req, docId, { withItems = true, db = prisma, forCopy = false } = {}) {
  const types = await readableTypes(req, db);
  const where = {
    documentId: docId,
    AND: [
      { OR: [{ requirementId: null }, { requirement: { type: { in: types.req } } }] },
      { OR: [{ testCaseId: null }, { testCase: { type: { in: types.test } } }] },
    ],
  };
  const total = await db.documentNode.count({ where });
  if (total > DOC_NODE_MAX)
    throw bad(`Dokümanda ${total} düğüm var. En fazla ${DOC_NODE_MAX} düğüm okunabilir.`, 413, 'DOCUMENT_TOO_LARGE');
  const result = await db.documentNode.findMany({
    where,
    ...(withItems
      ? {
          include: {
            requirement: { select: forCopy ? { ...REQ_NODE_SELECT, field: true } : REQ_NODE_SELECT },
            testCase: { select: forCopy ? { ...TEST_NODE_SELECT, field: true } : TEST_NODE_SELECT },
          },
        }
      : {}),
  });
  if (!forCopy) for (const n of result) if (n.testCase) n.testCase.attributes = tadValues(n.testCase.attributes);
  return result;
}

// Canli guncelleme ozeti: yalniz DEGISTI Mi sorusunu yanitlar, icerik tasimaz.
const ITEM_STAMP_SELECT = {
  id: true,
  version: true,
  updatedAt: true,
  approvalStatus: true,
  locked: true,
  workflowState: true,
};
const REQ_STAMP_SELECT = { ...ITEM_STAMP_SELECT, status: true };
const TEST_STAMP_SELECT = { ...ITEM_STAMP_SELECT, verificationStatus: true };

/**
 * Acik belgenin degisiklik ozeti: belge satiri, okuyanin GORDUGU dugumler ve ogeleri, bu ogelerin
 * baglari ve bagli (yine gorunur) ogelerin durumu. Gorunurluk belge okumasiyla aynidir; gorulmeyen
 * kayittaki degisiklik ozeti etkilemez.
 */
export async function documentRevision(req, doc) {
  const pid = doc.projectId;
  const types = await readableTypes(req);
  const nodes = await prisma.documentNode.findMany({
    where: {
      documentId: doc.id,
      AND: [
        { OR: [{ requirementId: null }, { requirement: { type: { in: types.req } } }] },
        { OR: [{ testCaseId: null }, { testCase: { type: { in: types.test } } }] },
      ],
    },
    select: {
      id: true,
      parentNodeId: true,
      sortKey: true,
      version: true,
      updatedAt: true,
      requirementId: true,
      testCaseId: true,
      requirement: { select: REQ_STAMP_SELECT },
      testCase: { select: TEST_STAMP_SELECT },
    },
    orderBy: { id: 'asc' },
    take: DOC_NODE_MAX,
  });
  const ids = nodes.map((n) => n.requirementId || n.testCaseId).filter(Boolean);
  const links = ids.length
    ? await prisma.traceabilityLink.findMany({
        where: { projectId: pid, OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] },
        select: { id: true, fromId: true, toId: true, type: true, isSuspect: true },
        orderBy: { id: 'asc' },
      })
    : [];
  const inDoc = new Set(ids);
  const others = [...new Set(links.flatMap((l) => [l.fromId, l.toId]).filter((id) => !inDoc.has(id)))];
  const [reqs, tests] = others.length
    ? await Promise.all([
        prisma.requirement.findMany({
          where: { projectId: pid, id: { in: others }, type: { in: types.req } },
          select: REQ_STAMP_SELECT,
          orderBy: { id: 'asc' },
        }),
        prisma.testCase.findMany({
          where: { projectId: pid, id: { in: others }, type: { in: types.test } },
          select: TEST_STAMP_SELECT,
          orderBy: { id: 'asc' },
        }),
      ])
    : [[], []];
  const visible = new Set([...ids, ...reqs.map((x) => x.id), ...tests.map((x) => x.id)]);
  // Onay oylari bloktaki rozetleri degistirir; oge satiri cogunluk dolana kadar degismez.
  const votes = ids.length
    ? await prisma.approval.findMany({
        where: { projectId: pid, entityId: { in: ids } },
        select: { id: true, decision: true, comment: true },
        orderBy: { id: 'asc' },
      })
    : [];
  const stamp = [
    [doc.updatedAt, doc.workflowState],
    nodes,
    links.filter((l) => visible.has(l.fromId) && visible.has(l.toId)),
    reqs,
    tests,
    votes,
    await approvalStamp(doc.id),
  ];
  return createHash('sha256').update(JSON.stringify(stamp)).digest('base64url').slice(0, 22);
}

/**
 * Belgeden cikaran yapi islemleri (silme, aktarma): dugumlerden ya da ogelerinden biri baskasinca
 * duzenleniyorsa 423 ITEM_LOCKED. Aksi halde yazmakta olanin ekranindan madde kaybolur.
 */
async function assertNodesFree(tx, rows, userId) {
  const pick = (key) => rows.map((x) => x[key]).filter(Boolean);
  await assertEditableMany(tx, 'documentNode', pick('id'), userId);
  await assertEditableMany(tx, 'requirement', pick('requirementId'), userId);
  await assertEditableMany(tx, 'testcase', pick('testCaseId'), userId);
}

function nodeView(n, locks) {
  const lockKey = n.requirementId ? `r:${n.requirementId}` : n.testCaseId ? `t:${n.testCaseId}` : `n:${n.id}`;
  return {
    id: n.id,
    documentId: n.documentId,
    parentNodeId: n.parentNodeId,
    sortKey: n.sortKey,
    kind: n.kind,
    depth: n.depth,
    number: n.number,
    sectionNumber: n.sectionNumber,
    position: n.position,
    childCount: n.childCount,
    heading: n.heading,
    body: n.body,
    clauseNo: n.clauseNo,
    sourcePage: n.sourcePage,
    sourceStart: n.sourceStart,
    sourceEnd: n.sourceEnd,
    attributes: n.attributes || {},
    version: n.version,
    clearanceLevel: n.clearanceLevel,
    requirementId: n.requirementId,
    testCaseId: n.testCaseId,
    requirement: n.requirement || null,
    testCase: n.testCase || null,
    editLock: locks?.get(lockKey) || null,
    updatedAt: n.updatedAt,
  };
}

async function locksFor(pid, nodes) {
  const [r, t, n] = await Promise.all([
    lockMap(
      prisma,
      pid,
      'requirement',
      nodes.filter((x) => x.requirementId).map((x) => x.requirementId),
    ),
    lockMap(
      prisma,
      pid,
      'testcase',
      nodes.filter((x) => x.testCaseId).map((x) => x.testCaseId),
    ),
    lockMap(
      prisma,
      pid,
      'documentNode',
      nodes.map((x) => x.id),
    ),
  ]);
  const out = new Map();
  for (const [k, v] of r) out.set(`r:${k}`, v);
  for (const [k, v] of t) out.set(`t:${k}`, v);
  for (const [k, v] of n) out.set(`n:${k}`, v);
  return out;
}

// Creation and opening must agree. Never send editor URLs or credentials to the form.
function officeAvailable() {
  try {
    return Boolean(officeSettings());
  } catch {
    // An incomplete installation must not block ordinary document editing.
    return false;
  }
}

/** Belge kodu: verilmisse dogrulanir; yoksa tip kisa kodundan tekil uretilir. Kara liste UsedIdentifier. */
export async function resolveCode(db, pid, given, type, componentName) {
  const used = async (code) =>
    Boolean(await db.document.findFirst({ where: { projectId: pid, code }, select: { id: true } })) ||
    (
      await db.$queryRaw`SELECT 1 FROM "UsedIdentifier" WHERE "projectId" = ${pid} AND kind = 'documentCode' AND value = ${code} LIMIT 1`
    ).length > 0;
  if (given !== undefined && given !== null && String(given).trim() !== '') {
    const code = String(given).trim();
    if (!CODE_RE.test(code))
      throw bad(
        'Doküman kodu bir harf veya rakamla başlamalıdır. En fazla 40 karakter içerebilir. Harf, rakam, nokta, tire ve alt çizgi kullanılabilir.',
        400,
        'INVALID_CODE',
      );
    if (await used(code))
      throw bad(`Doküman kodu "${code}" kullanılmış (kodlar yeniden kullanılmaz).`, 409, 'CODE_IN_USE');
    return code;
  }
  const slug = (s) =>
    String(s || '')
      .replace(/ı/g, 'i')
      .replace(/İ/g, 'I')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toUpperCase()
      .slice(0, 16);
  const base = [type.shortCode || 'DOC', slug(componentName)].filter(Boolean).join('-');
  if (!(await used(base))) return base;
  for (let i = 2; i < 1000; i++) {
    const c = `${base}-${i}`;
    if (!(await used(c))) return c;
  }
  throw bad('Doküman kodu üretilemedi.', 409, 'CODE_IN_USE');
}

export async function registerCode(tx, pid, code) {
  await tx.$executeRaw`INSERT INTO "UsedIdentifier" ("projectId", kind, value) VALUES (${pid}, 'documentCode', ${code}) ON CONFLICT DO NOTHING`;
}

async function resolveComponent(db, pid, id) {
  if (id === undefined) return undefined;
  if (id === null || id === '') return null;
  const c = await db.component.findFirst({
    where: { id: String(id), projectId: pid },
    select: { id: true, name: true },
  });
  if (!c) throw bad('Bileşen bulunamadı.', 404, 'COMPONENT_NOT_FOUND');
  return c;
}

/**
 * Belgelerin birincil kalem adlari (yalniz okuyanin gorebildigi kalemler). Gorunmeyen kalemde
 * belgenin `componentId` alani da null'a cekilir (kimlik sizmasin).
 */
async function visibleComponentNames(db, pid, docs) {
  const ids = [...new Set(docs.map((d) => d.componentId).filter(Boolean))];
  const names = new Map(
    ids.length
      ? (
          await db.component.findMany({ where: { projectId: pid, id: { in: ids } }, select: { id: true, name: true } })
        ).map((c) => [c.id, c.name])
      : [],
  );
  for (const d of docs) if (d.componentId && !names.has(d.componentId)) d.componentId = null;
  return names;
}

// ---------------------------------------------------------------------------
//  V6 (S9): belge tipinin ekleme kurallari (POST /spec-documents/:docId/nodes)
// ---------------------------------------------------------------------------
const NODE_KIND_LABELS = {
  heading: 'başlık',
  requirement: 'gereksinim',
  text: 'metin',
  testItem: 'test maddesi',
  clause: 'madde',
};
const listOf = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/**
 * Dugum turu belge tipinin BOS OLMAYAN `nodeKinds` listesinde degilse 409 NODE_KIND_NOT_ALLOWED
 * ({ allowed }). Bos liste (ya da tip satiri yok) = serbest (bugunku davranis). Yalniz yeni ekleme
 * icin gecerlidir: var olan dugumler, yukseltme (promote), turetme ve ice alma bu kurala bagli degildir.
 */
export function assertNodeKindAllowed(docType, kind) {
  if (docType?.authoringPurpose === 'cloud') throw bad('Bulut bağlantısına içerik eklenemez.', 409, 'CLOUD_LINK_ONLY');
  const allowed = listOf(docType?.nodeKinds);
  if (!allowed.length || allowed.includes(kind)) return;
  throw bad(
    `Bu dokümana ${NODE_KIND_LABELS[kind] || kind} eklenemez. Bu doküman türünde eklenebilenler: ${allowed
      .map((k) => NODE_KIND_LABELS[k] || k)
      .join(', ')}.`,
    409,
    'NODE_KIND_NOT_ALLOWED',
    { allowed },
  );
}

/**
 * Gereksinim / test tipi belge tipinin BOS OLMAYAN `reqTypes` / `testTypes` listesinde degilse
 * 409 ITEM_TYPE_NOT_ALLOWED ({ allowed }). Bos liste = serbest.
 * @param {'requirement'|'test'} entity
 */
export function assertItemTypeAllowed(docType, entity, type) {
  const allowed = listOf(entity === 'test' ? docType?.testTypes : docType?.reqTypes);
  if (!allowed.length || allowed.includes(type)) return;
  const what = entity === 'test' ? 'testi' : 'gereksinimi';
  throw bad(
    `Bu dokümana “${type}” ${what} eklenemez. Bu doküman türünde eklenebilen türler: ${allowed.join(', ')}.`,
    409,
    'ITEM_TYPE_NOT_ALLOWED',
    { allowed },
  );
}

// ---------------------------------------------------------------------------
//  Gereksinim olusturma (belge icinde) — dogrulama
// ---------------------------------------------------------------------------
/**
 * Yeni gereksinim istegini dogrular (izin, tip, ust, gizlilik, oznitelik).
 * @returns {Promise<object>} createRequirementTx spec'i
 */
export async function prepareNewRequirement(req, pid, doc, docType, input) {
  const b = input && typeof input === 'object' ? input : {};
  const type = b.type || docType?.reqTypes?.[0] || currentModel().requirementTypes({ active: true })[0];
  if (!currentModel().isCreatableType('requirement', type)) throw bad('Geçersiz gereksinim türü.', 400, 'INVALID_TYPE');
  await assertPerm(req, 'add_requirement', componentKeyOf('requirement', type));
  for (const k of ['title', 'description', 'field']) {
    if (b[k] != null && typeof b[k] !== 'string') throw bad(`${k} metin olmalı.`, 400, 'INVALID_FIELD');
  }
  const title = (b.title || '').trim();
  if (title.length > 500) throw bad('Başlık en fazla 500 karakter olabilir.', 400, 'INVALID_FIELD');
  const description = cleanRichText((b.description || '').trim());
  const defs = await listDefs(prisma, pid, 'requirement');
  const attributes = validateAndMergeAttributes(defs, extractAttributeInput(b), {}, { isCreate: true });
  let parent = null;
  let clearanceLevel = b.clearanceLevel != null ? Number(b.clearanceLevel) : 1;
  if (b.parentRequirementId) {
    parent = await prisma.requirement.findFirst({ where: { id: String(b.parentRequirementId), projectId: pid } });
    if (!parent) throw bad('Üst gereksinim bulunamadı.', 404, 'NOT_FOUND');
    await assertPerm(req, 'read', componentKeyOf('requirement', parent.type));
    await assertPerm(req, 'link_satisfies', componentKeyOf('requirement', type));
    const check = validateParentType({ type }, parent);
    if (!check.ok) throw bad(check.error, 400, 'INVALID_PARENT_TYPE');
    if (parent.locked && !isProjectLead(req))
      throw bad(`Üst gereksinim "${parent.text_id}" onaylandı ve kilitli.`, 403, 'LOCKED_PARENT');
    clearanceLevel = Math.max(clearanceLevel, parent.clearanceLevel);
  }
  if (!isValidClearanceLevel(clearanceLevel))
    throw bad('Gizlilik seviyesi (clearanceLevel) 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
  assertClearance(clearanceLevel);
  const component = await resolveComponent(prisma, pid, b.componentId);
  return {
    type,
    title,
    description: await prepareRichText(prisma, pid, description, { clearanceLevel }),
    field: b.field || null,
    attributes,
    parent,
    clearanceLevel,
    componentId: component === undefined ? (doc?.componentId ?? null) : (component?.id ?? null),
    plannedVerificationMethod: normalizePlannedMethod(b.plannedVerificationMethod) ?? null,
  };
}

// ---------------------------------------------------------------------------
//  Veri gocu / varsayilan belgeler (idempotent)
// ---------------------------------------------------------------------------
// A legacy module import is grouped by actual hierarchy, not by a subtype.
const DEFAULT_REQ_DOCS = [
  { depth: 0, typeKey: 'customer-requirements', code: 'GR', title: 'Gereksinimler' },
  { depth: 1, typeKey: 'system-requirements', code: 'GR2', title: 'Alt Gereksinimler' },
  { depth: 2, typeKey: 'subsystem-requirements', code: 'GR3', title: 'Ayrıntılı Gereksinimler' },
];
// Eski varsayilan basliklar (UI terimi "Musteri Gereksinimleri" oldu). Yalniz bu tam
// baslik + otomatik olusturma aciklamasi birlikte esleserse yeniden adlandirilir.
export const TITLES_MIGRATION_KEY = 'documents-titles-v1';
const DEFAULT_DOC_DESCRIPTION = 'Mevcut modül sayfasından otomatik oluşturuldu (Faz 1 göçü).';
const LEGACY_DEFAULT_TITLES = [
  { typeKey: 'customer-requirements', code: 'KG', from: 'Kullanıcı Gereksinimleri', to: 'Müşteri Gereksinimleri' },
];
const DEFAULT_TEST_DOCS = [{ typeKey: 'test-description', code: 'TST', title: 'Testler' }];
const natural = new Intl.Collator('en', { numeric: true });

/**
 * Bir projenin MEVCUT modul sayfalarindan varsayilan belgeleri olusturur:
 * satiri olan her gereksinim seviyesi ve test seviyesi icin bir belge; dugumler
 * bugunku agac sirasinda (Sartname Gorunumu / docExport buildDocumentOrder),
 * cop kutusundakiler sona (geri yuklenince yerinde gorunsunler). Zaten bir
 * belgede olan oge atlanir (idempotent). Baslik dugumu olusturulmaz.
 * Cagiranin transaction istemcisiyle (HTTP kapsami disi) calisir.
 */
export async function createDefaultDocuments(tx, project, { actor = null } = {}) {
  const pid = project.id;
  const reqs = await tx.requirement.findMany({
    // `deletedAt` anahtari ACIKCA verilir (undefined = suzgec yok): db.js'in
    // varsayilan cop kutusu suzgeci atlanir, cop kutusundakiler de dahil olur.
    where: { projectId: pid, deletedAt: undefined },
    select: { id: true, parentId: true, text_id: true, title: true, type: true, clearanceLevel: true, deletedAt: true },
  });
  const tests = await tx.testCase.findMany({
    where: { projectId: pid, deletedAt: undefined },
    select: { id: true, text_id: true, type: true, deletedAt: true },
  });
  const placedReq = new Set(
    (
      await tx.documentNode.findMany({
        where: { projectId: pid, NOT: { requirementId: null } },
        select: { requirementId: true },
      })
    ).map((n) => n.requirementId),
  );
  const placedTest = new Set(
    (
      await tx.documentNode.findMany({
        where: { projectId: pid, NOT: { testCaseId: null } },
        select: { testCaseId: true },
      })
    ).map((n) => n.testCaseId),
  );
  const byId = new Map(reqs.map((r) => [r.id, r]));
  const depth = (r) => (!r.parentId ? 0 : byId.get(r.parentId)?.parentId ? 2 : 1);
  const alive = reqs.filter((r) => !r.deletedAt);
  const { ordered } = buildDocumentOrder(alive, { types: null, rootId: null });
  const order = new Map(ordered.map((e, i) => [e.node.id, i]));
  const trashedOrder = (a, b) => natural.compare(a.text_id, b.text_id);
  const types = new Map((await tx.documentType.findMany({ where: { projectId: pid } })).map((t) => [t.key, t]));
  const created = [];
  const plan = [
    ...DEFAULT_REQ_DOCS.map((d) => ({
      ...d,
      field: 'requirementId',
      rows: [
        ...alive.filter((r) => depth(r) === d.depth).sort((a, b) => order.get(a.id) - order.get(b.id)),
        ...reqs.filter((r) => r.deletedAt && depth(r) === d.depth).sort(trashedOrder),
      ].filter((r) => !placedReq.has(r.id)),
    })),
    ...DEFAULT_TEST_DOCS.map((d) => ({
      ...d,
      field: 'testCaseId',
      rows: [
        ...tests.filter((t) => !t.deletedAt).sort(trashedOrder),
        ...tests.filter((t) => t.deletedAt).sort(trashedOrder),
      ].filter((t) => !placedTest.has(t.id)),
    })),
  ];
  for (const d of plan) {
    if (!d.rows.length) continue;
    let typeKey = d.typeKey;
    if (!types.has(typeKey)) {
      // Profil tipi silinmisse/olmayan projede genel bir tip acilir (kayipsiz).
      typeKey = 'generic';
      if (!types.has('generic')) {
        const g = await tx.documentType.create({
          data: {
            projectId: pid,
            key: 'generic',
            name: 'Genel Doküman',
            shortCode: 'DOC',
            role: 'generic',
            sortIndex: 999,
          },
        });
        types.set('generic', g);
      }
    }
    let code = d.code;
    for (let i = 2; await tx.document.findFirst({ where: { projectId: pid, code }, select: { id: true } }); i++)
      code = `${d.code}-${i}`;
    const doc = await tx.document.create({
      data: {
        projectId: pid,
        typeKey,
        code,
        title: d.title,
        description: DEFAULT_DOC_DESCRIPTION,
        createdBy: actor,
      },
    });
    await tx.$executeRaw`INSERT INTO "UsedIdentifier" ("projectId", kind, value) VALUES (${pid}, 'documentCode', ${code}) ON CONFLICT DO NOTHING`;
    const keys = sequentialKeys(d.rows.length);
    const kind = d.field === 'requirementId' ? 'requirement' : 'testItem';
    for (let i = 0; i < d.rows.length; i += 1000) {
      await tx.documentNode.createMany({
        data: d.rows.slice(i, i + 1000).map((r, j) => ({
          projectId: pid,
          documentId: doc.id,
          sortKey: keys[i + j],
          kind,
          [d.field]: r.id,
          createdBy: actor,
        })),
      });
    }
    created.push({ documentId: doc.id, code, title: d.title, typeKey, nodes: d.rows.length });
  }
  return created;
}

/** Proje profili tohumu + varsayilan belgeler (seed ve goc ortak yolu). */
export async function bootstrapProjectDocuments(tx, project, { actor = null } = {}) {
  const seeded = await seedProfile(
    tx,
    project.id,
    PROFILE_KEYS.includes(project.profile) ? project.profile : 'general',
  );
  const documents = await createDefaultDocuments(tx, project, { actor });
  return { seeded, documents };
}

/**
 * Faz 1 veri gocu — kayipsiz, idempotent (defter 'documents-v1'):
 * her proje icin profil belge tipleri + mevcut modul sayfalarindan belgeler.
 * parentId / Satisfies baglari / text_id / denetim satirlari DEGISMEZ.
 * Proje basina AuditLog (MIGRATION_DOCUMENTS) + SystemAuditLog satiri.
 */
export async function migrateDocuments(client, { log = () => {} } = {}) {
  const done = await client.systemMigration.findUnique({ where: { key: MIGRATION_KEY } });
  if (done) {
    log(`[documents] defterde '${MIGRATION_KEY}' var — atlandi.`);
    return { skipped: true, report: [] };
  }
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('migration:documents-v1'))`;
      if (await tx.systemMigration.findUnique({ where: { key: MIGRATION_KEY } })) return { skipped: true, report: [] };
      const projects = await tx.project.findMany({
        select: { id: true, name: true, profile: true },
        orderBy: { createdAt: 'asc' },
      });
      const report = [];
      for (const p of projects) {
        const r = await bootstrapProjectDocuments(tx, p);
        const entry = {
          projectId: p.id,
          projectName: p.name,
          profile: p.profile,
          typesAdded: r.seeded.types.length,
          documents: r.documents.map((d) => ({ code: d.code, title: d.title, nodes: d.nodes })),
        };
        report.push(entry);
        await tx.auditLog.create({
          data: {
            projectId: p.id,
            action: 'MIGRATION_DOCUMENTS',
            entityType: 'project',
            entityId: p.id,
            actor: null,
            clearanceLevel: 1,
            newValue: auditValue(entry.documents),
            message: `Göç (documents-v1): ${r.documents.length} varsayılan doküman, ${r.documents.reduce((s, d) => s + d.nodes, 0)} düğüm, ${r.seeded.types.length} doküman tipi.`,
          },
        });
        await tx.systemAuditLog.create({ data: { userId: null, action: 'migration.documents', metadata: entry } });
      }
      await tx.systemMigration.create({ data: { key: MIGRATION_KEY } });
      for (const r of report)
        log(
          `[documents] ${r.projectName}: ${r.documents.map((d) => `${d.code}(${d.nodes})`).join(', ') || 'belge yok'}; tip +${r.typesAdded}`,
        );
      return { skipped: false, report };
    },
    { maxWait: 10000, timeout: 600000 },
  );
}

/**
 * Eski varsayilan belge basliklarini ("Kullanici Gereksinimleri") yeni terime
 * ("Musteri Gereksinimleri") cevirir. Idempotent (defter 'documents-titles-v1').
 * Kullanicinin degistirdigi baslik (tam esleme yok) ya da elle olusturulmus belge
 * (aciklama otomatik olusturma metni degil, kod KG/KG-n degil, tip farkli)
 * DOKUNULMAZ. Her degisiklik belgenin etiketiyle AuditLog'a yazilir.
 */
export async function renameLegacyDefaultDocumentTitles(client, { log = () => {} } = {}) {
  if (await client.systemMigration.findUnique({ where: { key: TITLES_MIGRATION_KEY } })) {
    log(`[documents] defterde '${TITLES_MIGRATION_KEY}' var — atlandi.`);
    return { skipped: true, renamed: [] };
  }
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('migration:documents-titles-v1'))`;
      if (await tx.systemMigration.findUnique({ where: { key: TITLES_MIGRATION_KEY } }))
        return { skipped: true, renamed: [] };
      const renamed = [];
      for (const rule of LEGACY_DEFAULT_TITLES) {
        const docs = await tx.document.findMany({
          where: { typeKey: rule.typeKey, title: rule.from, description: DEFAULT_DOC_DESCRIPTION },
          select: { id: true, projectId: true, code: true, title: true, clearanceLevel: true },
        });
        for (const d of docs) {
          if (d.code !== rule.code && !d.code.startsWith(`${rule.code}-`)) continue;
          await tx.document.update({ where: { id: d.id }, data: { title: rule.to } });
          await tx.auditLog.create({
            data: {
              projectId: d.projectId,
              action: 'DOCUMENT_UPDATE',
              entityType: 'spec-document',
              entityId: d.id,
              textId: d.code,
              actor: null,
              field: 'title',
              clearanceLevel: d.clearanceLevel,
              oldValue: auditValue({ title: rule.from }),
              newValue: auditValue({ title: rule.to }),
              message: `Varsayılan doküman başlığı yeni terime göre güncellendi (${rule.from} -> ${rule.to}): ${d.code}.`,
            },
          });
          renamed.push({ documentId: d.id, projectId: d.projectId, code: d.code });
        }
      }
      if (renamed.length)
        await tx.systemAuditLog.create({
          data: { userId: null, action: 'migration.document_titles', metadata: { count: renamed.length, renamed } },
        });
      await tx.systemMigration.create({ data: { key: TITLES_MIGRATION_KEY } });
      log(`[documents] varsayilan belge basligi yeniden adlandirma: ${renamed.length} belge.`);
      return { skipped: false, renamed };
    },
    { maxWait: 10000, timeout: 120000 },
  );
}

/**
 * V6 (S2): üretilen rapor belge tipleri (eski profil tohumu DM / GIM, `generated = true`) artık
 * Bağ matrisinin hazır sütun setleridir. Mevcut projelerdeki bu satırlar PASİFLEŞTİRİLİR (silinmez;
 * bu tiplerde belge oluşturulamadığı için hiçbir belge etkilenmez). Idempotent (defter
 * 'doctype-generated-inactive-v1'); proje başına bir DOCTYPE_UPDATE denetim satırı. Sonradan elle
 * yeniden etkinleştirilen tip bir daha pasifleştirilmez.
 */
export const GENERATED_TYPES_MIGRATION_KEY = 'doctype-generated-inactive-v1';
export async function deactivateGeneratedDocumentTypes(client, { log = () => {} } = {}) {
  if (await client.systemMigration.findUnique({ where: { key: GENERATED_TYPES_MIGRATION_KEY } })) {
    log(`[documents] defterde '${GENERATED_TYPES_MIGRATION_KEY}' var — atlandi.`);
    return { skipped: true, deactivated: [] };
  }
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('migration:doctype-generated-inactive-v1'))`;
      if (await tx.systemMigration.findUnique({ where: { key: GENERATED_TYPES_MIGRATION_KEY } }))
        return { skipped: true, deactivated: [] };
      const rows = await tx.documentType.findMany({
        where: { generated: true, isActive: true },
        orderBy: [{ projectId: 'asc' }, { sortIndex: 'asc' }],
      });
      const byProject = new Map();
      for (const t of rows) {
        if (!byProject.has(t.projectId)) byProject.set(t.projectId, []);
        byProject.get(t.projectId).push(t);
      }
      const deactivated = [];
      for (const [projectId, list] of byProject) {
        await tx.documentType.updateMany({
          where: { projectId, id: { in: list.map((t) => t.id) } },
          data: { isActive: false },
        });
        await tx.auditLog.create({
          data: {
            projectId,
            action: 'DOCTYPE_UPDATE',
            entityType: 'document-type',
            entityId: list[0].id,
            actor: null,
            field: 'isActive',
            clearanceLevel: 1,
            oldValue: auditValue(list.map((t) => ({ key: t.key, isActive: true }))),
            newValue: auditValue(list.map((t) => ({ key: t.key, isActive: false }))),
            message: `Üretilen rapor doküman tipleri pasifleştirildi (Bağlantı matrisi hazır sütun setlerine taşındı): ${list
              .map((t) => `${t.name} (${t.key})`)
              .join(', ')}.`,
          },
        });
        for (const t of list) deactivated.push({ projectId, key: t.key });
      }
      if (deactivated.length)
        await tx.systemAuditLog.create({
          data: {
            userId: null,
            action: 'migration.doctype_generated_inactive',
            metadata: { count: deactivated.length, deactivated },
          },
        });
      await tx.systemMigration.create({ data: { key: GENERATED_TYPES_MIGRATION_KEY } });
      log(`[documents] uretilen rapor belge tipi pasiflestirme: ${deactivated.length} tip.`);
      return { skipped: false, deactivated };
    },
    { maxWait: 10000, timeout: 120000 },
  );
}

// ---------------------------------------------------------------------------
//  Yollar
// ---------------------------------------------------------------------------
export function documentProfilesRouter() {
  const r = express.Router();
  // itemTypes: profilin madde tipleri ve varsayilan kimlik onekleri (proje olustururken onek secimi icin).
  r.get('/', (_req, res) =>
    res.json(
      Object.values(PROJECT_PROFILES).map((p) => ({
        ...profileSummary(p),
        itemTypes: profileModelRows(p.key).itemTypes.map((t) => ({
          key: t.key,
          kind: t.kind,
          nameTr: t.nameTr,
          nameEn: t.nameEn,
          prefix: t.prefix,
        })),
      })),
    ),
  );
  return r;
}

// /spec-documents already accepts "payload" for outline creation. Parse the
// stream once, in either part order, and keep the original outline limit.
const parseCreation = promisify(
  multer({
    storage: multer.memoryStorage(),
    limits: { files: 1, fields: 1, parts: 3, fileSize: MAX_OFFICE_BYTES + 1, fieldSize: 1024 * 1024 },
    // Tarayıcı dosya adını UTF-8 gönderir. Ad içe aktarma geçmişinde görünür.
    defParamCharset: 'utf8',
  }).single('file'),
);
async function readCreationUpload(req, res) {
  const en = req.query.lang === 'en';
  const invalidUpload = () =>
    bad(
      en ? 'Check the file and its metadata.' : 'Dosyayı ve doküman bilgilerini kontrol edin.',
      400,
      'INVALID_UPLOAD',
    );
  try {
    await parseCreation(req, res);
  } catch (error) {
    if (req.body?.payload !== undefined && error.code?.startsWith('LIMIT_')) throw outlineLimit();
    if (error.code === 'LIMIT_FILE_SIZE')
      throw bad(
        en ? 'The file exceeds the 20 MB limit.' : 'Dosya 20 MB boyut sınırını aşıyor.',
        413,
        'LIMIT_FILE_SIZE',
      );
    if (error.code === 'LIMIT_FIELD_VALUE')
      throw bad(en ? 'Document metadata is too long.' : 'Doküman bilgileri çok uzun.', 413, 'UPLOAD_LIMIT_EXCEEDED');
    throw invalidUpload();
  }
  const outline = Object.hasOwn(req.body, 'payload');
  const field = outline ? 'payload' : 'metadata';
  const invalid = outline ? invalidPlan : invalidUpload;
  if (!req.file || Object.keys(req.body).length !== 1 || typeof req.body[field] !== 'string') throw invalid();
  let body;
  try {
    body = JSON.parse(req.body[field]);
  } catch {
    throw invalid();
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid();
  req.body = body;
  if (outline) {
    if (req.file.size >= TEMPLATE_LIMITS.maxFileBytes) throw outlineLimit();
    // The legacy payload is for headings only. It cannot double as native
    // import metadata or attach a source document to a free-form upload.
    if (
      !body.outline ||
      body.officeFormat !== undefined ||
      body.metadata !== undefined ||
      (body.custom?.content === 'text' && (body.typeKey !== undefined || body.sourceDocumentId !== undefined))
    )
      throw invalidPlan();
    return null;
  }
  return req.file;
}

const nativeMetadata = new Set([
  'custom',
  'officeFormat',
  'ownerId',
  'title',
  'code',
  'documentNumber',
  'cmsRequestId',
  'stockNumber',
  'description',
  'clearanceLevel',
  'status',
  'componentId',
  'parentDocumentId',
  'linkTo',
]);
async function assertNativeCreation(req, body, upload) {
  if (upload) {
    await assertPerm(req, 'read');
    await assertPerm(req, 'write');
    await assertPerm(req, 'ingest_document');
  }
  const en = req.query.lang === 'en';
  const actor = actorOf(req);
  if (!actor || (upload && body.ownerId !== undefined && body.ownerId !== actor))
    throw bad(
      en ? 'You must own the imported document.' : 'Dokümanı yalnızca kendi adınıza içe aktarabilirsiniz.',
      403,
      'EURO_OWNER_ONLY',
    );
  if (body.custom?.content !== 'text')
    throw bad(en ? 'Select a free-form document.' : 'Serbest Doküman seçin.', 400, 'EURO_TEXT_ONLY');
  if (
    (body.status !== undefined && body.status !== 'draft') ||
    Object.keys(body).some((key) => !nativeMetadata.has(key)) ||
    Object.keys(body.custom).some((key) => !['name', 'shortCode', 'content'].includes(key)) ||
    Object.keys(body.linkTo ?? {}).some((key) => !['documentId', 'kind', 'customName', 'reverse'].includes(key))
  )
    throw bad(
      en ? 'Create a draft without a purpose or outline.' : 'Amaç veya başlık ağacı eklemeden bir taslak oluşturun.',
      400,
      'DOCUMENT_PURPOSE_CONFLICT',
    );
}

const REPORT_REPEAT_MS = 10 * 60 * 1000;

async function transferCandidates(db, req, doc) {
  const { readableMembers } = await import('./qdmsWorkflow.js');
  const { documentItemRows, documentLevel } = await import('./documentRounds.js');
  const { getApprovalPolicy } = await import('./approvals.js');
  const pid = doc.projectId;
  await assertPerm(req, 'read');
  assertClearance(await documentLevel(db, doc));
  const items = await documentItemRows(db, doc);
  const people = await readableMembers(db, pid, items);
  if (isProjectLead(req) && !people.has(actorOf(req)))
    throw bad('Dokümanın tamamı için okuma yetkisi gerekiyor.', 403, 'PERMISSION_DENIED');
  const policy = await getApprovalPolicy(db, pid);
  const round = policy.requireFourEyes ? await openRoundOf(db, doc.id) : null;
  const approvers = new Set([...(doc.approverIds || []), ...(round?.approverIds || [])]);
  const process = await db.qdmsProcess.findUnique({
    where: { documentId: doc.id },
    select: { reviewerIds: true, controllerIds: true, approverId: true, stage: true },
  });
  const active = process && process.stage !== 'draft' && !qdmsContentLocked(process);
  return [...people.values()]
    .map(({ id, name, permissions }) => ({
      id,
      name,
      // Sahiplik düzenleme hakkını da verir. Ekran bunu devretmeden önce söyler.
      reader: !permits(permissions, 'write') && !permits(permissions, 'manage_documents'),
      conflict:
        active && (process.reviewerIds.includes(id) || process.controllerIds.includes(id))
          ? 'QDMS_PARTICIPANTS'
          : policy.requireFourEyes && ((active && process.approverId === id) || approvers.has(id))
            ? 'FOUR_EYES'
            : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

async function assertLeadTransfer(tx, req, doc, process) {
  assertDocumentOpen(doc);
  if (!canTransferOwnership(req, doc, process))
    throw bad('Bu dokümanın sahipliğini devredemezsiniz.', 403, 'DOCUMENT_PERMISSIONS_FORBIDDEN');
  if (doc.workflowState) {
    const { assertDocumentWorkflowAllowsEdit } = await import('./workflowRoutes.js');
    await assertDocumentWorkflowAllowsEdit(tx, doc.projectId, doc, req);
  }
}

/** Dokümanı devralan kişi bunu bildirimlerinde görür. Kendisi üstlendiyse bildirim gitmez. */
export async function notifyNewOwner(tx, doc, actorId, actorName) {
  const { notify } = await import('./notifications.js');
  const title = `${doc.code} · ${actorName} dokümanı size devretti`;
  return notify(tx, {
    type: 'document_owner_assigned',
    projectId: doc.projectId,
    recipients: [doc.ownerId],
    actorId,
    actorName,
    item: { clearanceLevel: doc.clearanceLevel, component: null },
    title,
    body: doc.title,
    mailLine: title,
    target: { page: 'document', projectId: doc.projectId, documentId: doc.id },
  });
}

/** Sahip değişince eski sahibin kaydedilmemiş taslağına kimse ulaşamaz. */
export async function assertNoOpenDraft(tx, doc) {
  if (
    doc.ownerId &&
    (await tx.euroOfficeSession.findFirst({
      where: {
        documentId: doc.id,
        userId: doc.ownerId,
        editable: true,
        expiresAt: { gt: new Date() },
        state: { in: ['editing', 'ready', 'failed'] },
      },
      select: { id: true },
    }))
  )
    throw bad('Devirden önce açık düzenleme oturumunu kaydedip kapatın.', 409, 'EURO_DRAFT_EXISTS');
}

async function checkedOwnerId(tx, req, doc, ownerId) {
  if (ownerId === doc.ownerId) return ownerId;
  const owner = doc.ownerId === actorOf(req);
  // assertQdmsEdit has already excluded non-owners of managed documents under this lock.
  // Keep the existing participant-management route for other authorised managers.
  if (!owner && isProjectLead(req)) await assertLeadTransfer(tx, req, doc);
  // Yürütücü yalnızca uygun bir üyeye devredebilir. Mevcut sahibin eski
  // sahipliği kaldırma işlemi de açık düzenleme oturumunu atlayamaz.
  if (ownerId !== null || !owner) {
    const invalid = () => bad('Dokümanı okuyabilen etkin bir proje üyesi seçin.', 400, 'INVALID_OWNER');
    if (typeof ownerId !== 'string' || !ownerId.trim()) throw invalid();
    const candidate = (await transferCandidates(tx, req, doc)).find((c) => c.id === ownerId);
    if (!candidate) throw invalid();
    if (candidate.conflict === 'QDMS_PARTICIPANTS')
      throw bad('Aktif gözden geçiren veya kontrol eden kişiye devir yapılamaz.', 409, candidate.conflict);
    if (candidate.conflict === 'FOUR_EYES')
      throw bad('Onaylayan kişi dokümanı devralamaz.', 409, 'FOUR_EYES', { userId: ownerId });
  }
  await assertNoOpenDraft(tx, doc);
  return ownerId;
}

// Yeni taslak açıkken yürürlükte kalan yayımlanmış sürüm. Elle alınan sürüm sayılmaz, silinen sürüm dönmez.
async function effectiveOf(pid, documentId) {
  const [flow] = await prisma.$queryRaw`
    SELECT stage, ${lastPublicationSql} AS publication FROM "QdmsProcess"
     WHERE "projectId" = ${pid} AND "documentId" = ${documentId}`;
  const effective = flow && effectiveVersion(flow.stage, flow.publication);
  if (!effective) return null;
  const saved = await prisma.projectSnapshot.findFirst({
    where: { id: effective.baselineId, projectId: pid, documentId, scope: 'document', isBaseline: true },
    select: { id: true },
  });
  return saved && effective;
}

// Şablonsuz dokümanın kendi türü dokümanın adını taşır. Türün adı elle değiştirildiyse dokunulmaz.
async function renameOwnTypeTx(tx, pid, doc, title, actor) {
  const type = await tx.documentType.findUnique({ where: { projectId_key: { projectId: pid, key: doc.typeKey } } });
  const name = title.slice(0, 120);
  if (!type?.dedicated || type.name !== doc.title.slice(0, 120) || type.name === name) return;
  const [{ n }] = await tx.$queryRaw`
    SELECT COUNT(*)::int AS n FROM "Document" WHERE "projectId" = ${pid} AND "typeKey" = ${type.key}`;
  if (n !== 1) return;
  await tx.documentType.update({ where: { id: type.id }, data: { name } });
  await audit(tx, pid, {
    action: 'DOCTYPE_UPDATE',
    entityType: 'document-type',
    entityId: type.id,
    actor,
    field: 'name',
    oldValue: type.name,
    newValue: name,
    message: `Doküman türü dokümanla birlikte yeniden adlandırıldı: ${name} (${type.key}).`,
  });
}

const hasWordCover = (doc) => Boolean(doc.euroOfficeHash) && doc.euroOfficeFormat !== 'xlsx';

// Kapağında eski ad yazan dosyanın yeni kopyası. Okuma ve denetim proje kilidi dışında yapılır.
async function prepareCoverTitle(req, doc, title) {
  if (doc.ownerId !== actorOf(req)) return null;
  try {
    const source = await readOfficeBytes(prisma, doc.projectId, doc.id, doc.euroOfficeHash);
    const content = replaceCoverTitle(source, doc.title, title);
    if (!content) return null;
    await validateOfficeBytes(content, 'docx');
    return { content, hash: officeHash(content), from: doc.euroOfficeHash, title: doc.title };
  } catch {
    // Kapak yazılamasa da ad değişir, sahibi kapağı editörde düzeltir.
    return null;
  }
}

/** Dosya içeriğini değiştirme koşulları editör kaydıyla aynıdır. Biri tutmazsa dosyaya dokunulmaz. */
async function coverTitleAllowed(tx, req, doc, cover) {
  if (!cover || doc.ownerId !== actorOf(req) || doc.euroOfficeHash !== cover.from || doc.title !== cover.title)
    return false;
  const type = await tx.documentType.findUnique({
    where: { projectId_key: { projectId: doc.projectId, key: doc.typeKey } },
  });
  const { isOfficeType } = await import('./euroOffice.js');
  if (!isOfficeType(type)) return false;
  try {
    await assertNarrativeEditable(tx, doc.projectId, doc);
  } catch (error) {
    if (error?.status === 409) return false;
    throw error;
  }
  return !(await tx.euroOfficeSession.findFirst({
    where: {
      documentId: doc.id,
      editable: true,
      expiresAt: { gt: new Date() },
      state: { in: ['editing', 'ready', 'failed'] },
    },
    select: { id: true },
  }));
}

export function specDocumentRouter() {
  const r = express.Router({ mergeParams: true });
  r.use('/cms/document-numbers', cmsNumberRouter());
  mountCompatibilityRoutes(r, {
    withDocumentWriter,
    readableTypes,
    loadDocument,
    loadDocumentForWrite,
    assertNarrativeEditable,
    maxNodes: DOC_NODE_MAX,
  });
  mountOutlineRoutes(r);
  mountDocumentQualityChecks(r, { loadDocument, loadDocumentNodes, buildOutline, readableTypes });
  mountDocumentStandards(r, {
    loadDocument,
    loadDocumentForWrite,
    withDocumentWriter,
    assertNarrativeEditable,
    createDocumentLinkTx,
  });
  mountAbbreviations(r, {
    loadDocument,
    loadDocumentForWrite,
    loadDocumentNodes,
    readableTypes,
    assertNarrativeEditable,
    withDocumentWriter,
    updateDocumentNode,
    maxNodes: DOC_NODE_MAX,
  });
  r.get(
    '/spec-documents/:docId/owner-candidates',
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const candidates = await projectTx(pid, (tx) =>
        withDocumentWriter(tx, req, pid, async (db, fresh) => {
          const doc = await loadDocument(pid, docId, db);
          if (doc.ownerId === actorOf(fresh)) await assertQdmsEdit(db, doc, actorOf(fresh));
          else {
            if (!isProjectLead(fresh))
              throw bad('Bu işlemi doküman sahibi veya Proje Yürütücüsü yapabilir.', 403, 'DOCUMENT_OWNER_ONLY');
            await assertLeadTransfer(db, fresh, doc, await qdmsGuardOf(db, doc.id));
          }
          const people = await transferCandidates(db, fresh, doc);
          const others = people.filter((c) => c.id !== doc.ownerId);
          if (req.query.detail !== '1') return others;
          // Dokümanın tamamını okuyamayan üyelerin adı yazılmaz, yalnız sayısı döner.
          const listed = people.map((c) => c.id);
          const unavailable = await db.projectMember.count({
            where: {
              projectId: pid,
              userId: { notIn: [...listed, doc.ownerId].filter(Boolean) },
              user: { isActive: true, NOT: { roleKey: 'admin' } },
            },
          });
          return { candidates: others, unavailable };
        }),
      );
      res.set('Cache-Control', 'no-store').json(candidates);
    }),
  );

  // ---- Belge tipleri -------------------------------------------------------
  r.get(
    '/document-types',
    wrap(async (req, res) => {
      const all = await prisma.documentType.findMany({
        where: { projectId: req.params.pid },
        orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
        take: DOC_LIST_MAX,
      });
      // Belgeye ozel tipin adi belgenin adidir: okunabilir belgesi olmayan tip listelenmez.
      const rows = await filterReadableTypes(prisma, req.params.pid, all);
      const project = await prisma.project.findUnique({ where: { id: req.params.pid }, select: { profile: true } });
      res.json({ profile: project?.profile ?? null, types: rows.map(typeView) });
    }),
  );

  const typeInput = (b, partial) => {
    const out = {};
    const s = (k, max) => {
      const v = optString(b[k], k, max);
      if (v !== undefined) out[k] = v;
    };
    Object.assign(out, documentTypeNameFields(b));
    s('description', 2000);
    s('idPrefix', 20);
    if (!partial && !out.name) throw bad('Ad (name) zorunludur.', 400, 'INVALID_FIELD');
    if (!partial && !out.shortCode) throw bad('Kısa kod (shortCode) zorunludur.', 400, 'INVALID_FIELD');
    if (b.role !== undefined) {
      if (!DOCUMENT_ROLES.includes(b.role))
        throw bad(`role ${DOCUMENT_ROLES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
      out.role = b.role;
    }
    const list = (k, allowed) => {
      if (b[k] === undefined) return;
      if (!Array.isArray(b[k]) || !b[k].every((x) => allowed.includes(x)))
        throw bad(`${k} yalnızca ${allowed.join(', ')} değerlerini içerebilir.`, 400, 'INVALID_FIELD');
      out[k] = [...new Set(b[k])];
    };
    list('nodeKinds', NODE_KINDS);
    // 1b: belge tipi projenin veri modelindeki tipleri tasiyabilir (ozel tipler dahil).
    list('reqTypes', currentModel().requirementTypes());
    list('testTypes', currentModel().testTypes());
    for (const k of ['repeatable', 'optional', 'generated', 'isActive']) {
      if (b[k] === undefined) continue;
      if (typeof b[k] !== 'boolean') throw bad(`${k} değeri true veya false olmalıdır.`, 400, 'INVALID_FIELD');
      out[k] = b[k];
    }
    if (b.sortIndex !== undefined) {
      if (!Number.isInteger(b.sortIndex)) throw bad('sortIndex tam sayı olmalı.', 400, 'INVALID_FIELD');
      out.sortIndex = b.sortIndex;
    }
    // V6: features nesnenin TAMAMINI degistirir (verilmeyen anahtar = rol varsayilani).
    if (b.features !== undefined) out.features = normalizeFeatures(b.features, bad);
    return out;
  };

  r.post(
    '/document-types',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const b = req.body || {};
      const key = String(b.key || '').trim();
      if (!KEY_RE.test(key))
        throw bad(
          'Anahtar (key) 2 ile 48 karakter uzunluğunda olmalı ve yalnızca küçük harf, rakam veya tire içermelidir.',
          400,
          'INVALID_KEY',
        );
      const data = typeInput(b, false);
      const row = await projectTx(pid, async (tx) => {
        if (await tx.documentType.findUnique({ where: { projectId_key: { projectId: pid, key } } }))
          throw bad('Bu anahtarla bir doküman türü zaten var.', 409, 'DOCUMENT_TYPE_EXISTS');
        const sortIndex = data.sortIndex ?? (await lastSortIndex(tx, pid));
        const t = await tx.documentType.create({ data: { projectId: pid, key, ...data, sortIndex } });
        await audit(tx, pid, {
          action: 'DOCTYPE_CREATE',
          entityType: 'document-type',
          entityId: t.id,
          actor: actorOf(req),
          newValue: auditValue(typeView(t)),
          message: `Doküman tipi eklendi: ${t.name} (${t.key}).`,
        });
        return t;
      });
      res.status(201).json(typeView(row));
    }),
  );

  r.post(
    '/document-types/apply-profile',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      if (!isProjectLead(req))
        throw bad('Profil yalnızca Proje Yürütücüsü tarafından uygulanır.', 403, 'PROJECT_LEAD_REQUIRED');
      const profile = String(req.body?.profile || '');
      if (!PROFILE_KEYS.includes(profile))
        throw bad(`profile ${PROFILE_KEYS.join(' | ')} olmalı.`, 400, 'INVALID_PROFILE');
      const out = await projectTx(pid, async (tx) => {
        const seeded = await seedProfile(tx, pid, profile);
        await audit(tx, pid, {
          action: 'PROFILE_APPLY',
          entityType: 'project',
          entityId: pid,
          actor: actorOf(req),
          field: 'profile',
          newValue: profile,
          message: `Profil uygulandı (${profile}): +${seeded.types.length} doküman tipi, +${seeded.attributes.length} öznitelik.`,
        });
        return seeded;
      });
      res.json({ profile, added: out });
    }),
  );

  r.patch(
    '/document-types/:key',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const data = typeInput(req.body || {}, true);
      const row = await projectTx(pid, async (tx) => {
        const before = await loadVisibleType(tx, pid, req.params.key);
        // V6: tohumun acikca yazdigi rol varsayilanlari, rol degisince yeni rolun varsayilanlarina
        // gecer (bugunku gibi davranis rolu izler); kullanicinin degistirdigi ozellikler korunur.
        if (
          data.features === undefined &&
          data.role !== undefined &&
          data.role !== before.role &&
          Object.keys(storedFeatures(before.features)).length &&
          sameFeatures(before.features, roleDefaults(before.role))
        )
          data.features = roleDefaults(data.role);
        const t = await tx.documentType.update({ where: { id: before.id }, data });
        await audit(tx, pid, {
          action: 'DOCTYPE_UPDATE',
          entityType: 'document-type',
          entityId: t.id,
          actor: actorOf(req),
          oldValue: auditValue(typeView(before)),
          newValue: auditValue(typeView(t)),
          message: `Doküman tipi güncellendi: ${t.name} (${t.key}).`,
        });
        return t;
      });
      res.json(typeView(row));
    }),
  );

  r.delete(
    '/document-types/:key',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      await projectTx(pid, async (tx) => {
        const t = await loadVisibleType(tx, pid, req.params.key);
        const used =
          await tx.$queryRaw`SELECT COUNT(*)::int AS n FROM "Document" WHERE "projectId" = ${pid} AND "typeKey" = ${t.key}`;
        if (used[0].n > 0)
          throw bad(
            `Bu tipte ${used[0].n} doküman var. Önce dokümanları silin ya da tipi pasifleştirin.`,
            409,
            'DOCUMENT_TYPE_IN_USE',
          );
        await tx.documentType.delete({ where: { id: t.id } });
        await audit(tx, pid, {
          action: 'DOCTYPE_DELETE',
          entityType: 'document-type',
          entityId: t.id,
          actor: actorOf(req),
          oldValue: auditValue(typeView(t)),
          message: `Doküman tipi silindi: ${t.name} (${t.key}).`,
        });
      });
      res.json({ ok: true });
    }),
  );

  // ---- Belgeler --------------------------------------------------------------
  r.get(
    '/spec-documents',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const where = { projectId: pid };
      if (req.query.typeKey) where.typeKey = String(req.query.typeKey);
      if (req.query.role) {
        const keys = (
          await prisma.documentType.findMany({
            where: { projectId: pid, role: String(req.query.role) },
            select: { key: true },
          })
        ).map((t) => t.key);
        where.typeKey = { in: keys };
      }
      const docs = await prisma.document.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: DOC_LIST_MAX + 1,
      });
      const truncated = docs.length > DOC_LIST_MAX;
      const list = docs.slice(0, DOC_LIST_MAX);
      await redactHiddenParents(prisma, pid, list);
      // Birincil kalemin adi istegin gizlilik suzgecinden gecer: gorunmeyen kalemin ne adi ne kimligi doner.
      const componentNames = await visibleComponentNames(prisma, pid, list);
      const counts = list.length
        ? await prisma.documentNode.groupBy({
            by: ['documentId', 'kind'],
            where: { documentId: { in: list.map((d) => d.id) }, ...readableNodeWhere(await readableTypes(req)) },
            _count: { _all: true },
          })
        : [];
      const types = new Map((await prisma.documentType.findMany({ where: { projectId: pid } })).map((t) => [t.key, t]));
      const countOf = (id) => {
        const c = { nodes: 0, requirements: 0, testItems: 0, headings: 0, texts: 0, clauses: 0 };
        for (const g of counts.filter((x) => x.documentId === id)) {
          c.nodes += g._count._all;
          if (g.kind === 'requirement') c.requirements += g._count._all;
          if (g.kind === 'testItem') c.testItems += g._count._all;
          if (g.kind === 'heading') c.headings += g._count._all;
          if (g.kind === 'text') c.texts += g._count._all;
          if (g.kind === 'clause') c.clauses += g._count._all;
        }
        return c;
      };
      // V4: gosterilen surum (Baseline'dan beri icerik degistiyse bir sonraki etiket, taslak).
      const { documentRevisions } = await import('./docBaselines.js');
      const [revisions, milestones] = await Promise.all([
        documentRevisions(pid, list),
        documentMilestones(
          pid,
          list.map((d) => d.id),
          req,
          { waiting: true },
        ),
      ]);
      const owners = new Map(
        (
          await prisma.user.findMany({
            where: { id: { in: [...new Set(list.map((d) => d.ownerId).filter(Boolean))] } },
            select: { id: true, name: true, username: true },
          })
        ).map((u) => [u.id, u.name || u.username]),
      );
      const guards = await qdmsGuardsFor(
        prisma,
        list.map((d) => d.id),
      );
      const shown = await displayStatuses(req, pid, list, guards);
      const locks = await narrativeLocks(prisma, pid, list, guards);
      const rights = await rightsForDocs(req, list, guards);
      res.json({
        officeAvailable: officeAvailable(),
        data: list.map((d) =>
          documentView(d, {
            ...revisionFields(revisions.get(d.id), d),
            ...milestones.get(d.id),
            displayStatus: shown.get(d.id),
            narrativeLocked: locks.get(d.id) || (guards.has(d.id) && !rights.get(d.id).canEditContent),
            rights: rights.get(d.id),
            type: types.has(d.typeKey) ? typeView(types.get(d.typeKey)) : null,
            componentName: componentNames.get(d.componentId) ?? null,
            ownerName: owners.get(d.ownerId) ?? null,
            counts: countOf(d.id),
          }),
        ),
        truncated,
      });
    }),
  );

  r.post(
    '/spec-documents',
    (req, res, next) => (req.is('multipart/form-data') ? uploadGate(req, res, next) : next()),
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const upload = req.is('multipart/form-data') ? await readCreationUpload(req, res) : null;
      const b = req.body || {};
      const spreadsheet = b.officeFormat === 'xlsx';
      if (b.officeFormat !== undefined && !spreadsheet)
        throw bad(
          req.query.lang === 'en' ? 'Unsupported document format.' : 'Desteklenmeyen doküman biçimi.',
          400,
          'INVALID_OFFICE_FORMAT',
        );
      if (upload || spreadsheet) await assertNativeCreation(req, b, upload);
      // Şablonsuz yol: `custom` verilirse belgeye özel tip aynı transaction'da kurulur; `typeKey` ile birlikte verilemez.
      const hasCustom = b.custom !== undefined && b.custom !== null;
      if (hasCustom && b.typeKey !== undefined && b.typeKey !== null && b.typeKey !== '')
        throw bad('typeKey ve custom birlikte verilemez.', 400, 'TYPEKEY_AND_CUSTOM');
      const custom = hasCustom ? normalizeCustomDocument(b.custom) : null;
      const cloudUrl = custom?.content === 'cloud' ? cloudAddress(b.cloudUrl) : null;
      if (
        (!cloudUrl && b.cloudUrl !== undefined) ||
        (cloudUrl &&
          (upload ||
            spreadsheet ||
            b.outline !== undefined ||
            b.sourceDocumentId ||
            b.documentNumber ||
            b.cmsRequestId ||
            (b.status !== undefined && b.status !== 'draft')))
      )
        throw bad('Bulut bağlantısı yalnızca harita kaydı olarak eklenebilir.', 400, 'CLOUD_LINK_ONLY');
      const purpose = requestedPurpose(b, custom);
      // Blank categorized TADs acquire 4.1 only when the author creates it.
      // Import still uses the full source outline, including the first group.
      if (purpose?.cover.tadNumbering === 'categorized')
        purpose.plan = purpose.plan.filter((row) => row.key !== 'durumlar');
      const loadCreationType = async (db) => {
        const type = await loadVisibleType(db, pid, b.typeKey);
        if (type.authoringPurpose === 'cloud') throw bad('Yeni bir bulut bağlantısı girin.', 400, 'INVALID_CLOUD_URL');
        if (type.generated) throw bad('Üretilen rapor tipleri için doküman oluşturulamaz.', 400, 'GENERATED_TYPE');
        if (!type.isActive) throw bad('Doküman türü pasif.', 400, 'DOCUMENT_TYPE_INACTIVE');
        await assertTypeRepeatable(db, pid, type, b.allowDuplicateType);
        return type;
      };
      if (!custom) await loadCreationType(prisma);
      // Mevcut uç okunabilir olmalı. Ters yönde yazma izni proje kilidi altında da denetlenir.
      if (b.linkTo !== undefined && b.linkTo !== null) {
        if (typeof b.linkTo !== 'object' || Array.isArray(b.linkTo) || typeof b.linkTo.documentId !== 'string')
          throw bad('linkTo { documentId, kind } biçiminde olmalıdır.', 400, 'INVALID_FIELD');
        if (!DOCUMENT_LINK_KINDS.includes(b.linkTo.kind))
          throw bad(`linkTo.kind ${DOCUMENT_LINK_KINDS.join(' | ')} olmalıdır.`, 400, 'INVALID_FIELD');
        linkCustomName(b.linkTo.kind, b.linkTo.customName);
        if (b.linkTo.reverse !== undefined && typeof b.linkTo.reverse !== 'boolean')
          throw bad('Bağlantı yönü geçersiz.', 400, 'INVALID_FIELD');
        await loadDocument(pid, b.linkTo.documentId);
      }
      const title = optString(b.title, 'title', 300) || (custom ? custom.name : '');
      if (!title) throw bad('Başlık (title) zorunludur.', 400, 'INVALID_FIELD');
      const level = await documentClassFor(prisma, pid, b.clearanceLevel);
      if (b.status !== undefined && !DOCUMENT_STATUSES.includes(b.status))
        throw bad(`status ${DOCUMENT_STATUSES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
      if (b.outline !== undefined && b.status === 'approved')
        throw bad('Başlıkları aktarmak için dokümanı taslak olarak oluşturun.', 409, 'DOCUMENT_APPROVED');
      const office = spreadsheet
        ? await prepareFreeSpreadsheet(upload, req.query.lang)
        : upload
          ? await prepareFreeWord(upload, req.query.lang)
          : null;
      const outline = office ? null : await prepareOutline(req);
      if (outline && !custom) throw bad('Başlangıç için dokümana özel tip gereklidir.', 400, 'OUTLINE_SELECTION');
      const cmsProof = cloudUrl ? null : await prepareCmsNumber(req, level);
      const create = async (tx, fresh, project) => {
        await assertPerm(fresh, 'manage_documents');
        if (office) await assertNativeCreation(fresh, b, upload);
        const lockedLevel = await documentClassFor(tx, pid, b.clearanceLevel);
        if (lockedLevel !== level)
          throw bad(
            'Projenin varsayılan gizlilik derecesi değişti. Dokümanı yeniden oluşturun.',
            409,
            'VERSION_CONFLICT',
          );
        assertNumberProof(project, cmsProof, lockedLevel);
        const linkTo = b.linkTo
          ? {
              target: b.linkTo.reverse
                ? await loadDocumentForWrite(pid, b.linkTo.documentId, fresh, tx)
                : await loadDocument(pid, b.linkTo.documentId, tx),
              kind: b.linkTo.kind,
              reverse: b.linkTo.reverse === true,
            }
          : null;
        const component = await resolveComponent(tx, pid, b.componentId);
        let parentDocumentId = null;
        if (b.parentDocumentId) parentDocumentId = (await loadDocument(pid, b.parentDocumentId, tx)).id;
        let sourceDocumentId = null;
        if (b.sourceDocumentId) {
          const f = await tx.projectDocument.findFirst({
            where: { id: String(b.sourceDocumentId), projectId: pid },
            select: { id: true, clearanceLevel: true },
          });
          if (!f) throw bad('Kaynak dosya bulunamadı.', 404, 'SOURCE_NOT_FOUND');
          if (f.clearanceLevel > level)
            throw bad('Kaynak dosya dokümandan daha gizli olamaz.', 400, 'INVALID_CLEARANCE');
          sourceDocumentId = f.id;
        }
        // Blank workbooks use the same member/owner rules as other empty documents.
        let ownerId = upload ? actorOf(fresh) : null;
        if (!upload && b.ownerId) {
          const m = await tx.projectMember.findFirst({
            where: { projectId: pid, userId: String(b.ownerId) },
            select: { userId: true },
          });
          if (!m) throw bad('Doküman sahibi projenin üyesi olmalı.', 400, 'INVALID_OWNER');
          ownerId = m.userId;
        }
        let createdLink = null;
        const canManageModel = linkTo ? await hasPerm(fresh, 'manage_data_model') : false;
        // Eski parentDocumentId ile linkTo AYNI belgeyi ve yapisal bir turu gosteriyorsa bag bir kez,
        // linkTo turuyle kurulur (tekrar = DOCUMENT_LINK_EXISTS olmasin); references ise ikisi de kalir.
        const parentViaLinkTo = Boolean(
          linkTo &&
          !linkTo.reverse &&
          parentDocumentId === linkTo.target.id &&
          STRUCTURAL_LINK_KINDS.includes(linkTo.kind),
        );
        const numbering = await consumeCmsNumber(tx, fresh, cmsProof);
        const type = custom
          ? await createCustomDocumentTypeTx(tx, pid, custom, actorOf(fresh))
          : await loadCreationType(tx);
        const code = await resolveCode(tx, pid, b.code, type, component?.name);
        const createDoc = async () =>
          await tx.document.create({
            data: {
              projectId: pid,
              typeKey: type.key,
              code,
              ...numbering,
              stockNumber: optString(b.stockNumber, 'stockNumber', 120) || '',
              title,
              versionLabel: DEFAULT_DOCUMENT_VERSION_LABEL,
              status: b.status || 'draft',
              description: optString(b.description, 'description', 5000) || '',
              clearanceLevel: level,
              ...(cloudUrl ? { cloudUrl } : {}),
              ...(spreadsheet ? { euroOfficeFormat: 'xlsx' } : {}),
              ...(office ? { euroOfficeHash: office.hash, euroOfficeSize: office.content.length } : {}),
              ownerId: ownerId ?? actorOf(req),
              parentDocumentId,
              sourceDocumentId,
              componentId: component?.id ?? null,
              createdBy: actorOf(req),
            },
          });
        const d = await createDoc();
        if (office)
          await tx.euroOfficeFile.create({
            data: { projectId: pid, documentId: d.id, hash: office.hash, content: office.content },
            select: { hash: true },
          });
        await registerCode(tx, pid, code);
        if (office && upload)
          await recordImportTx(tx, pid, actorOf(fresh), {
            kind: 'office',
            documentId: d.id,
            nodeIds: [],
            protectedChanges: true,
            sourceName: upload.originalname,
          });
        if (outline) await applyOutlineTx(tx, fresh, d, type, outline, true);
        if (purpose) await applyPurposeTx(tx, fresh, d, type, purpose);
        // Urun agaci: birincil kalem her zaman bir bagdir (ComponentDocument).
        if (d.componentId) await ensureComponentLink(tx, pid, d.id, d.componentId, actorOf(req));
        // Belge haritasi: ust belge bag olarak da yazilir (parentDocumentId esitlenir).
        if (parentDocumentId && !parentViaLinkTo)
          d.parentDocumentId = await setParentDocumentTx(tx, pid, {
            docId: d.id,
            typeKey: d.typeKey,
            parentId: parentDocumentId,
            actor: actorOf(req),
          });
        await audit(tx, pid, {
          action: 'DOCUMENT_CREATE',
          entityType: 'spec-document',
          entityId: d.id,
          textId: d.code,
          actor: actorOf(req),
          ...(office ? { field: 'euroOfficeHash', newValue: office.hash, clearanceLevel: d.clearanceLevel } : {}),
          message: `Doküman oluşturuldu: ${d.code} "${d.title}" (${type.name}).`,
        });
        // Yeni doküman ve seçilen yöndeki bağ birlikte kaydedilir.
        if (linkTo) {
          const [from, to] = linkTo.reverse ? [linkTo.target, d] : [d, linkTo.target];
          // Ayni (from, to, kind) bag eski parentDocumentId yolundan zaten kurulduysa yeniden kurulmaz.
          const existing = await tx.documentLink.findFirst({
            where: { projectId: pid, fromDocumentId: from.id, toDocumentId: to.id, kind: linkTo.kind },
          });
          const l =
            existing ??
            (await createDocumentLinkTx(tx, pid, {
              from,
              to,
              kind: linkTo.kind,
              customName: b.linkTo.customName,
              actor: actorOf(fresh),
              canManageModel,
            }));
          d.parentDocumentId =
            (await tx.document.findUnique({ where: { id: d.id }, select: { parentDocumentId: true } }))
              ?.parentDocumentId ?? null;
          createdLink = l;
        }
        return { doc: d, type, component, createdLink };
      };
      const { doc, type, component, createdLink } = await projectTx(pid, (tx) =>
        withDocumentWriter(tx, req, pid, create),
      );
      await redactHiddenParents(prisma, pid, [doc]);
      res.status(201).json(
        documentView(doc, {
          ...(purpose ? { purposeKey: purpose.cover.purposeKey, purposeLanguage: purpose.cover.language } : {}),
          ...revisionFields(null, doc),
          type: typeView(type),
          componentName: component?.name ?? null,
          ...(createdLink
            ? {
                link: {
                  id: createdLink.id,
                  fromDocumentId: createdLink.fromDocumentId,
                  toDocumentId: createdLink.toDocumentId,
                  kind: createdLink.kind,
                  customName: createdLink.customName,
                  missingRules: createdLink.missingRules ?? [],
                },
              }
            : {}),
        }),
      );
    }),
  );

  // Hicbir belgede olmayan gereksinimler ya da testler ("belgesiz") — sayfali.
  r.get(
    '/spec-documents/unfiled',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const kind = req.query.kind ? String(req.query.kind) : 'requirement';
      if (!Object.hasOwn(UNFILED_KINDS, kind))
        throw bad(`kind ${Object.keys(UNFILED_KINDS).join(' | ')} olmalı.`, 400, 'INVALID_KIND');
      const types = await readableTypes(req);
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 500);
      // Imlec negatif/kesirli/asiri buyuk bir sayiya cozulse de gecerli bir kayma olur.
      const decoded = req.query.cursor
        ? Number.parseInt(Buffer.from(String(req.query.cursor), 'base64url').toString(), 10) || 0
        : 0;
      const offset = Math.min(Math.max(decoded, 0), 2 ** 31 - 1);
      const filterType = req.query.type ? String(req.query.type) : null;
      const unfiled = (list) => ({ projectId: pid, documentNode: null, type: { in: list } });
      const { model, typesKey, select } = UNFILED_KINDS[kind];
      const readable = types[typesKey];
      const where = unfiled(filterType ? readable.filter((t) => t === filterType) : readable);
      // totals tip suzgecinden BAGIMSIZDIR: sayfadaki "belgesiz madde" uyarisi bunu okur.
      const [total, rows, requirements, testCases] = await Promise.all([
        prisma[model].count({ where }),
        prisma[model].findMany({
          where,
          orderBy: [{ text_id: 'asc' }, { id: 'asc' }],
          skip: offset,
          take: limit,
          select,
        }),
        prisma.requirement.count({ where: unfiled(types.req) }),
        prisma.testCase.count({ where: unfiled(types.test) }),
      ]);
      const next =
        offset + rows.length < total ? Buffer.from(String(offset + rows.length)).toString('base64url') : null;
      // Kapalı dokümanın adı da kodu da dönmez, o satırda alan null kalır.
      const last = await lastDocuments(prisma, {
        projectId: pid,
        itemIds: rows.map((row) => row.id),
        level: req.auth?.clearanceLevel ?? 1,
      });
      res.json({
        data: rows.map((row) => ({ ...row, lastDocument: last.get(row.id) ?? null })),
        total,
        nextCursor: next,
        totals: { requirements, testCases },
      });
    }),
  );

  r.get(
    '/spec-documents/:docId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const doc = await loadDocument(pid, req.params.docId);
      const type = await prisma.documentType.findUnique({
        where: { projectId_key: { projectId: pid, key: doc.typeKey } },
      });
      const component = doc.componentId
        ? await prisma.component.findFirst({
            where: { id: doc.componentId, projectId: pid },
            select: { id: true, name: true },
          })
        : null;
      if (!component) doc.componentId = null; // gorunmeyen birincil kalemin kimligi de donmez
      // Okumadan ONCE: okuma sirasinda araya giren degisiklik bir sonraki yoklamada yakalanir.
      const revision = await documentRevision(req, doc);
      const native = doc.euroOfficeFormat === 'xlsx' || Boolean(doc.euroOfficeHash);
      const nodes = native ? [] : buildOutline(await loadDocumentNodes(req, doc.id));
      const purpose = native ? {} : purposeView(await readWordCover(prisma, doc.id), nodes);
      const references = native || doc.cloudUrl ? {} : await documentReferenceView(prisma, req, doc, nodes);
      const deletedRequirements = native
        ? []
        : await readDeletedRequirements(prisma, doc, (await readableTypes(req)).req, req.auth.clearanceLevel, nodes);
      const locks = await locksFor(pid, nodes);
      const owner = doc.ownerId
        ? await prisma.user.findUnique({ where: { id: doc.ownerId }, select: { name: true } })
        : null;
      // 5a: son belge baseline'i ve o zamandan beri degisip degismedigi (icerik ozeti karsilastirmasi).
      const { documentBaselineStatus, documentRevisionFromStatus } = await import('./docBaselines.js');
      const baseline = await documentBaselineStatus(req, pid, doc);
      const rev = await documentRevisionFromStatus(pid, doc, baseline);
      const guards = await qdmsGuardsFor(prisma, [doc.id]);
      const shown = await displayStatuses(req, pid, [doc], guards);
      // K1-F3: anlati kilidi okuyandan bagimsiz (yazma kapisinin aynisi).
      const narrativeLocked = (await narrativeLocks(prisma, pid, [doc], guards)).get(doc.id) ?? false;
      // 07-belge-onayi: belge haklari; blok basina bekleyen degisiklik ve (acik turda) turdan beri degisti.
      const { flags, round } = await nodeFlags(pid, doc);
      // Kural sunucudadır, ekran yalnız gerekçe alanını buna göre açar.
      const reasonRequired = await documentSubmittedTx(prisma, doc.id);
      const rights = {
        ...rightsFrom(req, doc, round, guards.get(doc.id)),
        reasonRequired,
        removalReasonRequired: reasonRequired || doc.ownerId !== req.auth?.userId,
      };
      const editorEnabled = type?.authoringPurpose === 'text' && officeAvailable();
      await redactHiddenParents(prisma, pid, [doc]);
      res.json({
        document: documentView(doc, {
          ...purpose,
          ...references,
          ...(editorEnabled ? { officeAvailable: true } : {}),
          ...revisionFields(rev, doc),
          displayStatus: shown.get(doc.id),
          narrativeLocked: narrativeLocked || Boolean(rights.qdmsManaged && !rights.canEditContent),
          rights,
          approvalRound: round && !guards.has(doc.id) ? { id: round.id, no: round.no, sentAt: round.sentAt } : null,
          type: type ? typeView(type) : null,
          componentName: component?.name ?? null,
          ownerName: owner?.name ?? null,
          effective: await effectiveOf(pid, doc.id),
          nodeCount: nodes.length,
          lastBaseline: baseline.last,
          changedSinceBaseline: baseline.changedSinceBaseline,
        }),
        deletedRequirements,
        nodes: nodes.map((n) => ({
          ...nodeView(n, locks),
          pendingChange: false,
          changedSinceRound: false,
          lastEditor: null,
          ...(flags.get(n.id) ?? {}),
        })),
        revision,
      });
    }),
  );

  r.get(
    '/spec-documents/:docId/revision',
    wrap(async (req, res) => {
      const doc = await loadDocument(req.params.pid, req.params.docId);
      res.json({ revision: await documentRevision(req, doc) });
    }),
  );

  r.get(
    '/spec-documents/:docId/word-cover',
    wrap(async (req, res) => {
      const doc = await loadDocument(req.params.pid, req.params.docId);
      const { view } = await wordCoverState(prisma, req, doc, await readableTypes(req));
      res.set('Cache-Control', 'no-store').json(view);
    }),
  );

  r.get(
    '/spec-documents/:docId/purpose-summary',
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const result = await prisma.$transaction(
        async (db) => {
          const doc = await loadDocument(pid, docId, db);
          const perms = await userPermissions(db, req);
          const { view } = await wordCoverState(db, req, doc, {
            req: allowedTypes(perms, 'read', 'requirement'),
            test: allowedTypes(perms, 'read', 'testcase'),
          });
          return purposeSummary(db, doc, view, perms);
        },
        { isolationLevel: 'RepeatableRead', timeout: 30000 },
      );
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );

  r.get(
    '/spec-documents/:docId/tdk14b-matrix.xlsx',
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const [{ documentLevel }, { collectTdkData, readablePreconditions }, { planWorkbook }] = await Promise.all([
        import('./documentRounds.js'),
        import('./tdkData.js'),
        import('./tdk14Excel.js'),
      ]);
      // Read the cover, access scope and live links from the same project snapshot.
      const { data, language } = await prisma.$transaction(
        async (db) => {
          const doc = await loadDocument(pid, docId, db);
          const { assertDocumentExport } = await import('./documentExportAccess.js');
          await assertDocumentExport(db, req, docId);
          const perms = await userPermissions(db, req);
          const { view } = await wordCoverState(db, req, doc, {
            req: allowedTypes(perms, 'read', 'requirement'),
            test: allowedTypes(perms, 'read', 'testcase'),
          });
          if (!view.formats.includes('tdk14b'))
            throw bad('Belge EK B test planına uygun değil.', 422, 'WORD_COVER_FORMAT');
          if (doc.status !== 'draft' || doc.approvalCompletedAt)
            throw bad('Matris yalnızca taslak belgeden indirilebilir.', 409, 'TDK_DRAFT_ONLY');
          const level = await documentLevel(db, doc);
          assertClearance(level);
          const cover = view.wordCover;
          const { data } = await collectTdkData(db, {
            projectId: pid,
            documentId: doc.id,
            mode: 'tdk14b',
            level,
            perms,
            cover: cover.language === 'en' ? cover : { ...cover, projectName: '' },
          });
          const scope = { projectId: pid, perms, lang: cover.language };
          const { tests } = await withAccessScope(level, () => readablePreconditions(db, scope, data.tests));
          return { data: { ...data, tests }, language: cover.language };
        },
        { isolationLevel: 'RepeatableRead', timeout: 30000 },
      );
      const buffer = await planWorkbook(data, language);
      res
        .set('Cache-Control', 'private, no-store')
        .attachment(language === 'en' ? 'TDK14B-Matrix-DRAFT.xlsx' : 'TDK14B-Matris-TASLAK.xlsx')
        .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .send(buffer);
    }),
  );

  r.patch(
    '/spec-documents/:docId/word-cover',
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const result = await projectTx(pid, (tx) =>
        withDocumentWriter(tx, req, pid, async (db, fresh) => {
          const doc = await loadDocument(pid, docId, db);
          const state = await wordCoverState(db, fresh, doc, await readableTypes(fresh, db));
          const saved = await saveWordCover(db, fresh, doc, state, req.body);
          // Değişmeyen kapak yazılmaz ve gerekçe istemez. Hata işlemi geri alır.
          const [cover] = await db.$queryRaw`
            SELECT revision FROM "DocumentWordCover" WHERE "documentId" = ${doc.id}`;
          if ((cover?.revision ?? 0) !== state.row.revision) await assertReviewReasonTx(db, doc.id);
          return saved;
        }),
      );
      res.json(result);
    }),
  );

  r.patch(
    '/spec-documents/:docId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      // 07-belge-onayi: sahiplik yalniz belge yoneticisince devredilir; diger alanlar rol izni
      // (manage_documents) ya da belge yoneticiligi ile.
      {
        const d0 = await loadDocument(pid, req.params.docId);
        await assertQdmsEdit(prisma, d0, req.auth?.userId, b);
        await assertDocumentManagerOrPermission(req, d0, b);
      }
      if (b.code !== undefined) throw bad('Doküman kodu değiştirilemez.', 400, 'CODE_IMMUTABLE');
      // Adim 10: yalniz sahip / gizlilik degisikligi kilitli durumda da yapilabilir.
      const contentKeys = [
        'title',
        'cloudUrl',
        'documentNumber',
        'stockNumber',
        'versionLabel',
        'description',
        'status',
        'componentId',
        'parentDocumentId',
      ];
      const before = contentKeys.some((k) => b[k] !== undefined)
        ? await loadDocumentForWrite(pid, req.params.docId, req)
        : await loadDocument(pid, req.params.docId);
      if (b.cloudUrl !== undefined && !before.cloudUrl)
        throw bad('Yalnızca bulut bağlantısı güncellenebilir.', 400, 'CLOUD_LINK_ONLY');
      if (
        before.cloudUrl &&
        (b.documentNumber || b.cmsRequestId || (b.status !== undefined && b.status !== before.status))
      )
        throw bad('Bulut bağlantısına yerel doküman numarası veya onay durumu atanamaz.', 409, 'CLOUD_LINK_ONLY');
      if (b.status !== undefined && b.status !== before.status) {
        const { documentHasWorkflow } = await import('./workflowRoutes.js');
        if (await documentHasWorkflow(prisma, pid, before.typeKey))
          throw bad(
            'Bu dokümanın durumunu yalnızca yaşam döngüsündeki geçişlerle değiştirebilirsiniz.',
            409,
            'WORKFLOW_MANAGED_STATUS',
          );
        // K1-1: onayli belge (saklanan durum ya da onay tamamlandi bilgisi) duz PATCH ile onaysiz bir duruma cekilemez
        // (obsolete -> duzenle -> draft atlatmasi); yeniden acma POST .../reopen ile (gerekce, oy sifirlama).
        if (
          b.status !== 'approved' &&
          DOCUMENT_STATUSES.includes(b.status) &&
          (await documentApprovalState(prisma, pid, before)).approved
        )
          throw bad('Doküman onaylı. Durumunu değiştirmek için önce dokümanı yeniden açın.', 409, 'DOCUMENT_APPROVED', {
            documentId: before.id,
          });
      }
      // Tur 3 (3): maddeli belge "Onaylandı" durumuna yalniz onay turuyla gecer; PATCH onayi tamamlamaz.
      if (b.status === 'approved' && before.status !== 'approved' && !isDocumentCompleted(before)) {
        const [{ n: itemCount }] = await prisma.$queryRaw`
          SELECT COUNT(*)::int AS n FROM "DocumentNode"
           WHERE "documentId" = ${before.id} AND kind IN ('requirement', 'testItem')`;
        if (itemCount)
          throw bad(
            'Dokümanın onaylanması için onay turu gerekir. Dokümanı onaya gönderin ve onaylayanların kararını bekleyin.',
            409,
            'APPROVAL_VIA_ROUND',
            { documentId: before.id },
          );
      }
      const data = {};
      let classifyReason = null;
      if (b.cloudUrl !== undefined) data.cloudUrl = cloudAddress(b.cloudUrl);
      for (const field of ['documentNumber', 'stockNumber']) {
        const value = optString(b[field], field, 120);
        if (value !== undefined) data[field] = value ?? '';
      }
      const t = optString(b.title, 'title', 300);
      if (t !== undefined) {
        if (!t) throw bad('Başlık (title) boş olamaz.', 400, 'INVALID_FIELD');
        data.title = t;
      }
      const v = optString(b.versionLabel, 'versionLabel', 40);
      const { documentRevision: effectiveRevision } = await import('./docBaselines.js');
      if (v !== undefined && v !== before.versionLabel && v !== (await effectiveRevision(pid, before))?.versionLabel)
        throw bad('Doküman sürümü otomatik belirlenir.', 409, 'VERSION_MANAGED');
      const desc = optString(b.description, 'description', 5000);
      if (desc !== undefined) data.description = desc ?? '';
      if (b.status !== undefined) {
        if (!DOCUMENT_STATUSES.includes(b.status))
          throw bad(`status ${DOCUMENT_STATUSES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
        data.status = b.status;
        // Tur 3 (3): approvalCompletedAt yalniz onay turunun tamamlanmasinda yazilir (PATCH yazmaz).
      }
      if (b.clearanceLevel !== undefined) {
        const lvl =
          typeof b.clearanceLevel === 'string' && /^[1-5]$/.test(b.clearanceLevel)
            ? Number(b.clearanceLevel)
            : b.clearanceLevel;
        if (!isValidClearanceLevel(lvl))
          throw bad('Gizlilik seviyesi (clearanceLevel) 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
        if (lvl < before.clearanceLevel && !canClassify(req))
          throw bad('Dokümanın gizlilik derecesi düşürülemez.', 400, 'CLEARANCE_DOWNGRADE');
        // Mevcut etiket (eski 5 dahil) değişmediyse yeni sınıf seçimi sayılmaz.
        if (lvl !== before.clearanceLevel) {
          await documentClassFor(prisma, pid, b.clearanceLevel);
          // Fix 9: gizlilik seviyesi gercekten degisiyorsa gerekce zorunlu.
          classifyReason = normalizeReason(b.reason);
          if (!isMeaningfulReason(classifyReason))
            throw bad(
              'Gizlilik seviyesi değişikliği için gerekçe zorunludur (en az 3 harf veya rakam).',
              400,
              'REASON_REQUIRED',
            );
          if (classifyReason.length > 500) throw bad('Gerekçe en fazla 500 karakter olabilir.', 400, 'REASON_TOO_LONG');
          data.clearanceLevel = lvl;
        }
      }
      const cmsProof = await prepareCmsNumber(req, data.clearanceLevel ?? before.clearanceLevel, before);
      const renamed = data.title !== undefined && data.title !== before.title;
      const cover = renamed && hasWordCover(before) ? await prepareCoverTitle(req, before, data.title) : null;
      const update = async (tx, fresh, project) => {
        const current = contentKeys.some((k) => b[k] !== undefined)
          ? await loadDocumentForWrite(pid, before.id, fresh, tx)
          : await loadDocument(pid, before.id, tx);
        await assertQdmsEdit(tx, current, fresh.auth.userId, b);
        await assertDocumentManagerOrPermission(fresh, current, b);
        if ((b.clearanceLevel !== undefined || cmsProof) && current.clearanceLevel !== before.clearanceLevel)
          throw bad('Gizlilik derecesi değişti. Dokümanı yeniden açın.', 409, 'VERSION_CONFLICT');
        if (
          b.documentNumber !== undefined &&
          (current.documentNumber !== before.documentNumber || current.cmsNumberRequestId !== before.cmsNumberRequestId)
        )
          throw bad('Doküman numarası değişti. Dokümanı yeniden açın.', 409, 'VERSION_CONFLICT');
        if (data.clearanceLevel !== undefined) {
          if (!canClassify(fresh) && data.clearanceLevel < current.clearanceLevel)
            throw bad('Dokümanın gizlilik derecesi düşürülemez.', 400, 'CLEARANCE_DOWNGRADE');
          await documentClassFor(tx, pid, b.clearanceLevel);
        }
        assertNumberProof(project, cmsProof, Math.max(current.clearanceLevel, data.clearanceLevel ?? 1));
        if (b.componentId !== undefined)
          data.componentId = (await resolveComponent(tx, pid, b.componentId))?.id ?? null;
        if (b.parentDocumentId !== undefined) {
          if (b.parentDocumentId === null || b.parentDocumentId === '') data.parentDocumentId = null;
          else {
            const p = await loadDocument(pid, b.parentDocumentId, tx);
            if (p.id === current.id) throw bad('Doküman kendi üst dokümanı olamaz.', 400, 'INVALID_FIELD');
            data.parentDocumentId = p.id;
          }
        }
        if (b.ownerId !== undefined) data.ownerId = await checkedOwnerId(tx, fresh, current, b.ownerId);
        if (data.documentNumber !== undefined && !cmsProof) delete data.documentNumber;
        Object.assign(data, await consumeCmsNumber(tx, fresh, cmsProof, current));
        // Sahiplik devri içerik değildir, kendi akışında izlenir.
        if (
          Object.keys(data).some(
            (k) => k !== 'ownerId' && JSON.stringify(current[k] ?? null) !== JSON.stringify(data[k] ?? null),
          )
        )
          await assertReviewReasonTx(tx, current.id);
        const retitled = data.title !== undefined && data.title !== current.title;
        const newCover = retitled && (await coverTitleAllowed(tx, fresh, current, cover)) ? cover : null;
        const d = await tx.document.update({
          where: { id: current.id, projectId: pid },
          data: {
            ...data,
            ...(newCover ? { euroOfficeHash: newCover.hash, euroOfficeSize: newCover.content.length } : {}),
          },
        });
        if (retitled) await renameOwnTypeTx(tx, pid, current, d.title, actorOf(fresh));
        // Urun agaci: yeni birincil kalemin bag satiri garanti edilir (eski baglar korunur).
        if (data.componentId) await ensureComponentLink(tx, pid, current.id, data.componentId, actorOf(fresh));
        // Belge haritasi: ust belge degisikligi bag olarak yazilir; parentDocumentId baglardan esitlenir.
        if (data.parentDocumentId !== undefined)
          d.parentDocumentId = await setParentDocumentTx(tx, pid, {
            docId: current.id,
            typeKey: current.typeKey,
            previousParentId: current.parentDocumentId,
            parentId: data.parentDocumentId,
            actor: actorOf(fresh),
          });
        if (d.ownerId && d.ownerId !== current.ownerId)
          await notifyNewOwner(tx, d, actorOf(fresh), await authorNameOf(fresh, tx));
        // Gizli ust belge kimligi ne denetim kaydina ne yanita yazilir.
        await redactHiddenParents(tx, pid, [current, d]);
        const changed = Object.keys(data).filter((k) => JSON.stringify(current[k]) !== JSON.stringify(d[k]));
        if (changed.length)
          await audit(tx, pid, {
            action: 'DOCUMENT_UPDATE',
            entityType: 'spec-document',
            entityId: d.id,
            textId: d.code,
            actor: actorOf(fresh),
            field: changed.join(','),
            // Share URLs may contain access tokens. Record the field change without copying the URL.
            oldValue: auditValue(
              Object.fromEntries(changed.filter((k) => k !== 'cloudUrl').map((k) => [k, current[k]])),
            ),
            newValue: auditValue(Object.fromEntries(changed.filter((k) => k !== 'cloudUrl').map((k) => [k, d[k]]))),
            ...(classifyReason && changed.includes('clearanceLevel') ? { reason: classifyReason } : {}),
            message: `Doküman güncellendi (${changed.join(', ')}): ${d.code}.`,
          });
        if (newCover) {
          const ref = { projectId: pid, documentId: d.id, hash: newCover.hash };
          await tx.euroOfficeFile.upsert({
            where: { projectId_documentId_hash: ref },
            create: { ...ref, content: newCover.content },
            update: {},
            select: { hash: true },
          });
          // Dosyanın kayıtları bu alandan okunur (docInsights.js officeSaves). Değişiklik talebi uygulanmış sayılmaz.
          await audit(tx, pid, {
            action: 'DOCUMENT_UPDATE',
            entityType: 'spec-document',
            entityId: d.id,
            textId: d.code,
            actor: actorOf(fresh),
            field: 'euroOfficeHash',
            oldValue: current.euroOfficeHash,
            newValue: newCover.hash,
            clearanceLevel: d.clearanceLevel,
            message: `Kapaktaki doküman adı güncellendi: ${d.code}.`,
          });
        }
        const coverTitle = retitled && hasWordCover(current) ? (newCover ? 'updated' : 'stale') : null;
        return { doc: d, fresh, coverTitle };
      };
      const { doc, fresh, coverTitle } = await projectTx(pid, (tx) => withDocumentWriter(tx, req, pid, update));
      const process = await qdmsGuardOf(prisma, doc.id);
      res.json(
        documentView(doc, {
          ...(coverTitle ? { coverTitle } : {}),
          ...revisionFields(await effectiveRevision(pid, doc), doc),
          ...(process ? { rights: rightsFrom(fresh, doc, null, process) } : {}),
        }),
      );
    }),
  );

  // Onaylı doküman değişmez ve yorum almaz. Okuyan, gördüğü hatayı sahibine buradan bildirir.
  r.post(
    '/spec-documents/:docId/report',
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const { nodeId = null } = req.body ?? {};
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 300) throw bad('Hatayı en çok 300 karakterle yazın.', 400, 'REPORT_TEXT');
      const [{ loadItem, assertItemReadable }, { notify }] = await Promise.all([
        import('./reviewCommon.js'),
        import('./notifications.js'),
      ]);
      await projectTx(pid, (tx) =>
        withDocumentWriter(tx, req, pid, async (_, fresh) => {
          await assertPerm(fresh, 'read');
          const doc = await loadDocument(pid, docId, tx);
          assertClearance(doc.clearanceLevel);
          if (!rightsFrom(fresh, doc, null, await qdmsGuardOf(tx, doc.id)).completed)
            throw bad(
              'Bu doküman henüz onaylanmadı. Yorumunuzu gözden geçirme sırasında yazın.',
              409,
              'REPORT_NOT_APPROVED',
            );
          const actor = actorOf(fresh);
          if (!doc.ownerId)
            throw bad('Bu dokümanın etkin sahibi yok. Proje Yürütücüsüne başvurun.', 409, 'REPORT_NO_OWNER');
          if (doc.ownerId === actor)
            throw bad('Bu dokümanın sahibi sizsiniz. Düzeltmek için yeni sürüm açın.', 409, 'REPORT_OWN');
          let node = null;
          if (nodeId !== null) {
            node = await loadItem(tx, pid, 'documentNode', nodeId);
            if (node.documentId !== doc.id) throw bad('Bölüm bulunamadı.', 404, 'NODE_NOT_FOUND');
            await assertItemReadable(fresh, node, tx);
          }
          // Bildirimin metni proje geçmişinde herkese açık durmaz, yalnız özeti tutulur.
          const textHash = createHash('sha256').update(text).digest('hex');
          // Aynı bölüm için üst üste gönderilen aynı metin sahibine bir kez gider. Proje kilidi eş zamanlı istekleri sıralar.
          const recent = await tx.auditLog.findMany({
            where: {
              projectId: pid,
              entityId: doc.id,
              action: 'DOCUMENT_ERROR_REPORT',
              actor,
              createdAt: { gte: new Date(Date.now() - REPORT_REPEAT_MS) },
            },
            select: { newValue: true },
          });
          const section = node?.entityId ?? null;
          const repeated = recent.some((row) => {
            const sent = JSON.parse(row.newValue);
            return sent.textHash === textHash && sent.nodeId === section;
          });
          if (repeated) return;
          // Bölümün etiketi, bağlı maddenin derecesinden aşağı inmez (veritabanı tetikleyicisi).
          const clearanceLevel = Math.max(doc.clearanceLevel, node?.clearanceLevel ?? 1);
          const actorName = await authorNameOf(fresh, tx);
          const title = `${doc.code} · ${actorName} hata bildirdi`;
          const sent = await notify(tx, {
            type: 'document_error_reported',
            projectId: pid,
            recipients: [doc.ownerId],
            actorId: actor,
            actorName,
            item: { clearanceLevel, component: node?.component ?? null },
            title,
            body: text,
            mailLine: title,
            target: {
              page: 'document',
              projectId: pid,
              documentId: doc.id,
              ...(node ? { nodeId: node.entityId } : {}),
            },
          });
          // Üyeliği biten veya hesabı kapanan sahibe bildirim yazılmaz. "Gönderildi" demek yanlış olur.
          if (!sent.recipients.length)
            throw bad('Bu dokümanın etkin sahibi yok. Proje Yürütücüsüne başvurun.', 409, 'REPORT_NO_OWNER');
          await audit(tx, pid, {
            action: 'DOCUMENT_ERROR_REPORT',
            entityType: 'spec-document',
            entityId: doc.id,
            textId: doc.code,
            actor,
            clearanceLevel,
            newValue: auditValue({ nodeId: section, textHash }),
            message: `Dokümanda hata bildirildi: ${doc.code}.`,
          });
        }),
      );
      res.status(201).json({ ok: true });
    }),
  );

  r.delete(
    '/spec-documents/:docId',
    wrap(async (req, res) => {
      res.json(await moveToTrash(req, 'document'));
    }),
  );

  // ---- Dugumler --------------------------------------------------------------
  r.post(
    '/spec-documents/:docId/tad-categories',
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const result = await projectTx(pid, (tx) =>
        withDocumentWriter(tx, req, pid, async (_, fresh) => {
          const doc = await loadDocumentForWrite(pid, docId, fresh, tx);
          await assertDocumentEdit(fresh, pid, doc, { db: tx });
          await assertNarrativeEditable(tx, pid, doc);
          const { changeRequestBlockedIds } = await import('./changeRequests.js');
          if ((await changeRequestBlockedIds(tx, pid, 'document', [docId])).has(docId))
            throw bad(
              'İmzalı sürüme kategori eklemek için değişiklik talebi gerekiyor.',
              409,
              'CHANGE_REQUEST_REQUIRED',
            );
          await assertReviewReasonTx(tx, doc.id);
          const group = await createTadCategoryTx(tx, fresh, doc, { title: req.body?.title, append: true });
          if (group.nodeIds.length && (await tx.documentNode.count({ where: { documentId: doc.id } })) > DOC_NODE_MAX)
            throw outlineLimit();
          return group;
        }),
      );
      res.status(201).json(result);
    }),
  );
  r.post(
    '/spec-documents/:docId/nodes',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const doc = await loadDocumentForWrite(pid, req.params.docId, req);
      const kind = b.kind;
      if (!NODE_KINDS.includes(kind)) throw bad(`kind ${NODE_KINDS.join(' | ')} olmalı.`, 400, 'INVALID_KIND');
      await assertDocumentEdit(req, pid, doc);
      if (b.tdk28Group !== undefined && (kind !== 'requirement' || b.requirementId))
        throw bad('Grup yalnızca yeni gereksinim için seçilebilir.', 400, 'TDK28_INVALID');
      // Belge hakki (duzenleyen / onaydaki onaylayan) rolde ekleme izni olmasa da yeni madde blogu ekler.
      const roleEdit = await hasPerm(req, 'manage_documents');
      if (!roleEdit) req.documentGrant = new Set(['add_requirement', 'add_test']);
      if (NARRATIVE_NODE_KINDS.includes(kind)) await assertNarrativeEditable(prisma, pid, doc);
      const docType = await prisma.documentType.findUnique({
        where: { projectId_key: { projectId: pid, key: doc.typeKey } },
      });
      assertNodeKindAllowed(docType, kind);
      const actor = actorOf(req);
      let reqSpec = null;
      let existingReq = null;
      let existingTest = null;
      let testSpec = null;
      if (kind === 'requirement') {
        if (b.requirementId) {
          existingReq = await prisma.requirement.findFirst({ where: { id: String(b.requirementId), projectId: pid } });
          if (!existingReq) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
          await assertPerm(req, 'read', componentKeyOf('requirement', existingReq.type));
          await assertMayAdoptItems(req, 'requirement', [existingReq.type], roleEdit);
          assertItemTypeAllowed(docType, 'requirement', existingReq.type);
        } else {
          reqSpec = await prepareNewRequirement(req, pid, doc, docType, b.requirement);
          assertItemTypeAllowed(docType, 'requirement', reqSpec.type);
        }
      } else if (kind === 'testItem') {
        if (b.testCaseId) {
          existingTest = await prisma.testCase.findFirst({ where: { id: String(b.testCaseId), projectId: pid } });
          if (!existingTest) throw bad('Test bulunamadı.', 404, 'NOT_FOUND');
          await assertPerm(req, 'read', componentKeyOf('testcase', existingTest.type));
          await assertMayAdoptItems(req, 'testcase', [existingTest.type], roleEdit);
          assertItemTypeAllowed(docType, 'test', existingTest.type);
        } else if (b.testCase && typeof b.testCase === 'object') {
          // 2b-2: belgede YENI test — POST /testcases ile ayni kurallar (izin add_test, tip,
          // gizlilik, oznitelik, adimlar); kod IdCounter ile atanir; test + dugum tek transaction.
          // V6 (S9): modelde gecerli ama belge tipinin listesinde olmayan tip 409; modelde olmayan
          // tip bugunku gibi prepareNewTestCase'te 400 INVALID_TYPE.
          const testType = b.testCase.type || docType?.testTypes?.[0];
          if (currentModel().isCreatableType('test', testType)) assertItemTypeAllowed(docType, 'test', testType);
          testSpec = await prepareNewTestCase(req, pid, docType, b.testCase);
        } else throw bad('testItem için testCaseId ya da testCase zorunlu.', 400, 'INVALID_FIELD');
      } else if (kind === 'heading') {
        if (typeof b.heading !== 'string' || !b.heading.trim())
          throw bad('Başlık metni (heading) zorunludur.', 400, 'INVALID_FIELD');
        if (b.heading.length > 500)
          throw bad('Başlık metni (heading) en fazla 500 karakter olabilir.', 400, 'INVALID_FIELD');
      } else if (b.body != null && typeof b.body !== 'string') throw bad('body metin olmalı.', 400, 'INVALID_FIELD');
      const author = reqSpec || testSpec ? await authorNameOf(req) : null;
      const project = reqSpec ? await prisma.project.findUnique({ where: { id: pid } }) : null;
      const nodeBody =
        ['text', 'clause'].includes(kind) && b.body != null
          ? await prepareRichText(prisma, pid, cleanBody(b.body), { clearanceLevel: doc.clearanceLevel ?? 1 })
          : null;
      const node = await projectTx(pid, async (tx) => {
        await loadDocumentForWrite(pid, doc.id, req, tx);
        const parentId =
          kind === 'testItem'
            ? await tadParentTx(tx, req, doc, b.parentNodeId || null, { create: true })
            : b.parentNodeId || null;
        const parent = await assertParent(tx, doc, parentId, kind);
        const sortKey = await keyFor(tx, doc.id, parent?.id ?? null, b);
        let created = null;
        // Tekillik gizlilikten bagimsiz denetlenir (ham SQL yalniz varlik sorar).
        if (existingReq) {
          const raw =
            await tx.$queryRaw`SELECT 1 FROM "DocumentNode" WHERE "requirementId" = ${existingReq.id} LIMIT 1`;
          if (raw.length) throw await placedError(tx, 'requirementId', existingReq.id);
        }
        if (existingTest) {
          const raw = await tx.$queryRaw`SELECT 1 FROM "DocumentNode" WHERE "testCaseId" = ${existingTest.id} LIMIT 1`;
          if (raw.length) throw await placedError(tx, 'testCaseId', existingTest.id);
        }
        await assertReviewReasonTx(tx, doc.id);
        let createdTest = null;
        if (testSpec) {
          createdTest = await createTestCaseTx(tx, pid, {
            ...testSpec,
            textId: (await nextTadId(tx, doc, parent?.id)) ?? (await nextTdk28Ids(tx, pid, doc, { test: true }))?.[0],
            author,
            actor,
            message: `Yeni test senaryosu: "${labelOf(testSpec)}" (${testSpec.type}) — doküman ${doc.code}.`,
          });
        }
        const insertNode = (requirementId) =>
          tx.documentNode.create({
            data: {
              projectId: pid,
              documentId: doc.id,
              parentNodeId: parent?.id ?? null,
              sortKey,
              kind,
              requirementId,
              testCaseId: existingTest?.id ?? createdTest?.id ?? null,
              heading: kind === 'heading' ? b.heading.trim() : null,
              body: nodeBody,
              clauseNo: optString(b.clauseNo, 'clauseNo', 60) ?? null,
              createdBy: actor,
            },
          });
        let n;
        if (reqSpec) {
          if (reqSpec.parent) {
            await withDocxWriteScope(tx, req, pid, async (fresh) => {
              const p = await tx.requirement.findFirst({ where: { projectId: pid, id: reqSpec.parent.id } });
              if (!p) throw bad('Üst gereksinim bulunamadı.', 404, 'NOT_FOUND');
              await assertPerm(fresh, 'read', componentKeyOf('requirement', p.type));
              await assertPerm(fresh, 'link_satisfies', componentKeyOf('requirement', reqSpec.type));
              if (p.locked && !isProjectLead(fresh)) throw bad('Üst gereksinim kilitli.', 403, 'LOCKED_PARENT');
              if (!validateParentType(reqSpec, p).ok) throw bad('Geçersiz üst gereksinim.', 400, 'INVALID_PARENT_TYPE');
              reqSpec.parent = p;
            });
          }
          created = await createRequirementTx(
            tx,
            pid,
            project,
            {
              ...reqSpec,
              textId: (await documentRequirementIds(tx, pid, doc, docType, 1, b.tdk28Group))[0],
              author,
              actor,
              message: `Yeni gereksinim: "${labelOf(reqSpec)}" (${reqSpec.type}) — doküman ${doc.code}.`,
            },
            async (row) => {
              n = await insertNode(row.id);
            },
          );
        } else n = await insertNode(existingReq?.id ?? null);
        const item = created || existingReq || existingTest || createdTest;
        await audit(tx, pid, {
          action: 'NODE_ADD',
          entityType: 'document-node',
          entityId: n.id,
          textId: item?.text_id ?? doc.code,
          actor,
          message: `Dokümana eklendi (${doc.code}): ${nodePhrase(n, item, doc.clearanceLevel)}.`,
        });
        // Belge haritasi: belgeye yeni tipte madde girmis olabilir; belge baglarinin madde kurallari.
        if (n.requirementId || n.testCaseId) await ensureRulesAfterPlacementTx(tx, req, pid, doc.id);
        if (createdTest)
          await syncTadLinksTx(tx, req, pid, {
            testCaseId: createdTest.id,
            tadLinks: b.testCase.tadLinks,
            attributes: createdTest.attributes,
          });
        return n;
      });
      res.status(201).json(await nodeResponse(req, doc, node.id));
    }),
  );

  // Belgesiz gereksinimleri ya da testleri toplu yerlestir (sirasiyla, verilen konumdan sonra).
  r.post(
    '/spec-documents/:docId/place',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const doc = await loadDocumentForWrite(pid, req.params.docId, req);
      await assertDocumentEdit(req, pid, doc);
      if (b.requirementIds !== undefined && b.testCaseIds !== undefined)
        throw bad('requirementIds ve testCaseIds birlikte verilemez.', 400, 'INVALID_FIELD');
      const spec = PLACE_KINDS[b.testCaseIds === undefined ? 'requirement' : 'testcase'];
      const ids = b[spec.idsKey];
      if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every((x) => typeof x === 'string'))
        throw bad(`${spec.idsKey} 1-1000 kimlikten oluşmalı.`, 400, 'INVALID_FIELD');
      const rows = await prisma[spec.model].findMany({ where: { projectId: pid, id: { in: ids } } });
      if (rows.length !== new Set(ids).size) throw bad(spec.missing, 404, 'NOT_FOUND');
      const rowTypes = [...new Set(rows.map((r) => r.type))];
      for (const t of rowTypes) await assertPerm(req, 'read', componentKeyOf(spec.model.toLowerCase(), t));
      await assertMayAdoptItems(req, spec.model.toLowerCase(), rowTypes, await hasPerm(req, 'manage_documents'));
      // Belge tipinin ekleme kurallari testlerde uygulanir; gereksinim yerlestirme kurali degismez.
      if (spec.nodeKind === 'testItem') {
        const docType = await prisma.documentType.findUnique({
          where: { projectId_key: { projectId: pid, key: doc.typeKey } },
        });
        assertNodeKindAllowed(docType, spec.nodeKind);
        for (const t of rowTypes) assertItemTypeAllowed(docType, 'test', t);
      }
      const byId = new Map(rows.map((r) => [r.id, r]));
      const out = await projectTx(pid, async (tx) => {
        await loadDocumentForWrite(pid, doc.id, req, tx);
        const parentId =
          spec.nodeKind === 'testItem'
            ? await tadParentTx(tx, req, doc, b.parentNodeId || null, { create: true })
            : b.parentNodeId || null;
        const parent = await assertParent(tx, doc, parentId, spec.nodeKind);
        // Tekillik gizlilikten bagimsiz denetlenir (ham SQL yalniz varlik sorar).
        const taken = await spec.taken(tx, ids);
        if (taken.length)
          throw bad(`${taken.length} ${spec.noun} zaten bir dokümanda.`, 409, 'ALREADY_PLACED', {
            [spec.idsKey]: taken.map((t) => t.id),
          });
        await assertReviewReasonTx(tx, doc.id);
        let key = await keyFor(tx, doc.id, parent?.id ?? null, b);
        const list = (await siblings(tx, doc.id, parent?.id ?? null)).map((s) => s.sortKey);
        const upper = list.find((k) => k > key) ?? null;
        const created = [];
        for (const id of [...new Set(ids)]) {
          const n = await tx.documentNode.create({
            data: {
              projectId: pid,
              documentId: doc.id,
              parentNodeId: parent?.id ?? null,
              sortKey: key,
              kind: spec.nodeKind,
              [spec.field]: id,
              createdBy: actorOf(req),
            },
          });
          created.push({ nodeId: n.id, [spec.field]: id });
          key = upper ? keyBetween(key, upper) : keyAfter(key);
        }
        await audit(tx, pid, {
          action: 'NODE_PLACE',
          entityType: 'spec-document',
          entityId: doc.id,
          textId: doc.code,
          actor: actorOf(req),
          newValue: auditValue(created.map((c) => byId.get(c[spec.field])?.text_id)),
          message: `${created.length} ${spec.noun} dokümana yerleştirildi (${doc.code}).`,
        });
        await ensureRulesAfterPlacementTx(tx, req, pid, doc.id);
        return created;
      });
      res.status(201).json({ placed: out.length, nodes: out });
    }),
  );

  r.patch(
    '/spec-documents/:docId/nodes/:nodeId',
    wrap(async (req, res) => {
      const doc = await loadDocumentForWrite(req.params.pid, req.params.docId, req);
      const { row } = await updateDocumentNode(req, req.params.pid, req.params.nodeId, req.body || {}, {
        documentId: doc.id,
      });
      res.json(await nodeResponse(req, doc, row.id));
    }),
  );

  const moveNode = async (req, res, compute) => {
    const pid = req.params.pid;
    const doc = await loadDocumentForWrite(pid, req.params.docId, req);
    await assertDocumentEdit(req, pid, doc);
    const moved = await projectTx(pid, async (tx) => {
      await loadDocumentForWrite(pid, doc.id, req, tx);
      const n = await loadNode(tx, doc.id, req.params.nodeId);
      // Onayli belgede anlati dugumunun yeri (yapi) degismez; gereksinim / test bloklari madde kilitlerine tabi.
      if (NARRATIVE_NODE_KINDS.includes(n.kind)) await assertNarrativeEditable(tx, pid, doc);
      const target = await compute(tx, doc, n);
      if (n.attributes?.tadCategory)
        throw bad(
          'Hazırlık ve test kategorileri birlikte sıralanır. Kategorinin içindeki testleri taşıyabilirsiniz.',
          409,
          'TAD_CATEGORY',
        );
      if (n.kind === 'testItem') {
        const id = await tadParentTx(tx, req, doc, target.parentNodeId ?? null);
        if (id !== (target.parentNodeId ?? null)) throw bad('Testi bir kategoriye taşıyın.', 409, 'TAD_CATEGORY');
      }
      const parent = await assertParent(tx, doc, target.parentNodeId ?? null, n.kind, n.id);
      const sortKey = await keyFor(tx, doc.id, parent?.id ?? null, target.place || {}, n.id);
      await assertReviewReasonTx(tx, doc.id);
      const u = await tx.documentNode.update({
        where: { id: n.id },
        data: { parentNodeId: parent?.id ?? null, sortKey },
      });
      await audit(tx, pid, {
        action: 'NODE_MOVE',
        entityType: 'document-node',
        entityId: n.id,
        textId: doc.code,
        actor: actorOf(req),
        field: 'parentNodeId,sortKey',
        oldValue: JSON.stringify({ parentNodeId: n.parentNodeId, sortKey: n.sortKey }),
        newValue: JSON.stringify({ parentNodeId: u.parentNodeId, sortKey: u.sortKey }),
        message: `${startUpper(nodePhrase(n, await phraseItemTx(tx, n), doc.clearanceLevel))}, ${doc.code} dokümanında taşındı.`,
      });
      return u;
    });
    res.json(await nodeResponse(req, doc, moved.id));
  };

  r.post(
    '/spec-documents/:docId/nodes/:nodeId/move',
    wrap((req, res) =>
      moveNode(req, res, async (_tx, _doc, n) => {
        const b = req.body || {};
        const parentNodeId = b.parentNodeId === undefined ? n.parentNodeId : b.parentNodeId || null;
        return {
          op: 'move',
          parentNodeId,
          place: { afterNodeId: b.afterNodeId, beforeNodeId: b.beforeNodeId, position: b.position },
        };
      }),
    ),
  );
  r.post(
    '/spec-documents/:docId/nodes/:nodeId/indent',
    wrap((req, res) =>
      moveNode(req, res, async (tx, doc, n) => {
        const list = await siblings(tx, doc.id, n.parentNodeId);
        const i = list.findIndex((s) => s.id === n.id);
        if (i <= 0)
          throw bad('İlk düğüm, önünde aynı düzeyde bir düğüm olmadığı için içeri alınamaz.', 400, 'CANNOT_INDENT');
        return { op: 'indent', parentNodeId: list[i - 1].id, place: { position: 'last' } };
      }),
    ),
  );
  r.post(
    '/spec-documents/:docId/nodes/:nodeId/outdent',
    wrap((req, res) =>
      moveNode(req, res, async (tx, doc, n) => {
        if (!n.parentNodeId) throw bad('Kök düzeyindeki düğüm dışarı alınamaz.', 400, 'CANNOT_OUTDENT');
        const parent = await loadNode(tx, doc.id, n.parentNodeId);
        return { op: 'outdent', parentNodeId: parent.parentNodeId, place: { afterNodeId: parent.id } };
      }),
    ),
  );

  // Belge değişse de düğüm kimliği ve metin sürümü, yorumların ve alıntıların dayanağıdır.
  r.post(
    '/spec-documents/:docId/nodes/:nodeId/transfer',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const doc = await loadDocumentForWrite(pid, req.params.docId, req);
      const target = await loadDocumentForWrite(pid, b.targetDocumentId, req);
      await assertDocumentEdit(req, pid, doc);
      await assertDocumentEdit(req, pid, target);
      if (target.id === doc.id)
        throw bad('Aynı doküman içindeki taşıma için move işlemini kullanın.', 400, 'SAME_DOCUMENT');
      // Tur 3 (8): blogu belgeden cikarmak (aktarma) yonetici olmayan icin silme onerisi gibi izlenemez;
      // tamamlanmamis belgede yalniz belge yoneticisi aktarir.
      if (!isDocumentManager(req, doc) && !isDocumentCompleted(doc))
        throw bad(
          'İçeriği başka bir dokümana yalnızca doküman sahibi, Proje Yürütücüsü, Teknik Yürütücü ve Yönetici aktarabilir. Kaldırılmasını önerebilirsiniz.',
          403,
          'DOCUMENT_MANAGER_REQUIRED',
        );
      // Tur 3 (1): hedefe rol izniyle degil yalniz belge hakkiyla giriliyorsa maddede yazma izni gerekir.
      {
        const n0 = await loadNode(prisma, doc.id, req.params.nodeId);
        const roleEdit = await hasPerm(req, 'manage_documents');
        if (n0.requirementId) {
          const it = await prisma.requirement.findFirst({ where: { id: n0.requirementId }, select: { type: true } });
          if (it) await assertMayAdoptItems(req, 'requirement', [it.type], roleEdit);
        } else if (n0.testCaseId) {
          const it = await prisma.testCase.findFirst({ where: { id: n0.testCaseId }, select: { type: true } });
          if (it) await assertMayAdoptItems(req, 'testcase', [it.type], roleEdit);
        }
      }
      const out = await projectTx(pid, async (tx) => {
        await loadDocumentForWrite(pid, doc.id, req, tx);
        await loadDocumentForWrite(pid, target.id, req, tx);
        const n = await loadNode(tx, doc.id, req.params.nodeId);
        if (!['requirement', 'testItem', 'clause'].includes(n.kind))
          throw bad(
            'Dokümanlar arasında yalnızca gereksinimler, test maddeleri ve kaynak maddeler taşınabilir.',
            400,
            'INVALID_KIND',
          );
        if (await tx.documentNode.count({ where: { parentNodeId: n.id } }))
          throw bad('Bir düğümü taşımadan önce alt düğümlerini taşıyın.', 409, 'NODE_HAS_CHILDREN');
        // Kaynak madde (clause) anlatidir: onayli belgeden cikamaz, onayli belgeye giremez.
        if (NARRATIVE_NODE_KINDS.includes(n.kind)) {
          await assertNarrativeEditable(tx, pid, doc);
          await assertNarrativeEditable(tx, pid, target);
        }
        await assertNodesFree(tx, [n], req.auth.userId);
        await assertMayUnlistTx(tx, doc.id, { nodeIds: [n.id], actor: actorOf(req), lead: isProjectLead(req) });
        const parentId =
          n.kind === 'testItem'
            ? await tadParentTx(tx, req, target, b.parentNodeId || null, { create: true })
            : b.parentNodeId || null;
        const parent = await assertParent(tx, target, parentId, n.kind);
        await assertReviewReasonTx(tx, doc.id);
        await assertReviewReasonTx(tx, target.id);
        const sortKey = await keyFor(tx, target.id, parent?.id ?? null, b);
        const fresh = await tx.documentNode.update({
          where: { id: n.id, projectId: pid, documentId: doc.id },
          data: {
            documentId: target.id,
            parentNodeId: parent?.id ?? null,
            sortKey,
            // UPDATE OF clearanceLevel tetikleyicileri gerekirse yorumları da yükseltir.
            clearanceLevel: n.clearanceLevel,
          },
        });
        const item = n.requirementId
          ? await tx.requirement.findFirst({ where: { id: n.requirementId }, select: { text_id: true } })
          : n.testCaseId
            ? await tx.testCase.findFirst({ where: { id: n.testCaseId }, select: { text_id: true } })
            : null;
        await audit(tx, pid, {
          action: 'NODE_TRANSFER',
          entityType: n.requirementId ? 'requirement' : n.testCaseId ? 'testcase' : 'document-node',
          entityId: n.requirementId || n.testCaseId || fresh.id,
          textId: item?.text_id ?? null,
          actor: actorOf(req),
          reason: typeof b.reason === 'string' ? b.reason.slice(0, 500) : null,
          field: 'document',
          oldValue: doc.code,
          newValue: target.code,
          message: `Öğe dokümanlar arasında taşındı: ${item?.text_id ?? n.clauseNo ?? 'kaynak madde'} ${doc.code} -> ${target.code}.`,
        });
        if (fresh.requirementId || fresh.testCaseId) await ensureRulesAfterPlacementTx(tx, req, pid, target.id);
        return fresh;
      });
      // Onay listesi olan belgeler arasinda tasinan maddenin onay durumu hemen hesaplanir.
      if (doc.approverIds?.length || target.approverIds?.length) await recomputeProjectApprovals(prisma, pid);
      res.json(await nodeResponse(req, target, out.id));
    }),
  );

  // Kaynak maddeyi (clause) musteri gereksinimine donustur.
  r.post(
    '/spec-documents/:docId/nodes/:nodeId/promote',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const doc = await loadDocumentForWrite(pid, req.params.docId, req);
      await assertDocumentEdit(req, pid, doc);
      if (!(await hasPerm(req, 'manage_documents'))) req.documentGrant = new Set(['add_requirement']);
      const docType = await prisma.documentType.findUnique({
        where: { projectId_key: { projectId: pid, key: doc.typeKey } },
      });
      const n0 = await loadNode(prisma, doc.id, req.params.nodeId);
      if (!['clause', 'text'].includes(n0.kind))
        throw bad('Yalnızca clause/text düğümü gereksinime dönüştürülür.', 400, 'INVALID_KIND');
      // Anlati dugumu kaybolur: onayli belgede once yeniden acma.
      await assertNarrativeEditable(prisma, pid, doc);
      const spec = await prepareNewRequirement(req, pid, doc, docType, {
        type: b.type || docType?.reqTypes?.[0] || currentModel().requirementTypes({ active: true })[0],
        title: b.title,
        description: n0.body || '',
        plannedVerificationMethod: b.plannedVerificationMethod,
      });
      if (!spec.description) throw bad('Boş düğüm gereksinime dönüştürülemez.', 400, 'INVALID_FIELD');
      const project = await prisma.project.findUnique({ where: { id: pid } });
      const author = await authorNameOf(req);
      const out = await projectTx(pid, async (tx) => {
        await loadDocumentForWrite(pid, doc.id, req, tx);
        const n = await loadNode(tx, doc.id, n0.id);
        await assertParent(tx, doc, n.parentNodeId, 'requirement', n.id);
        await assertEditable(tx, 'documentNode', n.id, req.auth.userId);
        await assertReviewReasonTx(tx, doc.id);
        // Donusturme bekleyen degisiklik olarak izlenmez (tur degisikligi geri yuklenemez); onaylar duser.
        await tx.$executeRaw`SELECT set_config('gitsis.pending_skip', 'on', true)`;
        const file = doc.sourceDocumentId
          ? await tx.projectDocument.findFirst({
              where: { id: doc.sourceDocumentId },
              select: { id: true, fileName: true, extractedText: true },
            })
          : null;
        const source = file
          ? {
              sourceDocumentId: file.id,
              sourceDocumentName: file.fileName,
              sourceStart: n.sourceStart,
              sourceEnd: n.sourceEnd,
              sourceQuote:
                n.sourceStart != null && n.sourceEnd != null && file.extractedText
                  ? file.extractedText.slice(n.sourceStart, n.sourceEnd).trim().slice(0, 5000)
                  : null,
            }
          : {};
        const attributes = { ...(spec.attributes || {}), ...(n.clauseNo ? { clause_no: n.clauseNo } : {}) };
        const created = await createRequirementTx(
          tx,
          pid,
          project,
          {
            ...spec,
            textId: (await documentRequirementIds(tx, pid, doc, docType, 1, b.tdk28Group))[0],
            attributes,
            source,
            author,
            actor: actorOf(req),
            message: `Kaynak madde gereksinime dönüştürüldü (${doc.code}${n.clauseNo ? ` §${n.clauseNo}` : ''}).`,
          },
          (row) =>
            tx.documentNode.update({
              where: { id: n.id },
              data: { kind: 'requirement', requirementId: row.id, body: null, version: { increment: 1 } },
            }),
        );
        await audit(tx, pid, {
          action: 'NODE_PROMOTE',
          entityType: 'document-node',
          entityId: n.id,
          textId: created.text_id,
          actor: actorOf(req),
          message: `Kaynak madde gereksinim oldu: ${created.text_id} (${doc.code}).`,
        });
        return n.id;
      });
      res.json(await nodeResponse(req, doc, out));
    }),
  );

  // Gereksinim dugumunu geri cevir: to = 'text' (bilgi) | 'heading' (baslik) | 'purge' (madde cop kutusuna gider,
  // yerlesimi durur, geri yuklenince ayni yere doner).
  // Gereksinim cop kutusuna gider (baglari kalkar); onayli / kilitli / alt maddesi olan / alt blogu olan reddedilir.
  r.post(
    '/spec-documents/:docId/nodes/:nodeId/convert',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const to = b.to;
      if (!['text', 'heading', 'purge'].includes(to))
        throw bad('to text | heading | purge olmalı.', 400, 'INVALID_FIELD');
      const doc = await loadDocumentForWrite(pid, req.params.docId, req);
      await assertDocumentEdit(req, pid, doc);
      const onlyUnused = to === 'purge' && b.onlyUnused === true;
      const n0 = await loadNode(prisma, doc.id, req.params.nodeId);
      if (n0.kind !== 'requirement' || !n0.requirementId)
        throw bad('Yalnızca gereksinim dönüştürülür.', 400, 'INVALID_KIND');
      // Metin / baslik olarak donusturme yeni anlati dugumu yaratir (purge: madde kilitlerine tabi).
      if (to !== 'purge') await assertNarrativeEditable(prisma, pid, doc);
      const row0 = await prisma.requirement.findFirst({
        where: { id: n0.requirementId, projectId: pid, deletedAt: null },
      });
      if (!row0) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
      await assertPerm(req, 'delete', componentKeyOf('requirement', row0.type));
      const out = await projectTx(pid, async (tx) => {
        await loadDocumentForWrite(pid, doc.id, req, tx);
        const n = await loadNode(tx, doc.id, n0.id);
        await assertEditable(tx, 'documentNode', n.id, req.auth.userId);
        const row = await tx.requirement.findFirst({ where: { id: n.requirementId, projectId: pid, deletedAt: null } });
        if (!row) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
        if (row.locked) throw bad('Bu gereksinim onaylandı ve kilitli. Dönüştürülemez.', 403, 'APPROVAL_LOCKED');
        await assertEditable(tx, 'requirement', row.id, req.auth.userId);
        if ((req.auth?.clearanceLevel ?? 1) < Math.max(n.clearanceLevel, row.clearanceLevel))
          throw bad('Bu içeriğe erişiminiz yok.', 403, 'HIDDEN_NODES');
        if (onlyUnused && !(await unusedRequirementTx(tx, pid, n, row, actorOf(req))))
          throw bad('Bölüm bu arada değişti.', 409, 'NODE_NOT_UNUSED');
        const kids = await tx.documentNode.count({ where: { parentNodeId: n.id } });
        if (kids) throw bad('Önce altındaki içerikleri taşıyın ya da kaldırın.', 409, 'NODE_HAS_CHILDREN');
        const reqKids = await tx.requirement.count({ where: { projectId: pid, parentId: row.id, deletedAt: null } });
        if (reqKids)
          throw bad('Bu gereksinimin alt gereksinimleri var. Önce onları taşıyın ya da silin.', 409, 'HAS_CHILDREN');
        const plain = (h) =>
          String(h || '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const headingText = (row.title || plain(row.description)).slice(0, 500);
        if (to === 'heading' && !headingText) throw bad('Boş gereksinim başlığa dönüştürülemez.', 400, 'INVALID_FIELD');
        const reason =
          scopeReason() ??
          requireReason(req, {
            label: to === 'purge' ? 'Silme gerekçesi' : 'Dönüştürme gerekçesi',
            required: to === 'purge' && (await removalReasonRequiredTx(tx, doc.id, req.auth.userId)),
          });
        if (to === 'purge') {
          // Tablodan silmeyle aynı yol: yerleşim durur, madde çöp kutusundan aynı yere döner.
          await softDeleteTx(tx, pid, 'requirement', [row], {
            reason,
            actor: actorOf(req),
            documentGate: { userId: req.auth.userId },
            messageOf: () => `${row.text_id} çöp kutusuna taşındı (${doc.code}).`,
          });
          return n.id;
        }
        await assertReviewReasonTx(tx, doc.id, reason);
        await tx.$executeRaw`SELECT set_config('gitsis.pending_skip', 'on', true)`;
        // Conversion detaches the placement before the soft-delete trigger can see it.
        await rememberRequirement(tx, row.id);
        if (to === 'heading') {
          await tx.documentNode.update({
            where: { id: n.id },
            data: { kind: 'heading', heading: headingText, requirementId: null, body: null, version: { increment: 1 } },
          });
        } else {
          const title = row.title && row.title !== plain(row.description) ? row.title : '';
          const body = `${title ? `<p><strong>${cleanRichText(title)}</strong></p>` : ''}${row.description || ''}`;
          await tx.documentNode.update({
            where: { id: n.id },
            data: { kind: 'text', requirementId: null, body, version: { increment: 1 } },
          });
        }
        const converted = `${row.text_id} ${to === 'heading' ? 'başlığa' : 'metne'} dönüştürüldü (${doc.code}).`;
        await softDeleteTx(tx, pid, 'requirement', [row], {
          reason,
          actor: actorOf(req),
          messageOf: () => converted,
        });
        await audit(tx, pid, {
          action: 'NODE_CONVERT',
          entityType: 'document-node',
          entityId: n.id,
          textId: row.text_id,
          actor: actorOf(req),
          reason,
          message: converted,
        });
        return n.id;
      });
      if (doc.approverIds?.length) await recomputeProjectApprovals(prisma, pid);
      if (to === 'purge') return res.json({ ok: true });
      res.json(await nodeResponse(req, doc, out));
    }),
  );

  r.delete(
    '/spec-documents/:docId/nodes/:nodeId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const doc = await loadDocumentForWrite(pid, req.params.docId, req);
      await assertDocumentEdit(req, pid, doc);
      const out = await projectTx(pid, async (tx) => {
        await loadDocumentForWrite(pid, doc.id, req, tx);
        const n = await loadNode(tx, doc.id, req.params.nodeId);
        // 07-belge-onayi 5.1: yonetici olmayanin silmesi "silinmesi onerildi" olur; blok kalir.
        if (!isDocumentManager(req, doc) && !isDocumentCompleted(doc)) {
          await assertEditable(tx, 'documentNode', n.id, req.auth.userId);
          // Vazgeçilen boş içerik öneriye dönüşmez. Yalnız kişinin kendi bekleyen eklemesi kaldırılır.
          if (
            req.body?.onlyUnused === true &&
            !(await tx.documentPendingChange.findFirst({
              where: { documentId: doc.id, nodeId: n.id, kind: 'added', status: 'pending' },
              select: { id: true },
            }))
          )
            throw bad('Bölüm bu arada değişti.', 409, 'NODE_NOT_UNUSED');
          await assertReviewReasonTx(tx, doc.id);
          const changeId = await proposeRemovalTx(tx, req, pid, doc, n);
          if (changeId) return { pending: true, changeId, removed: 0, unfiledItems: 0 };
        }
        return deleteNodeSubtreeTx(tx, req, pid, doc, n);
      });
      if (doc.approverIds?.length && out.unfiledItems) await recomputeProjectApprovals(prisma, pid);
      res.json({ ok: true, ...out });
    }),
  );

  return r;
}

/** Hiç yazılmamış yeni gereksinim: ilk sürüm, boş ad ve metin, ekleyen aynı kişi, başka hiçbir kayda bağlı değil. */
async function unusedRequirementTx(tx, pid, n, row, actor) {
  if (row.version !== 1 || n.version !== 1 || n.createdBy !== actor) return false;
  if ((row.title || '').trim() || !blankBody(row.description)) return false;
  // Ham SQL gizlilikten bağımsızdır, görünmeyen bir kayıt da silmeyi durdurur.
  const [used] = await tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM "DocumentNode" WHERE "parentNodeId" = ${n.id})
        OR EXISTS (SELECT 1 FROM "Requirement" WHERE "projectId" = ${pid} AND "parentId" = ${row.id})
        OR EXISTS (SELECT 1 FROM "TraceabilityLink"
                    WHERE "projectId" = ${pid} AND (${row.id} IN ("fromId", "toId")))
        OR EXISTS (SELECT 1 FROM "CommentThread" WHERE "projectId" = ${pid} AND "entityId" IN (${row.id}, ${n.id}))
        OR EXISTS (SELECT 1 FROM "Comment" WHERE "projectId" = ${pid} AND "entityId" IN (${row.id}, ${n.id}))
        OR EXISTS (SELECT 1 FROM "ChangeProposal" WHERE "projectId" = ${pid} AND "entityId" IN (${row.id}, ${n.id}))
        OR EXISTS (SELECT 1 FROM "Attachment" WHERE "projectId" = ${pid} AND "entityId" = ${row.id}) AS "used"`;
  return !used.used;
}

const EMPTY_HEADINGS = new Set(['Yeni bölüm', 'New section']);

/**
 * Blogu alt agaciyla siler (cagiranin transaction'inda). system: bekleyen degisiklik karari (kilit /
 * liste denetimleri belge yoneticisinin karari icin atlanir; gizlilik ve anlati kilidi kalir).
 */
export async function deleteNodeSubtreeTx(
  tx,
  req,
  pid,
  doc,
  n,
  { reason: givenReason, system = false, checkLocks = false } = {},
) {
  await assertQdmsEdit(tx, doc, req.auth?.userId);
  if (!system || checkLocks) await assertEditable(tx, 'documentNode', n.id, req.auth.userId);
  if (NARRATIVE_NODE_KINDS.includes(n.kind)) await assertNarrativeEditable(tx, pid, doc);
  const sub = await tx.$queryRaw`
    WITH RECURSIVE t AS (
      SELECT id, kind, heading, body, "clearanceLevel", "requirementId", "testCaseId", "parentNodeId", "sortKey",
             attributes->'tadCategory'->>'role' AS "categoryRole", 0 AS d
      FROM "DocumentNode" WHERE id = ${n.id}
      UNION ALL SELECT c.id, c.kind, c.heading, c.body, c."clearanceLevel", c."requirementId", c."testCaseId",
             c."parentNodeId", c."sortKey", c.attributes->'tadCategory'->>'role', t.d + 1
      FROM "DocumentNode" c JOIN t ON c."parentNodeId" = t.id WHERE t.d < 60)
    SELECT t.id, t.kind, t.heading, t.body, t."categoryRole",
           GREATEST(t."clearanceLevel", COALESCE(r."clearanceLevel", tc."clearanceLevel", 1))::int AS "clearanceLevel",
           t."requirementId", t."testCaseId", t."parentNodeId", COALESCE(r.type, tc.type) AS type,
           t."sortKey", COALESCE(r.text_id, tc.text_id) AS code, COALESCE(r.title, tc.title) AS title
      FROM t LEFT JOIN "Requirement" r ON r.id = t."requirementId" LEFT JOIN "TestCase" tc ON tc.id = t."testCaseId"`;
  const level = req.auth?.clearanceLevel ?? 1;
  // Okuyanin goremedigi turde madde varsa bolum cop kutusunda da gorunmez ve geri alinamaz (trashPlus.visible).
  const types = await readableTypes(req, tx);
  const hidden = (x) =>
    x.clearanceLevel > level ||
    (x.requirementId && !types.req.includes(x.type)) ||
    (x.testCaseId && !types.test.includes(x.type));
  if (sub.some(hidden)) throw bad('Alt ağaçta erişemediğiniz düğümler var.', 403, 'HIDDEN_NODES');
  if (!system && sub.some((x) => x.categoryRole === 'prep' || x.categoryRole === 'cases'))
    throw bad('Birbirine bağlı test ve hazırlık başlıkları ayrı ayrı silinemez.', 409, 'TAD_CATEGORY');
  // Anlati olmayan dugumun alt agacindaki baslik / metin de onayli belgede silinmez.
  if (!NARRATIVE_NODE_KINDS.includes(n.kind) && sub.some((x) => NARRATIVE_NODE_KINDS.includes(x.kind)))
    await assertNarrativeEditable(tx, pid, doc);
  if (!system || checkLocks) await assertNodesFree(tx, sub, req.auth.userId);
  // Boş paragraf ile kişinin yeni ekleyip el sürmediği başlık ve kaynak madde içerik taşımaz.
  const untouched = n.version === 1 && n.createdBy === actorOf(req);
  const trivial =
    sub.length === 1 &&
    ((n.kind === 'text' && blankBody(n.body)) ||
      (n.kind === 'clause' && untouched && blankBody(n.body) && !n.clauseNo) ||
      (n.kind === 'heading' && untouched && EMPTY_HEADINGS.has(n.heading)));
  if (req.body?.onlyUnused === true && !trivial) throw bad('Bölüm bu arada değişti.', 409, 'NODE_NOT_UNUSED');
  // Gönderilmiş dokümanda boş içerik de gerekçe ister. Gönderilmemişse yalnız başkasının dokümanı ister.
  let reason = givenReason;
  if (givenReason === undefined || givenReason === null)
    reason =
      scopeReason() ??
      requireReason(req, {
        label: 'Kaldırma gerekçesi',
        required: trivial
          ? await documentSubmittedTx(tx, doc.id)
          : await removalReasonRequiredTx(tx, doc.id, req.auth?.userId),
      });
  else if (!system) await assertReviewReasonTx(tx, doc.id, givenReason);
  const items = sub.filter((x) => ['requirement', 'testItem'].includes(x.kind)).length;
  if (!system)
    await assertMayUnlistTx(tx, doc.id, {
      nodeIds: sub.map((x) => x.id),
      actor: actorOf(req),
      lead: isProjectLead(req),
    });
  const archiveId = trivial ? null : await archiveNodesTx(tx, req, pid, doc, n, sub, reason);
  await tx.documentNode.delete({ where: { id: n.id } });
  // 07-belge-onayi: degisiklik izleme kaldirilan blogu kimligi, yeri ve maddesiyle okur. Tur 3 (5): belgenin
  // seviyesini asan bloklarin ayrintisi belge satirinda yer almaz (documentRounds.writeRemovalAuditTx).
  await writeRemovalAuditTx(
    tx,
    pid,
    doc,
    sub.map((x) => ({
      id: x.id,
      kind: x.kind,
      heading: x.heading ? String(x.heading).slice(0, 200) : x.heading,
      body: x.body ? String(x.body).slice(0, 200) : x.body,
      parentNodeId: x.parentNodeId,
      sortKey: x.sortKey,
      requirementId: x.requirementId,
      testCaseId: x.testCaseId,
      code: x.code,
      title: x.title,
      clearanceLevel: x.clearanceLevel,
    })),
    {
      action: 'NODE_DELETE',
      actor: actorOf(req),
      reason,
      message: removalMessage(
        doc,
        n,
        sub.find((x) => x.id === n.id),
        sub.length,
        items,
      ),
    },
  );
  return { removed: sub.length, unfiledItems: items, ...(archiveId ? { archiveId } : {}) };
}

// Headings store literal text; text blocks store sanitized HTML. Only convert
// a single unformatted paragraph (or plain text) that fits the heading field.
async function narrativeKindData(tx, doc, n, kind) {
  if ((kind === 'text' && n.body) || (kind === 'heading' && n.heading))
    throw bad('Dönüşüm mevcut içeriğin üzerine yazamaz.', 400, 'INVALID_FIELD');
  await assertParent(tx, doc, n.parentNodeId, kind, n.id);
  if (kind === 'text') {
    // Check the whole outline, including children above the caller's clearance.
    const children = await tx.$queryRaw`SELECT 1 FROM "DocumentNode" WHERE "parentNodeId" = ${n.id} LIMIT 1`;
    if (children.length) throw bad('Önce altındaki içerikleri taşıyın ya da kaldırın.', 409, 'NODE_HAS_CHILDREN');
  }
  // A field proposal must remain rejectable, and a rejected move can restore
  // a former child even when the heading is currently empty.
  const pending = await tx.documentPendingChange.findFirst({
    where: {
      documentId: doc.id,
      status: 'pending',
      OR: [
        { nodeId: n.id },
        ...(kind === 'text' ? [{ kind: 'moved', basePosition: { path: ['parentNodeId'], equals: n.id } }] : []),
      ],
    },
    select: { id: true },
  });
  if (pending) throw bad('Türü değiştirmeden önce bekleyen değişiklikleri sonuçlandırın.', 409, 'PENDING_CHANGES');
  if (kind === 'text') {
    const literal = n.heading || '';
    const escaped = literal.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return { kind, heading: null, body: cleanBody(`<p>${escaped}</p>`) };
  }
  const html = n.body || '';
  const encoded = html.startsWith('<p>') && html.endsWith('</p>') ? html.slice(3, -4) : html;
  if (/[<>]/.test(encoded)) throw bad('Başlık için biçimlendirmesiz tek bir paragraf gerekir.', 400, 'INVALID_FIELD');
  const heading = decodeEntities(encoded);
  if (!heading.trim() || heading !== heading.trim() || heading.length > 500)
    throw bad('Başlık, başında ve sonunda boşluk olmayan 1-500 karakterlik metin olmalı.', 400, 'INVALID_FIELD');
  return { kind, heading, body: null };
}

/**
 * Faz 2 (IP-2.4): belge dugumu (baslik / metin / madde) guncellemesinin TEK yolu.
 * PATCH .../nodes/:nodeId ve degisiklik onerisinin kabulu (proposals.js) bu
 * fonksiyondan gecer (manage_documents, duzenleme kilidi, iyimser surum, denetim).
 * opts.tx verilirse cagiranin transaction'inda calisir.
 */
export async function updateDocumentNode(req, pid, nodeId, b, opts = {}) {
  const userId = req.auth.userId;
  const changeNote = optionalChangeNote(b);
  let changed = false;
  const run = async (tx) => {
    const n = await tx.documentNode.findFirst({
      where: { id: String(nodeId), projectId: pid, ...(opts.documentId ? { documentId: opts.documentId } : {}) },
    });
    if (!n) throw bad('Doküman düğümü bulunamadı.', 404, 'NODE_NOT_FOUND');
    const doc = await loadDocumentForWrite(pid, n.documentId, req, tx);
    await assertDocumentEdit(req, pid, doc, { db: tx });
    await assertEditable(tx, 'documentNode', n.id, userId);
    if (b.expectedVersion !== undefined && b.expectedVersion !== n.version)
      throw Object.assign(bad('Düğüm başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
        currentVersion: n.version,
      });
    const narrativeConversion =
      (n.kind === 'heading' && b.kind === 'text') || (n.kind === 'text' && b.kind === 'heading');
    if (narrativeConversion && n.attributes?.tadCategory)
      throw bad('Test kategorisi metne dönüştürülemez.', 409, 'TAD_CATEGORY');
    if (narrativeConversion && ['body', 'heading', 'clauseNo'].some((key) => b[key] !== undefined))
      throw bad('Blok türü içerikten ayrı değiştirilmelidir.', 400, 'INVALID_FIELD');
    const data = narrativeConversion ? await narrativeKindData(tx, doc, n, b.kind) : {};
    if (b.heading !== undefined) {
      if (n.kind !== 'heading')
        throw bad('heading alanı yalnızca başlık düğümünde değiştirilebilir.', 400, 'INVALID_FIELD');
      if (typeof b.heading !== 'string' || !b.heading.trim() || b.heading.length > 500)
        throw bad('heading 1-500 karakter olmalı.', 400, 'INVALID_FIELD');
      data.heading = b.heading.trim();
    }
    if (b.body !== undefined) {
      if (!['text', 'clause'].includes(n.kind))
        throw bad('body alanı yalnızca text ve clause düğümlerinde değiştirilebilir.', 400, 'INVALID_FIELD');
      if (b.body !== null && typeof b.body !== 'string') throw bad('body metin olmalı.', 400, 'INVALID_FIELD');
      data.body =
        b.body === null
          ? null
          : await prepareRichText(tx, pid, cleanBody(b.body), {
              previousHtml: n.body || '',
              clearanceLevel: n.clearanceLevel,
            });
    }
    if (b.clauseNo !== undefined) data.clauseNo = optString(b.clauseNo, 'clauseNo', 60);
    if (!narrativeConversion && b.kind !== undefined && b.kind !== n.kind) {
      const ok = (n.kind === 'clause' && b.kind === 'text') || (n.kind === 'text' && b.kind === 'clause');
      if (!ok) throw bad('Bu içerik türleri arasında doğrudan dönüşüm desteklenmiyor.', 400, 'INVALID_KIND');
      data.kind = b.kind;
    }
    if (!Object.keys(data).length) return n;
    // Asama 6 kalanlari: changeNoteRequired politikasi (baslik / govde icerik degisikligi).
    if (['heading', 'body'].some((k) => k in data && data[k] !== n[k]))
      await assertChangeNoteTx(tx, pid, 'documentNode', n.id, changeNote, opts);
    // Tür ve madde numarası proje politikasına girmez ama gönderilmiş dokümanda gerekçe ister.
    else if (['kind', 'clauseNo'].some((k) => k in data && (data[k] ?? null) !== (n[k] ?? null)))
      await assertReviewReasonTx(tx, doc.id, changeNote);
    // Faz 3 (IP-3.5): degisiklik talebi kapisi (changeRequestId / changeRequiresRequest).
    const { changeRequestGateTx, markTargetImplementedTx } = await import('./changeRequests.js');
    // Yalniz metin degisikligi hedefi tamamlar: tur donusumu, madde no, geri alma ve red tamamlamaz.
    const autoLink =
      opts.autoLink ??
      (!narrativeConversion &&
        ['heading', 'body'].some((k) => k in data && data[k] !== n[k]) &&
        !opts.versionSource &&
        opts.revertedFromVersion == null);
    const crGate = await changeRequestGateTx(tx, req, pid, 'documentNode', n.id, {
      changeRequestId: opts.changeRequestId ?? b.changeRequestId,
      extendScope: b.extendScope === true || opts.extendScope === true,
      autoLink,
    });
    await setVersionMeta(tx, {
      itemId: n.id,
      actor: actorOf(req),
      note: changeNote,
      proposalId: opts.proposalId ?? null,
      revertedFromVersion: opts.revertedFromVersion ?? null,
      source: versionSourceOf(opts),
      changeRequestId: crGate?.cr?.id ?? null,
    });
    // As with promote/convert, the version trigger invalidates approvals. The
    // three representation fields cannot be accepted or rejected independently.
    let previousSkip;
    if (narrativeConversion) {
      const [row] = await tx.$queryRaw`SELECT current_setting('gitsis.pending_skip', true) AS value`;
      previousSkip = row.value || '';
      await tx.$executeRaw`SELECT set_config('gitsis.pending_skip', 'on', true)`;
    }
    const u = await tx.documentNode.update({ where: { id: n.id }, data: { ...data, version: { increment: 1 } } });
    if (n.attributes?.tadCategory?.role === 'cases' && data.heading && data.heading !== n.heading) {
      const { number } = n.attributes.tadCategory;
      const headings = await tx.documentNode.findMany({
        where: {
          projectId: pid,
          documentId: doc.id,
          kind: 'heading',
          attributes: { path: ['tadCategory', 'number'], equals: number },
        },
        take: 3,
      });
      const pair = tadCategoryPairs(headings)?.get(number);
      if (pair?.cases.id !== n.id) throw bad('Test kategorisi ile hazırlık başlığı eşleşmiyor.', 409, 'TAD_CATEGORY');
      const other = pair.prep;
      // Follow a rename only while the preparation title still has its generated text.
      const suffix = [' için Hazırlıklar', ' – Hazırlıklar', ' – Preparations'].find(
        (s) => other?.heading === n.heading + s,
      );
      // Uretilen baslik, hazirlik basligini hedefleyen talebin istedigi degisiklik sayilmaz.
      if (suffix)
        await updateDocumentNode(
          req,
          pid,
          other.id,
          { heading: data.heading + suffix, changeNote, changeRequestId: b.changeRequestId },
          { tx, documentId: doc.id, autoLink: false },
        );
    }
    if (narrativeConversion) await tx.$executeRaw`SELECT set_config('gitsis.pending_skip', ${previousSkip}, true)`;
    await markTargetImplementedTx(tx, req, crGate, { version: u.version });
    changed = true;
    const changedKeys = Object.keys(data);
    const changed_ = changedKeys;
    await audit(tx, pid, {
      action: 'NODE_UPDATE',
      entityType: 'document-node',
      entityId: n.id,
      textId: doc.code,
      actor: actorOf(req),
      field: changed_.join(','),
      oldValue: auditValue(Object.fromEntries(changed_.map((k) => [k, n[k]]))),
      newValue: auditValue(Object.fromEntries(changed_.map((k) => [k, u[k]]))),
      message: `${doc.code} dokümanında ${nodePhrase(u, null, doc.clearanceLevel)} değiştirildi.${opts.proposalLabel ? ` (${opts.proposalLabel})` : ''}`,
      ...(changeNote ? { reason: changeNote } : {}),
    });
    // Faz 2: baska yoldan degisen alanin acik onerileri gecersizlesir; izleyenlere bildirim.
    await afterItemChangeTx(tx, req, pid, 'documentNode', u, {
      contentChanged: ['heading', 'body'].some((k) => changedKeys.includes(k)),
      fields: changedKeys,
      opts,
    });
    if (b.releaseLock === true) await releaseEditLock(tx, 'documentNode', n.id, userId);
    return u;
  };
  const row = opts.tx ? await run(opts.tx) : await projectTx(pid, run);
  return { row, changed, contentChanged: changed, post: async () => {} };
}
registerItemUpdater('documentNode', updateDocumentNode);

/** Tek dugumun guncel okuma sekli (belge agacindaki numarasiyla). */
async function nodeResponse(req, doc, nodeId) {
  const nodes = buildOutline(await loadDocumentNodes(req, doc.id));
  const n = nodes.find((x) => x.id === nodeId);
  if (!n) return { id: nodeId, documentId: doc.id };
  const locks = await locksFor(req.params.pid, [n]);
  return nodeView(n, locks);
}
