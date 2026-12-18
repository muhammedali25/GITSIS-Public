// ============================================================================
//  traceMatrix.js  —  Izlenebilirlik matrisi icin saf hesaplar.
//  Seviye cifti (satir x sutun) secilir; hucre = aralarindaki bag (Satisfies / Verifies).
//  Bos satir/sutun (bagsiz) matrisin asil amacidir: bosluklar gorunur kalir.
// ============================================================================
import { LINK_TYPE } from './constants.js'
import { getModel } from './dataModelStore.js'

export const LEVELS = {
  get allreq() {
    return getModel().reqTypes({ active: false })
  },
  test: null,
}
export const ROW_LEVELS = ['allreq']
export const COL_LEVELS = ['allreq', 'test']
export const PRESETS = [
  { key: 'req-req', row: 'allreq', col: 'allreq' },
  { key: 'req-test', row: 'allreq', col: 'test' },
]

export function linkTypeFor(rowLevel, colLevel) {
  if (rowLevel !== 'allreq') return null
  if (colLevel === 'test') return LINK_TYPE.VERIFIES
  return colLevel === 'allreq' ? LINK_TYPE.SATISFIES : null
}

/** Verilen satir seviyesiyle gecerli sutun seviyeleri. */
export const validColLevels = (rowLevel) => COL_LEVELS.filter((c) => linkTypeFor(rowLevel, c))

// text_id null/bos olabilir (yetim kayit): karsilastirma asla firlatmaz.
const byTextId = (a, b) =>
  String(a.text_id ?? '').localeCompare(String(b.text_id ?? ''), undefined, { numeric: true })

/**
 * Matris modelini kurar.
 * @returns {{ linkType:string|null, rows:Array, cols:Array, cell:(r,c)=>object|null,
 *   rowCount:Map, colCount:Map, stats:object }}
 */
export function buildMatrix({ requirements, testCases, links, rowLevel, colLevel }) {
  const linkType = linkTypeFor(rowLevel, colLevel)
  const reqIn = (types) => (requirements || []).filter((r) => types.includes(r.type)).sort(byTextId)
  const rows = LEVELS[rowLevel] ? reqIn(LEVELS[rowLevel]) : []
  const cols =
    colLevel === 'test' ? [...(testCases || [])].sort(byTextId) : reqIn(LEVELS[colLevel] || [])
  if (!linkType)
    return {
      linkType,
      rows,
      cols,
      cell: () => null,
      rowCount: new Map(),
      colCount: new Map(),
      stats: emptyStats(rows, cols),
    }
  const index = new Map()
  const rowIds = new Set(rows.map((r) => r.id))
  const colIds = new Set(cols.map((c) => c.id))
  const rowCount = new Map(rows.map((r) => [r.id, 0]))
  const colCount = new Map(cols.map((c) => [c.id, 0]))
  let linkTotal = 0
  let suspect = 0
  for (const l of links || []) {
    if (l.type !== linkType || !rowIds.has(l.fromId) || !colIds.has(l.toId)) continue
    index.set(`${l.fromId}|${l.toId}`, { linkId: l.id, suspect: Boolean(l.isSuspect ?? l.suspect) })
    rowCount.set(l.fromId, rowCount.get(l.fromId) + 1)
    colCount.set(l.toId, colCount.get(l.toId) + 1)
    linkTotal++
    if (l.isSuspect ?? l.suspect) suspect++
  }
  const covered = (m) => [...m.values()].filter((n) => n > 0).length
  const stats = {
    rows: rows.length,
    cols: cols.length,
    rowsCovered: covered(rowCount),
    colsCovered: covered(colCount),
    links: linkTotal,
    suspect,
    rowPct: rows.length ? Math.round((covered(rowCount) / rows.length) * 100) : 0,
    colPct: cols.length ? Math.round((covered(colCount) / cols.length) * 100) : 0,
  }
  return {
    linkType,
    rows,
    cols,
    cell: (r, c) => index.get(`${r.id}|${c.id}`) || null,
    rowCount,
    colCount,
    stats,
  }
}

function emptyStats(rows, cols) {
  return {
    rows: rows.length,
    cols: cols.length,
    rowsCovered: 0,
    colsCovered: 0,
    links: 0,
    suspect: 0,
    rowPct: 0,
    colPct: 0,
  }
}

import { csvCell } from './csv.js'

/** Gorunen matrisi CSV (noktali virgul — Turk Excel; UTF-8 BOM) olarak uretir. */
export function matrixToCsv(
  model,
  { rows = model.rows, cols = model.cols, label, xMark = 'X' } = {},
) {
  const head = [label || '', ...cols.map((c) => c.text_id), 'Σ']
  const lines = [head.map(csvCell).join(';')]
  for (const r of rows) {
    const cells = cols.map((c) => {
      const cell = model.cell(r, c)
      return cell ? (cell.suspect ? `${xMark}?` : xMark) : ''
    })
    lines.push([r.text_id, ...cells, model.rowCount.get(r.id) ?? 0].map(csvCell).join(';'))
  }
  lines.push(['Σ', ...cols.map((c) => model.colCount.get(c.id) ?? 0), ''].map(csvCell).join(';'))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
