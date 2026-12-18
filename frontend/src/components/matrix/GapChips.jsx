// ============================================================================
//  GapChips.jsx — Bağ matrisinin TEK sayım ve süzgeç satırı (özet kutucukları yoktur).
//    * "Tüm maddeler <toplam>": bütün eksik ve uyum durumu süzgeçlerini kaldırır.
//    * Eksik yongaları ("Yöntemi yok 74") VE ile birleşir; hangi yonganın görüneceği
//      matrixModel.chipModel kuralıdır (0 sayılı yonga etkin değilse gizlidir).
//    * Uyum durumu yongaları ("Uyumlu 3", "Değerlendirilmedi 74") yalnız uyum sütunları
//      görünürken gelir; aynı satırda, "Uyum" başlığıyla.
//  Sayılar özetten gelir ve süzgeçlerden bağımsızdır (tüm görünür satırlar sayılır).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { flowText } from '../../i18n/flowKeys.js'

const CHIP =
  'ui-focus inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] font-semibold'
const OFF = 'border-ui-line bg-ui-surface text-ui-text-2 hover:bg-ui-surface-2'

function Count({ value, testId }) {
  if (!Number.isFinite(value)) return null
  return (
    <span className="tabular-nums font-bold" data-testid={testId}>
      {value}
    </span>
  )
}

export default function GapChips({
  total,
  unit = 'item',
  gaps = [],
  statuses = [],
  value = [],
  statusValue = [],
  onToggleGap,
  onToggleStatus,
  onReset,
}) {
  const { t, lang } = useLang()
  const none = value.length === 0 && statusValue.length === 0
  return (
    <div
      role="group"
      aria-label={t('matrix.gaps')}
      title={t('matrix.gaps.hint')}
      data-testid="gap-chips"
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="mr-0.5 text-[12px] font-semibold text-ui-text-3">{t('matrix.gaps')}:</span>
      <button
        type="button"
        aria-pressed={none}
        onClick={() => !none && onReset?.()}
        data-testid="gap-chip-none"
        className={`${CHIP} ${
          none ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg' : OFF
        }`}
      >
        {unit === 'rows' ? flowText(lang, 'flow.chip.allRows') : t('matrix.gap.none')}
        <Count value={total} testId="gap-total" />
      </button>
      {gaps.map(({ key, count }) => {
        const on = value.includes(key)
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={() => onToggleGap?.(key)}
            data-testid={`gap-chip-${key}`}
            className={`${CHIP} ${on ? 'border-ui-warn bg-ui-warn-bg text-ui-warn' : OFF}`}
          >
            {t(`matrix.gap.${key}`)}
            <Count value={count} testId={`gap-count-${key}`} />
          </button>
        )
      })}
      {statuses.length > 0 && (
        <span
          className="ml-1.5 mr-0.5 text-[12px] font-semibold text-ui-text-3"
          data-testid="status-chips-label"
        >
          {t('matrix.group.compliance')}:
        </span>
      )}
      {statuses.map(({ key, count }) => {
        const on = statusValue.includes(key)
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={() => onToggleStatus?.(key)}
            data-testid={`status-chip-${key}`}
            className={`${CHIP} ${
              on ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg' : OFF
            }`}
          >
            {t(`chain.cstatus.${key}`)}
            <Count value={count} testId={`status-count-${key}`} />
          </button>
        )
      })}
    </div>
  )
}
