// ============================================================================
//  useThreads — Bir öğenin zincirleri (status=all) + yenileme + işlemler. Yoklama yok;
//  işlemden sonra yeniden okunur. "Okunmamış" yerel tutulur (sunucuda okundu bilgisi
//  yok): zincirin son etkinliği, o zincir için kayıtlı "görüldü" zamanından yeniyse ve
//  son yorumu başkası yazdıysa okunmamıştır.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  addThreadComment,
  createThread,
  deleteThreadComment,
  editThreadComment,
  listThreads,
  reopenThread,
  resolveThread,
} from '../../services/discussionService.js'
import { readPref, writePref } from '../../utils/uiPrefs.js'

const SEEN = 'threadSeen'

export function readSeen(userId) {
  return readPref(userId, SEEN, {}) || {}
}
export function markSeen(userId, thread) {
  const seen = readSeen(userId)
  seen[thread.id] = thread.lastActivityAt
  // Sınırlı büyüme: en yeni 500 kayıt.
  const keys = Object.keys(seen)
  if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete seen[k]
  writePref(userId, SEEN, seen)
}
export function isUnread(thread, userId, seen) {
  const last = thread.comments?.[thread.comments.length - 1]
  if (last && last.authorId === userId) return false
  const at = seen?.[thread.id]
  return !at || new Date(thread.lastActivityAt).getTime() > new Date(at).getTime()
}

export function useThreads(
  projectId,
  entityType,
  entityId,
  { enabled = true, actionScope, onMutated } = {},
) {
  const [state, setState] = useState({ threads: [], loading: true, error: null })
  const seq = useRef(0)
  const load = useCallback(async () => {
    if (!projectId || !entityType || !entityId || !enabled) return
    const mine = ++seq.current
    const scope = actionScope?.()
    try {
      const res = await listThreads(
        projectId,
        { entityType, entityId, status: 'all', limit: 200 },
        ...(scope ? [scope] : []),
      )
      if (mine === seq.current && !scope?.signal.aborted)
        setState({ threads: res?.data || [], loading: false, error: null })
    } catch (error) {
      if (mine === seq.current && !scope?.signal.aborted)
        setState((s) => ({ ...s, loading: false, error }))
    }
  }, [projectId, entityType, entityId, enabled, actionScope])

  useEffect(() => {
    setState({ threads: [], loading: true, error: null })
    load()
    return () => {
      seq.current += 1
    }
  }, [load])

  const run = useCallback(
    async (fn) => {
      const scope = actionScope?.()
      const out = await fn(scope ? [scope] : [])
      if (!scope?.signal.aborted) {
        // Invalidate the row counters after a committed write, never on a read
        // or a tab switch. The panel and the document have separate queries.
        void onMutated?.()
        await load()
      }
      return out
    },
    [load, actionScope, onMutated],
  )

  return {
    ...state,
    actionScope,
    reload: load,
    start: (body) =>
      run((args) => createThread(projectId, { entityType, entityId, ...body }, ...args)),
    reply: (threadId, body) => run((args) => addThreadComment(projectId, threadId, body, ...args)),
    edit: (threadId, commentId, body) =>
      run((args) => editThreadComment(projectId, threadId, commentId, body, ...args)),
    remove: (threadId, commentId, reason) =>
      run((args) => deleteThreadComment(projectId, threadId, commentId, reason, ...args)),
    resolve: (threadId, note) => run((args) => resolveThread(projectId, threadId, note, ...args)),
    reopen: (threadId, reason) => run((args) => reopenThread(projectId, threadId, reason, ...args)),
  }
}
