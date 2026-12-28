// ============================================================================
//  matrixUrl.js — V6 "Bağ matrisi" adres durumu ve eski sayfa adlarının yönlendirmesi.
//
//  Adres anahtarları (hem `link-matrix` sayfası hem belgenin Tablo görünümü):
//    preset   hazır görünüm (tidm | gim | dm | methods | document | pair) ya da kayıtlı görünüm kimliği
//             (pair: docs = satır belgesi, karşı belge — sıra korunur)
//    docs     belge kimlikleri, virgülle ayrılmış (belge sayfasında tek belge `doc` ile gelir)
//    scope    document | descendants | customer | requirements | project | mine
//    rows     item | chain
//    gap      eksik bayrakları, virgülle (AND): noLink, noParent, noChild, noTest, noMethod, ...
//    cols     sıralı sütun anahtarları, virgülle (item.id, attr:<key>, link:<tip>:<yön> ...)
//    view     belge sayfası kipi: write | table | history
//    method, status, warning, responsibleId, q   süzgeçler (q yalnız istemcide aranır)
//
//  `parseMatrixSearch` bilinmeyen / güvensiz değerleri sessizce düşürür (adres elle
//  yazılabilir); `matrixSearch` aynı durumu sabit sırada yazar, böylece gidiş-dönüş
//  kararlıdır. Matris dışı anahtarlar (örn. `?item=`) `base` verilirse korunur.
//
//  LEGACY_PAGE_ALIASES: eski sayfa anahtarı -> (search) => { page, search }. Uygulama
//  (App.jsx, S11) bunu `pageKnown` -> genel bakış düşüşünden ÖNCE ve `replace` ile uygular.
//    MATRIX_PAGE_ALIASES  matris sayfaları + belge tipleri (S11 ile birlikte açılır)
//    EXPERT_PAGE_ALIASES  uzman "tables" modülü sayfaları (sayfalar S16'da kalkınca açılır;
//                         o zamana kadar bu sayfalar hâlâ yaşar, yönlendirilmemelidir)
//  Saf modül: ağ, depolama ya da React yok.
// ============================================================================

export const MATRIX_PAGE = 'link-matrix'

/** Sunucunun bildiği hazır görünümler (plan 3.5). */
export const MATRIX_PRESETS = Object.freeze([
  'tidm',
  'gim',
  'tdap',
  'rgim',
  'dm',
  'methods',
  'document',
  // Belge haritası (bağlı iki belge): docs = [satır belgesi, karşı belge]; sıra yönü belirler.
  'pair',
])
export const MATRIX_ROWS = Object.freeze(['item', 'chain'])
export const MATRIX_SCOPES = Object.freeze([
  'document',
  'descendants',
  'customer',
  'requirements',
  'project',
  'mine',
])
export const MATRIX_GAPS = Object.freeze([
  'noLink',
  'noParent',
  'noChild',
  'noTest',
  'noMethod',
  'openDefects',
  'suspect',
  'sourceRemoved',
  'notAssessed',
  'anyGap',
  'noPair',
  'testNotRun',
  'testFailed',
  'unassigned',
  'tbd',
  'openComments',
])
export const MATRIX_VIEWS = Object.freeze(['write', 'table', 'history'])
export const MATRIX_METHODS = Object.freeze(['T', 'D', 'A', 'C', 'I', 'E'])
export const COMPLIANCE_STATUSES = Object.freeze([
  'compliant',
  'partial',
  'non_compliant',
  'not_applicable',
  'not_assessed',
])

/** Eski Doğrulama Matrisi `flag` değeri -> yeni `gap` anahtarı (plan 2.2). */
export const LEGACY_FLAG_TO_GAP = Object.freeze({
  noMethod: 'noMethod',
  noVerifyingItem: 'noTest',
  openDefects: 'openDefects',
  any: 'anyGap',
})

// Matrisin sahiplendiği adres anahtarları (yazma sırası = bu sıra).
export const MATRIX_PARAM_KEYS = Object.freeze([
  'preset',
  'docs',
  'scope',
  'rows',
  'gap',
  'cols',
  'matrixExact',
  'view',
  'method',
  'status',
  'warning',
  'responsibleId',
  'q',
])

const MAX_LIST = 200
const MAX_TEXT = 200
// Kimlikler ve kayıtlı görünüm anahtarları: harf, rakam, _ ve -. Sütun anahtarları . ve : da içerir.
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/
const COLUMN_RE = /^[A-Za-z0-9_-]+(?:[.:][A-Za-z0-9_-]+)*$/
const WARNING_RE = /^[A-Z][A-Z0-9_]{0,63}$/

/** Boş durum: her alan tanımlı, varsayılanlar boş. */
export function emptyMatrixState() {
  return {
    preset: null,
    docs: [],
    scope: null,
    rows: null,
    gap: [],
    cols: [],
    view: null,
    method: null,
    status: [],
    warning: null,
    responsibleId: null,
    q: '',
  }
}

function toParams(search) {
  if (search instanceof URLSearchParams) return new URLSearchParams(search)
  if (search && typeof search === 'object') {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(search)) {
      if (v === undefined || v === null) continue
      p.set(k, Array.isArray(v) ? v.join(',') : String(v))
    }
    return p
  }
  const s = typeof search === 'string' ? search : ''
  return new URLSearchParams(s.startsWith('?') ? s.slice(1) : s)
}

const unique = (arr) => [...new Set(arr)]

function list(params, key, ok) {
  const out = []
  for (const raw of params.getAll(key)) {
    for (const part of raw.split(',')) {
      const v = part.trim()
      if (v && ok(v)) out.push(v)
    }
  }
  return unique(out).slice(0, MAX_LIST)
}

function one(params, key, ok) {
  const v = (params.get(key) || '').trim()
  return v && ok(v) ? v : null
}

const isPreset = (v) => MATRIX_PRESETS.includes(v) || ID_RE.test(v)
const isColumn = (v) => v.length <= 128 && COLUMN_RE.test(v)

/**
 * Adres sorgusunu matris durumuna çevirir.
 * @param {string|URLSearchParams|object} search `?a=b` ya da `a=b` metni, URLSearchParams veya düz nesne
 */
export function parseMatrixSearch(search) {
  const p = toParams(search)
  const state = emptyMatrixState()
  state.preset = one(p, 'preset', isPreset)
  state.docs = list(p, 'docs', (v) => ID_RE.test(v))
  state.scope = one(p, 'scope', (v) => MATRIX_SCOPES.includes(v))
  state.rows = one(p, 'rows', (v) => MATRIX_ROWS.includes(v))
  state.gap = list(p, 'gap', (v) => MATRIX_GAPS.includes(v))
  state.cols = list(p, 'cols', isColumn)
  if (p.get('matrixExact') === 'yes') state.matrixExact = 'yes'
  state.view = one(p, 'view', (v) => MATRIX_VIEWS.includes(v))
  state.method = one(p, 'method', (v) => MATRIX_METHODS.includes(v))
  state.status = list(p, 'status', (v) => COMPLIANCE_STATUSES.includes(v))
  state.warning = one(p, 'warning', (v) => WARNING_RE.test(v))
  state.responsibleId = one(p, 'responsibleId', (v) => ID_RE.test(v))
  state.q = (p.get('q') || '').slice(0, MAX_TEXT)
  return state
}

/**
 * Matris durumunu sabit sırada adres sorgusuna yazar (başında `?` YOK; boşsa '').
 * Durumdaki değerler de aynı kurallarla süzülür. `base` verilirse matris dışı
 * anahtarları (örn. `item`, `doc`) korunur ve önce yazılır.
 */
export function matrixSearch(state = {}, base) {
  const clean = parseMatrixSearch(serializeRaw(state))
  const out = new URLSearchParams()
  if (base !== undefined && base !== null) {
    for (const [k, v] of toParams(base)) if (!MATRIX_PARAM_KEYS.includes(k)) out.append(k, v)
  }
  for (const key of MATRIX_PARAM_KEYS) {
    const v = clean[key]
    if (Array.isArray(v) ? v.length : v) out.set(key, Array.isArray(v) ? v.join(',') : v)
  }
  return out.toString()
}

function serializeRaw(state) {
  const p = new URLSearchParams()
  for (const key of MATRIX_PARAM_KEYS) {
    const v = state?.[key]
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) {
      if (v.length) p.set(key, v.map(String).join(','))
    } else p.set(key, String(v))
  }
  return p
}

/** `link-matrix` sayfasının göreli adresi: `link-matrix?preset=dm&gap=noTest`. */
export function matrixPageTarget(state = {}, base) {
  const search = matrixSearch(state, base)
  return { page: MATRIX_PAGE, search: search ? `?${search}` : '' }
}

/**
 * Belgenin Tablo görünümüne giden sorgu: `doc=<id>&view=table&preset=..&gap=..`.
 * (Belge sayfası tek belgeyi `doc` ile alır; `docs` yazılmaz.)
 */
export function documentTableSearch(docId, state = {}) {
  const { docs: _docs, view: _view, ...rest } = state || {}
  const tail = matrixSearch({ ...rest, view: 'table' })
  const p = new URLSearchParams()
  if (docId) p.set('doc', String(docId))
  return [p.toString(), tail].filter(Boolean).join('&')
}

// --- Eski sayfa adları ---------------------------------------------------------

// Eski sayfanın matris dışı anahtarları (örn. `?item=`) yeni adrese taşınır.
function carry(p, consumed) {
  const keep = new URLSearchParams()
  for (const [k, v] of p)
    if (!consumed.includes(k) && !MATRIX_PARAM_KEYS.includes(k)) keep.append(k, v)
  return keep
}

const docsOf = (p, ...keys) => {
  const out = []
  for (const k of keys) for (const raw of p.getAll(k)) out.push(...raw.split(','))
  return out.map((v) => v.trim()).filter(Boolean)
}

function toMatrix(preset, consumed, build = () => ({})) {
  return (search) => {
    const p = toParams(search)
    return matrixPageTarget({ preset, ...build(p) }, carry(p, consumed))
  }
}

function toPage(page, extra = {}, consumed = []) {
  return (search) => {
    const p = carry(toParams(search), consumed)
    for (const [k, v] of Object.entries(extra)) p.set(k, v)
    const s = p.toString()
    return { page, search: s ? `?${s}` : '' }
  }
}

/** Matris sayfaları ve belge tipleri: S11 (yeni Bağ matrisi sayfası) ile birlikte geçerli. */
export const MATRIX_PAGE_ALIASES = Object.freeze({
  // Uyum Matrisi -> Teknik İster Doğrulama Matrisi hazır görünümü.
  compliance: toMatrix('tidm', ['doc', 'documentId', 'query'], (p) => ({
    docs: docsOf(p, 'doc', 'documentId'),
    status: docsOf(p, 'status'),
    warning: p.get('warning'),
    responsibleId: p.get('responsibleId'),
    q: p.get('q') || p.get('query') || '',
  })),
  // Gereksinim İzlenebilirlik Matrisi (GİM); `customerDocumentId` -> `docs`.
  'trace-matrix-report': toMatrix('gim', ['doc', 'customerDocumentId'], (p) => ({
    docs: docsOf(p, 'doc', 'customerDocumentId'),
  })),
  // Doğrulama Matrisi; eski `flag` -> `gap`.
  'verification-matrix': toMatrix('dm', ['doc', 'documentId', 'flag', 'type'], (p) => {
    const flag = p.get('flag')
    const gap = LEGACY_FLAG_TO_GAP[flag]
    return {
      docs: docsOf(p, 'doc', 'documentId'),
      gap: gap ? [gap] : [],
      method: p.get('method'),
    }
  }),
  // Belge tipleri artık proje ayarlarının bir sekmesi.
  'document-types': toPage('project-settings', { tab: 'doctypes' }, ['tab']),
  // Eski Bileşenler sayfası kalktı: ürün ağacı (Belgeler) sayfasına gider; `item` / `component`
  // kalem derin bağı olarak `?item=<id>` taşınır, arama sorgusu (`q`) taşınmaz.
  components: (search) => {
    const p = toParams(search)
    const id = (p.get('item') || p.get('component') || '').trim()
    const keep = carry(p, ['item', 'component', 'q'])
    if (id) keep.set('item', id)
    const s = keep.toString()
    return { page: 'product-tree', search: s ? `?${s}` : '' }
  },
})

/** Uzman "tables" modülünün matris benzeri sayfaları: sayfalar S16'da kaldırılınca geçerli. */
export const EXPERT_PAGE_ALIASES = Object.freeze({
  traceability: toMatrix('dm', [], () => ({ gap: ['noTest'] })),
  coverage: toMatrix('dm', [], () => ({ gap: ['noTest'] })),
  'requirement-map': toMatrix('gim', []),
  'traceability-export': toPage('outputs'),
  'document-view': toPage('spec-documents'),
})

/** Bütün eski sayfa adları (MATRIX_PAGE_ALIASES + EXPERT_PAGE_ALIASES). */
export const LEGACY_PAGE_ALIASES = Object.freeze({
  ...MATRIX_PAGE_ALIASES,
  ...EXPERT_PAGE_ALIASES,
})

/**
 * Eski sayfa adını çözer. Bilinmeyen anahtar için null.
 * @returns {{ page: string, search: string } | null} search `?` ile başlar ya da ''
 */
export function resolveLegacyPage(page, search, aliases = LEGACY_PAGE_ALIASES) {
  if (!page || !Object.prototype.hasOwnProperty.call(aliases, page)) return null
  return aliases[page](search)
}
