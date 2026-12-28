// ============================================================================
//  useNotifications — Zil: okunmamış sayı (yoklama; sekme gizliyken durur), liste,
//  okundu işaretleme. Okunmamış sayı ARTTIĞINDA `announcement` metni güncellenir
//  (görünmez canlı bölge bunu okur).
// ============================================================================
import { useCallback, useRef, useState } from 'react'
import {
  NOTIFICATION_POLL_MS,
  getUnreadCount,
  listNotifications,
  markNotificationRead,
  markNotificationUnread,
  markNotificationsRead,
} from '../services/notificationService.js'
import { useDataWritten } from '../utils/dataEvents.js'
import { useVisiblePolling } from './useVisiblePolling.js'

export function useNotifications({ enabled = true, pollMs = NOTIFICATION_POLL_MS } = {}) {
  const [unread, setUnread] = useState(0)
  const [items, setItems] = useState([])
  const [nextCursor, setNextCursor] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [announce, setAnnounce] = useState({ n: 0, seq: 0 })
  const [readAllStatus, setReadAllStatus] = useState('idle')
  const readingAll = useRef(false)
  const readRevision = useRef(0)
  const prev = useRef(null)

  const pollCount = useCallback(async () => {
    const revision = readRevision.current
    const res = await getUnreadCount()
    if (revision !== readRevision.current) return prev.current
    const n = Number(res?.unreadCount) || 0
    if (prev.current != null && n > prev.current) {
      if (!readingAll.current) setReadAllStatus('idle')
      const diff = n - prev.current
      setAnnounce((a) => ({ n: diff, seq: a.seq + 1 }))
    }
    prev.current = n
    setUnread(n)
    return n
  }, [])
  useVisiblePolling(pollCount, pollMs, { enabled })
  // Yerel görevi bitirmek veya geri göndermek de bildirimi sunucuda okundu yapar.
  useDataWritten(() => (enabled ? pollCount() : null), {
    only: /\/me\/notifications|\/spec-documents\/[^/?]+\/qdms\/local\/(?:finish|recheck|approve|publish|return)(?:\?|$)/,
  })

  const load = useCallback(async ({ unreadOnly = false, cursor = null, reset = true } = {}) => {
    const revision = readRevision.current
    if (!readingAll.current) setReadAllStatus('idle')
    setLoading(true)
    setError(null)
    try {
      const res = await listNotifications({
        ...(unreadOnly ? { unread: 1 } : {}),
        ...(cursor ? { cursor } : {}),
        limit: 20,
      })
      // A list requested before a successful bulk write cannot restore unread flags.
      const stale = revision !== readRevision.current
      const rows = res?.data || []
      const page = stale ? rows.map((row) => ({ ...row, read: true })) : rows
      setItems((old) => (reset ? page : [...old, ...page]))
      setNextCursor(res?.nextCursor || null)
      if (!stale && typeof res?.unreadCount === 'number') {
        prev.current = res.unreadCount
        setUnread(res.unreadCount)
      }
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  const read = useCallback(async (id, value = true) => {
    if (!readingAll.current) setReadAllStatus('idle')
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, read: value } : x)))
    setUnread((n) => {
      const next = Math.max(0, n + (value ? -1 : 1))
      prev.current = next
      return next
    })
    try {
      if (value) await markNotificationRead(id)
      else await markNotificationUnread(id)
    } catch {
      /* sayaç bir sonraki yoklamada düzelir */
    }
  }, [])

  const readAll = useCallback(async () => {
    if (readingAll.current) return
    readingAll.current = true
    setReadAllStatus('pending')
    try {
      await markNotificationsRead({ all: true })
      readRevision.current += 1
      setItems((xs) => xs.map((x) => ({ ...x, read: true })))
      prev.current = 0
      setUnread(0)
      setReadAllStatus('done')
    } catch {
      setReadAllStatus('failed')
    } finally {
      readingAll.current = false
    }
  }, [])

  return {
    unread,
    items,
    nextCursor,
    loading,
    error,
    load,
    read,
    readAll,
    readAllStatus,
    pollCount,
    announce,
  }
}
