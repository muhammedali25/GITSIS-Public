import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { MAX_ZOOM, MIN_ZOOM } from './engine/index.js'
import { IconFit, IconMinus, IconPlus } from '../common/Icons.jsx'
import { scenes } from '../common/ActionScenes.jsx'
import { untilQuiet } from '../../utils/buttonMotion.js'
import './precision-zoom.css'
import { formatPercent } from '../../utils/percent.js'

export function zoomText(scale, lang) {
  const n = scale < 0.01 ? '<1' : Math.round(scale * 100)
  return formatPercent(n, lang)
}

const steps = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5 }

// Both canvases use their own projection. The dial requests an absolute scale
// and never writes to the nodes, edges or the minimap's viewBox.
export default function MapZoom({
  t,
  lang,
  scale,
  percentRef,
  onScale,
  onReset,
  onFit,
  children,
  miniature,
  min = MIN_ZOOM,
  max = MAX_ZOOM,
  prefix = 'dm',
  labels = {},
}) {
  const track = useRef(null)
  const thumb = useRef(null)
  const pointer = useRef(null)
  const previous = useRef(null)
  const [live, setLive] = useState({ scale, min })
  useImperativeHandle(
    percentRef,
    () => (k, floor) => {
      setLive((old) => (old.scale === k && old.min === floor ? old : { scale: k, min: floor }))
    },
    [],
  )
  useLayoutEffect(() => {
    if (percentRef) percentRef.current?.(scale, min)
  }, [scale, min, percentRef])
  const current = percentRef ? live.scale : scale
  const low = percentRef ? live.min : min
  const label = zoomText(current, lang)
  const level = Math.round(current * 100)
  const ratio = Math.min(1, Math.max(0, (max - current) / (max - low)))
  const top = ratio * 100 + '%'
  const step = useRef(null)
  const apply = (k) => onScale(Math.max(low, Math.min(max, k)))
  step.current = (by) => apply((level + by) / 100)

  useLayoutEffect(() => {
    const el = thumb.current
    const from = previous.current
    el.style.top = top
    if (from) scenes.zoom(null, '', '', el, from, top)
    const dispose = untilQuiet(() => scenes.stop(el))
    return () => {
      previous.current = getComputedStyle(el).top
      dispose()
    }
  }, [top])

  useEffect(() => {
    const el = track.current
    const wheel = (e) => {
      if (document.activeElement !== el || e.ctrlKey || e.metaKey || !e.deltaY) return
      e.preventDefault()
      e.stopPropagation()
      step.current(e.deltaY < 0 ? 5 : -5)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  function drag(e) {
    if (pointer.current !== e.pointerId) return
    const r = track.current.getBoundingClientRect()
    if (!r.height) return
    const f = (e.clientY - r.top) / r.height
    apply(f <= 0 ? max : f >= 1 ? low : Math.round((max - f * (max - low)) * 20) / 20)
  }
  const zoomIn = labels.in || t('dmap.toolbar.zoomIn')
  const zoomOut = labels.out || t('dmap.toolbar.zoomOut')
  const reset = labels.reset || t('dmap.toolbar.zoomReset')
  const fit = labels.fit || t('dmap.toolbar.fit')
  const name = lang === 'en' ? 'Precision zoom' : 'Hassas yakınlaştırma'
  return (
    <div
      role="group"
      className="gx-map-zoom gx-precision pointer-events-auto"
      data-mini={miniature || undefined}
      data-testid={prefix + '-zoom'}
      aria-label={labels.group || t('dmap.zoom.label')}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="gx-zoom-readout">
        <button
          type="button"
          title={reset}
          aria-label={label + ' · ' + reset}
          data-testid={prefix + '-zoom-reset'}
          onClick={onReset}
        >
          {label}
        </button>
        <button
          type="button"
          title={fit}
          aria-label={fit}
          data-testid={prefix + '-fit'}
          onClick={onFit}
        >
          <IconFit size={16} />
        </button>
      </div>
      {children}
      <div className="oa11-meter">
        <button
          type="button"
          title={zoomIn}
          aria-label={zoomIn}
          data-testid={prefix + '-zoom-in'}
          disabled={current >= max}
          onClick={() => step.current(5)}
        >
          <IconPlus size={16} />
        </button>
        <div
          className="oa11-scale"
          ref={track}
          role="slider"
          tabIndex={0}
          data-testid={prefix + '-zoom-dial'}
          title={name}
          aria-label={name}
          aria-orientation="vertical"
          aria-valuemin={Math.floor(low * 100)}
          aria-valuemax={Math.round(max * 100)}
          aria-valuenow={level}
          aria-valuetext={label}
          onKeyDown={(e) => {
            if (
              e.ctrlKey ||
              e.metaKey ||
              e.altKey ||
              !(e.key in steps || e.key === 'Home' || e.key === 'End')
            )
              return
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Home') apply(low)
            else if (e.key === 'End') apply(max)
            else step.current(steps[e.key])
          }}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            e.preventDefault()
            pointer.current = e.pointerId
            e.currentTarget.focus({ preventScroll: true })
            e.currentTarget.setPointerCapture(e.pointerId)
            drag(e)
          }}
          onPointerMove={drag}
          onLostPointerCapture={() => {
            pointer.current = null
          }}
          onPointerCancel={() => {
            pointer.current = null
          }}
        >
          <i aria-hidden="true" ref={thumb} />
        </div>
        <button
          type="button"
          title={zoomOut}
          aria-label={zoomOut}
          data-testid={prefix + '-zoom-out'}
          disabled={current <= low}
          onClick={() => step.current(-5)}
        >
          <IconMinus size={16} />
        </button>
      </div>
    </div>
  )
}
