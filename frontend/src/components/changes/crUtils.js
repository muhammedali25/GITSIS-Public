// ============================================================================
//  crUtils.js — Değişiklik talebi (12 §5) saf yardımcıları: durum sözlüğü, eylem tanımları,
//  `allowedActions`'tan eylem çubuğu, derin bağ (URL) ve hata kodu → mesaj anahtarı.
//  Eylemler YALNIZ sunucunun `allowedActions` listesinden çizilir; burada yetki kuralı yoktur.
// ============================================================================

/** Durum -> rozet tonu ve simge (renk tek sinyal değil). */
export const STATUS_VIEW = {
  draft: { tone: 'neutral', glyph: '○' },
  submitted: { tone: 'info', glyph: '▲' },
  in_analysis: { tone: 'info', glyph: '◐' },
  approved: { tone: 'ok', glyph: '✓' },
  rejected: { tone: 'err', glyph: '✕' },
  deferred: { tone: 'warn', glyph: '❙❙' },
  in_implementation: { tone: 'accent', glyph: '◐' },
  implemented: { tone: 'violet', glyph: '✓' },
  verified: { tone: 'ok', glyph: '✓✓' },
  closed: { tone: 'neutral', glyph: '■' },
}
export const PRIORITY_TONE = { low: 'neutral', medium: 'info', high: 'warn', critical: 'err' }

/**
 * Eylem tanımları. `reason`: gerekçe zorunlu mu (bir işlev: duruma göre). `variant`: düğme biçimi.
 * `decide` karar penceresini açar (POST /decision), `edit` / `impact_analysis` / `delete` ayrı uçlardır.
 */
export const ACTION_SPECS = {
  submit: { variant: 'primary', reason: false },
  return: { variant: 'secondary', reason: true },
  start_analysis: { variant: 'primary', reason: false },
  reject: { variant: 'danger', reason: true },
  decide: { variant: 'primary', reason: false, own: true },
  reopen_analysis: { variant: 'secondary', reason: true },
  start_implementation: { variant: 'primary', reason: false },
  mark_implemented: { variant: 'primary', reason: false },
  reopen_implementation: { variant: 'secondary', reason: true },
  verify: { variant: 'primary', reason: false },
  close: { variant: 'primary', reason: (cr) => ['rejected', 'deferred'].includes(cr?.status) },
  edit: { variant: 'secondary', reason: false, own: true },
  delete: { variant: 'danger', reason: true, own: true },
  impact_analysis: { variant: 'secondary', reason: false, own: true },
}
/** Durum geçişi olan eylemler (POST /transition ile gönderilir). */
export const TRANSITION_ACTIONS = [
  'submit',
  'return',
  'start_analysis',
  'reject',
  'reopen_analysis',
  'start_implementation',
  'mark_implemented',
  'reopen_implementation',
  'verify',
  'close',
]

/** `allowedActions`'tan sıralı eylem çubuğu: bilinmeyen eylemler gösterilmez. */
export function actionBar(cr) {
  const allowed = new Set(cr?.allowedActions || [])
  const order = [
    'submit',
    'start_analysis',
    'impact_analysis',
    'decide',
    'start_implementation',
    'mark_implemented',
    'verify',
    'close',
    'return',
    'reject',
    'reopen_analysis',
    'reopen_implementation',
    'edit',
    'delete',
  ]
  return order
    .filter((a) => allowed.has(a))
    .map((action) => {
      const spec = ACTION_SPECS[action]
      const needsReason = typeof spec.reason === 'function' ? spec.reason(cr) : spec.reason
      return { action, ...spec, reason: needsReason }
    })
}

export const isTransition = (action) => TRANSITION_ACTIONS.includes(action)

/** Gerekçe geçerli mi (en az 3 harf / rakam). */
export const reasonOk = (s) => String(s || '').replace(/[^\p{L}\p{N}]/gu, '').length >= 3

/** Hata kodu -> i18n anahtarı (sunucu metni yerine açık Türkçe). Yoksa null. */
const ERROR_KEYS = {
  TARGETS_REQUIRED: 'cr.err.TARGETS_REQUIRED',
  DESCRIPTION_REQUIRED: 'cr.err.DESCRIPTION_REQUIRED',
  INVALID_TRANSITION: 'cr.err.INVALID_TRANSITION',
  IMPACT_ANALYSIS_REQUIRED: 'cr.err.IMPACT_ANALYSIS_REQUIRED',
  TARGETS_PENDING: 'cr.err.TARGETS_PENDING',
  CLOSE_BLOCKED: 'cr.err.CLOSE_BLOCKED',
  CHANGE_REQUEST_REQUIRED: 'cr.err.CHANGE_REQUEST_REQUIRED',
  CHANGE_REQUEST_NOT_IMPLEMENTABLE: 'cr.err.CHANGE_REQUEST_NOT_IMPLEMENTABLE',
  CHANGE_REQUEST_SCOPE: 'cr.err.CHANGE_REQUEST_SCOPE',
  CHANGE_REQUEST_NOT_FOUND: 'cr.err.CHANGE_REQUEST_NOT_FOUND',
  TARGET_NOT_FOUND: 'cr.err.TARGET_NOT_FOUND',
  IMPACT_ANALYSIS_NOT_FOUND: 'cr.err.IMPACT_ANALYSIS_NOT_FOUND',
  NOT_DRAFT: 'cr.err.NOT_DRAFT',
  NOT_EDITABLE: 'cr.err.NOT_EDITABLE',
  NOT_IN_ANALYSIS: 'cr.err.NOT_IN_ANALYSIS',
  NOT_IMPLEMENTING: 'cr.err.NOT_IMPLEMENTING',
  OWNER_NOT_MEMBER: 'cr.err.OWNER_NOT_MEMBER',
  BOARD_MEMBER_INVALID: 'cr.err.BOARD_MEMBER_INVALID',
  IMMUTABLE_FIELD: 'cr.err.IMMUTABLE_FIELD',
  INVALID_TARGET: 'cr.err.INVALID_TARGET',
  INVALID_PROPOSAL: 'cr.err.INVALID_PROPOSAL',
  INVALID_BASELINE: 'cr.err.INVALID_BASELINE',
  INVALID_ATTACHMENT: 'cr.err.INVALID_ATTACHMENT',
  COSMETIC_NOT_ALLOWED: 'cr.err.COSMETIC_NOT_ALLOWED',
  REASON_REQUIRED: 'cr.err.REASON_REQUIRED',
  TOO_MANY: 'cr.err.TOO_MANY',
  NO_CHANGE: 'cr.err.NO_CHANGE',
}
export const crErrorKey = (code) => (code && ERROR_KEYS[code]) || null
export const CR_ERROR_CODES = Object.keys(ERROR_KEYS)

/** Hatanın okunur metni: bilinen kod -> Türkçe/İngilizce mesaj; yoksa genel hata metni. */
export function crErrorText(err, t) {
  const key = crErrorKey(err?.code)
  if (key) return t(key, { status: err?.data?.status ? t(`cr.status.${err.data.status}`) : '' })
  return err?.message || ''
}

/** Derin bağ: `cr` talep kimliği, `tab` sekme. */
export const CR_TABS = [
  'general',
  'scope',
  'impact',
  'decision',
  'implementation',
  'discussion',
  'history',
]
export function crSearch({ cr, tab, extra } = {}) {
  const q = new URLSearchParams()
  if (cr) q.set('cr', cr)
  if (tab && tab !== 'general') q.set('tab', tab)
  for (const [k, v] of Object.entries(extra || {})) if (v) q.set(k, v)
  return q.toString()
}

/** Listeden talep açarken kullanılan başlangıç değerleri (URL parametrelerinden). */
export function prefillFromParams(params) {
  const g = (k) => params.get(k) || ''
  return {
    title: g('title'),
    originKind: g('originKind'),
    originRef: g('originRef'),
    originFindingId: g('originFindingId'),
    originTestRunId: g('originTestRunId'),
    targetType: g('targetType'),
    targetId: g('targetId'),
    // Ek hedefler ("tur:kimlik,tur:kimlik"): basarisiz kosumda test + dogruladigi gereksinimler.
    extraTargets: parseTargetList(g('targets')),
  }
}

/** Sihirbaz hedef turleri (12 §5.1): bunun disindaki kayit (orn. sozluk) talebe hedef olamaz. */
export const CR_TARGET_TYPES = ['requirement', 'testcase', 'documentNode']

/** "requirement:ID,testcase:ID" -> [{ entityType, entityId }] (gecersiz tur / bos kimlik atlanir, tekrarsiz). */
export function parseTargetList(raw) {
  const seen = new Set()
  const out = []
  for (const part of String(raw || '').split(',')) {
    const i = part.indexOf(':')
    if (i < 1) continue
    const entityType = part.slice(0, i)
    const entityId = part.slice(i + 1).trim()
    if (!CR_TARGET_TYPES.includes(entityType) || !entityId) continue
    const key = `${entityType}:${entityId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ entityType, entityId })
  }
  return out
}

const clip = (s, n) => {
  const x = String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
  return x.length > n ? `${x.slice(0, n - 1)}…` : x
}

/** Bulgudan "Degisiklik talebi ac": kaynak = gozden gecirme bulgusu, hedef = bulgunun ogesi (yoksa null). */
export function crSearchFromFinding(f) {
  if (!f?.id || !CR_TARGET_TYPES.includes(f.entityType) || !f.entityId) return null
  const q = new URLSearchParams({
    new: '1',
    originKind: 'review_finding',
    originFindingId: f.id,
    originRef: f.code || '',
    title: clip(`${f.code || ''} ${f.text || ''}`, 120),
    targetType: f.entityType,
    targetId: f.entityId,
  })
  return q.toString()
}

/**
 * Basarisiz / engelli kosumdan "Degisiklik talebi ac": kaynak = test basarisizligi, hedefler = test +
 * dogruladigi gereksinimler (Verifies baglari; yon: gereksinim -> test).
 */
export function crSearchFromRun({ run, test, links = [] }) {
  if (!run?.id || !test?.id) return null
  const reqIds = []
  for (const l of links) {
    if (l.type === 'Verifies' && l.toId === test.id && l.fromId && !reqIds.includes(l.fromId))
      reqIds.push(l.fromId)
  }
  const q = new URLSearchParams({
    new: '1',
    originKind: 'test_failure',
    originTestRunId: run.id,
    originRef: `${test.text_id || ''} #${run.seq ?? ''}`.trim(),
    title: clip(`${test.text_id || ''} ${test.title || ''}`, 120),
    targetType: 'testcase',
    targetId: test.id,
  })
  if (reqIds.length) q.set('targets', reqIds.map((id) => `requirement:${id}`).join(','))
  return q.toString()
}

/** Listede kaydedilmiş süzgeç (URL): status, q, mine, owner. */
export function filtersFromParams(params) {
  return {
    status: params.get('status') || '',
    q: params.get('q') || '',
    mine: params.get('mine') === '1',
    open: params.get('open') === '1',
    ownerId: params.get('owner') || '',
    priority: params.get('priority') || '',
    category: params.get('category') || '',
  }
}
