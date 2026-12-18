// ============================================================================
//  SuspectClearDialog.jsx — Şüpheli temizleme penceresi (12 §4.3): zorunlu gerekçe + çözüm
//  (Etkilenmiyor / Güncellendi). Gönderim kapsamı (bağ / neden sayısı) başlıkta gösterilir.
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { errorText } from '../../utils/errors.js'
import { SUSPECT_RESOLUTIONS } from '../../services/changeService.js'
import { reasonOk } from './suspectUtils.js'

export default function SuspectClearDialog({ open, scope, onClose, onConfirm }) {
  const { t } = useLang()
  const [reason, setReason] = useState('')
  const [resolution, setResolution] = useState('not_affected')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setReason('')
    setResolution('not_affected')
    setBusy(false)
    setError('')
  }, [open])
  const submit = async (e) => {
    e?.preventDefault()
    if (!reasonOk(reason)) return setError(t('sx.reason.tooShort'))
    setBusy(true)
    setError('')
    try {
      await onConfirm({ reason: reason.trim(), resolution })
    } catch (err) {
      setError(errorText(err, t, t('suspect.error')))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('sx.clear.title')}
      subtitle={scope ? t('sx.clear.scope', { links: scope.links, causes: scope.causes }) : ''}
      maxWidth="max-w-lg"
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!reasonOk(reason)}
            data-testid="sx-clear-confirm"
          >
            {t('suspect.clear')}
          </Button>
          <Button onClick={onClose} disabled={busy} data-testid="sx-clear-cancel">
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3" data-testid="sx-clear-form">
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('sx.resolution.label')}
          </legend>
          <div className="space-y-1">
            {SUSPECT_RESOLUTIONS.map((r) => (
              <label key={r} className="flex items-start gap-2 text-[13px] text-ui-text">
                <input
                  type="radio"
                  name="sx-resolution"
                  checked={resolution === r}
                  onChange={() => setResolution(r)}
                  data-testid={`sx-resolution-${r}`}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold">{t(`sx.resolution.${r}`)}</span>
                  <span className="block text-xs text-ui-text-3">
                    {t(`sx.resolution.${r}.help`)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="sx-reason" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('suspect.reasonLabel')}
          </label>
          <textarea
            id="sx-reason"
            autoFocus
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={busy}
            data-testid="sx-reason"
            className="input"
          />
        </div>
        {error && (
          <p
            role="alert"
            data-testid="sx-clear-error"
            className="text-[13px] font-medium text-ui-err"
          >
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
