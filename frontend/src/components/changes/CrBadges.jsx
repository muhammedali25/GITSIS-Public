// Değişiklik talebi rozetleri: durum (simge + metin) ve öncelik.
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import { PRIORITY_TONE, STATUS_VIEW } from './crUtils.js'

// Süren işin rozeti vurgu rengi almaz; cam değişkenleri yalnız Modern'de vardır.
const QUIET =
  '!bg-[var(--ui-glass-chip,rgb(var(--ui-accent-soft)))] !text-[rgb(var(--ui-glass-ink-2,var(--ui-accent-soft-fg)))]'

export function StatusChip({ status }) {
  const { t } = useLang()
  const v = STATUS_VIEW[status] || STATUS_VIEW.draft
  return (
    <Badge
      tone={v.tone}
      glyph={v.glyph}
      className={v.tone === 'accent' ? QUIET : ''}
      data-testid="cr-status"
      data-status={status}
    >
      {t(`cr.status.${status}`)}
    </Badge>
  )
}

export function PriorityChip({ priority }) {
  const { t } = useLang()
  if (!priority) return null
  return (
    <Badge tone={PRIORITY_TONE[priority] || 'neutral'} data-testid="cr-priority">
      {t(`cr.priority.${priority}`)}
    </Badge>
  )
}
