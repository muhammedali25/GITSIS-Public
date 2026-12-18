// ============================================================================
//  ToastHost.jsx — `gitsis:notice` olaylarını dinleyip kısa süreli bildirim
//  gösterir (örn. 403 "Bu işlem için yetkiniz yok"). Aynı mesaj kısa sürede
//  tekrar ederse tek bildirim gösterilir.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { NOTICE_EVENT } from '../../utils/notify.js'
import { errorKeyForCode } from '../../utils/errors.js'
import { IconClose } from './Icons.jsx'
import RunVerificationFeedback from './RunVerificationFeedback.jsx'

const LIFETIME_MS = 5000

export default function ToastHost() {
  const [notices, setNotices] = useState([])
  const dismiss = useCallback((id) => {
    setNotices((cur) => cur.filter((notice) => notice.id !== id))
  }, [])

  useEffect(() => {
    let nextId = 0
    const onNotice = (e) => {
      const { key, kind, params, check } = e.detail || {}
      if (!key) return
      const dedupe = params ? `${key}|${JSON.stringify(params)}` : key
      const id = nextId++
      setNotices((cur) => {
        if (cur.some((n) => n.dedupe === dedupe)) return cur
        const rest = key === 'runMotion.linked' ? cur.filter((n) => n.key !== key) : cur
        return [...rest, { id, key, dedupe, params, kind: kind || 'error', check: Boolean(check) }]
      })
    }
    window.addEventListener(NOTICE_EVENT, onNotice)
    return () => window.removeEventListener(NOTICE_EVENT, onNotice)
  }, [])

  if (notices.length === 0) return null
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex max-w-[calc(100vw-2rem)] flex-col gap-2">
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
  const remaining = useRef(LIFETIME_MS)
  const paused = hovered || focused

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
      role={n.kind === 'error' ? 'alert' : 'status'}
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
            : 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950 dark:text-emerald-300')
      }
    >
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
