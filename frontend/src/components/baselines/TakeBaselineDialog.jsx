// ============================================================================
//  TakeBaselineDialog.jsx — "Baseline al" (11 §9.1, adım 1–3). Açılışta ön kontrol (preflight):
//  önerilen sürüm etiketi, ön koşul uyarıları (onay listesi), sayılar, imza anlamları. Form: ad,
//  gerekçe (zorunlu), etiket (düzenlenebilir; kullanılmış etiket doğrulanır), alt belgeleri dahil et,
//  anlam başına imzacı. Politika açıkken engelleyici uyarı varsa baseline alınamaz
//  (409 BASELINE_PRECONDITIONS sunucudan da gelirse uyarılar yenilenir).
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { Button, Field, Input } from '../ui/index.js'
import { createDocBaseline, getBaselinePreflight } from '../../services/docBaselineService.js'
import { baselineErrorText } from './baselineUtils.js'
import PreconditionList from './PreconditionList.jsx'
import SignatoryPicker from './SignatoryPicker.jsx'
import BaselineReadiness from '../spec/insights/BaselineReadiness.jsx'
import { projectPath } from '../../utils/routes.js'

const sum = (h) => (h?.nodes || 0) + (h?.links || 0) + (h?.unreadable || 0)

export default function TakeBaselineDialog({ open, onClose, projectId, doc, onCreated }) {
  const { t } = useLang()
  const { assignees = [] } = useApp()
  const [pre, setPre] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [reason, setReason] = useState('')
  const [description, setDescription] = useState('')
  const [label, setLabel] = useState('')
  const [labelTouched, setLabelTouched] = useState(false)
  const [descendants, setDescendants] = useState(false)
  const [signatories, setSignatories] = useState([])
  const [warnings, setWarnings] = useState(null) // sunucudan gelen (409) uyarılar
  const [fieldErr, setFieldErr] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)
  const [serverUsed, setServerUsed] = useState([])
  const seq = useRef(0)

  const loadPre = useCallback(
    async (inc) => {
      const my = ++seq.current
      setLoadError('')
      try {
        const res = await getBaselinePreflight(projectId, doc.id, { includeDescendants: inc })
        if (my !== seq.current) return
        setPre(res)
        setWarnings(null)
        setLabel((cur) => (cur && labelTouched ? cur : res.suggestedVersionLabel || ''))
      } catch (e) {
        if (my === seq.current) setLoadError(baselineErrorText(e, t))
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectId, doc?.id, labelTouched],
  )

  useEffect(() => {
    if (!open) return
    setPre(null)
    setName('')
    setReason('')
    setDescription('')
    setLabel('')
    setLabelTouched(false)
    setDescendants(false)
    setSignatories([])
    setWarnings(null)
    setFieldErr({})
    setError('')
    setBusy(false)
    setDone(null)
    setServerUsed([])
    loadPre(false)
    return () => {
      seq.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id])

  const used = useMemo(
    () => new Set([...(pre?.usedVersionLabels || []), ...serverUsed]),
    [pre, serverUsed],
  )
  const labelUsed = Boolean(label.trim()) && used.has(label.trim())
  const activeWarnings = warnings || pre?.warnings || []
  const blocking = activeWarnings.some((w) => w.blocking)
  const hiddenCount = sum(pre?.hidden)
  const canCreate = pre ? pre.canCreate !== false && hiddenCount === 0 : false
  const reasonOk = reason.trim().replace(/[^\p{L}\p{N}]/gu, '').length >= 3
  const nameOk = name.trim().length >= 1
  const members = assignees

  const submit = async (e) => {
    e?.preventDefault()
    if (busy || !canCreate || blocking || labelUsed || !reasonOk || !nameOk) return
    setBusy(true)
    setError('')
    setFieldErr({})
    try {
      const res = await createDocBaseline(projectId, doc.id, {
        name: name.trim(),
        reason: reason.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(label.trim() ? { versionLabel: label.trim() } : {}),
        includeDescendants: descendants,
        ...(signatories.length ? { signatories } : {}),
      })
      setDone(res)
      onCreated?.(res)
    } catch (err) {
      if (err?.code === 'VERSION_LABEL_USED') {
        setFieldErr({
          label: baselineErrorText(err, t),
          suggested: err?.data?.suggestedVersionLabel || '',
        })
        setServerUsed((u) => [...u, label.trim()])
      } else if (err?.code === 'DUPLICATE_NAME') setFieldErr({ name: baselineErrorText(err, t) })
      else if (err?.code === 'BASELINE_PRECONDITIONS') {
        if (err?.data?.warnings) setWarnings(err.data.warnings)
        setError(baselineErrorText(err, t))
      } else setError(baselineErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }

  const footer = done ? (
    <div className="flex justify-end">
      <Button variant="primary" onClick={onClose} data-testid="take-close">
        {t('common.close')}
      </Button>
    </div>
  ) : (
    <div className="flex items-center justify-end gap-2">
      <Button
        variant="primary"
        onClick={submit}
        loading={busy}
        disabled={!canCreate || blocking || labelUsed || !reasonOk || !nameOk}
        data-testid="take-submit"
      >
        {t('bl.take.submit')}
      </Button>
      <Button onClick={onClose} disabled={busy} data-testid="take-cancel">
        {t('form.cancel')}
      </Button>
    </div>
  )

  return (
    <Modal
      open={open}
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('bl.take.title')}
      subtitle={doc ? `${doc.code} — ${doc.title}` : ''}
      maxWidth="max-w-3xl"
      footer={footer}
    >
      {done ? (
        <div className="space-y-3" data-testid="take-done">
          <p role="status" className="text-sm font-semibold text-ui-ok">
            ✓ {t('bl.take.done', { name: done.name, label: done.versionLabel || '' })}
          </p>
          {done.signatories?.length > 0 && (
            <p className="text-[13px] text-ui-text-2">
              {t('bl.take.doneSignatories', { n: done.signatories.length })}
            </p>
          )}
          <div>
            <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
              {t('bl.warn.title')}
            </h3>
            <PreconditionList warnings={done.warnings} projectId={projectId} docId={doc.id} />
          </div>
        </div>
      ) : loadError ? (
        <p role="alert" className="text-sm text-ui-err" data-testid="take-load-error">
          {loadError}
        </p>
      ) : !pre ? (
        <p role="status" className="text-sm text-ui-text-3">
          {t('app.loading')}
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4" data-testid="take-form">
          <BaselineReadiness
            projectId={projectId}
            documentId={doc.id}
            compact
            onGoTo={(destination) => {
              const href = `${projectPath(projectId, destination.page)}${destination.search ? `?${destination.search}` : ''}`
              window.open(href, '_blank', 'noopener,noreferrer')
            }}
          />
          <p className="text-xs text-ui-text-3">{t('di.readiness.newTab')}</p>
          <section aria-labelledby="take-warn-h">
            <h3
              id="take-warn-h"
              className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3"
            >
              {t('bl.warn.title')}
            </h3>
            <PreconditionList warnings={activeWarnings} projectId={projectId} docId={doc.id} />
            {blocking && (
              <p
                role="alert"
                className="mt-2 text-[13px] font-semibold text-ui-err"
                data-testid="take-blocked"
              >
                {t('bl.take.blocked')}
              </p>
            )}
            {pre.policy?.baselineRequiresApproved && !blocking && (
              <p className="mt-1 text-xs text-ui-text-3">{t('bl.take.policyOn')}</p>
            )}
            {hiddenCount > 0 && (
              <p
                role="alert"
                className="mt-2 text-[13px] font-semibold text-ui-err"
                data-testid="take-hidden"
              >
                {t('bl.take.hidden', { n: hiddenCount })}
              </p>
            )}
            {pre.canCreate === false && hiddenCount === 0 && (
              <p
                role="alert"
                className="mt-2 text-[13px] font-semibold text-ui-err"
                data-testid="take-notlead"
              >
                {t('bl.err.PROJECT_LEAD_REQUIRED')}
              </p>
            )}
          </section>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('bl.take.name')} error={fieldErr.name}>
              <Input
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
                data-testid="take-name"
                autoFocus
              />
            </Field>
            <Field
              label={t('bl.take.label')}
              help={t('bl.take.labelHelp', {
                cur: pre.currentVersionLabel || '—',
                next: pre.nextVersionLabel || '',
              })}
              error={
                labelUsed
                  ? t('bl.take.labelUsed', {
                      label: label.trim(),
                      next:
                        fieldErr.suggested ||
                        pre.nextVersionLabel ||
                        pre.suggestedVersionLabel ||
                        '',
                    })
                  : fieldErr.label
              }
            >
              <Input
                value={label}
                maxLength={40}
                onChange={(e) => {
                  setLabel(e.target.value)
                  setLabelTouched(true)
                  setFieldErr((f) => ({ ...f, label: '' }))
                }}
                data-testid="take-label"
                className="font-mono"
              />
            </Field>
          </div>
          <div className="-mt-2 flex flex-wrap gap-2 text-xs">
            {[pre.suggestedVersionLabel, pre.nextVersionLabel]
              .filter((x, i, a) => x && a.indexOf(x) === i && x !== label)
              .map((x) => (
                <button
                  key={x}
                  type="button"
                  className="ui-focus rounded border border-ui-field px-2 py-0.5 font-mono hover:bg-ui-surface-2"
                  onClick={() => {
                    setLabel(x)
                    setLabelTouched(true)
                    setFieldErr((f) => ({ ...f, label: '' }))
                  }}
                  data-testid={`take-use-${x}`}
                >
                  {t('bl.take.useLabel', { label: x })}
                </button>
              ))}
          </div>
          <Field label={t('bl.take.reason')} help={t('bl.take.reasonHelp')}>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={500}
              data-testid="take-reason"
              className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
            />
          </Field>
          <Field label={t('bl.take.description')}>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              maxLength={5000}
              data-testid="take-description"
              className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
            />
          </Field>

          <label className="flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={descendants}
              onChange={(e) => {
                setDescendants(e.target.checked)
                loadPre(e.target.checked)
              }}
              data-testid="take-descendants"
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold text-ui-text">{t('bl.take.descendants')}</span>
              <span className="block text-xs text-ui-text-3">
                {t('bl.take.descendantsHelp')}
                {descendants && pre.documents?.length > 1 && (
                  <> ({pre.documents.map((d) => d.code).join(', ')})</>
                )}
              </span>
            </span>
          </label>

          <p className="text-xs text-ui-text-3" data-testid="take-counts">
            {t('bl.take.counts', {
              nodes: pre.counts?.nodes ?? 0,
              reqs: pre.counts?.requirements ?? 0,
              tests: pre.counts?.tests ?? 0,
              links: pre.counts?.links ?? 0,
            })}
          </p>

          <fieldset>
            <legend className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
              {t('bl.take.signatories')}
            </legend>
            <p className="mb-2 text-xs text-ui-text-3">
              {t('bl.take.signatoriesHelp')}
              {pre.policy?.requireFourEyes && ` ${t('bl.take.fourEyesNote')}`}
            </p>
            <SignatoryPicker
              roles={pre.signatureRoles || []}
              members={members}
              value={signatories}
              onChange={setSignatories}
            />
          </fieldset>

          {error && (
            <p
              role="alert"
              className="text-[13px] font-medium text-ui-err"
              data-testid="take-error"
            >
              {error}
            </p>
          )}
        </form>
      )}
    </Modal>
  )
}
