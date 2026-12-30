import { useLayoutEffect, useRef, useState } from 'react'
import { PaneResizeHandle } from '../ui/SplitPane.jsx'
import { useLang } from '../../context/LanguageContext.jsx'

// Keep the selected row, or the first visible row, at the same reading position.
function capture(page) {
  const bounds = page.getBoundingClientRect()
  let row = page.querySelector('[aria-current="true"][data-peer-id]')
  const box = row?.getBoundingClientRect()
  if (!box || box.top >= bounds.bottom || box.bottom <= bounds.top) {
    row = document.elementFromPoint?.(bounds.left + 16, bounds.top + 24)?.closest('[data-peer-id]')
    if (!row || !page.contains(row)) return null
  }
  return { page, row, offset: row.getBoundingClientRect().top - bounds.top }
}

export default function ReadingSplit({ children, ratio }) {
  const { lang } = useLang()
  const host = useRef(null)
  const anchors = useRef(null)
  const [size, setSize] = useState(0)
  const [fraction, setFraction] = useState(ratio.current)
  useLayoutEffect(() => {
    const el = host.current
    const measure = () => setSize(Math.max(0, el.clientWidth - 12))
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    for (const anchor of anchors.current || []) {
      if (!anchor || !anchor.row.isConnected) continue
      const { page, row, offset } = anchor
      page.scrollTop += row.getBoundingClientRect().top - page.getBoundingClientRect().top - offset
    }
    anchors.current = null
  }, [fraction])
  const wide = size >= 600
  const min = Math.max(285, Math.round(size * 0.23))
  const width = Math.max(min, Math.min(size - min, Math.round(size * fraction)))
  const resize = (next) => {
    if (next === width) return
    anchors.current = Array.from(host.current.querySelectorAll('[data-reading-doc]'), capture)
    ratio.current = next / size
    setFraction(ratio.current)
  }
  return (
    <div
      ref={host}
      className="gx-read-split"
      data-wide={wide}
      style={wide ? { gridTemplateColumns: width + 'px 12px minmax(0,1fr)' } : undefined}
    >
      {children[0]}
      {wide && (
        <PaneResizeHandle
          leftPane
          width={width}
          min={min}
          max={size - min}
          defaultWidth={Math.round(size / 2)}
          onWidthChange={resize}
          testId="reading-resize"
          label={
            lang === 'en'
              ? 'Reading pane widths · double-click to balance'
              : 'Okuma alanı genişlikleri · eşitlemek için çift tıkla'
          }
        />
      )}
      {children[1]}
    </div>
  )
}
