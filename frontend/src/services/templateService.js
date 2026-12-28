// ============================================================================
//  templateService.js — Adım 7a: Word şablonu, çıktı profili, yakalama kuralları, müşteri revizyonu
//  farkı, tablo / ReqIF yeniden içe aktarma ve Word gidiş-dönüş uçları.
//  Sözleşme: denetim/yol-haritasi/13-sablon-ve-ice-aktarma-api-sozlesmesi.md. Tüm çağrılar apiClient
//  üzerindedir (ham HTTP yok); hata gövdesi `err.data` içindedir (report, blocked, ...).
// ============================================================================
import * as api from './apiClient.js'
import { TDK_FORMATS } from './wordCoverService.js'

const enc = encodeURIComponent
const P = (pid) => `/projects/${pid}`

// --- Belge tipi başına Word şablonu (§1) -------------------------------------------------
export const getPlaceholders = (pid) => api.get(`${P(pid)}/templates/placeholders`)
export const getTemplate = (pid, key) => api.get(`${P(pid)}/document-types/${enc(key)}/template`)

const fileForm = (file, extra = {}) => {
  const form = new FormData()
  form.append('file', file)
  for (const [k, v] of Object.entries(extra))
    if (v !== undefined && v !== null && v !== '') form.append(k, String(v))
  return form
}

/** Yazmadan doğrulama: TemplateReport. */
export async function previewTemplate(pid, key, file, lang = 'tr') {
  const blob = await api.upload(
    `${P(pid)}/document-types/${enc(key)}/template/preview?lang=${lang === 'en' ? 'en' : 'tr'}`,
    fileForm(file),
    { responseType: 'blob', timeout: 120000 },
  )
  if (
    !blob?.size ||
    blob.type?.split(';')[0] !==
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  )
    throw Object.assign(new Error(), { code: 'TEMPLATE_INVALID' })
  return { blob, filename: 'GITSIS_template_preview.docx' }
}

export const validateTemplate = (pid, key, file) =>
  api.upload(`${P(pid)}/document-types/${enc(key)}/template/validate`, fileForm(file), {
    timeout: 120000,
  })
/** Yükleme (lider + manage_documents): 201 { template, report }; hata 422 `err.data.report`. */
export const uploadTemplate = (pid, key, file, { note, clearanceLevel } = {}) =>
  api.upload(
    `${P(pid)}/document-types/${enc(key)}/template`,
    fileForm(file, { note, clearanceLevel }),
    { timeout: 120000 },
  )
export const activateTemplate = (pid, key, version, reason) =>
  api.post(`${P(pid)}/document-types/${enc(key)}/template/${enc(version)}/activate`, { reason })
export const resetTemplate = (pid, key, reason) =>
  api.del(`${P(pid)}/document-types/${enc(key)}/template`, { reason })
export const downloadTemplate = (pid, key, version) =>
  api.downloadFile(`${P(pid)}/document-types/${enc(key)}/template/${enc(version)}/download`, {
    fallbackName: `Sablon-${key}-v${version}.docx`,
  })
export const downloadStarterTemplate = (pid, lang = 'tr') =>
  api.downloadFile(`${P(pid)}/templates/starter?lang=${lang === 'en' ? 'en' : 'tr'}`, {
    fallbackName: 'Baslangic-sablonu.docx',
  })
export const downloadDefaultTemplate = (pid, lang = 'tr') =>
  api.downloadFile(`${P(pid)}/templates/default?lang=${lang === 'en' ? 'en' : 'tr'}`, {
    fallbackName: 'Varsayilan-sablon.docx',
  })

// --- Çıktı profili (§4) --------------------------------------------------------------------
export const getExportProfile = (pid, key) =>
  api.get(`${P(pid)}/document-types/${enc(key)}/export-profile`)
export const putExportProfile = (pid, key, profile, changeNote) =>
  api.put(`${P(pid)}/document-types/${enc(key)}/export-profile`, {
    profile,
    ...(changeNote ? { changeNote } : {}),
  })

// --- Belge çıktısı: şablon + profil ezmesi (§3) ---------------------------------------------
export const TEMPLATE_MODES = ['auto', 'default', 'none']

/**
 * GET /export/document sorgusu. `overrides` yalnız verilen alanları ezer; `profile: false` kayıtlı
 * profili yok sayar (`profile=0`). Boş bölüm ve ek içerik listesi açık bir seçimdir.
 */
export function buildProfileExportPath(pid, opts = {}) {
  const { documentId, baselineId, format = 'docx', overrides = {}, template, profile } = opts
  if (format === 'xlsx' && template === 'tdk14b' && documentId && !baselineId)
    return `${P(enc(pid))}/spec-documents/${enc(documentId)}/tdk14b-matrix.xlsx`
  const q = new URLSearchParams()
  if (documentId) q.set('documentId', documentId)
  if (baselineId) q.set('baselineId', baselineId)
  // XLSX can be the saved file of a live document or snapshot, or a live table export.
  q.set('format', ['html', 'xlsx', 'pdf'].includes(format) ? format : 'docx')
  // The marked PDF for the print dialog. The server records it as a print.
  if (format === 'pdf' && opts.print) q.set('print', '1')
  const quality = TDK_FORMATS.includes(template) && documentId && !baselineId && format === 'docx'
  if (template && template !== 'auto' && (TEMPLATE_MODES.includes(template) || quality))
    q.set('template', template)
  if (profile === false) q.set('profile', '0')
  const o = overrides || {}
  if (o.bannerPosition) q.set('banner', o.bannerPosition)
  if (template === 'default' && q.get('format') === 'docx') {
    for (const k of ['pageSize', 'orientation', 'marginMm'])
      if (o[k] != null) q.set(k, String(o[k]))
    if (Array.isArray(o.sections)) q.set('sections', o.sections.join(','))
  }
  for (const k of [
    'layout',
    'idPlacement',
    'watermark',
    'watermarkText',
    'headingNumbers',
    'lang',
    'banner',
  ])
    if (o[k]) q.set(k, String(o[k]))
  if (o.tocDepth) q.set('tocDepth', String(o.tocDepth))
  if (Array.isArray(o.columns) && o.columns.length) q.set('columns', o.columns.join(','))
  if (Array.isArray(o.include)) q.set('include', o.include.join(','))
  q.set('download', '1')
  return `${P(enc(pid))}/export/document?${q.toString()}`
}

/** Aynı çıktı yolu için dosya üretmeden basılacak derece: { marking, documentLevel, cause }. */
export const getExportMarking = (path) => api.get(`${path}&inspect=marking`)

const lossKeys = new Set([
  'appendices',
  'images',
  'tables',
  'flattened',
  'text',
  'references',
  'fields',
  'columns',
  'layout',
  'history',
  'discussions',
  'missing',
  'frozen',
])

/** Boş nesne kayıp bildirilmediğini, null raporun doğrulanamadığını gösterir. */
export function wordLosses(headers) {
  const raw = headers?.['x-word-losses']
  if (typeof raw !== 'string' || raw.length > 512) return null
  try {
    const counts = JSON.parse(raw)
    if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return null
    for (const [key, n] of Object.entries(counts))
      if (!lossKeys.has(key) || !Number.isSafeInteger(n) || n < 1) return null
    return counts
  } catch {
    return null
  }
}

export async function exportDocumentWithProfile(pid, opts, config) {
  const path = buildProfileExportPath(pid, opts)
  const extension = ['html', 'xlsx', 'pdf'].includes(opts?.format) ? opts.format : 'docx'
  const filename = opts?.baselineId && extension === 'xlsx' ? 'Baseline' : 'Doküman'
  const r = await api.downloadFile(path, {
    ...config,
    fallbackName: path.endsWith('/tdk14b-matrix.xlsx')
      ? 'TDK14B-matrix.xlsx'
      : `${filename}.${extension}`,
  })
  return {
    ...r,
    templateSource: r.headers?.['x-template-source'] || null,
    losses: wordLosses(r.headers),
  }
}

// --- Yakalama kuralları (§5) ----------------------------------------------------------------
const RS = (pid) => `${P(pid)}/capture-rule-sets`
export const getRulePresets = (pid) => api.get(`${RS(pid)}/presets`)
export const listRuleSets = (pid, params) => api.get(RS(pid), params)
export const createRuleSet = (pid, body) => api.post(RS(pid), body)
export const importRuleSet = (pid, body) => api.post(`${RS(pid)}/import`, body)
export const getRuleSet = (pid, id) => api.get(`${RS(pid)}/${enc(id)}`)
export const getRuleSetVersion = (pid, id, version) =>
  api.get(`${RS(pid)}/${enc(id)}/versions/${enc(version)}`)
export const updateRuleSet = (pid, id, body) => api.put(`${RS(pid)}/${enc(id)}`, body)
export const deleteRuleSet = (pid, id, reason) => api.del(`${RS(pid)}/${enc(id)}`, { reason })
export const exportRuleSet = (pid, id) =>
  api.downloadFile(`${RS(pid)}/${enc(id)}/export`, { fallbackName: 'yakalama-kurallari.json' })
export const attachRuleSet = (pid, docId, ruleSetId) =>
  api.put(`${P(pid)}/spec-documents/${enc(docId)}/capture-rule-set`, {
    ruleSetId: ruleSetId || null,
  })
/** Kuralları dene (yazmaz): { sourceDocumentId, ruleSetId? | rules?, previousDocumentId?, limit? }. */
export const previewIngestion = (pid, body) =>
  api.post(`${P(pid)}/ingestion/preview`, body, { timeout: 120000 })

// --- Tablo / ReqIF yeniden içe aktarma (§7) -------------------------------------------------
export const REIMPORT_KINDS = ['spreadsheet', 'reqif']

/** `fields`: matchBy, scope (nesne), sheetName, headerRow, mapping (nesne), type, apply (nesne) ... */
export function reimportForm(file, fields = {}) {
  const form = new FormData()
  form.append('file', file)
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null || v === '') continue
    form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
  }
  return form
}
export const reimportPreview = (pid, kind, file, fields) =>
  api.upload(`${P(pid)}/reimport/${enc(kind)}/preview`, reimportForm(file, fields), {
    timeout: 180000,
  })
export const reimportApply = (pid, kind, file, fields) =>
  api.upload(`${P(pid)}/reimport/${enc(kind)}/apply`, reimportForm(file, fields), {
    timeout: 180000,
  })

// --- Word gidiş-dönüş (§8) ------------------------------------------------------------------
const RT = (pid, docId) => `${P(pid)}/spec-documents/${enc(docId)}/roundtrip`
export function exportRoundTrip(pid, docId, { baselineId, lang, template } = {}) {
  const q = new URLSearchParams()
  if (baselineId) q.set('baselineId', baselineId)
  if (lang === 'tr' || lang === 'en') q.set('lang', lang)
  if (template && TEMPLATE_MODES.includes(template)) q.set('template', template)
  const qs = q.toString()
  return api.downloadFile(`${RT(pid, docId)}/export${qs ? `?${qs}` : ''}`, {
    fallbackName: 'Dis-inceleme.docx',
  })
}
export const listRoundTrips = (pid, docId) => api.get(`${RT(pid, docId)}/exports`)
// Seçili uygulama (T2-B): `selectedOpIds` (JSON dizi) + `planHash` yalnız gerçek içe almada ve
// yalnız verilmişse gönderilir; verilmezse istek önceki biçimdedir (tümü).
export const importRoundTrip = (
  pid,
  docId,
  file,
  { mode = 'propose', dryRun = false, selectedOpIds, planHash } = {},
) =>
  api.upload(
    `${RT(pid, docId)}/import`,
    reimportForm(file, {
      mode,
      dryRun: dryRun ? 'true' : 'false',
      ...(!dryRun && Array.isArray(selectedOpIds) && planHash ? { selectedOpIds, planHash } : {}),
    }),
    { timeout: 180000 },
  )

// --- Kütüphane (logo / kural denemesi dosyası) -----------------------------------------------
export { listDocuments, uploadDocument } from './dataService.js'
