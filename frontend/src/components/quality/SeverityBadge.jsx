import { Badge } from '../ui/index.js'
import { useT } from '../rich/useT.js'
import { SEVERITY_GLYPH, SEVERITY_TONE } from './qualityUtils.js'

/** Kalite bulgusu ciddiyet rozeti (renk + simge + metin; yalnız renge dayanmaz). */
export default function SeverityBadge({ severity }) {
  const t = useT()
  return (
    <Badge
      tone={SEVERITY_TONE[severity] || 'neutral'}
      glyph={SEVERITY_GLYPH[severity] || ''}
      data-testid={`sev-${severity}`}
    >
      {t(`qa.sev.${severity}`)}
    </Badge>
  )
}
