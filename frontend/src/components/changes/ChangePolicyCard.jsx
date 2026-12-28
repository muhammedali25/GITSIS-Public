// ============================================================================
//  ChangePolicyCard.jsx — Proje ayarları: değişiklik politikası (12 §0.2). Şüpheli yayılımı (doğrudan /
//  zincirleme + derinlik), "imzalı baseline'daki öğe için talep zorunlu" ve "kapanış için yeniden onay".
//  Okuma her üyeye; değiştirmek proje liderine (gerekçe zorunlu).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import FormCard from '../common/FormCard.jsx'
import { ROW, ROWS } from '../common/pageClasses.js'
import { Button, Field, Input, Select } from '../ui/index.js'
import { getChangePolicy, putChangePolicy } from '../../services/changeService.js'
import { errorText } from '../../utils/errors.js'
import { reasonOk } from './crUtils.js'

export const POLICY_FIELDS = [
  'suspectPropagation',
  'suspectMaxDepth',
  'changeRequiresRequest',
  'changeRequestCloseRequiresApproval',
]

// İki alan aynı genişlikte ve sağ kenarda; yanındaki onay politikası kartıyla aynı düzen.
const CONTROL_BOX = 'w-full shrink-0 sm:w-56'

export default function ChangePolicyCard() {
  const { activeProjectId } = useProject()
  const { isProjectLead } = useAuth()
  const { t } = useLang()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!activeProjectId) return
    try {
      const p = await getChangePolicy(activeProjectId)
      setSaved(p)
      setForm(p)
    } catch (e) {
      setError(errorText(e, t))
    }
  }, [activeProjectId, t])
  useEffect(() => {
    load()
  }, [load])

  if (!form)
    return error ? (
      <p role="alert" className="card p-4 text-[13px] text-ui-err">
        {error}
      </p>
    ) : null
  const dirty = POLICY_FIELDS.some((k) => form[k] !== saved[k])
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const save = async () => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const body = { reason: reason.trim() }
      for (const k of POLICY_FIELDS) if (form[k] !== saved[k]) body[k] = form[k]
      const p = await putChangePolicy(activeProjectId, body)
      setSaved(p)
      setForm(p)
      setReason('')
      setNotice(t('cr.policy.saved'))
    } catch (e) {
      setError(errorText(e, t))
    } finally {
      setBusy(false)
    }
  }
  const ro = !isProjectLead
  const toggle = ({ id, label, hint }) => (
    <label htmlFor={`cp-${id}`} className="flex min-h-6 items-start gap-3 text-[13px] leading-5">
      <input
        id={`cp-${id}`}
        type="checkbox"
        checked={Boolean(form[id])}
        disabled={ro}
        onChange={(e) => set(id, e.target.checked)}
        data-testid={`cp-${id}`}
        className="mt-0.5 h-4 w-4 shrink-0"
      />
      <span>
        <span className="font-semibold text-ui-text">{label}</span>
        <span className="block text-xs text-ui-text-2">{hint}</span>
      </span>
    </label>
  )
  return (
    <FormCard
      id="cp-title"
      title={t('cr.policy.title')}
      help={t('cr.policy.desc')}
      intro={ro && t('cr.policy.readonly')}
      action={
        notice && (
          <span role="status" data-testid="cp-notice" className="text-[13px] text-ui-ok">
            {notice}
          </span>
        )
      }
      className="h-full"
      data-testid="change-policy"
    >
      <div className="space-y-2">
        {toggle({
          id: 'changeRequiresRequest',
          label: t('cr.policy.requires'),
          hint: t('cr.policy.requires.hint'),
        })}
        {toggle({
          id: 'changeRequestCloseRequiresApproval',
          label: t('cr.policy.closeApproval'),
          hint: t('cr.policy.closeApproval.hint'),
        })}
      </div>
      <div className={`border-t border-ui-line ${ROWS}`}>
        <label className={`text-[13px] ${ROW}`}>
          <span className="font-semibold text-ui-text">{t('cr.policy.propagation')}</span>
          <span className={CONTROL_BOX}>
            <Select
              value={form.suspectPropagation}
              disabled={ro}
              onChange={(e) => set('suspectPropagation', e.target.value)}
              aria-describedby="cp-propagation-hint"
              data-testid="cp-suspectPropagation"
            >
              <option value="direct">{t('cr.policy.direct')}</option>
              <option value="transitive">{t('cr.policy.transitive')}</option>
            </Select>
          </span>
        </label>
        <label className={`text-[13px] ${ROW}`}>
          <span className="font-semibold text-ui-text">{t('cr.policy.depth')}</span>
          <span className={CONTROL_BOX}>
            <Input
              type="number"
              min={1}
              max={50}
              disabled={ro || form.suspectPropagation !== 'transitive'}
              value={form.suspectMaxDepth}
              onChange={(e) =>
                set('suspectMaxDepth', Math.min(50, Math.max(1, Number(e.target.value) || 1)))
              }
              data-testid="cp-suspectMaxDepth"
            />
          </span>
        </label>
      </div>
      <p id="cp-propagation-hint" className="text-xs text-ui-text-2">
        {t(`cr.policy.${form.suspectPropagation}.hint`)}
      </p>
      {!ro && (
        <div className="mt-auto flex flex-wrap items-end gap-3">
          <Field label={t('cr.policy.reason')} className="min-w-0 flex-1 basis-40">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-testid="cp-reason"
            />
          </Field>
          <Button
            variant="soft"
            loading={busy}
            disabled={!dirty || !reasonOk(reason)}
            onClick={save}
            data-testid="cp-save"
          >
            {t('form.saveChanges')}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" data-testid="cp-error" className="text-[13px] text-ui-err">
          {error}
        </p>
      )}
    </FormCard>
  )
}
