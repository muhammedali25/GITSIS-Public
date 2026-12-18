import { lazy, Suspense, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import DocumentMapPreview from '../dashboard/DocumentMapPreview.jsx'
import OverviewLite from './OverviewLite.jsx'
import OverviewIntro from './OverviewIntro.jsx'
import OverviewControls from './OverviewControls.jsx'
import OverviewWidget from './OverviewWidget.jsx'
import { AnimatedNumber, OverviewSkeleton } from './OverviewMotion.jsx'
import { useOverview } from './useOverview.js'
import { useOverviewPreferences } from './useOverviewPreferences.js'
import { exportOverview } from './exportOverview.js'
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
  const { refresh: refreshCollections } = useApp()
  const { t } = useLang()
  const { prefs, setPrefs, views, saveView, loadView, deleteView, reset } = useOverviewPreferences(
    projectId,
    currentUser?.id,
    OVERVIEW_WIDGET_IDS,
  )
  const overview = useOverview(projectId, { from: prefs.from, to: prefs.to, scope: prefs.scope })
  const ready =
    !overview.loading &&
    !overview.error &&
    overview.data?.project?.id === projectId &&
    overview.data?.scope === prefs.scope
  const root = useRef(null)
  const [exporting, setExporting] = useState(false)
  const [exportState, setExportState] = useState('')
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
  const doExport = async (format = 'png') => {
    if (exporting || !root.current || !ready) return
    setExporting(true)
    setExportState('')
    try {
      await exportOverview(root.current, {
        format,
        title: overview.data.project?.name || t('page.dashboard.title'),
        from: prefs.from,
        to: prefs.to,
        scope: prefs.scope,
        asOf: overview.asOf,
      })
      setExportState('done')
    } catch {
      setExportState('error')
    } finally {
      setExporting(false)
    }
  }
  const projectScope = prefs.scope !== 'mine'
  const options = projectScope ? ['map', 'insights', 'traceFocus'] : ['map', 'insights']
  const detailed = projectScope ? OVERVIEW_WIDGET_IDS : ['metrics', 'map', 'insights', 'relations']
  const available = analysis ? detailed : options.filter((id) => prefs.extras.includes(id))
  const ordered = orderedWidgets(prefs, available)
  const content = {
    relations: overview.data && (
      <OverviewRelations data={overview.data} onNavigate={onNavigate} motion={prefs.motion} />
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
      {!analysis && <OverviewLite data={overview.data} onNavigate={onNavigate} />}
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
      {analysis && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t('overviewLite.analysis')}</h2>
          <button type="button" className="btn-secondary" onClick={() => onNavigate('dashboard')}>
            {t('overviewLite.return')}
          </button>
        </div>
      )}
      {analysis && ready && (
        <OverviewIntro data={overview.data} scope={prefs.scope} onNavigate={onNavigate} />
      )}
      <details
        open={prefs.presentation || undefined}
        className="ov-controls-disclosure"
        data-ov-export-exclude=""
      >
        <summary className="ui-focus cursor-pointer rounded-lg border border-ui-line px-3 py-2 text-sm font-semibold">
          {analysis ? t('ov50.workspace.settings') : t('overviewLite.customize')}
          {!analysis && (
            <span className="ml-3 text-xs font-normal text-ui-text-2">
              {t(`ov50.scope.${prefs.scope}`)} · {prefs.from} – {prefs.to}
            </span>
          )}
        </summary>
        {!analysis && (
          <div className="flex flex-wrap items-center gap-3 py-3">
            {options.map((id) => (
              <label key={id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={prefs.extras.includes(id)}
                  onChange={() => toggle('extras', id)}
                />
                {t(`ov50.workspace.section.${id}`)}
              </label>
            ))}
          </div>
        )}
        <OverviewControls
          prefs={prefs}
          onChange={setPrefs}
          views={views}
          onSaveView={saveView}
          onLoadView={loadView}
          onDeleteView={deleteView}
          onReset={reset}
          onRefresh={() => {
            overview.refresh()
            refreshCollections?.()
          }}
          refreshing={overview.refreshing}
          asOf={overview.asOf}
          onExport={ready ? () => doExport('png') : undefined}
          exporting={exporting}
        />
        <button
          type="button"
          className="btn-secondary justify-self-start"
          data-ov-export-exclude=""
          disabled={exporting || !ready}
          onClick={() => doExport('svg')}
        >
          {t('ov50.workspace.export.svg')}
        </button>
      </details>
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
      {overview.loading && (
        <OverviewSkeleton
          label={t('ov50.workspace.loading')}
          widgets={
            analysis
              ? ordered.map((id) => ({
                  id,
                  collapsed: prefs.collapsed?.includes(id),
                }))
              : [
                  { id: 'metrics', columns: 4, minHeight: 100 },
                  { id: 'map', minHeight: 160 },
                ]
          }
        />
      )}
      {overview.refreshing && (
        <p role="status" className="ov-refresh">
          {t('ov50.workspace.refreshing')}
        </p>
      )}
      {exportState && (
        <p role={exportState === 'error' ? 'alert' : 'status'} className="ov-feedback">
          {t(`ov50.workspace.export.${exportState}`)}
        </p>
      )}
      {ready &&
        (analysis && projectScope && Details ? (
          <Details onNavigate={onNavigate}>{widgets}</Details>
        ) : (
          widgets(analysis && projectScope ? sections : null)
        ))}
    </div>
  )
}
