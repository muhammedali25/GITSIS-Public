// ============================================================================
//  LevelBadge.jsx — TİD / SGD / ASGD / TDAP / TAD seviye rozeti. Kısaltma metin olarak yazılır
//  (renk tek başına değil); renkler utils/levelTokens.js üzerinden `--lvl-*` değişkenlerinden gelir.
// ============================================================================
import { LEVEL_CODE, levelKeyOf, levelStyle } from '../../utils/levelTokens.js'

export default function LevelBadge({ level, className = '', testId }) {
  const key = levelKeyOf(level)
  if (!key) return null
  return (
    <span
      data-testid={testId}
      data-level={key}
      style={levelStyle(key)}
      className={`inline-flex items-center rounded border px-1.5 py-px text-[10px] font-bold leading-4 ${className}`}
    >
      {LEVEL_CODE[key]}
    </span>
  )
}
