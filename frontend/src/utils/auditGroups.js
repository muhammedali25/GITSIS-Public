// ============================================================================
//  auditGroups.js — Tek işlemin art arda yazdığı denetim kayıtlarını toplar.
//  Aynı toplu işlemin satırları ya da aynı kişinin aynı kayda iki saniye içinde yazdıkları bir
//  işlemdir. Yalnız ardışık satırlar toplanır, sıra ve içerik değişmez.
// ============================================================================
import { splitBatch } from './serverText.js'

const SAME_MOMENT_MS = 2000

function together(a, b) {
  const [x, y] = [a, b].map((row) => splitBatch(row.message).batchId)
  if (x || y) return x === y
  return Boolean(
    a.actor &&
    a.textId &&
    a.actor === b.actor &&
    a.textId === b.textId &&
    Math.abs(new Date(a.createdAt) - new Date(b.createdAt)) <= SAME_MOMENT_MS,
  )
}

/** @returns {Array<{ row, more: object[] }>} `more`: ilk satırın altında kapalı duran kayıtlar */
export function groupAudit(rows) {
  const groups = []
  for (const row of rows) {
    const last = groups.at(-1)
    if (last && together(last.more.at(-1) ?? last.row, row)) last.more.push(row)
    else groups.push({ row, more: [] })
  }
  return groups
}
