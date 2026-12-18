import { applyLocalOps } from '../chainUtils.js'

export const risksRichLoss = (c) => Boolean(c?.rich && c.rich.state !== 'invalidated')

export function matchesContent(c, filter, warningPages) {
  const images = c.rich?.images > 0 || /^\[Görsel \d+\]$/.test(c.text)
  const tables = c.rich?.tables > 0 || Boolean(c.wordCell)
  if (filter === 'images') return images
  if (filter === 'tables') return tables
  if (filter !== 'problems') return true
  return Boolean(
    !Number.isFinite(c.confidence) ||
    c.confidence < 0.7 ||
    c.decision === 'clause' ||
    c.wordCell?.unmapped ||
    warningPages.has(c.page) ||
    (c.rich && c.rich.state !== 'ready') ||
    ((images || tables) && ['reject', 'heading'].includes(c.decision || c.classification)),
  )
}

// Filtrede atlanan bir maddeyle birleştirme. Sunucu daima fiziksel komşuyu kullanır.
export function mergeNeighbour(candidates, visible, index) {
  const current = visible[index]
  const next = visible[index + 1]
  return current && next && candidates[candidates.indexOf(current) + 1] === next ? next : null
}

export function applyTriageOps(candidates, ops) {
  const list = applyLocalOps(candidates, ops)
  const levels = new Map()
  for (const op of ops) {
    if (op.op === 'set' && op.level !== undefined) levels.set(op.id, op.level)
  }
  if (levels.size) {
    for (const c of list) if (levels.has(c.id)) c.level = levels.get(c.id)
  }
  return list
}

// Geri alma yalnız karar değişikliklerini kapsar. Sunucuya önceki aday nesnelerini göndermeyiz.
function decisionsByValue(changed) {
  const groups = new Map()
  for (const c of changed) {
    const key = c.decision ?? null
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(c.id)
  }
  return Array.from(groups, ([decision, ids]) => ({ op: 'bulk', ids, decision }))
}

export function decisionChange(before, after) {
  const prev = []
  const next = []
  for (let i = 0; i < before.length; i++) {
    if ((before[i].decision ?? null) === (after[i].decision ?? null)) continue
    prev.push(before[i])
    next.push(after[i])
  }
  if (!prev.length) return null
  return { undo: decisionsByValue(prev), redo: decisionsByValue(next) }
}
