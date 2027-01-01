// ============================================================================
//  ToastHost.jsx — `gitsis:notice` olaylarını dinleyip kısa süreli bildirim
//  gösterir (örn. 403 "Bu işlem için yetkiniz yok"). Aynı mesaj kısa sürede
//  tekrar ederse tek bildirim gösterilir. Bağlantı taşıyan bildirimde son gelen geçerlidir:
//  bağlantı en son kaydın işlevini çalıştırır.
// ============================================================================
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { NOTICE_DISMISS_EVENT, NOTICE_EVENT } from '../../utils/notify.js'
import { errorKeyForCode } from '../../utils/errors.js'
import { useLeaveMotion } from '../../utils/glassMotion.js'
import { sure } from '../../utils/motionTempo.js'
import { lower, raise } from '../../utils/topLayer.js'
import { canMove } from '../../utils/navigationMotion.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { IconAlert, IconCheck, IconClose, IconInfo } from './Icons.jsx'
import RunVerificationFeedback from './RunVerificationFeedback.jsx'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'

const LIFETIME_MS = 5000
const ACTION_LIFETIME_MS = 8000
// Çöp simgesinin geri çıkış hareketi (utils/ortakAn.js `cop`).
const UNDONE_MS = 820
// Durum simgesi yalnız bildirimi renklendirmeyen temada görünür (theme-modern.css).
const MARK = {
  error: <IconAlert size={16} />,
  warning: <IconAlert size={16} />,
  info: <IconInfo size={16} />,
}
const PROJECT_PATH = /^\/(?:p|proje)\/([^/]+)/

export default function ToastHost() {
  const [notices, setNotices] = useState([])
  const pathname = useContext(UNSAFE_LocationContext)?.location?.pathname || ''
  const project = PROJECT_PATH.exec(pathname)?.[1] || ''
  const dismiss = useCallback((id) => {
    setNotices((cur) => cur.filter((notice) => notice.id !== id))
  }, [])
  // Geri alınınca simge geri oynar, bildirim ondan sonra kapanır; geri alma işi beklemez.
  const undo = useCallback((id) => {
    setNotices((cur) =>
      cur.map((n) =>
        n.id === id ? { ...n, undone: true, action: undefined, countdown: undefined } : n,
      ),
    )
  }, [])

  // Bağlantı eski projenin kaydına yazar; proje değişince bildirimi kalkar.
  useEffect(() => {
    setNotices((cur) => (cur.some((n) => n.action) ? cur.filter((n) => !n.action) : cur))
  }, [project])

  useEffect(() => {
    let nextId = 0
    const onNotice = (e) => {
      const { key, kind, params, check, action, persistent, onClose, onHold, countdown, icon } =
        e.detail || {}
      const tag = e.detail?.id
      if (!key) return
      const dedupe = tag ? `id:${tag}` : params ? `${key}|${JSON.stringify(params)}` : key
      const id = nextId++
      setNotices((cur) => {
        if (!action && cur.some((n) => n.dedupe === dedupe)) return cur
        const rest = cur.filter(
          (n) => n.dedupe !== dedupe && !(key === 'runMotion.linked' && n.key === key),
        )
        const notice = { id, key, dedupe, params, kind: kind || 'error', check: Boolean(check) }
        return [...rest, { ...notice, action, persistent, onClose, onHold, countdown, icon }]
      })
    }
    const onDismiss = (e) => {
      const dedupe = `id:${e.detail?.id}`
      setNotices((cur) =>
        cur.some((n) => n.dedupe === dedupe && !n.undone)
          ? cur.filter((n) => n.dedupe !== dedupe || n.undone)
          : cur,
      )
    }
    window.addEventListener(NOTICE_EVENT, onNotice)
    window.addEventListener(NOTICE_DISMISS_EVENT, onDismiss)
    return () => {
      window.removeEventListener(NOTICE_EVENT, onNotice)
      window.removeEventListener(NOTICE_DISMISS_EVENT, onDismiss)
    }
  }, [])

  // Araç sütununun içinden açılan pencere üst katmandadır; bildirim onun da üstünde görünür.
  const box = useRef(null)
  const newest = notices.at(-1)?.id
  useEffect(() => {
    if (newest === undefined || !document.querySelector('[popover] [aria-modal="true"]')) return
    lower(box.current)
    raise(box.current)
  }, [newest])

  if (notices.length === 0) return null
  return (
    <div
      ref={box}
      className="gx-toasts pointer-events-none fixed bottom-4 right-4 z-[100] flex max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {notices.map((n) => (
        <Toast key={n.id} notice={n} dismiss={dismiss} undo={undo} />
      ))}
    </div>
  )
}

// Kalan süre: saniye yazısı ve alt çubuk. Yazı okuyucuya her saniye yeniden söylenmez.
// Hareket azaltılmışsa çubuk sabit durur (index.css `.gx-countdown`), yalnız sayı değişir.
function Countdown({ clock }) {
  const { t } = useLang()
  const left = useSyncExternalStore(clock.subscribe, clock.get)
  if (left === undefined) return null
  const pct = Math.max(0, Math.min(100, (left / clock.total) * 100))
  return (
    <span aria-hidden="true" data-testid="toast-countdown">
      <span className="block text-xs font-normal tabular-nums opacity-80">
        {t('bulk.undo.hint', { s: left })}
      </span>
      <span className="absolute inset-x-0 bottom-0 h-1 bg-slate-500/30">
        <span
          className="gx-countdown block h-full w-full origin-left bg-rose-400"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </span>
    </span>
  )
}

function Toast({ notice: n, dismiss, undo }) {
  const { t } = useLang()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const remaining = useRef(n.action ? ACTION_LIFETIME_MS : LIFETIME_MS)
  const { keepErrors, glyphs } = useThemeTraits()
  const box = useRef(null)
  useLeaveMotion(true, box)
  const paused = n.persistent || hovered || focused || (keepErrors && n.kind === 'error')

  const held = hovered || focused
  const { onHold } = n
  useEffect(() => {
    if (!held || !onHold) return undefined
    onHold(true)
    return () => onHold(false)
  }, [held, onHold])

  useEffect(() => {
    if (paused) return
    const start = performance.now()
    const timer = setTimeout(() => dismiss(n.id), remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current -= performance.now() - start
    }
  }, [paused, n.id, dismiss])

  useEffect(() => {
    if (!n.undone) return undefined
    const timer = setTimeout(() => dismiss(n.id), sure(UNDONE_MS))
    return () => clearTimeout(timer)
  }, [n.undone, n.id, dismiss])

  return (
    <div
      ref={box}
      role={n.kind === 'error' ? 'alert' : 'status'}
      data-kind={n.kind || 'success'}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false)
      }}
      className={
        (n.countdown ? 'relative overflow-hidden ' : '') +
        'gx-toast pointer-events-auto flex items-start gap-2 rounded-lg border py-2.5 pl-4 pr-2 text-sm font-medium shadow-lg ' +
        (n.kind === 'error'
          ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950 dark:text-rose-300'
          : n.kind === 'info'
            ? 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950 dark:text-sky-300'
            : n.kind === 'warning'
              ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950 dark:text-amber-200'
              : 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950 dark:text-emerald-300')
      }
    >
      {n.icon ? (
        <span
          aria-hidden="true"
          data-toast-mark={glyphs ? '' : undefined}
          className={glyphs ? 'hidden' : 'mt-0.5'}
        >
          <OutcomeIcon an={n.icon} state={!n.undone} playOnMount />
        </span>
      ) : (
        glyphs && (
          <span aria-hidden="true" data-toast-mark="" className="hidden">
            {MARK[n.kind] || <IconCheck size={16} />}
          </span>
        )
      )}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {n.kind === 'success' && n.check && (
          <span aria-hidden="true" className="gx-pop mr-1.5 inline-block font-bold">
            ✓
          </span>
        )}
        {n.key === 'runMotion.linked' && n.params?.total > 0 ? (
          <RunVerificationFeedback change={n.params} />
        ) : n.key === 'toast.raw' && errorKeyForCode(n.params?.code) ? (
          t(errorKeyForCode(n.params.code))
        ) : (
          t(n.key, n.params)
        )}
        {n.countdown && <Countdown clock={n.countdown} />}
        {n.action && (
          <button
            type="button"
            className="ui-focus mt-1 block font-semibold underline"
            onClick={() => {
              const { onClick } = n.action
              if (n.icon === 'cop' && canMove()) undo(n.id)
              else dismiss(n.id)
              onClick()
            }}
          >
            {t(n.action.labelKey)}
          </button>
        )}
      </span>
      <button
        type="button"
        aria-label={t('ux262.a.dismissNotice')}
        onClick={() => {
          dismiss(n.id)
          n.onClose?.()
        }}
        className="ui-focus -my-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-black/5 dark:hover:bg-white/10"
      >
        <IconClose size={16} />
      </button>
    </div>
  )
}
