// ============================================================================
//  apiClient.js  —  Yeni kurumsal backend (Express + Prisma + PostgreSQL) icin
//  TEK HTTP cikis noktasi. Taban yol: <API_URL>/api
//  json-server DEGIL; kalici, proje-bazli REST API'ye baglanir.
// ============================================================================
import axios from 'axios'
import { emitNotice, muteLockedNotices, API_ERROR_EVENT } from '../utils/notify.js'
import { errorKeyForCode } from '../utils/errors.js'
import { translate } from '../i18n/translate.js'
import { ruleSentence, RULE_ERROR_CODES } from '../utils/ruleSentence.js'
import { clearReadCache } from '../utils/readCache.js'
import { emitDataWritten } from '../utils/dataEvents.js'
import { beginRequest, endRequest } from '../utils/requestActivity.js'
import { askChangeReason } from '../utils/changeReason.js'
import { roleKeysOf } from '../utils/roles.js'
import {
  CSRF_HEADERS,
  hasLegacyRefreshToken,
  readProfile,
  readSession,
  takeLegacyRefreshToken,
  writeSession,
} from './sessionStore.js'

const BASE_URL = '/api'

export const http = axios.create({
  baseURL: BASE_URL,
  // headers: { 'Content-Type': 'application/json' },
  timeout: 20000,
})

// Oturum gecersizlesince tum uygulamaya bildir (AuthContext dinler -> Login).
// `reason`: 'expired' (varsayilan) | 'revoked' (SESSION_REVOKED: parola/rol degisti).
function emitSessionExpired(reason = 'expired') {
  window.dispatchEvent(new CustomEvent('gitsis:auth-expired', { detail: { reason } }))
}

// --- Tek-seferlik (single-flight) sessiz yenileme (Issue #89) --------------
//  Ayni anda birden fazla 401 gelirse yalnizca 1 refresh istegi gider; digerleri
//  ayni promise'i bekler (AC). Refresh cagrisi AYRI bir Axios cagrisi kullanir
//  ki kendi 401'i yeniden refresh'i tetiklemesin (sonsuz dongu yok).
const refreshes = new Map()

function actorChanged() {
  return Object.assign(new axios.CanceledError('Request actor changed'), { actorChanged: true })
}

function checkActor(expectedActorId, session = readSession()) {
  if (expectedActorId != null && expectedActorId !== session?.id) throw actorChanged()
}

// T2-D: yenileme belirteci HttpOnly cerezdedir; istek GOVDESIZ gider, cerezi
// tarayici ekler. `X-Requested-With` sunucunun cerezli istekte aradigi CSRF
// basligidir. Eski surumden kalan belirtec varsa BIR KEZ govdeyle gonderilir
// (sunucu yaniti cereze gecirir).
const REFRESH_RETRY_MS = 300
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function postRefresh(legacyToken) {
  return axios.post('/api/auth/refresh', legacyToken ? { refreshToken: legacyToken } : undefined, {
    withCredentials: true,
    headers: { ...CSRF_HEADERS },
  })
}

// Yetkiyi belirleyen oturum alanları. Alanı taşımayan eski oturumda tek rol geçerlidir.
const accessFingerprint = (user) =>
  JSON.stringify([
    user.roleKey ?? null,
    [...roleKeysOf(user)].sort(),
    user.permissions ?? null,
    user.capabilities ?? null,
  ])

async function doRefresh(expectedActorId, { crossTabLock = false } = {}) {
  const s = readSession()
  checkActor(expectedActorId, s)
  if (!s) {
    writeSession(null)
    emitSessionExpired()
    throw new Error('oturum yok')
  }
  const legacyToken = takeLegacyRefreshToken()
  let res
  try {
    try {
      res = await postRefresh(legacyToken)
    } catch (first) {
      // Web Locks olmayan tarayicida iki sekme ayni cerezle ayni anda yenileyebilir:
      // kaybeden 401 alir ama tarayicidaki cerez artik kazananin yenisidir -> bir kez daha dene.
      if (crossTabLock || legacyToken || first?.response?.status !== 401) throw first
      await wait(REFRESH_RETRY_MS)
      checkActor(expectedActorId)
      if (!readProfile()) throw first
      res = await postRefresh(null)
    }
  } catch (e) {
    if (e?.actorChanged) throw e
    checkActor(expectedActorId)
    // Oturum YALNIZ refresh ucu 401/403 (ya da 400: tarayicida cerez kalmamis,
    // or. 7 gunluk sure doldu) dondurdugunde silinir; ag hatasinda (cevap yok /
    // 5xx / 429) oturum korunur.
    const st = e?.response?.status
    if (st === 400 || st === 401 || st === 403) {
      writeSession(null)
      emitSessionExpired(e?.response?.data?.code === 'SESSION_REVOKED' ? 'revoked' : 'expired')
    }
    // 423: hesap kilitli. Oturum korunur; kilit süresince tek bildirim, istekler yenileme denemez.
    if (st === 423) noteRefreshLocked(e)
    throw e
  }
  checkActor(expectedActorId)
  const { accessToken, user } = res.data || {}
  if (expectedActorId != null && user?.id && user.id !== expectedActorId) throw actorChanged()
  if (!accessToken) {
    writeSession(null)
    emitSessionExpired()
    throw new Error('Invalid refresh response')
  }
  // Depo bu arada degismis olabilir (baska sekme): guncel ozetin ustune yaz.
  const profile = writeSession({
    ...(readProfile() || s),
    ...(user || {}),
    // Eski sunucudan dil gelmezse depodaki eski tercihi güncel sanma.
    language: user?.language,
    ...(res.data.capabilities ? { capabilities: res.data.capabilities } : {}),
    ...(user?.id ? { id: user.id } : {}),
    // Sunucu her yenilemede guncel bayragi verir (zorunlu parola degisimi).
    ...(typeof res.data?.mustChangePassword === 'boolean'
      ? { mustChangePassword: res.data.mustChangePassword }
      : {}),
    accessToken,
  })
  window.dispatchEvent(new CustomEvent('gitsis:auth-refreshed', { detail: profile }))
  if (user && accessFingerprint(s) !== accessFingerprint({ ...s, ...user })) {
    window.dispatchEvent(new CustomEvent('gitsis:permissions-changed'))
  }
  return { accessToken }
}

// AUTH-32: refresh token DONER (tek kullanimlik) ve cerez tum sekmelerde ORTAKTIR;
// iki sekme ayni anda yenilerse kaybeden 401 alirdi. Yenileme sekmeler arasi
// Web Locks ile siralanir: kilidi alan sekme tarayicidaki GUNCEL cerezle yeniler.
async function refreshAcrossTabs(expectedActorId) {
  checkActor(expectedActorId)
  const locks = typeof navigator !== 'undefined' ? navigator.locks : null
  if (locks?.request) {
    return locks.request('gitsis-token-refresh', () =>
      doRefresh(expectedActorId, { crossTabLock: true }),
    )
  }
  return doRefresh(expectedActorId)
}

// R6: /api/auth/refresh 423 (hesap kilitli, giriş kilidiyle aynı gövde + Retry-After). Her isteğin
// ayrı 423 hata bildirimi yerine BİR kez "bekleyin: N dakika" gösterilir; kilit süresince aynı
// hata bildirimleri bastırılır ve yenileme yeniden denenmez (aynı hata döner).
let refreshLock = { until: 0, err: null }
function noteRefreshLocked(e) {
  const secs =
    parseRetryAfter(e?.response?.data?.retryAfter ?? e?.response?.headers?.['retry-after']) || 60
  const now = Date.now()
  const fresh = now >= refreshLock.until
  e.refreshLocked = true
  refreshLock = { until: now + secs * 1000, err: e }
  if (fresh) {
    emitNotice('toast.raw', 'error', {
      text: `${translate('login.lockout')} ${translate('tur2.auth.lockMinutes', { n: Math.ceil(secs / 60) })}`,
    })
  }
  muteLockedNotices(
    [translate('hz.err.account_locked'), e?.response?.data?.error],
    refreshLock.until,
  )
}

function ensureRefresh(expectedActorId) {
  if (refreshLock.err && Date.now() < refreshLock.until) return Promise.reject(refreshLock.err)
  const actor = expectedActorId ?? readSession()?.id
  if (!refreshes.has(actor)) {
    refreshes.set(
      actor,
      refreshAcrossTabs(actor).finally(() => refreshes.delete(actor)),
    )
  }
  return refreshes.get(actor)
}

/**
 * Uygulama acilisi: depoda oturum ozeti var ama bu sekmenin belleginde erisim
 * belirteci yoksa (sayfa yenilendi / yeni sekme / eski surumden gecis) cerezle
 * sessizce yeniler. Sonuc: 'none' (oturum yok) | 'ready' | 'ended' (Login) |
 * 'offline' (sunucuya ulasilamadi; oturum ozeti korunur).
 */
export async function bootstrapSession() {
  const s = readSession()
  if (!s) return 'none'
  // Eski surumden kalan yenileme belirteci bekliyorsa hemen cereze gecilir.
  if (s.accessToken && !hasLegacyRefreshToken()) return 'ready'
  try {
    await ensureRefresh()
    return 'ready'
  } catch {
    return readProfile() ? 'offline' : 'ended'
  }
}

// Cagiran bilesenin kendi mesajini gosterdigi 403 kodlari (genel toast YOK).
const SELF_REPORTED_403 = [
  'FOUR_EYES',
  'LOCKED_PARENT',
  'HIDDEN_DESCENDANTS',
  'AI_CLEARANCE',
  'WORKFLOW_ROLE',
  'INTEGRATION_CLEARANCE',
]

// Giriş ve parola sıfırlama formları 403'ü kendi iletisiyle gösterir (genel bildirim YOK).
const AUTH_FORM_URL = /\/auth\/(?:login|password-reset)(?:[/?#]|$)/

// Oy uclarinin imza protokolu kodlari (401) — oturum suresi dolumu degildir.
const SIGNATURE_CODES = ['SIGNATURE_REQUIRED', 'SIGNATURE_INVALID']

// Beklenen 5xx kodlari: hata degil, normal durumdur (AI servisi kurulumda kapali).
const EXPECTED_5XX_CODES = [
  'AI_DISABLED',
  // Adım 11: dış sistem bağlantı hataları ağ geçidi hatasıdır (502/503/504); ekranda çevrilmiş ileti gösterilir.
  'INTEGRATION_AUTH',
  'INTEGRATION_TIMEOUT',
  'INTEGRATION_UNREACHABLE',
  'INTEGRATION_DNS',
  'INTEGRATION_TLS',
  'INTEGRATION_REDIRECT',
  'INTEGRATION_RESPONSE_TOO_LARGE',
  'INTEGRATIONS_DISABLED',
]

/** Hata kodu etiketi gosterilmeli mi? Yalniz beklenmeyen sunucu hatalari (5xx). */
export function isUnexpectedFailure(status, code, url = '') {
  if (!status || status < 500) return false
  if (code && EXPECTED_5XX_CODES.includes(code)) return false
  // Arka plan saglik yoklamasi (AI): kullanici bir sey yapmadi, hata gostermeyiz.
  if (/\/ai\/(?:health|ask\/availability|test-draft\/availability)(\?|$)/.test(url || ''))
    return false
  return true
}

// Kısa ömürlü okuma önbelleği (utils/readCache.js): GET olmayan her istek başlarken VE bittiğinde
// önbelleği boşaltır; kaydet → yenile hiçbir zaman eski yanıtı okumaz. Yalnız sunucuda yazmadığı
// belgelenmiş okuma POST'ları (sorgu, matris, çözümleme, önizleme) önbelleğe dokunmaz.
const READ_ONLY_POST =
  /\/(?:reports\/link-matrix|query(?:\/validate)?|rich-text\/resolve|editability|links\/check-bulk|resolve-codes)(?:[/?#]|$)/
export function isWriteRequest(config) {
  const method = String(config?.method || 'get').toLowerCase()
  if (method === 'get' || method === 'head' || method === 'options') return false
  return !(method === 'post' && READ_ONLY_POST.test(String(config?.url || '')))
}
// Uçuştaki istek sayısı (utils/requestActivity.js): açılışta proje koleksiyonları sayfanın kendi
// istekleri bitene dek ertelenir. Yalnız sayılan istek düşülür (işaret yapılandırmada).
const COUNTED = Symbol('gitsisCounted')
const settle = (config) => {
  if (config?.[COUNTED]) {
    config[COUNTED] = false
    endRequest()
  }
}
http.interceptors.request.use((config) => {
  if (isWriteRequest(config)) clearReadCache()
  if (!config[COUNTED]) {
    config[COUNTED] = true
    beginRequest()
  }
  return config
})
http.interceptors.response.use(
  (res) => {
    settle(res?.config)
    if (isWriteRequest(res?.config)) {
      clearReadCache()
      // Önbellek boşaldıktan SONRA: dinleyen sayaçlar taze veriyi okur.
      emitDataWritten(res.config.url)
    }
    return res
  },
  (err) => {
    settle(err?.config)
    if (isWriteRequest(err?.config)) clearReadCache()
    return Promise.reject(err)
  },
)

// Her istege, varsa oturum access token'ini Authorization basligi olarak ekler.
http.interceptors.request.use((config) => {
  const s = readSession()
  checkActor(config.expectedActorId, s)
  if (config.expectedActorId != null && !config._gitsisActorAdapter) {
    const adapter = axios.getAdapter(config.adapter ?? http.defaults.adapter)
    config.adapter = (dispatchConfig) => {
      checkActor(dispatchConfig.expectedActorId)
      return adapter(dispatchConfig)
    }
    config._gitsisActorAdapter = true
  }
  config._gitsisActorId = s?.id || null
  if (s?.accessToken) config.headers.Authorization = `Bearer ${s.accessToken}`
  return config
})

// Token gecersiz/suresi dolduysa: sessizce yenile (_retried ile tek deneme),
// basarisizsa oturumu temizle -> Login ekranina don. Oturumsuz istekler (Login
// sayfasindaki giris denemesi) icin sessizce hata firlat — sonsuz dongu yok.
http.interceptors.response.use(
  (res) => res,
  async (err) => {
    const status = err?.response?.status
    const cfg = err?.config
    const expectedActorId = cfg?.expectedActorId
    if (expectedActorId != null && expectedActorId !== readSession()?.id) {
      if (status === 401) throw actorChanged()
      return Promise.reject(err)
    }
    // Destek icin istek kimligini (govde `requestId` / X-Request-Id) duyur.
    //  "Hata kodu" etiketi YALNIZ beklenmeyen hatalar (5xx) icindir: islenen 4xx
    //  yanitlari ve beklenen durumlar (AI kapali, AI saglik yoklamasi) kullaniciya
    //  hata olarak gosterilmez.
    const rid = err?.response?.data?.requestId || err?.response?.headers?.['x-request-id']
    if (rid && isUnexpectedFailure(status, err?.response?.data?.code, cfg?.url)) {
      window.dispatchEvent(
        new CustomEvent(API_ERROR_EVENT, {
          detail: { requestId: String(rid), status, code: err?.response?.data?.code },
        }),
      )
    }
    const hadSession = Boolean(readSession())
    // Elektronik imza: bu iki 401 OTURUM sorunu DEGIL (parola istemi / yanlis
    // parola). Oturumu silmeyiz, yenileme de denemeyiz; cagiran bilesen ele alir.
    const errCode = err?.response?.data?.code
    if (status === 401 && SIGNATURE_CODES.includes(errCode)) return Promise.reject(err)
    // Parola degistirme: yanlis mevcut parola 401 donebilir — bu bir OTURUM
    // sorunu degil; oturumu silmeden formda gosterilir.
    if (status === 401 && /\/auth\/change-password$/.test(cfg?.url || '')) {
      return Promise.reject(err)
    }
    // Oturum sunucuda sonlandirildi (parola/rol degisti, tum cihazlardan cikis):
    // yenileme DENENMEZ — dogrudan Login + aciklayici mesaj.
    if (status === 401 && errCode === 'SESSION_REVOKED') {
      if (hadSession) {
        writeSession(null)
        emitSessionExpired('revoked')
      }
      return Promise.reject(err)
    }
    if (status === 401 && hadSession && cfg && !cfg._retried) {
      cfg._retried = true
      // Istek eski token'la gitti ama depodaki token degismisse (baska sekme
      // yeniledi) yenileme yapmadan yeni token ile tekrar dene.
      const used = cfg.headers?.Authorization
      const cur = readSession()?.accessToken
      if (cur && used && used !== `Bearer ${cur}`) return http(cfg)
      try {
        await ensureRefresh(expectedActorId)
        checkActor(expectedActorId)
        return http(cfg)
      } catch (refreshErr) {
        // Oturumu silme/duyurma karari doRefresh'te (yalniz 401/403).
        return Promise.reject(refreshErr)
      }
    }
    if (status === 401 && hadSession) {
      writeSession(null)
      emitSessionExpired()
    }
    // Issue #103: proje erisimi kalktiysa (uyelikten cikarildi) calisma alanini
    // kapat — ProjectSelect yalnizca uye olunan projeleri tekrar listeler.
    if (status === 403 && err?.response?.data?.code === 'PROJECT_ACCESS_DENIED') {
      const match = String(err?.config?.url || err?.response?.config?.url || '').match(
        /(?:^|\/)projects\/([^/?#]+)/,
      )
      let projectId = null
      try {
        if (match) projectId = decodeURIComponent(match[1])
      } catch {
        /* invalid path stays unscoped */
      }
      window.dispatchEvent(
        new CustomEvent('gitsis:project-access-denied', {
          detail: { projectId, actorId: cfg?._gitsisActorId || null },
        }),
      )
    } else if (status === 403 && err?.response?.data?.code === 'PASSWORD_CHANGE_REQUIRED') {
      // Zorunlu parola degisimi: genel "yetki yok" toast'i yaniltici olurdu;
      // AuthContext dinler ve tam ekran parola degistirme formuna yonlendirir.
      window.dispatchEvent(new CustomEvent('gitsis:password-change-required'))
    } else if (status === 403 && SELF_REPORTED_403.includes(err?.response?.data?.code)) {
      // Dort-goz ilkesi / kilitli ust kayit / gizli alt kayit / AI gizlilik:
      // cagiran bilesen acik bir mesaj gosterir; genel "yetki yok" bildirimi
      // yaniltici olurdu.
    } else if (status === 403 && !AUTH_FORM_URL.test(cfg?.url || '')) {
      // Backend izinleri sunucuda uygular: sessiz basarisizlik olmasin.
      emitNotice('toast.forbidden')
    }
    return Promise.reject(err)
  },
)

// Gözden geçirmeye gönderilmiş dokümanda gerekçe isteyen yanıt: nedeni bir kez sorar ve aynı isteği
// yineler. Kendi not alanı olan çağıran `{ ownNote: true }` geçer. Vazgeçilirse özgün hata
// `cancelled` işaretiyle döner; pencereyi kapatan kişiye ayrıca hata gösterilmez.
http.interceptors.response.use(
  (res) => res,
  async (err) => {
    const cfg = err?.config
    const data = err?.response?.data
    const asks =
      err?.response?.status === 400 &&
      data?.code === 'CHANGE_NOTE_REQUIRED' &&
      data?.policy === 'review'
    // `cancelled`: istek yenilenmiş belirteçle yinelendiyse aynı hata iç zincirden bir kez daha gelir.
    if (!asks || !cfg || err.cancelled || cfg.ownNote || cfg._noteRetried)
      return Promise.reject(err)
    const reason = await askChangeReason()
    if (!reason) {
      err.cancelled = true
      return Promise.reject(err)
    }
    // Pencere açıkken oturum başka kişiye geçtiyse istek onun adına gitmez.
    checkActor(cfg.expectedActorId ?? cfg._gitsisActorId)
    cfg._noteRetried = true
    // Neden yazılırken erişim belirteci dolmuş olabilir: yineleme bir kez daha yenileyebilir.
    cfg._retried = false
    cfg.headers['X-Change-Note'] = encodeURIComponent(reason)
    return http(cfg)
  },
)

// Hata mesajlarini backend'in {error} govdesinden okunakli hale getir.
export function toError(err) {
  // Yanıt yoksa (zaman aşımı ECONNABORTED / ETIMEDOUT, ağ hatası) taşıma katmanı kodu korunur:
  // çağıranlar zaman aşımını koddan tanır; ham İngilizce axios metni gösterilmez.
  const transportCode = !err?.response && typeof err?.code === 'string' ? err.code : null
  const code = err?.response?.data?.code || transportCode || null
  const timedOut = transportCode === 'ECONNABORTED' || transportCode === 'ETIMEDOUT'
  const serverMessage = err?.response?.data?.error || null
  // Bilinen hata kodu -> arayuz dilinde mesaj (ASCII/ingilizce sunucu metni yerine);
  // bilinmeyen kod -> sunucu metni oldugu gibi. Yanit hic yoksa (ag) cevrilmis genel mesaj.
  const key = errorKeyForCode(code)
  // Bag kurali ihlali: cumle yapisal `rule` nesnesinden arayuz dilinde kurulur (sunucu ASCII metni yedek).
  const ruleMsg =
    !key && RULE_ERROR_CODES.includes(code)
      ? ruleSentence(code, err?.response?.data?.rule, serverMessage || '')
      : ''
  const msg = key
    ? translate(key)
    : ruleMsg ||
      serverMessage ||
      (err?.response
        ? translate('err.SERVER_ERROR')
        : timedOut
          ? translate('tur2.err.TIMEOUT')
          : err?.message === 'Network Error'
            ? translate('err.NETWORK_ERROR')
            : err?.message || translate('err.SERVER_ERROR'))
  const e = new Error(msg)
  if (serverMessage) e.serverMessage = serverMessage
  e.status = err?.response?.status
  e.code = code
  // İptal (AbortController): çağıran `isAbort` ile ayırt eder; kullanıcıya hata gösterilmez.
  if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') {
    e.name = 'CanceledError'
    e.code = 'ERR_CANCELED'
    if (err.actorChanged) e.actorChanged = true
  }
  // Yapisal hata yukleri (ornegin CITATIONS_EXPOSED.requirements) icin.
  e.data = err?.response?.data || null
  // Destek icin istek kimligi: govdedeki `requestId` ya da X-Request-Id basligi.
  const rid = err?.response?.data?.requestId || err?.response?.headers?.['x-request-id'] || null
  if (rid) e.requestId = String(rid)
  // Giris kilidi (429/423): bekleme suresi govdeden (`retryAfter`) ya da
  // `Retry-After` basligindan, saniye olarak.
  const ra = parseRetryAfter(
    err?.response?.data?.retryAfter ?? err?.response?.headers?.['retry-after'],
  )
  if (ra != null) e.retryAfter = ra
  if (err?.refreshLocked) e.refreshLocked = true
  // Gerekçe penceresi kapatıldı: çağıran hata iletisi göstermez.
  if (err?.cancelled) e.cancelled = true
  return e
}

/** `retryAfter` / `Retry-After` degerini (saniye ya da HTTP tarihi) saniyeye cevirir. */
export function parseRetryAfter(raw) {
  if (raw === undefined || raw === null || raw === '') return null
  const n = Number(raw)
  if (Number.isFinite(n)) return n > 0 ? Math.ceil(n) : null
  const when = Date.parse(String(raw))
  if (Number.isFinite(when)) {
    const secs = Math.ceil((when - Date.now()) / 1000)
    return secs > 0 ? secs : null
  }
  return null
}

/**
 * F2-6: sunucu sayfasız listeyi üst sınırda keserse `X-List-Truncated: true` (+ `X-List-Limit`)
 * gönderir. Aynı kaynaklı istekte başlık okunabilir (CORS expose gerekmez). Dizi yanıtına
 * sayılamayan `truncated` / `truncatedLimit` alanları eklenir; dizi olarak kullanım değişmez.
 */
export function markTruncated(data, headers) {
  const flag = headers?.['x-list-truncated'] ?? headers?.get?.('x-list-truncated')
  if (Array.isArray(data) && String(flag) === 'true') {
    const limit = Number(headers?.['x-list-limit'] ?? headers?.get?.('x-list-limit'))
    Object.defineProperty(data, 'truncated', { value: true })
    Object.defineProperty(data, 'truncatedLimit', { value: Number.isFinite(limit) ? limit : null })
  }
  return data
}

export async function get(path, params, config) {
  try {
    // config: örn. { signal } — iptal edilebilir istekler (arama paleti).
    const res = await http.get(path, config ? { params, ...config } : { params })
    return markTruncated(res?.data, res?.headers)
  } catch (err) {
    throw toError(err)
  }
}
export async function post(path, body, config) {
  try {
    const { data } = await http.post(path, body, config)
    return data
  } catch (err) {
    throw toError(err)
  }
}
export async function put(path, body, config) {
  try {
    const { data } = await http.put(path, body, config)
    return data
  } catch (err) {
    throw toError(err)
  }
}
export async function patch(path, body, config) {
  try {
    const { data } = await (config ? http.patch(path, body, config) : http.patch(path, body))
    return data
  } catch (err) {
    throw toError(err)
  }
}
export async function del(path, body, config) {
  try {
    const options = body === undefined ? config : { ...config, data: body }
    const { data } = await http.delete(path, options)
    return data
  } catch (err) {
    throw toError(err)
  }
}

/** Backend erisilebilir mi? (baglanti testi) */
export async function ping() {
  try {
    await get('/health')
    return true
  } catch {
    return false
  }
}

// Dosya beklenen yanıtlarda sunucunun JSON hata raporu da Blob olarak gelir.
async function toFileError(err, maxBytes = Infinity) {
  const data = err?.response?.data
  const type = data?.type || err?.response?.headers?.['content-type'] || ''
  if (typeof data?.text === 'function' && (data.size ?? 0) <= maxBytes && /json/i.test(type)) {
    try {
      err.response.data = JSON.parse(await data.text())
    } catch {
      // Okunamayan gövdede HTTP durumu ve istek kimliği korunur.
    }
  }
  return toError(err)
}

// TraceabilityImportPage.jsx icin dosya yukleme fonksiyonu. FormData ile multipart/form-data gonderir.
export async function upload(path, formData, config = {}) {
  try {
    const { data } = await http.post(path, formData, {
      ...config,
      headers: {
        // Axios multipart/form-data'yi kendisi ayarlar; biz Content-Type'i undefined yaparsak, Axios boundary'yi otomatik ekler.
        'Content-Type': undefined,
        ...(config.headers || {}),
      },
    })
    return data
  } catch (err) {
    // Yükleme hatasında en çok 1 MiB JSON çöz. Büyük gövdeyi Blob olarak koru.
    if (config.responseType === 'blob') throw await toFileError(err, 1024 * 1024)
    throw toError(err)
  }
}

/**
 * Dosya indirir (Blob). Authorization basligi interceptor ile eklendigi icin
 * dogrudan <a href> kullanilamaz; icerik Blob olarak alinip cagiran tarafta
 * object URL'e cevrilir.
 */
export async function downloadBlob(path, config = {}) {
  try {
    const res = await http.get(path, { ...config, responseType: 'blob' })
    return res.data
  } catch (err) {
    throw toError(err)
  }
}

/** Content-Disposition basligindan dosya adini okur (filename* ve filename). */
export function filenameFromDisposition(header) {
  if (!header) return null
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header)
  if (star) {
    try {
      return decodeURIComponent(star[1].trim())
    } catch {
      /* duz filename'e dus */
    }
  }
  const plain = /filename\s*=\s*"([^"]+)"/.exec(header) || /filename\s*=\s*([^;]+)/.exec(header)
  return plain ? plain[1].trim() : null
}

/**
 * downloadBlob + dosya adi: { blob, filename, contentType, headers }. Dosya adi
 * Content-Disposition'dan gelir; yoksa `fallbackName` kullanilir.
 */
export async function downloadFile(path, { fallbackName = 'download', ...config } = {}) {
  try {
    const res = await http.get(path, { timeout: 120000, ...config, responseType: 'blob' })
    return {
      blob: res.data,
      filename: filenameFromDisposition(res.headers?.['content-disposition']) || fallbackName,
      contentType: res.headers?.['content-type'] || res.data?.type || '',
      // Yanit basliklari (ornegin X-Template-Source): kucuk harfli ad -> deger.
      headers: res.headers || {},
    }
  } catch (err) {
    throw await toFileError(err)
  }
}
