// ============================================================================
//  ImpactFlags.jsx — Etki düğümünün bayrak rozetleri (imzalı baseline, açık gözden geçirme /
//  öneri / bulgu, onay sıfırlanır, test yeniden koşulacak). Renk tek sinyal değildir: simge + metin.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import { nodeFlags } from './impactUtils.js'

const FLAG_VIEW = {
  signedBaseline: { tone: 'warn', glyph: '✎' },
  baseline: { tone: 'neutral', glyph: '▣' },
  openCampaign: { tone: 'info', glyph: '◐' },
  openProposal: { tone: 'info', glyph: '✎' },
  openFinding: { tone: 'warn', glyph: '!' },
  approvalReset: { tone: 'warn', glyph: '↺' },
  approved: { tone: 'neutral', glyph: '✓' },
  rerun: { tone: 'warn', glyph: '⚗' },
  linkSuspect: { tone: 'warn', glyph: '!' },
}

export default function ImpactFlags({ node }) {
  const { t } = useLang()
  const flags = nodeFlags(node)
  if (!flags.length) return null
  return (
    <span className="mt-1 inline-flex flex-wrap gap-1" data-testid="impact-flags">
      {flags.map((f) => (
        <Badge
          key={f}
          tone={FLAG_VIEW[f].tone}
          glyph={FLAG_VIEW[f].glyph}
          title={t(`ie.flag.${f}.hint`)}
          data-flag={f}
        >
          {t(`ie.flag.${f}`)}
        </Badge>
      ))}
    </span>
  )
}
