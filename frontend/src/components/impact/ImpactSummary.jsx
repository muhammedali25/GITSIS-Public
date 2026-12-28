// ============================================================================
//  ImpactSummary.jsx — Etki özet kartları (12 §1 `totals`) ve bildirimler: görme yetkisi dışındaki
//  öğe sayısı, derinlik sınırı (kısaltma) uyarısı. Sunumun üçüncü biçimidir (kartlar).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { TONE_CLASS } from '../ui/index.js'
import { directionCount, isTruncated, redactedTotal, summaryCards } from './impactUtils.js'

export function ImpactDirections({ data, filter, onFilter }) {
  const { t } = useLang()
  const scope = data?.direction ?? data?.params?.direction
  const both = scope !== 'up' && scope !== 'down'
  const dirs = both ? ['up', 'down'] : [scope]
  if (both && (directionCount(data, 'side') || data?.redacted?.side)) dirs.push('side')
  const selectable = both && onFilter
  const entry = (dir, label) =>
    selectable ? (
      <button
        key={dir}
        type="button"
        aria-pressed={filter === dir}
        onClick={() => onFilter(dir)}
        className="ui-focus rounded-md px-2 py-1 hover:bg-ui-surface-2 aria-pressed:bg-ui-accent-soft aria-pressed:text-ui-accent-soft-fg"
      >
        {label}
      </button>
    ) : (
      <span key={dir}>{label}</span>
    )
  return (
    <div
      role="group"
      aria-label={t(selectable ? 'cr.impact.filter' : 'ie.effect.visible')}
      data-testid="impact-directions"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-ui-text-2"
    >
      {selectable && (
        <>
          <span className="font-normal">{t('cr.impact.filter')}</span>
          {entry('both', t('cr.impact.all'))}
        </>
      )}
      {dirs.map((dir) =>
        entry(
          dir,
          <>
            {t(`ie.effect.${dir}`)}{' '}
            <strong data-testid={`impact-count-${dir}`} className="tabular-nums">
              {directionCount(data, dir) ?? '—'}
            </strong>
            {data?.redacted?.[dir] > 0 && (
              <span className="ml-1 text-ui-text-3">
                {t('ie.effect.hidden', { n: data.redacted[dir] })}
              </span>
            )}
          </>,
        ),
      )}
      {data?.hiddenOrigins > 0 && (
        <span className="font-normal text-ui-text-3">
          {t('ie.effect.hiddenOrigins', { n: data.hiddenOrigins })}
        </span>
      )}
      {data?.originLimitReached && (
        <span role="status" className="text-ui-warn">
          {t('ie.effect.originLimit')}
        </span>
      )}
    </div>
  )
}

export default function ImpactSummary({ data, filter, onFilter }) {
  const { t } = useLang()
  const cards = summaryCards(data?.totals)
  const redacted = redactedTotal(data)
  return (
    <div data-testid="impact-summary" className="space-y-2">
      <ImpactDirections data={data} filter={filter} onFilter={onFilter} />
      <ul
        aria-label={t('ie.summary.title')}
        className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8"
      >
        {cards.map((c) => (
          <li
            key={c.key}
            data-testid={`impact-card-${c.key}`}
            data-value={c.value}
            className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2"
          >
            <div
              className={`inline-flex min-w-[1.75rem] justify-center rounded px-1.5 text-lg font-bold tabular-nums ${TONE_CLASS[c.tone] || TONE_CLASS.neutral}`}
            >
              {c.value === null ? (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">{t('ie.card.unavailable')}</span>
                </>
              ) : (
                c.value
              )}
            </div>
            <div className="mt-1 text-[11px] font-semibold leading-tight text-ui-text-2">
              {t(`ie.card.${c.key}`)}
            </div>
          </li>
        ))}
      </ul>
      {redacted > 0 && (
        <p
          data-testid="impact-redacted"
          className="rounded-md border border-ui-line bg-ui-surface-2 px-3 py-1.5 text-[13px] text-ui-text-2"
        >
          <span aria-hidden="true">🔒 </span>
          {t('ie.redacted', { n: redacted })}
        </p>
      )}
      {isTruncated(data) && (
        <p
          role="status"
          data-testid="impact-truncated"
          className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-1.5 text-[13px] font-medium text-ui-warn"
        >
          <span aria-hidden="true">⚠ </span>
          {data.truncatedCount
            ? t('ie.truncated', { n: data.truncatedCount, depth: data.depth ?? data.params?.depth })
            : t('ie.truncatedTree')}
        </p>
      )}
    </div>
  )
}
