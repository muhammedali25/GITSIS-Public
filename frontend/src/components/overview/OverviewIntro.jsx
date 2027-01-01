import { useId } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconChevron, IconUser } from '../common/Icons.jsx'
import { isCount, priorityIssues } from './overviewIssues.js'
import { ROW_ARROW } from './overviewClasses.js'

const summaryFields = ['documents', 'inReview', 'requirements', 'verified']

export default function OverviewIntro({ data, scope = 'project', onNavigate }) {
  const { t, lang } = useLang()
  const headingId = useId()
  if (!data?.project || data.scope !== scope) return null

  const { project } = data
  const counts = data.availability?.aggregates === false ? {} : data.counts || {}
  const formatCount = (value) => value.toLocaleString(lang)
  const metrics = Object.fromEntries(
    summaryFields
      .filter((key) => isCount(counts[key]))
      .map((key) => [key, formatCount(counts[key])]),
  )
  const summary =
    Object.keys(metrics).length === summaryFields.length
      ? t('ov50.intro.summary', metrics)
      : Object.keys(metrics).length > 0
        ? t('ov50.intro.partialSummary', {
            metrics: Object.entries(metrics)
              .map(([key, n]) => t(`ov50.intro.${key}`, { n }))
              .join(', '),
          })
        : t('ov50.state.unavailable')
  const allIssues = priorityIssues(counts, data.documents || [], scope)
  const ranked = allIssues.filter(({ count }) => isCount(count) && count > 0).slice(0, 3)
  const partial = allIssues.some(({ count }) => !isCount(count))
  const owner = project.ownerName?.trim()

  return (
    <section
      aria-labelledby={headingId}
      className="card ov-columns grid gap-y-4 p-[var(--ov-pad)] lg:grid-cols-2"
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold leading-5 text-ui-text-2">
          {t(scope === 'mine' ? 'ov50.scope.mine' : 'ov50.scope.project')}
        </p>
        <h2 id={headingId} className="mt-1 break-words text-[15px] font-bold text-ui-text">
          {project.name || t('ov50.section.intro')}
        </h2>
        {project.description && (
          <p className="mt-2 whitespace-pre-line break-words text-[13px] leading-5 text-ui-text-2">
            {project.description}
          </p>
        )}
        {owner && (
          <p className="mt-2 flex items-center gap-2 break-words text-[13px] text-ui-text-2">
            <IconUser size={15} aria-hidden="true" />
            <span>
              {t('ov50.intro.owner')}: {owner}
            </span>
          </p>
        )}
        <p className="mt-2 text-[13px] font-medium leading-5 text-ui-text">{summary}</p>
      </div>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-ui-text">{t('ov50.intro.priorities')}</h3>
        {ranked.length > 0 && (
          <ol className="mt-2 divide-y divide-ui-line">
            {ranked.map(({ key, count, target }) => {
              // Onay sürecindeki sayı yandaki özet cümlesinde yazılıdır.
              const repeated =
                key === 'review' && count === counts.inReview && 'inReview' in metrics
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onNavigate(...target)}
                    className="ov-row flex min-h-10 w-full items-center justify-between gap-2 text-start text-sm"
                  >
                    <span>{t(`ov50.intro.${key}`)}</span>{' '}
                    <span className="flex items-center gap-2 font-semibold tabular-nums">
                      {!repeated && <>{formatCount(count)} </>}
                      <IconChevron size={14} className={ROW_ARROW} aria-hidden="true" />
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        )}
        {(partial || ranked.length === 0) && (
          <p className="mt-2 text-[13px] text-ui-text-2">
            {t(partial ? 'ov50.intro.partialIssues' : 'ov50.intro.noIssues')}
          </p>
        )}
      </div>
    </section>
  )
}
