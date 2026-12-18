import { useLayoutEffect, useState } from 'react'
import { getMyVisitSummaries } from '../../services/visitSummaryService.js'

const EMPTY = new Map()

export function useProjectVisitBadges(scope) {
  const [result, setResult] = useState(null)

  useLayoutEffect(() => {
    setResult(null)
    if (!scope) return
    const controller = new AbortController()
    getMyVisitSummaries(controller.signal)
      .then((reply) => {
        if (controller.signal.aborted) return
        const badges = new Map()
        for (const row of reply?.projects || []) {
          const total = row.counts?.total
          if (Number.isSafeInteger(total) && total > 0) {
            badges.set(row.projectId, { total, sinceSource: row.sinceSource })
          }
        }
        setResult({ scope, badges })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [scope])

  return result?.scope === scope ? result.badges : EMPTY
}
