// ============================================================================
//  GlossaryForm.jsx  —  Sozluk terimi olustur / duzenle.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import TextIdField from '../common/TextIdField.jsx'
import { textIdChange } from '../../utils/textIdChange.js'
import { errorText } from '../../utils/errors.js'

export default function GlossaryForm({ open, onClose, editing, initial = null }) {
  const { addGlossary, editGlossary } = useApp()
  const { t } = useLang()
  const [form, setForm] = useState({ term: '', definition: '' })
  const [error, setError] = useState(null)
  const termInvalid = error?.field === 'term'
  const [saving, setSaving] = useState(false)
  const isEdit = Boolean(editing)
  const baseline = useRef('')

  useEffect(() => {
    if (!open) return
    setError(null)
    const next = {
      ...(editing && { text_id: editing.text_id }),
      term: editing?.term || initial?.term || '',
      definition: editing?.definition || initial?.definition || '',
    }
    setForm(next)
    baseline.current = JSON.stringify(next)
  }, [open, editing, initial])

  const dirty = open && JSON.stringify(form) !== baseline.current
  const { requestClose, dialog: guardDialog } = useUnsavedGuard({ open, dirty, onClose })

  const set = (key) => (e) => {
    const value = e.target.value
    setForm((f) => ({ ...f, [key]: value }))
    if (key === 'term' && termInvalid && value.trim()) setError(null)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.term.trim()) return setError({ field: 'term' })
    setSaving(true)
    try {
      if (isEdit)
        await editGlossary(editing.id, {
          term: form.term,
          definition: form.definition,
          ...textIdChange(editing.text_id, form.text_id),
        })
      else await addGlossary(form)
      onClose()
    } catch (err) {
      setError({ message: errorText(err, t, t('form.saveError')) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={requestClose}
      title={isEdit ? t('glo.editTitle') : t('glo.newTitle')}
      subtitle={isEdit ? editing?.text_id : t('glo.fill')}
      footer={
        <>
          <button
            type="submit"
            form="glo-form"
            disabled={saving}
            className="btn-primary disabled:opacity-60"
          >
            {saving ? t('form.saving') : isEdit ? t('form.saveChanges') : t('form.createTerm')}
          </button>
          <button type="button" onClick={requestClose} className="btn-secondary">
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <form id="glo-form" onSubmit={handleSubmit} className="space-y-4">
        <TextIdField original={editing?.text_id} value={form.text_id} onChange={set('text_id')} />
        {error && (
          <div
            id="glo-form-error"
            role="alert"
            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {termInvalid ? t('glo.termRequired') : error.message}
          </div>
        )}
        <div>
          <label className="label" htmlFor="glo-term">
            {t('glo.term')}
          </label>
          <input
            id="glo-term"
            aria-required="true"
            aria-invalid={termInvalid || undefined}
            aria-describedby={termInvalid ? 'glo-form-error' : undefined}
            className="input"
            value={form.term}
            onChange={set('term')}
            placeholder={t('glo.termPh')}
          />
        </div>
        <div>
          <label className="label" htmlFor="glo-definition">
            {t('glo.definition')}
          </label>
          <textarea
            id="glo-definition"
            className="input min-h-[96px] resize-y"
            value={form.definition}
            onChange={set('definition')}
            placeholder={t('glo.definitionPh')}
          />
        </div>
      </form>
      {guardDialog}
    </Modal>
  )
}
