import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import HeadingHelp from '../../components/common/HeadingHelp.jsx'
import { IconArrowLeft, IconArrowRight, IconClose } from '../../components/common/Icons.jsx'
import GuideScene, { label, phases, steps } from './GuideScene.jsx'
import { formatPercent } from '../../utils/percent.js'
import './vModelGuide.css'

function StageDetails({ current, t, jump }) {
  const { id, pair, phase, gate } = current
  return (
    <div className="vmg-info" data-testid="vmg-details">
      <div>
        <div className="vmg-kicker">
          {t(gate ? 'vmg.gate' : 'vmg.stage')} · {t('vmg.phase.' + phase)}
        </div>
        <h3>{label(id, t)}</h3>
        <p>{t('vmg.' + id + '.info')}</p>
      </div>
      <div>
        <strong>{t('vmg.example')}</strong>
        <p>{t('vmg.' + id + '.example')}</p>
        {pair && (
          <button type="button" className="vmg-text" onClick={() => jump(pair)}>
            {t('vmg.pair')} · {label(pair, t)} <IconArrowRight size={16} />
          </button>
        )}
      </div>
    </div>
  )
}

export default function VModelGuide({ onNavigate }) {
  const { t } = useLang()
  const [selected, setSelected] = useState('needs')
  const [preview, setPreview] = useState(null)
  const [zoom, setZoom] = useState(100)
  const [compact, setCompact] = useState(false)
  const [manual, setManual] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const panel = useRef(null)
  const viewport = useRef(null)
  const drag = useRef(null)
  const dialog = useRef(null)
  const fullscreenButton = useRef(null)
  const restoreFocus = useRef(false)
  const titleId = useId()
  const list = manual ?? compact
  const current = steps.find((step) => step.id === ((!list && preview) || selected))

  useEffect(() => {
    const el = panel.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 960))
    observer.observe(el)
    return () => observer.disconnect()
  }, [expanded])

  useEffect(() => {
    if (!expanded) {
      if (restoreFocus.current) fullscreenButton.current?.focus()
      restoreFocus.current = false
      return undefined
    }
    const el = dialog.current
    restoreFocus.current = true
    el.showModal()
    return () => el.close()
  }, [expanded])

  const choose = (id) => {
    setSelected(id)
    setPreview(null)
  }
  const jump = (id) => {
    choose(id)
    if (list) return
    const el = viewport.current
    const step = steps.find((item) => item.id === id)
    if (!el || !step) return
    el.scrollLeft = (step.x / 1200) * el.scrollWidth - el.clientWidth / 2
    el.scrollTop = (step.y / 600) * el.scrollHeight - el.clientHeight / 2
  }
  const changeZoom = (value) => {
    const el = viewport.current
    if (el) {
      const x = (el.scrollLeft + el.clientWidth / 2) / Math.max(1, el.scrollWidth)
      const y = (el.scrollTop + el.clientHeight / 2) / Math.max(1, el.scrollHeight)
      requestAnimationFrame(() => {
        if (el !== viewport.current) return
        el.scrollLeft = value === 100 ? 0 : x * el.scrollWidth - el.clientWidth / 2
        el.scrollTop = value === 100 ? 0 : y * el.scrollHeight - el.clientHeight / 2
      })
    }
    setZoom(value)
  }
  const stopDrag = () => {
    drag.current = null
    viewport.current?.removeAttribute('data-panning')
  }

  const content = (
    <article className="vmg" ref={panel} aria-labelledby={titleId} data-testid="v-model-guide">
      <header>
        <HeadingHelp title={t('vmg.title')} help={t('vmg.hint')}>
          <h2 id={titleId}>{t('vmg.title')}</h2>
        </HeadingHelp>
        <p>{t('vmg.audience')}</p>
        <div className="vmg-tools">
          <button
            type="button"
            onClick={() => {
              setPreview(null)
              setManual(!list)
            }}
          >
            {t(list ? 'vmg.diagram' : 'vmg.steps')}
          </button>
          {!list && (
            <div className="vmg-zoom">
              <button
                type="button"
                aria-label={t('vmg.less')}
                title={t('vmg.less')}
                disabled={zoom <= 100}
                onClick={() => changeZoom(zoom - 25)}
              >
                −
              </button>
              <button
                type="button"
                aria-label={t('vmg.fit')}
                title={t('vmg.fit')}
                onClick={() => changeZoom(100)}
              >
                {formatPercent(zoom)}
              </button>
              <button
                type="button"
                aria-label={t('vmg.more')}
                title={t('vmg.more')}
                disabled={zoom >= 250}
                onClick={() => changeZoom(zoom + 25)}
              >
                +
              </button>
            </div>
          )}
          <button
            type="button"
            ref={expanded ? undefined : fullscreenButton}
            data-icon-only=""
            onClick={() => {
              setPreview(null)
              setExpanded(!expanded)
            }}
          >
            {expanded ? (
              <IconClose size={16} />
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="M6 2H2V6M10 2H14V6M2 10V14H6M14 10V14H10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
              </svg>
            )}
            {t(expanded ? 'vmg.close' : 'vmg.expand')}
          </button>
        </div>
      </header>
      <div className="vmg-phases" role="group" aria-label={t('vmg.stage')}>
        {phases.map((id, i) => (
          <button
            type="button"
            key={id}
            aria-pressed={i === current.phase}
            onClick={() => jump(id)}
          >
            <span>{i + 1}</span>
            {t('vmg.phase.' + i)}
          </button>
        ))}
      </div>
      {list ? (
        <div className="vmg-list">
          <div
            role="group"
            aria-label={t('vmg.scene')}
            ref={(el) => {
              const item = el?.querySelector('[aria-pressed=true]')
              if (
                item &&
                (item.offsetTop < el.scrollTop ||
                  item.offsetTop + item.offsetHeight > el.scrollTop + el.clientHeight)
              )
                el.scrollTop = item.offsetTop - el.clientHeight / 2
            }}
          >
            {steps.map(({ id, gate, index }) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === selected}
                onClick={() => choose(id)}
              >
                <span>{gate ? t('vmg.gate') : String(index + 1).padStart(2, '0')}</span>
                {label(id, t)}
              </button>
            ))}
          </div>
          <StageDetails current={current} t={t} jump={jump} />
        </div>
      ) : (
        <>
          <div
            className="vmg-viewport"
            data-zoomed={zoom > 100}
            ref={viewport}
            onPointerDown={(event) => {
              if (
                event.pointerType === 'touch' ||
                event.button !== 0 ||
                event.target.closest('[role="button"]')
              )
                return
              const el = event.currentTarget
              if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return
              el.setPointerCapture(event.pointerId)
              el.dataset.panning = 'true'
              drag.current = { x: event.clientX + el.scrollLeft, y: event.clientY + el.scrollTop }
            }}
            onPointerMove={(event) => {
              if (!drag.current) return
              event.currentTarget.scrollLeft = drag.current.x - event.clientX
              event.currentTarget.scrollTop = drag.current.y - event.clientY
            }}
            onLostPointerCapture={stopDrag}
            onPointerCancel={stopDrag}
            onPointerUp={stopDrag}
          >
            <div className="vmg-sheet" style={{ width: zoom + '%' }}>
              <GuideScene
                t={t}
                current={current}
                selected={selected}
                choose={choose}
                preview={setPreview}
              />
            </div>
          </div>
          {zoom > 100 && <p className="vmg-drag">{t('vmg.drag')}</p>}
          <StageDetails current={current} t={t} jump={jump} />
        </>
      )}
      <footer className="vmg-legend">
        <div>
          <strong>{t('vmg.validation')}</strong>
          <p>{t('vmg.validate')}</p>
        </div>
        <div>
          <strong>{t('vmg.verification')}</strong>
          <p>{t('vmg.verify')}</p>
        </div>
        <p>{t('vmg.legend')}</p>
      </footer>
    </article>
  )
  return (
    <>
      {!expanded && content}
      {expanded &&
        createPortal(
          <dialog
            ref={dialog}
            className="vmg-dialog"
            aria-labelledby={titleId}
            onCancel={(event) => {
              event.preventDefault()
              setExpanded(false)
            }}
          >
            {content}
          </dialog>,
          document.body,
        )}
      <button
        type="button"
        className="vmg-text mt-4"
        onClick={() => onNavigate('spec-documents', 'view=diagram')}
      >
        <IconArrowLeft size={16} /> {t('vmg.map')}
      </button>
    </>
  )
}
