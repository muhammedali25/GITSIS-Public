// check-bulk, her iki yönde doğrudan belge bağını, okuma, rol ve kilitleri denetler.
// Her hedefin depolama yönünü sunucunun onayladığı çift belirler.
import { LINK_TYPE } from './constants.js'
import { GLOSSARY_KEY } from './dataModel.js'

export function buildLinkOptions({
  model,
  subject,
  subjectKind,
  requirements = [],
  testCases = [],
  glossary = [],
  links = [],
  pairs = [],
  t,
  lang = 'tr',
}) {
  if (!subject) return []
  const rows = new Map([...requirements, ...testCases, ...glossary].map((r) => [r.id, r]))
  const byKind = new Map()
  const fixed = LINK_TYPE
  const existing = new Set(links.map((l) => JSON.stringify([l.type, l.fromId, l.toId])))
  for (const pair of pairs) {
    if (pair.sourceId !== subject.id || pair.targetId === subject.id) continue
    const target = rows.get(pair.targetId)
    if (!target) continue
    for (const { type, fromId, toId } of pair.allowed || []) {
      const forward = fromId === subject.id && toId === target.id
      const reverse = toId === subject.id && fromId === target.id
      if (!forward && !reverse) continue
      const lt = model.linkType(type)
      if (!lt || lt.isActive === false || existing.has(JSON.stringify([type, fromId, toId])))
        continue
      const subjectType = subjectKind === 'glossary' ? GLOSSARY_KEY : subject.type
      const targetType = type === fixed.ASSIGNED_TO && forward ? GLOSSARY_KEY : target.type
      const from = forward ? subjectType : targetType
      const to = forward ? targetType : subjectType
      const rule = model.ruleFor(type, from, to)
      if (!rule || rule.allowed === false || !model.isActive(from) || !model.isActive(to)) continue
      let key
      let label
      if (type === fixed.SATISFIES) {
        key = forward ? 'satisfies-down' : 'satisfies-up'
        label = t(forward ? 'linkadd.kind.down' : 'linkadd.kind.up')
      } else if (type === fixed.VERIFIES) {
        key = forward ? 'verified-by' : 'verifies'
        label = t(forward ? 'linkadd.kind.test' : 'linkadd.kind.verifies')
      } else if (type === fixed.ASSIGNED_TO) {
        key = forward ? 'assign-term' : 'assigned-to'
        label = t(forward ? 'linkadd.kind.term' : 'linkadd.kind.assignedTo')
      } else if (type === 'related' && lt.category === 'reference') {
        key = forward ? 'custom:related:fwd' : 'custom:related:bwd'
        label = model.linkName(type, forward ? 'forward' : 'backward', lang)
      } else continue
      if (!byKind.has(key)) {
        const bodies = new Map()
        byKind.set(key, {
          key,
          label,
          type,
          bodies,
          candidates: [],
          toStore: (id) => bodies.get(id),
        })
      }
      const option = byKind.get(key)
      if (!option.bodies.has(target.id)) option.candidates.push(target)
      option.bodies.set(target.id, { type, fromId, toId })
    }
  }
  const order = ['verified-by', 'satisfies-up', 'satisfies-down', 'assign-term']
  return [...byKind.values()].sort(
    (a, b) =>
      (order.includes(a.key) ? order.indexOf(a.key) : order.length) -
      (order.includes(b.key) ? order.indexOf(b.key) : order.length),
  )
}
