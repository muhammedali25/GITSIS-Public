// ============================================================================
//  ApprovalPolicyCard.jsx — Proje onay politikasi (dort-goz, e-imza, asgari
//  onaylayan). PM duzenler (degisiklik gerekcesi zorunlu, denetim kaydina
//  yazilir); PM olmayanlar salt-okunur gorur. Ilke sunucuda uygulanir.
//  07-belge-onayi: onay belge duzeyindedir (dort-goz = belge sahibi kendi belgesini onaylayamaz;
//  asgari onaylayan = belgenin onaylayan listesindeki en az kisi). "Onaydan once kapali gozden
//  gecirme" secenegi kalkti; kayitta bu alan GONDERILMEZ (sunucu tanimsiz alani degistirmez).
//  Sade kart: her ayar tek satır; açıklamalar ipucundadır (Tooltip). Kalite kapısı belge onay
//  kararında da uygulanır (409 QUALITY_REQUIRED, Tur 3 sözleşmesi).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { IconLoader } from './Icons.jsx'
import { Tooltip } from '../ui/index.js'
import { useProject } from '../../context/ProjectContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getApprovalPolicy, setApprovalPolicy } from '../../services/dataService.js'

const MIN_REASON = 3
export const NOTE_POLICIES = ['never', 'approved_documents', 'always']

/** Ayar adı; açıklaması ipucunda (görünür paragraf yok). */
function Name({ label, hint }) {
  return (
    <Tooltip label={hint}>
      <span className="font-semibold text-slate-800 underline decoration-dotted underline-offset-2 dark:text-slate-100">
        {label}
      </span>
    </Tooltip>
  )
}

function Toggle({ id, checked, disabled, onChange, label, hint }) {
  return (
    <label htmlFor={id} className="flex min-h-6 items-center gap-3 text-sm">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        data-testid={id}
        className="h-4 w-4 rounded border-slate-300"
      />
      <Name label={label} hint={hint} />
    </label>
  )
}

export default function ApprovalPolicyCard() {
  const { activeProjectId } = useProject()
  const { isProjectLead } = useAuth()
  const { t } = useLang()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  // Proje degisince/yeniden yuklemede bayat yaniti yoksay (yaris korumasi).
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    if (!activeProjectId) {
      setLoading(false)
      return
    }
    const seq = ++loadSeq.current
    setLoading(true)
    setError('')
    try {
      const p = await getApprovalPolicy(activeProjectId)
      if (seq !== loadSeq.current) return
      const policy = {
        requireFourEyes: Boolean(p?.requireFourEyes),
        requireSignature: Boolean(p?.requireSignature),
        minApprovers: Number(p?.minApprovers) || 1,
        baselineRequiresApproved: Boolean(p?.baselineRequiresApproved),
        // Aşama 6 (14 §11.2): kalite onay kapısı ve değişiklik notu politikası.
        approvalRequiresQuality: Boolean(p?.approvalRequiresQuality),
        changeNoteRequired: NOTE_POLICIES.includes(p?.changeNoteRequired)
          ? p.changeNoteRequired
          : 'never',
      }
      setSaved(policy)
      setForm(policy)
      setReason('')
      setNotice('')
      setError('')
    } catch (e) {
      if (seq !== loadSeq.current) return
      // Baska projenin politikasi bu projede gorunmesin.
      setSaved(null)
      setForm(null)
      setError(e?.message || t('policy.loadError'))
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [activeProjectId, t])

  useEffect(() => {
    load()
    return () => {
      loadSeq.current += 1
    }
  }, [load])

  if (!form) {
    if (loading) {
      return (
        <div
          className="card flex items-center gap-3 p-5 text-sm text-slate-500"
          role="status"
          data-testid="policy-loading"
        >
          <IconLoader size={16} className="animate-spin" />
          {t('policy.loading')}
        </div>
      )
    }
    return (
      <div
        role="alert"
        className="card flex flex-wrap items-center justify-between gap-3 p-5 text-sm text-rose-600 dark:text-rose-300"
        data-testid="policy-load-error"
      >
        <span>{error || t('policy.loadError')}</span>
        <button type="button" className="btn-secondary" onClick={load} data-testid="policy-retry">
          {t('app.retry')}
        </button>
      </div>
    )
  }

  const dirty =
    form.requireFourEyes !== saved.requireFourEyes ||
    form.requireSignature !== saved.requireSignature ||
    form.minApprovers !== saved.minApprovers ||
    form.baselineRequiresApproved !== saved.baselineRequiresApproved ||
    form.approvalRequiresQuality !== saved.approvalRequiresQuality ||
    form.changeNoteRequired !== saved.changeNoteRequired
  const minOk = Number.isInteger(form.minApprovers) && form.minApprovers >= 1
  const reasonOk = reason.trim().length >= MIN_REASON

  const save = async (e) => {
    e.preventDefault()
    if (!dirty || !minOk || !reasonOk || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await setApprovalPolicy(activeProjectId, { ...form, reason: reason.trim() })
      setSaved(form)
      setReason('')
      setNotice(t('policy.saved'))
    } catch (err) {
      setError(err?.message || t('form.saveError'))
    } finally {
      setBusy(false)
    }
  }

  const ro = !isProjectLead

  return (
    <form onSubmit={save} className="card space-y-4 p-5" data-testid="approval-policy">
      <div className="flex flex-wrap items-baseline gap-2">
        <Tooltip label={t('bo.policy.desc')}>
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
            {t('policy.title')}
          </h3>
        </Tooltip>
        {ro && (
          <span className="text-xs text-slate-500 dark:text-slate-400" data-testid="policy-ro">
            {t('policy.readOnly')}
          </span>
        )}
      </div>
      <Toggle
        id="policy-four-eyes"
        checked={form.requireFourEyes}
        disabled={ro}
        onChange={(v) => setForm({ ...form, requireFourEyes: v })}
        label={t('policy.fourEyes')}
        hint={t('bo.policy.fourEyesHint')}
      />
      <Toggle
        id="policy-signature"
        checked={form.requireSignature}
        disabled={ro}
        onChange={(v) => setForm({ ...form, requireSignature: v })}
        label={t('policy.signature')}
        hint={t('bo.policy.signatureHint')}
      />
      <Toggle
        id="policy-baseline-requires-approved"
        checked={form.baselineRequiresApproved}
        disabled={ro}
        onChange={(v) => setForm({ ...form, baselineRequiresApproved: v })}
        label={t('policy.baselineRequiresApproved')}
        hint={t('policy.baselineRequiresApprovedHint')}
      />
      <Toggle
        id="policy-requires-quality"
        checked={form.approvalRequiresQuality}
        disabled={ro}
        onChange={(v) => setForm({ ...form, approvalRequiresQuality: v })}
        label={t('policy.requiresQuality')}
        hint={t('policy.requiresQualityHint')}
      />
      <label className="flex flex-wrap items-center gap-3 text-sm">
        <Name label={t('policy.changeNote')} hint={t('policy.changeNoteHint')} />
        <select
          value={form.changeNoteRequired}
          disabled={ro}
          onChange={(e) => setForm({ ...form, changeNoteRequired: e.target.value })}
          data-testid="policy-change-note"
          className="input w-auto"
        >
          {NOTE_POLICIES.map((p) => (
            <option key={p} value={p}>
              {t(`policy.changeNote.${p}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-wrap items-center gap-3 text-sm">
        <Name
          label={t('policy.minApprovers')}
          hint={t('bo.policy.minApproversHint', { n: minOk ? form.minApprovers : 1 })}
        />
        <input
          type="number"
          min={1}
          step={1}
          value={Number.isNaN(form.minApprovers) ? '' : form.minApprovers}
          disabled={ro}
          onChange={(e) => setForm({ ...form, minApprovers: e.target.valueAsNumber })}
          data-testid="policy-min-approvers"
          className="input w-24"
        />
      </label>
      {!ro && (
        <>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
            {t('policy.reason')}
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('policy.reasonPh')}
              data-testid="policy-reason"
              className="input mt-1 w-full"
            />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="btn-primary"
              disabled={busy || !dirty || !minOk || !reasonOk}
              data-testid="policy-save"
            >
              {t('policy.save')}
            </button>
            {notice && (
              <span data-testid="policy-notice" className="text-sm text-emerald-600">
                {notice}
              </span>
            )}
          </div>
        </>
      )}
      {error && (
        <p role="alert" data-testid="policy-error" className="text-sm text-rose-600">
          {error}
        </p>
      )}
    </form>
  )
}
