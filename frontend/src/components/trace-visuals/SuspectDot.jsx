// ============================================================================
//  SuspectDot.jsx — 17 şüpheli bağlar için nabız atan uyarı noktası (gx-pulse; azaltılmış
//  harekette durur). Kullanım: <SuspectDot /> ya da <SuspectDot label="…" />. Ekran okuyucuya
//  metin verilir; nokta içindeki "!" ile renk tek başına anlam taşımaz.
// ============================================================================
import { useTv } from './traceVisualUtils.js'

export default function SuspectDot({ label, size = 14, pulse = true, className = '' }) {
  const t = useTv()
  const text = label || t('tv.suspect.dot')
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      data-testid="tv-suspect-dot"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-ui-warn font-extrabold leading-none text-ui-surface ${
        pulse ? 'gx-pulse' : ''
      } ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.7) }}
    >
      <span aria-hidden="true">!</span>
    </span>
  )
}
