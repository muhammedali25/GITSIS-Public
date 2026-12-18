// ============================================================================
//  sessionStore.js — Tarayıcıdaki oturum bilgisinin TEK okuma / yazma noktası.
//
//  T2-D: belirteçler tarayıcı deposuna YAZILMAZ.
//   - Yenileme belirteci yalnız sunucunun verdiği HttpOnly çerezdedir
//     (`gitsis_rt`, SameSite=Strict, Path=/api/auth); betik onu okuyamaz.
//   - Erişim belirteci (15 dk) yalnız bu modülün belleğindedir; sayfa
//     yenilenince / yeni sekmede çerezle sessizce yeniden alınır.
//   - localStorage'da yalnız belirteç İÇERMEYEN kullanıcı özeti kalır (ad, rol,
//     izin matrisi): sekmeler arası çıkış / kullanıcı değişimi bunun `storage`
//     olayıyla duyulur ve açılışta "yenileme denenmeli mi" ipucudur.
//
//  Sessiz geçiş: eski sürümün depoya yazdığı `accessToken` / `refreshToken`
//  alanları ilk okumada belleğe alınır ve depodan SİLİNİR; eski yenileme
//  belirteci bir kez gövdeyle kullanılır (sunucu çereze geçirir), sonra atılır.
// ============================================================================
export const SESSION_KEY = 'gitsis_auth_session'
export const CSRF_HEADERS = { 'X-Requested-With': 'gitsis' }

let memory = { actorId: null, accessToken: null }
let legacy = { actorId: null, refreshToken: null }

function forget() {
  memory = { actorId: null, accessToken: null }
  legacy = { actorId: null, refreshToken: null }
}

function readRaw() {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null
  } catch {
    return null
  }
}

function storeProfile(profile) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(profile))
  } catch {
    /* depo kapalı / dolu: oturum bu sekmenin belleğinde sürer */
  }
}

/** Belirteç içermeyen kullanıcı özeti (depodaki hâl). Oturum yoksa null. */
export function readProfile() {
  const raw = readRaw()
  if (!raw) {
    forget()
    return null
  }
  if (!('accessToken' in raw) && !('refreshToken' in raw) && !('clearanceLevel' in raw)) return raw
  // Eski sürümden kalan belirteçler: belleğe al, depodan sil.
  const { accessToken, refreshToken, ...profile } = raw
  delete profile.clearanceLevel
  const actorId = profile.id ?? null
  if (accessToken) memory = { actorId, accessToken }
  if (refreshToken) legacy = { actorId, refreshToken }
  storeProfile(profile)
  return profile
}

/** Kullanıcı özeti + (bu sekmenin belleğinde ve aynı kullanıcıya aitse) erişim belirteci. */
export function readSession() {
  const profile = readProfile()
  if (!profile) return null
  return memory.accessToken && memory.actorId === (profile.id ?? null)
    ? { ...profile, accessToken: memory.accessToken }
    : profile
}

/** Oturumu yazar: özet depoya, erişim belirteci belleğe. `null` her şeyi siler. */
export function writeSession(session) {
  if (!session) {
    forget()
    try {
      localStorage.removeItem(SESSION_KEY)
    } catch {
      /* yoksay */
    }
    return null
  }
  // refreshToken bilerek atılır: sunucu onu çerezde verir.
  const { accessToken, refreshToken: _refreshToken, ...profile } = session
  delete profile.clearanceLevel
  const actorId = profile.id ?? null
  if (accessToken) memory = { actorId, accessToken }
  if (legacy.actorId !== actorId) legacy = { actorId: null, refreshToken: null }
  storeProfile(profile)
  return profile
}

/** Bu sekmenin belleğinde geçerli kullanıcıya ait erişim belirteci var mı? */
export function hasAccessToken() {
  return Boolean(readSession()?.accessToken)
}

/** Eski sürümden kalan yenileme belirtecini BİR KEZ verir (sonra bellekten de silinir). */
export function takeLegacyRefreshToken() {
  const profile = readProfile()
  const token =
    profile && legacy.refreshToken && legacy.actorId === (profile.id ?? null)
      ? legacy.refreshToken
      : null
  legacy = { actorId: null, refreshToken: null }
  return token
}

/** Eski sürümden kalan yenileme belirteci bellekte bekliyor mu? (tüketmez) */
export function hasLegacyRefreshToken() {
  const profile = readProfile()
  return Boolean(profile && legacy.refreshToken && legacy.actorId === (profile.id ?? null))
}
