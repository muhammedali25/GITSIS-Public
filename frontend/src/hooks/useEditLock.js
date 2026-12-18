// ============================================================================
//  useEditLock — Madde düzenleme kilidi (ONAY kilidinden AYRI; sözleşme §6).
//  Aynı belgede birkaç kişi çalışır, ama bir madde aynı anda TEK kişi tarafından
//  düzenlenir: düzenleme başlarken kilit alınır, kaydedince/vazgeçince/sayfadan
//  çıkınca bırakılır, düzenleme sürerken (kullanıcı etkinse) süre dolmadan yenilenir.
//
//    const lock = useEditLock({ projectId, docId })
//    const r = await lock.acquire({ kind, id })     // kind: requirement | testcase | documentNode
//      r.ok === true            -> { editLock }
//      r.ok === false, r.locked -> { holder }       (423 ITEM_LOCKED: düzenleme AÇILMAZ)
//    await lock.release()       // vazgeç: DELETE …/lock
//    lock.markReleased()        // kaydet: PUT/PATCH `releaseLock: true` ile sunucu bıraktı
//  Bileşen kapanırken (unmount) açık kilit bırakılır; sekme kapanırken `keepalive`
//  fetch ile en iyi çaba bırakılır (olmazsa kilit zaman aşımıyla düşer).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useDocumentWindow } from '../context/DocumentWindow.jsx'
import {
  LOCK_REFRESH_MS,
  acquireLock,
  releaseLock,
  releaseLockKeepalive,
} from '../services/specDocumentsService.js'

const IDLE_MS = 5 * 60 * 1000

export function useEditLock({
  projectId,
  docId = null,
  refreshMs = LOCK_REFRESH_MS,
  idleMs = IDLE_MS,
  onLost = null,
} = {}) {
  const { paused, hostRef } = useDocumentWindow()
  const [active, setActive] = useState(null) // { kind, id, editLock }
  const [status, setStatus] = useState('idle') // idle | acquiring | held
  const activeRef = useRef(null)
  const lastActivity = useRef(Date.now())
  const onLostRef = useRef(onLost)
  onLostRef.current = onLost
  const ctx = useRef({ projectId, docId })
  ctx.current = { projectId, docId }

  const set = useCallback((a) => {
    activeRef.current = a
    setActive(a)
    setStatus(a ? 'held' : 'idle')
  }, [])

  const acquire = useCallback(
    async ({ kind, id }) => {
      const { projectId: pid, docId: did } = ctx.current
      setStatus('acquiring')
      try {
        const res = await acquireLock(pid, kind, id, did)
        set({ kind, id, docId: did, editLock: res?.editLock || null })
        lastActivity.current = Date.now()
        return { ok: true, editLock: res?.editLock || null }
      } catch (err) {
        setStatus(activeRef.current ? 'held' : 'idle')
        if (err?.code === 'ITEM_LOCKED' || err?.status === 423)
          return { ok: false, locked: true, holder: err?.data?.holder || null, error: err }
        return { ok: false, locked: false, error: err }
      }
    },
    [set],
  )

  const release = useCallback(async () => {
    const a = activeRef.current
    if (!a) return
    set(null)
    const { projectId: pid } = ctx.current
    try {
      await releaseLock(pid, a.kind, a.id, a.docId)
    } catch {
      /* kilit zaman aşımıyla düşer */
    }
  }, [set])

  const markReleased = useCallback(() => set(null), [set])

  // Kullanıcı etkinliği: yenileme yalnız etkin kullanıcı için.
  useEffect(() => {
    if (paused || !active) return
    const target = hostRef?.current || document
    const touch = (e) => {
      if (e.target.closest?.('[data-window-action]')) return
      lastActivity.current = Date.now()
    }
    const evs = ['keydown', 'pointerdown', 'input']
    evs.forEach((e) => target.addEventListener(e, touch, true))
    return () => evs.forEach((e) => target.removeEventListener(e, touch, true))
  }, [paused, hostRef, active])

  // Yenileme: süre dolmadan, düzenleme sürerken ve kullanıcı etkinken.
  const resumeLock = useRef(false)
  useEffect(() => {
    if (paused || !active) {
      resumeLock.current = Boolean(active)
      return
    }
    const renew = async () => {
      const a = activeRef.current
      if (!a) return
      if (Date.now() - lastActivity.current > idleMs) return
      const { projectId: pid } = ctx.current
      try {
        const res = await acquireLock(pid, a.kind, a.id, a.docId)
        if (activeRef.current === a) set({ ...a, editLock: res?.editLock || a.editLock })
      } catch (err) {
        if (activeRef.current === a && (err?.code === 'ITEM_LOCKED' || err?.status === 423)) {
          set(null)
          onLostRef.current?.({ holder: err?.data?.holder || null, kind: a.kind, id: a.id })
        }
      }
    }
    // Beklemede kilit süresi dolmuş olabilir. Dönüşte ilk aralığı bekleme.
    if (resumeLock.current) {
      resumeLock.current = false
      lastActivity.current = Date.now()
      void renew()
    }
    const timer = setInterval(renew, refreshMs)
    return () => clearInterval(timer)
  }, [paused, active, refreshMs, idleMs, set])

  // Sekme kapanırken / sayfa gizlenirken en iyi çaba bırakma + unmount'ta bırakma.
  //  Yalnız `pagehide`: `beforeunload` anında bırakılırsa düzenleyicinin "sayfadan ayrıl?"
  //  sorusuna "Kal" denince kilit gitmiş olur ama arayüz düzenlemeye devam ederdi.
  useEffect(() => {
    const onHide = () => {
      const a = activeRef.current
      if (!a) return
      const { projectId: pid } = ctx.current
      releaseLockKeepalive(pid, a.kind, a.id, a.docId)
    }
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      const a = activeRef.current
      if (a) {
        activeRef.current = null
        const { projectId: pid } = ctx.current
        releaseLock(pid, a.kind, a.id, a.docId).catch(() => {})
      }
    }
  }, [])

  return { active, status, acquire, release, markReleased }
}

export default useEditLock
