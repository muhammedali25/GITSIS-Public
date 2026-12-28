// ============================================================================
//  ChangeRequestWizard.jsx — Yeni değişiklik talebi (12 §5.3 POST /change-requests, §10.3 adım 1).
//  İlk ekranda üç alan vardır: madde, yeni metni ve neden değişmesi gerektiği. Başlık seçilen
//  maddeden kurulur; geri kalan alanlar "Ayrıntı" altındadır. Talep kaydedilince gönderilir, taslak
//  kutusu işaretliyse gönderilmez. Bir öğe menüsünden, gözden geçirme bulgusundan ya da başarısız
//  test koşumundan açılırken köken ve hedef ÖN DOLU gelir.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { windowTitle } from '../../utils/uiHeading.js'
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
import { recordLabel } from '../../utils/format.js'
import { autoTitle, crErrorText } from './crUtils.js'
import ItemPicker from './ItemPicker.jsx'

const EMPTY = {
  title: null, // null: kullanıcı dokunmadı, kendiliğinden kurulur
  description: '',
  justification: '',
  category: 'requirement',
  priority: 'medium',
  originKind: 'internal',
  originRef: '',
  draft: false,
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
  const sending = useRef(false) // çift tıklama iki talep açmaz
  useEffect(() => {
    if (!open) return
    sending.current = false
    setBusy(false)
    setError('')
    setForm({
      ...EMPTY,
      title: prefill?.title || null,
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
      wanted.map(({ entityType, entityId }) => ({
        entityType,
        entityId,
        code: '',
        title: '',
        intendedChange: '',
      })),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Bağlantıyla gelen maddenin kodu ve adı kayıtlar yüklenince dolar. Bulunamayan maddenin iç kimliği
  // ekrana da başlığa da yazılmaz.
  const items = targets.map((x) => {
    const row =
      !x.code &&
      (x.entityType === 'testcase' ? testCases : requirements).find((r) => r.id === x.entityId)
    return row ? { ...x, code: row.text_id, title: recordLabel(row) } : x
  })
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const suggested = autoTitle(items, form.justification)
  const title = form.title?.trim() || suggested
  // Düğme kapalıysa nedeni yanında yazar.
  const missing = form.draft
    ? !title && t('cr.wizard.needName')
    : !targets.length
      ? t('cr.wizard.needTarget')
      : !form.justification.trim() && t('cr.wizard.needWhy')
  // Elle yazılmış bir şey varken Esc pencereyi kapatmaz.
  const typed = [
    form.title === prefill?.title ? '' : form.title,
    form.description,
    form.justification,
    ...targets.map((x) => x.intendedChange),
  ].some((x) => x?.trim())
  const submit = async () => {
    if (missing || sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const body = {
        title,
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
        submit: !form.draft,
      }
      if (prefill?.originFindingId) body.originFindingId = prefill.originFindingId
      if (prefill?.originTestRunId) body.originTestRunId = prefill.originTestRunId
      const cr = await createChangeRequest(projectId, body)
      onCreated?.(cr)
    } catch (err) {
      setError(crErrorText(err, t))
      setBusy(false)
      sending.current = false
    }
  }
  return (
    <Modal
      persistent
      dirty={typed}
      open={open}
      onClose={busy ? () => {} : onClose}
      title={windowTitle(t('cr.new'))}
      help={t('cr.wizard.sub')}
      maxWidth="max-w-2xl"
      footer={
        <>
          {missing && (
            <p
              id="cr-create-why"
              className="mr-auto min-w-0 text-xs text-ui-text-2"
              data-testid="cr-create-why"
            >
              {missing}
            </p>
          )}
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={Boolean(missing)}
            aria-describedby={missing ? 'cr-create-why' : undefined}
            data-testid="cr-create"
          >
            {t(form.draft ? 'cr.wizard.create' : 'cr.wizard.send')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => e.preventDefault()} className="space-y-4" data-testid="cr-wizard">
        <ItemPicker value={items} onChange={setTargets} label={t('cr.wizard.what')} />
        <div>
          <label htmlFor="cr-just" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('cr.wizard.why')}
          </label>
          <textarea
            id="cr-just"
            rows={2}
            value={form.justification}
            onChange={set('justification')}
            className="input"
            data-testid="cr-why"
          />
        </div>
        <details data-testid="cr-wizard-more">
          <summary className="ui-focus w-fit cursor-pointer rounded text-xs font-semibold text-ui-text-2">
            {t('cr.wizard.more')}
          </summary>
          <div className="mt-3 space-y-3">
            <Field label={t('cr.field.title')}>
              <Input
                value={form.title ?? suggested}
                placeholder={suggested}
                onChange={set('title')}
                data-testid="cr-title"
              />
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
            <div className="grid gap-3 sm:grid-cols-2">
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
                <Select
                  value={form.originKind}
                  onChange={set('originKind')}
                  data-testid="cr-origin"
                >
                  {CR_ORIGINS.map((c) => (
                    <option key={c} value={c}>
                      {t(`cr.origin.${c}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('cr.field.originRef')} help={t('cr.field.originRef.help')}>
                <Input value={form.originRef} onChange={set('originRef')} />
              </Field>
            </div>
            <label className="flex w-fit items-center gap-2 text-[13px] text-ui-text">
              <input
                type="checkbox"
                checked={form.draft}
                onChange={(e) => setForm((f) => ({ ...f, draft: e.target.checked }))}
                data-testid="cr-keep-draft"
              />
              {t('cr.wizard.keepDraft')}
            </label>
          </div>
        </details>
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
