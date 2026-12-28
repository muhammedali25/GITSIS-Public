// ============================================================================
//  linkMatrixService.js — V6 "Bağ matrisi" uçları (plan 3.2).
//    GET  /projects/:pid/reports/link-matrix/catalogue   sütun / hazır görünüm kataloğu
//    POST /projects/:pid/reports/link-matrix             satırlar (sayfalı)
//    POST /projects/:pid/reports/link-matrix/export      XLSX / DOCX dosyası (blob)
//    POST /projects/:pid/reports/link-matrix/summary     V diyagramı tek çağrı özeti
//  Hücre değerleri sunucuda üretilir; istemci yalnız ne istediğini (hazır görünüm, kapsam,
//  sütun anahtarları) gönderir. Dosya yalnız okunur: hiçbir değer istemciden yazılmaz.
//  Her çağrı `config` ({ signal, expectedActorId }) alır; oturum sahibi değişince
//  apiClient isteği keser.
// ============================================================================
import * as api from './apiClient.js'
import { MATRIX_PRESETS } from '../utils/matrixUrl.js'

const enc = encodeURIComponent
const base = (projectId) => `/projects/${enc(projectId)}/reports/link-matrix`

export const PAGE_MAX = 2000
export const PAGE_DEFAULT = 500
export const EXPORT_FORMATS = Object.freeze(['xlsx', 'docx'])

/** Sunucunun matrise özgü hata kodları (plan 3.2), ortak kodlar ve istemcinin MATRIX_BAD_FORMAT'ı. */
export const MATRIX_ERROR_CODES = Object.freeze([
  'MATRIX_BAD_PRESET',
  'MATRIX_BAD_COLUMN',
  'MATRIX_COLUMN_ROWS',
  'MATRIX_BAD_SCOPE',
  'MATRIX_BAD_SELECTION',
  'MATRIX_BAD_GAP',
  'MATRIX_COLUMN_FORBIDDEN',
  'PERMISSION_DENIED',
  'EXPORT_ROW_LIMIT',
  'MATRIX_BAD_FORMAT',
])

/**
 * Hata -> kullanıcı metni: bilinen kodlar `matrix.err.<KOD>`, diğerleri sunucu iletisi. Sütunun anahtarı
 * hiç yazılmaz: adı `nameOf`tan (katalog), orada yoksa sözlükten gelir. Adı bilinmeyen sütun atlanır.
 */
export function matrixErrorText(err, t, fallback = '', nameOf = () => '') {
  const code = err?.code
  if (code && MATRIX_ERROR_CODES.includes(code)) {
    // chainCommon.fail `extra` alanlarını gövdeye katar: { code, unknown: [...] }.
    const d = err?.data || {}
    const list = [d.unknown, d.forbidden, d.columns, d.extra?.unknown].find(Array.isArray) || []
    const word = (key) => {
      const id = key.startsWith('gap.') ? `matrix.${key}` : `matrix.col.${key}`
      const text = t(id)
      return text === id ? '' : text
    }
    const names = list
      .filter((x) => typeof x === 'string' && x)
      .map((x) => nameOf(x) || word(x))
      .filter(Boolean)
      .slice(0, 20)
    const text = t(`matrix.err.${code}`)
    return names.length ? `${text} (${names.join(', ')})` : text
  }
  return err?.message || fallback || t('matrix.err.generic')
}

// --- İstek gövdesi -------------------------------------------------------------

/**
 * Adres durumu (utils/matrixUrl.parseMatrixSearch) -> API kapsamı.
 *   document      seçili belgeler
 *   descendants   seçili belgeler ve alt belgeleri
 *   customer      tüm müşteri belgeleri (docs verilirse onlarla sınırlı)
 *   requirements  tüm gereksinim belgeleri
 *   project       gereksinim belgelerinde yerleşik maddeler (TDAP yöntem tablosu)
 *   mine          Genel Bakış'ta kullanıcının sahibi veya onaylayanı olduğu belgeler
 * Kapsam yoksa ve belge seçiliyse `document` sayılır; ikisi de yoksa hazır görünümün kapsamı.
 */
export function scopeOf(state = {}) {
  const docs = Array.isArray(state.docs) ? state.docs.filter(Boolean) : []
  const withDocs = docs.length ? { documentIds: docs } : {}
  switch (state.scope || (docs.length ? 'document' : null)) {
    case 'document':
      return docs.length ? { documentIds: docs } : undefined
    case 'descendants':
      return docs.length ? { documentIds: docs, includeDescendants: true } : undefined
    case 'customer':
      return { customer: true, ...withDocs }
    case 'requirements':
      return { requirementDocs: true, ...withDocs }
    case 'project':
      return { requirementDocs: true, placedOnly: true }
    case 'mine':
      return { requirementDocs: true, placedOnly: true, mine: true }
    default:
      return undefined
  }
}

/**
 * Matris isteği gövdesi. Açık alanlar hazır görünümün alanlarını ezer (sunucu kuralı);
 * boş alanlar yazılmaz ki hazır görünümün varsayılanı geçerli olsun.
 * @param state parseMatrixSearch çıktısı (ya da aynı biçimde nesne)
 * @param opts  { lang, limit, cursor, includeTests, columns }
 */
export function matrixRequestBody(state = {}, opts = {}) {
  const body = {}
  if (state.preset) body.preset = state.preset
  const scope = scopeOf(state)
  // The chain preset starts at customer documents. In item mode, an explicit
  // document selection must stay on those documents, like the document grid.
  if (
    state.preset === 'gim' &&
    state.rows === 'item' &&
    scope?.documentIds?.length &&
    !scope.customer
  ) {
    scope.customer = false
  }
  // Belge tablosu ile Excel aynı gereksinimleri istemeli. Testler TİDM satırı değildir.
  const includeTests = opts.includeTests && state.preset !== 'tidm'
  if (scope) body.scope = includeTests ? { ...scope, includeTests: true } : scope
  else if (includeTests) body.scope = { includeTests: true }
  if (state.rows) body.rows = state.rows
  const columns = opts.columns || state.cols
  if (Array.isArray(columns) && columns.length) body.columns = [...columns]
  if (Array.isArray(state.gap) && state.gap.length) body.gaps = [...state.gap]
  const filters = {}
  if (state.method) filters.method = state.method
  if (Array.isArray(state.status) && state.status.length)
    filters.complianceStatus = [...state.status]
  if (state.warning) filters.warning = state.warning
  if (state.responsibleId) filters.responsibleId = state.responsibleId
  if (Object.keys(filters).length) body.filters = filters
  if (opts.lang === 'tr' || opts.lang === 'en') body.lang = opts.lang
  if (opts.limit != null) body.limit = Math.max(1, Math.min(PAGE_MAX, Math.floor(opts.limit)))
  if (opts.cursor) body.cursor = opts.cursor
  return body
}

// --- Uçlar ---------------------------------------------------------------------

/** Okunabilir sütun aileleri, hazır görünümler, bağ türleri, öznitelikler, tip adları. */
export const getCatalogue = (projectId, config) =>
  api.get(`${base(projectId)}/catalogue`, undefined, config)

/** Bir sayfa satır: { preset, rows, scope, columns, summary, total, nextCursor, data }. */
export const getLinkMatrix = (projectId, body = {}, config) =>
  api.post(base(projectId), body, config)

/** V diyagramı durumu tek çağrıda (varsayılan belge başına). */
export const getLinkMatrixSummary = (projectId, body = { by: 'document' }, config) =>
  api.post(`${base(projectId)}/summary`, body, config)

const localError = (code, message) => Object.assign(new Error(message), { code, status: 400 })

/**
 * Matris dosyası: aynı gövde + { format, columns (zorunlu, sıralı), title? }.
 * @returns {Promise<{ blob, filename, contentType, classificationLevel: number|null, headers }>}
 *   `classificationLevel` = `X-Classification-Level` (dosyaya giren her hücrenin en yüksek etiketi)
 */
export async function exportLinkMatrix(projectId, body = {}, config = {}) {
  const format = body.format
  if (!EXPORT_FORMATS.includes(format))
    throw localError('MATRIX_BAD_FORMAT', 'Çıktı biçimi xlsx ya da docx olmalıdır.')
  if (!Array.isArray(body.columns) || !body.columns.length)
    throw localError('MATRIX_BAD_COLUMN', 'Çıktı için en az bir sütun seçilmelidir.')
  const fallbackName = `${fileStem(body.preset)}.${format}`
  try {
    const res = await api.http.post(`${base(projectId)}/export`, body, {
      timeout: 120000,
      ...config,
      responseType: 'blob',
    })
    const headers = res.headers || {}
    const level = Number.parseInt(headerOf(headers, 'x-classification-level'), 10)
    return {
      blob: res.data,
      filename:
        api.filenameFromDisposition(headerOf(headers, 'content-disposition')) || fallbackName,
      contentType: headerOf(headers, 'content-type') || res.data?.type || '',
      classificationLevel: Number.isFinite(level) ? level : null,
      headers,
    }
  } catch (err) {
    // Blob yanıtta JSON hata gövdesi Blob gelir: kod / ileti okunabilsin diye çözülür.
    const d = err?.response?.data
    if (d && typeof d.text === 'function' && /json/i.test(d.type || '')) {
      try {
        err.response.data = JSON.parse(await d.text())
      } catch {
        /* gövde okunamadı: genel hata */
      }
    }
    throw api.toError(err)
  }
}

function headerOf(headers, name) {
  if (!headers) return undefined
  if (typeof headers.get === 'function') {
    const v = headers.get(name)
    if (v !== undefined && v !== null) return String(v)
  }
  const v = headers[name] ?? headers[name.toLowerCase()]
  return v === undefined || v === null ? undefined : String(v)
}

function fileStem(preset) {
  return MATRIX_PRESETS.includes(preset) ? `bag-matrisi-${preset}` : 'bag-matrisi'
}
