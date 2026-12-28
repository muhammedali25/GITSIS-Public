// ============================================================================
//  ScheduledReportsPage.jsx — Zamanlanmış raporlar ve üretilen raporlarım (Adım 10, 16 §9, §11).
//  * "Raporlarım": yalnız benim için üretilenler (kimlik doğrulamalı indirme; başkası 404); `?report=<id>`
//    (report_ready bildirimi) satırı vurgular.
//  * "Zamanlanmış raporlar": liste, son durum, sihirbaz (tür, sıklık, gün / saat, alıcılar — üye seçici),
//    "Şimdi çalıştır", pasifleştirme, gerekçeli silme. Yönetim proje liderine aittir (sunucu denetler).
//  Ekranda gün ve saat Türkiye saatidir, sunucu planı UTC saklar. Çevrim yalnız burada yapılır.
//  Her alıcı için güncel izinleriyle rapor üretilir. Üyeliği düşenlere rapor üretilmez.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState } from '../../components/ui/index.js'
import ContextActions, { actionTarget } from '../../components/ui/ContextActions.jsx'
import Modal from '../../components/common/Modal.jsx'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import * as ms from '../../services/metricsService.js'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'
import { saveBlob } from '../../utils/download.js'
import { formatDateTime } from '../../utils/format.js'

const FIELD =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]
// Türkiye 2016'dan beri yıl boyu UTC+3 kullanır.
const LOCAL_OFFSET_HOURS = 3

/** Saat gece yarısını aşarsa haftalık planın günü de kayar. Günlük planda gün yoktur. */
function shiftPlan({ frequency, hour, weekday }, by) {
  const moved = Number(hour) + by
  const days = Math.floor(moved / 24)
  return {
    hour: moved - days * 24,
    weekday: frequency === 'weekly' ? (Number(weekday ?? 1) + days + 7) % 7 : weekday,
  }
}
export const toLocalPlan = (plan) => shiftPlan(plan, LOCAL_OFFSET_HOURS)
export const toUtcPlan = (plan) => shiftPlan(plan, -LOCAL_OFFSET_HOURS)

/** Sihirbaz çalışma kopyası -> gövde (saf, testli). */
export function toReportBody(f) {
  const plan = toUtcPlan(f)
  const params = {}
  if (f.kind === 'metrics_xlsx') params.days = Number(f.days) || 30
  if (f.kind === 'defects_xlsx') params.openOnly = Boolean(f.openOnly)
  if (f.kind === 'cycle_progress_xlsx') params.cycleId = f.cycleId
  return {
    name: f.name.trim(),
    kind: f.kind,
    frequency: f.frequency,
    ...(f.frequency === 'weekly' ? { weekday: plan.weekday } : {}),
    hour: plan.hour,
    params,
    recipients: f.recipients,
  }
}
export const emptyReport = () => ({
  name: '',
  kind: 'metrics_xlsx',
  frequency: 'daily',
  weekday: 1,
  hour: 7,
  days: 30,
  openOnly: true,
  cycleId: '',
  recipients: [],
})
export const reportValid = (f) =>
  f.name.trim().length > 0 &&
  f.recipients.length > 0 &&
  (f.kind !== 'cycle_progress_xlsx' || Boolean(f.cycleId))

function ReportDialog({ open, onClose, onSaved, initial }) {
  const { t } = useLang()
  const { projectId, assignees } = useApp()
  const [f, setF] = useState(emptyReport())
  const [plans, setPlans] = useState([])
  const [planId, setPlanId] = useState('')
  const [cycles, setCycles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setError('')
    setF(initial ? { ...emptyReport(), ...initial } : emptyReport())
  }, [open, initial])
  useEffect(() => {
    if (!open || f.kind !== 'cycle_progress_xlsx') return
    vs.listPlans(projectId)
      .then((r) => setPlans(r?.data || []))
      .catch(() => {})
  }, [open, f.kind, projectId])
  useEffect(() => {
    if (!planId) return setCycles([])
    vs.getPlan(projectId, planId)
      .then((p) => setCycles(p?.cycles || []))
      .catch(() => setCycles([]))
  }, [planId, projectId])
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const toggleRec = (id) =>
    setF((x) => ({
      ...x,
      recipients: x.recipients.includes(id)
        ? x.recipients.filter((r) => r !== id)
        : [...x.recipients, id],
    }))
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const body = toReportBody(f)
      if (initial?.id) await ms.updateScheduledReport(projectId, initial.id, body)
      else await ms.createScheduledReport(projectId, body)
      onSaved()
    } catch (err) {
      setError(
        err?.code === 'INVALID_RECIPIENT'
          ? t('s10.rep.badRecipient', { n: (err.data?.missing || []).length })
          : errorText(err, t, t('form.saveError')),
      )
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={initial?.id ? t('s10.rep.edit') : t('s10.rep.new')}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!reportValid(f)}
            data-testid="rep-save"
          >
            {t('s10.rep.save')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block text-xs font-semibold text-ui-text-2">
          {t('s10.rep.name')}
          <input
            className={FIELD}
            value={f.name}
            maxLength={120}
            onChange={set('name')}
            data-testid="rep-name"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('s10.rep.kind')}
            <select className={FIELD} value={f.kind} onChange={set('kind')} data-testid="rep-kind">
              {ms.REPORT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`s10.rep.kind.${k}`)}
                </option>
              ))}
            </select>
          </label>
          {f.kind === 'metrics_xlsx' && (
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('s10.rep.days')}
              <input
                type="number"
                min={2}
                max={365}
                className={FIELD}
                value={f.days}
                onChange={set('days')}
              />
            </label>
          )}
          {f.kind === 'defects_xlsx' && (
            <label className="mt-5 inline-flex items-center gap-1.5 text-[13px] text-ui-text-2">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                checked={f.openOnly}
                onChange={(e) => setF({ ...f, openOnly: e.target.checked })}
              />
              {t('s10.rep.openOnly')}
            </label>
          )}
          {f.kind === 'cycle_progress_xlsx' && (
            <>
              <label className="block text-xs font-semibold text-ui-text-2">
                {t('s10.rep.plan')}
                <select
                  className={FIELD}
                  value={planId}
                  onChange={(e) => setPlanId(e.target.value)}
                  data-testid="rep-plan"
                >
                  <option value="">—</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-ui-text-2">
                {t('s10.rep.cycle')}
                <select
                  className={FIELD}
                  value={f.cycleId}
                  onChange={set('cycleId')}
                  data-testid="rep-cycle"
                >
                  <option value="">—</option>
                  {cycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('s10.rep.frequency')}
            <select
              className={FIELD}
              value={f.frequency}
              onChange={set('frequency')}
              data-testid="rep-frequency"
            >
              <option value="daily">{t('s10.rep.freq.daily')}</option>
              <option value="weekly">{t('s10.rep.freq.weekly')}</option>
            </select>
          </label>
          {f.frequency === 'weekly' && (
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('s10.rep.weekday')}
              <select
                className={FIELD}
                value={f.weekday}
                onChange={set('weekday')}
                data-testid="rep-weekday"
              >
                {WEEKDAYS.map((d) => (
                  <option key={d} value={d}>
                    {t(`s10.rep.wd.${d}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('s10.rep.hour')}
            <select className={FIELD} value={f.hour} onChange={set('hour')} data-testid="rep-hour">
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('s10.rep.recipients')}
          </legend>
          <div className="grid max-h-40 gap-0.5 overflow-auto rounded-md border border-ui-line p-2 sm:grid-cols-2">
            {(assignees || []).map((u) => (
              <label
                key={u.id}
                className="inline-flex items-center gap-1.5 text-[13px] text-ui-text-2"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand-600"
                  checked={f.recipients.includes(u.id)}
                  onChange={() => toggleRec(u.id)}
                  data-testid={`rep-rcpt-${u.id}`}
                />
                {u.name}
              </label>
            ))}
          </div>
          <p className="mt-1 text-[12px] text-ui-text-3">{t('s10.rep.recipientsHint')}</p>
        </fieldset>
        {error && (
          <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="rep-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function ScheduledReportsPage() {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { projectId } = useApp()
  const { isProjectLead } = useAuth()
  const [params] = useSearchParams()
  const focusId = params.get('report')
  const [gen, setGen] = useState({ loading: true, rows: [], error: '' })
  const [sch, setSch] = useState({ loading: true, rows: [], error: '' })
  const [dlg, setDlg] = useState(null) // null | {} | schedule
  const [del, setDel] = useState(null)
  const [inspect, setInspect] = useState(null)
  const [pending, setPending] = useState(null)
  const [downloads, setDownloads] = useState([])
  const inspected = sch.rows.find((row) => row.id === inspect?.id)
  const askRun = (s) => setInspect({ id: s.id, run: true })
  const edit = (s) => {
    const plan = toLocalPlan(s)
    setDlg({
      id: s.id,
      name: s.name,
      kind: s.kind,
      frequency: s.frequency,
      weekday: plan.weekday ?? 1,
      hour: plan.hour,
      days: s.params?.days ?? 30,
      openOnly: s.params?.openOnly !== false,
      cycleId: s.params?.cycleId || '',
      recipients: s.recipients || [],
    })
  }
  const at = (value) => (value && Number.isFinite(Date.parse(value)) ? formatDateTime(value) : '—')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const loadGen = useCallback(async () => {
    try {
      const r = await ms.listGeneratedReports(projectId)
      setGen({ loading: false, rows: r?.data || [], error: '' })
    } catch (err) {
      setGen({ loading: false, rows: [], error: errorText(err, t, t('s10.rep.loadError')) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])
  const loadSch = useCallback(async () => {
    try {
      const r = await ms.listScheduledReports(projectId)
      setSch({ loading: false, rows: r?.data || [], error: '' })
    } catch (err) {
      setSch({ loading: false, rows: [], error: errorText(err, t, t('s10.rep.loadError')) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])
  useEffect(() => {
    loadGen()
    loadSch()
  }, [loadGen, loadSch])

  const download = async (r) => {
    if (downloads.includes(r.id)) return
    setDownloads((ids) => [...ids, r.id])
    setError('')
    try {
      const f = await ms.downloadGeneratedReport(projectId, r.id)
      saveBlob(f.blob, f.filename || r.fileName || 'rapor.xlsx')
    } catch (err) {
      setError(errorText(err, t, t('s10.rep.downloadError')))
    } finally {
      setDownloads((ids) => ids.filter((id) => id !== r.id))
    }
  }
  const run = async (s) => {
    if (!isProjectLead || pending || !inspect?.run || inspect.id !== s.id) return
    setPending(s.id)
    setInspect(null)
    setError('')
    setNotice('')
    try {
      const r = await ms.runScheduledReport(projectId, s.id)
      setNotice(t('s10.rep.ran', { produced: r?.produced ?? 0, skipped: r?.skipped ?? 0 }))
      await Promise.all([loadGen(), loadSch()])
    } catch (err) {
      setError(errorText(err, t, t('s10.rep.runError')))
    } finally {
      setPending(null)
    }
  }
  const toggle = async (s) => {
    if (!isProjectLead || pending) return
    setPending(s.id)
    setError('')
    try {
      await ms.updateScheduledReport(projectId, s.id, { isActive: !s.isActive })
      await loadSch()
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setPending(null)
    }
  }
  const when = (s) => {
    const { hour, weekday } = toLocalPlan(s)
    const h = String(hour).padStart(2, '0')
    return s.frequency === 'weekly'
      ? t('s10.rep.whenWeekly', { d: t(`s10.rep.wd.${weekday}`), h })
      : t('s10.rep.whenDaily', { h })
  }

  return (
    <div className="space-y-3" data-testid="reports-page">
      <div className="gx-page-bar">
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('s10.rep.title')}</h1>
      </div>
      {notice && (
        <p role="status" className="text-[13px] font-medium text-ui-ok" data-testid="rep-notice">
          {notice}
        </p>
      )}
      {(error || gen.error || sch.error) && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="reports-error">
          {error || gen.error || sch.error}
        </p>
      )}

      <section aria-label={t('s10.rep.mine')} data-testid="generated-reports">
        <h2 className="mb-1 text-[13px] font-bold text-ui-text">{t('s10.rep.mine')}</h2>
        <p className="mb-2 text-[12px] text-ui-text-3">{t('s10.rep.mineHint')}</p>
        {!gen.loading && gen.rows.length === 0 ? (
          <EmptyState title={t('s10.rep.noneGenerated')} />
        ) : (
          <ul className="divide-y divide-ui-line rounded-md border border-ui-line">
            {gen.rows.map((r) => (
              <li
                {...actionTarget}
                key={r.id}
                data-testid="generated-row"
                aria-current={focusId === r.id ? 'true' : undefined}
                className={`flex flex-wrap items-center gap-2 px-3 py-2 text-[13px] ${focusId === r.id ? 'bg-ui-accent-soft/40' : ''}`}
              >
                <span className="font-semibold">{r.fileName}</span>
                <Badge tone="neutral">{t(`s10.rep.kind.${r.kind}`)}</Badge>
                <span className="text-xs text-ui-text-3">{formatDateTime(r.createdAt)}</span>
                <Button
                  size="sm"
                  className="ml-auto"
                  onClick={() => download(r)}
                  data-context-delegate=""
                  loading={downloads.includes(r.id)}
                  data-testid="generated-download"
                >
                  {t('s10.rep.download')}
                </Button>
                <ContextActions
                  label={r.fileName || t(`s10.rep.kind.${r.kind}`)}
                  items={[
                    {
                      key: 'download',
                      label: en ? 'Download report' : 'Raporu indir',
                      disabled: downloads.includes(r.id),
                      onSelect: () => download(r),
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label={t('s10.rep.scheduled')} data-testid="scheduled-reports">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-bold text-ui-text">{t('s10.rep.scheduled')}</h2>
          {isProjectLead && (
            <Button variant="soft" onClick={() => setDlg({})} data-testid="rep-new">
              {t('s10.rep.new')}
            </Button>
          )}
        </div>
        {!sch.loading && sch.rows.length === 0 ? (
          <EmptyState
            title={t('s10.rep.noneScheduled')}
            hint={isProjectLead ? t('s10.rep.noneHint') : null}
          />
        ) : (
          <ul className="space-y-2">
            {sch.rows.map((s) => (
              <li
                {...actionTarget}
                key={s.id}
                data-testid="schedule-row"
                data-active={s.isActive ? 'true' : 'false'}
                className="rounded-lg border border-ui-line bg-ui-surface p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ui-text">{s.name}</span>
                  <Badge tone="info">{t(`s10.rep.kind.${s.kind}`)}</Badge>
                  <span className="text-xs text-ui-text-2">{when(s)}</span>
                  {!s.isActive && <Badge tone="neutral">{t('s10.rep.inactive')}</Badge>}
                  <span className="ml-auto text-xs text-ui-text-3">
                    {t('s10.rep.recipientsN', { n: (s.recipients || []).length })}
                  </span>
                  <ContextActions
                    label={s.name}
                    items={[
                      {
                        key: 'status',
                        label: en ? 'Show run status' : 'Çalışma durumunu göster',
                        onSelect: () => setInspect({ id: s.id }),
                      },
                      isProjectLead && {
                        key: 'edit',
                        label: en ? 'Edit schedule' : 'Zamanlamayı düzenle',
                        disabled: pending === s.id,
                        onSelect: () => edit(s),
                      },
                      isProjectLead && {
                        key: 'run',
                        label: t('s10.rep.runNow'),
                        disabled: Boolean(pending),
                        onSelect: () => askRun(s),
                      },
                      isProjectLead && {
                        key: 'toggle',
                        label: s.isActive ? (en ? 'Pause' : 'Duraklat') : t('s10.rep.activate'),
                        disabled: Boolean(pending),
                        onSelect: () => toggle(s),
                      },
                      isProjectLead && {
                        key: 'delete',
                        label: en ? 'Delete schedule' : 'Zamanlamayı sil',
                        disabled: pending === s.id,
                        danger: true,
                        separatorBefore: true,
                        onSelect: () => setDel(s),
                      },
                    ]}
                  />
                </div>
                <p className="mt-1 text-[12px] text-ui-text-3" data-testid="schedule-status">
                  {t('s10.rep.last')}: {s.lastRunAt ? formatDateTime(s.lastRunAt) : '—'}
                  {s.lastStatus ? ` · ${s.lastStatus}` : ''}
                  {s.lastError ? ` · ${s.lastError}` : ''} · {t('s10.rep.next')}:{' '}
                  {s.nextRunAt ? formatDateTime(s.nextRunAt) : '—'}
                </p>
                {isProjectLead && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      data-context-delegate=""
                      disabled={Boolean(pending)}
                      onClick={() => askRun(s)}
                      data-testid="rep-run"
                    >
                      {t('s10.rep.runNow')}
                    </Button>
                    <Button
                      size="sm"
                      disabled={pending === s.id}
                      onClick={() => edit(s)}
                      data-testid="rep-edit"
                    >
                      {t('s10.rep.edit')}
                    </Button>
                    <Button
                      size="sm"
                      disabled={Boolean(pending)}
                      onClick={() => toggle(s)}
                      data-testid="rep-toggle"
                    >
                      {s.isActive ? t('s10.rep.deactivate') : t('s10.rep.activate')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={pending === s.id}
                      onClick={() => setDel(s)}
                      data-testid="rep-delete"
                    >
                      {t('s10.rep.delete')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {inspected && (!inspect.run || isProjectLead) && (
        <Modal
          open
          title={inspect.run ? t('s10.rep.runNow') : en ? 'Run Status' : 'Çalışma Durumu'}
          onClose={() => setInspect(null)}
          footer={
            inspect.run && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="primary"
                  disabled={Boolean(pending)}
                  data-testid="rep-run-confirm"
                  onClick={() => run(inspected)}
                >
                  {t('s10.rep.runNow')}
                </Button>
                <Button onClick={() => setInspect(null)}>{t('form.cancel')}</Button>
              </div>
            )
          }
        >
          <div className="space-y-2 break-words text-sm text-ui-text">
            <p className="font-semibold">
              {inspected.name} ·{' '}
              {t('s10.rep.recipientsN', { n: inspected.recipients?.length ?? 0 })}
            </p>
            <p>
              {t('s10.rep.last')} · {at(inspected.lastRunAt)} · {inspected.lastStatus || '—'}
            </p>
            {inspected.lastError && <p className="text-ui-err">{inspected.lastError}</p>}
            <p>
              {t('s10.rep.next')} ·{' '}
              {inspected.isActive ? at(inspected.nextRunAt) : t('s10.rep.inactive')}
            </p>
          </div>
        </Modal>
      )}
      <ReportDialog
        open={Boolean(dlg && isProjectLead)}
        initial={dlg?.id ? dlg : null}
        onClose={() => setDlg(null)}
        onSaved={async () => {
          setDlg(null)
          await loadSch()
        }}
      />
      <ReasonModal
        open={Boolean(del && isProjectLead)}
        onClose={() => setDel(null)}
        onConfirm={async (reason) => {
          await ms.deleteScheduledReport(projectId, del.id, reason)
          setDel(null)
          await loadSch()
        }}
        title={t('s10.rep.deleteTitle')}
        itemLabel={del?.name}
        confirmLabel={t('s10.rep.delete')}
      />
    </div>
  )
}
