import { useEffect, useMemo, useState } from 'react'
import { checkLinksBulk } from '../../services/linkOpsService.js'
import { LINK_TYPE } from '../../utils/constants.js'
import { useAuthOptional } from '../../context/AuthContext.jsx'

export default function useCheckedLinkPairs({
  open,
  projectId,
  subjectId,
  rows,
  links = [],
  model,
}) {
  const auth = useAuthOptional()
  const [checked, setChecked] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const targetKey = JSON.stringify(
    open && subjectId ? rows.filter((r) => r.id !== subjectId).map((r) => r.id) : [],
  )
  const access = JSON.stringify([auth?.currentUser?.id, auth?.projectAccess, auth?.accessStatus])
  const linkKey = JSON.stringify(
    links.filter((l) => l.fromId === subjectId || l.toId === subjectId).map((l) => l.id),
  )
  const request = useMemo(
    () => ({ projectId, subjectId, targetKey, access, model, linkKey, attempt, open }),
    [projectId, subjectId, targetKey, access, model, linkKey, attempt, open],
  )
  const current = checked?.request === request ? checked : null

  useEffect(() => {
    if (!open || !projectId || !subjectId) return
    let cancelled = false
    const load = async () => {
      const targetIds = JSON.parse(targetKey)
      const pairs = []
      const types = [...Object.values(LINK_TYPE), 'related'].filter(
        (k) => model.linkType(k) && model.isActiveLinkType(k),
      )
      if (types.length) {
        for (let i = 0; i < targetIds.length; i += 1000) {
          const result = await checkLinksBulk(projectId, {
            sourceIds: [subjectId],
            targetIds: targetIds.slice(i, i + 1000),
            types,
          })
          if (cancelled) return
          pairs.push(...result.pairs)
        }
      }
      if (!cancelled) setChecked({ request, pairs })
    }
    load().catch(() => {
      if (!cancelled) setChecked({ request, pairs: [], error: true })
    })
    return () => {
      cancelled = true
    }
  }, [open, projectId, subjectId, targetKey, model, request])

  return { current, access, retry: () => setAttempt((n) => n + 1) }
}
