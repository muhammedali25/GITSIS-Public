// ============================================================================
//  StatCard.jsx  —  Dashboard metrik karti + yardimci gostergeler.
// ============================================================================
import { useRef } from 'react'
import { useMotionValue } from '../../hooks/useMotionValue.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { formatPercent } from '../../utils/percent.js'
import Meter from '../ui/Meter.jsx'

export function StatCard({ label, value, sub, icon, accent = 'brand' }) {
  const accents = {
    brand: 'text-brand-600 dark:text-brand-300',
    emerald: 'text-emerald-600 dark:text-emerald-300',
    rose: 'text-rose-600 dark:text-rose-300',
    amber: 'text-amber-600 dark:text-amber-300',
    violet: 'text-violet-600 dark:text-violet-300',
    neutral: 'text-ui-text-2',
  }
  return (
    <div className="card h-full p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium leading-[18px] text-ui-text-2">{label}</span>
        {icon && <span className={`shrink-0 ${accents[accent]}`}>{icon}</span>}
      </div>
      <div className="mt-1 text-[17px] font-semibold leading-6 tabular-nums text-ui-text">
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-ui-text-2">{sub}</div>}
    </div>
  )
}

/** Yatay dagilim cubugu (durum/tip kirilimlari icin). */
export function BreakdownBar({ title, data, colorMap }) {
  const { t } = useLang()
  const total = Object.values(data).reduce((a, b) => a + b, 0) || 1
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1])
  return (
    <div className="card p-4">
      <h3 className="mb-3 text-sm font-bold text-slate-700 dark:text-slate-200">{title}</h3>
      <div className="space-y-3">
        {entries.map(([key, count]) => (
          <div key={key}>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-medium text-slate-600 dark:text-slate-300">{key}</span>
              <span className="tabular-nums text-slate-500 dark:text-slate-400">
                {count} · {formatPercent(Math.round((count / total) * 100))}
              </span>
            </div>
            <Meter
              value={count}
              max={total}
              label={key}
              valueText={`${count} · ${formatPercent(Math.round((count / total) * 100))}`}
              className="h-2 bg-slate-100 dark:bg-slate-800"
              fill={colorMap?.[key] || 'bg-brand-500'}
            />
          </div>
        ))}
        {entries.length === 0 && <p className="text-sm text-slate-400">{t('stat.noData')}</p>}
      </div>
    </div>
  )
}

/** Dairesel kapsam skoru gostergesi. */
export function ScoreRing({ score, size = 112 }) {
  const { t } = useLang()
  const ring = useRef(null)
  const displayed = useMotionValue(ring, score)
  const stroke = 8
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const offset = c - (displayed / 100) * c
  const color =
    score >= 80 ? 'stroke-emerald-500' : score >= 50 ? 'stroke-amber-500' : 'stroke-rose-500'
  return (
    <div
      ref={ring}
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg aria-hidden="true" width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-slate-200 dark:stroke-slate-800"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className={color}
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span
          role="img"
          aria-label={formatPercent(score)}
          className="text-[17px] font-semibold tabular-nums text-ui-text"
        >
          <span aria-hidden="true">
            {formatPercent(displayed === score ? score : Math.round(displayed))}
          </span>
        </span>
        <span className="text-xs text-ui-text-2">{t('stat.coverage')}</span>
      </div>
    </div>
  )
}
