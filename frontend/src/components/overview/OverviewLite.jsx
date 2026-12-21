import { useLang } from '../../context/LanguageContext.jsx'
import { useWorkCounts } from '../../hooks/useWorkCounts.js'
import { formatDateTime, formatNumber } from '../../utils/format.js'
import { formatPercent } from '../../utils/percent.js'
import { IconChevron, IconDoc, IconList, IconReview, IconShield } from '../common/Icons.jsx'
import { useShell } from '../shell/ShellContext.jsx'
import { isCount, priorityIssues } from './overviewIssues.js'
import OverviewExplore from './OverviewExplore.jsx'
import { AnimatedNumber } from './OverviewMotion.jsx'

const lanes = {
  draft: 'border-ui-line',
  inReview: 'border-ui-warn',
  completed: 'border-ui-accent',
  obsolete: 'border-ui-text-3',
}
const card = 'card min-w-0 p-[var(--ov-pad)]'
const heading = 'text-sm font-bold text-ui-text'
const row =
  'ui-focus flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-2 text-start text-sm hover:bg-ui-surface-3'

function Metric({ icon: Icon, label, value, hint, onClick, percent = false }) {
  const { lang } = useLang()
  const valid = isCount(value)
  const text = !valid ? '—' : percent ? formatPercent(value, lang) : value.toLocaleString(lang)
  return (
    <button
      type="button"
      className="card ui-focus min-w-0 p-[var(--ov-pad)] text-start hover:border-ui-accent"
      onClick={onClick}
      aria-label={`${label} ${text}`}
      title={hint}
    >
      <span className="flex items-center gap-2 text-xs font-semibold text-ui-text-2 sm:text-sm">
        <Icon size={16} aria-hidden="true" /> {label}
      </span>
      <span className="mt-1 block break-words text-2xl font-bold tabular-nums text-ui-text">
        {valid ? <AnimatedNumber value={value} percent={percent} /> : text}
      </span>
    </button>
  )
}

// Klasik kabukta İşlerim rozeti yok. Yeni kabukta aynı sayıyı ikinci kez sorgulama.
function ClassicWork({ projectId, children }) {
  const { counts, total } = useWorkCounts(projectId)
  return children(counts ? total : null)
}

function Metrics({ counts, projectId, onNavigate }) {
  const { t, lang } = useLang()
  const { v2, openWork } = useShell()
  const number = (value) => (isCount(value) ? value.toLocaleString(lang) : '—')
  const { requirements, verified } = counts
  const validRatio =
    isCount(requirements) && requirements > 0 && isCount(verified) && verified <= requirements
  const ratio = validRatio ? Math.round((100 * verified) / requirements) : null
  const work = (total) => (
    <Metric
      icon={IconReview}
      label={t('overviewLite.work')}
      value={total}
      hint={t('overviewLite.workHint')}
      onClick={() => onNavigate('review')}
    />
  )
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="overview-lite-metrics">
      <Metric
        icon={IconDoc}
        label={t('overviewLite.documents')}
        value={counts.documents}
        onClick={() => onNavigate('spec-documents', 'view=list')}
      />
      <Metric
        icon={IconList}
        label={t('overviewLite.requirements')}
        value={requirements}
        onClick={() => onNavigate('spec-documents', 'view=diagram')}
      />
      <Metric
        icon={IconShield}
        label={t('overviewLite.verification')}
        value={ratio}
        percent
        hint={
          validRatio
            ? t('overviewLite.verificationHint', {
                n: number(verified),
                total: number(requirements),
              })
            : t('ov50.state.unavailable')
        }
        onClick={() => onNavigate('link-matrix', 'preset=dm')}
      />
      {v2 ? work(openWork) : <ClassicWork projectId={projectId}>{work}</ClassicWork>}
    </div>
  )
}

function MiniMap({ documents, totalsAvailable, onNavigate, children }) {
  const { t } = useLang()
  // Yalnızca aynı kapsamda gelen dokümanları kullan. Büyük projelerde DOM boyutu sabit kalsın.
  const groups = new Map(Object.keys(lanes).map((status) => [status, { count: 0, docs: [] }]))
  for (const doc of documents) {
    const group = groups.get(doc.status)
    if (!group) continue
    group.count++
    if (group.docs.length < 2) group.docs.push(doc)
  }
  return (
    <section className={card}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className={heading}>{t('overviewLite.map')}</h2>
        <button
          type="button"
          className="ui-focus flex items-center gap-1 rounded text-sm text-ui-accent-soft-fg"
          onClick={() => onNavigate('spec-documents', 'view=diagram')}
        >
          {t('overviewLite.openMap')} <IconChevron size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {Array.from(groups, ([status, { docs, count }]) => {
          return (
            <div
              key={status}
              className={`min-w-0 rounded-lg border-t-2 bg-ui-surface-2 p-2 ${lanes[status]}`}
            >
              <h3 className="mb-1 flex justify-between gap-1 text-xs font-semibold text-ui-text-2">
                {t(`ov50.relations.${status}`)}{' '}
                <span>{totalsAvailable ? formatNumber(count) : '—'}</span>
              </h3>
              {docs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  className="ui-focus mt-1 block w-full truncate rounded border border-ui-line bg-ui-surface px-2 py-1.5 text-start text-xs hover:border-ui-accent"
                  title={doc.title}
                  onClick={() => onNavigate('spec-document', `doc=${encodeURIComponent(doc.id)}`)}
                >
                  {doc.title || doc.code}
                </button>
              ))}
            </div>
          )
        })}
      </div>
      {children}
    </section>
  )
}

export default function OverviewLite({ data, onNavigate }) {
  const { t } = useLang()
  const counts = data.availability?.aggregates === false ? {} : data.counts || {}
  const docs = data.documents || []
  const issues = priorityIssues(counts, docs)
  const open = issues.filter(({ count }) => isCount(count) && count > 0)
  const partial = issues.some(({ count }) => !isCount(count))
  // /overview sıralı, kapsam ve tarih süzgeci uygulanmış doküman etkinliği döndürür.
  const recent = data.activity?.slice(0, 4) || []
  return (
    <div className="grid min-w-0 gap-3">
      <Metrics counts={counts} projectId={data.project.id} onNavigate={onNavigate} />
      <MiniMap documents={docs} totalsAvailable={isCount(counts.documents)} onNavigate={onNavigate}>
        <OverviewExplore
          key={JSON.stringify([data.project.id, data.scope, data.range?.from, data.range?.to])}
          data={data}
          onNavigate={onNavigate}
        />
      </MiniMap>
      <div className="grid gap-3 lg:grid-cols-2">
        <section className={card}>
          <h2 className={heading}>{t('overviewLite.attention')}</h2>
          <ul className="mt-2 divide-y divide-ui-line">
            {open.map(({ key, count, target }) => (
              <li key={key}>
                <button type="button" className={row} onClick={() => onNavigate(...target)}>
                  <span className="flex-1">{t(`ov50.intro.${key}`)}</span>
                  <strong className="rounded bg-ui-warn-bg px-2 text-ui-warn">
                    {formatNumber(count)}
                  </strong>
                  <IconChevron size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {(partial || !open.length) && (
            <p className="mt-2 text-sm text-ui-text-2">
              {t(partial ? 'ov50.intro.partialIssues' : 'ov50.intro.noIssues')}
            </p>
          )}
        </section>
        <section className={card}>
          <h2 className={heading}>{t('overviewLite.recent')}</h2>
          <ol className="mt-2 divide-y divide-ui-line">
            {recent.map(({ id, documentId, message, timestamp, action }) => {
              const key = `audit.action.${action}`
              const label = t(key)
              return (
                <li key={id}>
                  <button
                    type="button"
                    className={row}
                    onClick={() =>
                      onNavigate('spec-document', `doc=${encodeURIComponent(documentId)}`)
                    }
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{message}</span>
                      <span className="block truncate text-xs text-ui-text-2">
                        {label === key ? t('ovi.documentActivity') : label}
                      </span>
                    </span>
                    <time className="text-xs text-ui-text-2" dateTime={timestamp}>
                      {formatDateTime(timestamp)}
                    </time>
                  </button>
                </li>
              )
            })}
          </ol>
          {!recent.length && (
            <p className="mt-2 text-sm text-ui-text-2">{t('ovi.activityEmpty')}</p>
          )}
        </section>
      </div>
    </div>
  )
}
