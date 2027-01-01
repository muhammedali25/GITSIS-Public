// ============================================================================
//  ConfirmModal.jsx / PromptModal — window.confirm / window.prompt yerine
//  uygulamanin ortak Modal'i (odak tuzagi, ESC, iade) uzerinde onay ve tek
//  satirlik metin istemi. `busy` iken kapatma engellenir.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import Dialog from '../ui/Dialog.jsx'
import { useLang } from '../../context/LanguageContext.jsx'

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  onConfirm,
  onClose,
  children,
  confirmDisabled = false,
  busy = false,
  hideCancel = false,
}) {
  const { t } = useLang()
  // `onConfirm` söz döndürürse iş bitene dek ikinci tıklama gönderilmez (`busy` verilmese de).
  const running = useRef(false)
  const confirm = (event) => {
    if (running.current) return
    const result = onConfirm?.(event)
    if (typeof result?.then !== 'function') return
    running.current = true
    const release = () => {
      running.current = false
    }
    result.then(release, release)
  }
  return (
    <Dialog
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={title || t('confirm.title')}
      maxWidth="max-w-md"
      primaryAction={
        <button
          type="button"
          onClick={confirm}
          disabled={busy || confirmDisabled}
          className={tone === 'danger' ? 'btn-danger' : 'btn-primary'}
          data-testid="confirm-ok"
        >
          {confirmLabel || t('confirm.ok')}
        </button>
      }
      cancelAction={
        !hideCancel && (
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="btn-secondary"
            data-modal-initial-focus=""
            data-testid="confirm-cancel"
          >
            {cancelLabel || t('form.cancel')}
          </button>
        )
      }
    >
      {message && (
        <p className="whitespace-pre-line text-sm text-slate-700 dark:text-slate-200">{message}</p>
      )}
      {children}
    </Dialog>
  )
}

export function PromptModal({
  open,
  title,
  label,
  placeholder,
  initialValue = '',
  confirmLabel,
  onSubmit,
  onClose,
}) {
  const { t } = useLang()
  const [value, setValue] = useState(initialValue)
  useEffect(() => {
    if (open) setValue(initialValue)
  }, [open, initialValue])
  const submit = (e) => {
    e?.preventDefault()
    const v = value.trim()
    if (v) onSubmit(v)
  }
  return (
    <Dialog
      persistent
      open={open}
      onClose={onClose}
      title={title || t('confirm.title')}
      maxWidth="max-w-md"
      primaryAction={
        <button
          type="submit"
          form="prompt-modal-form"
          disabled={!value.trim()}
          className="btn-primary"
          data-testid="prompt-ok"
        >
          {confirmLabel || t('confirm.ok')}
        </button>
      }
      cancelAction={
        <button type="button" onClick={onClose} className="btn-secondary">
          {t('form.cancel')}
        </button>
      }
    >
      <form id="prompt-modal-form" onSubmit={submit}>
        <label className="label" htmlFor="prompt-modal-input">
          {label}
        </label>
        <input
          id="prompt-modal-input"
          data-modal-initial-focus=""
          className="input"
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          data-testid="prompt-input"
        />
      </form>
    </Dialog>
  )
}
