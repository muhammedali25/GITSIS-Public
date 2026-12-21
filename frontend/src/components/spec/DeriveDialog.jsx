import { useEffect, useMemo, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import useDirectDocumentLinks, { canReceiveItem } from './useDirectDocumentLinks.js'
import { Button, Field, Input, Select } from '../ui/index.js'
import { deriveRequirements, specErrorText } from '../../services/specDocumentsService.js'

import useDataModel from '../../hooks/useDataModel.js'
import PlannedMethodsField from './PlannedMethodsField.jsx'
import { derivationTargets } from './documentModel.js'

export { derivationTargets }

export default function DeriveDialog({
  open,
  onClose,
  projectId,
  sources = [], // [{ requirementId, text_id, type }]
  currentDoc,
  documents = [],
  documentsLoading = false,
  documentsError = null,
  components = [],
  methods = [],
  onOpenTarget,
  onDone,
}) {
  const { t } = useLang()
  const { model } = useDataModel()
  const { can, currentUser, isProjectLead } = useSafeAuth()
  const type = model.authoringType('requirement', can)
  const locked = !isProjectLead && sources.some((s) => s.locked)
  const allowed = Boolean(
    type &&
    can('manage_documents') &&
    can('link_satisfies', 'req-system') &&
    !locked &&
    sources.length &&
    sources.every((s) => model.primaryChildTypes(s.type).includes(type)),
  )
  const map = useDirectDocumentLinks({
    open: open && allowed,
    projectId,
    sourceId: currentDoc?.id,
    actorId: currentUser?.id,
    requirementId: sources.length === 1 ? sources[0].requirementId : null,
  })
  const targets = useMemo(() => {
    if (documentsLoading || documentsError || !map.sourceId) return []
    return derivationTargets(
      documents,
      { id: map.sourceId },
      { links: map.links, model, can },
    ).filter((d) => canReceiveItem(d, map.blockedDocs))
  }, [
    documents,
    documentsLoading,
    documentsError,
    map.sourceId,
    map.links,
    map.blockedDocs,
    model,
    can,
  ])
  const [choice, setTarget] = useState('')
  const target = targets.some((d) => d.id === choice) ? choice : targets[0]?.id || ''
  const [mode, setMode] = useState('each')
  const [count, setCount] = useState(1)
  const [componentId, setComponentId] = useState('')
  const [method, setMethod] = useState('')
  const [copyText, setCopyText] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!open) return
    setTarget('')
    setMode('each')
    setCount(1)
    setComponentId('')
    setMethod('')
    setCopyText(false)
    setBusy(false)
    setError('')
    setResult(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const submit = async () => {
    if (!allowed || !target || busy) return
    setBusy(true)
    setError('')
    try {
      const body = {
        sourceRequirementIds: sources.map((s) => s.requirementId),
        mode,
        ...(mode === 'each' ? { count: Math.max(1, Math.min(20, Number(count) || 1)) } : {}),
        targetDocumentId: target,
        type,
        ...(componentId ? { componentId } : {}),
        ...(method ? { plannedVerificationMethod: method } : {}),
        ...(copyText ? { copyText: true } : {}),
      }
      const res = await deriveRequirements(projectId, body)
      setResult(res)
      onDone?.(res)
    } catch (err) {
      setError(specErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('spec.derive.title')}
      subtitle={t('spec.derive.sub', { n: sources.length })}
      maxWidth="max-w-xl"
      persistent
      footer={
        result ? (
          <>
            <Button onClick={onClose}>{t('common.close')}</Button>
            {result.targetDocumentId && onOpenTarget && (
              <Button
                variant="primary"
                onClick={() => onOpenTarget?.(result.targetDocumentId, result.created?.[0]?.nodeId)}
                data-testid="derive-open-target"
              >
                {t('spec.derive.openTarget')}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={submit}
              disabled={!allowed || !target}
              loading={busy}
              data-testid="derive-submit"
            >
              {t('spec.derive.run')}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div data-testid="derive-result" className="space-y-2 text-sm">
          <p className="font-semibold text-ui-ok">
            {t('spec.derive.done', { n: result.created?.length || 0, links: result.links ?? 0 })}
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {(result.created || []).map((c) => (
              <li
                key={c.requirementId}
                className="rounded border border-ui-line bg-ui-surface-2 px-1.5 py-0.5 font-mono text-xs font-semibold"
              >
                {c.text_id}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="space-y-3" data-testid="derive-form">
          <ul className="flex flex-wrap gap-1.5" aria-label={t('spec.derive.sources')}>
            {sources.map((s) => (
              <li
                key={s.requirementId}
                className="rounded border border-ui-line bg-ui-surface-2 px-1.5 py-0.5 font-mono text-xs font-semibold"
              >
                {s.text_id}
              </li>
            ))}
          </ul>
          <Field label={t('spec.derive.target')}>
            <Select
              required
              disabled={busy || !target}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              data-testid="derive-target"
            >
              {targets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.title}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-ui-text-3" role="status">
            {t(
              map.loading || documentsLoading
                ? 'app.loading'
                : locked
                  ? 'linkadd.subjectLocked'
                  : map.error || documentsError || !allowed
                    ? 'linkadd.checkFailed'
                    : target
                      ? 'linkadd.direct'
                      : 'linkadd.noTarget',
            )}
          </p>
          <fieldset className="space-y-1.5">
            <legend className="mb-1 text-xs font-semibold text-ui-text-2">
              {t('spec.derive.mode')}
            </legend>
            {['each', 'combined'].map((m) => (
              <label key={m} className="flex items-start gap-2 text-[13px] text-ui-text">
                <input
                  type="radio"
                  name="derive-mode"
                  checked={mode === m}
                  onChange={() => setMode(m)}
                  className="mt-0.5"
                  data-testid={`derive-mode-${m}`}
                />
                <span>
                  <span className="font-semibold">{t(`spec.derive.mode.${m}`)}</span>
                  <span className="block text-xs text-ui-text-3">
                    {t(`spec.derive.mode.${m}.help`)}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          {mode === 'each' && (
            <Field label={t('spec.derive.count')}>
              <Input
                type="number"
                min={1}
                max={20}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="!w-24"
                data-testid="derive-count"
              />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('spec.derive.component')}>
              <Select value={componentId} onChange={(e) => setComponentId(e.target.value)}>
                <option value="">{t('spec.derive.component.default')}</option>
                {components.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('spec.method.label')}>
              <PlannedMethodsField
                value={method}
                onChange={setMethod}
                methods={methods}
                testId="derive-method"
              />
            </Field>
          </div>
          {(sources.length === 1 || mode === 'each') && (
            <label className="flex items-center gap-2 text-[13px] text-ui-text">
              <input
                type="checkbox"
                checked={copyText}
                onChange={(e) => setCopyText(e.target.checked)}
              />
              {t('spec.derive.copyText')}
            </label>
          )}
          {error && (
            <p
              role="alert"
              data-testid="derive-error"
              className="rounded-md bg-ui-err-bg px-3 py-2 text-xs text-ui-err"
            >
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
