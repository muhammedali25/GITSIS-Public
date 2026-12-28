// ============================================================================
//  specDocumentsService.js — Aşama 1 belge zinciri: belge kabı, şartname görünümü,
//  düğüm işlemleri, madde düzenleme kilidi, türetme, kapsama, belge çıktısı.
//  Sözleşme: denetim/yol-haritasi/06-asama1-api-sozlesmesi.md (§1–§6, §8, §11).
//  Tüm çağrılar apiClient üzerindedir (JWT + yenileme); bu dosya dataService'e
//  eklenmez (dosya sahipliği). Hata gövdesi `err.data` içindedir (örn. holder).
// ============================================================================
import * as api from './apiClient.js'
import { cachedRead } from '../utils/readCache.js'
import { readSession } from './sessionStore.js'
import { PLANNED_METHOD_KEYS } from '../utils/plannedMethods.js'
import { getModel } from '../utils/dataModelStore.js'

const base = (pid) => `/projects/${pid}`

// --- Sabitler ---------------------------------------------------------------
export const NODE_KINDS = ['heading', 'requirement', 'text', 'testItem', 'clause']
export const DOCUMENT_STATUSES = ['draft', 'in_review', 'approved', 'obsolete']
// Planlanan doğrulama yöntemi anahtarları tek kaynaktan gelir (kanonik sıra: T, D, A, C, I).
export { PLANNED_METHOD_KEYS }
/**
 * Belge rolü -> zincirdeki sıra (soldan sağa: kaynak -> türetilen). V6: türetme hedefleri artık
 * bunu KULLANMAZ (documentModel.derivationTargets: alt belge bağı + veri modeli + V düzeyi);
 * yalnız belge zinciri şeridi (DocumentChainStrip, S15'te kalkar) okur.
 */
export const ROLE_RANK = {
  customer: 0,
  system: 1,
  subsystem: 2,
  'software-high': 3,
  'software-low': 4,
  'test-plan': 5,
  'test-description': 6,
  report: 7,
  generic: 8,
}
export const LOCK_REFRESH_MS = 60 * 1000
export const LOCK_POLL_MS = 5 * 1000
// Açık belgenin değişiklik özeti bu aralıkla yoklanır (önbelleğe alınmaz).
export const REVISION_POLL_MS = 5 * 1000

// --- Belge tipleri ----------------------------------------------------------
export const listDocumentTypes = (pid) => api.get(`${base(pid)}/document-types`)

// --- Belgeler ---------------------------------------------------------------
// Açılışta kabuk, V diyagramı ve belge sayfası aynı listeyi ister: kısa ömürlü paylaşılan okuma.
export const listSpecDocuments = (pid, params) =>
  cachedRead(`${base(pid)}/spec-documents`, params, () =>
    api.get(`${base(pid)}/spec-documents`, params),
  )
export const createSpecDocument = (pid, body) => api.post(`${base(pid)}/spec-documents`, body)
export function createFreeOfficeDocument(pid, body, file) {
  const form = new FormData()
  form.append('metadata', JSON.stringify(body))
  form.append('file', file)
  return api.upload(`${base(pid)}/spec-documents`, form, { timeout: 90000 })
}
export const createFreeWordDocument = createFreeOfficeDocument
export const getSpecDocument = (pid, docId) =>
  api.get(`${base(pid)}/spec-documents/${encodeURIComponent(docId)}`)
export const getDocumentRevision = (pid, docId) =>
  api.get(`${base(pid)}/spec-documents/${encodeURIComponent(docId)}/revision`)
export const patchSpecDocument = (pid, docId, body) =>
  api.patch(`${base(pid)}/spec-documents/${encodeURIComponent(docId)}`, body)
export const deleteSpecDocument = (pid, docId, reason) =>
  api.del(`${base(pid)}/spec-documents/${encodeURIComponent(docId)}`, { reason })
export const listUnfiled = (pid, params) => api.get(`${base(pid)}/spec-documents/unfiled`, params)
export const placeRequirements = (pid, docId, body) =>
  api.post(`${base(pid)}/spec-documents/${encodeURIComponent(docId)}/place`, body)

// --- Düğümler ---------------------------------------------------------------
const nodesPath = (pid, docId) => `${base(pid)}/spec-documents/${encodeURIComponent(docId)}/nodes`
export const createNode = (pid, docId, body, ...config) =>
  api.post(nodesPath(pid, docId), body, ...config)
export const createTadCategory = (pid, docId, body) =>
  api.post(`${base(pid)}/spec-documents/${encodeURIComponent(docId)}/tad-categories`, body)
/** Gerekçeyi çağıran toplar (writingService `ownNote`). */
export const patchNode = (pid, docId, nodeId, body) =>
  api.patch(`${nodesPath(pid, docId)}/${encodeURIComponent(nodeId)}`, body, { ownNote: true })
export const moveNode = (pid, docId, nodeId, body, ...config) =>
  api.post(`${nodesPath(pid, docId)}/${encodeURIComponent(nodeId)}/move`, body || {}, ...config)
/** Geri alma nedenini istekle gönderir. Gönderilmiş dokümanda ikinci kez sorulmaz. */
export const withNote = (note) => ({ headers: { 'X-Change-Note': encodeURIComponent(note) } })
export const indentNode = (pid, docId, nodeId) =>
  api.post(`${nodesPath(pid, docId)}/${encodeURIComponent(nodeId)}/indent`, {})
export const outdentNode = (pid, docId, nodeId) =>
  api.post(`${nodesPath(pid, docId)}/${encodeURIComponent(nodeId)}/outdent`, {})
export const transferNode = (pid, docId, nodeId, body) =>
  api.post(`${nodesPath(pid, docId)}/${encodeURIComponent(nodeId)}/transfer`, body)
export const promoteNode = (pid, docId, nodeId, body) =>
  api.post(`${nodesPath(pid, docId)}/${encodeURIComponent(nodeId)}/promote`, body || {})
/** Gereksinim bloğunu dönüştür: to = 'text' | 'heading' | 'purge' (gereksinim çöp kutusuna gider). */
export const convertNode = (pid, docId, nodeId, to, reason) =>
  api.post(`${nodesPath(pid, docId)}/${encodeURIComponent(nodeId)}/convert`, { to, reason })
export const deleteNode = (pid, docId, nodeId, reason) =>
  api.del(`${nodesPath(pid, docId)}/${encodeURIComponent(nodeId)}`, reason ? { reason } : {})
/** Dokümandan kaldırılan bölümü çöp kutusundan eski yerine koyar. */
export const restoreRemovedNodes = (pid, archiveId, reason) =>
  api.post(`${base(pid)}/trash-plus/${encodeURIComponent(archiveId)}/restore`, { reason })

// --- Madde düzenleme kilidi (onay `locked` alanından AYRIDIR) -----------------
/** kind: 'requirement' | 'testcase' | 'documentNode' (documentNode için docId şart). */
export function lockPath(pid, kind, id, docId) {
  const e = encodeURIComponent(id)
  if (kind === 'requirement') return `${base(pid)}/requirements/${e}/lock`
  if (kind === 'testcase') return `${base(pid)}/testcases/${e}/lock`
  return `${nodesPath(pid, docId)}/${e}/lock`
}
export const acquireLock = (pid, kind, id, docId) => api.post(lockPath(pid, kind, id, docId), {})
export const readLock = (pid, kind, id, docId) => api.get(lockPath(pid, kind, id, docId))
export const releaseLock = (pid, kind, id, docId) => api.del(lockPath(pid, kind, id, docId))
/** Proje lideri: başkasının kilidini kaldırır (gerekçe zorunlu). */
export const breakLock = (pid, kind, id, docId, reason) =>
  api.del(`${lockPath(pid, kind, id, docId)}?break=1`, { reason })
export const listLocks = (pid) =>
  cachedRead(`${base(pid)}/locks`, null, () => api.get(`${base(pid)}/locks`))

/**
 * Sekme kapanırken kilidi bırakmak için en iyi çaba: `keepalive` fetch (axios sayfa
 * kapanırken iptal olabilir). Başarısızlık sessizdir; kilit zaman aşımıyla düşer.
 */
export function releaseLockKeepalive(pid, kind, id, docId) {
  try {
    if (typeof fetch !== 'function') return
    const s = readSession()
    const headers = s?.accessToken ? { Authorization: `Bearer ${s.accessToken}` } : {}
    fetch(`/api${lockPath(pid, kind, id, docId)}`, {
      method: 'DELETE',
      keepalive: true,
      headers,
    }).catch(() => {})
  } catch {
    /* en iyi çaba */
  }
}

// --- Türetme ve kapsama -------------------------------------------------------
export const deriveRequirements = (pid, body) => api.post(`${base(pid)}/derivations`, body)
export const getDocumentCoverage = (pid, params) =>
  api.get(`${base(pid)}/coverage/documents`, params)

// --- Taksonomi (planlanan doğrulama yöntemleri) -------------------------------
export const getTaxonomy = () => cachedRead('/taxonomy', null, () => api.get('/taxonomy'))

// --- Belge çıktısı -------------------------------------------------------------
export const EXPORT_INCLUDES = ['tests', 'links', 'attributes', 'history']
const exportFormat = (format) => (format === 'html' || format === 'xlsx' ? format : 'docx')
/** GET /export/document?documentId=&format=&include=&lang=&download=1 (§11). */
export function buildSpecExportPath(pid, { documentId, format = 'docx', include = [], lang } = {}) {
  const q = new URLSearchParams()
  q.set('documentId', documentId)
  q.set('format', exportFormat(format))
  const inc = (include || []).filter((x) => EXPORT_INCLUDES.includes(x))
  if (inc.length) q.set('include', inc.join(','))
  if (lang === 'tr' || lang === 'en') q.set('lang', lang)
  q.set('download', '1')
  return `${base(pid)}/export/document?${q.toString()}`
}
export const exportSpecDocument = (pid, opts) =>
  api.downloadFile(buildSpecExportPath(pid, opts), {
    fallbackName: `Doküman.${exportFormat(opts?.format)}`,
  })

// --- Hata metni -----------------------------------------------------------------
// Sözleşmenin hata kodları -> arayüz dili. Bilinmeyen kodda sunucu metni gösterilir.
export const SPEC_ERROR_CODES = [
  'ITEM_LOCKED',
  // K2-F4: onaylı belgede anlatı düğümü değişmez (409).
  'DOCUMENT_APPROVED',
  'VERSION_CONFLICT',
  'DOCUMENT_TYPE_NOT_FOUND',
  'GENERATED_TYPE',
  'DOCUMENT_TYPE_INACTIVE',
  'DOCUMENT_TYPE_NOT_REPEATABLE',
  'INVALID_CODE',
  'CODE_IN_USE',
  'CODE_IMMUTABLE',
  'INVALID_CLEARANCE',
  'CLEARANCE_DOWNGRADE',
  'SOURCE_NOT_FOUND',
  'INVALID_OWNER',
  'COMPONENT_NOT_FOUND',
  'DOCUMENT_NOT_FOUND',
  'DOCUMENT_TOO_LARGE',
  'HIDDEN_NODES',
  'NODE_NOT_FOUND',
  'INVALID_NODE_PARENT',
  'NODE_CYCLE',
  'NODE_TOO_DEEP',
  'INVALID_POSITION',
  'INVALID_KIND',
  'ALREADY_PLACED',
  'INVALID_TYPE',
  'INVALID_PARENT_TYPE',
  'LOCKED_PARENT',
  'CANNOT_INDENT',
  'CANNOT_OUTDENT',
  'SAME_DOCUMENT',
  'NODE_HAS_CHILDREN',
  'INVALID_DERIVATION',
  'INVALID_METHOD',
  'INVALID_FIELD',
  'TAD_NUMBERING',
  'TAD_CATEGORY',
  'TAD_CATEGORY_FULL',
  'REASON_REQUIRED',
  'PERMISSION_DENIED',
  'PROJECT_LEAD_REQUIRED',
  'UNIQUE_VIOLATION',
  'INVALID_ENTITY_TYPE',
  // V6 (S9 sunucu kuralı, S10 metni): belge tipinin ekleme listesi dışında kalan tür / tip.
  'NODE_KIND_NOT_ALLOWED',
  'ITEM_TYPE_NOT_ALLOWED',
]

/** Ekleme kuralı hatasındaki `allowed` listesi -> okunur adlar (tür: i18n, tip: veri modeli). */
function allowedText(code, allowed, t) {
  if (!Array.isArray(allowed)) return ''
  const names = allowed
    .filter((x) => typeof x === 'string' && x)
    .slice(0, 20)
    .map((k) => {
      if (code === 'NODE_KIND_NOT_ALLOWED') {
        const label = t(`spec.kind.${k}`)
        return label && label !== `spec.kind.${k}` ? label : k
      }
      try {
        return getModel()?.nameOf?.(k) || k
      } catch {
        return k
      }
    })
  return names.join(', ')
}

/** `t`: i18n çevirisi. Kod bilinmiyorsa `err.message` (sunucu metni). */
export function specErrorText(err, t, fallbackKey = 'spec.err.generic') {
  const code = err?.code
  if (['TDK28_INVALID', 'TDK28_EXHAUSTED', 'TDK28_CONFLICT'].includes(code))
    return t(`tpl.err.${code}`)
  if (code === 'DOCUMENT_CLASS_NOT_ALLOWED') return t('docClass.notAllowed')
  if (code && SPEC_ERROR_CODES.includes(code)) {
    const holder = err?.data?.holder
    return t(`spec.err.${code}`, {
      name: holder?.name || '',
      code: err?.data?.documentCode || '',
      allowed: allowedText(code, err?.data?.allowed, t),
    })
  }
  return err?.message || t(fallbackKey)
}
