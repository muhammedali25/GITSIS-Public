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
import FormCard from './FormCard.jsx'
import { ROW, ROWS } from './pageClasses.js'
import { Button, Field, Input, Select, Tooltip } from '../ui/index.js'
import { useProject } from '../../context/ProjectContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getApprovalPolicy, setApprovalPolicy } from '../../services/dataService.js'

const MIN_REASON = 3
export const NOTE_POLICIES = ['never', 'approved_documents', 'always']
// İki alan aynı genişlikte ve sağ kenarda.
const CONTROL_BOX = 'w-full shrink-0 sm:w-56'

/** Ayar adı; açıklaması ipucunda (görünür paragraf yok). */
function Name({ label, hint }) {
  return (
    <Tooltip label={hint}>
      <span className="cursor-help font-semibold text-ui-text">{label}</span>
    </Tooltip>
  )
}

function Toggle({ id, checked, disabled, onChange, label, hint }) {
  return (
    <label htmlFor={id} className="flex min-h-6 items-center gap-3 text-[13px]">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        data-testid={id}
        className="h-4 w-4"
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
          className="card min-h-[20rem] p-4 text-[13px] text-ui-text-2"
          role="status"
          data-testid="policy-loading"
        >
          <span className="gx-wait">{t('policy.loading')}</span>
        </div>
      )
    }
    return (
      <div
        role="alert"
        className="card flex flex-wrap items-center justify-between gap-3 p-4 text-[13px] text-ui-err"
        data-testid="policy-load-error"
      >
        <span>{error || t('policy.loadError')}</span>
        <Button onClick={load} data-testid="policy-retry">
          {t('app.retry')}
        </Button>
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
    <form onSubmit={save} className="min-w-0">
      <FormCard
        id="approval-policy-h"
        title={t('policy.title')}
        help={t('bo.policy.desc')}
        intro={ro && <span data-testid="policy-ro">{t('policy.readOnly')}</span>}
        action={
          notice && (
            <span role="status" data-testid="policy-notice" className="text-[13px] text-ui-ok">
              {notice}
            </span>
          )
        }
        className="h-full"
        data-testid="approval-policy"
      >
        <div className="space-y-2">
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
        </div>
        <div className={`border-t border-ui-line ${ROWS}`}>
          <label className={`text-[13px] ${ROW}`}>
            <Name label={t('policy.changeNote')} hint={t('policy.changeNoteHint')} />
            <span className={CONTROL_BOX}>
              <Select
                value={form.changeNoteRequired}
                disabled={ro}
                onChange={(e) => setForm({ ...form, changeNoteRequired: e.target.value })}
                data-testid="policy-change-note"
              >
                {NOTE_POLICIES.map((p) => (
                  <option key={p} value={p}>
                    {t(`policy.changeNote.${p}`)}
                  </option>
                ))}
              </Select>
            </span>
          </label>
          <label className={`text-[13px] ${ROW}`}>
            <Name
              label={t('policy.minApprovers')}
              hint={t('bo.policy.minApproversHint', { n: minOk ? form.minApprovers : 1 })}
            />
            <span className={CONTROL_BOX}>
              <Input
                type="number"
                min={1}
                step={1}
                value={Number.isNaN(form.minApprovers) ? '' : form.minApprovers}
                disabled={ro}
                onChange={(e) => setForm({ ...form, minApprovers: e.target.valueAsNumber })}
                data-testid="policy-min-approvers"
              />
            </span>
          </label>
        </div>
        {!ro && (
          <div className="mt-auto flex flex-wrap items-end gap-3">
            <Field label={t('policy.reason')} className="min-w-0 flex-1 basis-40">
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('policy.reasonPh')}
                data-testid="policy-reason"
              />
            </Field>
            <Button
              type="submit"
              variant="soft"
              loading={busy}
              disabled={!dirty || !minOk || !reasonOk}
              data-testid="policy-save"
            >
              {t('policy.save')}
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" data-testid="policy-error" className="text-[13px] text-ui-err">
            {error}
          </p>
        )}
      </FormCard>
    </form>
  )
}
