import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useSafeNavigate } from '../../hooks/useSafeNavigate.js'
import { createResolver } from '../../utils/richResolver.js'
import { projectPath } from '../../utils/routes.js'
import { commandRecordLocation } from '../shell/actions/commandIntents.js'

const index = (rows) => new Map(rows?.map((row) => [row.id, row]))

// A scope row's id belongs to the change request target. An impact node's id
// belongs to the actual item. Never derive a destination from a historical code.
function itemId(row, source, projectId) {
  if (row.hidden || row.visible === false || (row.projectId && row.projectId !== projectId))
    return null
  return source === 'scope' ? row.entityId : row.id
}

export function useCrItemCode(projectId, onNavigate, rows, source) {
  const app = useApp()
  const { can, accessStatus, projectAccess, currentUser } = useAuth()
  const navigate = useSafeNavigate()
  const ready = Boolean(
    projectId &&
    app.projectId === projectId &&
    accessStatus === 'ready' &&
    projectAccess?.projectId === projectId &&
    can('read') &&
    (onNavigate || navigate),
  )
  const records = useMemo(
    () => ({
      requirement: index(app.requirements),
      testcase: index(app.testCases),
      glossary: index(app.glossary),
    }),
    [app.requirements, app.testCases, app.glossary],
  )

  // Only section targets and items beyond the local list limit need a lookup.
  // Keep server visibility results local to this request and access scope.
  const [resolved, setResolved] = useState(null)
  const actorId = currentUser?.id
  const { requirements: moreRequirements, testCases: moreTests } = app.listTruncated || {}
  useEffect(() => {
    if (!ready || !rows?.length) return
    const nodeIds = []
    const itemIds = []
    for (const row of rows) {
      const id = itemId(row, source, projectId)
      if (!id) continue
      if (row.entityType === 'documentNode') nodeIds.push(id)
      if (
        (row.entityType === 'requirement' && moreRequirements && !records.requirement.has(id)) ||
        (row.entityType === 'testcase' && moreTests && !records.testcase.has(id))
      )
        itemIds.push(id)
    }
    if (!nodeIds.length && !itemIds.length) return
    let alive = true
    createResolver()
      .request(projectId, { nodeIds, itemIds })
      .then((data) => {
        if (alive) setResolved({ rows, projectAccess, actorId, data })
      })
      .catch(() => {
        if (alive) setResolved(null)
      })
    return () => {
      alive = false
    }
  }, [ready, rows, source, projectId, projectAccess, actorId, records, moreRequirements, moreTests])

  const extra =
    resolved?.rows === rows &&
    resolved?.projectAccess === projectAccess &&
    resolved?.actorId === actorId
      ? resolved?.data
      : null
  function location(row) {
    const id = itemId(row, source, projectId)
    if (!ready || !id) return null
    const { entityType } = row
    if (entityType === 'documentNode') {
      const node = extra?.nodes.get(id)
      if (!node?.available || !node.documentId) return null
      return {
        page: 'spec-document',
        search: new URLSearchParams({ doc: node.documentId, node: id }).toString(),
      }
    }
    if (!['requirement', 'testcase', 'glossary'].includes(entityType)) return null
    const found = extra?.items.get(id)
    const record =
      records[entityType].get(id) || (found?.available && found.entityType === entityType && found)
    if (!record || record.deletedAt || (record.projectId && record.projectId !== projectId))
      return null
    const code = record.text_id || record.code
    if (entityType === 'glossary' && !code) return null
    const loc = commandRecordLocation({ id, entityType, type: record.type, code })
    if (loc.page === 'unknown-item-type' || (entityType !== 'glossary' && !can('read', loc.page)))
      return null
    return loc
  }

  return (row) => {
    const loc = location(row)
    if (!loc || !row.code)
      return (
        <span className="whitespace-nowrap font-mono font-bold text-ui-text-2">
          {row.visible === false || row.hidden ? '—' : row.code || '—'}
        </span>
      )
    const open = () => {
      if (onNavigate) onNavigate(loc.page, loc.search)
      else navigate(`${projectPath(projectId, loc.page)}?${loc.search}`)
    }
    return (
      <button
        type="button"
        className="ui-focus whitespace-nowrap rounded font-mono font-bold text-ui-accent-soft-fg hover:underline"
        onClick={open}
      >
        {row.code}
      </button>
    )
  }
}
