// Only keep the order of built-in roles and scoped fingerprints. A column name,
// attribute key, label or select option can originate in the imported file.
const roles = new Set([
  'ignore',
  'code',
  'title',
  'description',
  'field',
  'type',
  'parent',
  'method',
])
async function signature(scope, value) {
  const input = new TextEncoder().encode(JSON.stringify([scope, value]))
  const bytes = await crypto.subtle.digest('SHA-256', input)
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function mappingSnapshot(scope, headers, mapping) {
  const layout = await signature(scope, headers)
  const targets = await Promise.all(
    mapping.map(async ({ column, target, definition }, index) => {
      if (column !== index) throw new Error('Invalid column')
      if (roles.has(target)) return target
      const key =
        target === 'new' ? definition?.key : target?.startsWith('attribute:') && target.slice(10)
      if (!key) throw new Error('Invalid attribute')
      return { attribute: await signature(layout, key), create: target === 'new' }
    }),
  )
  return JSON.stringify({ version: 2, layout, targets })
}

// Resolve against current readable definitions and this preview only. Never
// replay stored definitions or options, even from a legacy manual profile.
function currentTargets({ mappings }, defs) {
  const live = new Map(defs.map(({ key }) => [key, { target: 'attribute:' + key }]))
  for (const { target, definition } of mappings) {
    if (definition?.key && !live.has(definition.key))
      live.set(definition.key, { target: 'new', definition })
    else if (!definition && target.startsWith('attribute:')) live.set(target.slice(10), { target })
  }
  return live
}

export async function resolveMapping(scope, saved, report, defs, canCreate) {
  if (
    !Array.isArray(saved.targets) ||
    saved.targets.length !== report.headers.length ||
    saved.layout !== (await signature(scope, report.headers))
  )
    return {}
  const live = new Map()
  if (saved.targets.some((item) => item?.attribute)) {
    const entries = [...currentTargets(report, defs)]
    await Promise.all(
      entries.map(async ([key, value]) => {
        live.set(await signature(saved.layout, key), value)
      }),
    )
  }
  return resolveTargets(saved.targets, live, canCreate)
}

export function legacyMapping(saved, report, defs, canCreate) {
  if (
    saved.version !== undefined ||
    JSON.stringify(saved.headers) !== JSON.stringify(report.headers) ||
    !Array.isArray(saved.mapping) ||
    saved.mapping.length !== report.headers.length
  )
    return {}
  const targets = saved.mapping.map((item, i) => {
    if (item?.column !== i) return null
    if (item.target === 'new') return { attribute: item.definition?.key, create: true }
    if (item.target?.startsWith('attribute:')) return { attribute: item.target.slice(10) }
    return item.target
  })
  return resolveTargets(targets, currentTargets(report, defs), canCreate)
}

function resolveTargets(targets, live, canCreate) {
  const mapping = []
  for (const [column, item] of targets.entries()) {
    if (roles.has(item)) {
      mapping.push({ column, target: item })
      continue
    }
    const match = live.get(item?.attribute)
    if (item?.create === true && !canCreate && (!match || match.definition)) return { denied: true }
    if (!match || (match.definition && item.create !== true)) return {}
    mapping.push({ column, ...match })
  }
  return { mapping }
}
