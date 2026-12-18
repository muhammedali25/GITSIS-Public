import { useId } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconChevron, IconUser } from '../common/Icons.jsx'
import { isCount, priorityIssues } from './overviewIssues.js'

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
  const allIssues = priorityIssues(counts, data.documents || [])
  const ranked = allIssues.filter(({ count }) => isCount(count) && count > 0).slice(0, 3)
  const partial = allIssues.some(({ count }) => !isCount(count))
  const owner = project.ownerName?.trim()

  return (
    <section aria-labelledby={headingId} className="card grid gap-6 p-5 sm:p-6 lg:grid-cols-2">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-brand-700 dark:text-brand-300">
          {t(scope === 'mine' ? 'ov50.scope.mine' : 'ov50.scope.project')}
        </p>
        <h2
          id={headingId}
          className="mt-1 break-words text-2xl font-bold text-slate-900 dark:text-white"
        >
          {project.name || t('ov50.section.intro')}
        </h2>
        {project.description && (
          <p className="mt-2 whitespace-pre-line break-words text-sm text-slate-600 dark:text-slate-300">
            {project.description}
          </p>
        )}
        {owner && (
          <p className="mt-2 flex items-center gap-2 break-words text-sm text-slate-600 dark:text-slate-300">
            <IconUser size={15} aria-hidden="true" />
            <span>
              {t('ov50.intro.owner')}: {owner}
            </span>
          </p>
        )}
        <p className="mt-4 text-sm font-medium text-slate-800 dark:text-slate-100">{summary}</p>
      </div>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
          {t('ov50.intro.priorities')}
        </h3>
        {ranked.length > 0 && (
          <ol className="mt-2 list-decimal space-y-1 ps-6 marker:font-semibold marker:text-slate-500">
            {ranked.map(({ key, count, target }) => (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => onNavigate(...target)}
                  className="ui-focus flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-start text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <span>{t(`ov50.intro.${key}`)}</span>{' '}
                  <span className="flex items-center gap-2 font-semibold tabular-nums">
                    {formatCount(count)} <IconChevron size={14} aria-hidden="true" />
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {(partial || ranked.length === 0) && (
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            {t(partial ? 'ov50.intro.partialIssues' : 'ov50.intro.noIssues')}
          </p>
        )}
      </div>
    </section>
  )
}
