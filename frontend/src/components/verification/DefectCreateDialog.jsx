// ============================================================================
//  DefectCreateDialog.jsx — "Kusur aç" (16 §5): başarısız koşumdan (`testRunId`) ya da testten
//  (`testCaseId`) kusur kaydı. İki adım: (1) önem + isteğe bağlı başlık / açıklama → POST /defects
//  (boş bırakılan alanları sunucu koşumdan doldurur: başlık, açıklama, ilk başarısız adım, bağlar);
//  (2) dönen kayıt formda gösterilir ve düzenlenebilir (PATCH), "Kusuru aç" ile kusur sayfasına gidilir.
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { Button } from '../ui/index.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'

const FIELD =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'

export default function DefectCreateDialog({
  open,
  onClose,
  testRunId = null,
  testCaseId = null,
  onCreated,
  onOpenDefect,
}) {
  const { t } = useLang()
  const { projectId } = useApp()
  const [severity, setSeverity] = useState('major')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [created, setCreated] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setSeverity('major')
    setTitle('')
    setDescription('')
    setCreated(null)
    setError('')
    setBusy(false)
  }, [open, testRunId, testCaseId])

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const body = {
        ...(testRunId ? { testRunId } : { testCaseId }),
        severity,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      }
      const d = await vs.createDefect(projectId, body)
      setCreated(d)
      setTitle(d.title || '')
      setDescription(d.description || '')
      onCreated?.(d)
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const d = await vs.updateDefect(projectId, created.id, {
        title: title.trim(),
        description,
        severity,
        expectedVersion: created.version,
      })
      setCreated(d)
      onCreated?.(d)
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
      title={created ? `${created.code} — ${t('s10.def.created')}` : t('s10.def.open')}
      subtitle={created ? undefined : t('s10.def.openHint')}
      maxWidth="max-w-xl"
      footer={
        created ? (
          <>
            {onOpenDefect && (
              <Button
                variant="primary"
                onClick={() => onOpenDefect(created)}
                data-testid="defect-goto"
              >
                {t('s10.def.goto')}
              </Button>
            )}
            <Button onClick={save} loading={busy} data-testid="defect-save">
              {t('s10.def.saveEdits')}
            </Button>
            <Button onClick={onClose} disabled={busy}>
              {t('common.close')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="primary" onClick={create} loading={busy} data-testid="defect-create">
              {t('s10.def.openBtn')}
            </Button>
            <Button onClick={onClose} disabled={busy}>
              {t('form.cancel')}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-3">
        {created && (
          <p
            role="status"
            className="rounded-md border border-ui-ok/40 bg-ui-ok-bg px-3 py-2 text-[13px] text-ui-text"
            data-testid="defect-created"
          >
            {t('s10.def.createdNote', { code: created.code })}
          </p>
        )}
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.def.severity')}
          </span>
          <select
            className={`${FIELD} h-8`}
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            data-testid="defect-severity"
          >
            {vs.DEFECT_SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {t(`s10.def.sev.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.def.fieldTitle')}
          </span>
          <input
            className={`${FIELD} h-8`}
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={created ? undefined : t('s10.def.autoFill')}
            data-testid="defect-title"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.def.description')}
          </span>
          <textarea
            rows={5}
            className={`${FIELD} p-2`}
            value={description}
            maxLength={8000}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={created ? undefined : t('s10.def.autoFill')}
            data-testid="defect-description"
          />
        </label>
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="defect-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
