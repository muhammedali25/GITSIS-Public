import { motionDuration } from '../../utils/motionTempo.js'
import { formatPercent } from '../../utils/percent.js'
// ============================================================================
//  Ring.jsx — küçük halka göstergesi (ilerleme / puan). Saf SVG; hareket
//  `prefers-reduced-motion` altında kapanır (index.css .gx-draw). Anlam metinle de verilir (renk tek başına değil).
// ============================================================================
const R = 15.9155 // çevresi 100

export default function Ring({
  value,
  max = 100,
  size = 28,
  tone = 'accent',
  label,
  children,
  testId,
}) {
  const pct = Math.max(0, Math.min(100, max ? (value / max) * 100 : 0))
  return (
    <span
      role="img"
      aria-label={label || formatPercent(Math.round(pct))}
      data-testid={testId}
      data-pct={Math.round(pct)}
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 36 36" width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r={R} fill="none" strokeWidth="4" stroke="rgb(var(--ui-line))" />
        <circle
          cx="18"
          cy="18"
          r={R}
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          stroke={`rgb(var(--ui-${tone}))`}
          strokeDasharray={`${pct} 100`}
          style={{ transition: 'stroke-dasharray ' + motionDuration(400) + 'ms ease-out' }}
        />
      </svg>
      {children != null && (
        <span className="absolute text-[9px] font-bold tabular-nums text-ui-text">{children}</span>
      )}
    </span>
  )
}
