import { useCallback, useLayoutEffect, useRef } from 'react'

export default function useHazardActionScope(actorId, projectId, hazardId) {
  const scope = useRef(null)
  useLayoutEffect(() => {
    const controller = new AbortController()
    scope.current = { expectedActorId: actorId, signal: controller.signal }
    return () => controller.abort()
  }, [actorId, projectId, hazardId])
  return useCallback(() => scope.current, [])
}
