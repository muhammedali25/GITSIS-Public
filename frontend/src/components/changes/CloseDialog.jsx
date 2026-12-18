// ============================================================================
//  CloseDialog.jsx — "doğrulandı → kapandı" (12 §5.6): kapanış engelleri listelenir; muaf tutulabilir
//  olanlar işaretlenir ve gerekçe ZORUNLU olur (`waive` + `reason`); bekleyen hedef muaf tutulamaz.
//  İsteğe bağlı: talebin dahil edildiği baseline (`incorporatedInBaselineId`).
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Select } from '../ui/index.js'
import { listSnapshots } from '../../services/dataService.js'
import { crErrorText, reasonOk } from './crUtils.js'

export function BlockerList({ blockers, waived, onToggle, onOpenSuspects }) {
  const { t } = useLang()
  return (
    <ul className="space-y-2" data-testid="cr-blockers">
      {blockers.map((b) => (
        <li
          key={b.code}
          data-testid={`cr-blocker-${b.code}`}
          className="rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2"
        >
          <div className="flex items-start gap-2">
            {b.waivable && onToggle && (
              <label className="ui-check-hit -mt-0.5">
                <input
                  type="checkbox"
                  checked={waived.includes(b.code)}
                  onChange={() => onToggle(b.code)}
                  aria-label={t('cr.blocker.waive', { name: t(`cr.blocker.${b.code}`) })}
                  data-testid={`cr-waive-${b.code}`}
                />
              </label>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-ui-text">
                {t(`cr.blocker.${b.code}`)}{' '}
                <span className="tabular-nums text-ui-text-3">({b.count})</span>
                {b.waived && (
                  <span className="ml-2 text-[11px] font-bold text-ui-ok">
                    {t('cr.blocker.alreadyWaived')}
                  </span>
                )}
                {!b.waivable && (
                  <span className="ml-2 text-[11px] font-bold text-ui-err">
                    {t('cr.blocker.notWaivable')}
                  </span>
                )}
              </div>
              <p className="text-xs text-ui-text-3">{t(`cr.blocker.${b.code}.help`)}</p>
              {b.code === 'TARGETS_PENDING' && (
                <p className="mt-1 text-xs text-ui-text-2">
                  {(b.targets || []).map((x) => x.code).join(', ')}
                </p>
              )}
              {b.code === 'NOT_REAPPROVED' && (
                <p className="mt-1 text-xs text-ui-text-2">
                  {(b.items || []).map((x) => x.code).join(', ')}
                </p>
              )}
              {b.code === 'OPEN_SUSPECTS' && onOpenSuspects && (
                <button
                  type="button"
                  onClick={onOpenSuspects}
                  className="ui-focus mt-1 text-xs font-semibold text-ui-accent-soft-fg hover:underline"
                >
                  {t('cr.blocker.openSuspects')}
                </button>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}

export default function CloseDialog({ open, cr, projectId, onClose, onSubmit, onOpenSuspects }) {
  const { t } = useLang()
  const [blockers, setBlockers] = useState([])
  const [waived, setWaived] = useState([])
  const [reason, setReason] = useState('')
  const [baselineId, setBaselineId] = useState('')
  const [baselines, setBaselines] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setBlockers(cr?.closeBlockers || [])
    setWaived([])
    setReason('')
    setBaselineId(cr?.incorporatedInBaseline?.id || '')
    setBusy(false)
    setError('')
  }, [open, cr])
  useEffect(() => {
    if (!open || !projectId) return
    listSnapshots(projectId, { take: 100 })
      .then((r) => setBaselines((r?.data || r || []).filter((s) => s.isBaseline)))
      .catch(() => setBaselines([]))
  }, [open, projectId])

  const hard = blockers.some((b) => !b.waivable)
  const open2 = blockers.filter((b) => !b.waived)
  const needWaive = open2.filter((b) => b.waivable)
  const allWaived = needWaive.every((b) => waived.includes(b.code))
  const waiving = waived.length > 0
  const canSubmit = !busy && !hard && allWaived && (!waiving || reasonOk(reason))
  const toggle = (code) =>
    setWaived((w) => (w.includes(code) ? w.filter((c) => c !== code) : [...w, code]))
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      await onSubmit({
        ...(waiving ? { waive: waived, reason: reason.trim() } : {}),
        ...(baselineId ? { incorporatedInBaselineId: baselineId } : {}),
      })
    } catch (err) {
      if (err?.code === 'CLOSE_BLOCKED' && err.data?.blockers) setBlockers(err.data.blockers)
      setError(crErrorText(err, t))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('cr.close.title')}
      subtitle={cr?.code}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!canSubmit}
            data-testid="cr-close-confirm"
          >
            {waiving ? t('cr.close.waiveAndClose') : t('cr.action.close')}
          </Button>
          <Button onClick={onClose} disabled={busy} data-testid="cr-close-cancel">
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="cr-close-dialog">
        {blockers.length === 0 ? (
          <p className="text-sm text-ui-text">{t('cr.close.noBlockers')}</p>
        ) : (
          <>
            <p className="text-sm text-ui-text">{t('cr.close.blocked')}</p>
            <BlockerList
              blockers={blockers}
              waived={waived}
              onToggle={toggle}
              onOpenSuspects={onOpenSuspects}
            />
          </>
        )}
        {waiving && (
          <div>
            <label
              htmlFor="cr-waive-reason"
              className="mb-1 block text-xs font-semibold text-ui-text-2"
            >
              {t('cr.close.waiveReason')}
            </label>
            <textarea
              id="cr-waive-reason"
              rows={2}
              className="input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-testid="cr-waive-reason"
            />
          </div>
        )}
        <div>
          <label htmlFor="cr-incorp" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('cr.close.incorporated')}
          </label>
          <Select
            id="cr-incorp"
            value={baselineId}
            onChange={(e) => setBaselineId(e.target.value)}
            data-testid="cr-close-baseline"
          >
            <option value="">{t('cr.close.noBaseline')}</option>
            {baselines.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.label ? ` · ${b.label}` : ''}
              </option>
            ))}
          </Select>
        </div>
        {error && (
          <p
            role="alert"
            data-testid="cr-close-error"
            className="text-[13px] font-medium text-ui-err"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
