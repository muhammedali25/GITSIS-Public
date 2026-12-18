// ============================================================================
//  TemplateSummary.jsx — Kurum proje şablonu özet rozetleri (16 §3 `summary`): sayılar, 0 olanlar gizli.
// ============================================================================
import { Badge } from '../ui/index.js'

const SUMMARY_KEYS = [
  'documentTypes',
  'itemTypes',
  'linkTypes',
  'linkRules',
  'workflows',
  'attributeDefinitions',
  'fields',
  'navItems',
  'captureRuleSets',
  'documents',
]

/** Özet sayıları rozet listesi (0 olanlar gizlenir). */
export function SummaryBadges({ summary, t }) {
  return (
    <span className="flex flex-wrap gap-1" data-testid="template-summary">
      {SUMMARY_KEYS.filter((k) => summary?.[k] > 0).map((k) => (
        <Badge key={k} tone="neutral" data-summary={k}>
          {t(`s10.tpl.sum.${k}`)} {summary[k]}
        </Badge>
      ))}
    </span>
  )
}
