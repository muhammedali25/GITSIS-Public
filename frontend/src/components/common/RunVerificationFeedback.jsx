import { useRef, useState, useLayoutEffect } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useMotionValue } from '../../hooks/useMotionValue.js'
import { formatPercent } from '../../utils/percent.js'

// One clock for the link, the score and the arc. Assistive technology gets only
// the final server-backed counts, even when several frames land in one tick.
export default function RunVerificationFeedback({ change }) {
  const { t, lang } = useLang()
  const host = useRef(null)
  const { from, to, total, label } = change
  const [target, setTarget] = useState(0)
  const fraction = useMotionValue(host, target, 440)
  useLayoutEffect(() => {
    setTarget(1)
  }, [])
  const percent = (n) => Math.round((n * 100) / total)
  const fmt = (n) => formatPercent(percent(n), lang)
  const unchanged = percent(from) === percent(to)
  const message = unchanged
    ? t('runMotion.same', { value: fmt(to) })
    : t('runMotion.updated', { from: fmt(from), to: fmt(to) })
  const title = label || t('runMotion.test')
  const summary = t('runMotion.summary', { verified: to, total, open: total - to })
  const displayed = percent(from + (to - from) * fraction)
  return (
    <span ref={host} className="block w-80 max-w-full" data-testid="run-verification-feedback">
      <span className="sr-only">
        {title} · {t('runMotion.linked')}. {message}. {summary}
      </span>
      <span aria-hidden="true" className="flex min-w-0 items-center gap-3">
        <span className="relative grid h-14 w-14 shrink-0 place-items-center">
          <svg
            className="absolute inset-0 -rotate-90"
            width="56"
            height="56"
            viewBox="0 0 56 56"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
          >
            <circle cx="28" cy="28" r="25" opacity=".15" />
            <circle
              cx="28"
              cy="28"
              r="25"
              pathLength="100"
              strokeDasharray="100"
              strokeDashoffset={100 - displayed}
              strokeLinecap="round"
            />
          </svg>
          <span className="text-xs font-bold tabular-nums">{formatPercent(displayed, lang)}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1 text-xs font-semibold">
            <span className="max-w-full truncate" title={title}>
              {title}
            </span>
            <svg width="34" height="12" viewBox="0 0 34 12" fill="currentColor">
              <circle cx="4" cy="6" r="3" />
              <path d="M7 6H27" stroke="currentColor" strokeWidth="2" opacity=".25" />
              <path
                d="M7 6H27"
                stroke="currentColor"
                strokeWidth="2"
                pathLength="1"
                strokeDasharray="1"
                strokeDashoffset={1 - fraction}
              />
              <circle cx="30" cy="6" r="3" opacity={0.25 + 0.75 * fraction} />
            </svg>
            {t('runMotion.linked')}
          </span>
          <strong className="block">{message}</strong>
          <span className="block text-xs">{summary}</span>
        </span>
      </span>
    </span>
  )
}
