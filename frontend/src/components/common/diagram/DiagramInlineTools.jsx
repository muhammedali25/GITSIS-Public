import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import usePopupDismiss from '../../../hooks/usePopupDismiss.js'
import useViewportPopup from '../../../hooks/useViewportPopup.js'
import { WidthControl, clampWidth } from './DiagramControls.jsx'
import { diagramBounds } from './diagramCanvas.js'
import { DIAGRAM_ATTR, decodeDiagram } from './diagramModel.js'
import { useDiagramText } from './useDiagramText.js'

export default function DiagramInlineTools({
  image,
  onResize,
  onEdit,
  onDelete,
  onDetails,
  close,
}) {
  const t = useDiagramText()
  const panel = useRef(null)
  const trigger = useMemo(() => ({ current: image }), [image])
  const bounds = useMemo(
    () => diagramBounds(decodeDiagram(image.getAttribute(DIAGRAM_ATTR))),
    [image],
  )
  const [resized, setResized] = useState(null)
  const width =
    resized?.image === image
      ? resized.width
      : clampWidth(Number(image.getAttribute('width')) || bounds.width)
  useViewportPopup(true, trigger, panel, { align: 'start', gap: 6 })
  usePopupDismiss(true, trigger, panel, (restore) => {
    close()
    if (restore) image.focus({ preventScroll: true })
  })
  useLayoutEffect(() => {
    image.setAttribute('data-size-active', 'true')
    if (document.activeElement === image)
      panel.current?.querySelector('input[type="range"]')?.focus({ preventScroll: true })
    return () => image.removeAttribute('data-size-active')
  }, [image])
  const resize = (next) => {
    if (next === width) return
    if (onResize(image, next)) setResized({ image, width: next })
    else close()
  }
  return createPortal(
    <div
      ref={panel}
      role="group"
      aria-label={t('documentSize')}
      className="diagram-inline-tools fixed z-[70] flex w-[21rem] max-w-[calc(100vw-1rem)] flex-col gap-1 overflow-auto rounded-xl border border-ui-line bg-ui-surface p-2 text-sm text-ui-text shadow-e3"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <WidthControl width={width} bounds={bounds} onChange={resize} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-1 border-t border-ui-line pt-1 text-xs font-semibold">
        <button
          type="button"
          className="ui-focus rounded-md px-2 py-1.5 text-ui-accent hover:bg-ui-surface-2"
          onClick={() => {
            image.focus({ preventScroll: true })
            onEdit(image)
          }}
        >
          {t('edit')}
        </button>
        {['largeView', 'editAlt'].map((key) => (
          <button
            key={key}
            type="button"
            className="ui-focus rounded-md px-1 py-1.5 text-ui-text hover:bg-ui-surface-2"
            onClick={() => onDetails(image, key === 'editAlt')}
          >
            {t(key)}
          </button>
        ))}
        <button
          type="button"
          className="ui-focus rounded-md px-2 py-1.5 text-ui-err hover:bg-ui-err-bg"
          onClick={() => onDelete(image)}
        >
          {t('deleteDrawing')}
        </button>
      </div>
    </div>,
    image.closest('[role="dialog"]') || document.fullscreenElement || document.body,
  )
}
