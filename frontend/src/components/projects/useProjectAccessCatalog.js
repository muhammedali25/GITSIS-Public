import { useCallback, useEffect, useRef, useState } from 'react'
import { get, post } from '../../services/apiClient.js'

// ProjectSelect is keyed by actor. Catalog entries never become ProjectContext projects.
export function useProjectAccessCatalog(actorId, refreshProjects) {
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(Boolean(actorId))
  const [failed, setFailed] = useState(false)
  const read = useRef(null)

  const loadCatalog = useCallback(
    async (waiting = null) => {
      if (!actorId || (waiting && read.current)) return
      read.current?.abort()
      const controller = new AbortController()
      read.current = controller
      const { signal } = controller
      if (!waiting) {
        setLoading(true)
        setFailed(false)
      }
      try {
        const result = await get('/project-access/catalog', undefined, {
          signal,
          expectedActorId: actorId,
        })
        if (signal.aborted) return
        if (!Array.isArray(result?.projects)) {
          if (!waiting) setFailed(true)
          return
        }
        // Approval removes the card from the locked catalog. Only an
        // authoritative membership read may make the project enterable.
        if (waiting && waiting.some((id) => !result.projects.some((p) => p.id === id))) {
          refreshProjects()
        }
        setFailed(false)
        setProjects(
          result.projects.map(({ id, name, archived, status, decisionNote }) => ({
            id,
            name,
            archived,
            status,
            decisionNote: status === 'rejected' ? decisionNote : undefined,
          })),
        )
      } catch {
        if (!signal.aborted && !waiting) setFailed(true)
      } finally {
        if (read.current === controller) read.current = null
        if (!signal.aborted && !waiting) setLoading(false)
      }
    },
    [actorId, refreshProjects],
  )

  const refresh = useCallback(() => {
    refreshProjects()
    loadCatalog()
  }, [refreshProjects, loadCatalog])

  useEffect(() => {
    if (!actorId) return undefined
    loadCatalog()
    window.addEventListener('focus', refresh)
    // ProjectContext already refreshes the member list on this event.
    const onPermissions = () => loadCatalog()
    window.addEventListener('gitsis:permissions-changed', onPermissions)
    return () => {
      read.current?.abort()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('gitsis:permissions-changed', onPermissions)
    }
  }, [actorId, loadCatalog, refresh])

  useEffect(() => {
    const waiting = projects.filter((p) => p.status === 'pending' && !p.archived).map((p) => p.id)
    if (!waiting.length) return undefined
    const timer = window.setInterval(() => {
      if (!document.hidden) loadCatalog(waiting)
    }, 30000)
    return () => window.clearInterval(timer)
  }, [projects, loadCatalog])

  const requestAccess = async (id, reason) => {
    const result = await post(
      `/project-access/${encodeURIComponent(id)}/request`,
      reason ? { reason } : {},
      { expectedActorId: actorId },
    )
    if (result?.status !== 'pending') throw new Error('Unexpected access request status')
    // A catalog read started before submission must not make the same request available again.
    read.current?.abort()
    read.current = null
    setLoading(false)
    setProjects((rows) =>
      rows.map((row) =>
        row.id === id ? { ...row, status: 'pending', decisionNote: undefined } : row,
      ),
    )
  }

  return { projects, loading, failed, refresh, requestAccess }
}
