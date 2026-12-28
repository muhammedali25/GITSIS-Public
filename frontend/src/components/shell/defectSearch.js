import { resolveCodes } from '../../services/codeResolutionService.js'
import { searchProject } from '../../services/searchService.js'
import { getModel } from '../../utils/dataModelStore.js'
import { commandRecordLocation } from './actions/commandIntents.js'

export const isDefectCode = (query) => /^DF-\d{3,}$/i.test(query)

export function defectAccess(can, enabled) {
  const readable = getModel().itemTypes.some(
    (type) =>
      type.kind === 'test' && type.permissionComponent && can('read', type.permissionComponent),
  )
  return !readable ? 'denied' : enabled ? 'enabled' : 'hidden'
}

// Full-text search does not index defects. Resolve an exact code against the
// same authorized endpoint used by the explicit "open" command.
async function defectMatches(projectId, actorId, query, signal) {
  const response = await resolveCodes(projectId, [query], { signal, expectedActorId: actorId })
  const matches = new Map()
  for (const row of response?.items || []) {
    if (
      row.entityType !== 'defect' ||
      !row.id ||
      row.query !== query ||
      row.code?.toUpperCase() !== query.toUpperCase()
    )
      continue
    matches.set(row.id, {
      id: 'defect:' + row.id,
      code: row.code,
      title: row.title,
      link: commandRecordLocation(row),
    })
  }
  return [...matches.values()]
}

export async function searchPalette(projectId, actorId, access, query, options) {
  const fullText = searchProject(projectId, { q: query, limit: 12 }, options)
  if (access !== 'enabled' || !isDefectCode(query)) return fullText
  const [ordinary, exact] = await Promise.allSettled([
    fullText,
    defectMatches(projectId, actorId, query, options.signal),
  ])
  return {
    ...ordinary.value,
    defects: exact.value,
    error: ordinary.status === 'rejected' || exact.status === 'rejected',
  }
}
