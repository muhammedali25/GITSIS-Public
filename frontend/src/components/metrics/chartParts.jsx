// ============================================================================
//  chartParts.jsx — Grafiklerin ortak parçaları: seri renkleri, açıklamadan seri öne
//  çıkarma ve yüklenirken eksensiz iskelet. `--ot-seri-*` yalnız Modern temada ve ekranda tanımlıdır;
//  başka yerde yedek renk geçerlidir.
// ============================================================================
import { useState } from 'react'
import { useT } from '../rich/useT.js'
import { Skeleton } from '../ui/Skeleton.jsx'
import './chartParts.css'

export const seriesColor = (n, fallback) => `var(--ot-seri-${n}, rgb(var(--ui-${fallback})))`

/** Açıklama satırı seçilince diğer seriler soluklaşır; ikinci basış geri alır. */
export function useSeriesFocus(keys) {
  const [picked, setPicked] = useState(null)
  const active = keys.includes(picked) ? picked : null
  return {
    active,
    toggle: (key) => setPicked((old) => (old === key ? null : key)),
    opacity: (key) => (active === null || active === key ? undefined : 0.3),
  }
}

export function LegendButton({ seriesKey, focus, className = '', children }) {
  return (
    <button
      type="button"
      className={`ot-aciklama ui-focus ${className}`}
      aria-pressed={focus.active === seriesKey}
      onClick={() => focus.toggle(seriesKey)}
      style={{ opacity: focus.opacity(seriesKey) }}
    >
      {children}
    </button>
  )
}

export function ChartSkeleton({ className = 'h-40', testId = 'chart-loading' }) {
  const t = useT()
  return (
    <div role="status" aria-busy="true" aria-label={t('app.loading')} data-testid={testId}>
      <Skeleton className={`w-full ${className}`} />
    </div>
  )
}
