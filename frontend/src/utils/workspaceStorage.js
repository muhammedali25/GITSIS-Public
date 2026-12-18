// ============================================================================
//  workspaceStorage.js — Oturum sonunda (cikis, sure dolumu, kullanici
//  degisimi) onceki kullanicinin calisma alani izlerini tarayicidan siler:
//  aktif proje anahtari (localStorage) + filtre/gorunum secimleri
//  (sessionStorage). Bayat veri baska kullaniciya sizmasin (UI-01).
// ============================================================================
export const ACTIVE_PROJECT_KEY = 'gitsis_active_project'
// Kullanici proje secimine bilincli dondu: tek projeli kullanici tekrar otomatik acilmaz.
export const KEEP_PICKER_KEY = 'gitsis_keep_picker'
// hooks/useEntityFilters.js ve hooks/useEntityViews.js onekleriyle AYNI olmali.
const SESSION_PREFIXES = ['gitsis_filters:', 'gitsis_view:']

export function clearWorkspaceStorage() {
  try {
    localStorage.removeItem(ACTIVE_PROJECT_KEY)
  } catch {
    /* yoksay */
  }
  try {
    sessionStorage.removeItem(KEEP_PICKER_KEY)
  } catch {
    /* yoksay */
  }
  try {
    const keys = []
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)
      if (k && SESSION_PREFIXES.some((p) => k.startsWith(p))) keys.push(k)
    }
    keys.forEach((k) => sessionStorage.removeItem(k))
  } catch {
    /* yoksay */
  }
}

// ?reset (FE-31): yalniz UYGULAMANIN kendi anahtarlari silinir (gitsis_ oneki);
// ayni kokene ait baska uygulamalarin/uzantilarin verisine dokunulmaz.
export const APP_STORAGE_PREFIX = 'gitsis_'

function clearPrefixed(storage) {
  const keys = []
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (k && k.startsWith(APP_STORAGE_PREFIX)) keys.push(k)
  }
  keys.forEach((k) => storage.removeItem(k))
  return keys.length
}

/** Uygulamanin localStorage + sessionStorage anahtarlarini siler; silinen sayisini doner. */
export function clearAppStorage() {
  let n = 0
  for (const make of [() => localStorage, () => sessionStorage]) {
    try {
      n += clearPrefixed(make())
    } catch {
      /* depo erisilemez: yoksay */
    }
  }
  return n
}

export const hasResetParam = (search = window.location.search) =>
  new URLSearchParams(search).has('reset')

/** Adres cubugundan ?reset parametresini kaldirir (diger parametreler korunur). */
export function stripResetParam() {
  const url = new URL(window.location.href)
  url.searchParams.delete('reset')
  window.history.replaceState({}, '', url.pathname + url.search + url.hash)
}
