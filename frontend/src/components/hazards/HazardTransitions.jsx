// ============================================================================
//  HazardTransitions.jsx — Tehlike durum geçiş düğmeleri (17 §3). Düğmeler sunucunun `transitions[]`
//  listesinden gelir (`accepted` yalnız kabul sekmesinden). `requiresReason` ise gerekçe penceresi;
//  `unmet` doluysa düğme pasif ve nedenleri yazılır. Proje lideri `closed` koşullarını gerekçeyle
//  muaf tutabilir (`force`, denetimde). Hata gövdesindeki `unmet` / `allowed` okunur metne çevrilir.
// ============================================================================
import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import { hazardErrorText } from './hazardErrors.js'
import * as hs from '../../services/hazardService.js'

function TransitionDialog({ target, hazard, projectId, onClose, onDone, actionScope }) {
  const { t } = useLang()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setReason('')
    setError('')
    setBusy(false)
  }, [target?.to, target?.force, hazard.id])
  if (!target) return null
  const needReason = target.requiresReason || target.force
  const ok = !needReason || reason.trim().length >= 3
  const submit = async () => {
    const scope = actionScope()
    setBusy(true)
    setError('')
    try {
      await hs.updateHazard(
        projectId,
        hazard.id,
        {
          status: target.to,
          ...(needReason ? { reason: reason.trim() } : {}),
          ...(target.force ? { force: true } : {}),
          expectedVersion: hazard.version,
        },
        scope,
      )
      if (scope.signal.aborted) return
      await onDone()
      if (!scope.signal.aborted) onClose()
    } catch (err) {
      if (scope.signal.aborted) return
      setError(hazardErrorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={t('hz.move.title', { to: t(`hz.status.${target.to}`) })}
      subtitle={`${hazard.code} — ${hazard.title}`}
      footer={
        <>
          <Button
            variant={target.to === 'obsolete' ? 'danger' : 'primary'}
            onClick={submit}
            loading={busy}
            disabled={!ok}
            data-testid="hazard-move-confirm"
          >
            {t(`hz.to.${target.to}`)}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="hazard-move-dialog">
        <p className="text-[13px] text-ui-text-2">{t(`hz.move.hint.${target.to}`)}</p>
        {target.conditionsLimited && (
          <p role="note" className="text-[12px] text-ui-text-3">
            {t('hz.move.conditionsLimited')}
          </p>
        )}
        {target.force && (
          <p
            role="note"
            className="text-[12px] font-medium text-ui-warn"
            data-testid="hazard-move-force-note"
          >
            <span aria-hidden="true">▲ </span>
            {t('hz.move.forceNote', {
              unmet: (target.unmet || []).map((k) => t(`hz.unmet.${k}`)).join('; '),
            })}
          </p>
        )}
        {needReason && (
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('hz.move.reason')} *
            </span>
            <textarea
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-testid="hazard-move-reason"
              className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
            />
            <span className="text-[12px] text-ui-text-3">{t('hz.move.reasonHint')}</span>
          </label>
        )}
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="hazard-move-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function HazardTransitions({ hazard, projectId, canEdit, onChanged, actionScope }) {
  const { t } = useLang()
  const { isProjectLead } = useAuth()
  const [target, setTarget] = useState(null)
  if (!canEdit) return null
  const list = hazard.transitions || []
  if (!list.length) return null
  const blocked = list.filter((x) => (x.unmet || []).length > 0)
  return (
    <div className="space-y-1" data-testid="hazard-transitions">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-ui-text-3">{t('hz.move.label')}</span>
        {list.map((tr) => {
          const unmet = tr.unmet || []
          const disabled = unmet.length > 0
          return (
            <Button
              key={tr.to}
              size="sm"
              disabled={disabled}
              onClick={() => setTarget(tr)}
              data-testid={`hazard-to-${tr.to}`}
              title={disabled ? unmet.map((k) => t(`hz.unmet.${k}`)).join('; ') : undefined}
            >
              {t(`hz.to.${tr.to}`)}
            </Button>
          )
        })}
      </div>
      {blocked.length > 0 && (
        <ul className="space-y-0.5" data-testid="hazard-transition-blocked">
          {blocked.map((tr) => (
            <li key={tr.to} className="text-[12px] text-ui-text-3" data-to={tr.to}>
              <span aria-hidden="true">▲ </span>
              {t('hz.move.blocked', {
                to: t(`hz.status.${tr.to}`),
                unmet: tr.unmet.map((k) => t(`hz.unmet.${k}`)).join('; '),
              })}
              {isProjectLead && tr.to === 'closed' && (
                <button
                  type="button"
                  className="ui-focus ml-2 font-semibold text-ui-accent-soft-fg hover:underline"
                  onClick={() => setTarget({ ...tr, force: true })}
                  data-testid="hazard-close-force"
                >
                  {t('hz.move.force')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <TransitionDialog
        target={target}
        hazard={hazard}
        projectId={projectId}
        onClose={() => setTarget(null)}
        onDone={onChanged}
        actionScope={actionScope}
      />
    </div>
  )
}
