// ============================================================================
//  QualityGauge.jsx — Kalite puanı kadranı (yarım daire, üç bölge: düşük / orta / iyi + ibre).
//  Saf SVG. Anlam renge bağlı değil: puan sayısı ve bölge adı metinle verilir (role="img" + aria-label).
//  İbre hareketi `.qv-needle` ile yumuşar; `prefers-reduced-motion` altında kapanır (index.css §8).
//  `mono` (ya da yazdırma): tek renk, bölgeler koyuluk farkıyla ayrılır (.qv-mono, @media print).
// ============================================================================
import { useEffect, useState } from 'react'
import { useT } from '../rich/useT.js'
import { prefersReducedMotion } from '../../utils/motion.js'
import '../../styles/motion-trace.css'
import { GAUGE_ZONES, clampScore, gaugeArc, zoneOf } from './visualUtils.js'

const CX = 60
const CY = 56
const R = 44
const INK = { err: 0.9, warn: 0.55, ok: 0.25 }

// 46: ibre ilk çizimde 0'da durur, sonra puana küçük bir aşımla yerleşir (test ortamında ve hareket
// azaltmada doğrudan puandadır).
const SETTLE = import.meta.env?.MODE !== 'test'

export default function QualityGauge({ score, size = 96, mono = false, testId = 'quality-gauge' }) {
  const t = useT()
  const n = clampScore(score)
  const [settled, setSettled] = useState(!SETTLE || prefersReducedMotion())
  useEffect(() => {
    if (settled || typeof requestAnimationFrame !== 'function') {
      setSettled(true)
      return undefined
    }
    const id = requestAnimationFrame(() => setSettled(true))
    return () => cancelAnimationFrame(id)
  }, [settled])
  const needleScore = settled ? n : 0
  const zone = zoneOf(score)
  const label =
    n == null
      ? t('qv.gauge.none')
      : t('qv.gauge.aria', { n: Math.round(n), zone: t(`qv.gauge.zone.${zone}`) })
  return (
    <span
      role="img"
      aria-label={label}
      data-testid={testId}
      data-score={n == null ? '' : Math.round(n)}
      data-zone={zone || ''}
      className={`qv-chart inline-flex shrink-0 flex-col items-center ${mono ? 'qv-mono' : ''}`}
      style={{ width: size }}
    >
      <svg viewBox="0 0 120 70" width={size} height={(size * 70) / 120} aria-hidden="true">
        {GAUGE_ZONES.map((z) => (
          <path
            key={z.key}
            d={gaugeArc(CX, CY, R, z.from, z.to)}
            fill="none"
            strokeWidth="9"
            stroke={`rgb(var(--ui-${z.key}))`}
            className="qv-stroke"
            style={{ '--qv-ink': INK[z.key] }}
          />
        ))}
        {n != null && (
          <g
            className="qv-needle"
            data-testid="gauge-needle"
            style={{
              transform: `rotate(${(needleScore * 1.8 - 90).toFixed(1)}deg)`,
              transformOrigin: `${CX}px ${CY}px`,
            }}
          >
            <line
              x1={CX}
              y1={CY}
              x2={CX}
              y2={CY - R + 6}
              stroke="rgb(var(--ui-text))"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </g>
        )}
        <circle cx={CX} cy={CY} r="4" fill="rgb(var(--ui-text))" />
        <text
          x={CX}
          y="69"
          textAnchor="middle"
          fontSize="12"
          fontWeight="700"
          fill="rgb(var(--ui-text))"
        >
          {n == null ? '—' : Math.round(n)}
        </text>
      </svg>
    </span>
  )
}
