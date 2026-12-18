// ============================================================================
//  ChangePolicyCard.jsx — Proje ayarları: değişiklik politikası (12 §0.2). Şüpheli yayılımı (doğrudan /
//  zincirleme + derinlik), "imzalı baseline'daki öğe için talep zorunlu" ve "kapanış için yeniden onay".
//  Okuma her üyeye; değiştirmek proje liderine (gerekçe zorunlu).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Button, Select } from '../ui/index.js'
import { getChangePolicy, putChangePolicy } from '../../services/changeService.js'
import { errorText } from '../../utils/errors.js'
import { reasonOk } from './crUtils.js'

export const POLICY_FIELDS = [
  'suspectPropagation',
  'suspectMaxDepth',
  'changeRequiresRequest',
  'changeRequestCloseRequiresApproval',
]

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
      <p role="alert" className="text-sm text-ui-err">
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
    <label htmlFor={`cp-${id}`} className="flex items-start gap-3 text-sm">
      <input
        id={`cp-${id}`}
        type="checkbox"
        checked={Boolean(form[id])}
        disabled={ro}
        onChange={(e) => set(id, e.target.checked)}
        data-testid={`cp-${id}`}
        className="mt-1 h-4 w-4"
      />
      <span>
        <span className="font-semibold text-ui-text">{label}</span>
        <span className="block text-xs text-ui-text-3">{hint}</span>
      </span>
    </label>
  )
  return (
    <section
      data-testid="change-policy"
      aria-labelledby="cp-title"
      className="rounded-lg border border-ui-line bg-ui-surface p-4"
    >
      <h2 id="cp-title" className="text-sm font-bold text-ui-text">
        {t('cr.policy.title')}
      </h2>
      <p className="text-[13px] text-ui-text-3">{t('cr.policy.desc')}</p>
      <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold text-ui-text-2">
            {t('cr.policy.propagation')}
            <Select
              value={form.suspectPropagation}
              disabled={ro}
              onChange={(e) => set('suspectPropagation', e.target.value)}
              data-testid="cp-suspectPropagation"
              className="mt-1 w-56"
            >
              <option value="direct">{t('cr.policy.direct')}</option>
              <option value="transitive">{t('cr.policy.transitive')}</option>
            </Select>
          </label>
          <label className="text-xs font-semibold text-ui-text-2">
            {t('cr.policy.depth')}
            <input
              type="number"
              min={1}
              max={50}
              disabled={ro || form.suspectPropagation !== 'transitive'}
              value={form.suspectMaxDepth}
              onChange={(e) =>
                set('suspectMaxDepth', Math.min(50, Math.max(1, Number(e.target.value) || 1)))
              }
              data-testid="cp-suspectMaxDepth"
              className="ui-focus mt-1 block h-8 w-20 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px]"
            />
          </label>
        </div>
        <p className="text-xs text-ui-text-3">{t(`cr.policy.${form.suspectPropagation}.hint`)}</p>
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
        {!ro && (
          <div className="space-y-2">
            <label htmlFor="cp-reason" className="block text-xs font-semibold text-ui-text-2">
              {t('cr.policy.reason')}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="cp-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                data-testid="cp-reason"
                className="ui-focus h-8 w-full max-w-lg rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px]"
              />
              <Button
                variant="primary"
                loading={busy}
                disabled={!dirty || !reasonOk(reason)}
                onClick={save}
                data-testid="cp-save"
              >
                {t('form.saveChanges')}
              </Button>
            </div>
          </div>
        )}
        {ro && <p className="text-xs text-ui-text-3">{t('cr.policy.readonly')}</p>}
        {error && (
          <p role="alert" data-testid="cp-error" className="text-[13px] font-medium text-ui-err">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" data-testid="cp-notice" className="text-[13px] font-medium text-ui-ok">
            {notice}
          </p>
        )}
      </div>
    </section>
  )
}
