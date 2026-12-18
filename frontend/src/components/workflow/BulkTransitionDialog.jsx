// ============================================================================
//  BulkTransitionDialog.jsx — Çoklu seçimle "Durum değiştir" (15 Ek A.5, A.9).
//  * Hedef durum, seçilen satırların yaşam döngülerinin ORTAK (onay durumu hariç) durumlarından seçilir;
//    geçiş tanımı satır başına sunucuda çözülür (`to`), engelli satır yazılmaz ve asla zorlanmaz;
//  * gerekçe ve elektronik imza TEK kez istenir (sunucu çözülen geçişlerden biri istiyorsa);
//  * `abortOnError`: tek engel varsa hiçbirini yapma (409 BULK_TRANSITION_BLOCKED → satır raporu);
//  * sonuç penceresi: geçen / engellenen sayısı, engelli satırlar `error.message` ile.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { Button } from '../ui/index.js'
import WorkflowBadge from './WorkflowBadge.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { bulkTransition } from '../../services/workflowService.js'
import { invalidate, loadDefinitions } from '../../utils/workflowStore.js'
import { runSignedVote } from '../../utils/signedVote.js'
import { errorText } from '../../utils/errors.js'
import { badgeOf, stateName } from '../../utils/workflow.js'

/** Satırın tip anahtarı (gereksinim / test: `type`, belge: `type.key` ya da `typeKey`). */
export const rowTypeKey = (entityType, row) =>
  entityType === 'document' ? row?.type?.key || row?.typeKey || '' : row?.type || ''

/** Tanım, bu satır tipine uygulanır mı? (tipe özel > `document:*` > varsayılan; belge için varsayılan yok) */
export function workflowFor(workflows, entityType, typeKey) {
  const active = (workflows || []).filter((w) => w.isActive !== false)
  if (entityType === 'document')
    return (
      active.find((w) => (w.appliesTo || []).includes(`document:${typeKey}`)) ||
      active.find((w) => (w.appliesTo || []).includes('document:*')) ||
      null
    )
  return (
    active.find((w) => !w.isDefault && (w.appliesTo || []).includes(typeKey)) ||
    active.find((w) => w.isDefault) ||
    null
  )
}

/** Seçilen satırların ortak hedef durumları: [{ key, state }] (onay durumu ve başlangıç dışı değil: hepsi). */
export function commonTargetStates(workflows, entityType, rows) {
  let common = null
  for (const r of rows || []) {
    const wf = workflowFor(workflows, entityType, rowTypeKey(entityType, r))
    const keys = new Map(
      (wf?.states || []).filter((s) => s.approval !== 'Approved').map((s) => [s.key, s]),
    )
    if (common == null) common = keys
    else for (const k of [...common.keys()]) if (!keys.has(k)) common.delete(k)
  }
  return [...(common || new Map()).entries()].map(([key, state]) => ({ key, state }))
}

export default function BulkTransitionDialog({ open, onClose, entityType, rows = [], onDone }) {
  const { t, lang } = useLang()
  const { projectId, refresh } = useApp()
  const [defs, setDefs] = useState(null)
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const [abort, setAbort] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reasonNeeded, setReasonNeeded] = useState(false)
  const [result, setResult] = useState(null)
  // Satırlar pencere açılırken sabitlenir: çağıran işlem sonunda seçimi temizleyince sonuç tablosu kodlarını yitirmesin.
  const [snapshot, setSnapshot] = useState(rows)
  const rowsRef = useRef(rows)
  rowsRef.current = rows

  useEffect(() => {
    if (!open) return
    setSnapshot(rowsRef.current)
    setTo('')
    setReason('')
    setAbort(false)
    setError('')
    setReasonNeeded(false)
    setResult(null)
    let alive = true
    loadDefinitions(projectId).then((d) => alive && setDefs(d))
    return () => {
      alive = false
    }
  }, [open, projectId])

  const targets = useMemo(
    () => commonTargetStates(defs?.workflows, entityType, snapshot),
    [defs, entityType, snapshot],
  )
  // Durum anahtarı -> arayüz dilindeki ad (sonuç özetinde ham anahtar yerine).
  const nameOf = (key) => {
    for (const w of defs?.workflows || [])
      for (const st of w.states || []) if (st.key === key) return stateName(st, lang) || key
    return key
  }
  const label = (id) => {
    const r = snapshot.find((x) => x.id === id)
    return r ? [r.text_id || r.code, r.title].filter(Boolean).join(' — ') : id
  }

  if (!open) return null

  const run = async () => {
    setError('')
    setReasonNeeded(false)
    setBusy(true)
    const state = targets.find((x) => x.key === to)?.state
    try {
      const res = await runSignedVote(
        (body) => bulkTransition(projectId, body),
        {
          entityType,
          ids: snapshot.map((r) => r.id),
          to,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          ...(abort ? { abortOnError: true } : {}),
        },
        {
          entityType,
          entityId: snapshot[0]?.id,
          meaning: 'approve',
          meaningLabel: t('wf.bulk.sign.meaning', {
            n: snapshot.length,
            state: stateName(state, lang),
          }),
          title: t('wf.bulk.sign.title'),
          recordLabel: t('wf.bulk.sign.meaning', {
            n: snapshot.length,
            state: stateName(state, lang),
          }),
        },
      )
      invalidate(projectId)
      setResult(res)
      await refresh?.()
      onDone?.(res)
    } catch (err) {
      if (err?.code === 'SIGNATURE_CANCELLED') return
      if (err?.code === 'BULK_TRANSITION_BLOCKED') {
        invalidate(projectId)
        setResult({
          aborted: true,
          applied: 0,
          blocked: (err.data?.results || []).filter((r) => !r.ok).length,
          results: err.data?.results || [],
        })
      } else if (err?.code === 'REASON_REQUIRED') {
        setReasonNeeded(true)
        setError(t('wf.bulk.reasonNeeded'))
      } else if (err?.code === 'TOO_MANY_ITEMS') {
        setError(t('wf.err.TOO_MANY_ITEMS', { max: err.data?.max ?? 500 }))
      } else setError(errorText(err, t, t('wf.transition.failed')))
    } finally {
      setBusy(false)
    }
  }

  const blockedRows = (result?.results || []).filter((r) => !r.ok)
  const movedRows = (result?.results || []).filter((r) => r.ok)

  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('wf.bulk.title')}
      maxWidth="max-w-xl"
      footer={
        result ? (
          <Button variant="primary" onClick={onClose} data-testid="wf-bulk-close">
            {t('wf.bulk.close')}
          </Button>
        ) : (
          <>
            <Button
              variant="primary"
              onClick={run}
              loading={busy}
              disabled={!to || snapshot.length === 0}
              data-testid="wf-bulk-run"
            >
              {busy ? t('wf.bulk.running') : t('wf.bulk.run')}
            </Button>
            <Button onClick={onClose} disabled={busy}>
              {t('form.cancel')}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-3" data-testid="wf-bulk-result">
          <p
            role="status"
            className="text-sm font-semibold text-ui-text"
            data-testid="wf-bulk-summary"
          >
            {result.aborted
              ? t('wf.err.BULK_TRANSITION_BLOCKED')
              : t('wf.bulk.summary', {
                  applied: result.applied ?? 0,
                  blocked: result.blocked ?? 0,
                })}
          </p>
          {result.signed && <p className="text-[13px] text-ui-ok">{t('wf.bulk.signed')}</p>}
          {result.batchId && (
            <p className="font-mono text-[11px] text-ui-text-3">
              {t('wf.bulk.batch', { id: result.batchId })}
            </p>
          )}
          {blockedRows.length > 0 && (
            <section data-testid="wf-bulk-blocked">
              <h3 className="mb-1 text-[13px] font-bold text-ui-text">
                {t('wf.bulk.blockedTitle')}
              </h3>
              <div className="max-h-64 overflow-auto rounded-md border border-ui-line">
                <table className="w-full text-[13px]">
                  <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
                    <tr>
                      <th className="px-2 py-1">{t('wf.bulk.col.item')}</th>
                      <th className="px-2 py-1">{t('wf.bulk.col.result')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ui-line">
                    {blockedRows.map((r) => (
                      <tr key={r.id} data-testid="wf-bulk-blocked-row" data-code={r.error?.code}>
                        <td className="px-2 py-1 align-top font-semibold">
                          {r.code ? (
                            <span className="whitespace-nowrap">{r.code}</span>
                          ) : (
                            label(r.id)
                          )}
                        </td>
                        <td className="px-2 py-1 text-ui-err">
                          {r.error?.message || r.error?.code}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {movedRows.length > 0 && (
            <ul className="space-y-0.5 text-[12px] text-ui-text-3" data-testid="wf-bulk-moved">
              {Object.values(
                movedRows.reduce((acc, r) => {
                  const k = `${r.from}>${r.to}`
                  acc[k] = acc[k]
                    ? { ...acc[k], n: acc[k].n + 1 }
                    : { from: r.from, to: r.to, n: 1 }
                  return acc
                }, {}),
              ).map((g) => (
                <li key={`${g.from}>${g.to}`}>
                  {g.n}× {t('wf.bulk.ok', { from: nameOf(g.from), to: nameOf(g.to) })}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[13px] text-ui-text-2">{t('wf.bulk.hint', { n: snapshot.length })}</p>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('wf.bulk.target')}
            </span>
            <select
              className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              data-testid="wf-bulk-target"
            >
              <option value="">{t('wf.bulk.choose')}</option>
              {targets.map(({ key, state }) => (
                <option key={key} value={key}>
                  {stateName(state, lang) || key}
                </option>
              ))}
            </select>
          </label>
          {to && (
            <div data-testid="wf-bulk-preview">
              <WorkflowBadge state={badgeOf(targets.find((x) => x.key === to)?.state, lang)} />
            </div>
          )}
          {defs && targets.length === 0 && (
            <p className="text-[13px] text-ui-text-3" data-testid="wf-bulk-nostates">
              {t('wf.bulk.noStates')}
            </p>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('wf.bulk.reason')}
            </span>
            <textarea
              rows={2}
              maxLength={500}
              className={`ui-focus w-full rounded-md border bg-ui-surface p-2 text-[13px] text-ui-text ${
                reasonNeeded ? 'border-ui-err' : 'border-ui-field'
              }`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={reasonNeeded || undefined}
              data-testid="wf-bulk-reason"
            />
            <span className="text-[12px] text-ui-text-3">{t('wf.bulk.reasonHint')}</span>
          </label>
          <label className="inline-flex items-center gap-2 text-[13px] text-ui-text-2">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-ui-field accent-brand-600"
              checked={abort}
              onChange={(e) => setAbort(e.target.checked)}
              data-testid="wf-bulk-abort"
            />
            {t('wf.bulk.abort')}
          </label>
          {error && (
            <p
              role="alert"
              className="text-[13px] font-medium text-ui-err"
              data-testid="wf-bulk-error"
            >
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
