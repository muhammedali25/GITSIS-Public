// ============================================================================
//  SuspectClearDialog.jsx — Şüpheli temizleme penceresi (12 §4.3): zorunlu gerekçe + çözüm
//  (Etkilenmiyor / Güncellendi). Gönderim kapsamı (bağ / neden sayısı) başlıkta gösterilir.
//  `causes` verilirse (maddenin Bağlantılar sekmesi) nedenler ve sürüm farkı formun üstünde durur.
//  `causes: null` ve `loading: false` nedenlerin okunamadığını söyler, temizleme yine yapılabilir.
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { errorText } from '../../utils/errors.js'
import { SUSPECT_RESOLUTIONS } from '../../services/changeService.js'
import { formatDateTime } from '../../utils/format.js'
import CauseDiff from './CauseDiff.jsx'
import { reasonOk } from './suspectUtils.js'

function Cause({ cause, projectId, initialOpen, t }) {
  const [open, setOpen] = useState(initialOpen)
  const versioned = cause.fromVersion != null && cause.toVersion != null
  const diffable = Boolean(versioned && cause.originId && projectId)
  return (
    <li className="text-[13px] text-ui-text-2" data-testid={`sx-clear-cause-${cause.id}`}>
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="font-mono text-xs font-bold text-ui-text">{cause.originCode}</span>
        {versioned && (
          <span className="tabular-nums">
            {t('sx.cause.versions', { from: cause.fromVersion, to: cause.toVersion })}
          </span>
        )}
        <span className="text-xs text-ui-text-3">
          {[cause.changedByName, formatDateTime(cause.changedAt)].filter(Boolean).join(' · ')}
        </span>
        {diffable && (
          <button
            type="button"
            className="ui-focus rounded text-xs font-semibold text-ui-accent-soft-fg underline"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {t(open ? 'ec.sx.diffHide' : 'ec.sx.diffShow')}
          </button>
        )}
      </div>
      {open && diffable && <CauseDiff projectId={projectId} cause={cause} t={t} />}
    </li>
  )
}

export default function SuspectClearDialog({
  open,
  scope,
  causes,
  projectId,
  loading = false,
  onClose,
  onConfirm,
}) {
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
  const showsCauses = causes !== undefined
  const count = showsCauses ? causes?.length : scope?.causes
  const subtitle = !scope
    ? ''
    : count
      ? t('sx.clear.scope', { links: scope.links, causes: count })
      : t('sx.clear.scopeLinks', { links: scope.links })
  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('sx.clear.title')}
      subtitle={subtitle}
      maxWidth={showsCauses ? 'max-w-2xl' : 'max-w-lg'}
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
        {loading && (
          <p role="status" className="text-[13px] text-ui-text-3">
            {t('app.loading')}
          </p>
        )}
        {showsCauses && !loading && causes === null && (
          <p role="alert" className="text-[13px] text-ui-err" data-testid="sx-clear-causes-error">
            {t('sx.clear.causesError')}
          </p>
        )}
        {!loading && causes?.length > 0 && (
          <ul
            className="max-h-72 space-y-2 overflow-y-auto"
            aria-label={t('sx.causes')}
            data-testid="sx-clear-causes"
          >
            {causes.map((cause, i) => (
              <Cause
                key={cause.id}
                cause={cause}
                projectId={projectId}
                initialOpen={i === 0}
                t={t}
              />
            ))}
          </ul>
        )}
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
