// ============================================================================
//  SelectionBar.jsx — Şartname görünümünde metin seçilince beliren küçük araç çubuğu:
//  "Tartışma başlat". Seçim tek bir
//  `data-anchor-field` alanı içinde olmalıdır; çapa { field, start, end, quote } üretilir.
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { Button } from '../ui/index.js'
import { captureAnchor } from './anchor.js'

export default function SelectionBar({
  onDiscuss,
  containerSelector = '[data-testid="spec-scroll"]',
}) {
  const { t } = useLang()
  const { paused, hostRef } = useDocumentWindow()
  const [state, setState] = useState(null) // { anchor, nodeId, x, y }
  useEffect(() => {
    if (paused) {
      setState(null)
      return
    }
    let timer
    const read = () => {
      const sel = window.getSelection?.()
      const root = (hostRef?.current || document).querySelector(containerSelector)
      if (!sel || sel.isCollapsed || !root) return setState(null)
      const anchor = captureAnchor(root, sel)
      if (!anchor) return setState(null)
      const range = sel.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      const el = (
        range.startContainer.nodeType === 1
          ? range.startContainer
          : range.startContainer.parentElement
      )?.closest?.('[data-node-id]')
      if (!el) return setState(null)
      setState({
        anchor,
        nodeId: el.getAttribute('data-node-id'),
        x: rect.left + rect.width / 2,
        y: rect.top,
      })
    }
    const onUp = () => {
      clearTimeout(timer)
      timer = setTimeout(read, 0)
    }
    const onDown = (e) => {
      if (!e.target.closest?.('[data-testid="selection-bar"]')) setState(null)
    }
    document.addEventListener('mouseup', onUp)
    document.addEventListener('keyup', onUp)
    document.addEventListener('mousedown', onDown)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mouseup', onUp)
      document.removeEventListener('keyup', onUp)
      document.removeEventListener('mousedown', onDown)
    }
  }, [containerSelector, paused, hostRef])
  if (paused || !state) return null
  const done = () => {
    window.getSelection?.()?.removeAllRanges?.()
    setState(null)
  }
  return (
    <div
      role="toolbar"
      aria-label={t('review.selection.bar')}
      data-testid="selection-bar"
      style={{
        position: 'fixed',
        left: Math.max(8, state.x - 110),
        top: Math.max(8, state.y - 40),
        zIndex: 60,
      }}
      className="flex gap-1 rounded-lg border border-ui-line bg-ui-surface p-1 shadow-e2"
    >
      <Button
        size="sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          onDiscuss(state)
          done()
        }}
        data-testid="selection-discuss"
      >
        {t('review.selection.discuss')}
      </Button>
    </div>
  )
}
