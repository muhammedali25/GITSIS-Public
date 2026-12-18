// AuthContext süreyi yönetir. SessionWatch yalnızca uyarıyı, kilidi veya
// sunucunun sonlandırdığı oturumun bildirimini gösterir.
import { useSyncExternalStore } from 'react'

let snap = { deadline: 0, notice: null }
const subs = new Set()
const extendFns = new Set()
const ackFns = new Set()

function set(patch) {
  const next = { ...snap, ...patch }
  if (next.deadline === snap.deadline && next.notice === snap.notice) return
  snap = next
  subs.forEach((fn) => fn())
}

export const getSessionClock = () => snap
export const subscribeSessionClock = (fn) => {
  subs.add(fn)
  return () => subs.delete(fn)
}
export const useSessionClock = () =>
  useSyncExternalStore(subscribeSessionClock, getSessionClock, getSessionClock)

export const setIdleDeadline = (ms) => set({ deadline: ms || 0 })
// Bildirim varken süre uzatılamaz. Kilit ancak doğrulanmış girişle kaldırılır.
export const setSessionNotice = (notice) => set({ notice, deadline: 0 })
export const getSessionNotice = () => snap.notice
export const clearSessionHold = () => set({ notice: null })
export const onSessionExtend = (fn) => {
  extendFns.add(fn)
  return () => extendFns.delete(fn)
}
export const onSessionAcknowledge = (fn) => {
  ackFns.add(fn)
  return () => ackFns.delete(fn)
}
export function extendSession() {
  if (snap.notice || !snap.deadline) return false
  for (const fn of extendFns) {
    if (fn() === false) return false
  }
  return !snap.notice && snap.deadline > Date.now()
}
export function acknowledgeSessionEnd() {
  const notice = snap.notice
  if (!notice) return
  ackFns.forEach((fn) => fn(notice))
  if (snap.notice === notice) clearSessionHold()
}
/** Testler için. */
export function resetSessionClock() {
  snap = { deadline: 0, notice: null }
  subs.forEach((fn) => fn())
}
