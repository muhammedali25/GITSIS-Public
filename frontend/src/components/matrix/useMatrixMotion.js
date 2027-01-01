import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useEffect, useRef } from 'react'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import './matrixMotion.css'

// A merged row can have fewer cells than the header. Use logical columns where available.
function crosshair(cell, table) {
  const row = cell.parentElement
  const key = cell.dataset.col
  const index = cell.cellIndex
  const at = (tr) => {
    const direct = tr.cells[index]
    if (key == null || direct?.dataset.col === key) return direct
    return Array.prototype.find.call(tr.cells, (td) => td.dataset.col === key)
  }
  const marks = new Map()
  const head = table.tHead?.rows[0]
  const findLabel = (tr) =>
    Array.prototype.find.call(
      tr.cells,
      (td) => td.scope === 'row' || td.dataset.col === 'item.id' || td.dataset.col === 'clause',
    )
  let label = findLabel(row)
  if (head) marks.set(at(head), 'head')
  const clip = table.parentElement.getBoundingClientRect()
  const top = Math.max(0, clip.top, head?.cells[0]?.getBoundingClientRect().bottom || 0)
  for (let i = 1; i <= index; i += 1) {
    const step = i > 6 ? 'far' : i > 3 ? 'mid' : 'near'
    const left = row.cells[index - i]
    if (left.getBoundingClientRect().right <= Math.max(0, clip.left)) break
    if (left && left !== label) marks.set(left, step)
  }
  let prev = row.previousElementSibling
  for (let i = 1; prev && prev.getBoundingClientRect().bottom > top; i++) {
    if (!label) {
      const candidate = findLabel(prev)
      if (candidate?.rowSpan > i) label = candidate
    }
    marks.set(at(prev), i > 6 ? 'far' : i > 3 ? 'mid' : 'near')
    prev = prev.previousElementSibling
  }
  // A merged label may start above the viewport. Hit-test its visible part
  // instead of walking back through every hidden row of a long chain.
  if (!label && prev && head && key != null) {
    const column = findLabel(head)?.getBoundingClientRect()
    const bounds = row.getBoundingClientRect()
    if (column) {
      const x = Math.max(0, clip.left, column.left)
      const y = Math.max(top, bounds.top)
      const right = Math.min(window.innerWidth, clip.right, column.right)
      const bottom = Math.min(window.innerHeight, clip.bottom, bounds.bottom)
      if (right > x && bottom > y) {
        const hit = table.ownerDocument.elementFromPoint?.((x + right) / 2, (y + bottom) / 2)
        const merged = hit?.closest?.('td[data-col="item.id"],td[data-col="clause"]')
        if (merged?.closest('table') === table) label = merged
      }
    }
  }
  if (label) marks.set(label, 'head')
  marks.set(cell, 'hit')
  marks.delete(undefined)
  return marks
}

function trackCells(table) {
  const grid = table.matches('[role="grid"]')
  const marked = new Map()
  let last
  let dwell
  let hold
  const clearMarks = () => {
    clearTimeout(dwell)
    clearTimeout(hold)
    last = null
    for (const target of marked.keys()) delete target.dataset.mxTrace
    marked.clear()
  }
  // Keep common cells lit and let the previous path ease back to its own table colours.
  const paint = (cell) => {
    clearTimeout(hold)
    const next = cell ? crosshair(cell, table) : new Map()
    const now = performance.now()
    for (const [target, expires] of marked) {
      if (next.has(target)) continue
      if (expires == null) {
        target.dataset.mxTrace = 'out'
        marked.set(target, now + sure(motionDuration(240)))
      } else if (expires <= now) {
        delete target.dataset.mxTrace
        marked.delete(target)
      }
    }
    for (const [target, part] of next) {
      if (target.dataset.mxTrace !== part) target.dataset.mxTrace = part
      marked.set(target, null)
    }
    hold = setTimeout(
      () => {
        for (const [target, expires] of marked) {
          if (expires == null) continue
          delete target.dataset.mxTrace
          marked.delete(target)
        }
      },
      sure(motionDuration(240)),
    )
  }
  const leave = (e) => {
    if (e.type === 'focusout' && e.relatedTarget instanceof Node && table.contains(e.relatedTarget))
      return
    clearTimeout(dwell)
    last = null
    if (marked.size) paint(null)
  }
  const point = (e) => {
    if (e.pointerType === 'touch' || e.buttons) return
    const cell = e.target.closest?.('td')
    if (!cell || cell.closest('table') !== table || (grid && !cell.hasAttribute('data-cell'))) {
      if (last) leave(e)
      return
    }
    if ((cell === last && e.type !== 'focusin') || prefersReducedMotion()) return
    clearTimeout(dwell)
    last = cell
    if (e.type === 'focusin') paint(cell)
    else {
      // Do not start a cascade for every cell crossed on the way to the target.
      dwell = setTimeout(() => {
        if (table.contains(cell) && !prefersReducedMotion()) paint(cell)
      }, 65)
    }
  }
  table.addEventListener('pointerover', point)
  table.addEventListener('focusin', point)
  table.addEventListener('pointerleave', leave)
  table.addEventListener('focusout', leave)
  const scroller = table.parentElement
  let settle
  const onScroll = () => {
    clearTimeout(settle)
    const focused = last && last.contains(table.ownerDocument.activeElement) ? last : null
    clearMarks()
    if (!focused) return
    last = focused
    settle = setTimeout(() => {
      if (last !== focused || !table.contains(focused) || prefersReducedMotion()) return
      const box = focused.getBoundingClientRect()
      const clip = scroller.getBoundingClientRect()
      if (
        box.bottom > clip.top &&
        box.top < clip.bottom &&
        box.right > clip.left &&
        box.left < clip.right
      )
        paint(focused)
    }, 90)
  }
  scroller?.addEventListener('scroll', onScroll, { passive: true })
  return () => {
    clearTimeout(settle)
    clearMarks()
    scroller?.removeEventListener('scroll', onScroll)
    table.removeEventListener('pointerover', point)
    table.removeEventListener('focusin', point)
    table.removeEventListener('pointerleave', leave)
    table.removeEventListener('focusout', leave)
  }
}

function visibleGaps(table, seen) {
  const scroller = table.parentElement
  if (!table.tBodies?.[0] || !scroller) return []
  const clip = scroller.getBoundingClientRect()
  const corner = table.tHead?.rows[0]?.cells[0]
  const header = corner?.getBoundingClientRect()
  const top = Math.max(0, clip.top + scroller.clientTop, header?.bottom || 0)
  const left = Math.max(
    0,
    clip.left + scroller.clientLeft,
    corner?.classList.contains('left-0') ? header.right : 0,
  )
  const bottom = Math.min(window.innerHeight, clip.top + scroller.clientTop + scroller.clientHeight)
  const right = Math.min(window.innerWidth, clip.left + scroller.clientLeft + scroller.clientWidth)
  if (bottom <= top || right <= left) return []
  const cells = []
  // All cells in one logical column have the same horizontal extent. Measure
  // it once per sweep, including when the column is entirely beyond the clip.
  const visibleColumns = new Map()
  const rows = table.tBodies[0].rows
  let first = 0
  let end = rows.length
  while (first < end) {
    const mid = (first + end) >> 1
    if (rows[mid].getBoundingClientRect().bottom <= top) first = mid + 1
    else end = mid
  }
  for (let i = first; i < rows.length; i++) {
    if (rows[i].getBoundingClientRect().top >= bottom) break
    for (const td of rows[i].querySelectorAll(':scope > td[data-mx-missing]')) {
      if (seen.has(td)) continue
      const column = td.dataset.col ?? td.cellIndex
      if (!visibleColumns.has(column)) {
        const rect = td.getBoundingClientRect()
        visibleColumns.set(column, rect.right > left && rect.left < right)
      }
      if (visibleColumns.get(column)) cells.push(td)
    }
  }
  return cells
}

// A wide grid can initially hide an entire gap column. Continue the same filter's
// sweep when another part comes into view, without replaying cells or moving focus.
function gapWave(table) {
  const scroller = table.parentElement
  const seen = new WeakSet()
  const batches = new Set()
  let settle
  const sweep = () => {
    if (!table.isConnected || prefersReducedMotion()) return
    const cells = visibleGaps(table, seen)
    if (!cells.length) return
    const step = motionDuration(Math.min(36, 900 / Math.max(1, cells.length - 1)))
    cells.forEach((cell, i) => {
      seen.add(cell)
      cell.dataset.mxPulse = String(i)
      cell.style.setProperty('--mx-delay', `${i * step}ms`)
    })
    const clear = () => {
      clearTimeout(timer)
      batches.delete(clear)
      for (const cell of cells) {
        delete cell.dataset.mxPulse
        cell.style.removeProperty('--mx-delay')
      }
    }
    const timer = setTimeout(clear, sure((cells.length - 1) * step + motionDuration(700)))
    batches.add(clear)
  }
  const schedule = () => {
    clearTimeout(settle)
    settle = setTimeout(sweep, 100)
  }
  sweep()
  scroller.addEventListener('scroll', schedule, { passive: true })
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
  observer?.observe(scroller)
  return () => {
    clearTimeout(settle)
    scroller.removeEventListener('scroll', schedule)
    observer?.disconnect()
    for (const clear of batches) clear()
  }
}

// A new filter starts a sweep. Pagination and background refreshes do not.
export function useMatrixMotion(grid, rows, filter, ready = true, response, query) {
  const requested = useRef(null)
  const resolved = useRef(null)
  useEffect(() => {
    const table = grid.current
    if (requested.current?.filter !== filter) requested.current = { filter, played: false }
    // The server-filtered grid briefly renders its old data while the new request starts.
    if (response && resolved.current?.response !== response) resolved.current = { response, query }
    if (response && resolved.current.query !== query) return
    if (!table || !ready || !rows.length) return
    let stopTracking
    let wave
    let waveTimer
    const syncMotion = () => {
      stopTracking?.()
      stopTracking = undefined
      if (prefersReducedMotion()) {
        clearTimeout(waveTimer)
        wave?.()
        wave = undefined
      } else stopTracking = trackCells(table)
    }
    syncMotion()
    const unsubscribe = subscribeMotion(syncMotion)
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    media?.addEventListener?.('change', syncMotion)
    if (filter && !requested.current.played && !prefersReducedMotion()) {
      waveTimer = setTimeout(() => {
        if (!table.isConnected || prefersReducedMotion()) return
        requested.current.played = true
        wave = gapWave(table)
      }, 40)
    }
    return () => {
      unsubscribe()
      media?.removeEventListener?.('change', syncMotion)
      stopTracking?.()
      clearTimeout(waveTimer)
      wave?.()
    }
  }, [grid, rows, filter, ready, response, query])
}
