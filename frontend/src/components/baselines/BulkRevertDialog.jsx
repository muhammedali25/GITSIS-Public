// ============================================================================
//  BulkRevertDialog.jsx — "Seçili maddeleri baseline'a döndür" (11 §6.4): önizleme (ne değişecek,
//  neler dönülemez ve nedeni) -> gerekçe -> onay -> sonuç özeti. Önizleme hiçbir şey yazmaz; uygulama
//  tek transaction'dadır, her madde normal güncelleme yoluyla yeni sürüm olur (geçmiş yeniden yazılmaz).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { baselineName } from '../../utils/baselineLabels.js'
import { Button, Select } from '../ui/index.js'
import { applyBaselineRevert, previewBaselineRevert } from '../../services/docBaselineService.js'
import { baselineErrorText } from './baselineUtils.js'
import { CannotRevertList, TotalsLine, WillChangeList } from './RevertPlan.jsx'
import ChangeLinkField, { NO_CR, withCrBody } from '../changes/ChangeLinkField.jsx'
import useChangeRequired from '../changes/useChangeRequired.jsx'

export default function BulkRevertDialog({
  open,
  onClose,
  projectId,
  docId,
  targets,
  entityIds,
  onApplied,
}) {
  const { t } = useLang()
  const [baselineId, setBaselineId] = useState('')
  const [plan, setPlan] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [reason, setReason] = useState('')
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [cr, setCr] = useState(NO_CR)
  // 409 CHANGE_REQUEST_REQUIRED (imzali baseline'daki maddeler): talep secilip ayni cagri yeniden denenir
  const { guard, dialog: crDialog } = useChangeRequired({
    projectId,
    entityType: 'requirement',
    bulk: true,
  })
  const seq = useRef(0)

  const loadPlan = useCallback(
    async (id) => {
      if (!id) return
      const my = ++seq.current
      setLoading(true)
      setError('')
      setPlan(null)
      try {
        const res = await previewBaselineRevert(projectId, docId, id, { entityIds })
        if (my === seq.current) setPlan(res)
      } catch (e) {
        if (my === seq.current) setError(baselineErrorText(e, t))
      } finally {
        if (my === seq.current) setLoading(false)
      }
    },
    [projectId, docId, entityIds, t],
  )

  useEffect(() => {
    if (!open) return undefined
    const first = targets?.[0]?.id || ''
    setBaselineId(first)
    setReason('')
    setCr(NO_CR)
    setAck(false)
    setResult(null)
    setBusy(false)
    loadPlan(first)
    return () => {
      seq.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const reasonOk = reason.trim().replace(/[^\p{L}\p{N}]/gu, '').length >= 3
  const canApply = Boolean(plan) && plan.totals?.willChange > 0 && reasonOk && ack && !busy

  const apply = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await guard(
        (c) =>
          applyBaselineRevert(
            projectId,
            docId,
            baselineId,
            withCrBody({ entityIds, reason: reason.trim() }, c),
          ),
        cr,
      )
      setResult(res)
      onApplied?.(res)
    } catch (e) {
      if (e?.code === 'PLAN_STALE') await loadPlan(baselineId)
      setError(baselineErrorText(e, t))
      if (e?.data?.cannotRevert && plan) setPlan({ ...plan, cannotRevert: e.data.cannotRevert })
    } finally {
      setBusy(false)
    }
  }

  const target = (targets || []).find((b) => b.id === baselineId)
  const footer = result ? (
    <div className="flex justify-end">
      <Button variant="primary" onClick={onClose} data-testid="revert-close">
        {t('common.close')}
      </Button>
    </div>
  ) : (
    <div className="ui-dialog-actions">
      <Button
        variant="primary"
        onClick={apply}
        loading={busy}
        disabled={!canApply}
        data-testid="revert-apply"
      >
        {t('bl.revert.apply', { n: plan?.totals?.willChange ?? 0 })}
      </Button>
      <Button onClick={onClose} disabled={busy} data-testid="revert-cancel">
        {t('form.cancel')}
      </Button>
    </div>
  )

  return (
    <Modal
      open={open}
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('bl.revert.title')}
      subtitle={
        target
          ? `${baselineName(target.name, t)}${target.versionLabel ? ` · ${target.versionLabel}` : ''}`
          : ''
      }
      maxWidth="max-w-3xl"
      footer={footer}
    >
      {result ? (
        <div className="space-y-3" data-testid="revert-result">
          <p role="status" className="text-sm font-semibold text-ui-ok">
            ✓ {t('bl.revert.done', { n: result.reverted?.length || 0 })}
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {(result.reverted || []).map((r) => (
              <li
                key={r.entityId}
                className="rounded bg-ui-surface-3 px-2 py-0.5 font-mono text-xs"
              >
                {r.code} → v{r.version}
              </li>
            ))}
          </ul>
          {result.cannotRevert?.length > 0 && (
            <>
              <p className="text-[13px] font-semibold text-ui-text">
                {t('bl.revert.skipped', { n: result.cannotRevert.length })}
              </p>
              <CannotRevertList rows={result.cannotRevert} />
            </>
          )}
          <p className="text-xs text-ui-text-3">
            {t('bl.revert.unchangedN', { n: result.unchanged ?? 0 })}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {(targets || []).length > 1 && (
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('bl.revert.target')}
              <Select
                value={baselineId}
                onChange={(e) => {
                  setBaselineId(e.target.value)
                  loadPlan(e.target.value)
                }}
                data-testid="revert-target"
                className="mt-1"
              >
                {targets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {baselineName(b.name, t)}
                    {b.versionLabel ? ` · ${b.versionLabel}` : ''}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <p className="text-[13px] text-ui-text-2">{t('bl.revert.explain')}</p>
          {loading && (
            <p role="status" className="text-sm text-ui-text-3">
              {t('app.loading')}
            </p>
          )}
          {plan && (
            <div className="space-y-3" data-testid="revert-preview">
              <TotalsLine totals={plan.totals} />
              {plan.willChange?.length > 0 ? (
                <section aria-label={t('bl.revert.willChange')} className="space-y-1">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-ui-text-3">
                    {t('bl.revert.willChange')}
                  </h3>
                  <WillChangeList rows={plan.willChange} />
                </section>
              ) : (
                <p className="text-[13px] text-ui-warn" data-testid="revert-nothing">
                  {t('bl.err.NO_CHANGE')}
                </p>
              )}
              {plan.cannotRevert?.length > 0 && (
                <section aria-label={t('bl.revert.cannot')} className="space-y-1">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-ui-text-3">
                    {t('bl.revert.cannot')}
                  </h3>
                  <CannotRevertList rows={plan.cannotRevert} />
                </section>
              )}
              <label className="block text-xs font-semibold text-ui-text-2">
                {t('bl.revert.reason')}
                <textarea
                  rows={2}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  data-testid="revert-reason"
                  className="ui-focus mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] font-normal text-ui-text"
                />
              </label>
              <ChangeLinkField
                bulk
                hideWhenNone
                autoLink={false}
                projectId={projectId}
                entityType="requirement"
                value={cr}
                onChange={setCr}
              />
              <label className="flex items-start gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                  data-testid="revert-ack"
                  className="mt-0.5"
                />
                <span>{t('bl.revert.ack', { n: plan.totals?.willChange ?? 0 })}</span>
              </label>
            </div>
          )}
          {error && (
            <p
              role="alert"
              className="text-[13px] font-medium text-ui-err"
              data-testid="revert-error"
            >
              {error}
            </p>
          )}
        </div>
      )}
      {crDialog}
    </Modal>
  )
}
