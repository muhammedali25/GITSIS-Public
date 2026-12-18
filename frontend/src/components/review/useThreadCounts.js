// Tablo satırları için açık tartışma sayıları: GET /threads (proje, durum=active) sayfalanarak okunur,
// belirtilen öğe türüne göre Map<entityId, sayı> döner. Sekme gizliyken yoklama durur.
import { useCallback, useEffect, useRef, useState } from 'react'
import { listThreads } from '../../services/discussionService.js'
import { useVisiblePolling } from '../../hooks/useVisiblePolling.js'

const EMPTY = new Map()

export function countOpenThreads(threads, entityType) {
  const m = new Map()
  for (const th of threads) {
    if (th.entityType !== entityType || th.status === 'resolved') continue
    m.set(th.entityId, (m.get(th.entityId) || 0) + 1)
  }
  return m
}

export function useThreadCounts(projectId, entityType, { pollMs = 60 * 1000 } = {}) {
  // Sayılar hangi proje / tür için okunduysa onunla saklanır: proje değişince eskisi gösterilmez.
  const [state, setState] = useState(() => ({ key: null, counts: new Map() }))
  const key = projectId ? `${projectId}|${entityType}` : null
  // Sıra koruması: geç gelen eski yanıt yenisinin üzerine yazılmaz.
  const sequence = useRef(0)
  const load = useCallback(async () => {
    if (!projectId) return
    const mine = ++sequence.current
    const all = []
    let cursor = null
    for (let i = 0; i < 5; i += 1) {
      const res = await listThreads(projectId, {
        status: 'active',
        limit: 200,
        ...(cursor ? { cursor } : {}),
      })
      if (mine !== sequence.current) return
      all.push(...(res?.data || []))
      cursor = res?.nextCursor
      if (!cursor) break
    }
    if (mine !== sequence.current) return
    setState({ key: `${projectId}|${entityType}`, counts: countOpenThreads(all, entityType) })
  }, [projectId, entityType])
  useVisiblePolling(load, pollMs, { enabled: Boolean(projectId) })
  // Proje / tür değişince yoklama aralığı beklenmez (ilk açılışı yoklama zaten hemen yapar).
  const seenKey = useRef(key)
  useEffect(() => {
    const prev = seenKey.current
    seenKey.current = key
    if (prev && key && prev !== key) load().catch(() => {})
  }, [key, load])
  return state.key === key ? state.counts : EMPTY
}
