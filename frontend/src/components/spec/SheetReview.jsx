import { motionDuration } from '../../utils/motionTempo.js'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { animate } from 'motion/mini'
import { useLang } from '../../context/LanguageContext.jsx'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import { Button } from '../ui/index.js'
import { activeCell, cellBounds, locateCell, sheetEditor } from './sheetSelection.js'

const labels = {
  tr: {
    attach: 'Etkin hücreyi ekle',
    remove: 'Hücreyi kaldır',
    go: 'Hücreye git',
    back: 'Yoruma dön',
    selected: 'Seçilen hücre',
    select: 'Tabloda bir hücre seçin ve yeniden deneyin.',
    stale: 'Çalışma kitabı değişti. Bu başvuru önceki sürüme ait.',
    missing: 'Hücreye gidilemedi. Sayfayı ve hücre adresini kontrol edin.',
    notReady:
      'Hücre bağlantısı için tabloyu editörde açın. Bağlantı kullanılamıyorsa sayfa ve hücre adresine bakın.',
  },
  en: {
    attach: 'Attach active cell',
    remove: 'Remove cell',
    go: 'Go to cell',
    back: 'Return to comment',
    selected: 'Selected cell',
    select: 'Select a cell in the spreadsheet and try again.',
    stale: 'The workbook has changed. This reference is for an earlier version.',
    missing: 'Could not go to the cell. Check the sheet and cell address.',
    notReady:
      'Open the spreadsheet in the editor to use cell links. If unavailable, use the sheet name and cell address.',
  },
}

const address = ({ sheet, cell }) => sheet + ' · ' + cell

// One read after the native selection has scrolled into view. The temporary
// outline never intercepts clicks or changes cell formatting.
function CellFocus({ jump, back, panel }) {
  const outline = useRef(null)
  useEffect(() => {
    const { from, source } = jump
    let editor
    try {
      editor = sheetEditor(panel.current, source)
    } catch {
      return
    }
    const node = outline.current
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const events = ['wheel', 'pointerdown', 'keydown']
    const layoutEvents = ['resize', 'scroll']
    const targets = [window, editor.doc]
    let animation, timer
    const show = requestAnimationFrame(() => {
      if (!editor.frame.isConnected) return hide()
      let rect
      try {
        rect = cellBounds(editor)
      } catch {
        // Some viewer versions expose selection but no viewport geometry.
      }
      const destination = rect ? 'cell' : 'address'
      rect ||= back.current?.getBoundingClientRect()
      if (!rect?.width || !rect.height) return hide()
      const { left, top, width, height } = rect
      Object.assign(node.style, {
        left: left + 'px',
        top: top + 'px',
        width: width + 'px',
        height: height + 'px',
      })
      node.setAttribute('data-cell-focus', destination)
      node.hidden = false
      // Focusing the frame and closing the phone panel can scroll or resize
      // the viewport before this measurement. Only later changes invalidate it.
      for (const target of targets)
        for (const e of layoutEvents) target.addEventListener(e, hide, true)
      timer = setTimeout(hide, 1500)
      if (!prefersReducedMotion() && node.animate && from.width && from.height) {
        const move = 'translate(' + (from.left - left) + 'px,' + (from.top - top) + 'px)'
        const scale = 'scale(' + from.width / width + ',' + from.height / height + ')'
        animation = animate(
          node,
          { transform: [move + ' ' + scale, 'translate(0px,0px) scale(1,1)'], opacity: [0.6, 1] },
          { duration: motionDuration(0.6), ease: [0.22, 0.75, 0.26, 1] },
        )
      }
    })
    const unsubscribe = subscribeMotion(hide)
    media?.addEventListener?.('change', hide)
    for (const target of targets)
      for (const e of events) target.addEventListener(e, hide, { capture: true, passive: true })
    function hide() {
      cancelAnimationFrame(show)
      clearTimeout(timer)
      animation?.cancel()
      animation = null
      node.hidden = true
      unsubscribe()
      media?.removeEventListener?.('change', hide)
      for (const target of targets)
        for (const e of [...events, ...layoutEvents]) target.removeEventListener(e, hide, true)
    }
    return hide
  }, [jump, back, panel])
  return createPortal(
    <span
      hidden
      ref={outline}
      aria-hidden="true"
      data-cell-focus="pending"
      className="pointer-events-none fixed z-[100] origin-top-left rounded-sm bg-ui-accent/15 ring-2 ring-ui-accent"
    />,
    document.body,
  )
}

export function useSheetReview({ source, panel, input, phone, setOpen, paused, disabled }) {
  const { lang } = useLang()
  const t = labels[lang] || labels.tr
  const [anchor, setAnchor] = useState(null)
  const [issue, setIssue] = useState(null)
  const [jump, setJump] = useState(null)
  const back = useRef(null)
  useEffect(() => {
    if (jump && (paused || jump.source !== source)) setJump(null)
  }, [paused, jump, source])
  if (!source && !anchor) return null

  const stale = Boolean(anchor && anchor.source !== source)
  function withEditor(action, id) {
    setIssue(null)
    try {
      const editor = sheetEditor(panel.current, source)
      action?.(editor)
      return true
    } catch (error) {
      const code = ['stale', 'missing', 'select'].includes(error?.message)
        ? error.message
        : 'notReady'
      setIssue({ id, code })
      return false
    }
  }
  function clear() {
    setAnchor(null)
    setIssue(null)
  }
  function attach() {
    withEditor((editor) => {
      setAnchor({ ...activeCell(editor), source })
      input.current?.focus()
    })
  }
  function go(event, note) {
    const origin = event.currentTarget
    const from = origin.getBoundingClientRect()
    withEditor((editor) => {
      locateCell(editor, note.cellAnchor)
      setJump({ from, origin, source, cell: note.cellAnchor })
      if (phone) setOpen(false)
    }, note.id)
  }
  function returnToNote() {
    setOpen(true)
    setJump(null)
    requestAnimationFrame(() => {
      const target = jump.origin.isConnected ? jump.origin : panel.current?.querySelector('button')
      target?.focus()
    })
  }
  const status = (code) =>
    code && (
      <p role="status" className="text-xs text-ui-warn">
        {t[code]}
      </p>
    )
  return {
    anchor,
    stale,
    clear,
    validate: () => !stale && !disabled && withEditor(),
    picker: (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {anchor && (
          <bdi role="status" className="font-semibold text-ui-accent [overflow-wrap:anywhere]">
            {address(anchor)}
          </bdi>
        )}
        <Button size="sm" data-cell-attach="" disabled={disabled} onClick={anchor ? clear : attach}>
          {anchor ? t.remove : t.attach}
        </Button>
        {status(stale ? 'stale' : !issue?.id && issue?.code)}
      </div>
    ),
    link: ({ id, cellAnchor }) => (
      <div>
        {cellAnchor.current ? (
          <Button
            size="sm"
            data-cell-jump=""
            aria-label={t.go + ' · ' + address(cellAnchor)}
            disabled={disabled}
            onClick={(event) => go(event, { id, cellAnchor })}
          >
            {t.go} <span aria-hidden="true">→</span>
          </Button>
        ) : (
          status('stale')
        )}
        {cellAnchor.current && status(issue?.id === id && issue.code)}
      </div>
    ),
    back: jump && !paused && jump.source === source && (
      <>
        <Button size="sm" ref={back} data-cell-return="" onClick={returnToNote}>
          {t.back} · {jump.cell.cell}
        </Button>
        <span className="sr-only" role="status">
          {t.selected} · {address(jump.cell)}
        </span>
        <CellFocus jump={jump} back={back} panel={panel} />
      </>
    ),
  }
}
