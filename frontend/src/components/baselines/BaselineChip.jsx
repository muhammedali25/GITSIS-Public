// ============================================================================
//  BaselineChip.jsx — Belge başlığındaki "Son baseline: <ad> · <etiket>" çipi ve "değişti" göstergesi.
//  Tıklanınca baseline paneli açılır. changedSinceBaseline null ise (baseline yok) gösterge yoktur.
//  `compact` (belge başlığı): tek düğme; "Baseline", değişti noktası ve `mark` (hazırlık rozeti) düğmenin
//  içindedir; uzun "Son baseline: …" metni yalnız çok geniş ekranda görünür (her zaman ipucunda).
// ============================================================================
import { TOOL_ICONS } from '../common/actionIcons.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import { baselineShort } from './baselineUtils.js'

export default function BaselineChip({
  last,
  changed,
  partial = false,
  open = false,
  onClick,
  compact = false,
  mark = null,
}) {
  const { t } = useLang()
  const text = last ? t('bl.chip.last', { name: baselineShort(last) }) : t('bl.chip.none')
  const changedHint = partial ? t('bl.chip.changed.partial') : t('bl.chip.changed.hint')
  const tone = open
    ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
    : 'border-ui-field bg-ui-surface text-ui-text-2 hover:bg-ui-surface-2'
  if (compact)
    return (
      <span className="inline-flex" data-testid="baseline-chip-wrap">
        <button
          type="button"
          onClick={onClick}
          aria-pressed={open}
          data-testid="baseline-chip"
          title={[text, last && changed === true ? changedHint : '', t('bl.chip.open')]
            .filter(Boolean)
            .join(' · ')}
          className={`ui-focus inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold ${tone}`}
        >
          <TOOL_ICONS.baseline size={13} />
          <span aria-hidden="true" className="min-[1800px]:hidden">
            {t('bl.chip.short')}
          </span>
          <span className="sr-only min-[1800px]:not-sr-only min-[1800px]:max-w-[16rem] min-[1800px]:truncate">
            {text}
          </span>
          {last && changed === true && (
            <span data-testid="baseline-dirty" className="text-ui-warn">
              <span aria-hidden="true">●</span>
              <span className="sr-only">{t('bl.chip.changed')}</span>
            </span>
          )}
          {last && changed === false && (
            <span data-testid="baseline-clean" className="text-ui-ok">
              <span aria-hidden="true">✓</span>
              <span className="sr-only">{t('bl.chip.unchanged')}</span>
            </span>
          )}
          {mark}
        </button>
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1.5" data-testid="baseline-chip-wrap">
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-pressed={open}
          data-testid="baseline-chip"
          title={t('bl.chip.open')}
          className={`ui-focus inline-flex h-7 max-w-[320px] items-center gap-1.5 rounded-md border px-2 text-xs font-semibold ${tone}`}
        >
          <TOOL_ICONS.baseline size={13} />
          <span className="truncate">{text}</span>
        </button>
      ) : (
        <span
          data-testid="baseline-chip"
          className="max-w-[320px] truncate text-[13px] text-ui-text-2"
          title={text}
        >
          {text}
        </span>
      )}
      {last && changed === true && (
        <Badge tone="warn" glyph="●" data-testid="baseline-dirty" title={changedHint}>
          {t('bl.chip.changed')}
        </Badge>
      )}
      {last && changed === false && (
        <Badge tone="ok" glyph="✓" data-testid="baseline-clean">
          {t('bl.chip.unchanged')}
        </Badge>
      )}
    </span>
  )
}
