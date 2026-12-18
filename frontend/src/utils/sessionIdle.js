import { readProfile } from '../services/sessionStore.js'
import {
  getSessionNotice,
  onSessionExtend,
  setIdleDeadline,
  subscribeSessionClock,
} from './sessionClock.js'

export const IDLE_ACTIVITY_KEY = 'gitsis_idle_activity'
const INPUTS = [
  'pointerdown',
  'pointermove',
  'mousemove',
  'keydown',
  'wheel',
  'touchstart',
  'input',
]

export function idleLimitMs() {
  const configured = Number(import.meta.env.VITE_IDLE_MINUTES)
  if ([15, 30, 60, 120].includes(configured)) return configured * 60_000
  try {
    // Eski kurulumların özel süreleri ve 0 (kapalı) seçimi geçerlidir.
    const raw = localStorage.getItem('gitsis_idle_minutes')
    const minutes = Number(raw)
    const limit = minutes * 60_000
    if (raw?.trim() && Number.isFinite(limit) && minutes >= 0) return limit
  } catch {
    // Tarayıcı depolamaya izin vermiyorsa varsayılan süreyi kullan.
  }
  return 60 * 60_000
}

// Sekmeler yalnızca kullanıcı kimliğini, son etkileşim zamanını ve kilit durumunu paylaşır.
// Çerez yenilemesi, sekme açılması ve odağın geri gelmesi etkileşim sayılmaz.
export function readIdleActivity(id) {
  try {
    const data = JSON.parse(localStorage.getItem(IDLE_ACTIVITY_KEY))
    if (
      data?.id === id &&
      Number.isSafeInteger(data.at) &&
      data.at > 0 &&
      data.at <= Date.now() &&
      typeof data.locked === 'boolean'
    ) {
      return data
    }
  } catch {
    // Eski veya okunamayan kayıt bu sekmenin sayacını etkilemez.
  }
  return null
}

export function writeIdleActivity(id, at = Date.now(), locked = false) {
  try {
    localStorage.setItem(IDLE_ACTIVITY_KEY, JSON.stringify({ id, at, locked }))
  } catch {
    // Paylaşım yapılamasa da bu sekmedeki sayaç çalışır.
  }
}

export function clearIdleActivity(id) {
  if (!readIdleActivity(id)) return
  try {
    localStorage.removeItem(IDLE_ACTIVITY_KEY)
  } catch {
    // Depo erişilemezse sonraki giriş kendi zamanını yazar.
  }
}

export function watchIdleSession(id, lock) {
  const limit = idleLimitMs()
  if (id == null || !limit || getSessionNotice()) return undefined

  let lastActivity = 0
  let timer
  let lastInput = 0

  // Uyku ve sekme kısıtlamaları zamanlayıcıları geciktirebilir. İlk tuşu
  // kabul etmeden ve çerezi iptal etmeden önce ortak saati tekrar oku.
  function sync(input) {
    if (getSessionNotice()) return false
    const shared = readIdleActivity(id)
    const now = Date.now()
    const at = Math.max(shared?.at ?? 0, lastActivity) || now
    if (shared?.locked || at + limit <= now) {
      lock(id)
      return false
    }

    const initial = !lastActivity && !shared
    if (input && readProfile()?.id !== id) return false
    lastActivity = input ? now : at
    if (input || initial) writeIdleActivity(id, lastActivity)
    const deadline = lastActivity + limit
    clearTimeout(timer)
    setIdleDeadline(deadline)
    timer = setTimeout(reconcile, Math.min(deadline - now, 2_147_483_647))
    return true
  }

  function reconcile() {
    return sync(false)
  }

  const activity = (event) => {
    if (getSessionNotice()) return
    const now = Date.now()
    // Hareket ve yazma sırasında her olay için eşzamanlı depo yazımı yapma.
    if (event && now < lastActivity + limit && now - lastInput < 1000) return
    // Let the keep-session button finish its click before the banner disappears.
    if (event?.target?.closest?.('[data-session-keep]') && now < lastActivity + limit) return
    const extended = sync(true)
    if (extended) {
      lastInput = now
    } else if (event && getSessionNotice()) {
      // Uyandıktan sonraki ilk tuş kilidin arkasındaki forma gitmesin.
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    return extended
  }
  const onStorage = (event) => {
    if (event.key === IDLE_ACTIVITY_KEY) reconcile()
  }
  if (!reconcile()) return undefined

  const offExtend = onSessionExtend(activity)
  const offClock = subscribeSessionClock(() => {
    if (getSessionNotice()) clearTimeout(timer)
  })
  for (const type of INPUTS) window.addEventListener(type, activity, true)
  window.addEventListener('storage', onStorage)
  window.addEventListener('focus', reconcile)
  window.addEventListener('pageshow', reconcile)
  document.addEventListener('visibilitychange', reconcile)
  return () => {
    clearTimeout(timer)
    offExtend()
    offClock()
    setIdleDeadline(0)
    for (const type of INPUTS) window.removeEventListener(type, activity, true)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('focus', reconcile)
    window.removeEventListener('pageshow', reconcile)
    document.removeEventListener('visibilitychange', reconcile)
  }
}
