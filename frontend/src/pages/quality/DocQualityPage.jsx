import { Wave } from '../../components/common/ActionScenes.jsx'
import { BAR_ICONS } from '../../components/common/actionIcons.js'
import { IconDoc, IconPlay } from '../../components/common/Icons.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { canExportStructured } from '../../utils/documentOwnership.js'
import { qualityCandidateHref } from '../../components/quality/candidates/qualityCandidateHref.js'
import QualityCandidatePanel from '../../components/quality/candidates/QualityCandidatePanel.jsx'
import DocumentChecks from '../../components/quality/DocumentChecks.jsx'
import { useExpertModule } from '../../hooks/useExpertModules.js'
// ============================================================================
//  DocQualityPage.jsx — Belge kalite raporu (14 §4, §7, §13.2). Sayfa anahtarı: doc-quality (?doc=).
//  Özet (skor, çözümlenmiş / bayat / çözümlenmemiş, açık bulgu, muaf), kural bazında sayılar, baseline'lar
//  boyunca eğilim (SVG), toplu iş (ilerleme yoklaması), Excel, bulgu listesi, TBD listesi ve yakın kopya
//  çiftleri (yan yana görünüm). Çözümleme hiçbir yazmayı engellemez.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useInRouterContext, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  Button,
  EmptyState,
  Select,
  SkeletonRows,
  Tabs,
  tabPanelProps,
} from '../../components/ui/index.js'
import { useSpecDocuments } from '../../components/spec/useSpecResources.js'
import { useShell } from '../../components/shell/ShellContext.jsx'
import Modal from '../../components/common/Modal.jsx'
import RichContent from '../../components/rich/RichContent.jsx'
import SeverityBadge from '../../components/quality/SeverityBadge.jsx'
import AcceptanceBars from '../../components/quality/AcceptanceBars.jsx'
import TrendChart from '../../components/quality/TrendChart.jsx'
import { useQualityJob } from '../../components/quality/useQualityJob.js'
import {
  RULE_IDS,
  SEVERITIES,
  clip,
  formatScore,
  ruleKey,
  scoreTone,
} from '../../components/quality/qualityUtils.js'
import { itemLocation } from '../../components/impact/impactNav.js'
import {
  downloadQualityFindings,
  getDuplicates,
  getQualitySummary,
  getQualityTrend,
  getTbdList,
  listQualityFindings,
} from '../../services/qualityService.js'
import { wordDiff } from '../../components/review/wordDiff.js'
import { plainOfHtml } from '../../utils/richDom.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import { saveBlob } from '../../utils/download.js'
import { errorText } from '../../utils/errors.js'
import { formatPercent } from '../../utils/percent.js'
import { ROWS, TABLE, TAB_STRIP, TD, TH } from '../../components/common/pageClasses.js'
import EnTerm from '../../components/common/EnTerm.jsx'
import ContextActions, { actionTarget } from '../../components/ui/ContextActions.jsx'
import { visibleCodeAction } from '../../components/verification/visibleCodeAction.js'
import { windowTitle } from '../../utils/uiHeading.js'

const PAGE = 50
const NO_FINDINGS = { total: null, findings: [], stale: 0 }
// Liste gelmeden sekmede sayı yazılmaz.
const counted = (label, n) => (n == null ? label : `${label} (${n})`)

function Stat({ id, label, value, tone }) {
  return (
    <div className="min-w-0 text-center" data-testid={`qstat-${id}`}>
      <div
        className={`text-2xl font-semibold tabular-nums ${tone ? `text-ui-${tone}` : 'text-ui-text'}`}
      >
        {value}
      </div>
      <div className="mt-1 truncate text-xs text-ui-text-2" title={label}>
        {label}
      </div>
    </div>
  )
}

function useItemHref(projectId) {
  const app = useApp()
  return useCallback(
    (entityType, id) => {
      const loc = itemLocation({ id, entityType }, app)
      return loc ? `${projectPath(projectId, loc.page)}?${loc.search}` : null
    },
    [app, projectId],
  )
}

function DuplicateCompare({ pair, onClose }) {
  const { t } = useLang()
  const { requirements, testCases } = useApp()
  const find = (id) =>
    requirements.find((r) => r.id === id) || testCases.find((r) => r.id === id) || null
  const a = find(pair.a.id)
  const b = find(pair.b.id)
  const diff = useMemo(
    () => wordDiff(plainOfHtml(a?.description || ''), plainOfHtml(b?.description || '')),
    [a, b],
  )
  return (
    <Modal
      open
      onClose={onClose}
      title={windowTitle(t('qa.dup.compare'))}
      subtitle={`${pair.a.code} ↔ ${pair.b.code} · ${formatPercent(Math.round(pair.similarity * 100))}`}
      maxWidth="max-w-5xl"
    >
      <div className="grid gap-3 md:grid-cols-2" data-testid="dup-compare">
        {[
          [pair.a, a],
          [pair.b, b],
        ].map(([ref, row]) => (
          <section key={ref.id} className="min-w-0 rounded-lg border border-ui-line p-3">
            <h3 className="font-mono text-xs font-bold text-ui-accent-soft-fg">{ref.code}</h3>
            <p className="text-sm font-semibold text-ui-text">{row?.title || '—'}</p>
            <div className="mt-2">
              <RichContent
                html={row?.description || ''}
                plain
                entity={null}
                testId={`dup-body-${ref.id}`}
              />
            </div>
          </section>
        ))}
      </div>
      <h3 className="mb-1 mt-3 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
        {t('qa.dup.diff')}
      </h3>
      <p
        className="whitespace-pre-wrap rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-[13px]"
        data-testid="dup-diff"
      >
        {diff.ops.map((o, i) =>
          o.op === 'eq' ? (
            <span key={i}>{o.text}</span>
          ) : o.op === 'ins' ? (
            <ins key={i} className="bg-ui-ok-bg text-ui-ok no-underline">
              {o.text}
            </ins>
          ) : (
            <del key={i} className="bg-ui-err-bg text-ui-err">
              {o.text}
            </del>
          ),
        )}
      </p>
    </Modal>
  )
}

export default function DocQualityPage() {
  const { projectId } = useApp()
  return projectId ? <ProjectQuality key={projectId} /> : null
}

function ProjectQuality() {
  const app = useApp()
  const { projectId } = app
  const { t, lang } = useLang()
  const shell = useShell()
  const inRouter = useInRouterContext()
  const navigate = inRouter ? useNavigate() : null // eslint-disable-line react-hooks/rules-of-hooks
  const [params, setParams] = useSearchParams()
  const docId = params.get('doc') || ''
  const { documents } = useSpecDocuments(projectId)
  const doc = documents.find((d) => d.id === docId) || null
  const auth = useSafeAuth()
  const canExport = !docId || (doc && canExportStructured(doc, projectId, auth))
  const hrefOf = useItemHref(projectId)
  const candidateHref = useCallback(
    (endpoint) => qualityCandidateHref(projectId, endpoint, app),
    [projectId, app],
  )

  const [summary, setSummary] = useState(null)
  const [trend, setTrend] = useState(null)
  const [findings, setFindings] = useState(NO_FINDINGS)
  const [filters, setFilters] = useState({ ruleId: '', severity: '', status: 'open' })
  const [offset, setOffset] = useState(0)
  const filterFinding = (change) => {
    setFilters((current) => ({ ...current, ...change }))
    setOffset(0)
  }
  const [tbd, setTbd] = useState(null)
  const [dups, setDups] = useState(null)
  const [tab, setTab] = useState('findings')
  const candidatesOn = useExpertModule('consistency', projectId)
  const [force, setForce] = useState(false)
  const [error, setError] = useState('')
  const [pair, setPair] = useState(null)
  const [busyXlsx, setBusyXlsx] = useState(false)

  const scope = docId ? { documentId: docId } : {}

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await getQualitySummary(projectId, docId || undefined))
    } catch (e) {
      setError(errorText(e, t, t('qa.page.error')))
    }
  }, [projectId, docId, t])

  const loadFindings = useCallback(async () => {
    try {
      setFindings(
        await listQualityFindings(projectId, { ...scope, ...filters, offset, limit: PAGE }),
      )
    } catch (e) {
      setError(errorText(e, t, t('qa.page.error')))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, docId, filters, offset, t])

  const loadAll = useCallback(async () => {
    await Promise.all([
      loadSummary(),
      docId ? getQualityTrend(projectId, docId).then(setTrend, () => setTrend(null)) : null,
      getTbdList(projectId, docId || undefined).then(setTbd, () => setTbd(null)),
      getDuplicates(projectId, docId || undefined).then(setDups, () => setDups(null)),
    ])
  }, [projectId, docId, loadSummary])

  const jobApi = useQualityJob(projectId, {
    onDone: (j) => {
      if (j.state === 'failed') setError(j.error?.message || t('qa.job.failed'))
      loadAll()
      loadFindings()
    },
  })

  useEffect(() => {
    loadAll()
  }, [loadAll])
  useEffect(() => {
    loadFindings()
  }, [loadFindings])

  useEffect(() => {
    if (!doc || !shell?.setPageCrumbs) return undefined
    shell.setPageCrumbs([
      {
        label: doc.code,
        title: doc.title,
        mono: true,
        onClick: () =>
          navigate?.(
            `${projectPath(projectId, 'spec-document')}?doc=${encodeURIComponent(doc.id)}`,
          ),
      },
      { label: t('qa.page.crumb') },
    ])
    return () => shell.setPageCrumbs(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, doc?.code, doc?.title])

  const startJob = () =>
    jobApi.start({
      scope: docId ? 'document' : 'project',
      ...(docId ? { documentId: docId } : {}),
      ...(force ? { force: true } : {}),
    })

  const downloadXlsx = async () => {
    setBusyXlsx(true)
    try {
      const f = await downloadQualityFindings(projectId, { ...scope, ...filters }, lang)
      saveBlob(f.blob, f.filename)
    } catch (e) {
      setError(errorText(e, t, t('qa.page.error')))
    } finally {
      setBusyXlsx(false)
    }
  }

  const setDoc = (id) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p)
        if (id) n.set('doc', id)
        else n.delete('doc')
        return n
      },
      { replace: true },
    )

  const openItem = (f) => {
    const href = hrefOf(f.entityType, f.entityId)
    if (href && navigate) navigate(href)
  }

  const byRule = summary?.byRule || {}
  const ruleRows = Object.keys(byRule)
    .filter((k) => byRule[k] > 0)
    .sort((a, b) => byRule[b] - byRule[a])
  const job = jobApi.job

  return (
    <div className="space-y-3" data-testid="doc-quality-page">
      <div className="gx-page-bar">
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('qa.page.title')}</h1>
        <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:order-last max-sm:basis-full">
          <Select
            aria-label={t('qa.page.scope')}
            value={docId}
            onChange={(e) => {
              setOffset(0)
              setDoc(e.target.value)
            }}
            className="min-w-0 sm:max-w-xs"
            data-testid="quality-scope"
          >
            <option value="">{t('qa.page.projectScope')}</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.title}
              </option>
            ))}
          </Select>
          <label className="ml-auto flex min-h-6 shrink-0 cursor-pointer items-center gap-2 text-[13px] text-ui-text-2">
            <input
              type="checkbox"
              checked={force}
              onChange={(e) => setForce(e.target.checked)}
              data-testid="quality-force"
            />
            {t('qa.job.force')}
          </label>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="soft"
            onClick={startJob}
            loading={jobApi.running}
            data-testid="quality-run"
            data-icon-only=""
          >
            <BAR_ICONS.run size={16} />
            {/* Telefonda başlık, iş ve Excel aynı satıra sığsın diye yazı simgeye iner. */}
            <span className="sm:hidden" aria-hidden="true">
              <IconPlay size={16} />
            </span>
            <span className="max-sm:sr-only">{t('qa.job.run')}</span>
          </Button>
          {canExport && (
            <Button
              className="!h-[--ui-h-bar]"
              onClick={downloadXlsx}
              loading={busyXlsx}
              data-testid="quality-xlsx"
            >
              {t('qa.page.xlsx')}
            </Button>
          )}
        </div>
      </div>

      {job && (
        <section
          aria-label={t('qa.job.title')}
          data-testid="quality-job"
          data-state={job.state}
          className="card px-4 py-3"
        >
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {Number.isFinite(jobApi.percent) && (
              <Wave size={36} percent={job.state === 'done' ? 100 : jobApi.percent} />
            )}
            <span className="font-semibold">{t(`qa.job.state.${job.state}`)}</span>
            <span className="tabular-nums text-ui-text-2">
              {job.done}/{job.total}
            </span>
            {job.duplicatePairs > 0 && (
              <span className="text-ui-text-3">{t('qa.job.pairs', { n: job.duplicatePairs })}</span>
            )}
            {job.state === 'done' && job.stats && (
              <span className="text-ui-text-3">
                {t('qa.job.stats', {
                  a: job.stats.analyzed,
                  s: job.stats.skipped,
                  ms: job.stats.ms,
                })}
              </span>
            )}
            <span className="flex-1" />
            {jobApi.running && (
              <Button size="sm" onClick={jobApi.cancel} data-testid="quality-cancel">
                {t('qa.job.cancel')}
              </Button>
            )}
          </div>
          <div
            className="mt-1.5 h-2 overflow-hidden rounded-full bg-ui-surface-3"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={job.state === 'done' ? 100 : jobApi.percent}
            aria-label={t('qa.job.title')}
          >
            <div
              className={`h-full ${job.state === 'failed' ? 'bg-ui-err' : 'bg-ui-accent'}`}
              style={{ width: `${job.state === 'done' ? 100 : jobApi.percent}%` }}
            />
          </div>
        </section>
      )}
      {jobApi.error && jobApi.error.code === 'QUALITY_JOB_RUNNING' && (
        <p role="status" className="text-[13px] text-ui-warn" data-testid="quality-job-running">
          {t('p6.err.QUALITY_JOB_RUNNING')}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err">
          {error}
        </p>
      )}

      {doc &&
        !doc.commentOnly &&
        !doc.cloudUrl &&
        !doc.euroOfficeHash &&
        doc.euroOfficeFormat !== 'xlsx' && (
          <DocumentChecks
            projectId={projectId}
            documentId={doc.id}
            refreshKey={job?.state}
            onJump={(node) => navigate?.(specDocumentPath(projectId, doc.id, { node }))}
          />
        )}
      {summary && (
        <>
          <div
            className="card grid grid-cols-2 gap-3 px-4 py-3 sm:grid-cols-4 lg:grid-cols-8"
            data-testid="quality-summary"
          >
            <Stat
              id="score"
              label={t('qa.sum.score')}
              value={formatScore(summary.score)}
              tone={scoreTone(summary.score) === 'neutral' ? '' : scoreTone(summary.score)}
            />
            <Stat id="items" label={t('qa.sum.items')} value={summary.items} />
            <Stat id="analyzed" label={t('qa.sum.analyzed')} value={summary.analyzed} />
            <Stat id="stale" label={t('qa.sum.stale')} value={summary.stale} />
            <Stat id="notAnalyzed" label={t('qa.sum.notAnalyzed')} value={summary.notAnalyzed} />
            <Stat id="open" label={t('qa.sum.open')} value={summary.openFindings} />
            <Stat
              id="blocking"
              label={t('qa.sum.blocking')}
              value={summary.openBlocking}
              tone={summary.openBlocking ? 'err' : ''}
            />
            <Stat id="waived" label={t('qa.sum.waived')} value={summary.waived} />
          </div>
          {(summary.stale > 0 || summary.notAnalyzed > 0) && (
            <p className="px-4 text-[13px] text-ui-text-2" data-testid="quality-stale-note">
              {t('qa.sum.staleNote', { s: summary.stale, n: summary.notAnalyzed })}
            </p>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            <section className="card flex flex-col p-4" aria-label={t('qa.sum.byRule')}>
              <h2 className="text-sm font-bold text-ui-text">{t('qa.sum.byRule')}</h2>
              <div className="mb-2 mt-1 flex flex-wrap gap-x-3 text-xs text-ui-text-2">
                {SEVERITIES.map((s) => (
                  <span key={s}>
                    {t(`qa.sev.${s}`)}{' '}
                    <span className="tabular-nums" data-testid={`bysev-${s}`}>
                      {summary.bySeverity?.[s] || 0}
                    </span>
                  </span>
                ))}
              </div>
              {ruleRows.length === 0 ? (
                <p className="text-[13px] text-ui-text-2">{t('qa.sum.noFindings')}</p>
              ) : (
                <table className="w-full text-[13px]" data-testid="quality-by-rule">
                  <tbody>
                    {ruleRows.map((id) => (
                      <tr key={id} className="border-t border-ui-line first:border-0">
                        <td className="py-1">
                          <button
                            type="button"
                            className="ui-focus flex min-h-6 w-full items-center gap-3 text-left hover:underline"
                            onClick={() => {
                              setFilters((f) => ({ ...f, ruleId: id }))
                              setOffset(0)
                              setTab('findings')
                            }}
                            data-testid={`rule-filter-${id}`}
                          >
                            <span className="w-32 shrink-0 font-mono text-xs text-ui-text-2">
                              {id}
                            </span>
                            {t(ruleKey(id)) === ruleKey(id) ? '' : t(ruleKey(id))}
                          </button>
                        </td>
                        <td className="py-1 text-right tabular-nums">{byRule[id]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section className="card flex flex-col p-4" aria-label={t('qa.trend.title')}>
              <h2 className="text-sm font-bold text-ui-text">
                <EnTerm text={t('qa.trend.title')} />
              </h2>
              {docId ? (
                <TrendChart points={trend?.points} current={trend?.current} />
              ) : (
                <div className="grid flex-1 place-items-center">
                  <EmptyState icon={<IconDoc size={32} />} title={t('qa.trend.needDoc')} />
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <Tabs
        className={TAB_STRIP}
        idPrefix="qual"
        ariaLabel={t('qa.page.tabs')}
        value={tab}
        onChange={setTab}
        testIdPrefix="qtab-"
        tabs={[
          { key: 'findings', label: counted(t('qa.tab.findings'), findings.total) },
          { key: 'tbd', label: counted(t('qa.tab.tbd'), tbd?.total) },
          { key: 'dups', label: counted(t('qa.tab.dups'), dups?.total) },
          // Tutarlılık adayları uzman modüldür (varsayılan kapalı).
          ...(candidatesOn
            ? [
                { key: 'contradiction', label: t('qa.candidates.contradictions') },
                { key: 'gap', label: t('qa.candidates.gaps') },
              ]
            : []),
        ]}
      />
      <div {...tabPanelProps('qual', tab)} className="outline-none">
        {candidatesOn && ['contradiction', 'gap'].includes(tab) && (
          <QualityCandidatePanel
            projectId={projectId}
            documentId={docId || null}
            family={tab}
            hrefOf={candidateHref}
          />
        )}
        {tab === 'findings' && (
          <div className="card overflow-hidden" data-testid="quality-findings-tab">
            <div className="flex min-h-11 flex-wrap items-center gap-2 border-b border-ui-line px-4 py-1.5">
              <Select
                aria-label={t('qa.filter.rule')}
                value={filters.ruleId}
                onChange={(e) => {
                  setOffset(0)
                  setFilters((f) => ({ ...f, ruleId: e.target.value }))
                }}
                className="!w-auto"
                data-testid="qfilter-rule"
              >
                <option value="">{t('qa.filter.allRules')}</option>
                {RULE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {id}
                    {id === 'QA-TEST-CRITERIA' && ` · ${t(ruleKey(id))}`}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={t('qa.filter.severity')}
                value={filters.severity}
                onChange={(e) => {
                  setOffset(0)
                  setFilters((f) => ({ ...f, severity: e.target.value }))
                }}
                className="!w-auto"
                data-testid="qfilter-severity"
              >
                <option value="">{t('qa.filter.allSeverities')}</option>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {t(`qa.sev.${s}`)}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={t('qa.filter.status')}
                value={filters.status}
                onChange={(e) => {
                  setOffset(0)
                  setFilters((f) => ({ ...f, status: e.target.value }))
                }}
                className="!w-auto"
                data-testid="qfilter-status"
              >
                {['open', 'waived', 'all'].map((s) => (
                  <option key={s} value={s}>
                    {t(`qa.filter.status.${s}`)}
                  </option>
                ))}
              </Select>
              {findings.stale > 0 && (
                <span className="ml-auto text-[13px] text-ui-warn" data-testid="quality-list-stale">
                  {t('qa.list.stale', { n: findings.stale })}
                </span>
              )}
            </div>
            {findings.total == null ? (
              !error && <SkeletonRows label={t('app.loading')} />
            ) : findings.findings.length === 0 ? (
              <EmptyState icon={<IconDoc size={32} />} title={t('qa.list.empty')} />
            ) : (
              <div className="relative overflow-x-auto">
                <table className={TABLE} data-testid="quality-findings-table">
                  <thead className="border-b border-ui-line text-xs">
                    <tr className="h-9">
                      <th scope="col" className={TH}>
                        {t('qa.col.item')}
                      </th>
                      <th scope="col" className={TH}>
                        {t('qa.col.severity')}
                      </th>
                      <th scope="col" className={TH}>
                        {t('qa.col.rule')}
                      </th>
                      <th scope="col" className={TH}>
                        {t('qa.col.message')}
                      </th>
                      <th scope="col" className={TH}>
                        {t('qa.col.excerpt')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ui-line">
                    {findings.findings.map((f, i) => (
                      <tr
                        key={f.id}
                        {...actionTarget}
                        data-testid="quality-row"
                        data-waived={f.waived ? 'true' : 'false'}
                      >
                        <td className={TD}>
                          <button
                            type="button"
                            onClick={() => openItem(f)}
                            className="ui-focus whitespace-nowrap font-mono text-xs leading-5 text-ui-accent-soft-fg hover:underline"
                            data-testid="quality-open-item"
                          >
                            {f.code}
                          </button>
                          <div className="max-w-[16rem] truncate text-xs">{f.title}</div>
                        </td>
                        <td className={TD}>
                          <SeverityBadge severity={f.severity} />
                        </td>
                        <td className={`whitespace-nowrap font-mono text-xs ${TD}`}>{f.ruleId}</td>
                        <td className={`text-ui-text ${TD}`}>
                          {f.messages?.[lang] ?? f.message}
                          {f.ruleId === 'QA-TEST-CRITERIA' && (
                            <AcceptanceBars finding={f} lang={lang} animate={i < 3} />
                          )}
                        </td>
                        <td className={TD}>
                          <div className="flex items-start gap-2">
                            <code className="min-w-0 flex-1 text-xs leading-5">
                              {clip(f.excerpt, 40)}
                            </code>
                            {f.waived && (
                              <span className="text-xs leading-5 text-ui-ok">
                                {t('qa.finding.waived')}
                              </span>
                            )}
                            <span className="-my-1.5 -mr-[9px]">
                              <ContextActions
                                label={[f.code, f.ruleId].filter(Boolean).join(' · ')}
                                items={[
                                  navigate &&
                                    hrefOf(f.entityType, f.entityId) && {
                                      key: 'open',
                                      label: lang === 'en' ? 'Open item' : 'Kaydı aç',
                                      onSelect: () => openItem(f),
                                    },
                                  f.ruleId && {
                                    key: 'rule',
                                    label: lang === 'en' ? 'Filter by rule' : 'Kurala göre süz',
                                    onSelect: () => filterFinding({ ruleId: f.ruleId }),
                                  },
                                  f.severity && {
                                    key: 'severity',
                                    label:
                                      lang === 'en'
                                        ? 'Filter by severity'
                                        : 'Önem derecesine göre süz',
                                    onSelect: () => filterFinding({ severity: f.severity }),
                                  },
                                  !doc?.commentOnly &&
                                    visibleCodeAction(
                                      f.ruleId,
                                      lang,
                                      lang === 'en' ? 'Copy Rule Code' : 'Kural Kodunu Kopyala',
                                    ),
                                ]}
                              />
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {findings.total > PAGE && (
              <div className="flex items-center gap-3 border-t border-ui-line px-4 py-1.5 text-[13px] text-ui-text-2">
                <Button
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE))}
                  data-testid="qpage-prev"
                >
                  {t('qa.list.prev')}
                </Button>
                <span className="tabular-nums">
                  {offset + 1}–{Math.min(offset + PAGE, findings.total)} / {findings.total}
                </span>
                <Button
                  disabled={offset + PAGE >= findings.total}
                  onClick={() => setOffset(offset + PAGE)}
                  data-testid="qpage-next"
                >
                  {t('qa.list.next')}
                </Button>
              </div>
            )}
          </div>
        )}
        {tab === 'tbd' && (
          <div className="card overflow-hidden" data-testid="quality-tbd-tab">
            {!tbd || tbd.items.length === 0 ? (
              tbd && <EmptyState icon={<IconDoc size={32} />} title={t('qa.tbd.empty')} />
            ) : (
              <ul className={ROWS}>
                {tbd.items.map((it) => (
                  <li
                    key={`${it.entityType}-${it.entityId}`}
                    className="flex min-h-11 flex-wrap items-center gap-x-3 px-4 py-1.5 text-[13px]"
                    data-testid="tbd-row"
                  >
                    <button
                      type="button"
                      onClick={() => openItem(it)}
                      className="ui-focus font-mono text-xs text-ui-accent-soft-fg hover:underline"
                    >
                      {it.code}
                    </button>
                    <span className="min-w-0 flex-1 truncate">{it.title}</span>
                    {it.tokens.map((tk, i) => (
                      <code
                        key={i}
                        className={`text-xs ${tk.waived ? 'text-ui-text-2' : 'text-ui-warn'}`}
                      >
                        {tk.text}
                      </code>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {tab === 'dups' && (
          <div className="card overflow-hidden" data-testid="quality-dups-tab">
            {!dups || dups.pairs.length === 0 ? (
              dups && <EmptyState icon={<IconDoc size={32} />} title={t('qa.dup.empty')} />
            ) : (
              <ul className={ROWS}>
                {dups.pairs.map((p) => (
                  <li
                    key={`${p.a.id}-${p.b.id}`}
                    {...actionTarget}
                    className="flex min-h-11 flex-wrap items-center gap-x-3 px-4 py-1.5 text-[13px]"
                    data-testid="dup-row"
                  >
                    <span className="font-mono text-xs">{p.a.code}</span>
                    <span aria-hidden="true">↔</span>
                    <span className="font-mono text-xs">{p.b.code}</span>
                    <span className="tabular-nums text-ui-text-2">
                      {formatPercent(Math.round(p.similarity * 100))}
                    </span>
                    {p.waived && (
                      <span className="text-xs text-ui-ok">{t('qa.finding.waived')}</span>
                    )}
                    <span className="flex-1" />
                    <Button
                      variant="ghost"
                      onClick={() => setPair(p)}
                      data-testid="dup-compare-open"
                    >
                      {t('qa.dup.compare')}
                    </Button>
                    <ContextActions
                      label={p.a.code + ' ↔ ' + p.b.code}
                      items={[
                        { key: 'compare', label: t('qa.dup.compare'), onSelect: () => setPair(p) },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {pair && <DuplicateCompare pair={pair} onClose={() => setPair(null)} />}
    </div>
  )
}
