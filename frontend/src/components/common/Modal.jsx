// ============================================================================
//  Modal.jsx  —  Genel amacli modal/dialog.
//   * ESC YALNIZ en ustteki modali kapatir (ic ice modallarda alttakini degil).
//   * Odak tuzagi: Tab/Shift+Tab modal icinde doner; acilista odak modala
//     tasinir, kapaninca onceki ogeye IADE edilir.
//   * Arka plana tiklayinca kapanir; `persistent` (form modallari) ise arka
//     plan tiklamasi VERI KAYBINA yol acmasin diye kapatmaz (X / ESC / Iptal).
//     Surukleyerek secim yaparken fare birakilan yerin arka plan olmasi da
//     kapatmaz (mousedown VE click arka planda olmali).
//   * role=dialog + aria-labelledby (baslik) / aria-describedby (altbaslik).
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import '../../styles/motion-shell.css'
import HeadingHelp from './HeadingHelp.jsx'
import { IconClose } from './Icons.jsx'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'

// Acik modallarin (tepeden asagi) yigini: yalnizca en ustteki ESC/Tab isler.
const modalStack = []

// Kapanış animasyonu yalnız hareket tercihi okunabiliyor ve azaltılmamışsa oynar (jsdom: matchMedia yok).
const EXIT_MS = 170
function canAnimateExit() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[contenteditable="true"],[tabindex]:not([tabindex="-1"])'

// Tetikleyen öğe pencere açıkken yeniden oluşturulmuş olabilir (sayfa yenilenmesi); aynı kimlik / test
// işaretiyle yeni düğme bulunup odak ona iade edilir. Kimliksiz öğede yedek yoktur.
function returnSelector(el) {
  if (!el || !el.getAttribute) return null
  if (el.id) return `#${CSS.escape(el.id)}`
  const tid = el.getAttribute('data-testid')
  return tid ? `[data-testid="${CSS.escape(tid)}"]` : null
}

function focusables(root) {
  if (!root) return []
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[hidden], [inert], [aria-hidden="true"]'),
  )
}

export default function Modal({
  open,
  onClose,
  title,
  subtitle,
  help,
  children,
  footer,
  maxWidth = 'max-w-2xl',
  // Genis icerik (belge onizlemesi gibi) icin: modal neredeyse tum ekrani
  // kaplar. Diger tum kullanimlar (formlar, onay modallari) varsayilan
  // (kompakt) davranisi KORUR — bu yuzden opsiyonel ve varsayilani false.
  fullScreen = false,
  // Form modallari: arka plan tiklamasi kapatmaz (yazilan veri kaybolmasin).
  persistent = false,
  // `persistent` + `dirty`: yazılmış form varken ESC de kapatmaz (yalnız X / İptal). Kirli olmayan
  // ya da persistent olmayan pencerelerde ESC eskisi gibi kapatır.
  dirty = false,
}) {
  const keepOnEscRef = useRef(false)
  keepOnEscRef.current = Boolean(persistent && dirty)
  const lang = useLangOptional()
  const { paused, hostRef } = useDocumentWindow()
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const closeLabel = lang ? lang.t('common.close') : 'Close'
  const uid = useId()
  const titleId = `${uid}-title`
  const subId = `${uid}-sub`
  const dialogRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const downOnBackdrop = useRef(false)
  // Kapanırken pencere kısa süre küçülerek çizilir. Odak/ESC/kaydırma yönetimi `open`a bağlıdır ve
  // hemen çözülür; yalnız görüntü kalır (tıklanamaz).
  const [exiting, setExiting] = useState(false)
  const [prevOpen, setPrevOpen] = useState(open)
  if (prevOpen !== open) {
    setPrevOpen(open)
    setExiting(!open && canAnimateExit())
  }
  useEffect(() => {
    if (!exiting) return undefined
    const id = setTimeout(() => setExiting(false), EXIT_MS)
    return () => clearTimeout(id)
  }, [exiting])

  useEffect(() => {
    if (!open || paused) return undefined
    const token = {}
    modalStack.push(token)
    const previouslyFocused = document.activeElement
    const returnSel = returnSelector(previouslyFocused)

    // İlk düğme silme, onay veya yayım olabilir. Açılışta Enter bu işlemi başlatmamalı.
    // Mevcut autoFocus, açıkça belirtilen güvenli hedef ve ilk form alanı önceliklidir.
    const dlg = dialogRef.current
    if (
      dlg &&
      !dlg.contains(document.activeElement) &&
      !document.activeElement?.closest('[data-session-ended]')
    ) {
      const items = focusables(dlg)
      const preferred = items.find((el) => el.hasAttribute('data-modal-initial-focus'))
      const first = items.find(
        (el) => !el.closest('[data-modal-close], [data-modal-footer], [data-heading-help]'),
      )
      const field =
        first?.matches('input, select, textarea, [contenteditable="true"]') &&
        !['button', 'submit', 'reset', 'image'].includes(first.type)
      const target = preferred || (field ? first : dlg)
      target.focus()
    }

    const onKey = (e) => {
      if (modalStack[modalStack.length - 1] !== token) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        if (!keepOnEscRef.current) onCloseRef.current?.()
        return
      }
      if (e.key !== 'Tab') return
      const root = dialogRef.current
      const items = focusables(root)
      const firstEl = items[0]
      const lastEl = items[items.length - 1]
      const active = document.activeElement
      // Oturum iptalinde yalnızca en üstteki pencere ve bildirim arasında geçiş yapılır.
      // Kullanıcı gerektiğinde forma dönüp metni elle de kopyalayabilir.
      const notice = document.querySelector('[data-session-ended]')
      const actions = focusables(notice)
      let target
      if (notice?.contains(active)) {
        const i = actions.indexOf(active)
        target = e.shiftKey
          ? actions[i - 1] || lastEl || actions.at(-1)
          : actions[i + 1] || firstEl || actions[0]
      } else if (items.length === 0) {
        target = (e.shiftKey ? actions.at(-1) : actions[0]) || root
      } else if (e.shiftKey && (active === root || active === firstEl || !root.contains(active))) {
        target = actions.at(-1) || lastEl
      } else if (!e.shiftKey && (active === lastEl || !root.contains(active))) {
        target = actions[0] || firstEl
      }
      if (target) {
        e.preventDefault()
        target.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      const i = modalStack.indexOf(token)
      if (i >= 0) modalStack.splice(i, 1)
      // Govdeyi yalniz hic modal kalmadiysa serbest birak.
      if (modalStack.length === 0) document.body.style.overflow = ''
      if (pausedRef.current) return
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus?.()
      } else if (returnSel) {
        const scope = hostRef?.current || document
        scope.querySelector(returnSel)?.focus?.()
      }
    }
  }, [open, paused, hostRef])

  if (!open && !exiting) return null

  return (
    <div
      className={
        'fixed inset-0 z-50 flex items-start justify-center overflow-y-auto ' +
        (fullScreen ? 'p-2 sm:p-4' : 'p-4 sm:p-8')
      }
    >
      <div
        className={'ui-scrim fixed inset-0 ' + (open ? 'sx-scrim-in' : 'sx-scrim-out')}
        data-testid="modal-backdrop"
        onMouseDown={() => {
          downOnBackdrop.current = true
        }}
        onClick={() => {
          const ok = downOnBackdrop.current
          downOnBackdrop.current = false
          if (ok && !persistent) onClose?.()
        }}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={
          'card relative z-10 my-auto flex w-full min-w-0 flex-col outline-none focus-visible:ring-2 focus-visible:ring-ui-focus ' +
          (open ? 'sx-modal-in ' : 'sx-modal-out ') +
          (fullScreen ? 'h-[94vh] max-w-[98vw]' : maxWidth)
        }
        role="dialog"
        aria-modal={paused ? undefined : 'true'}
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subId : undefined}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          // Pencere açılırken basılı kalan Enter, alttaki kısayola veya düğmeye iletilmesin.
          if (
            event.target === event.currentTarget ||
            (event.repeat && event.target.tagName === 'BUTTON')
          ) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-ui-line px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0 break-words">
            <HeadingHelp title={title} help={help}>
              <h2 id={titleId} className="text-lg font-bold tracking-tight text-ui-text">
                {title}
              </h2>
            </HeadingHelp>
            {subtitle && (
              <p id={subId} className="mt-0.5 text-sm text-ui-text-3">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            data-modal-close="true"
            className="btn-ghost -mr-2 -mt-1 rounded-lg p-2"
            aria-label={closeLabel}
          >
            <IconClose size={20} />
          </button>
        </div>

        <div
          className={
            'overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 ' + (fullScreen ? 'flex-1' : 'max-h-[70vh]')
          }
        >
          {children}
        </div>

        {footer && (
          <div
            data-modal-footer=""
            className="ui-dialog-actions shrink-0 border-t border-ui-line px-4 py-3 sm:px-6 sm:py-4"
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
