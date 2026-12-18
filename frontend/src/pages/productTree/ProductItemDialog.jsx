// ============================================================================
//  ProductItemDialog.jsx — Kalem ekleme / düzenleme penceresi. Ad zorunlu; stok no, proje
//  önerisiyle dolar ve düzenlenebilir; Enter kaydeder. Ekleme kipinde "Kaydedince yenisini ekle"
//  onay kutusu (oturum boyunca hatırlanır) hızlı giriş içindir. Sunucu doğrulama kodları ilgili
//  alana yazılır; hata burada gösterildiği için ayrıca bildirim çıkmaz.
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import Modal from '../../components/common/Modal.jsx'
import { Button, Field, Input } from '../../components/ui/index.js'
import { errorText } from '../../utils/errors.js'

const EMPTY = { name: '', partNo: '', description: '' }
const ANOTHER_KEY = 'gitsis_pt_another'

const readAnother = () => {
  try {
    return window.sessionStorage.getItem(ANOTHER_KEY) === '1'
  } catch {
    return false
  }
}
const writeAnother = (on) => {
  try {
    window.sessionStorage.setItem(ANOTHER_KEY, on ? '1' : '0')
  } catch {
    /* depolama kapalı: yalnız bu pencere için geçerli */
  }
}

/** Hata kodunun hangi alana ait olduğu: ad, stok no ya da genel (null). */
function fieldOfErrorCode(code) {
  const c = String(code || '')
  if (/^COMPONENT_NAME/.test(c)) return 'name'
  if (/PART_NO/.test(c)) return 'partNo'
  return null
}

export default function ProductItemDialog({
  tree,
  open,
  mode = 'create',
  parentId = null,
  itemId = null,
  onClose,
}) {
  const { t } = useLang()
  const formId = useId()
  const isEdit = mode === 'edit'
  const item = isEdit ? tree.byId?.get(itemId) : null
  const effParent = isEdit ? (item?.parentId ?? null) : parentId
  const [form, setForm] = useState(EMPTY)
  const [base, setBase] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(null)
  const [another, setAnother] = useState(readAnother)
  const [suggested, setSuggested] = useState(false)
  const pendingSuggestion = useRef(null)
  const nameRef = useRef(null)

  const suggest = () => {
    const request = Promise.resolve(tree.suggestPartNo?.(effParent))
    pendingSuggestion.current = request
    request
      .then((p) => {
        if (request !== pendingSuggestion.current || !p) return
        setSuggested(true)
        setForm((f) => ({ ...f, partNo: p }))
        setBase((b) => ({ ...b, partNo: p }))
      })
      .catch(() => {})
  }

  useEffect(() => {
    if (!open) return undefined
    const start = isEdit
      ? {
          name: item?.name || '',
          partNo: item?.partNo || '',
          description: item?.description || '',
        }
      : EMPTY
    setForm(start)
    setBase(start)
    setErrors({})
    setBusy(false)
    setAdded(null)
    setSuggested(false)
    if (!isEdit) suggest()
    return () => {
      pendingSuggestion.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, itemId, parentId])

  useEffect(() => {
    if (!open || !added) return undefined
    nameRef.current?.focus()
    const timer = setTimeout(() => setAdded(null), 4000)
    return () => clearTimeout(timer)
  }, [open, added])

  const set = (field) => (e) => {
    if (field === 'partNo') {
      pendingSuggestion.current = null
      setSuggested(false)
    }
    setForm((f) => ({ ...f, [field]: e.target.value }))
    setErrors((er) => ({ ...er, [field]: undefined, form: undefined }))
  }

  const submit = async () => {
    if (busy) return
    const name = form.name.trim()
    if (!name) {
      setErrors({ name: t('ptp.err.nameRequired') })
      nameRef.current?.focus()
      return
    }
    const values = { name, partNo: form.partNo.trim(), description: form.description.trim() }
    setBusy(true)
    setErrors({})
    try {
      if (isEdit) {
        const patch = {}
        for (const k of Object.keys(values)) if (values[k] !== (base[k] || '')) patch[k] = values[k]
        if (Object.keys(patch).length > 0) await tree.update(itemId, patch, { inline: true })
        onClose?.()
      } else {
        await tree.create({ ...values, parentId: effParent }, { inline: true })
        if (another) {
          setForm(EMPTY)
          setBase(EMPTY)
          setAdded({ name })
          setSuggested(false)
          suggest()
        } else onClose?.()
      }
    } catch (err) {
      const field = fieldOfErrorCode(err?.code)
      const text = errorText(err, t, t('form.saveError'))
      setErrors(field ? { [field]: text } : { form: text })
    } finally {
      setBusy(false)
    }
  }

  const dirty =
    form.name !== base.name || form.partNo !== base.partNo || form.description !== base.description
  const parentItem = effParent ? tree.byId?.get(effParent) : null
  let trail = []
  if (parentItem) {
    trail = (tree.pathOf?.(effParent) || []).slice()
    if (trail[trail.length - 1]?.id !== effParent) trail.push(parentItem)
  }
  const parentText = trail.length ? trail.map((p) => p.name).join(' › ') : t('ptp.it.rootParent')

  return (
    <Modal
      persistent
      dirty={dirty}
      open={open}
      onClose={busy ? () => {} : onClose}
      title={isEdit ? t('ptp.it.editTitle') : t('ptp.it.createTitle')}
      maxWidth="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={busy}
            data-testid="ptp-save"
          >
            {t('ptp.it.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <p className="text-xs text-ui-text-3" data-testid="ptp-parent">
          <span className="font-semibold text-ui-text-2">{t('ptp.it.parent')}: </span>
          {parentText}
        </p>
        <Field label={t('ptp.it.name')} error={errors.name}>
          <Input
            ref={nameRef}
            autoFocus
            value={form.name}
            onChange={set('name')}
            maxLength={200}
            disabled={busy}
          />
        </Field>
        <Field
          label={t('ptp.it.partNo')}
          error={errors.partNo}
          help={suggested && t('ux262.c.suggested')}
        >
          <Input
            value={form.partNo}
            onChange={set('partNo')}
            className="font-mono"
            disabled={busy}
          />
        </Field>
        <Field label={t('ptp.it.desc')}>
          <textarea
            rows={3}
            value={form.description}
            onChange={set('description')}
            maxLength={2000}
            disabled={busy}
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text disabled:opacity-60"
          />
        </Field>
        {!isEdit && (
          <label className="inline-flex min-h-[24px] cursor-pointer items-center gap-2 text-xs text-ui-text-2">
            <input
              type="checkbox"
              checked={another}
              disabled={busy}
              onChange={(e) => {
                setAnother(e.target.checked)
                writeAnother(e.target.checked)
              }}
              data-testid="ptp-another"
              className="ui-focus h-4 w-4 rounded border-ui-field"
            />
            {t('ptp.it.another')}
          </label>
        )}
        {errors.form && (
          <p role="alert" className="text-xs font-medium text-ui-err">
            {errors.form}
          </p>
        )}
        {added && (
          <p role="status" className="break-words text-sm font-medium text-ui-text">
            {t('ptp.it.added', added)}
          </p>
        )}
      </form>
    </Modal>
  )
}
