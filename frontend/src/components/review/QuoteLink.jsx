import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motionOff, visibleBox } from '../spec/liveEffects.js'
import { resolveAnchorRange } from './anchor.js'
import './discussionEffects.css'

// Read geometry only. Never wrap React nodes, touch the selection or run the jump action.
function quoteRects(field, anchor) {
  if (!field || field.isContentEditable || !anchor.quote?.trim() || anchor.outdated) return []
  const text = field.textContent
  const offsets = resolveAnchorRange(text, anchor)
  if (!offsets) return []
  const [start, end] = offsets
  if (
    (anchor.start !== start || anchor.end !== end) &&
    text.indexOf(anchor.quote, start + 1) !== -1
  )
    return []
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let offset = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = offset + node.length
    if (offset <= start && start < next) range.setStart(node, start - offset)
    if (end <= next) {
      range.setEnd(node, end - offset)
      if (!range.getClientRects || range.toString() !== anchor.quote) break
      return Array.from(range.getClientRects()).filter((r) => {
        if (
          !r.width ||
          !r.height ||
          r.left < 0 ||
          r.right > window.innerWidth ||
          r.top < 0 ||
          r.bottom > window.innerHeight
        )
          return false
        const visible = (x) => field.contains(document.elementFromPoint(x, r.top + r.height / 2))
        return visible(r.left + 1) && visible(r.right - 1)
      })
    }
    offset = next
  }
  return []
}

export default function QuoteLink({ card, thread, fieldFor, onDismiss }) {
  const [link, setLink] = useState(null)
  useLayoutEffect(() => {
    const source = card.current?.querySelector('[data-quote-button]')
    const box = visibleBox(source)
    const field = box && fieldFor?.(thread)
    const rects = quoteRects(field, thread.anchor)
    if (!rects.length) {
      setLink(null)
      return
    }
    const y1 = box.top + box.height / 2
    const distance = (r) => Math.abs(r.top + r.height / 2 - y1)
    const dest = rects.reduce((best, r) => (distance(r) < distance(best) ? r : best))
    const onRight = box.left >= dest.right
    const x1 = onRight ? box.left : box.right
    const x2 = onRight ? dest.right : dest.left
    const y2 = dest.top + dest.height / 2
    const mid = (x1 + x2) / 2
    setLink({
      rects,
      path: `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`,
      animate: !motionOff(),
    })
    function clear() {
      dispose()
      setLink(null)
      // Escape veya kaydırma iki tetikleyiciyi de kapatır. Sonraki gerçek
      // işaretçi girişi, odak hâlâ alıntıdayken de bağlantıyı tekrar açabilir.
      onDismiss()
    }
    const escape = (event) => {
      if (event.key === 'Escape') clear()
    }
    const observer = new MutationObserver(clear)
    observer.observe(field, { childList: true, characterData: true, subtree: true })
    // A pane can resize independently of the window. Ignore the initial size report.
    let measured = false
    const sizes =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (measured) clear()
            measured = true
          })
    sizes?.observe(field)
    sizes?.observe(source)
    window.addEventListener('scroll', clear, true)
    window.addEventListener('resize', clear)
    window.addEventListener('blur', clear)
    document.addEventListener('pointerdown', clear, true)
    document.addEventListener('keydown', escape)
    document.addEventListener('visibilitychange', clear)
    document.addEventListener('fullscreenchange', clear)
    function dispose() {
      observer.disconnect()
      sizes?.disconnect()
      window.removeEventListener('scroll', clear, true)
      window.removeEventListener('resize', clear)
      window.removeEventListener('blur', clear)
      document.removeEventListener('pointerdown', clear, true)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('visibilitychange', clear)
      document.removeEventListener('fullscreenchange', clear)
    }
    return dispose
  }, [card, fieldFor, thread, onDismiss])
  if (!link) return null
  return createPortal(
    <svg
      aria-hidden="true"
      className="gs-quote-link"
      data-animate={link.animate}
      width="100%"
      height="100%"
    >
      {link.rects.map((r, i) => (
        <rect key={i} x={r.left} y={r.top} width={r.width} height={r.height} rx="2" />
      ))}
      <path pathLength="1" d={link.path} fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>,
    document.fullscreenElement || document.body,
  )
}
