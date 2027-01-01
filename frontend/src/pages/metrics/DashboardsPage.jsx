// ============================================================================
//  DashboardsPage.jsx — Panolar (Adım 10, 16 §8, §11): pano seçici (proje panoları + benim panolarım,
//  `isDefault` olan açılır), widget'lar (counter / distribution / trend / list / myWork / note) sunucuda
//  okuyanın kapsamında üretilmiş veriyle, düzenleme kipinde widget kataloğu ve yerleşim (sıra + genişlik).
//  Kaydetmede `expectedVersion` gider (409 VERSION_CONFLICT yeniden yükletir). Proje panosunu yalnız
//  proje lideri değiştirir; sunucu denetler.
// ============================================================================
import Mark from '../../components/common/Mark.jsx'
import { BAR_ICONS } from '../../components/common/actionIcons.js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import HazardMetricsCards from '../../components/hazards/HazardMetricsCards.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState } from '../../components/ui/index.js'
import Menu from '../../components/ui/Menu.jsx'
import { IconMore } from '../../components/common/Icons.jsx'
import { ConfirmModal } from '../../components/common/ConfirmModal.jsx'
import WidgetView from '../../components/metrics/WidgetView.jsx'
import { metricLabelKey } from '../../components/metrics/metricLabels.js'
import {
  canAdd,
  moveWidget,
  newWidget,
  ordered,
  toBody,
} from '../../components/metrics/dashboardModel.js'
import { useSpecDocuments } from '../../components/spec/useSpecResources.js'
import * as ms from '../../services/metricsService.js'
import { errorText } from '../../utils/errors.js'
import SearchSelect from '../../components/common/SearchSelect.jsx'

const FIELD =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'

function WidgetEditor({ w, i, count, docs, onChange, onMove, onRemove, t }) {
  const set = (patch) => onChange({ ...w, ...patch })
  return (
    <li
      className="rounded-md border border-ui-line bg-ui-surface-2 p-2"
      data-testid={`dash-edit-widget-${i}`}
      data-type={w.type}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">{t(`s10.dash.type.${w.type}`)}</Badge>
        <input
          className={`${FIELD} max-w-xs`}
          value={w.title || ''}
          maxLength={120}
          placeholder={t('s10.dash.widgetTitle')}
          aria-label={t('s10.dash.widgetTitle')}
          onChange={(e) => set({ title: e.target.value })}
          data-testid={`dash-w-title-${i}`}
        />
        <label className="inline-flex items-center gap-1 text-[12px] text-ui-text-2">
          {t('s10.dash.width')}
          <select
            className={`${FIELD} !w-16`}
            value={w.w}
            onChange={(e) => set({ w: Number(e.target.value) })}
            data-testid={`dash-w-width-${i}`}
          >
            {[2, 3, 4, 6, 8, 12].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="ml-auto inline-flex gap-1">
          <Button
            size="sm"
            disabled={i === 0}
            onClick={() => onMove(-1)}
            aria-label={t('s10.dash.up')}
            data-testid={`dash-w-up-${i}`}
          >
            <Mark>↑</Mark>
          </Button>
          <Button
            size="sm"
            disabled={i === count - 1}
            onClick={() => onMove(1)}
            aria-label={t('s10.dash.down')}
            data-testid={`dash-w-down-${i}`}
          >
            <Mark>↓</Mark>
          </Button>
          <Button size="sm" variant="danger" onClick={onRemove} data-testid={`dash-w-remove-${i}`}>
            {t('s10.dash.removeWidget')}
          </Button>
        </span>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {w.type === 'counter' && (
          <label className="block text-[12px] text-ui-text-2">
            {t('s10.dash.metric')}
            <select
              className={FIELD}
              value={w.metric}
              onChange={(e) => set({ metric: e.target.value })}
              data-testid={`dash-w-metric-${i}`}
            >
              {[...ms.METRIC_KEYS, ...ms.DERIVED_METRICS].map((m) => (
                <option key={m} value={m}>
                  {t(metricLabelKey(m))}
                </option>
              ))}
            </select>
          </label>
        )}
        {w.type === 'distribution' && (
          <label className="block text-[12px] text-ui-text-2">
            {t('s10.dash.distribution')}
            <select
              className={FIELD}
              value={w.metric}
              onChange={(e) => set({ metric: e.target.value })}
              data-testid={`dash-w-dist-${i}`}
            >
              {ms.DISTRIBUTIONS.map((m) => (
                <option key={m} value={m}>
                  {t(`s10.dash.dist.${m}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        {w.type === 'trend' && (
          <>
            <fieldset className="sm:col-span-2">
              <legend className="text-[12px] text-ui-text-2">{t('s10.met.pickMetrics')}</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {[...ms.METRIC_KEYS, 'volatility'].map((m) => (
                  <label
                    key={m}
                    className="inline-flex items-center gap-1 text-[12px] text-ui-text-2"
                  >
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-brand-600"
                      checked={w.metrics.includes(m)}
                      onChange={() =>
                        set({
                          metrics: w.metrics.includes(m)
                            ? w.metrics.filter((x) => x !== m)
                            : w.metrics.length >= 6
                              ? w.metrics
                              : [...w.metrics, m],
                        })
                      }
                      data-testid={`dash-w-tm-${i}-${m}`}
                    />
                    {t(metricLabelKey(m))}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block text-[12px] text-ui-text-2">
              {t('s10.dash.days')}
              <input
                type="number"
                min={2}
                max={365}
                className={FIELD}
                value={w.days}
                onChange={(e) => set({ days: Number(e.target.value) })}
              />
            </label>
          </>
        )}
        {w.type === 'list' && (
          <>
            <label className="block text-[12px] text-ui-text-2">
              {t('s10.dash.source')}
              <select
                className={FIELD}
                value={w.source}
                onChange={(e) => set({ source: e.target.value })}
                data-testid={`dash-w-source-${i}`}
              >
                {ms.LIST_SOURCES.map((m) => (
                  <option key={m} value={m}>
                    {t(`s10.dash.src.${m}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[12px] text-ui-text-2">
              {t('s10.dash.limit')}
              <input
                type="number"
                min={1}
                max={50}
                className={FIELD}
                value={w.limit}
                onChange={(e) => set({ limit: Number(e.target.value) })}
              />
            </label>
          </>
        )}
        {w.type === 'note' && (
          <label className="block text-[12px] text-ui-text-2 sm:col-span-3">
            {t('s10.dash.noteText')}
            <textarea
              rows={3}
              maxLength={4000}
              className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface p-2 text-[13px] text-ui-text"
              value={w.text}
              onChange={(e) => set({ text: e.target.value })}
              data-testid={`dash-w-text-${i}`}
            />
          </label>
        )}
        {['counter', 'distribution', 'trend'].includes(w.type) && (
          <label className="block text-[12px] text-ui-text-2">
            {t('s10.met.document')}
            <SearchSelect
              className={FIELD}
              value={w.documentId || ''}
              onChange={(e) => set({ documentId: e.target.value })}
            >
              <option value="">{t('s10.met.wholeProject')}</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code}
                </option>
              ))}
            </SearchSelect>
          </label>
        )}
      </div>
    </li>
  )
}

export default function DashboardsPage({ onNavigate }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const { isProjectLead } = useAuth()
  const { documents } = useSpecDocuments(projectId)
  const [list, setList] = useState({ loading: true, rows: [], catalog: null, error: '' })
  const [selId, setSelId] = useState('')
  const [data, setData] = useState(null)
  const [draft, setDraft] = useState(null) // { id?, name, scope, widgets, isDefault, version }
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const [addType, setAddType] = useState('counter')

  const load = useCallback(
    async (preferId) => {
      try {
        const r = await ms.listDashboards(projectId)
        const rows = r?.data || []
        setList({ loading: false, rows, catalog: r?.catalog || null, error: '' })
        setSelId((cur) => {
          const want = preferId || cur
          if (rows.some((d) => d.id === want)) return want
          return (rows.find((d) => d.isDefault) || rows[0])?.id || ''
        })
      } catch (err) {
        setList({
          loading: false,
          rows: [],
          catalog: null,
          error: errorText(err, t, t('s10.dash.loadError')),
        })
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectId],
  )
  useEffect(() => {
    load()
  }, [load])

  const current = list.rows.find((d) => d.id === selId) || null
  useEffect(() => {
    setData(null)
    if (!current) return undefined
    let alive = true
    ms.getDashboardData(projectId, current.id)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(errorText(err, t, t('s10.dash.loadError'))))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, current?.id, current?.version])

  const widgetTypes = list.catalog?.widgetTypes || ms.WIDGET_TYPES
  const dataOf = useMemo(() => new Map((data?.widgets || []).map((w) => [w.id, w.data])), [data])
  const canEditCurrent = current && (current.scope === 'user' || isProjectLead)

  const startNew = () => {
    setError('')
    setDraft({ name: '', scope: 'user', widgets: [], isDefault: false, version: null })
  }
  const startEdit = () => {
    setError('')
    setDraft({
      id: current.id,
      name: current.name,
      scope: current.scope,
      widgets: current.widgets.map((w) => ({ ...w })),
      isDefault: current.isDefault,
      version: current.version,
    })
  }
  const save = async () => {
    setSaving(true)
    setError('')
    try {
      let saved
      if (draft.id)
        saved = await ms.updateDashboard(projectId, draft.id, toBody(draft, draft.version))
      else saved = await ms.createDashboard(projectId, { ...toBody(draft), scope: draft.scope })
      setDraft(null)
      await load(saved?.id)
    } catch (err) {
      if (err?.code === 'VERSION_CONFLICT') {
        setError(t('form.versionConflict'))
        await load(draft.id)
      } else if (err?.code === 'INVALID_DASHBOARD')
        setError(
          `${t('s10.err.INVALID_DASHBOARD')}${err.data?.field ? ` (${err.data.field})` : ''}`,
        )
      else setError(errorText(err, t, t('form.saveError')))
    } finally {
      setSaving(false)
    }
  }
  const setW = (i, w) =>
    setDraft((d) => ({ ...d, widgets: d.widgets.map((x, j) => (j === i ? w : x)) }))

  return (
    <div className="space-y-3" data-testid="dashboards-page">
      <div className="gx-page-bar">
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('s10.dash.title')}</h1>
        {!draft && list.rows.length > 0 && (
          <label className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ui-text-2">{t('s10.dash.pick')}</span>
            <select
              className={`${FIELD} !w-56 max-w-full`}
              value={selId}
              onChange={(e) => setSelId(e.target.value)}
              data-testid="dash-select"
            >
              {list.rows.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {t(`s10.dash.scope.${d.scope}`)}
                  {d.isDefault ? ' ★' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {!draft && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button onClick={startNew} data-testid="dash-new" data-icon-only="">
              <BAR_ICONS.add size={16} />
              {t('s10.dash.new')}
            </Button>
            {canEditCurrent && (
              <Menu
                label={t('pt.tb.more')}
                trigger={<IconMore size={16} />}
                buttonProps={{ 'data-testid': 'dash-more' }}
                items={[
                  {
                    key: 'edit',
                    label: t('s10.dash.edit'),
                    icon: <BAR_ICONS.edit size={16} />,
                    testId: 'dash-edit',
                    onSelect: startEdit,
                  },
                  {
                    key: 'delete',
                    label: t('s10.dash.delete'),
                    danger: true,
                    separatorBefore: true,
                    testId: 'dash-delete',
                    onSelect: () => setDelOpen(true),
                  },
                ]}
              />
            )}
          </div>
        )}
      </div>
      {(error || list.error) && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="dash-error">
          {error || list.error}
        </p>
      )}

      {!draft && <HazardMetricsCards projectId={projectId} />}

      {draft ? (
        <section
          className="space-y-3 rounded-lg border border-ui-line bg-ui-surface p-3"
          data-testid="dash-editor"
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto]">
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('s10.dash.name')}
              <input
                className={FIELD}
                value={draft.name}
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                data-testid="dash-name"
              />
            </label>
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('s10.dash.scopeLabel')}
              <select
                className={FIELD}
                value={draft.scope}
                disabled={Boolean(draft.id)}
                onChange={(e) => setDraft({ ...draft, scope: e.target.value })}
                data-testid="dash-scope"
              >
                <option value="user">{t('s10.dash.scope.user')}</option>
                {isProjectLead && <option value="project">{t('s10.dash.scope.project')}</option>}
              </select>
            </label>
            <label className="mt-5 inline-flex items-center gap-1.5 text-[13px] text-ui-text-2">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                checked={draft.isDefault}
                onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })}
                data-testid="dash-default"
              />
              {t('s10.dash.isDefault')}
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className={`${FIELD} !w-44`}
              value={addType}
              onChange={(e) => setAddType(e.target.value)}
              aria-label={t('s10.dash.catalog')}
              data-testid="dash-add-type"
            >
              {widgetTypes.map((ty) => (
                <option key={ty} value={ty}>
                  {t(`s10.dash.type.${ty}`)}
                </option>
              ))}
            </select>
            <Button
              disabled={!canAdd(draft.widgets)}
              onClick={() =>
                setDraft({
                  ...draft,
                  widgets: [...draft.widgets, newWidget(addType, draft.widgets)],
                })
              }
              data-testid="dash-add-widget"
            >
              {t('s10.dash.addWidget')}
            </Button>
            <span className="text-[12px] text-ui-text-3">
              {draft.widgets.length}/{ms.MAX_WIDGETS}
            </span>
          </div>
          <ul className="space-y-2">
            {draft.widgets.map((w, i) => (
              <WidgetEditor
                key={w.id}
                w={w}
                i={i}
                count={draft.widgets.length}
                docs={documents}
                t={t}
                onChange={(nw) => setW(i, nw)}
                onMove={(d) => setDraft({ ...draft, widgets: moveWidget(draft.widgets, i, d) })}
                onRemove={() =>
                  setDraft({ ...draft, widgets: draft.widgets.filter((_, j) => j !== i) })
                }
              />
            ))}
            {draft.widgets.length === 0 && (
              <li className="text-[13px] text-ui-text-3">{t('s10.dash.noWidgets')}</li>
            )}
          </ul>
          <div className="flex gap-2">
            <Button
              variant="primary"
              onClick={save}
              loading={saving}
              disabled={!draft.name.trim()}
              data-testid="dash-save"
            >
              {t('s10.dash.save')}
            </Button>
            <Button onClick={() => setDraft(null)} disabled={saving}>
              {t('form.cancel')}
            </Button>
          </div>
        </section>
      ) : !list.loading && list.rows.length === 0 ? (
        <EmptyState
          title={t('s10.dash.empty')}
          hint={t('s10.dash.emptyHint')}
          action={
            <Button variant="primary" onClick={startNew}>
              {t('s10.dash.new')}
            </Button>
          }
        />
      ) : current ? (
        <div className="grid grid-cols-12 gap-3" data-testid="dash-grid">
          {ordered(current.widgets).map((w) => (
            <section
              key={w.id}
              data-testid="dash-widget"
              data-type={w.type}
              style={{
                gridColumn: `span ${Math.min(12, Math.max(1, w.w))} / span ${Math.min(12, Math.max(1, w.w))}`,
              }}
              className="min-w-0 rounded-lg border border-ui-line bg-ui-surface p-3 max-md:!col-span-12"
            >
              <h2 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-ui-text-3">
                {w.title ||
                  (w.metric
                    ? t(
                        w.type === 'distribution'
                          ? `s10.dash.dist.${w.metric}`
                          : metricLabelKey(w.metric),
                      )
                    : t(`s10.dash.type.${w.type}`))}
              </h2>
              <WidgetView widget={w} data={dataOf.get(w.id)} onNavigate={onNavigate} />
            </section>
          ))}
        </div>
      ) : null}
      <ConfirmModal
        open={delOpen}
        onClose={() => setDelOpen(false)}
        onConfirm={async () => {
          try {
            await ms.deleteDashboard(projectId, current.id)
            setDelOpen(false)
            await load()
          } catch (err) {
            setDelOpen(false)
            setError(errorText(err, t, t('form.saveError')))
          }
        }}
        title={t('s10.dash.deleteTitle')}
        message={t('s10.dash.deleteMsg', { name: current?.name || '' })}
        confirmLabel={t('s10.dash.delete')}
      />
    </div>
  )
}
