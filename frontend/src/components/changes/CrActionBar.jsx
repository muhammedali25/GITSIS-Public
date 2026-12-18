// ============================================================================
//  CrActionBar.jsx — Talep eylem çubuğu. Eylemler YALNIZ sunucunun `allowedActions` listesinden
//  çizilir (12 §5.2); gerekçe zorunlu olanlar gerekçe penceresi ister; kapanış engelleri muafiyet
//  penceresinden yönetilir; hata kodları açık Türkçe mesaja çevrilir.
// ============================================================================
import { useState } from 'react'
import ReasonModal from '../common/ReasonModal.jsx'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import {
  deleteChangeRequest,
  runCrImpactAnalysis,
  transitionChangeRequest,
} from '../../services/changeService.js'
import { actionBar, crErrorText, isTransition } from './crUtils.js'
import CloseDialog from './CloseDialog.jsx'

export default function CrActionBar({
  projectId,
  cr,
  onApply,
  onReload,
  onTab,
  onEdit,
  onDeleted,
  onOpenSuspects,
}) {
  const { t } = useLang()
  const [reasonFor, setReasonFor] = useState(null) // { action, reason: true }
  const [closing, setClosing] = useState(false)
  const [pending, setPending] = useState(null) // TARGETS_PENDING hedefleri
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const bar = actionBar(cr)

  const fail = (err) => {
    if (err?.code === 'TARGETS_PENDING') {
      setPending(err.data?.targets || [])
      return
    }
    setError(crErrorText(err, t))
    if (err?.code === 'VERSION_CONFLICT' || err?.code === 'INVALID_TRANSITION') onReload?.()
  }
  const transition = async (action, extra = {}) => {
    const view = await transitionChangeRequest(projectId, cr.id, {
      action,
      expectedVersion: cr.version,
      ...extra,
    })
    onApply(view)
    return view
  }
  const click = async (a) => {
    setError('')
    if (a.action === 'decide') return onTab('decision')
    if (a.action === 'edit') return onEdit()
    if (a.action === 'close' && cr.status === 'verified') return setClosing(true)
    if (a.reason) return setReasonFor(a)
    setBusy(a.action)
    try {
      if (a.action === 'impact_analysis') {
        await runCrImpactAnalysis(projectId, cr.id, {})
        await onReload()
        onTab('impact')
      } else if (isTransition(a.action)) {
        await transition(a.action)
      }
    } catch (err) {
      fail(err)
    } finally {
      setBusy('')
    }
  }
  const confirmReason = async (reason) => {
    const a = reasonFor
    if (a.action === 'delete') {
      await deleteChangeRequest(projectId, cr.id, reason)
      setReasonFor(null)
      onDeleted?.()
      return
    }
    try {
      await transition(a.action, { reason })
    } catch (err) {
      if (err?.code === 'TARGETS_PENDING') {
        setReasonFor(null)
        return fail(err)
      }
      throw err
    }
    setReasonFor(null)
  }

  return (
    <div data-testid="cr-actions" className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {bar.map((a) => (
          <Button
            key={a.action}
            variant={a.variant}
            size="md"
            loading={busy === a.action}
            onClick={() => click(a)}
            data-testid={`cr-action-${a.action}`}
          >
            {t(`cr.action.${a.action}`)}
          </Button>
        ))}
        {bar.length === 0 && (
          <span className="text-[12px] text-ui-text-3" data-testid="cr-no-actions">
            {t('cr.noActions')}
          </span>
        )}
      </div>
      {error && (
        <p
          role="alert"
          data-testid="cr-action-error"
          className="text-[13px] font-medium text-ui-err"
        >
          {error}
        </p>
      )}
      <ReasonModal
        open={Boolean(reasonFor)}
        onClose={() => setReasonFor(null)}
        onConfirm={confirmReason}
        title={reasonFor ? t(`cr.reason.${reasonFor.action}.title`) : ''}
        itemLabel={cr ? `${cr.code} · ${cr.title}` : ''}
        hint={reasonFor ? t(`cr.reason.${reasonFor.action}.hint`) : ''}
        placeholder={t('cr.reason.placeholder')}
        confirmLabel={reasonFor ? t(`cr.action.${reasonFor.action}`) : ''}
        tone={reasonFor?.variant === 'danger' ? 'danger' : 'primary'}
      />
      <CloseDialog
        open={closing}
        cr={cr}
        projectId={projectId}
        onClose={() => setClosing(false)}
        onOpenSuspects={onOpenSuspects}
        onSubmit={async (extra) => {
          await transition('close', extra)
          setClosing(false)
        }}
      />
      <Modal
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        title={t('cr.pending.title')}
        maxWidth="max-w-md"
        footer={
          <>
            <Button
              variant="primary"
              onClick={() => {
                setPending(null)
                onTab('scope')
              }}
              data-testid="cr-pending-scope"
            >
              {t('cr.pending.openScope')}
            </Button>
            <Button onClick={() => setPending(null)} data-testid="cr-pending-close">
              {t('view.close')}
            </Button>
          </>
        }
      >
        <div data-testid="cr-pending-dialog" className="space-y-2">
          <p className="text-sm text-ui-text">{t('cr.err.TARGETS_PENDING')}</p>
          <ul className="list-disc pl-5 text-[13px] text-ui-text-2">
            {(pending || []).map((x) => (
              <li key={x.id}>{x.code}</li>
            ))}
          </ul>
        </div>
      </Modal>
    </div>
  )
}
