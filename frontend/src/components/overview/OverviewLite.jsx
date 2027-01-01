import { RollButton } from '../common/ActionScenes.jsx'
import { useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useExpertModule } from '../../hooks/useExpertModules.js'
import { useWorkCounts } from '../../hooks/useWorkCounts.js'
import { formatDateTime, formatNumber } from '../../utils/format.js'
import { formatPercent } from '../../utils/percent.js'
import { counted } from '../../utils/serverText.js'
import {
  IconCheckCircle,
  IconChevron,
  IconDoc,
  IconHistory,
  IconInfo,
  IconList,
  IconReview,
  IconShield,
} from '../common/Icons.jsx'
import { useShell } from '../shell/ShellContext.jsx'
import { isCount, priorityIssues } from './overviewIssues.js'
import OverviewExplore from './OverviewExplore.jsx'
import { daysLate } from './OverviewReport.jsx'
import { AnimatedNumber, Sparkline } from './OverviewMotion.jsx'
import { overviewHistory, shortDay } from './overviewCharts.js'
import { CARD, CARD_LINK, CARD_LIST, CARD_ROW, CARD_TITLE, ROW_ARROW } from './overviewClasses.js'

// Renkler doküman durumu rozetininkiyle aynıdır.
const STATUS_DOT = {
  draft: 'border-[1.5px] border-ui-text-3',
  inReview: 'bg-ui-info',
  completed: 'bg-ui-ok',
  obsolete: 'bg-ui-err',
}
// Dolu durum sayısına göre [durumların, dokümanların] sütunları.
const LANE_GRID = {
  1: ['', 'sm:grid-cols-2'],
  2: ['sm:grid-cols-2', ''],
  3: ['sm:grid-cols-3', ''],
  4: ['sm:grid-cols-2 lg:grid-cols-4', ''],
}
const OVERDUE_ROWS = 4
const MIN_RECENT = 2

function verifiedPercent({ requirements, verified }) {
  return isCount(requirements) && requirements > 0 && isCount(verified) && verified <= requirements
    ? Math.round((100 * verified) / requirements)
    : null
}

// Points represent recorded observations, never the live counter or interpolated days.
function recordedTrend(series, percent, lang) {
  if (!series || series.length < 2) return null
  const values = series.map((row) => {
    const value = percent ? verifiedPercent(row) : row.requirements
    return isCount(value) ? value : null
  })
  const format = (n) => (percent ? formatPercent(n, lang) : formatNumber(n))
  const samples = values.filter(isCount)
  // Değişmeyen seride çizgi de "81 → 81" yazısı da bir şey anlatmaz.
  if (samples.every((value) => value === samples[0])) return null
  const label = lang === 'en' ? `Last ${samples.length} records` : `Son ${samples.length} kayıt`
  const dates = series.map(({ day }, i) => {
    const text = values[i] == null ? '—' : format(values[i])
    return shortDay(day) + ' · ' + text
  })
  return {
    label,
    values,
    endpoints: format(samples[0]) + ' → ' + format(samples.at(-1)),
    delta:
      new Intl.NumberFormat(lang, { signDisplay: 'exceptZero' }).format(
        samples.at(-1) - samples[0],
      ) + (percent ? (lang === 'en' ? ' pp' : ' puan') : ''),
    description: [label, ...dates].join(', '),
  }
}

// `target`: kartın açtığı yer. Ekranda ayrıca yazılmaz; erişilebilir adda ve ipucunda durur.
function Metric({
  icon: Icon,
  label,
  value,
  hint,
  target,
  onClick,
  percent = false,
  next,
  series,
}) {
  const { lang } = useLang()
  const valid = isCount(value)
  const text = !valid ? '—' : percent ? formatPercent(value, lang) : value.toLocaleString(lang)
  const trend = useMemo(
    () => (valid ? recordedTrend(series, percent, lang) : null),
    [valid, series, percent, lang],
  )
  return (
    <button
      type="button"
      className="card ui-focus flex min-h-12 min-w-0 flex-col px-[var(--ov-pad)] py-2 text-start hover:bg-ui-surface-2"
      onClick={onClick}
      aria-label={target ? `${label} ${text}, ${target}` : `${label} ${text}`}
      aria-description={trend ? [hint, trend.description].filter(Boolean).join(' · ') : next}
      title={hint || target}
    >
      <span className="gx-metric-title">
        <Icon size={16} className="shrink-0 max-sm:hidden" aria-hidden="true" />
        <span>{label}</span>
      </span>
      <span className="gx-metric-value">
        <strong>{valid ? <AnimatedNumber value={value} percent={percent} /> : text}</strong>
        {trend && (
          <span
            className="gx-metric-delta"
            title={trend.description}
            data-testid="overview-metric-trend"
          >
            <span aria-hidden="true" className="w-12 max-sm:hidden">
              <Sparkline values={trend.values} label={trend.label} />
            </span>
            <span>{trend.delta}</span>
          </span>
        )}
      </span>
      {(trend || next || hint) && (
        <span className="gx-metric-note" title={next || hint}>
          {trend ? trend.label + ' · ' + trend.endpoints : next || hint}
        </span>
      )}
    </button>
  )
}

// Klasik kabukta İşlerim rozeti yok. Yeni kabukta aynı sayıyı ikinci kez sorgulama.
function ClassicWork({ projectId, children }) {
  const { counts, total } = useWorkCounts(projectId)
  return children(
    counts ? total : null,
    counts?.documentApprovals,
    counts?.documentChangesRequested,
  )
}

function Metrics({ counts, projectId, onNavigate, series, engineering, stages, statusRef }) {
  const { t, lang } = useLang()
  const { v2, openWork, pendingApprovals, pendingCorrections } = useShell()
  const number = (value) => (isCount(value) ? value.toLocaleString(lang) : '—')
  const { requirements, verified } = counts
  const ratio = verifiedPercent(counts)
  const work = (total, approvals = pendingApprovals, corrections = pendingCorrections) => (
    <Metric
      icon={IconReview}
      label={t('overviewLite.work')}
      value={total}
      hint={t('overviewLite.workHint')}
      // Alt adımın sayısı kartınkiyle aynıysa ikinci kez yazılmaz.
      next={
        total > 0 && approvals > 0
          ? (lang === 'en' ? 'Review pending documents' : 'Bekleyen dokümanları incele') +
            (approvals === total ? '' : ' · ' + number(approvals))
          : total > 0 && corrections > 0
            ? (lang === 'en' ? 'See requested changes' : 'İstenen düzeltmeleri gör') +
              (corrections === total ? '' : ' · ' + number(corrections))
            : undefined
      }
      onClick={() => onNavigate('review')}
    />
  )
  return (
    <div
      className={`grid grid-cols-2 gap-[var(--ov-gap)] ${engineering ? 'lg:grid-cols-3 2xl:grid-cols-6' : 'lg:grid-cols-4'}`}
      data-testid="overview-lite-metrics"
    >
      <Metric
        icon={IconDoc}
        label={t('overviewLite.documents')}
        value={counts.documents}
        target={lang === 'en' ? 'Open document list' : 'Doküman listesine git'}
        onClick={() => onNavigate('spec-documents', 'view=list')}
      />
      {v2 ? work(openWork) : <ClassicWork projectId={projectId}>{work}</ClassicWork>}
      {['inReview', 'completed'].map((status) => (
        <Metric
          key={status}
          icon={status === 'completed' ? IconCheckCircle : IconHistory}
          label={t('ov50.relations.' + status)}
          target={lang === 'en' ? 'Show matching documents' : 'İlgili dokümanları göster'}
          value={stages[status]}
          onClick={() => {
            // Bu durumda doküman yoksa grup çizilmez; odak durum bölümüne gider.
            const target =
              statusRef.current?.querySelector('[data-status-group="' + status + '"]') ||
              statusRef.current
            target?.focus({ preventScroll: true })
            target?.scrollIntoView?.({ block: 'center' })
          }}
        />
      ))}
      {engineering && (
        <>
          <Metric
            icon={IconList}
            label={t('overviewLite.requirements')}
            value={requirements}
            target={lang === 'en' ? 'Open document map' : 'Doküman haritasına git'}
            series={series}
            onClick={() => onNavigate('spec-documents', 'view=diagram')}
          />
          <Metric
            icon={IconShield}
            label={t('overviewLite.verification')}
            value={ratio}
            series={series}
            percent
            hint={
              ratio != null
                ? t('overviewLite.verificationHint', {
                    n: number(verified),
                    total: number(requirements),
                  })
                : t('ov50.state.unavailable')
            }
            onClick={() => onNavigate('link-matrix', 'preset=dm')}
          />
        </>
      )}
    </div>
  )
}

function DocumentStatus({ data, documents, totalsAvailable, stages, onNavigate, statusRef }) {
  const { t } = useLang()
  const [expanded, setExpanded] = useState({})
  const groups = new Map(Object.keys(STATUS_DOT).map((status) => [status, []]))
  for (const doc of documents) groups.get(doc.status)?.push(doc)
  const filled = [...groups].filter(([, docs]) => docs.length)
  // Sayısı üstteki kartta duran durum burada yinelenmez.
  const carded = (status) => stages[status] != null
  const empty = [...groups].filter(([status, docs]) => !docs.length && !carded(status))
  const [laneGrid, docGrid] = LANE_GRID[filled.length] || []
  const limit = filled.length > 1 ? 2 : 4
  const total = (docs) => (totalsAvailable ? formatNumber(docs.length) : '—')
  return (
    <section ref={statusRef} tabIndex={-1} className={CARD + ' gx-overview-status ui-focus'}>
      <OverviewExplore
        key={JSON.stringify([data.range?.from, data.range?.to])}
        data={data}
        onNavigate={onNavigate}
        heading={<h2 className={CARD_TITLE}>{t('overviewLite.map')}</h2>}
        action={
          <RollButton
            className={`${CARD_LINK} -mr-2`}
            onClick={() => onNavigate('spec-documents', 'view=diagram')}
          >
            {t('overviewLite.openMap')}
          </RollButton>
        }
      >
        {totalsAvailable &&
          filled.length > 1 &&
          documents.length === data.counts?.documents &&
          filled.reduce((n, [, docs]) => n + docs.length, 0) === documents.length && (
            <div className="gx-status-distribution" aria-hidden="true">
              {filled.map(([status, docs]) => (
                <span
                  key={status}
                  title={t('ov50.relations.' + status) + ' · ' + docs.length}
                  className={status === 'draft' ? 'bg-ui-text-3' : STATUS_DOT[status]}
                  style={{ flex: docs.length }}
                />
              ))}
            </div>
          )}
        {filled.length > 0 && (
          <div className={`ov-columns mt-3 grid gap-y-3 ${laneGrid}`}>
            {filled.map(([status, docs]) => {
              const open = !!expanded[status]
              const label = t(`ov50.relations.${status}`)
              const toggleText = open
                ? t('overviewLite.less')
                : totalsAvailable
                  ? t('overviewLite.more', { n: formatNumber(docs.length - limit) })
                  : t('overviewLite.showMore')
              return (
                <div
                  key={status}
                  className="min-w-0 ui-focus rounded-md"
                  tabIndex={-1}
                  data-status-group={status}
                >
                  <div className="flex min-h-5 items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ui-text-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[status]}`}
                        aria-hidden="true"
                      />
                      {label}
                      {!carded(status) && (
                        <>
                          {' '}
                          <b className="font-semibold tabular-nums text-ui-text">{total(docs)}</b>
                        </>
                      )}
                    </h3>
                    {docs.length > limit && (
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={`${toggleText} ${label}`}
                        className={`${CARD_LINK} -mr-2`}
                        onClick={() =>
                          setExpanded((prev) => ({ ...prev, [status]: !prev[status] }))
                        }
                      >
                        {toggleText}
                      </button>
                    )}
                  </div>
                  <div className={`ov-columns mt-1 grid ${docGrid}`}>
                    {(open ? docs : docs.slice(0, limit)).map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        className="ov-row flex h-8 min-w-0 items-center text-start text-[13px] text-ui-text max-sm:h-10"
                        title={doc.title}
                        onClick={() =>
                          onNavigate('spec-document', `doc=${encodeURIComponent(doc.id)}`)
                        }
                      >
                        <span className="truncate">{doc.title || doc.code}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {empty.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {empty.map(([status, docs]) => (
              <h3
                key={status}
                className="ui-focus rounded-md text-xs text-ui-text-3"
                tabIndex={-1}
                data-status-group={status}
              >
                {t(`ov50.relations.${status}`)} <span className="tabular-nums">{total(docs)}</span>
              </h3>
            ))}
          </div>
        )}
      </OverviewExplore>
    </section>
  )
}

// Süresi geçen gözden geçirme ve kontrol. Satır dokümandaki yanıt bekleyenler bölümünü açar.
function OverdueRows({ rows, all, onToggle, onNavigate }) {
  const { t } = useLang()
  const hidden = rows.length - OVERDUE_ROWS
  return (
    <>
      {(all ? rows : rows.slice(0, OVERDUE_ROWS)).map(
        ({ documentId, code, title, dueAt, waiting, names = [] }) => {
          const days = daysLate(dueAt)
          const who =
            names.length === 0
              ? t('spec.waiting.count', { n: waiting })
              : waiting > names.length
                ? t('spec.waiting.more', { names: names.join(', '), n: waiting - names.length })
                : names.join(', ')
          return (
            <li key={documentId} data-testid="overview-overdue">
              <button
                type="button"
                className={CARD_ROW}
                onClick={() =>
                  onNavigate('spec-document', `doc=${encodeURIComponent(documentId)}&review=people`)
                }
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {[code, title].filter(Boolean).join(' · ')}
                  </span>
                  <span className="block truncate text-xs text-ui-text-2">
                    {who} ·{' '}
                    <span className="font-semibold text-ui-err">
                      {days > 0 ? counted(t, 'ov50.report.days', days) : t('ov50.report.today')}
                    </span>
                  </span>
                </span>
                <IconChevron size={14} className={ROW_ARROW} aria-hidden="true" />
              </button>
            </li>
          )
        },
      )}
      {hidden > 0 && (
        <li>
          <button type="button" className={CARD_ROW} aria-expanded={all} onClick={onToggle}>
            <span className="text-xs font-semibold text-ui-accent-soft-fg">
              {all ? t('overviewLite.less') : t('overviewLite.more', { n: formatNumber(hidden) })}
            </span>
          </button>
        </li>
      )}
    </>
  )
}

// Veri gelene dek aynı kartlar aynı boyda yer tutar, sayfa açılırken hiçbiri kaymaz.
export function OverviewLiteSkeleton({ projectId, label }) {
  const { t } = useLang()
  const engineering = useExpertModule('engineering', projectId)
  const slots = (count) => Array.from({ length: count }, (_, i) => i)
  const bar = <i className="gx-wait" />
  return (
    <div className="ov-section-skeleton" role="status" aria-label={label} aria-busy="true">
      <span className="ov-sr-only">{label}</span>
      <div className="grid gap-[var(--ov-gap)]" aria-hidden="true">
        {['attention'].map((id) => (
          <div key={id} className={CARD}>
            <p className={CARD_TITLE}>{t(`overviewLite.${id}`)}</p>
            <div className={CARD_LIST}>
              {slots(MIN_RECENT).map((i) => (
                <div key={i}>
                  <div className={CARD_ROW}>{bar}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div
        className={`order-first grid grid-cols-2 gap-[var(--ov-gap)] ${engineering ? 'lg:grid-cols-3 2xl:grid-cols-6' : 'lg:grid-cols-4'}`}
        aria-hidden="true"
      >
        {slots(engineering ? 6 : 4).map((i) => (
          <div key={i} className="card flex min-h-12 items-center px-[var(--ov-pad)]">
            {bar}
          </div>
        ))}
      </div>
      <div className={CARD} aria-hidden="true">
        <p className={CARD_TITLE}>{t('overviewLite.map')}</p>
        <div className="mt-3 flex h-5 items-center">{bar}</div>
        <div className="mt-1 h-16 max-sm:h-40" />
        <div className="mt-2 h-4" />
      </div>
      <div className={CARD} aria-hidden="true">
        <p className={CARD_TITLE}>{t('overviewLite.recent')}</p>
        <div className={CARD_ROW}>{bar}</div>
      </div>
    </div>
  )
}

export default function OverviewLite({ data, onNavigate }) {
  const { t } = useLang()
  const statusRef = useRef(null)
  const [allOverdue, setAllOverdue] = useState(false)
  const engineering = useExpertModule('engineering', data.project.id)
  const counts = data.availability?.aggregates === false ? {} : data.counts || {}
  const series = useMemo(() => {
    if (
      data.scope !== 'project' ||
      data.availability?.aggregates === false ||
      !Array.isArray(data.series) ||
      data.series.length < 2
    )
      return []
    return overviewHistory(data, data.range || {}).series.slice(-8)
  }, [data])
  const docs = data.documents || []
  // Durum kartlarının sayısı; doküman listesi eksikse bilinmiyor sayılır.
  const stages = Object.fromEntries(
    ['inReview', 'completed'].map((status) => [
      status,
      isCount(counts.documents) && counts.documents === docs.length
        ? docs.filter((doc) => doc.status === status).length
        : null,
    ]),
  )
  const overdue = data.overdue || []
  // Üst bağlantı ve şüpheli bağlantı sayıları mühendislik ekranlarına aittir.
  const issues = priorityIssues(counts, docs, data.scope).filter(
    ({ key }) => engineering || !['suspectLinks', 'uncovered'].includes(key),
  )
  const open = issues.filter(({ count }) => isCount(count) && count > 0)
  const partial = issues.some(({ count }) => !isCount(count))
  const overdueRows =
    overdue.length > OVERDUE_ROWS
      ? (allOverdue ? overdue.length : OVERDUE_ROWS) + 1
      : overdue.length
  const attention = overdueRows + open.length
  // /overview sıralı, kapsam ve tarih süzgeci uygulanmış doküman etkinliği döndürür.
  const recent = data.activity?.slice(0, Math.max(MIN_RECENT, attention)) || []
  return (
    <div className="grid min-w-0 gap-[var(--ov-gap)]">
      <Metrics
        counts={counts}
        stages={stages}
        statusRef={statusRef}
        projectId={data.project.id}
        onNavigate={onNavigate}
        series={series}
        engineering={engineering}
      />
      <div className="gx-overview-columns grid min-w-0 gap-[var(--ov-gap)]">
        <section className={`${CARD} flex flex-col`} data-blank={!attention || undefined}>
          <h2 className={CARD_TITLE}>{t('overviewLite.attention')}</h2>
          {attention > 0 ? (
            <ul className={CARD_LIST}>
              <OverdueRows
                rows={overdue}
                all={allOverdue}
                onToggle={() => setAllOverdue(!allOverdue)}
                onNavigate={onNavigate}
              />
              {open.map(({ key, count, target }) => {
                // Onay sürecindeki sayı kartta durur; satır yalnız işi açar.
                const shown = key === 'review' && count === stages.inReview ? null : count
                const name = t(`ov50.intro.${key}`)
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className={CARD_ROW}
                      aria-label={shown === null ? name : `${name} ${formatNumber(shown)}`}
                      onClick={() => onNavigate(...target)}
                    >
                      <span className="min-w-0 flex-1">{name}</span>
                      {shown !== null && (
                        <strong className="font-semibold tabular-nums text-ui-warn">
                          {formatNumber(shown)}
                        </strong>
                      )}
                      <IconChevron size={14} className={ROW_ARROW} aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="gx-empty-line">
              {partial ? <IconInfo size={15} /> : <IconCheckCircle size={15} />}
              {t(partial ? 'ov50.intro.partialIssues' : 'ov50.intro.noIssues')}
            </p>
          )}
          {partial && attention > 0 && (
            <p className="mt-4 text-xs text-ui-text-2">{t('ov50.intro.partialIssues')}</p>
          )}
        </section>
        <section className={`${CARD} flex flex-col`} data-blank={!recent.length || undefined}>
          <h2 className={CARD_TITLE}>{t('overviewLite.recent')}</h2>
          {recent.length > 0 ? (
            <ol className={CARD_LIST}>
              {recent.map(({ id, documentId, message, timestamp, action, actorName }) => {
                const key = `audit.action.${action}`
                const name = t(key)
                const label = name === key ? t('ovi.documentActivity') : name
                return (
                  <li key={id}>
                    <button
                      type="button"
                      className={CARD_ROW}
                      onClick={() =>
                        onNavigate('spec-document', `doc=${encodeURIComponent(documentId)}`)
                      }
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{message}</span>
                        <span className="block truncate text-xs text-ui-text-2">
                          {actorName ? `${label} · ${actorName}` : label}
                        </span>
                      </span>
                      <time
                        className="whitespace-nowrap text-xs tabular-nums text-ui-text-2"
                        dateTime={timestamp}
                      >
                        {formatDateTime(timestamp)}
                      </time>
                      <IconChevron size={14} className={ROW_ARROW} aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ol>
          ) : (
            <p className="gx-empty-line">
              <IconHistory size={15} />
              {t('ovi.activityEmpty')}
            </p>
          )}
        </section>
        <DocumentStatus
          key={JSON.stringify([data.project.id, data.scope])}
          data={data}
          documents={docs}
          stages={stages}
          statusRef={statusRef}
          totalsAvailable={isCount(counts.documents)}
          onNavigate={onNavigate}
        />
      </div>
    </div>
  )
}
