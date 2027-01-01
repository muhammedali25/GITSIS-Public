// ============================================================================
//  SignatureModal.jsx — Elektronik imza parola istemi.
//  Kim imzaliyor, hangi kayit/kod ve imzanin anlami (onay/red) gosterilir.
//  Parola yalnizca bu bilesenin yerel state'indedir; modal kapaninca silinir.
// ============================================================================
import { useEffect, useId, useState } from 'react'
import Modal from './Modal.jsx'
import { SecretInput } from '../ui/Field.jsx'
import { explicitSubmit } from '../ui/explicitSubmit.js'
import { useLang } from '../../context/LanguageContext.jsx'

export default function SignatureModal({
  open,
  signer,
  record,
  meaning,
  onSubmit,
  onCancel,
  // Baseline imzası (Aşama 5a) gibi oy dışı akışlar: kendi anlam etiketi, ek alanlar (karar, açıklama),
  // ek gönderim koşulu ve sunucu hata kodlarını çeviren işlev. Varsayılanlar oy davranışını korur.
  meaningLabel = null,
  title = null,
  extra = null,
  submitDisabled = false,
  formatError = null,
  maxWidth = 'max-w-md',
}) {
  const { t } = useLang()
  const formId = useId()
  const passwordId = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Her acilista ve kapanista parola temizlenir.
  useEffect(() => {
    setPassword('')
    setError('')
    setBusy(false)
  }, [open])

  const submit = async () => {
    if (!password || busy || submitDisabled) return
    setBusy(true)
    setError('')
    try {
      await onSubmit(password)
    } catch (err) {
      setPassword('')
      setBusy(false)
      setError(
        err?.code === 'SIGNATURE_INVALID'
          ? t('signature.invalid')
          : formatError
            ? formatError(err)
            : err?.message || '',
      )
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onCancel}
      title={title || t('signature.title')}
      maxWidth={maxWidth}
      footer={
        <>
          <button
            type="submit"
            form={formId}
            disabled={busy || !password || submitDisabled}
            className="btn-primary"
            data-testid="signature-submit"
          >
            {t('signature.sign')}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="btn-secondary"
            data-testid="signature-cancel"
          >
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <form
        id={formId}
        {...explicitSubmit(submit)}
        className="space-y-3"
        data-testid="signature-form"
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('signature.intro')}</p>
        <dl className="space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
          <div className="flex gap-2">
            <dt className="text-slate-500 dark:text-slate-400">{t('signature.signer')}:</dt>
            <dd className="font-semibold text-slate-800 dark:text-slate-100">{signer}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-slate-500 dark:text-slate-400">{t('signature.record')}:</dt>
            <dd className="font-semibold text-slate-800 dark:text-slate-100">{record}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-slate-500 dark:text-slate-400">{t('signature.meaning')}:</dt>
            <dd className="font-semibold text-slate-800 dark:text-slate-100">
              {meaningLabel || t(`signature.meaning.${meaning}`)}
            </dd>
          </div>
        </dl>
        {extra}
        <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
          <label className="mb-1 block" htmlFor={passwordId}>
            {t('signature.password')}
          </label>
          <SecretInput
            id={passwordId}
            autoComplete="current-password"
            data-modal-initial-focus=""
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            data-testid="signature-password"
            className="input w-full"
          />
        </div>
        {error && (
          <p
            role="alert"
            data-testid="signature-error"
            className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/20 dark:text-rose-300"
          >
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
