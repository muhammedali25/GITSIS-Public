import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { getOverview } from '../../services/overviewService.js'

export function useOverview(projectId, { from, to, scope = 'project', refreshKey } = {}) {
  const access = useReadAccessScope(projectId)
  const { currentUser, can } = useAuth()
  const actor = currentUser?.id
  const key = access.enabled && can('read') ? JSON.stringify([access.key, scope, from, to]) : null
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState({ key })
  if (result.key !== key) setResult({ key })
  const refresh = useCallback(() => setRevision((n) => n + 1), [])

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const signal = controller.signal
    getOverview(projectId, { from, to, scope, signal, expectedActorId: actor }).then(
      (data) => {
        if (!signal.aborted) setResult({ key, refreshKey, revision, data, error: null })
      },
      (error) => {
        if (signal.aborted) return
        const lostAccess = error?.actorChanged || [401, 403, 423].includes(error?.status)
        setResult((previous) => ({
          key,
          refreshKey,
          revision,
          data: !lostAccess && previous?.key === key ? previous.data : null,
          error,
        }))
      },
    )
    return () => controller.abort()
  }, [actor, from, key, projectId, refreshKey, revision, scope, to])

  const current = key && result?.key === key ? result : null
  const data = current?.data ?? null
  const pending =
    Boolean(key) && (!current || current.revision !== revision || current.refreshKey !== refreshKey)
  return {
    data,
    loading: pending && !data,
    refreshing: pending && Boolean(data),
    error: pending ? null : (current?.error ?? null),
    refresh,
    asOf: data?.asOf ?? null,
  }
}

export default useOverview
