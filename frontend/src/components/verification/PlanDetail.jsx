// ============================================================================
//  PlanDetail.jsx — Test planı ayrıntısı (16 §4, §11): durum, plan öğeleri (test seçici: mevcut testlerden
//  çoklu seçim), döngü kartları (ilerleme çubuğu + bayat sayısı) ve "Yeni döngü". Kapalı planı açmak
//  gerekçe ister; kapalı plana test eklenemez / çıkarılamaz (409 PLAN_CLOSED).
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { windowTitle } from '../../utils/uiHeading.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import ProgressBar from './ProgressBar.jsx'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'
import { TEST_VERIFICATION_LABEL_KEY } from '../../utils/testVerification.js'
import { formatDateTime } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'

const FIELD =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'

function AddTestsModal({ open, onClose, candidates, onAdd }) {
  const { t } = useLang()
  const [sel, setSel] = useState(new Set())
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) {
      setSel(new Set())
      setQ('')
      setError('')
    }
  }, [open])
  const shown = candidates.filter((c) =>
    foldLoose(`${c.text_id} ${c.title || ''}`).includes(foldLoose(q).trim()),
  )
  const toggle = (id) =>
    setSel((s) => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      await onAdd([...sel])
      onClose()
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
      title={windowTitle(t('s10.plan.addTests'))}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={sel.size === 0}
            data-testid="plan-add-confirm"
          >
            {t('s10.plan.addN', { n: sel.size })}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <input
          type="search"
          className={FIELD}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          data-ot-arama=""
          placeholder={t('s10.plan.searchTests')}
          aria-label={t('s10.plan.searchTests')}
          data-testid="plan-add-search"
        />
        <ul
          className="max-h-72 divide-y divide-ui-line overflow-auto rounded-md border border-ui-line"
          data-testid="plan-add-list"
        >
          {shown.length === 0 && (
            <li className="px-3 py-2 text-[13px] text-ui-text-3">{t('s10.plan.noCandidates')}</li>
          )}
          {shown.map((c) => (
            <li key={c.id}>
              <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] hover:bg-ui-surface-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand-600"
                  checked={sel.has(c.id)}
                  onChange={() => toggle(c.id)}
                  data-testid={`plan-add-${c.text_id}`}
                />
                <span className="font-mono text-xs font-semibold">{c.text_id}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{c.title}</span>
              </label>
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="text-[13px] font-medium text-ui-err">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

function NewCycleModal({ open, onClose, envs, onCreate }) {
  const { t } = useLang()
  const [form, setForm] = useState({
    name: '',
    build: '',
    environmentId: '',
    plannedStart: '',
    plannedEnd: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) {
      setForm({ name: '', build: '', environmentId: '', plannedStart: '', plannedEnd: '' })
      setError('')
    }
  }, [open])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''))
      await onCreate(body)
      onClose()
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
      title={windowTitle(t('s10.plan.newCycle'))}
      footer={
        <>
          <Button variant="primary" onClick={submit} loading={busy} data-testid="cycle-create">
            {t('s10.plan.createCycle')}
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
            {t('s10.cyc.name')}
          </span>
          <input
            className={FIELD}
            value={form.name}
            maxLength={120}
            onChange={set('name')}
            placeholder={t('s10.cyc.namePh')}
            data-testid="cycle-name"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('s10.cyc.build')}
            </span>
            <input
              className={FIELD}
              value={form.build}
              maxLength={120}
              onChange={set('build')}
              data-testid="cycle-build-input"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('s10.cyc.env')}
            </span>
            <select
              className={FIELD}
              value={form.environmentId}
              onChange={set('environmentId')}
              data-testid="cycle-env-select"
            >
              <option value="">{t('s10.cyc.noEnv')}</option>
              {envs
                .filter((e) => e.isActive !== false)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('s10.cyc.plannedStart')}
            </span>
            <input
              type="date"
              className={FIELD}
              value={form.plannedStart}
              onChange={set('plannedStart')}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('s10.cyc.plannedEnd')}
            </span>
            <input
              type="date"
              className={FIELD}
              value={form.plannedEnd}
              onChange={set('plannedEnd')}
            />
          </label>
        </div>
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="cycle-create-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function PlanDetail({ planId, canManage, onBack, onOpenCycle }) {
  const { t } = useLang()
  const { projectId, testCases } = useApp()
  const [state, setState] = useState({ loading: true, error: '', plan: null })
  const [envs, setEnvs] = useState([])
  const [addOpen, setAddOpen] = useState(false)
  const [cycleOpen, setCycleOpen] = useState(false)
  const [reopen, setReopen] = useState(false)
  const [removeIds, setRemoveIds] = useState(null)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      const plan = await vs.getPlan(projectId, planId)
      setState({ loading: false, error: '', plan })
    } catch (err) {
      setState({ loading: false, error: errorText(err, t, t('s10.plan.loadError')), plan: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, planId])

  useEffect(() => {
    setState((s) => ({ ...s, loading: true }))
    load()
  }, [load])
  useEffect(() => {
    vs.listEnvironments(projectId)
      .then((r) => setEnvs(r?.data || []))
      .catch(() => {})
  }, [projectId])

  const { plan } = state
  const inPlan = useMemo(() => new Set((plan?.items || []).map((i) => i.testCaseId)), [plan])
  const candidates = useMemo(
    () => (testCases || []).filter((c) => !inPlan.has(c.id)),
    [testCases, inPlan],
  )

  if (state.loading && !plan)
    return (
      <p role="status" className="p-4 text-sm text-ui-text-3">
        {t('app.loading')}
      </p>
    )
  if (state.error)
    return (
      <p role="alert" className="p-4 text-sm text-ui-err" data-testid="plan-error">
        {state.error}
      </p>
    )
  if (!plan) return null
  const closed = plan.status === 'closed'

  const setStatus = async (status, reason) => {
    try {
      await vs.updatePlan(projectId, plan.id, {
        status,
        expectedVersion: plan.version,
        ...(reason ? { reason } : {}),
      })
    } catch (err) {
      if (reason) throw err
      setNotice(errorText(err, t, t('form.saveError')))
      return
    }
    setNotice('')
    setReopen(false)
    await load()
  }

  const remove = async (reason) => {
    await vs.removePlanItems(projectId, plan.id, removeIds, reason)
    setRemoveIds(null)
    await load()
  }

  return (
    <div className="space-y-4" data-testid="plan-detail" data-status={plan.status}>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onBack} data-testid="plan-back">
          ← {t('s10.plan.list')}
        </Button>
        <span
          className="rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg"
          data-testid="plan-code"
        >
          {plan.code}
        </span>
        <h2 className="min-w-0 [overflow-wrap:anywhere] text-base font-bold text-ui-text">
          {plan.title}
        </h2>
        <Badge
          tone={closed ? 'neutral' : plan.status === 'active' ? 'ok' : 'info'}
          data-testid="plan-status"
        >
          {t(`s10.plan.status.${plan.status}`)}
        </Badge>
        {canManage && (
          <div className="ml-auto flex flex-wrap gap-1.5">
            {plan.status === 'draft' && (
              <Button size="sm" onClick={() => setStatus('active')} data-testid="plan-activate">
                {t('s10.plan.activate')}
              </Button>
            )}
            {plan.status !== 'closed' && (
              <Button size="sm" onClick={() => setStatus('closed')} data-testid="plan-close">
                {t('s10.plan.close')}
              </Button>
            )}
            {closed && (
              <Button size="sm" onClick={() => setReopen(true)} data-testid="plan-reopen">
                {t('s10.plan.reopen')}
              </Button>
            )}
          </div>
        )}
      </div>
      {plan.description && <p className="text-[13px] text-ui-text-2">{plan.description}</p>}
      {notice && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="plan-notice">
          {notice}
        </p>
      )}

      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="plan-cycles"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ui-text">{t('s10.plan.cycles')}</h3>
          {canManage && !closed && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => setCycleOpen(true)}
              data-testid="plan-new-cycle"
            >
              {t('s10.plan.newCycle')}
            </Button>
          )}
        </div>
        {plan.cyclesTruncated && (
          <p
            role="status"
            className="mb-2 text-xs text-ui-warn"
            data-testid="plan-cycles-truncated"
          >
            {t('s10.plan.cyclesTruncated', {
              shown: (plan.cycles || []).length,
              total: plan.cyclesTotal,
            })}
          </p>
        )}
        {(plan.cycles || []).length === 0 ? (
          <p className="text-[13px] text-ui-text-3" data-testid="plan-no-cycles">
            {t('s10.plan.noCycles')}
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {plan.cycles.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onOpenCycle(c.id)}
                  className="ui-focus block w-full rounded-md border border-ui-line bg-ui-surface-2 p-3 text-left hover:border-ui-accent"
                  data-testid="cycle-card"
                  data-status={c.status}
                >
                  <span className="mb-1.5 flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-bold text-ui-text">{c.name}</span>
                    <Badge
                      tone={
                        c.status === 'completed'
                          ? 'ok'
                          : c.status === 'cancelled'
                            ? 'neutral'
                            : 'info'
                      }
                    >
                      {t(`s10.cyc.status.${c.status}`)}
                    </Badge>
                    {c.build && (
                      <span className="font-mono text-[11px] text-ui-text-3">{c.build}</span>
                    )}
                    {c.environment && (
                      <span className="text-[11px] text-ui-text-3">{c.environment.name}</span>
                    )}
                  </span>
                  <ProgressBar progress={c.progress} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="plan-items"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ui-text">
            {t('s10.plan.items')}{' '}
            <span className="text-ui-text-3">({(plan.items || []).length})</span>
          </h3>
          {canManage && !closed && (
            <Button size="sm" onClick={() => setAddOpen(true)} data-testid="plan-add-tests">
              {t('s10.plan.addTests')}
            </Button>
          )}
        </div>
        {plan.hiddenItems > 0 && (
          <p className="mb-1 text-[12px] text-ui-text-3" data-testid="plan-hidden">
            {t('s10.plan.hidden', { n: plan.hiddenItems })}
          </p>
        )}
        <div className="overflow-x-auto rounded-md border border-ui-line">
          <table className="w-full text-[13px]">
            <caption className="sr-only">{t('s10.plan.items')}</caption>
            <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
              <tr>
                <th className="px-3 py-1.5">{t('s10.plan.col.code')}</th>
                <th className="px-3 py-1.5">{t('s10.plan.col.title')}</th>
                <th className="px-3 py-1.5">{t('s10.plan.col.verdict')}</th>
                <th className="px-3 py-1.5">{t('s10.plan.col.added')}</th>
                <th className="px-3 py-1.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {(plan.items || []).map((i) => (
                <tr key={i.testCaseId} data-testid="plan-item">
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono text-xs font-semibold">
                    {i.code}
                  </td>
                  <td className="px-3 py-1.5">{i.title}</td>
                  <td className="px-3 py-1.5" data-testid="plan-item-verdict">
                    {TEST_VERIFICATION_LABEL_KEY[i.verificationStatus]
                      ? t(TEST_VERIFICATION_LABEL_KEY[i.verificationStatus])
                      : i.verificationStatus}
                  </td>
                  <td className="px-3 py-1.5 text-xs text-ui-text-3">
                    {formatDateTime(i.addedAt)}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    {canManage && !closed && (
                      <Button
                        size="sm"
                        onClick={() => setRemoveIds([i.testCaseId])}
                        data-testid="plan-item-remove"
                      >
                        {t('s10.plan.remove')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {(plan.items || []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-3 text-ui-text-3" data-testid="plan-no-items">
                    {t('s10.plan.noItems')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AddTestsModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        candidates={candidates}
        onAdd={async (ids) => {
          await vs.addPlanItems(projectId, plan.id, ids)
          await load()
        }}
      />
      <NewCycleModal
        open={cycleOpen}
        onClose={() => setCycleOpen(false)}
        envs={envs}
        onCreate={async (body) => {
          await vs.createCycle(projectId, plan.id, body)
          await load()
        }}
      />
      <ReasonModal
        open={reopen}
        onClose={() => setReopen(false)}
        onConfirm={(reason) => setStatus('active', reason)}
        title={t('s10.plan.reopenTitle')}
        itemLabel={`${plan.code} — ${plan.title}`}
        hint={t('s10.plan.reopenHint')}
        confirmLabel={t('s10.plan.reopen')}
        tone="primary"
      />
      <ReasonModal
        open={Boolean(removeIds)}
        onClose={() => setRemoveIds(null)}
        onConfirm={remove}
        title={t('s10.plan.removeTitle')}
        itemLabel={`${plan.code} — ${plan.title}`}
        hint={t('s10.plan.removeHint')}
        confirmLabel={t('s10.plan.remove')}
      />
    </div>
  )
}
