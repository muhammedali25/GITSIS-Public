function isMove(row) {
  return Boolean(row?.left && row.right && (row.moved || row.change === 'moved'))
}

// Older responses only carry the two readable ordinals on moved pairs.
// Reinsert those origins before applying the changes-only filter.
function originalOrder(page) {
  if (page.leftOrder) return page.leftOrder
  const left = page.rows.filter((row) => row.left)
  const positioned = (row) => isMove(row) && Number.isInteger(row.left.position)
  const order = left.filter((row) => !positioned(row)).map((row) => row.index)
  const moves = left.filter(positioned).sort((a, b) => a.left.position - b.left.position)
  for (const row of moves) {
    order.splice(Math.max(0, row.left.position - 1 - (page.offset || 0)), 0, row.index)
  }
  return order
}

// Page and navigate by pair ID, lay out by edition. Keep shared paragraphs
// aligned and place the two ends of each move in their respective gaps.
export function parallelLayout(page, only) {
  const rows = (page?.rows || []).filter((row) => !only || row.change)
  const moves = rows.filter(isMove)
  if (!moves.length) return { slots: rows.map((row) => ({ left: row, right: row })), links: [] }

  const byId = new Map(rows.map((row) => [row.index, row]))
  const left = originalOrder(page)
    .map((id) => byId.get(id))
    .filter(Boolean)
  const right = rows.filter((row) => row.right)
  const rank = new Map(left.map((row, i) => [row, i]))
  // Descendants can travel with a heading without being classified as a
  // second move. Align only shared rows that no other shared row crosses.
  const common = (row) => row.left && row.right && !isMove(row)
  const stable = left.filter(common)
  const sharedRank = new Map(stable.map((row, i) => [row, i]))
  const slots = []
  let a = 0
  let b = 0
  function gap(endA, endB) {
    while (a < endA || b < endB) {
      const old = a < endA && left[a]
      const next = b < endB && right[b]
      // Even a single filtered move has a direction. Never show a missing
      // edition notice in the space opposite an origin or destination.
      if (old && old === next && old.left.position === old.right.position) {
        slots.push({ left: left[a++], right: right[b++] })
      } else if (old && old === next && old.left.position > old.right.position) {
        slots.push({ right: right[b++] })
      } else if (old && next && old !== next && old.right && next.left) {
        slots.push({ left: left[a++], right: right[b++] })
      } else if (old && next && old.right && !next.left) {
        slots.push({ left: next, right: right[b++] })
      } else if (old) {
        slots.push({ left: left[a++], right: old.right ? null : old })
      } else {
        slots.push({ left: next.left ? null : next, right: right[b++] })
      }
    }
  }
  let shared = 0
  let highest = -1
  for (const [i, row] of right.entries()) {
    if (!common(row)) continue
    const order = sharedRank.get(row)
    const aligned = order === shared && highest < order
    shared++
    highest = Math.max(highest, order)
    if (!aligned) continue
    const j = rank.get(row)
    gap(j, i)
    slots.push({ left: row, right: row })
    a = j + 1
    b = i + 1
  }
  gap(left.length, right.length)
  const links = moves.map((row) => ({ row }))
  const byRow = new Map(links.map((link) => [link.row, link]))
  slots.forEach((slot, i) => {
    if (byRow.has(slot.left)) byRow.get(slot.left).from = i
    if (byRow.has(slot.right)) byRow.get(slot.right).to = i
  })
  return { slots, links }
}
