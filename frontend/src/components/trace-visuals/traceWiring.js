// ============================================================================
//  traceWiring.js — izlenebilirlik görsellerini ekranlara bağlayan SAF yardımcılar (çizim yok).
//  Girdi: AppContext'teki requirements / links / testCases. Satisfies: fromId = üst, toId = alt;
//  Verifies: fromId = gereksinim, toId = test.
// ============================================================================
import { LINK_TYPE, REQ_TYPE } from '../../utils/constants.js'
import { getDisplayLabel } from '../../utils/format.js'
import { isSuspectEvidence } from '../../utils/verification.js'
import { linkStateOf } from './traceVisualUtils.js'

export const LEVEL_OF_REQ_TYPE = Object.freeze({ [REQ_TYPE.GENERIC]: 'requirement' })
const codeOf = (r) => r?.text_id || r?.id || ''
const itemOf = (r) => ({ id: r.id, code: codeOf(r), title: getDisplayLabel(r).text })

/** Isı haritası: satır = gereksinim tipi, sütun = kapsanmış / boşluk. cov = computeCoverage çıktısı. */
export function coverageHeatData(cov, typeLabel = (k) => k) {
  const order = []
  const cells = {}
  const bump = (r, col) => {
    if (!order.includes(r.type)) order.push(r.type)
    const k = `${r.type}:${col}`
    cells[k] = (cells[k] || 0) + 1
  }
  for (const r of cov?.covered || []) bump(r, 'covered')
  for (const r of cov?.uncovered || []) bump(r, 'gap')
  return {
    rows: order.map((type) => ({ id: type, label: typeLabel(type) })),
    cells,
  }
}

/** Boşluk mini haritası: kapsanabilir her gereksinim bir kare; testsiz olanlar boşluk. */
export function gapMapItems(cov) {
  const mk = (r, gap) => ({ id: r.id, label: codeOf(r), gap })
  return [
    ...(cov?.uncovered || []).map((r) => mk(r, true)),
    ...(cov?.covered || []).map((r) => mk(r, false)),
  ]
}

/** Yalnız görünen gereksinimlerden oluşan zincir. */
export function chainStepsFor(row, requirements = [], links = [], testCases = []) {
  if (row?.type !== REQ_TYPE.GENERIC) return null
  const reqById = new Map(requirements.map((r) => [r.id, r]))
  const testById = new Map(testCases.map((t) => [t.id, t]))
  const up = new Map() // child -> parents
  const down = new Map() // parent -> children
  const tests = new Map() // req -> [testId]
  for (const l of links) {
    if (l.type === LINK_TYPE.SATISFIES && reqById.has(l.fromId) && reqById.has(l.toId)) {
      ;(down.get(l.fromId) || down.set(l.fromId, []).get(l.fromId)).push(l.toId)
      ;(up.get(l.toId) || up.set(l.toId, []).get(l.toId)).push(l.fromId)
    } else if (l.type === LINK_TYPE.VERIFIES) {
      ;(tests.get(l.fromId) || tests.set(l.fromId, []).get(l.fromId)).push(l.toId)
    }
  }
  const walk = (map) => {
    const seen = new Set([row.id])
    const stack = [row.id]
    while (stack.length) {
      for (const n of map.get(stack.pop()) || []) {
        if (!seen.has(n)) {
          seen.add(n)
          stack.push(n)
        }
      }
    }
    seen.delete(row.id)
    return seen
  }
  const ancestors = walk(up)
  const descendants = walk(down)
  const items = (ids) =>
    [...ids]
      .map((id) => reqById.get(id))
      .filter(Boolean)
      .map(itemOf)
  const testIds = new Set()
  for (const id of [row.id, ...descendants]) for (const tid of tests.get(id) || []) testIds.add(tid)
  return [
    { key: 'parents', items: items(ancestors) },
    { key: 'requirement', items: [itemOf(row)] },
    { key: 'children', items: items(descendants) },
    {
      key: 'test',
      items: [...testIds]
        .map((id) => testById.get(id))
        .filter(Boolean)
        .map(itemOf),
    },
  ].filter((step) => step.items.length)
}

/** Zincirde kendisi dışında başka madde var mı (şeridi göstermeye değer mi)? */
export const chainHasContext = (steps, rowId) =>
  Boolean(steps?.some((s) => s.items.some((i) => i.id !== rowId)))

/** Bağ grafiği: düğümler seviyeye göre sütunlara, bağlar durumuyla. En çok `limit` bağ. */
export function graphDataFrom(requirements = [], links = [], testCases = [], { limit = 60 } = {}) {
  const reqById = new Map(requirements.map((r) => [r.id, r]))
  const testById = new Map(testCases.map((t) => [t.id, t]))
  const valid = links.filter(
    (l) =>
      reqById.has(l.fromId) &&
      l.fromId !== l.toId &&
      ((l.type === LINK_TYPE.SATISFIES && reqById.has(l.toId)) ||
        (l.type === LINK_TYPE.VERIFIES && testById.has(l.toId))),
  )
  const shown = valid.slice(0, limit)
  // Sütunlar yalnız görünen bağların derinliğine göre hesaplanır.
  const incoming = new Map()
  for (const { fromId, toId } of shown) {
    if (!incoming.has(toId)) incoming.set(toId, [])
    incoming.get(toId).push(fromId)
  }
  const depth = new Map()
  const colOf = (id) => {
    if (!depth.has(id)) {
      depth.set(id, 0) // Eski döngüsel verilerde sonsuz özyinelemeyi engelle.
      for (const parent of incoming.get(id) || []) {
        depth.set(id, Math.max(depth.get(id), 1 + colOf(parent)))
      }
    }
    return depth.get(id)
  }
  const nodeMap = new Map()
  const addNode = (id) => {
    if (nodeMap.has(id)) return
    const rec = reqById.get(id) || testById.get(id)
    nodeMap.set(id, { id, label: codeOf(rec), col: colOf(id) })
  }
  const out = shown.map((l) => {
    addNode(l.fromId)
    addNode(l.toId)
    const state = linkStateOf({ suspect: isSuspectEvidence(l), covered: 1, total: 1 })
    return { id: l.id ?? `${l.fromId}>${l.toId}`, from: l.fromId, to: l.toId, state }
  })
  return { nodes: [...nodeMap.values()], links: out, total: valid.length, shown: shown.length }
}

/** Mevcut üst → alt bağları. */
export function sankeyFlowsFrom(requirements = [], links = []) {
  const reqById = new Map(requirements.map((r) => [r.id, r]))
  const m = new Map()
  for (const l of links) {
    if (l.type !== LINK_TYPE.SATISFIES) continue
    const a = reqById.get(l.fromId)
    const b = reqById.get(l.toId)
    if (!a || !b || a.id === b.id) continue
    const k = `${codeOf(a)}\u0000${codeOf(b)}`
    m.set(k, (m.get(k) || 0) + 1)
  }
  return [...m].map(([k, value]) => {
    const [from, to] = k.split('\u0000')
    return { from, to, value }
  })
}

/** Sayaç animasyonu için saf değer: 0..1 ilerlemeye göre hedefe yumuşak yaklaşır (easeOutCubic). */
export function countUpValue(target, progress) {
  const p = Math.min(1, Math.max(0, progress))
  if (p >= 1) return target
  return Math.round(target * (1 - Math.pow(1 - p, 3)))
}
