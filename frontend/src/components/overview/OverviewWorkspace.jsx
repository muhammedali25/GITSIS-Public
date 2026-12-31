import { Printer } from '../common/ActionScenes.jsx'
import { lazy, Suspense, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { formatTime } from '../../utils/format.js'
import DocumentMapPreview from '../dashboard/DocumentMapPreview.jsx'
import OverviewLite, { OverviewLiteSkeleton } from './OverviewLite.jsx'
import OverviewIntro from './OverviewIntro.jsx'
import OverviewControls from './OverviewControls.jsx'
import OverviewExplore from './OverviewExplore.jsx'
import OverviewReport from './OverviewReport.jsx'
import OverviewWidget from './OverviewWidget.jsx'
import { AnimatedNumber, OverviewSkeleton } from './OverviewMotion.jsx'
import { CARD_LINE, ROW_ARROW } from './overviewClasses.js'
import { useOverview } from './useOverview.js'
import { useSuspectTotal } from '../../hooks/useSuspectTotal.js'
import { useOverviewPreferences } from './useOverviewPreferences.js'
import { exportOverview, prepareOverviewExport } from './exportOverview.js'
import { clearanceDisplay, isValidClearanceLevel } from '../../utils/clearance.js'
import { shortDay } from './overviewCharts.js'
import { IconSliders } from '../common/glyphs.jsx'
import { IconChevron } from '../common/Icons.jsx'
import { Button } from '../ui/Button.jsx'
import { setVisitSlot } from '../visits/visitSlot.js'
import './overview-motion.css'
import './overview-workspace.css'

const OverviewInsights = lazy(() => import('./OverviewInsights.jsx'))
const OverviewRelations = lazy(() => import('./OverviewRelations.jsx'))
const OverviewTraceFocus = lazy(() => import('./OverviewTraceFocus.jsx'))

export const OVERVIEW_WIDGET_IDS = [
  'metrics',
  'map',
  'insights',
  'relations',
  'traceFocus',
  'coverage',
  'traceability',
  'distributions',
  'policy',
  'activity',
]

export function orderedWidgets(prefs, available = OVERVIEW_WIDGET_IDS) {
  const order = [...new Set([...(prefs.order || []), ...available])].filter((id) =>
    available.includes(id),
  )
  return [
    ...order.filter((id) => prefs.pinned?.includes(id)),
    ...order.filter((id) => !prefs.pinned?.includes(id)),
  ]
}

// Başlığı kabuk çizer, sayfanın düğmeleri aynı satırın sağına yerleşir. Sunumda kabuk örtülüdür.
function HeadActions({ inline, children }) {
  const [head, setHead] = useState(null)
  useLayoutEffect(() => setHead(document.querySelector('#main-content > .sx-page-head')), [])
  const actions = (
    <div className="ml-auto flex items-center gap-2" data-ov-export-exclude="">
      {children}
    </div>
  )
  return head && !inline ? createPortal(actions, head) : actions
}

function PersonalMetrics({ data }) {
  const { t } = useLang()
  return (
    <div>
      <dl className="ov-personal-metrics">
        {['documents', 'inReview', 'completed', 'pendingChanges'].map((name) => (
          <div key={name}>
            <dt>{t(`ov50.workspace.metric.${name}`)}</dt>
            <dd>
              {data?.counts?.[name] == null ? '—' : <AnimatedNumber value={data.counts[name]} />}
            </dd>
          </div>
        ))}
      </dl>
      <details className="mt-3 text-sm text-ui-text-2">
        <summary className="ui-focus cursor-pointer">{t('ov50.workspace.metric.explain')}</summary>
        <p className="mt-2">{t('ov50.workspace.metric.definition')}</p>
      </details>
    </div>
  )
}

export default function OverviewWorkspace({
  projectId,
  onNavigate,
  sections,
  Details,
  analysis = false,
}) {
  const { currentUser } = useAuth()
  const { refresh: refreshCollections, lastProjectReadAt } = useApp()
  const { t, lang } = useLang()
  const preferences = useOverviewPreferences(projectId, currentUser?.id, OVERVIEW_WIDGET_IDS)
  const { prefs, setPrefs } = preferences
  const overview = useOverview(projectId, { from: prefs.from, to: prefs.to, scope: prefs.scope })
  // Şüpheli satırı "Şüpheli bağlantılar" listesini açar, sayısı da oradan gelir.
  const suspects = useSuspectTotal(projectId, overview.data)
  const attention =
    overview.data?.counts && suspects !== null
      ? { ...overview.data, counts: { ...overview.data.counts, suspectLinks: suspects } }
      : overview.data
  const ready =
    !overview.loading &&
    !overview.error &&
    overview.data?.project?.id === projectId &&
    overview.data?.scope === prefs.scope
  const root = useRef(null)
  const [exporting, setExporting] = useState(false)
  const [exportState, setExportState] = useState('')
  const [report, setReport] = useState(null)
  const [preview, setPreview] = useState(null)
  const canPreview =
    import.meta.env.VITE_GITSIS_DEMO === 'true' &&
    currentUser?.authProvider === 'demo' &&
    overview.data?.localExample === true
  const [printSeq, nextPrint] = useState(0)
  const [customizing, setCustomizing] = useState(prefs.presentation)
  const settingsId = useId()
  const settingsOpen = customizing || prefs.presentation
  const day = shortDay
  const readAt = lastProjectReadAt || overview.asOf
  const readTime = readAt && Number.isFinite(new Date(readAt).getTime()) ? formatTime(readAt) : null
  const toggle = (key, id) =>
    setPrefs({
      [key]: prefs[key]?.includes(id)
        ? prefs[key].filter((x) => x !== id)
        : [...(prefs[key] || []), id],
    })
  const reorder = (source, target) => {
    const order = orderedWidgets(prefs)
    if (!order.includes(source) || !order.includes(target) || source === target) return
    if (Boolean(prefs.pinned?.includes(source)) !== Boolean(prefs.pinned?.includes(target))) return
    const targetIndex = order.indexOf(target)
    order.splice(order.indexOf(source), 1)
    order.splice(targetIndex, 0, source)
    setPrefs({ order })
  }
  const move = (id, direction) => {
    const order = orderedWidgets(prefs, available)
    const i = order.indexOf(id)
    const next = i + (direction === 'up' || direction === -1 ? -1 : 1)
    if (i >= 0 && next >= 0 && next < order.length) reorder(id, order[next])
  }
  const exportFailure = (error) =>
    setExportState(error?.message === 'OV_EXPORT_MARKING' ? 'marking' : 'error')
  const exportRange = {
    from: prefs.from,
    to: prefs.to,
    scope: prefs.scope,
    actorId: currentUser?.id,
  }
  const doExport = async (format) => {
    if (exporting || !root.current || !ready) return
    setExporting(true)
    setExportState('')
    try {
      const { marking } = await prepareOverviewExport(projectId, `overview-${format}`, exportRange)
      if (!root.current) return
      // Ekrandaki veri çıktıdan önce okundu. İkisinden yüksek olan derece basılır.
      const level = Math.max(marking, overview.data.marking || 0)
      await exportOverview(root.current, {
        format,
        title: overview.data.project?.name || t('page.dashboard.title'),
        from: prefs.from,
        to: prefs.to,
        scope: prefs.scope,
        asOf: overview.asOf,
        marking: t('ep.print.banner', {
          level: clearanceDisplay(level, t).toLocaleUpperCase(lang === 'en' ? 'en-US' : 'tr-TR'),
        }),
      })
      setExportState('done')
    } catch (error) {
      exportFailure(error)
    } finally {
      setExporting(false)
    }
  }
  const openReport = async () => {
    if (exporting || !ready) return
    nextPrint((n) => n + 1)
    setExportState('')
    if (canPreview) {
      // Only the isolated example adapter supplies localExample. No live export
      // endpoint, privilege or marking is changed by this print preview.
      if (!isValidClearanceLevel(overview.data.marking)) return setExportState('marking')
      setPreview((visible) => (visible === overview.data ? null : overview.data))
      return
    }
    setExporting(true)
    try {
      setReport(await prepareOverviewExport(projectId, 'report-pdf', exportRange))
    } catch (error) {
      exportFailure(error)
      setExporting(false)
    }
  }
  const closeReport = (failed) => {
    setReport(null)
    setExporting(false)
    setExportState(failed ? 'error' : '')
  }
  const exportMessage = exportState && {
    error: exportState !== 'done',
    text: t(
      exportState === 'marking'
        ? 'ov50.export.markingFailed'
        : !analysis
          ? 'ov50.report.error'
          : `ov50.workspace.export.${exportState}`,
    ),
  }
  const projectScope = prefs.scope !== 'mine'
  // Öteki kutular ayrıntılı analizdedir. Kayıtlı tercihte kalan adları yok sayılır.
  const options = ['map']
  const detailed = projectScope ? OVERVIEW_WIDGET_IDS : ['metrics', 'map', 'insights', 'relations']
  const available = analysis ? detailed : options.filter((id) => prefs.extras.includes(id))
  const ordered = orderedWidgets(prefs, available)
  const content = {
    relations: overview.data && (
      <>
        <p className="mb-3 text-sm text-ui-text-2">{t('ov50.workspace.relations.purpose')}</p>
        <OverviewRelations data={overview.data} onNavigate={onNavigate} motion={prefs.motion} />
      </>
    ),
    traceFocus: <OverviewTraceFocus projectId={projectId} onNavigate={onNavigate} />,
    metrics: <PersonalMetrics data={overview.data} />,
    map: (
      <DocumentMapPreview
        projectId={projectId}
        onNavigate={onNavigate}
        scope={prefs.scope}
        from={prefs.from}
        to={prefs.to}
        overviewData={overview.data}
      />
    ),
    insights: overview.data && (
      <OverviewInsights
        data={{
          ...overview.data,
          targets: prefs.targets || overview.data.targets,
          targetScope: 'personal-view',
        }}
        from={prefs.from}
        to={prefs.to}
        comparisonDay={prefs.comparisonDay}
        onNavigate={onNavigate}
        motion={prefs.motion}
      />
    ),
  }
  const widgets = (projectSections) => (
    <div className="ov-widget-grid">
      {!analysis && <OverviewLite data={attention} onNavigate={onNavigate} />}
      {ordered.map((id, index) => (
        <OverviewWidget
          key={id}
          id={id}
          index={index}
          canMoveUp={
            index > 0 && prefs.pinned.includes(id) === prefs.pinned.includes(ordered[index - 1])
          }
          canMoveDown={
            index < ordered.length - 1 &&
            prefs.pinned.includes(id) === prefs.pinned.includes(ordered[index + 1])
          }
          title={t(`ov50.workspace.section.${id}`)}
          pinned={prefs.pinned.includes(id)}
          collapsed={prefs.collapsed.includes(id)}
          onPin={() => toggle('pinned', id)}
          onCollapse={() => toggle('collapsed', id)}
          onMove={move}
          onDrop={reorder}
        >
          <Suspense fallback={<p role="status">{t('ov50.workspace.loading')}</p>}>
            {projectSections?.[id] ?? content[id]}
          </Suspense>
        </OverviewWidget>
      ))}
    </div>
  )
  const controls = (
    <OverviewControls
      prefs={prefs}
      onChange={setPrefs}
      views={preferences.views}
      selectedView={preferences.selected}
      viewDirty={preferences.viewDirty}
      onSaveView={preferences.saveView}
      onUpdateView={preferences.updateView}
      onRenameView={preferences.renameView}
      onLoadView={preferences.loadView}
      onDeleteView={preferences.deleteView}
      onReset={preferences.reset}
      onRefresh={() => {
        overview.refresh()
        refreshCollections?.()
      }}
      refreshing={overview.refreshing}
      asOf={overview.asOf}
      onExport={analysis ? doExport : undefined}
      canExport={ready}
      exporting={exporting}
      exportMessage={(analysis && exportMessage) || null}
    >
      {!analysis &&
        options.map((id) => (
          <label key={id} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={prefs.extras.includes(id)}
              onChange={() => toggle('extras', id)}
            />
            {t(`ov50.workspace.section.${id}`)}
          </label>
        ))}
    </OverviewControls>
  )
  return (
    <div
      ref={root}
      role={prefs.presentation ? 'dialog' : undefined}
      aria-modal={prefs.presentation ? 'true' : undefined}
      className="ov-dashboard"
      data-project-id={projectId || ''}
      data-user-id={currentUser?.id || ''}
      data-scope={prefs.scope}
      data-as-of={overview.asOf || ''}
      data-from={prefs.from}
      data-to={prefs.to}
      data-density={prefs.density}
      data-layout={analysis ? 'analysis' : 'overview'}
      data-presentation={prefs.presentation ? 'true' : 'false'}
      data-motion={prefs.motion}
      aria-label={t('ov50.workspace.label')}
    >
      {!analysis && ready && (
        <p className="gx-page-context gx-overview-context">
          {overview.data?.project?.name && <strong>{overview.data.project.name}</strong>}
          <span>{t('ov50.scope.' + prefs.scope)}</span>
          <span>
            {day(prefs.from)} – {day(prefs.to)}
          </span>
          {readTime && (
            <span>
              {lastProjectReadAt
                ? lang === 'en'
                  ? 'Project read'
                  : 'Proje okuması'
                : lang === 'en'
                  ? 'As of'
                  : 'Veri zamanı'}{' '}
              · {readTime}
            </span>
          )}
        </p>
      )}
      {analysis && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">{t('overviewLite.analysis')}</h2>
          <button type="button" className="btn-secondary" onClick={() => onNavigate('dashboard')}>
            {t('overviewLite.return')}
          </button>
        </div>
      )}
      {analysis && ready && (
        <OverviewIntro data={attention} scope={prefs.scope} onNavigate={onNavigate} />
      )}
      {!analysis && (
        <HeadActions inline={prefs.presentation}>
          {!prefs.presentation && (
            <Button
              data-testid="overview-customize"
              data-icon-only=""
              aria-expanded={settingsOpen}
              aria-controls={settingsId}
              title={`${t(`ov50.scope.${prefs.scope}`)} · ${day(prefs.from)} – ${day(prefs.to)}`}
              onClick={() => setCustomizing(!customizing)}
            >
              <IconSliders size={16} aria-hidden="true" />
              <span className="max-sm:sr-only">{t('overviewLite.customize')}</span>
            </Button>
          )}
          <Button
            data-testid="overview-report"
            aria-label={t('ov50.report.action')}
            aria-expanded={canPreview ? preview === overview.data : undefined}
            data-icon-only=""
            title={t('ov50.report.hint')}
            aria-description={t('ov50.report.hint')}
            // Hazırlanırken kapatılmaz: kapanan düğme odağı kaybettirir. İkinci basış zaten yok sayılır.
            disabled={!ready}
            aria-busy={exporting || undefined}
            onClick={openReport}
          >
            <Printer serial={printSeq} />
            <span className="max-sm:sr-only">{t('ov50.report.action')}</span>
          </Button>
        </HeadActions>
      )}
      {!analysis && canPreview && ready && preview === overview.data && (
        <section
          className="card grid gap-3 p-4"
          aria-label={t('ov50.report.action')}
          data-demo-report=""
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">
                {preview.project.name} · {t('ov50.report.kind')}
              </h2>
              <p className="mt-1 text-sm text-ui-text-2">
                {lang === 'en' ? 'Sample project' : 'Örnek proje'} · {t('ov50.report.documents')}{' '}
                {preview.counts.documents}
                {' · '}
                {t('ov50.report.requirements')} {preview.counts.requirements}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                data-demo-print=""
                disabled={exporting}
                onClick={() => {
                  if (exporting) return
                  setExportState('')
                  setExporting(true)
                  setReport(preview)
                }}
              >
                {lang === 'en' ? 'Print / Save as PDF' : 'Yazdır / PDF olarak kaydet'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setPreview(null)}>
                {lang === 'en' ? 'Close' : 'Kapat'}
              </button>
            </div>
          </div>
          <ul className="max-h-56 divide-y divide-ui-line overflow-auto text-sm">
            {preview.documents.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                <span className="text-xs text-ui-text-2">{doc.code}</span>
                <span className="min-w-0 flex-1 break-words">{doc.title}</span>
                <span className="text-xs text-ui-text-2">{t('ov50.report.' + doc.status)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!analysis && exportMessage && (
        <p role={exportMessage.error ? 'alert' : 'status'} className="text-sm text-ui-err">
          {exportMessage.text}
        </p>
      )}
      {analysis ? (
        <details
          open={prefs.presentation || undefined}
          className="ov-controls-disclosure"
          data-ov-export-exclude=""
        >
          <summary className="ui-focus card cursor-pointer px-[var(--ov-pad)] py-3.5 text-[13px] font-medium leading-5">
            {t('ov50.workspace.settings')}
          </summary>
          {controls}
        </details>
      ) : (
        <div id={settingsId} hidden={!settingsOpen} data-testid="overview-settings">
          {controls}
        </div>
      )}
      {(analysis || !projectScope) && (
        <p className="ov-scope-note">
          {t(projectScope ? 'ov50.workspace.liveNote' : 'ov50.workspace.mineNote')}
        </p>
      )}
      {ready && overview.data.availability?.truncated && (
        <p role="status" className="ov-scope-note">
          {t('ov50.workspace.truncated')}
        </p>
      )}
      {overview.error && (
        <div role="alert" className="ov-error">
          <p>{t('ov50.workspace.loadError')}</p>
          <button type="button" onClick={overview.refresh}>
            {t('app.retry')}
          </button>
        </div>
      )}
      {overview.loading &&
        (analysis ? (
          <OverviewSkeleton
            label={t('ov50.workspace.loading')}
            widgets={ordered.map((id) => ({ id, collapsed: prefs.collapsed?.includes(id) }))}
          />
        ) : (
          <OverviewLiteSkeleton projectId={projectId} label={t('ov50.workspace.loading')} />
        ))}
      {overview.refreshing && (
        <p role="status" className="ov-refresh">
          {t('ov50.workspace.refreshing')}
        </p>
      )}
      {!prefs.presentation && <div ref={setVisitSlot} className="empty:hidden" />}
      {ready &&
        (analysis && projectScope && Details ? (
          <Details data={overview.data} onNavigate={onNavigate}>
            {widgets}
          </Details>
        ) : (
          widgets(analysis && projectScope ? sections : null)
        ))}
      {!analysis && ready && (
        <button
          type="button"
          className={`card ${CARD_LINE}`}
          onClick={() => onNavigate('dashboard', 'analysis=1')}
        >
          {t('overviewLite.analysis')}
          <IconChevron size={14} className={ROW_ARROW} aria-hidden="true" />
        </button>
      )}
      {analysis && ready && (
        <OverviewExplore
          key={`${projectId}/${prefs.scope}`}
          data={overview.data}
          onNavigate={onNavigate}
          analysis
        />
      )}
      {report && <OverviewReport data={report} onDone={closeReport} />}
    </div>
  )
}
