// ============================================================================
//  unsavedChanges.js — Kaydedilmemis degisiklik kaydi (FE-09).
//  Kirli formlar (useUnsavedGuard) kendini buraya kaydeder; sayfa/proje degisimi
//  ve tarayici kapatma gibi form DISINDAKI cikislar `confirmLeave()` ile sorar.
//  Onay penceresini <UnsavedLeaveHost/> gosterir (window.confirm DEGIL).
// ============================================================================
const registrations = new Set()
let leaveHandler = null

const closers = new Map()
const watchers = new Set()
const changed = (hostRef) => {
  for (const watch of watchers) watch(hostRef)
}

/**
 * Kirli form kaydi; geri donus: kaydi kaldirici. `office`: taslağı sunucuda 24 saat saklanan
 * serbest doküman düzenleyicisi. Kapatma penceresinin metni buna göre değişir.
 */
export function registerDirty(hostRef, { observed = false, office = false } = {}) {
  const entry = { hostRef, observed, office }
  registrations.add(entry)
  changed(hostRef)
  return () => {
    if (registrations.delete(entry)) changed(hostRef)
  }
}

/** Kayıt eklenince veya kalkınca pencereyi haberdar eder. Raftaki pencere bilgisini böyle yeniler. */
export function watchDirty(fn) {
  watchers.add(fn)
  return () => watchers.delete(fn)
}

/** Kapatmayı kendisi soran düzenleyici: `close(done)`. Kaydedilmemiş değişiklik sayılmaz. */
export function registerCloser(hostRef, close) {
  if (!hostRef) return () => {}
  closers.set(hostRef, close)
  return () => {
    if (closers.get(hostRef) === close) closers.delete(hostRef)
  }
}
export const documentCloser = (hostRef) => closers.get(hostRef) || null

// Kapatma ya da ayrılma sorusu ekrandayken otomatik kayıt bekler: "Kaydetmeden kapat" denecek metin
// kullanıcı okurken kaydedilmesin. Soru kapanınca kaldığı yerden sürer.
const holds = new Set()
const holdWatchers = new Set()
let discardedAt = -Infinity
export function holdDrafts() {
  const hold = {}
  holds.add(hold)
  for (const watch of holdWatchers) watch()
  return () => {
    if (holds.delete(hold)) for (const watch of holdWatchers) watch()
  }
}
export const draftsHeld = () => holds.size > 0
export function watchHold(fn) {
  holdWatchers.add(fn)
  return () => holdWatchers.delete(fn)
}
/** Kullanıcı kaydedilmemiş metni atmayı seçti; o sırada yolda olan kayıt bunu bilir. */
export function markDiscarded() {
  discardedAt = Date.now()
}
export const justDiscarded = () => Date.now() - discardedAt < 30_000

export function hasUnsavedChanges() {
  return registrations.size > 0
}

// Leaving the project still guards every draft. Navigation within the same
// project keeps shelf entries and, on other project pages, the current editor.
export function hasActiveUnsavedChanges(retainedHost = null) {
  return [...registrations].some(
    ({ hostRef }) => !(retainedHost && hostRef === retainedHost) && !hostRef?.current?.hidden,
  )
}

// When retargeting a row, the slot checks observed fields directly. Independent
// form registrations (including matrix and Office editors) must still block.
// `office` narrows the question to the free-document editor (true) or leaves it out (false).
export function hasDocumentChanges(hostRef, { formsOnly = false, office } = {}) {
  return [...registrations].some(
    (entry) =>
      entry.hostRef === hostRef &&
      !(formsOnly && entry.observed) &&
      (office === undefined || entry.office === office),
  )
}

/** <UnsavedLeaveHost/> kendini kaydeder: (resolve) => void. Geri donus: kaldirici. */
export function setLeaveHandler(fn) {
  leaveHandler = fn
  return () => {
    if (leaveHandler === fn) leaveHandler = null
  }
}

/**
 * Cikmadan once kullaniciya sorar. Kirli form yoksa (ya da gosterecek host
 * yoksa) hemen true. Kullanici "Degisiklikleri at" derse true.
 */
export function confirmLeave() {
  if (!hasUnsavedChanges() || !leaveHandler) return Promise.resolve(true)
  return new Promise((resolve) => leaveHandler(resolve))
}

// ---------------------------------------------------------------------------
//  Tarayici geri/ileri (popstate) korumasi.
//  React Router (BrowserRouter) popstate'i kendisi dinler ve adresi/sayfayi
//  hemen degistirir; kirli form varken bu, "Degisiklikler kaybolacak" onayini
//  atlatirdi. Koruma, router'dan ONCE kaydedilir (main.jsx), kirliyken olayi
//  router'a ulastirmaz, gecisi history.go ile geri alir ve confirmLeave() sorar;
//  onaylanirsa ayni gecisi yeniden uygular.
//  history.state.idx (React Router'in tuttugu indeks) gecis yonunu verir; yoksa
//  son bilinen adrese pushState ile donulur (ileri girdisi kaybolur).
// ---------------------------------------------------------------------------
export function installPopstateGuard() {
  if (typeof window === 'undefined') return () => {}
  const hist = window.history
  const origPush = hist.pushState.bind(hist)
  const origReplace = hist.replaceState.bind(hist)
  const readIdx = () => (Number.isInteger(hist.state?.idx) ? hist.state.idx : null)
  let lastIdx = readIdx()
  let lastHref = window.location.href
  // 'undo': geri alma popstate'i bekleniyor; 'redo': onayli gecis bekleniyor.
  let phase = null
  let pendingDelta = 0
  let pendingHref = lastHref
  // Taslağın ekranda olduğu son adres. Gizlenen taslağa buradan geri dönülür, bir şey kaybolmaz.
  let draftHref = null

  hist.pushState = (...a) => {
    if (hasActiveUnsavedChanges()) draftHref = lastHref
    origPush(...a)
    lastIdx = readIdx()
    lastHref = window.location.href
  }
  hist.replaceState = (...a) => {
    origReplace(...a)
    lastIdx = readIdx()
    lastHref = window.location.href
  }

  const onPop = (e) => {
    const idx = readIdx()
    if (phase === 'redo') {
      phase = null
      lastIdx = idx
      lastHref = window.location.href
      return // router'a ulassin
    }
    if (phase === 'undo') {
      // Geri alma tamam: simdi sor.
      e.stopImmediatePropagation()
      phase = null
      const delta = pendingDelta
      confirmLeave().then((ok) => {
        if (!ok) return
        phase = 'redo'
        hist.go(delta)
      })
      return
    }
    const resumes = window.location.href === draftHref && !hasActiveUnsavedChanges()
    if (resumes || !hasUnsavedChanges()) {
      lastIdx = idx
      lastHref = window.location.href
      return
    }
    // Kirli: gecisi router'dan sakla ve geri al.
    e.stopImmediatePropagation()
    pendingHref = window.location.href
    if (lastIdx !== null && idx !== null && idx !== lastIdx) {
      pendingDelta = idx - lastIdx // gidilmek istenen yon
      phase = 'undo'
      hist.go(-pendingDelta)
    } else {
      // idx bilinmiyor: eski adrese yeni girdi olarak don ve sor.
      origPush({}, '', lastHref)
      confirmLeave().then((ok) => {
        if (!ok) return
        origPush({}, '', pendingHref)
        lastHref = pendingHref
        window.dispatchEvent(new PopStateEvent('popstate', { state: hist.state }))
      })
    }
  }
  window.addEventListener('popstate', onPop)
  return () => {
    window.removeEventListener('popstate', onPop)
    hist.pushState = origPush
    hist.replaceState = origReplace
  }
}
