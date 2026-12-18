// ============================================================================
//  useDocumentLocks — Açık belgedeki TÜM düzenleme kilitleri (`GET /locks`),
//  ~15 sn'de bir yoklanır; sekme gizliyken durur, görünür olunca hemen yenilenir.
//  Anahtar: `${entityType}:${entityId}` -> EditLock { userId, name, since, expiresAt }.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { LOCK_POLL_MS, listLocks } from '../../services/specDocumentsService.js'

export const lockKey = (entityType, entityId) => `${entityType}:${entityId}`

const sameLocks = (a, b) =>
  a.size === b.size && [...b].every(([k, v]) => JSON.stringify(a.get(k)) === JSON.stringify(v))

export function useDocumentLocks(projectId, { enabled = true, pollMs = LOCK_POLL_MS } = {}) {
  const [locks, setLocks] = useState(() => new Map())
  const [loaded, setLoaded] = useState(false)
  // Yoldaki yanıt yalnız hâlâ geçerliyse yazılır: yoklama kendi etkisine özgü `cancelled`
  // bayrağına, dışarıdan çağrılan `refresh` bağlı kalma + güncel projeye bakar. Proje değiştikten
  // sonra önceki projenin yanıtı yeni projenin kilitlerinin üstüne yazılmaz.
  const mounted = useRef(true)
  const latestPid = useRef(projectId)
  latestPid.current = projectId

  const load = useCallback(
    async (isCancelled) => {
      if (!projectId) return
      try {
        const res = await listLocks(projectId)
        if (isCancelled()) return
        const m = new Map()
        for (const l of res?.locks || []) m.set(lockKey(l.entityType, l.entityId), l.editLock)
        // Değişiklik yoksa eski nesne kalır: bloklar her yoklamada yeniden çizilmez.
        setLocks((old) => (sameLocks(old, m) ? old : m))
        setLoaded(true)
      } catch {
        /* ağ/izin hatası: eski liste kalır, bir sonraki yoklama dener */
      }
    },
    [projectId],
  )

  const refresh = useCallback(
    () => load(() => !mounted.current || latestPid.current !== projectId),
    [load, projectId],
  )

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Proje değişince önceki projenin kilitleri ve "yüklendi" durumu taşınmaz.
  useEffect(() => {
    setLocks((old) => (old.size ? new Map() : old))
    setLoaded(false)
  }, [projectId])

  useEffect(() => {
    if (!enabled || !projectId) return undefined
    let cancelled = false
    const run = () => load(() => cancelled)
    run()
    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return
      run()
    }
    const timer = setInterval(tick, pollMs)
    const onVisible = () => {
      if (!document.hidden) run()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled, projectId, pollMs, load])

  return { locks, loaded, refresh }
}
