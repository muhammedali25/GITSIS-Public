// ============================================================================
//  ChangeRequestWizard.jsx — Yeni değişiklik talebi (12 §5.3 POST /change-requests, §10.3 adım 1).
//  Başlık, açıklama, gerekçe, kategori, öncelik, köken ve kapsam hedefleri (amaçlanan değişiklikle).
//  Bir öğe menüsünden, gözden geçirme bulgusundan ya da başarısız test koşumundan açılırken köken
//  ve hedef ÖN DOLU gelir. "Hemen gönder" işaretliyse taslak değil gönderilmiş açılır.
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Field, Input, Select } from '../ui/index.js'
import {
  CR_CATEGORIES,
  CR_ORIGINS,
  CR_PRIORITIES,
  createChangeRequest,
} from '../../services/changeService.js'
import { crErrorText } from './crUtils.js'
import ItemPicker from './ItemPicker.jsx'

const EMPTY = {
  title: '',
  description: '',
  justification: '',
  category: 'requirement',
  priority: 'medium',
  originKind: 'internal',
  originRef: '',
  submit: false,
}

export default function ChangeRequestWizard({
  open,
  onClose,
  projectId,
  prefill = null,
  onCreated,
}) {
  const { t } = useLang()
  const { requirements, testCases } = useApp()
  const [form, setForm] = useState(EMPTY)
  const [targets, setTargets] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setBusy(false)
    setError('')
    setForm({
      ...EMPTY,
      title: prefill?.title || '',
      originKind: prefill?.originKind || EMPTY.originKind,
      originRef: prefill?.originRef || '',
      category: prefill?.targetType === 'testcase' ? 'test' : EMPTY.category,
    })
    const first =
      prefill?.targetType && prefill?.targetId
        ? [{ entityType: prefill.targetType, entityId: prefill.targetId }]
        : []
    const wanted = [...first, ...(prefill?.extraTargets || [])].filter(
      (x, i, a) =>
        a.findIndex((y) => y.entityType === x.entityType && y.entityId === x.entityId) === i,
    )
    setTargets(
      wanted.map(({ entityType, entityId }) => {
        const item = (entityType === 'testcase' ? testCases : requirements).find(
          (r) => r.id === entityId,
        )
        return {
          entityType,
          entityId,
          code: item?.text_id || entityId.slice(0, 8),
          title: item?.title || '',
          intendedChange: '',
        }
      }),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const valid = form.title.trim().length > 0
  const submit = async (e) => {
    e?.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      const body = {
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        justification: form.justification.trim() || undefined,
        category: form.category,
        priority: form.priority,
        originKind: form.originKind,
        originRef: form.originRef.trim() || undefined,
        targets: targets.map((x) => ({
          entityType: x.entityType,
          entityId: x.entityId,
          ...(x.intendedChange.trim() ? { intendedChange: x.intendedChange.trim() } : {}),
        })),
        submit: form.submit,
      }
      if (prefill?.originFindingId) body.originFindingId = prefill.originFindingId
      if (prefill?.originTestRunId) body.originTestRunId = prefill.originTestRunId
      const cr = await createChangeRequest(projectId, body)
      onCreated?.(cr)
    } catch (err) {
      setError(crErrorText(err, t))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('cr.new')}
      help={t('cr.wizard.sub')}
      maxWidth="max-w-2xl"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!valid}
            data-testid="cr-create"
          >
            {form.submit ? t('cr.wizard.createSubmit') : t('cr.wizard.create')}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3" data-testid="cr-wizard">
        <Field label={t('cr.field.title')}>
          <Input value={form.title} onChange={set('title')} autoFocus data-testid="cr-title" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('cr.field.category')}>
            <Select value={form.category} onChange={set('category')}>
              {CR_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`cr.category.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('cr.field.priority')}>
            <Select value={form.priority} onChange={set('priority')}>
              {CR_PRIORITIES.map((c) => (
                <option key={c} value={c}>
                  {t(`cr.priority.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('cr.field.origin')}>
            <Select value={form.originKind} onChange={set('originKind')} data-testid="cr-origin">
              {CR_ORIGINS.map((c) => (
                <option key={c} value={c}>
                  {t(`cr.origin.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t('cr.field.originRef')} help={t('cr.field.originRef.help')}>
          <Input value={form.originRef} onChange={set('originRef')} />
        </Field>
        <div>
          <label htmlFor="cr-desc" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('cr.field.description')}
          </label>
          <textarea
            id="cr-desc"
            rows={3}
            value={form.description}
            onChange={set('description')}
            className="input"
            data-testid="cr-desc"
          />
        </div>
        <div>
          <label htmlFor="cr-just" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('cr.field.justification')}
          </label>
          <textarea
            id="cr-just"
            rows={2}
            value={form.justification}
            onChange={set('justification')}
            className="input"
          />
        </div>
        <ItemPicker value={targets} onChange={setTargets} />
        <label className="flex items-center gap-2 text-[13px] text-ui-text">
          <input
            type="checkbox"
            checked={form.submit}
            onChange={(e) => setForm((f) => ({ ...f, submit: e.target.checked }))}
            data-testid="cr-submit-now"
          />
          {t('cr.wizard.submitNow')}
        </label>
        {error && (
          <p
            role="alert"
            data-testid="cr-create-error"
            className="text-[13px] font-medium text-ui-err"
          >
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
