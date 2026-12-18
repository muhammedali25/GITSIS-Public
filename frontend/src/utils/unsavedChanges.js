// ============================================================================
//  unsavedChanges.js — Kaydedilmemis degisiklik kaydi (FE-09).
//  Kirli formlar (useUnsavedGuard) kendini buraya kaydeder; sayfa/proje degisimi
//  ve tarayici kapatma gibi form DISINDAKI cikislar `confirmLeave()` ile sorar.
//  Onay penceresini <UnsavedLeaveHost/> gosterir (window.confirm DEGIL).
// ============================================================================
const registrations = new Set()
let leaveHandler = null

/** Kirli form kaydi; geri donus: kaydi kaldirici. */
export function registerDirty(hostRef) {
  const entry = { hostRef }
  registrations.add(entry)
  return () => {
    registrations.delete(entry)
  }
}

export function hasUnsavedChanges() {
  return registrations.size > 0
}

// Leaving the project still guards every draft. Navigation within the same
// project does not discard minimized documents, so only visible forms matter.
export function hasActiveUnsavedChanges() {
  return [...registrations].some(({ hostRef }) => !hostRef?.current?.hidden)
}

export function hasDocumentChanges(hostRef) {
  return [...registrations].some((entry) => entry.hostRef === hostRef)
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

  hist.pushState = (...a) => {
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
    if (!hasUnsavedChanges()) {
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
