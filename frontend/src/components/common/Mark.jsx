// ============================================================================
//  Mark.jsx — Düğmelerdeki × ↑ ↓ ▾ ▸ gibi yazı işaretleri. Simge kullanan temada aynı dilde
//  çizilir; öbür temalarda karakter olduğu gibi yazılır (ek öğe eklenmez).
// ============================================================================
import { useThemeTraits } from '../../utils/themeTraits.js'
import { IconArrowDown, IconArrowUp, IconChevron, IconClose, IconLink } from './Icons.jsx'
import { IconExternal, IconSort } from './glyphs.jsx'

const MARKS = {
  '×': [IconClose],
  '✕': [IconClose],
  '↑': [IconArrowUp],
  '↓': [IconArrowDown],
  '▲': [IconChevron, '-rotate-90'],
  '▴': [IconChevron, '-rotate-90'],
  '▼': [IconChevron, 'rotate-90'],
  '▾': [IconChevron, 'rotate-90'],
  '▸': [IconChevron],
  '›': [IconChevron],
  '↕': [IconSort],
  '↗': [IconExternal],
  '🔗': [IconLink],
}

/** Menü yazısının sonundaki "›", "↗" ve başındaki "‹": simge kullanan temada yazıdan ayrılır. */
export function useMenuLabel() {
  const { glyphs } = useThemeTraits()
  return (label) => {
    if (!glyphs || typeof label !== 'string') return [label, null]
    const mark = label.match(/ ([›↗])$/)?.[1]
    return [label.replace(/^‹ | [›↗]$/g, ''), mark ? <Mark>{mark}</Mark> : null]
  }
}

export default function Mark({ children, size = 14 }) {
  const { glyphs } = useThemeTraits()
  const [Icon, turn = ''] = (glyphs && MARKS[children.trim()]) || []
  return Icon ? <Icon size={size} className={`inline-block shrink-0 ${turn}`} /> : children
}
