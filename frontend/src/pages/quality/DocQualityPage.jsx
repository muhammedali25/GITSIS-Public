import { qualityCandidateHref } from '../../components/quality/candidates/qualityCandidateHref.js'
import QualityCandidatePanel from '../../components/quality/candidates/QualityCandidatePanel.jsx'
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
  Badge,
  Button,
  EmptyState,
  Select,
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
import { projectPath } from '../../utils/routes.js'
import { saveBlob } from '../../utils/download.js'
import { errorText } from '../../utils/errors.js'
import { formatPercent } from '../../utils/percent.js'
import EnTerm from '../../components/common/EnTerm.jsx'
import ContextActions, { actionTarget } from '../../components/ui/ContextActions.jsx'
import { visibleCodeAction } from '../../components/verification/visibleCodeAction.js'

const PAGE = 50

function Stat({ id, label, value, tone }) {
  return (
    <div
      className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2"
      data-testid={`qstat-${id}`}
    >
      <div className="text-[11px] font-bold uppercase tracking-wide text-ui-text-3">{label}</div>
      <div
        className={`text-xl font-bold tabular-nums ${tone ? `text-ui-${tone}` : 'text-ui-text'}`}
      >
        {value}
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
      title={t('qa.dup.compare')}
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
  const hrefOf = useItemHref(projectId)
  const candidateHref = useCallback(
    (endpoint) => qualityCandidateHref(projectId, endpoint, app),
    [projectId, app],
  )

  const [summary, setSummary] = useState(null)
  const [trend, setTrend] = useState(null)
  const [findings, setFindings] = useState({ total: 0, findings: [], stale: 0 })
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
    <div className="mx-auto max-w-6xl space-y-4 p-4" data-testid="doc-quality-page">
      <div className="gx-page-bar">
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('qa.page.title')}</h1>
        <p className="min-w-0 max-w-xs truncate text-[13px] text-ui-text-3">
          {doc ? `${doc.code} — ${doc.title}` : t('qa.page.projectScope')}
        </p>
        <Select
          aria-label={t('qa.page.scope')}
          value={docId}
          onChange={(e) => {
            setOffset(0)
            setDoc(e.target.value)
          }}
          className="!w-auto min-w-0 max-w-full sm:max-w-xs"
          data-testid="quality-scope"
        >
          <option value="">{t('qa.page.projectScope')}</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.code} — {d.title}
            </option>
          ))}
        </Select>
        <span className="flex-1" />
        <label className="flex items-center gap-1.5 text-xs text-ui-text-2">
          <input
            type="checkbox"
            checked={force}
            onChange={(e) => setForce(e.target.checked)}
            data-testid="quality-force"
          />
          {t('qa.job.force')}
        </label>
        <Button
          variant="primary"
          onClick={startJob}
          loading={jobApi.running}
          data-testid="quality-run"
        >
          {t('qa.job.run')}
        </Button>
        <Button onClick={downloadXlsx} loading={busyXlsx} data-testid="quality-xlsx">
          {t('qa.page.xlsx')}
        </Button>
      </div>

      {job && (
        <section
          aria-label={t('qa.job.title')}
          data-testid="quality-job"
          data-state={job.state}
          className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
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

      {summary && (
        <>
          <div
            className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8"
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
            <p className="text-xs text-ui-text-3" data-testid="quality-stale-note">
              {t('qa.sum.staleNote', { s: summary.stale, n: summary.notAnalyzed })}
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <section
              className="rounded-lg border border-ui-line bg-ui-surface p-3"
              aria-label={t('qa.sum.byRule')}
            >
              <h2 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                {t('qa.sum.byRule')}
              </h2>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {SEVERITIES.map((s) => (
                  <span key={s} className="flex items-center gap-1 text-xs">
                    <SeverityBadge severity={s} />
                    <span className="tabular-nums" data-testid={`bysev-${s}`}>
                      {summary.bySeverity?.[s] || 0}
                    </span>
                  </span>
                ))}
              </div>
              {ruleRows.length === 0 ? (
                <p className="text-[13px] text-ui-text-3">{t('qa.sum.noFindings')}</p>
              ) : (
                <table className="w-full text-[13px]" data-testid="quality-by-rule">
                  <tbody>
                    {ruleRows.map((id) => (
                      <tr key={id} className="border-t border-ui-line first:border-0">
                        <td className="py-1">
                          <button
                            type="button"
                            className="ui-focus text-left hover:underline"
                            onClick={() => {
                              setFilters((f) => ({ ...f, ruleId: id }))
                              setOffset(0)
                              setTab('findings')
                            }}
                            data-testid={`rule-filter-${id}`}
                          >
                            <span className="font-mono text-[11px] font-bold text-ui-text-3">
                              {id}
                            </span>{' '}
                            {t(ruleKey(id)) === ruleKey(id) ? '' : t(ruleKey(id))}
                          </button>
                        </td>
                        <td className="py-1 text-right font-bold tabular-nums">{byRule[id]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section
              className="rounded-lg border border-ui-line bg-ui-surface p-3"
              aria-label={t('qa.trend.title')}
            >
              <h2 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                <EnTerm text={t('qa.trend.title')} />
              </h2>
              {docId ? (
                <TrendChart points={trend?.points} current={trend?.current} />
              ) : (
                <p className="text-[13px] text-ui-text-3">{t('qa.trend.needDoc')}</p>
              )}
            </section>
          </div>
        </>
      )}

      <Tabs
        className="max-w-full overflow-x-auto"
        idPrefix="qual"
        ariaLabel={t('qa.page.tabs')}
        value={tab}
        onChange={setTab}
        testIdPrefix="qtab-"
        tabs={[
          { key: 'findings', label: `${t('qa.tab.findings')} (${findings.total})` },
          { key: 'tbd', label: `${t('qa.tab.tbd')} (${tbd?.total ?? 0})` },
          { key: 'dups', label: `${t('qa.tab.dups')} (${dups?.total ?? 0})` },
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
          <div className="space-y-2" data-testid="quality-findings-tab">
            <div className="flex flex-wrap items-center gap-2">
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
                <Badge tone="warn" glyph="!" data-testid="quality-list-stale">
                  {t('qa.list.stale', { n: findings.stale })}
                </Badge>
              )}
            </div>
            {findings.findings.length === 0 ? (
              <EmptyState title={t('qa.list.empty')} />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-ui-line bg-ui-surface">
                <table className="w-full text-[13px]" data-testid="quality-findings-table">
                  <thead className="bg-ui-surface-2 text-xs text-ui-text-2">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left">
                        {t('qa.col.item')}
                      </th>
                      <th scope="col" className="px-3 py-2 text-left">
                        {t('qa.col.severity')}
                      </th>
                      <th scope="col" className="px-3 py-2 text-left">
                        {t('qa.col.rule')}
                      </th>
                      <th scope="col" className="px-3 py-2 text-left">
                        {t('qa.col.message')}
                      </th>
                      <th scope="col" className="px-3 py-2 text-left">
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
                        <td className="px-3 py-1.5">
                          <button
                            type="button"
                            onClick={() => openItem(f)}
                            className="whitespace-nowrap ui-focus font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
                            data-testid="quality-open-item"
                          >
                            {f.code}
                          </button>
                          <div className="max-w-[16rem] truncate text-xs text-ui-text-3">
                            {f.title}
                          </div>
                        </td>
                        <td className="px-3 py-1.5">
                          <SeverityBadge severity={f.severity} />
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-ui-text-2">
                          {f.ruleId}
                        </td>
                        <td className="px-3 py-1.5 text-ui-text">
                          {f.messages?.[lang] ?? f.message}
                          {f.ruleId === 'QA-TEST-CRITERIA' && (
                            <AcceptanceBars finding={f} lang={lang} animate={i < 3} />
                          )}
                        </td>
                        <td className="px-3 py-1.5">
                          <code className="rounded bg-ui-surface-3 px-1 text-xs">
                            {clip(f.excerpt, 40)}
                          </code>
                          {f.waived && (
                            <span className="ml-1 text-[11px] font-semibold text-ui-ok">
                              {t('qa.finding.waived')}
                            </span>
                          )}
                          <ContextActions
                            label={[f.code, f.ruleId].filter(Boolean).join(' · ')}
                            items={[
                              navigate &&
                                hrefOf(f.entityType, f.entityId) && {
                                  key: 'open',
                                  label: lang === 'en' ? 'Open Item' : 'Kaydı Aç',
                                  onSelect: () => openItem(f),
                                },
                              f.ruleId && {
                                key: 'rule',
                                label: lang === 'en' ? 'Filter by Rule' : 'Kurala Göre Süz',
                                onSelect: () => filterFinding({ ruleId: f.ruleId }),
                              },
                              f.severity && {
                                key: 'severity',
                                label:
                                  lang === 'en' ? 'Filter by Severity' : 'Önem Derecesine Göre Süz',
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
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {findings.total > PAGE && (
              <div className="flex items-center gap-2 text-xs text-ui-text-2">
                <Button
                  size="sm"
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
                  size="sm"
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
          <div data-testid="quality-tbd-tab">
            {!tbd || tbd.items.length === 0 ? (
              <EmptyState title={t('qa.tbd.empty')} />
            ) : (
              <ul className="divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface">
                {tbd.items.map((it) => (
                  <li
                    key={`${it.entityType}-${it.entityId}`}
                    className="flex flex-wrap items-baseline gap-2 px-3 py-1.5 text-[13px]"
                    data-testid="tbd-row"
                  >
                    <button
                      type="button"
                      onClick={() => openItem(it)}
                      className="ui-focus font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
                    >
                      {it.code}
                    </button>
                    <span className="min-w-0 flex-1 truncate">{it.title}</span>
                    {it.tokens.map((tk, i) => (
                      <code
                        key={i}
                        className={`rounded px-1 text-xs ${tk.waived ? 'bg-ui-ok-bg text-ui-ok' : 'bg-ui-warn-bg text-ui-warn'}`}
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
          <div data-testid="quality-dups-tab">
            {!dups || dups.pairs.length === 0 ? (
              <EmptyState title={t('qa.dup.empty')} />
            ) : (
              <ul className="divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface">
                {dups.pairs.map((p) => (
                  <li
                    key={`${p.a.id}-${p.b.id}`}
                    {...actionTarget}
                    className="flex flex-wrap items-center gap-3 px-3 py-1.5 text-[13px]"
                    data-testid="dup-row"
                  >
                    <span className="font-mono text-xs font-bold">{p.a.code}</span>
                    <span aria-hidden="true">↔</span>
                    <span className="font-mono text-xs font-bold">{p.b.code}</span>
                    <Badge tone={p.similarity >= 0.95 ? 'err' : 'warn'}>
                      {formatPercent(Math.round(p.similarity * 100))}
                    </Badge>
                    {p.waived && (
                      <span className="text-[11px] font-semibold text-ui-ok">
                        {t('qa.finding.waived')}
                      </span>
                    )}
                    <span className="flex-1" />
                    <Button size="sm" onClick={() => setPair(p)} data-testid="dup-compare-open">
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
