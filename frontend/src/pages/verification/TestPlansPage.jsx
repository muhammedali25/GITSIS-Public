// ============================================================================
//  TestPlansPage.jsx — "Test planları" (Adım 10, 16 §4, §11). Sekmeler: Planlar · Koşular (D17) · Ortamlar.
//  URL: ?plan=<id> plan ayrıntısı, ?cycle=<id> döngü ekranı (geri düğmesi planı açar).
//  Plan listesi: kod (TP-NNN), ad, durum, test / döngü sayısı. Yönetim = proje lideri ya da herhangi
//  bir test bileşeninde yazma izni; koşum = `execute_test`. Güvenlik sınırı sunucudadır.
// ============================================================================
import { BAR_ICONS } from '../../components/common/actionIcons.js'
import { windowTitle } from '../../utils/uiHeading.js'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { Badge, Button, EmptyState, Tabs, tabPanelProps } from '../../components/ui/index.js'
import Modal from '../../components/common/Modal.jsx'
import PlanDetail from '../../components/verification/PlanDetail.jsx'
import CycleView from '../../components/verification/CycleView.jsx'
import EnvironmentsTab from '../../components/verification/EnvironmentsTab.jsx'
import ProjectRunsTab from '../../components/verification/ProjectRunsTab.jsx'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'
import { hasPermission } from '../../utils/permissions.js'

const FIELD =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'
const TEST_PAGES = ['test-system']

/** Plan / döngü / ortam yönetimi: proje lideri ya da herhangi bir test bileşeninde yazma (16 §0). */
export const canManageVerification = (can, isProjectLead) =>
  Boolean(isProjectLead) || TEST_PAGES.some((k) => can('write', k))

function canImportResults(permissions, model) {
  if (!hasPermission(permissions, 'write')) return false
  const execute = Object.hasOwn(permissions, 'execute_test') ? 'execute_test' : 'write'
  return model.testTypes({ active: false }).some((type) => {
    const component = model.componentOf(type)
    return Boolean(
      component &&
      hasPermission(permissions, 'read', component) &&
      hasPermission(permissions, execute, component),
    )
  })
}

function NewPlanDialog({ open, onClose, onCreated }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) {
      setTitle('')
      setDescription('')
      setError('')
    }
  }, [open])
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const plan = await vs.createPlan(projectId, {
        title: title.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
      })
      onCreated(plan)
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={windowTitle(t('s10.plan.new'))}
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!title.trim()}
            data-testid="plan-create"
          >
            {t('s10.plan.create')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.plan.col.title')}
          </span>
          <input
            className={`${FIELD} h-8`}
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            data-testid="plan-title"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.plan.description')}
          </span>
          <textarea
            rows={3}
            className={`${FIELD} p-2`}
            value={description}
            maxLength={4000}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <p className="text-[12px] text-ui-text-3">{t('s10.plan.newHint')}</p>
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="plan-create-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function TestPlansPage({ onNavigate }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const { can, isProjectLead, accessStatus, projectAccess } = useAuth()
  const { projectId: modelProjectId, model } = useDataModel()
  const [params, setParams] = useSearchParams()
  const planId = params.get('plan')
  const cycleId = params.get('cycle')
  const [tab, setTab] = useState('plans')
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const [newOpen, setNewOpen] = useState(false)
  const [status, setStatus] = useState('')
  const canManage = canManageVerification(can, isProjectLead)
  const canExecute = Boolean(can('execute_test'))
  const canImport =
    accessStatus === 'ready' &&
    projectAccess?.projectId === projectId &&
    modelProjectId === projectId &&
    canImportResults(projectAccess.permissions, model)

  const load = useCallback(async () => {
    try {
      const r = await vs.listPlans(projectId, status ? { status } : undefined)
      setState({ loading: false, error: '', rows: r?.data || [] })
    } catch (err) {
      setState({ loading: false, error: errorText(err, t, t('s10.plan.loadError')), rows: [] })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, status])
  useEffect(() => {
    load()
  }, [load])

  const go = (next) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v)
    setParams(p)
  }
  const openDefect = (d) => onNavigate?.('defects', `defect=${encodeURIComponent(d.id)}`)

  let body
  if (cycleId)
    body = (
      <CycleView
        key={`${projectId}:${cycleId}`}
        cycleId={cycleId}
        canManage={canManage}
        canExecute={canExecute}
        canImport={canImport}
        onBack={() => go(planId ? { plan: planId } : {})}
        onOpenDefect={openDefect}
      />
    )
  else if (planId)
    body = (
      <PlanDetail
        planId={planId}
        canManage={canManage}
        onBack={() => {
          go({})
          load()
        }}
        onOpenCycle={(id) => go({ plan: planId, cycle: id })}
      />
    )
  else
    body = (
      <>
        <div {...tabPanelProps('plans', tab)}>
          {tab === 'envs' && <EnvironmentsTab canManage={canManage} />}
          {tab === 'runs' && <ProjectRunsTab />}
          {tab === 'plans' && (
            <div className="space-y-3" data-testid="plans-list">
              {state.error && (
                <p role="alert" className="text-[13px] text-ui-err" data-testid="plans-error">
                  {state.error}
                </p>
              )}
              {!state.loading && !state.error && state.rows.length === 0 ? (
                <EmptyState
                  title={t('s10.plan.empty')}
                  hint={t('s10.plan.emptyHint')}
                  action={
                    canManage ? (
                      <Button variant="primary" onClick={() => setNewOpen(true)}>
                        {t('s10.plan.new')}
                      </Button>
                    ) : null
                  }
                />
              ) : (
                <div className="overflow-x-auto rounded-md border border-ui-line">
                  <table className="w-full text-[13px]">
                    <caption className="sr-only">{t('s10.plan.title')}</caption>
                    <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
                      <tr>
                        <th className="px-3 py-1.5">{t('s10.plan.col.code')}</th>
                        <th className="px-3 py-1.5">{t('s10.plan.col.title')}</th>
                        <th className="px-3 py-1.5">{t('s10.plan.col.status')}</th>
                        <th className="px-3 py-1.5 text-right">{t('s10.plan.col.tests')}</th>
                        <th className="px-3 py-1.5 text-right">{t('s10.plan.col.cycles')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ui-line">
                      {state.rows.map((p) => (
                        <tr key={p.id} data-testid="plan-row">
                          <td className="whitespace-nowrap px-3 py-1.5 font-mono text-xs font-semibold">
                            {p.code}
                          </td>
                          <td className="px-3 py-1.5">
                            <button
                              type="button"
                              className="ui-focus font-semibold text-ui-accent-soft-fg hover:underline"
                              onClick={() => go({ plan: p.id })}
                              data-testid="plan-open"
                            >
                              {p.title}
                            </button>
                          </td>
                          <td className="px-3 py-1.5">
                            <Badge
                              tone={
                                p.status === 'closed'
                                  ? 'neutral'
                                  : p.status === 'active'
                                    ? 'ok'
                                    : 'info'
                              }
                            >
                              {t(`s10.plan.status.${p.status}`)}
                            </Badge>
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums">
                            {p.counts?.tests ?? 0}
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums">
                            {p.counts?.cycles ?? 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </>
    )

  return (
    <div data-testid="test-plans-page">
      <div className="gx-page-bar mb-3">
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('s10.plan.title')}</h1>
        {!cycleId && !planId && (
          <Tabs
            className="min-w-0 max-w-full overflow-x-auto [&>button]:shrink-0"
            idPrefix="plans"
            ariaLabel={t('s10.plan.title')}
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'plans', label: t('s10.plan.tabPlans') },
              { key: 'runs', label: t('ekf.runs.tab') },
              { key: 'envs', label: t('s10.plan.tabEnvs') },
            ]}
          />
        )}
        {!cycleId && !planId && tab === 'plans' && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-ui-text-2" htmlFor="plan-status-filter">
              {t('s10.plan.col.status')}
            </label>
            <select
              id="plan-status-filter"
              className={`${FIELD} h-8 !w-40`}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              data-testid="plan-status-filter"
            >
              <option value="">{t('s10.plan.allStatuses')}</option>
              {vs.PLAN_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`s10.plan.status.${s}`)}
                </option>
              ))}
            </select>
            {canManage && (
              <Button
                variant="soft"
                className="ml-auto"
                onClick={() => setNewOpen(true)}
                data-testid="plan-new"
                data-icon-only=""
              >
                <BAR_ICONS.add size={16} />
                {t('s10.plan.new')}
              </Button>
            )}
          </div>
        )}
      </div>
      {body}
      <NewPlanDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={(plan) => {
          setNewOpen(false)
          go({ plan: plan.id })
        }}
      />
    </div>
  )
}
