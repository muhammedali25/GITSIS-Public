// ============================================================================
//  ReasonModal.jsx  —  Silme ONCESI zorunlu gerekce (izlenebilirlik) formu.
//  DO-178C degisiklik yonetimi: veriyi GERCEKTEN silen her islem "neden
//  silindi" gerekcesini ister; bu metin backend'de Degisiklik Tarihcesi'ne
//  (AuditLog.reason) yazilir. UI/menu duzeni gibi veri SILMEYEN islemler
//  (nav grubu/sayfasi kaldirma) bu modali KULLANMAZ.
//
//  Kullanim: `onConfirm(reason)` silme cagrisini kendisi yapar (asenkron);
//  hata firlatirsa modal acik kalir ve hatayi gosterir, basarili olursa
//  cagiran taraf modali kapatir (genelde onConfirm sonunda onClose cagirilir).
//  Sunucu tarafi dogrulamasi ESAS olandir (bkz. backend requireReason) —
//  buradaki dogrulama yalnizca UX icindir.
// ============================================================================
import { useEffect, useId, useState } from 'react'
import Modal from './Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { errorText } from '../../utils/errors.js'

const MIN_LEN = 3
const MAX_LEN = 500

// Varsayilan metinler SILME icindir; kilit acma / geri yukleme gibi silme
// olmayan akislar `hint`, `placeholder`, `confirmLabel` ve `tone` ile ozellestirir.
// `children` uyarının altına çizilir. `required` false ise gerekçe alanı hiç çizilmez ve
// `onConfirm(null)` çağrılır (kişinin kendi taslağında silme).
export default function ReasonModal({
  open,
  onClose,
  onConfirm,
  title,
  itemLabel,
  warning,
  hint,
  placeholder,
  confirmLabel,
  confirmDisabled = false,
  tone = 'danger',
  // Geri donusu olmayan islemler icin: acik onay kutusu (isaretlenmeden onaylanamaz)
  // ve gerekcenin on-dolumu (ornegin kanit imhasinda ilk gerekce).
  ackLabel,
  initialReason = '',
  required = true,
  children,
}) {
  const { t } = useLang()
  const reasonId = useId()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ack, setAck] = useState(false)

  useEffect(() => {
    if (!open) return
    setAck(false)
    setReason(initialReason)
    setError('')
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const submit = async () => {
    if (busy || confirmDisabled || (ackLabel && !ack)) return
    const clean = reason.trim()
    if (required && clean.length < MIN_LEN) {
      setError(t('delreason.tooShort', { n: MIN_LEN }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm(required ? clean : null)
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
      title={title || t('delreason.title')}
      footer={
        <>
          <button
            type="button"
            onClick={submit}
            disabled={
              busy ||
              confirmDisabled ||
              (required && reason.trim().length < MIN_LEN) ||
              (Boolean(ackLabel) && !ack)
            }
            className={tone === 'danger' ? 'btn-danger' : 'btn-primary'}
            data-testid="reason-modal-confirm"
          >
            {confirmLabel || t('delreason.confirm')}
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
      <div className="space-y-3">
        {itemLabel && (
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{itemLabel}</p>
        )}
        {warning && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            {warning}
          </div>
        )}
        {children}
        {required && (
          <>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {hint || t('delreason.hint')}
            </p>
            <div>
              <label className="sr-only" htmlFor={reasonId}>
                {t('delreason.label')}
              </label>
              <textarea
                id={reasonId}
                aria-describedby={`${reasonId}-minimum`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return
                  e.preventDefault()
                  if (!e.repeat) submit()
                }}
                rows={3}
                maxLength={MAX_LEN}
                placeholder={placeholder || t('reason.placeholder')}
                disabled={busy}
                data-testid="reason-modal-textarea"
                className="input"
              />
              <p
                id={`${reasonId}-minimum`}
                className="mt-1 text-xs text-slate-500 dark:text-slate-400"
              >
                {t('ux262.a.reasonMinimum', { n: MIN_LEN })}
              </p>
            </div>
          </>
        )}
        {ackLabel && (
          <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-slate-300"
              checked={ack}
              disabled={busy}
              onChange={(e) => setAck(e.target.checked)}
              data-testid="reason-modal-ack"
            />
            <span>{ackLabel}</span>
          </label>
        )}
        {error && (
          <div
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
