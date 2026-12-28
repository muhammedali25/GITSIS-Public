// ============================================================================
//  ToastHost.jsx — `gitsis:notice` olaylarını dinleyip kısa süreli bildirim
//  gösterir (örn. 403 "Bu işlem için yetkiniz yok"). Aynı mesaj kısa sürede
//  tekrar ederse tek bildirim gösterilir. Bağlantı taşıyan bildirimde son gelen geçerlidir:
//  bağlantı en son kaydın işlevini çalıştırır.
// ============================================================================
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { NOTICE_EVENT } from '../../utils/notify.js'
import { errorKeyForCode } from '../../utils/errors.js'
import { useLeaveMotion } from '../../utils/glassMotion.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { IconAlert, IconCheck, IconClose, IconInfo } from './Icons.jsx'
import RunVerificationFeedback from './RunVerificationFeedback.jsx'

const LIFETIME_MS = 5000
const ACTION_LIFETIME_MS = 8000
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

  // Bağlantı eski projenin kaydına yazar; proje değişince bildirimi kalkar.
  useEffect(() => {
    setNotices((cur) => (cur.some((n) => n.action) ? cur.filter((n) => !n.action) : cur))
  }, [project])

  useEffect(() => {
    let nextId = 0
    const onNotice = (e) => {
      const { key, kind, params, check, action } = e.detail || {}
      if (!key) return
      const dedupe = params ? `${key}|${JSON.stringify(params)}` : key
      const id = nextId++
      setNotices((cur) => {
        if (!action && cur.some((n) => n.dedupe === dedupe)) return cur
        const rest = cur.filter(
          (n) => n.dedupe !== dedupe && !(key === 'runMotion.linked' && n.key === key),
        )
        const notice = { id, key, dedupe, params, kind: kind || 'error', check: Boolean(check) }
        return [...rest, { ...notice, action }]
      })
    }
    window.addEventListener(NOTICE_EVENT, onNotice)
    return () => window.removeEventListener(NOTICE_EVENT, onNotice)
  }, [])

  if (notices.length === 0) return null
  return (
    <div className="gx-toasts pointer-events-none fixed bottom-4 right-4 z-[100] flex max-w-[calc(100vw-2rem)] flex-col gap-2">
      {notices.map((n) => (
        <Toast key={n.id} notice={n} dismiss={dismiss} />
      ))}
    </div>
  )
}

function Toast({ notice: n, dismiss }) {
  const { t } = useLang()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const remaining = useRef(n.action ? ACTION_LIFETIME_MS : LIFETIME_MS)
  const { keepErrors, glyphs } = useThemeTraits()
  const box = useRef(null)
  useLeaveMotion(true, box)
  const paused = hovered || focused || (keepErrors && n.kind === 'error')

  useEffect(() => {
    if (paused) return
    const start = performance.now()
    const timer = setTimeout(() => dismiss(n.id), remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current -= performance.now() - start
    }
  }, [paused, n.id, dismiss])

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
      {glyphs && (
        <span aria-hidden="true" data-toast-mark="" className="hidden">
          {MARK[n.kind] || <IconCheck size={16} />}
        </span>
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
        {n.action && (
          <button
            type="button"
            className="ui-focus mt-1 block font-semibold underline"
            onClick={() => {
              dismiss(n.id)
              n.action.onClick()
            }}
          >
            {t(n.action.labelKey)}
          </button>
        )}
      </span>
      <button
        type="button"
        aria-label={t('ux262.a.dismissNotice')}
        onClick={() => dismiss(n.id)}
        className="ui-focus -my-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-black/5 dark:hover:bg-white/10"
      >
        <IconClose size={16} />
      </button>
    </div>
  )
}
