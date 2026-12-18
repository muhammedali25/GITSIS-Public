// ============================================================================
//  integrationUtils.js — Dış sistem bağlantıları arayüzünün saf yardımcıları (Adım 11, sözleşme 18):
//  köken denetimi (dış bağlantı YALNIZ tanımlı ucun kökenine giderse tıklanabilir), bağ durumu sınıfları,
//  uç formu ↔ istek gövdesi (anahtar yalnız yazılır), eşleme taslağı ↔ `mapping`, iş sınıfları, hata iletileri.
// ============================================================================
import { clearanceDisplay } from './clearance.js'
import { errorText } from './errors.js'

// --- Köken / güvenli bağlantı -----------------------------------------------------------------
export function originOf(url) {
  try {
    const u = new URL(String(url))
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : ''
  } catch {
    return ''
  }
}

/**
 * Dış bağlantı adresi: yalnız http(s) VE tanımlı ucun kökeniyle aynı köken ise döner; aksi halde null (düz
 * metin gösterilir). Dış sistemden gelen adres hiçbir zaman başka bir sunucuya götürmez.
 */
export function safeExternalUrl(url, baseUrl) {
  const o = originOf(url)
  return o && o === originOf(baseUrl) ? String(url) : null
}

// --- Bağ durumu -----------------------------------------------------------------------------------
export const isPendingLink = (l) => l?.state === 'pending_create' || l?.state === 'pending_verify'
export const isLiveJob = (j) => j?.status === 'pending' || j?.status === 'running'

/** Durum rozeti: anahtar (i18n), ton ve simge — durum yalnız renkle anlatılmaz. */
export function linkStateMeta(link) {
  switch (link?.state) {
    case 'pending_create':
      return { key: 'pending_create', tone: 'info', icon: '⟳' }
    case 'pending_verify':
      return { key: 'pending_verify', tone: 'info', icon: '⟳' }
    case 'linked':
      return { key: 'linked', tone: 'ok', icon: '✓' }
    case 'missing':
      return { key: 'missing', tone: 'warn', icon: '⚠' }
    case 'error':
      return { key: 'error', tone: 'err', icon: '✕' }
    default:
      return { key: 'unknown', tone: 'neutral', icon: '•' }
  }
}

/** Satır sütunu için özet: dış durum varsa o, kuyrukta ise "kuyrukta", hata / yok ise uyarı. */
export function externalCellOf(link) {
  if (!link) return null
  const m = linkStateMeta(link)
  if (m.key === 'pending_create' || m.key === 'pending_verify') return { kind: 'queued', ...m }
  if (m.key === 'error' || m.key === 'missing') return { kind: 'warn', ...m }
  return { kind: 'status', ...m, text: String(link.externalStatus || '') }
}

/** Birden çok bağdan satır için tek özet: uyarı > kuyrukta > durum. */
export function pickExternalCell(links) {
  const cells = (links || []).map(externalCellOf).filter(Boolean)
  return (
    cells.find((c) => c.kind === 'warn') ||
    cells.find((c) => c.kind === 'queued') ||
    cells[0] ||
    null
  )
}

// --- Kusur durum önerisi -------------------------------------------------------------------
/** Öneri yalnız mevcut kusur durumundan geçerli bir geçişse ve farklıysa gösterilir (kendiliğinden değişmez). */
export function usableSuggestion(link, defect, transitions) {
  const s = link?.suggestion
  if (!s || !defect || s === defect.status) return null
  return (transitions?.[defect.status] || []).includes(s) ? s : null
}

// --- Hata iletileri -------------------------------------------------------------------------------
/** 403 INTEGRATION_CLEARANCE: sınıf adıyla açık ileti. Diğer kodlar errorText'e düşer. */
export function integrationErrorText(err, t, fallback = '') {
  if (err?.code === 'INTEGRATION_CLEARANCE') {
    const c = err?.data?.ceiling
    return c != null
      ? t('int.err.INTEGRATION_CLEARANCE.ceiling', { n: clearanceDisplay(c, t) })
      : t('int.err.INTEGRATION_CLEARANCE')
  }
  if (err?.code === 'INVALID_PROFILE')
    return [t('int.err.INVALID_PROFILE'), err?.serverMessage].filter(Boolean).join(' ')
  if (err?.code === 'ENDPOINT_IN_USE' && err?.data?.bindings != null)
    return t('int.err.ENDPOINT_IN_USE.n', { n: err.data.bindings })
  if (err?.code === 'BINDING_IN_USE' && err?.data?.links != null)
    return t('int.err.BINDING_IN_USE.n', { n: err.data.links })
  return errorText(err, t, fallback)
}

// --- Uç formu ----------------------------------------------------------------------------------------
export const TIMEOUT_RANGE = [1, 120] // saniye (sunucu 1–120 sn)
export const blankEndpointForm = () => ({
  name: '',
  baseUrl: '',
  allowHttp: false,
  maxClearance: 1,
  timeoutSec: 15,
  isActive: true,
  credential: '',
  credentialAction: 'replace', // yeni uçta anahtar girilir; düzenlemede 'keep' | 'replace' | 'clear'
  caPem: '',
  caAction: 'keep', // 'keep' | 'replace' | 'remove'
  reason: '',
})
export function endpointToForm(ep) {
  return {
    ...blankEndpointForm(),
    name: ep.name || '',
    baseUrl: ep.baseUrl || '',
    allowHttp: Boolean(ep.allowHttp),
    maxClearance: ep.maxClearance ?? 1,
    timeoutSec: Math.round((ep.timeoutMs || 15000) / 1000),
    isActive: ep.isActive !== false,
    credentialAction: 'keep',
  }
}
/** Etkin CA eylemi: kayıtlı CA yokken boş metin "değişiklik yok" demektir. */
const caActionOf = (form, cur) =>
  form.caAction === 'replace' && !form.caPem.trim() && !cur?.hasCaPem ? 'keep' : form.caAction
const pemOk = (s) =>
  /-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(String(s || ''))
export const isPem = pemOk

/** Anahtarın yeniden girilmesi gereken değişiklik (sunucu: INTEGRATION_CREDENTIAL_REQUIRED) var mı? */
export function credentialReentryNeeded(form, cur) {
  if (!cur?.hasCredential) return false
  if (form.credentialAction !== 'keep') return false
  const originChanged = originOf(form.baseUrl) !== originOf(cur.baseUrl)
  const httpChanged = Boolean(form.allowHttp) !== Boolean(cur.allowHttp)
  const caChanged = caActionOf(form, cur) !== 'keep'
  return originChanged || httpChanged || caChanged
}

/** İstemci ön denetimi (sunucu esastır): ilk sorunun anahtarı ya da null. */
export function endpointProblem(form, cur) {
  if (!form.name.trim()) return 'name'
  const o = originOf(form.baseUrl)
  if (!o) return 'baseUrl'
  if (new URL(form.baseUrl).protocol === 'http:' && !form.allowHttp) return 'scheme'
  const sec = Number(form.timeoutSec)
  if (!Number.isInteger(sec) || sec < TIMEOUT_RANGE[0] || sec > TIMEOUT_RANGE[1]) return 'timeout'
  if (caActionOf(form, cur) === 'replace' && !pemOk(form.caPem)) return 'caPem'
  if (form.credentialAction === 'replace' && !form.credential.trim()) return 'credentialNew'
  if (credentialReentryNeeded(form, cur)) return 'credentialRequired'
  if (String(form.reason || '').replace(/[^\p{L}\p{N}]/gu, '').length < 3) return 'reason'
  return null
}

/** İstek gövdesi: düzenlemede yalnız değişen alanlar (+ version, reason); anahtar yalnız değişirse gider. */
export function endpointBody(form, cur) {
  const body = { reason: form.reason.trim() }
  const set = (k, v, was) => {
    if (!cur || v !== was) body[k] = v
  }
  if (!cur) body.kind = 'openproject'
  set('name', form.name.trim(), cur?.name)
  set('baseUrl', form.baseUrl.trim(), cur?.baseUrl)
  set('allowHttp', Boolean(form.allowHttp), Boolean(cur?.allowHttp))
  set('maxClearance', Number(form.maxClearance), cur?.maxClearance)
  set('timeoutMs', Number(form.timeoutSec) * 1000, cur?.timeoutMs)
  set('isActive', Boolean(form.isActive), cur?.isActive !== false)
  if (form.credentialAction === 'replace') body.credential = form.credential
  else if (form.credentialAction === 'clear') body.credential = ''
  const ca = caActionOf(form, cur)
  if (ca === 'replace') body.caPem = form.caPem.trim()
  else if (ca === 'remove') body.caPem = ''
  if (cur) body.version = cur.version
  return body
}

// --- İş sınıfları ----------------------------------------------------------------------------------
/** Kuyruk sekmeleri: bekleyen (yeni), başarısız (hata aldı, yeniden denenecek), ölü, tamamlanan. */
export const JOB_GROUPS = ['pending', 'failed', 'dead', 'done']
export function jobGroupOf(j) {
  if (j?.status === 'dead') return 'dead'
  if (j?.status === 'done') return 'done'
  return j?.lastError || j?.lastErrorCode || Number(j?.attempts) > 0 ? 'failed' : 'pending'
}
export function groupJobs(jobs) {
  const out = { pending: [], failed: [], dead: [], done: [] }
  for (const j of jobs || []) out[jobGroupOf(j)].push(j)
  return out
}

// --- Bağlama eşlemesi (mapping) taslağı ---------------------------------------------------------
export const blankMappingDraft = () => ({
  requirementTypes: {},
  defaultTypeId: '',
  defectTypeId: '',
  severityPriority: {},
  statusSuggestions: [],
  commentOnChange: false,
  pullIntervalMinutes: '',
})
export function mappingToDraft(m) {
  const d = blankMappingDraft()
  if (!m || typeof m !== 'object') return d
  d.requirementTypes = { ...(m.requirementTypes || {}) }
  d.defaultTypeId = m.defaultTypeId ?? ''
  d.defectTypeId = m.defectTypeId ?? ''
  d.severityPriority = { ...(m.severityPriority || {}) }
  d.statusSuggestions = Object.entries(m.statusSuggestions || {}).map(([name, status]) => ({
    name,
    status,
  }))
  d.commentOnChange = Boolean(m.commentOnChange)
  d.pullIntervalMinutes = m.pullIntervalMinutes ?? ''
  return d
}
const filled = (v) => v !== undefined && v !== null && String(v).trim() !== ''
export function draftToMapping(d) {
  const out = {}
  const rt = Object.fromEntries(
    Object.entries(d.requirementTypes || {})
      .filter(([, v]) => filled(v))
      .map(([k, v]) => [k, String(v).trim()]),
  )
  if (Object.keys(rt).length) out.requirementTypes = rt
  if (filled(d.defaultTypeId)) out.defaultTypeId = String(d.defaultTypeId).trim()
  if (filled(d.defectTypeId)) out.defectTypeId = String(d.defectTypeId).trim()
  const sp = Object.fromEntries(
    Object.entries(d.severityPriority || {})
      .filter(([, v]) => filled(v))
      .map(([k, v]) => [k, String(v).trim()]),
  )
  if (Object.keys(sp).length) out.severityPriority = sp
  const ss = {}
  for (const r of d.statusSuggestions || [])
    if (filled(r.name) && r.status) ss[r.name.trim()] = r.status
  if (Object.keys(ss).length) out.statusSuggestions = ss
  if (d.commentOnChange) out.commentOnChange = true
  if (filled(d.pullIntervalMinutes)) out.pullIntervalMinutes = Number(d.pullIntervalMinutes)
  return out
}
export const mappingDirty = (draft, saved) =>
  JSON.stringify(draftToMapping(draft)) !== JSON.stringify(draftToMapping(mappingToDraft(saved)))
const isId = (v) => /^[A-Za-z0-9_-]{1,64}$/.test(String(v))
/** Sunucu doğrulamasının ön denetimi: ilk geçersiz alanın anahtarı ya da null. */
export function mappingProblem(d) {
  for (const [k, v] of Object.entries(d.requirementTypes || {}))
    if (filled(v) && !isId(v)) return `type:${k}`
  for (const k of ['defaultTypeId', 'defectTypeId']) if (filled(d[k]) && !isId(d[k])) return k
  for (const [k, v] of Object.entries(d.severityPriority || {}))
    if (filled(v) && !isId(v)) return `severity:${k}`
  if (filled(d.pullIntervalMinutes)) {
    const n = Number(d.pullIntervalMinutes)
    if (!Number.isInteger(n) || n < 1 || n > 1440) return 'pullIntervalMinutes'
  }
  const seen = new Set()
  for (const r of d.statusSuggestions || []) {
    const n = String(r.name || '').trim()
    if (!n) continue
    if (seen.has(n)) return 'status:duplicate'
    seen.add(n)
  }
  return null
}
export const isExternalProjectId = (v) => /^[A-Za-z0-9_-]{1,64}$/.test(String(v || ''))
export const isWorkPackageNumber = (v) => /^[1-9][0-9]{0,15}$/.test(String(v || '').trim())
