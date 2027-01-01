// ============================================================================
//  WorkflowBadge.jsx — Yaşam döngüsü durumu rozeti (5b). Ton kategoriden gelir; durumun kendi rengi
//  varsa soldaki nokta o renkte olur. Renk tek başına anlam taşımaz: simge + ad her zaman görünür.
//  Onay (oy) ve doğrulama rozetlerinden AYRIDIR (üç eksen, sözleşme 15 §0).
// ============================================================================
import { Badge } from '../ui/index.js'
import { CATEGORY_GLYPH, CATEGORY_TONE, isHexColor } from '../../utils/workflow.js'

export default function WorkflowBadge({ state, className = '', ...rest }) {
  if (!state) return null
  const cat = state.category || 'draft'
  return (
    <Badge
      tone={CATEGORY_TONE[cat] || 'neutral'}
      glyph={isHexColor(state.color) ? '' : CATEGORY_GLYPH[cat] || '○'}
      data-testid="workflow-badge"
      data-state={state.key}
      data-category={cat}
      data-durum={isHexColor(state.color) ? undefined : ''}
      className={className}
      {...rest}
    >
      {isHexColor(state.color) && (
        <span
          aria-hidden="true"
          className="inline-block h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: state.color }}
        />
      )}
      {state.name || state.key}
    </Badge>
  )
}
