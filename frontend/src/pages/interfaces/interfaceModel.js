import { foldLoose } from '../../utils/search.js'

export const KINDS = ['data', 'electrical', 'mechanical']
export const LINKS = [
  { key: 'documents', field: 'documentIds', impact: 'impactDocumentIds', page: 'spec-document' },
  {
    key: 'requirements',
    field: 'requirementIds',
    impact: 'impactRequirementIds',
    page: 'req-system',
  },
  { key: 'tests', field: 'testIds', impact: 'impactTestIds', page: 'test-system' },
]
export const TECHNICAL = ['protocol', 'messageId', 'signal', 'unit', 'periodMs']
export const LIMITS = {
  code: 80,
  name: 200,
  protocol: 200,
  messageId: 120,
  signal: 200,
  unit: 64,
  description: 4000,
}

export function suggestCode(prefix, rows) {
  const head = [prefix?.trim().replace(/-+$/, ''), 'IF'].filter(Boolean).join('-')
  const used = new Set(rows.map((row) => row.code.trim().toUpperCase()))
  let n = 1
  while (true) {
    const code = head + '-' + String(n++).padStart(3, '0')
    if (!used.has(code.toUpperCase())) return code
  }
}

export function valuesOf(draft) {
  const result = {
    sourceId: draft.sourceId || '',
    targetId: draft.targetId || '',
    kind: draft.kind || 'data',
    periodMs: String(draft.periodMs ?? '').trim() ? Number(draft.periodMs) : null,
  }
  for (const field of Object.keys(LIMITS)) result[field] = (draft[field] ?? '').trim()
  for (const { field } of LINKS) result[field] = draft[field] ?? []
  return result
}

export function validate(values, data, id) {
  const { sourceId, targetId, code, name, periodMs } = values
  if (!code || !name) return 'ifm.required'
  if (!sourceId || !targetId || sourceId === targetId) return 'ifm.distinct'
  if (periodMs != null && (!Number.isFinite(periodMs) || periodMs <= 0 || periodMs > 2147483647))
    return 'ifm.invalidPeriod'
  if (LINKS.some(({ field }) => values[field].length > 500)) return 'ifm.tooMany'
  if (data.interfaces.some((row) => row.id !== id && row.code.toUpperCase() === code.toUpperCase()))
    return 'ifm.duplicate'
  return null
}

// Only use the options returned for this project and access scope.
export function indexOptions(data) {
  const components = new Map(
    data.components.map(({ id, name, partNo }) => [id, [name, partNo].filter(Boolean).join(' · ')]),
  )
  const groups = LINKS.map((group) => {
    const options = data[group.key].map(({ id, code, title }) => ({
      value: id,
      label: [code, title].filter(Boolean).join(' · '),
    }))
    return { ...group, options, byId: new Map(options.map((o) => [o.value, o.label])) }
  })
  return { components, groups }
}

export function linkedOptions(row, group, includeImpact = false) {
  const ids = row[group.field] || []
  const all = includeImpact ? [...new Set([...ids, ...(row[group.impact] || [])])] : ids
  return all.filter((id) => group.byId.has(id))
}

export function searchableText(row, { components, groups }) {
  return foldLoose(
    [
      row.code,
      row.name,
      row.description,
      components.get(row.sourceId),
      components.get(row.targetId),
      ...TECHNICAL.map((field) => row[field]),
      ...groups.flatMap((group) =>
        linkedOptions(row, group, row.needsReview).map((id) => group.byId.get(id)),
      ),
    ].join(' '),
  )
}
