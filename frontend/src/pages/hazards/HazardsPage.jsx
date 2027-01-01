import Mark from '../../components/common/Mark.jsx'
import { BAR_ICONS } from '../../components/common/actionIcons.js'
import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  HazardsPage.jsx — "Tehlike kütüğü" (Adım 10, 17 §12): kütük tablosu + süzgeçler + tehlike paneli, risk
//  matrisi raporu ve kapsama raporu (üç görünüm, `?view=`). `?hazard=<id>` (ya da bildirim bağlantısındaki
//  `?hazardId=`) paneli açar. Modül kapalıyken "modül kapalı — ayarlardan açın" boş durumu görünür (veri
//  silinmez; yeniden açınca aynı kayıtlar gelir). Yeni tehlike yalnız `permissions.canManage` ile; güvenlik
//  sınırı sunucudadır. Yalnız taslak silinir; silinen tehlike "Geri al" ile hemen geri alınabilir.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { useLang } from '../../context/LanguageContext.jsx'
import useHazardModule from '../../hooks/useHazardModule.js'
import {
  Badge,
  Button,
  EmptyState,
  SearchInput,
  Select,
  SkeletonRows,
  Tabs,
  tabPanelProps,
} from '../../components/ui/index.js'
import Menu from '../../components/ui/Menu.jsx'
import HazardLogTable from '../../components/hazards/HazardLogTable.jsx'
import HazardPanel from '../../components/hazards/HazardPanel.jsx'
import HazardCreateDialog from '../../components/hazards/HazardCreateDialog.jsx'
import MatrixReport from '../../components/hazards/MatrixReport.jsx'
import CoverageReport from '../../components/hazards/CoverageReport.jsx'
import HazardTrash from '../../components/hazards/HazardTrash.jsx'
import HazardFmea from '../../components/hazards/HazardFmea.jsx'
import useHazardActionScope from '../../components/hazards/useHazardActionScope.js'
import { hazardErrorText } from '../../components/hazards/hazardErrors.js'
import { itemLocation } from '../../components/impact/impactNav.js'
import * as hs from '../../services/hazardService.js'
import { classLabel, filterByCell, logQuery, safetyLevelLabel } from '../../utils/hazardUtils.js'
import { saveBlob } from '../../utils/download.js'
import { emitApiError } from '../../utils/notify.js'
import OutcomeIcon from '../../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../../components/ui/useOutcomeSignal.js'

const VIEWS = ['log', 'matrix', 'coverage', 'fmea']
const DEFAULT_FILTERS = {
  status: 'open',
  riskClass: '',
  residualRiskClass: '',
  ownerId: '',
  safetyLevel: '',
  q: '',
  unverified: false,
}

function Filter({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-ui-text-2">{label}</span>
      {children}
    </label>
  )
}

function ProjectHazards({ onNavigate, actorId }) {
  const { t, lang } = useLang()
  const app = useApp()
  const { can, isProjectLead } = useAuth()
  const { projectId, assignees } = app
  const mod = useHazardModule()
  const { reload } = mod
  const [params, setParams] = useSearchParams()
  const canManage = mod.canManage && (isProjectLead || can('manage_hazards'))
  const views = canManage ? [...VIEWS, 'trash'] : VIEWS
  const view = views.includes(params.get('view')) ? params.get('view') : 'log'
  const selected = params.get('hazard') || params.get('hazardId') || ''
  const cell = params.get('cell') || '' // kind:severity|probability
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const [createOpen, setCreateOpen] = useState(false)
  const [undo, setUndo] = useState(null)
  const [exporting, setExporting] = useState('')
  const [tick, setTick] = useState(0)
  const listRequest = useRef(null)
  const actionScope = useHazardActionScope(actorId, projectId)

  useEffect(() => () => listRequest.current?.abort(), [])

  useEffect(() => {
    reload()
  }, [reload])

  const enabled = mod.enabled
  const settings = mod.settings
  const query = useMemo(() => logQuery(filters), [filters])

  const load = useCallback(async () => {
    listRequest.current?.abort()
    if (!enabled) return
    const controller = new AbortController()
    listRequest.current = controller
    try {
      const r = await hs.listHazards(projectId, query, {
        signal: controller.signal,
        expectedActorId: actorId,
      })
      if (!controller.signal.aborted) setState({ loading: false, error: '', rows: r?.data || [] })
    } catch (err) {
      if (!controller.signal.aborted)
        setState({ loading: false, error: hazardErrorText(err, t, t('hz.loadError')), rows: [] })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, query, enabled, actorId])
  useEffect(() => {
    load()
  }, [load])

  const setParam = (patch) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    p.delete('hazardId')
    setParams(p)
  }
  const openHazard = (id) => setParam({ hazard: id, view: view === 'log' ? '' : view })
  const closeHazard = () => setParam({ hazard: '' })
  const changed = async () => {
    setTick((n) => n + 1)
    await load()
  }

  const cellFilter = useMemo(() => {
    if (!cell) return null
    const [kind, key] = cell.split(':')
    const [sev, prob] = String(key || '').split('|')
    return kind && sev && prob ? { kind, sev, prob } : null
  }, [cell])
  const rows = useMemo(
    () =>
      cellFilter
        ? filterByCell(state.rows, cellFilter.kind, cellFilter.sev, cellFilter.prob)
        : state.rows,
    [state.rows, cellFilter],
  )

  const onMatrixCell = (kind, sev, prob, classKey) => {
    setFilters({
      ...DEFAULT_FILTERS,
      status: '',
      ...(kind === 'initial' ? { riskClass: classKey } : { residualRiskClass: classKey }),
    })
    setParam({ view: '', hazard: '', cell: `${kind}:${sev}|${prob}` })
  }
  const clearCell = () => {
    setParam({ cell: '' })
  }

  const [downloaded, fireDownloaded] = useOutcomeSignal()
  const doExport = async (format) => {
    const scope = actionScope()
    setExporting(format)
    try {
      const { blob, filename } = await hs.exportHazardLog(projectId, format, scope)
      if (!scope.signal.aborted) {
        saveBlob(blob, filename)
        fireDownloaded()
      }
    } catch (err) {
      if (!scope.signal.aborted) emitApiError(err)
    } finally {
      if (!scope.signal.aborted) setExporting('')
    }
  }

  const openItem = (node) => {
    const loc = itemLocation(node, app)
    if (loc) onNavigate?.(loc.page, loc.search)
  }
  const openSettings = () => onNavigate?.('project-settings', 'tab=hazards')

  const afterDelete = async (h) => {
    setUndo({ id: h.id, code: h.code })
    closeHazard()
    await changed()
  }
  const restore = async () => {
    const scope = actionScope()
    const u = undo
    setUndo(null)
    try {
      await hs.restoreHazard(projectId, u.id, scope)
      if (scope.signal.aborted) return
      await changed()
      if (!scope.signal.aborted) openHazard(u.id)
    } catch (err) {
      if (!scope.signal.aborted) emitApiError(err)
    }
  }

  const header = (
    <div className="gx-page-bar mb-3">
      <HeadingHelp title={t('hz.title')} help={t('hz.sub')}>
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('hz.title')}</h1>
      </HeadingHelp>
      {mod.loaded && enabled && (
        <Tabs
          className="min-w-0 max-w-full overflow-x-auto [&>button]:shrink-0"
          idPrefix="hazards-view"
          ariaLabel={t('hz.views')}
          value={view}
          onChange={(v) => setParam({ view: v === 'log' ? '' : v, hazard: '', cell: '' })}
          testIdPrefix="hazards-view-"
          tabs={views.map((v) => ({ key: v, label: t(`hz.view.${v}`) }))}
        />
      )}
      {enabled && (
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Menu
            label={t('hz.export.menu')}
            tooltip={false}
            trigger={
              <>
                <OutcomeIcon an="indir" signal={downloaded} />
                {t('hz.export.menu')}
              </>
            }
            triggerClassName="btn-secondary btn-sm"
            buttonProps={{
              'data-testid': 'hazard-export',
              'data-icon-only': '',
              disabled: Boolean(exporting),
              'aria-busy': exporting ? true : undefined,
            }}
            items={['xlsx', 'docx'].map((format) => ({
              key: format,
              label: t(`hz.export.${format}`),
              testId: `hazard-export-${format}`,
              onSelect: () => doExport(format),
            }))}
          />
          {canManage && (
            <Button
              variant="soft"
              onClick={() => setCreateOpen(true)}
              data-testid="hazard-new"
              data-icon-only=""
            >
              <BAR_ICONS.add size={16} />
              {t('hz.new')}
            </Button>
          )}
        </div>
      )}
    </div>
  )

  if (!mod.loaded)
    return (
      <div data-testid="hazards-page">
        {header}
        <SkeletonRows rows={5} label={t('app.loading')} />
      </div>
    )
  if (!enabled)
    return (
      <div data-testid="hazards-page" data-module="off">
        {header}
        <EmptyState
          title={t('hz.off.title')}
          hint={mod.canConfigure ? t('hz.off.hint') : t('hz.off.hintNoRight')}
          action={
            mod.canConfigure ? (
              <Button variant="primary" onClick={openSettings} data-testid="hazards-open-settings">
                {t('hz.off.open')}
              </Button>
            ) : null
          }
        />
      </div>
    )

  const owners = assignees || []
  return (
    <div data-testid="hazards-page" data-module="on">
      {header}
      <div {...tabPanelProps('hazards-view', view)} className="mt-3">
        {view === 'matrix' && (
          <MatrixReport projectId={projectId} onCell={onMatrixCell} refreshKey={tick} />
        )}
        {view === 'coverage' && (
          <CoverageReport
            projectId={projectId}
            refreshKey={tick}
            onOpenHazard={(id) => setParam({ view: '', hazard: id })}
            onOpenItem={openItem}
            onOpenSettings={mod.canConfigure ? openSettings : null}
          />
        )}
        {view === 'trash' && canManage && (
          <HazardTrash projectId={projectId} onRestored={changed} />
        )}
        {view === 'fmea' && (
          <HazardFmea
            projectId={projectId}
            canManage={canManage}
            actionScope={actionScope}
            onOpen={(id) => setParam({ view: '', hazard: id })}
          />
        )}
        {view === 'log' && (
          <>
            <div className="mb-3 flex flex-wrap items-end gap-3" data-testid="hazard-filters">
              <Filter label={t('hz.filter.status')}>
                <Select
                  className="!w-40"
                  value={filters.status}
                  onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                  data-testid="hazard-filter-status"
                >
                  <option value="open">{t('hz.filter.open')}</option>
                  <option value="">{t('hz.filter.all')}</option>
                  {hs.HAZARD_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`hz.status.${s}`)}
                    </option>
                  ))}
                </Select>
              </Filter>
              <Filter label={t('hz.filter.initial')}>
                <Select
                  className="!w-36"
                  value={filters.riskClass}
                  onChange={(e) => setFilters((f) => ({ ...f, riskClass: e.target.value }))}
                  data-testid="hazard-filter-initial"
                >
                  <option value="">{t('hz.filter.any')}</option>
                  {(settings?.matrix?.classes || []).map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Filter>
              <Filter label={t('hz.filter.residual')}>
                <Select
                  className="!w-36"
                  value={filters.residualRiskClass}
                  onChange={(e) => setFilters((f) => ({ ...f, residualRiskClass: e.target.value }))}
                  data-testid="hazard-filter-residual"
                >
                  <option value="">{t('hz.filter.any')}</option>
                  {(settings?.matrix?.classes || []).map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Filter>
              <Filter label={t('hz.filter.owner')}>
                <Select
                  className="!w-40"
                  value={filters.ownerId}
                  onChange={(e) => setFilters((f) => ({ ...f, ownerId: e.target.value }))}
                  data-testid="hazard-filter-owner"
                >
                  <option value="">{t('hz.filter.any')}</option>
                  {owners.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </Filter>
              {(settings?.safetyLevels?.length || 0) > 0 && (
                <Filter label={t('hz.filter.level')}>
                  <Select
                    className="!w-32"
                    value={filters.safetyLevel}
                    onChange={(e) => setFilters((f) => ({ ...f, safetyLevel: e.target.value }))}
                    data-testid="hazard-filter-level"
                  >
                    <option value="">{t('hz.filter.any')}</option>
                    {settings.safetyLevels.map((l) => (
                      <option key={l.key} value={l.key}>
                        {safetyLevelLabel(l, lang)}
                      </option>
                    ))}
                  </Select>
                </Filter>
              )}
              <Filter label={t('hz.filter.search')}>
                <SearchInput
                  className="!w-48"
                  value={filters.q}
                  placeholder={t('hz.filter.searchPh')}
                  onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
                  data-testid="hazard-filter-q"
                />
              </Filter>
              <label className="flex h-8 items-center gap-1.5 text-[13px] text-ui-text-2">
                <input
                  type="checkbox"
                  checked={filters.unverified}
                  onChange={(e) => setFilters((f) => ({ ...f, unverified: e.target.checked }))}
                  data-testid="hazard-filter-unverified"
                />
                {t('hz.filter.unverified')}
              </label>
              {cellFilter && (
                <Badge tone="info" glyph="▦" data-testid="hazard-filter-cell">
                  {t('hz.filter.cell', {
                    kind: t(`hz.risk.${cellFilter.kind}`),
                    sev:
                      settings?.matrix?.severities?.find((s) => s.key === cellFilter.sev)?.label ||
                      cellFilter.sev,
                    prob:
                      settings?.matrix?.probabilities?.find((p) => p.key === cellFilter.prob)
                        ?.label || cellFilter.prob,
                  })}
                  <button
                    type="button"
                    className="min-w-6 ui-focus ml-1 rounded px-0.5 font-bold"
                    aria-label={t('hz.filter.cellClear')}
                    onClick={clearCell}
                    data-testid="hazard-filter-cell-clear"
                  >
                    <Mark>×</Mark>
                  </button>
                </Badge>
              )}
            </div>
            {undo && (
              <p
                role="status"
                className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-1.5 text-[13px] text-ui-text"
                data-testid="hazard-undo"
              >
                {t('hz.deleted', { code: undo.code })}
                <Button size="sm" onClick={restore} data-testid="hazard-restore">
                  {t('hz.restore')}
                </Button>
                <button
                  type="button"
                  className="ui-focus ml-auto text-xs font-semibold text-ui-text-3 hover:underline"
                  onClick={() => setUndo(null)}
                >
                  {t('common.close')}
                </button>
              </p>
            )}
            {state.error && (
              <p role="alert" className="mb-2 text-[13px] text-ui-err" data-testid="hazards-error">
                {state.error}
              </p>
            )}
            <div
              className={selected ? 'grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]' : ''}
            >
              <div className="min-w-0">
                {!state.loading && !state.error && rows.length === 0 ? (
                  <EmptyState
                    title={cellFilter ? t('hz.empty.cell') : t('hz.empty')}
                    hint={cellFilter ? null : t('hz.emptyHint')}
                    action={
                      !cellFilter && canManage ? (
                        <Button variant="primary" onClick={() => setCreateOpen(true)}>
                          {t('hz.new')}
                        </Button>
                      ) : null
                    }
                  />
                ) : (
                  <HazardLogTable
                    rows={rows}
                    selectedId={selected}
                    onOpen={openHazard}
                    settings={settings}
                    compact={Boolean(selected)}
                  />
                )}
                {rows.length > 0 && (
                  <p className="mt-1 text-[12px] text-ui-text-3" data-testid="hazard-count">
                    {t('hz.count', { n: rows.length })}
                    {filters.riskClass ? ` · ${classLabel(settings, filters.riskClass)}` : ''}
                  </p>
                )}
              </div>
              {selected && (
                <div
                  className="min-w-0 rounded-lg border border-ui-line bg-ui-surface p-3"
                  data-testid="hazard-side"
                >
                  <HazardPanel
                    key={selected}
                    hazardId={selected}
                    onChanged={changed}
                    onClose={closeHazard}
                    onDeleted={afterDelete}
                    onNavigate={onNavigate}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </div>
      <HazardCreateDialog
        open={createOpen}
        projectId={projectId}
        settings={settings}
        onClose={() => setCreateOpen(false)}
        actionScope={actionScope}
        onCreated={async (h) => {
          const scope = actionScope()
          await changed()
          if (scope.signal.aborted) return
          setFilters((f) =>
            f.status && !['open', 'draft'].includes(f.status) ? { ...f, status: 'open' } : f,
          )
          openHazard(h.id)
        }}
      />
    </div>
  )
}

export default function HazardsPage(props) {
  const { projectId } = useApp()
  const { currentUser } = useAuth()
  const scope = useReadAccessScope(projectId)
  return scope.enabled ? (
    <ProjectHazards key={scope.key} {...props} actorId={currentUser.id} />
  ) : null
}
