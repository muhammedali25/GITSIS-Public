// ============================================================================
//  ProjectDeleteDialog.jsx — "Projeyi sil" onay kutusu (L30). Kalıcı silme yerine
//  önce güvenli seçenek olarak "Arşivle" sunulur; silmek için proje adı AYNEN
//  yazılır ve gerekçe girilir (sunucu gerekçeyi denetim kaydına yazar).
//  `onDelete(reason)` asenkron silmeyi yapar (hata fırlatırsa kutu açık kalır);
//  `onArchive()` arşivleme akışını başlatır.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import Modal from '../components/common/Modal.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { errorText } from '../utils/errors.js'

const MIN_LEN = 3
const MAX_LEN = 500

/** Yazılan ad proje adıyla aynı mı (baştaki/sondaki boşluk ve büyük/küçük harf farkı tolere edilmez: tam eşleşme). */
export const nameMatches = (typed, name) => String(typed || '').trim() === String(name || '').trim()

export default function ProjectDeleteDialog({ open, project, onClose, onDelete, onArchive }) {
  const { t } = useLang()
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const errorRef = useRef(null)

  // Düğme altlıkta, ileti kayan gövdenin sonunda: hata görünür alana getirilir.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error])

  useEffect(() => {
    if (!open) return
    setTyped('')
    setReason('')
    setError('')
    setBusy(false)
  }, [open, project?.id])

  const ready =
    nameMatches(typed, project?.name) && reason.trim().length >= MIN_LEN && !busy && project?.name

  const submit = async () => {
    if (!ready) return
    setBusy(true)
    setError('')
    try {
      await onDelete(reason.trim())
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('eke.del.title')}
      footer={
        <>
          <button
            type="button"
            onClick={submit}
            disabled={!ready}
            className="btn-danger"
            data-testid="reason-modal-confirm"
          >
            {t('delreason.confirm')}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="btn-secondary"
            data-testid="reason-modal-cancel"
          >
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{project?.name}</p>
        {onArchive && (
          <section
            aria-labelledby="eke-del-archive-h"
            className="space-y-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-800/60 dark:bg-emerald-950/30"
          >
            <h3
              id="eke-del-archive-h"
              className="text-sm font-bold text-emerald-900 dark:text-emerald-200"
            >
              {t('eke.del.archiveTitle')}
            </h3>
            <p className="text-sm text-emerald-900 dark:text-emerald-200">
              {t('eke.del.archiveDesc')}
            </p>
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={onArchive}
              data-testid="delete-dialog-archive"
            >
              {t('adp.archive.archive')}
            </button>
          </section>
        )}
        <section aria-labelledby="eke-del-delete-h" className="space-y-2">
          <h3 id="eke-del-delete-h" className="text-sm font-bold text-rose-700 dark:text-rose-300">
            {t('eke.del.deleteTitle')}
          </h3>
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            {t('proj.deleteWarning')}
          </div>
          <label htmlFor="eke-del-name" className="label normal-case tracking-normal">
            {t('eke.del.typeName', { name: project?.name || '' })}
          </label>
          <input
            id="eke-del-name"
            className="input"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            disabled={busy}
            data-testid="delete-dialog-name"
          />
          <label htmlFor="reason-modal-textarea" className="label">
            {t('delreason.label')}
          </label>
          <textarea
            id="reason-modal-textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={MAX_LEN}
            placeholder={t('reason.placeholder')}
            disabled={busy}
            data-testid="reason-modal-textarea"
            className="input"
          />
        </section>
        {error && (
          <div
            ref={errorRef}
            role="alert"
            data-testid="reason-modal-error"
            className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/30 dark:text-rose-300"
          >
            {error}
          </div>
        )}
      </div>
    </Modal>
  )
}
