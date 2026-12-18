// ============================================================================
//  RestoreDocumentDialog.jsx — "Belgeyi bu baseline'a döndür" (11 §6.5, akış 9.4): önizleme (dönecek
//  maddeler, taşınacak / yeniden oluşturulacak düğümler, geri yüklenemeyenler ve nedeni, baseline'dan
//  sonra eklenenler, geri yüklenmeyen bağ / uyum / üst veri sayıları) -> gerekçe -> onay -> sonuç.
//  "Yeni eklenenleri çöp kutusuna taşı" varsayılan KAPALI; işaretlenince önizleme yenilenir.
//  Güvenlik baseline'ı otomatik alınır; koşum kayıtlarına dokunulmaz.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { baselineName } from '../../utils/baselineLabels.js'
import { Button } from '../ui/index.js'
import { applyDocRestore, previewDocRestore } from '../../services/docBaselineService.js'
import { baselineErrorText } from './baselineUtils.js'
import { CannotRevertList, WillChangeList, reasonText } from './RevertPlan.jsx'

const count = (x) => (Array.isArray(x) ? x.length : (x ?? 0))
const labelOf = (r, t) => r.label || t(`spec.kind.${r.nodeKind}`)

function OutlineList({ id, title, rows, render }) {
  if (!rows?.length) return null
  return (
    <section aria-label={title} data-testid={`outline-${id}`} className="space-y-1">
      <h4 className="text-xs font-bold uppercase tracking-wide text-ui-text-3">
        {title} ({rows.length})
      </h4>
      <ul className="max-h-40 divide-y divide-ui-line overflow-y-auto rounded-md border border-ui-line text-[13px]">
        {rows.map((r, i) => (
          <li key={`${r.nodeId}-${i}`} className="flex flex-wrap items-center gap-2 px-3 py-1">
            {render(r)}
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function RestoreDocumentDialog({
  open,
  onClose,
  projectId,
  docId,
  baseline,
  onApplied,
}) {
  const { t } = useLang()
  const [trashNew, setTrashNew] = useState(false)
  const [plan, setPlan] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [reason, setReason] = useState('')
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const seq = useRef(0)

  const loadPlan = useCallback(
    async (trash) => {
      if (!baseline) return
      const my = ++seq.current
      setLoading(true)
      setError('')
      setPlan(null)
      try {
        const res = await previewDocRestore(projectId, docId, baseline.id, { trashNewItems: trash })
        if (my === seq.current) setPlan(res)
      } catch (e) {
        if (my === seq.current) setError(baselineErrorText(e, t))
      } finally {
        if (my === seq.current) setLoading(false)
      }
    },
    [projectId, docId, baseline, t],
  )

  useEffect(() => {
    if (!open) return undefined
    setTrashNew(false)
    setReason('')
    setAck(false)
    setResult(null)
    setBusy(false)
    loadPlan(false)
    return () => {
      seq.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, baseline?.id])

  const reasonOk = reason.trim().replace(/[^\p{L}\p{N}]/gu, '').length >= 3
  const canApply = Boolean(plan) && reasonOk && ack && !busy

  const apply = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await applyDocRestore(projectId, docId, baseline.id, {
        reason: reason.trim(),
        trashNewItems: trashNew,
      })
      setResult(res)
      onApplied?.(res)
    } catch (e) {
      if (e?.code === 'PLAN_STALE') await loadPlan(trashNew)
      setError(baselineErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }

  const NR = (n) => plan?.notRestored?.[n] ?? result?.notRestored?.[n] ?? 0
  const footer = result ? (
    <div className="flex justify-end">
      <Button variant="primary" onClick={onClose} data-testid="restore-close">
        {t('common.close')}
      </Button>
    </div>
  ) : (
    <div className="ui-dialog-actions">
      <Button
        variant="danger"
        onClick={apply}
        loading={busy}
        disabled={!canApply}
        data-testid="restore-apply"
      >
        {t('bl.restore.apply')}
      </Button>
      <Button onClick={onClose} disabled={busy} data-testid="restore-cancel">
        {t('form.cancel')}
      </Button>
    </div>
  )

  return (
    <Modal
      open={open}
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('bl.restore.title')}
      subtitle={
        baseline
          ? `${baselineName(baseline.name, t)}${baseline.versionLabel ? ` · ${baseline.versionLabel}` : ''}`
          : ''
      }
      maxWidth="max-w-4xl"
      footer={footer}
    >
      {result ? (
        <div className="space-y-3" data-testid="restore-result">
          <p role="status" className="text-sm font-semibold text-ui-ok">
            ✓ {t('bl.restore.done')}
          </p>
          <p className="text-[13px]" data-testid="restore-safety">
            {t('bl.restore.safety', {
              name: result.safetyBaselineName || result.safetyBaselineId || '',
            })}
          </p>
          <ul className="grid gap-1 text-[13px] sm:grid-cols-2" data-testid="restore-counts">
            <li>{t('bl.restore.count.reverted', { n: count(result.reverted) })}</li>
            <li>{t('bl.restore.count.moved', { n: count(result.moved) })}</li>
            <li>{t('bl.restore.count.recreated', { n: count(result.recreated) })}</li>
            <li>{t('bl.restore.count.trashed', { n: count(result.trashed) })}</li>
          </ul>
          <p
            className="rounded-md bg-ui-surface-2 px-3 py-2 text-[13px] text-ui-text-2"
            data-testid="restore-not-restored"
          >
            {t('bl.restore.notRestored', {
              links: NR('links'),
              compliance: NR('compliance'),
              documents: NR('documents'),
            })}{' '}
            {t('bl.restore.runsUntouched')}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <p
            className="rounded-md bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
            data-testid="restore-warning"
          >
            {t('bl.restore.explain')}
          </p>
          <label className="flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={trashNew}
              onChange={(e) => {
                setTrashNew(e.target.checked)
                loadPlan(e.target.checked)
              }}
              data-testid="restore-trash-new"
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold text-ui-text">{t('bl.restore.trashNew')}</span>
              <span className="block text-xs text-ui-text-3">{t('bl.restore.trashNewHelp')}</span>
            </span>
          </label>
          {loading && (
            <p role="status" className="text-sm text-ui-text-3">
              {t('app.loading')}
            </p>
          )}
          {plan && (
            <div className="space-y-3" data-testid="restore-preview">
              <p className="text-[13px] text-ui-text-2" data-testid="restore-plan-totals">
                {t('bl.restore.totals', {
                  items: plan.totals?.itemsChanged ?? 0,
                  blocked: plan.totals?.itemsBlocked ?? 0,
                  moved: plan.totals?.nodesMoved ?? 0,
                  recreated: plan.totals?.nodesRecreated ?? 0,
                  nodesBlocked: plan.totals?.nodesBlocked ?? 0,
                  fresh: plan.totals?.newSinceBaseline ?? 0,
                  trashed: plan.totals?.itemsTrashed ?? 0,
                })}
              </p>
              {plan.items?.willChange?.length > 0 && (
                <section className="space-y-1">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-ui-text-3">
                    {t('bl.revert.willChange')}
                  </h4>
                  <WillChangeList rows={plan.items.willChange} />
                </section>
              )}
              {plan.items?.cannotRevert?.length > 0 && (
                <section className="space-y-1">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-ui-text-3">
                    {t('bl.revert.cannot')}
                  </h4>
                  <CannotRevertList rows={plan.items.cannotRevert} />
                </section>
              )}
              <OutlineList
                id="move"
                title={t('bl.restore.outline.move')}
                rows={plan.outline?.move}
                render={(r) => (
                  <>
                    <span className="font-mono text-xs font-bold">{r.section || '—'}</span>
                    <span>{labelOf(r, t)}</span>
                  </>
                )}
              />
              <OutlineList
                id="recreate"
                title={t('bl.restore.outline.recreate')}
                rows={plan.outline?.recreate}
                render={(r) => (
                  <>
                    <span className="font-mono text-xs font-bold">{r.section || '—'}</span>
                    <span>{labelOf(r, t)}</span>
                  </>
                )}
              />
              <OutlineList
                id="cannotRestore"
                title={t('bl.restore.outline.cannot')}
                rows={plan.outline?.cannotRestore}
                render={(r) => (
                  <>
                    <span>{labelOf(r, t)}</span>
                    <span className="text-xs text-ui-warn">{reasonText(r.reason, t)}</span>
                  </>
                )}
              />
              <OutlineList
                id="newSinceBaseline"
                title={t('bl.restore.outline.fresh')}
                rows={plan.outline?.newSinceBaseline}
                render={(r) => (
                  <>
                    <span>{labelOf(r, t)}</span>
                    <span className="text-xs text-ui-text-3">
                      {trashNew && plan.outline?.trash?.some((x) => x.nodeId === r.nodeId)
                        ? t('bl.restore.willTrash')
                        : t('bl.restore.staysInPlace')}
                    </span>
                  </>
                )}
              />
              <p
                className="rounded-md bg-ui-surface-2 px-3 py-2 text-[13px] text-ui-text-2"
                data-testid="restore-not-restored-preview"
              >
                {t('bl.restore.notRestored', {
                  links: NR('links'),
                  compliance: NR('compliance'),
                  documents: NR('documents'),
                })}{' '}
                {t('bl.restore.runsUntouched')}
              </p>
              <p className="text-xs text-ui-text-3">{t('bl.restore.safetyNote')}</p>
              <label className="block text-xs font-semibold text-ui-text-2">
                {t('bl.revert.reason')}
                <textarea
                  rows={2}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  data-testid="restore-reason"
                  className="ui-focus mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] font-normal text-ui-text"
                />
              </label>
              <label className="flex items-start gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                  data-testid="restore-ack"
                  className="mt-0.5"
                />
                <span>{t('bl.restore.ack')}</span>
              </label>
            </div>
          )}
          {error && (
            <p
              role="alert"
              className="text-[13px] font-medium text-ui-err"
              data-testid="restore-error"
            >
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
