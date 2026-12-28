// ============================================================================
//  GapFlags.jsx — Bağ matrisinin TEK sayım ve süzgeç yeri: araç çubuğundaki "Bayraklar" düğmesi.
//    * Listede her bayrak simge, ad ve sayıyla durur; birden çok bayrak VE ile birleşir. Hangi
//      bayrağın görüneceği matrixModel.chipModel kuralıdır. Bilinen 0 değeri de gösterilir.
//    * "Tüm maddeler <toplam>": bütün eksik ve uyum durumu süzgeçlerini kaldırır.
//    * Uyum durumları ("Uyumlu 3") yalnız uyum sütunları görünürken, kendi başlığıyla gelir.
//    * Liste kapalıyken etkin bayrak sayısı düğmenin üstünde yazar: tablonun süzüldüğü görünür.
//  Sayılar özetten gelir ve süzgeçlerden bağımsızdır (tüm görünür satırlar sayılır).
// ============================================================================
import { useThemeTraits } from '../../utils/themeTraits.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { flowText } from '../../i18n/flowKeys.js'
import { GAP_GROUPS } from './matrixModel.js'
import Popover from '../ui/Popover.jsx'
import {
  IconAlert,
  IconBug,
  IconComment,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconCheckCircle,
  IconComponent,
  IconDoc,
  IconEye,
  IconFlag,
  IconFlask,
  IconList,
  IconMinus,
  IconPlay,
  IconQuestion,
  IconUser,
  IconTestChecklist,
  IconTrash,
  IconUnlink,
  IconXCircle,
} from '../common/Icons.jsx'

const ICONS = {
  noLink: IconUnlink,
  noParent: IconArrowUp,
  noChild: IconArrowDown,
  noTest: IconFlask,
  noMethod: IconTestChecklist,
  openDefects: IconBug,
  testNotRun: IconPlay,
  testFailed: IconXCircle,
  unassigned: IconUser,
  tbd: IconQuestion,
  openComments: IconComment,
  suspect: IconAlert,
  sourceRemoved: IconTrash,
  notAssessed: IconEye,
  anyGap: IconFlag,
  noPair: IconDoc,
}
const STATUS_ICONS = {
  compliant: IconCheckCircle,
  partial: IconComponent,
  non_compliant: IconXCircle,
  not_applicable: IconMinus,
  not_assessed: IconEye,
}

function FlagRow({ icon: Icon, label, count, on, onClick, testId, countTestId }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-testid={testId}
      className={`ui-focus flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] ${
        on
          ? 'bg-ui-accent-soft font-semibold text-ui-accent-soft-fg'
          : 'text-ui-text hover:bg-ui-surface-3'
      }`}
    >
      <Icon size={16} className={`shrink-0 ${on ? '' : 'text-ui-text-2'}`} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {Number.isFinite(count) && (
        <span className="tabular-nums font-semibold" data-testid={countTestId}>
          {count}
        </span>
      )}
      <span className="w-3.5 shrink-0">{on && <IconCheck size={14} />}</span>
    </button>
  )
}

export default function GapFlags({
  total,
  unit = 'item',
  gaps = [],
  statuses = [],
  value = [],
  statusValue = [],
  onToggleGap,
  onToggleStatus,
  onReset,
  compact = false,
}) {
  const { glyphs } = useThemeTraits()
  const { t, lang } = useLang()
  const active = value.length + statusValue.length
  return (
    <Popover
      label={active ? t('matrix.gaps.selected', { count: active }) : t('matrix.gaps')}
      testId="matrix-flags"
      iconOnly
      width={280}
      buttonClassName={`gx-press border text-[13px] font-semibold ${
        compact ? '' : '!w-auto gap-1.5 px-3'
      } ${
        active
          ? '!border-ui-accent bg-ui-accent-soft !text-ui-accent-soft-fg'
          : 'border-ui-field bg-ui-surface !text-ui-text'
      }`}
      trigger={
        <>
          <IconFlag size={16} />
          {!compact && (glyphs ? <span>{t('matrix.gaps')}</span> : t('matrix.gaps'))}
        </>
      }
      badge={
        active > 0 && (
          <span
            data-testid="matrix-flags-count"
            className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ui-accent px-[3px] text-xs font-semibold leading-none tabular-nums text-ui-accent-fg ${
              compact ? 'absolute -right-1 -top-1' : ''
            }`}
          >
            {active}
          </span>
        )
      }
    >
      <div role="group" aria-label={t('matrix.gaps')} data-testid="gap-chips" className="p-1.5">
        <FlagRow
          icon={IconList}
          label={unit === 'rows' ? flowText(lang, 'flow.chip.allRows') : t('matrix.gap.none')}
          count={total}
          on={!active}
          onClick={() => active > 0 && onReset?.()}
          testId="gap-chip-none"
          countTestId="gap-total"
        />
        {GAP_GROUPS.map((group) => gaps.filter(({ key }) => group.includes(key)))
          .filter((group) => group.length)
          .map((group) => (
            <div key={group[0].key} className="mt-1 border-t border-ui-line pt-1">
              {group.map(({ key, count }) => (
                <FlagRow
                  key={key}
                  icon={ICONS[key] || IconFlag}
                  label={t(`matrix.gap.${key}`)}
                  count={count}
                  on={value.includes(key)}
                  onClick={() => onToggleGap?.(key)}
                  testId={`gap-chip-${key}`}
                  countTestId={`gap-count-${key}`}
                />
              ))}
            </div>
          ))}
        {statuses.length > 0 && (
          <p
            className="px-2 pb-1 pt-2 text-[12px] font-semibold text-ui-text-3"
            data-testid="status-chips-label"
          >
            {t('matrix.group.compliance')}
          </p>
        )}
        {statuses.map(({ key, count }) => (
          <FlagRow
            key={key}
            icon={STATUS_ICONS[key] || IconFlag}
            label={t(`chain.cstatus.${key}`)}
            count={count}
            on={statusValue.includes(key)}
            onClick={() => onToggleStatus?.(key)}
            testId={`status-chip-${key}`}
            countTestId={`status-count-${key}`}
          />
        ))}
        <p className="px-2 pb-1 pt-1.5 text-xs leading-snug text-ui-text-3">
          {t('matrix.gaps.hint')}
        </p>
      </div>
    </Popover>
  )
}
