import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { aiErrorKey } from '../../services/aiEngineService.js'
import { getTestDraftAvailability, suggestTestDraft } from '../../services/localAiService.js'
import { createLink, createTestCase, getTestCase } from '../../services/dataService.js'
import { getItemRow } from '../../services/queryService.js'
import { resolveCodes } from '../../services/codeResolutionService.js'
import Modal from '../common/Modal.jsx'
import { Button, Input, Select } from '../ui/index.js'
import { parsePlannedMethods } from '../../utils/plannedMethods.js'
import { typeLabel } from '../../utils/valueLabels.js'
import {
  DRAFT_PRECONDITIONS_MAX,
  DRAFT_STEP_KINDS,
  DRAFT_STEP_MAX,
  DRAFT_STEP_TEXT_MAX,
  METHOD_BY_PLAN,
  definitelyRejected,
  draftReceiptState,
  receiptKeyOf,
  setDraftWritePending,
  useDraftReceipt,
  validTestDraft,
  writeDraftReceipt,
} from './testDraftModel.js'
import { windowTitle } from '../../utils/uiHeading.js'

const stopError = (code) => Object.assign(new Error(), { code })

function DraftArea({ label, value, maxLength, onChange, rows = 2 }) {
  return (
    <label className="block min-w-0 text-xs font-semibold text-ui-text-2">
      {label}
      <textarea
        value={value}
        rows={rows}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        className="ui-focus mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2 py-1.5 text-sm font-normal text-ui-text"
      />
    </label>
  )
}

function DraftEditor({ draft, options, optionIndex, onOption, onChange, disabled }) {
  const { t, lang } = useLang()
  const { model } = useDataModel()
  const update = (field, value) => onChange({ ...draft, [field]: value })
  const updateStep = (index, property, value) =>
    update(
      'steps',
      draft.steps.map((step, i) => (i === index ? { ...step, [property]: value } : step)),
    )
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3">
      <label className="block text-xs font-semibold text-ui-text-2">
        {t('localAi.title')}
        <Input
          className="mt-1"
          value={draft.title}
          maxLength={500}
          onChange={(event) => update('title', event.target.value)}
        />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block min-w-0 text-xs font-semibold text-ui-text-2">
          {t('localAi.testType')}
          <Select
            value={optionIndex}
            onChange={(event) => onOption(Number(event.target.value))}
            className="mt-1"
          >
            {options.map((option, index) => (
              <option value={index} key={JSON.stringify(option)}>
                {typeLabel(option.type, t)} · {model.linkName(option.linkType, 'forward', lang)}
              </option>
            ))}
          </Select>
        </label>
        <label className="block min-w-0 text-xs font-semibold text-ui-text-2">
          {t('localAi.method')}
          <Select
            value={draft.verificationMethod}
            onChange={(event) => update('verificationMethod', event.target.value)}
            className="mt-1"
          >
            {Object.entries(METHOD_BY_PLAN).map(([key, value]) => (
              <option value={value} key={key}>
                {t(`localAi.method.${key}`)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <DraftArea
        label={t('localAi.preconditions')}
        value={draft.preconditions}
        maxLength={DRAFT_PRECONDITIONS_MAX}
        onChange={(value) => update('preconditions', value)}
      />
      <ol className="space-y-2">
        {draft.steps.map((step, index) => (
          <li key={step.key} className="min-w-0 space-y-2 rounded-md border border-ui-line p-2">
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 text-xs font-semibold text-ui-text-2">
                {t('localAi.step', { n: index + 1 })}
                <Select
                  value={step.kind}
                  className="mt-1"
                  onChange={(event) => updateStep(index, 'kind', event.target.value)}
                >
                  {DRAFT_STEP_KINDS.map((kind) => (
                    <option value={kind} key={kind}>
                      {t(`localAi.step.${kind}`)}
                    </option>
                  ))}
                </Select>
              </label>
              <Button
                size="sm"
                disabled={draft.steps.length <= 1}
                onClick={() =>
                  update(
                    'steps',
                    draft.steps.filter((x) => x.key !== step.key),
                  )
                }
              >
                {t('localAi.removeStep', { n: index + 1 })}
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <DraftArea
                label={t('localAi.action')}
                value={step.action}
                maxLength={DRAFT_STEP_TEXT_MAX}
                onChange={(value) => updateStep(index, 'action', value)}
              />
              <DraftArea
                label={t('localAi.expected')}
                value={step.expected}
                maxLength={DRAFT_STEP_TEXT_MAX}
                onChange={(value) => updateStep(index, 'expected', value)}
              />
            </div>
          </li>
        ))}
      </ol>
      <Button
        size="sm"
        disabled={draft.steps.length >= DRAFT_STEP_MAX}
        onClick={() =>
          onChange({
            ...draft,
            steps: [
              ...draft.steps,
              { key: draft.nextKey, kind: 'standard', action: '', expected: '' },
            ],
            nextKey: draft.nextKey + 1,
          })
        }
      >
        {t('localAi.addStep')}
      </Button>
    </fieldset>
  )
}

function TestDraftSession({ projectId, requirementId, viewerId, onCreated }) {
  const { t, lang } = useLang()
  const actor = { expectedActorId: viewerId }
  const storageKey = receiptKeyOf(projectId, viewerId, requirementId)
  const { receipt, pending: pendingWrite } = useDraftReceipt(storageKey)
  const [available, setAvailable] = useState(false)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(null)
  const [source, setSource] = useState(null)
  const [options, setOptions] = useState([])
  const [optionIndex, setOptionIndex] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)
  const [completed, setCompleted] = useState(null)
  const [code, setCode] = useState('')
  const [reconciled, setReconciled] = useState(null)
  const [discardOpen, setDiscardOpen] = useState(false)
  const generating = useRef(null)
  const active = useRef(false)

  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
      generating.current?.abort()
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getTestDraftAvailability(projectId, requirementId, controller.signal, viewerId)
      .then((result) => {
        if (!controller.signal.aborted && result?.available === true) setAvailable(true)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [projectId, requirementId, viewerId])
  const storeReceipt = (value) => writeDraftReceipt(storageKey, value)
  const close = () => {
    if (busy && busy !== 'generate') return
    generating.current?.abort()
    generating.current = null
    setBusy('')
    setDiscardOpen(false)
    setOpen(false)
  }

  const generate = async () => {
    const current = draftReceiptState(storageKey)
    if (!active.current || !available || current.receipt || current.pending || generating.current)
      return
    const controller = new AbortController()
    generating.current = controller
    setBusy('generate')
    setError(null)
    setCompleted(null)
    try {
      const result = await suggestTestDraft(
        projectId,
        { requirementId, lang },
        controller.signal,
        viewerId,
      )
      if (controller.signal.aborted) return
      const suggestion = result?.suggestions?.[0]
      if (result?.source?.id !== requirementId || !suggestion || !result.options?.length)
        throw stopError('AI_BRIDGE_ERROR')
      setDraft({
        ...suggestion,
        steps: suggestion.steps.map((step, key) => ({ ...step, key })),
        nextKey: suggestion.steps.length,
        // Öneri birden fazla yöntem içerebilir: test yöntemi karşılığı olan ilki ön doldurulur.
        verificationMethod:
          METHOD_BY_PLAN[
            parsePlannedMethods(result.plannedVerificationMethod).find((k) => METHOD_BY_PLAN[k])
          ] || 'Test',
      })
      setSource(result.source)
      setOptions(result.options)
      setOptionIndex(0)
    } catch (e) {
      if (!controller.signal.aborted) setError(e)
    } finally {
      if (generating.current === controller) {
        generating.current = null
        setBusy('')
      }
    }
  }

  const verifyExisting = async (verification, test) => {
    if (!active.current) return false
    const requirement = await getItemRow(projectId, 'requirement', requirementId, actor)
    if (!active.current) return false
    if (
      requirement?.id !== requirementId ||
      requirement.version !== verification.sourceVersion ||
      !Number.isInteger(requirement.clearanceLevel) ||
      !Number.isInteger(test?.clearanceLevel) ||
      test.clearanceLevel < requirement.clearanceLevel
    )
      throw stopError('AI_SOURCE_STALE')
    if (test.type !== verification.type) throw stopError('AI_RECONCILE_NOT_FOUND')
    return true
  }

  const complete = async (verification, test) => {
    if (!active.current) return
    await createLink(
      projectId,
      { fromId: requirementId, toId: test.id, type: verification.linkType },
      actor,
    )
    storeReceipt(null)
    if (!active.current) return
    setCompleted(test)
    setDraft(null)
    try {
      await onCreated?.(test)
    } catch {
      /* Creation and linking are already confirmed. */
    }
  }

  const runWrite = async (phase, action) => {
    if (!active.current || draftReceiptState(storageKey).pending || generating.current) return
    setDraftWritePending(storageKey, true)
    setBusy(phase)
    setError(null)
    try {
      await action()
    } catch (e) {
      if (active.current) setError(e)
    } finally {
      setDraftWritePending(storageKey, false)
      if (active.current) setBusy('')
    }
  }

  const publish = () =>
    runWrite('publish', async () => {
      const option = options[optionIndex]
      if (receipt || !option || !source || !validTestDraft(draft)) return
      if (draftReceiptState(storageKey).receipt) return
      const verification = {
        phase: 'creating',
        type: option.type,
        linkType: option.linkType,
        sourceVersion: source.version,
      }
      storeReceipt(verification)
      let test
      try {
        test = await createTestCase(
          projectId,
          {
            type: option.type,
            title: draft.title.trim(),
            preconditions: draft.preconditions.trim(),
            verificationMethod: draft.verificationMethod,
            clearanceLevel: source.clearanceLevel,
            steps: draft.steps.map((step) => ({
              action: step.action.trim(),
              expected: step.expected.trim(),
            })),
            sourceRequirementId: requirementId,
            expectedSourceVersion: source.version,
            sourceVerificationLinkType: option.linkType,
          },
          actor,
        )
        if (!test?.id) throw stopError('AI_CREATE_UNKNOWN')
      } catch (e) {
        if (definitelyRejected(e)) {
          storeReceipt(null)
          throw e
        }
        throw stopError('AI_CREATE_UNKNOWN')
      }
      const created = { ...verification, phase: 'created', testId: test.id }
      storeReceipt(created)
      if (await verifyExisting(created, test)) await complete(created, test)
    })

  const retryLink = () =>
    runWrite('link', async () => {
      const test = await getTestCase(projectId, receipt.testId, actor)
      if (await verifyExisting(receipt, test)) await complete(receipt, test)
    })

  const checkCode = () =>
    runWrite('check', async () => {
      setReconciled(null)
      const result = await resolveCodes(projectId, [code.trim()], actor)
      if (!active.current) return
      const match = result?.items?.find((row) => row.entityType === 'testcase')
      if (!match) throw stopError('AI_RECONCILE_NOT_FOUND')
      const test = await getTestCase(projectId, match.id, actor)
      if ((await verifyExisting(receipt, test)) && active.current) setReconciled(test)
    })

  const useExisting = () => {
    const current = draftReceiptState(storageKey)
    if (!active.current || current.pending || current.receipt !== receipt || !reconciled) return
    storeReceipt({ ...receipt, phase: 'created', testId: reconciled.id })
    setReconciled(null)
    setCode('')
  }

  const discardRecovery = () => {
    const current = draftReceiptState(storageKey)
    if (!active.current || current.pending || current.receipt !== receipt) return
    storeReceipt(null)
    setDiscardOpen(false)
    setDraft(null)
    setReconciled(null)
    setCode('')
    setError(null)
  }

  if (!available && !receipt && !open) return null
  const errorKey =
    error?.code === 'AI_SOURCE_STALE'
      ? 'localAi.sourceStale'
      : error?.code === 'AI_CREATE_UNKNOWN'
        ? 'localAi.createUnknown'
        : error?.code === 'AI_RECONCILE_NOT_FOUND'
          ? 'localAi.testNotFound'
          : error
            ? receipt?.phase === 'created'
              ? 'localAi.linkFailed'
              : aiErrorKey(error) || 'localAi.requestError'
            : ''
  // Altlık aşamaya göre değişir: bağlantıyı yeniden deneme ve kurtarma, taslak üretme, oluşturma.
  const retry = receipt?.phase === 'created' && busy !== 'publish'
  const recover = receipt && !pendingWrite
  const start = !receipt && !draft && !completed && !pendingWrite
  const footer =
    retry || recover ? (
      <>
        {retry && (
          <Button
            variant="primary"
            onClick={retryLink}
            loading={busy === 'link'}
            disabled={pendingWrite}
          >
            {t('localAi.retryLink')}
          </Button>
        )}
        {recover && !discardOpen && (
          <Button onClick={() => setDiscardOpen(true)}>{t('localAi.stopRecovery')}</Button>
        )}
        {recover && discardOpen && (
          <>
            <Button onClick={discardRecovery}>{t('localAi.clearRecovery')}</Button>
            <Button onClick={() => setDiscardOpen(false)}>{t('common.cancel')}</Button>
          </>
        )}
      </>
    ) : start ? (
      <Button
        variant="primary"
        onClick={generate}
        loading={busy === 'generate'}
        disabled={!available}
      >
        {t('localAi.generateDraft')}
      </Button>
    ) : !receipt && draft ? (
      <>
        <Button
          variant="primary"
          onClick={publish}
          disabled={!validTestDraft(draft) || Boolean(busy)}
        >
          {t('localAi.createAndLink')}
        </Button>
        <Button onClick={generate} disabled={Boolean(busy)}>
          {t('localAi.generateDraft')}
        </Button>
      </>
    ) : null
  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setOpen(true)
          setError(null)
        }}
        data-testid="ai-test-draft-open"
      >
        {t(receipt ? 'localAi.finishLink' : 'localAi.testDraft')}
      </Button>
      <Modal
        open={open}
        title={windowTitle(t('localAi.testDraft'))}
        onClose={close}
        persistent
        keepOpen={Boolean(busy)}
        footer={footer}
      >
        <div className="space-y-3" data-testid="ai-test-draft">
          {errorKey && (
            <p role="alert" className="text-sm text-ui-err">
              {t(errorKey)}
            </p>
          )}
          {completed && (
            <p role="status" className="text-sm text-ui-ok">
              {t('localAi.createdAndLinked', { code: completed.text_id })}
            </p>
          )}
          {(busy === 'publish' || (receipt?.phase === 'creating' && pendingWrite && !busy)) && (
            <p role="status" className="text-sm text-ui-text-2">
              {t('localAi.creatingTest')}
            </p>
          )}
          {receipt?.phase === 'creating' && (!pendingWrite || busy === 'check') && (
            <div className="space-y-2">
              <p className="text-sm text-ui-text-2">{t('localAi.reconcile')}</p>
              <label className="block text-xs font-semibold">
                {t('localAi.testCode')}
                <Input
                  className="mt-1"
                  value={code}
                  disabled={Boolean(busy)}
                  onChange={(event) => {
                    setCode(event.target.value)
                    setReconciled(null)
                  }}
                />
              </label>
              <Button onClick={checkCode} disabled={!code.trim() || Boolean(busy)}>
                {t('localAi.checkTest')}
              </Button>
              {reconciled && (
                <div className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere] text-sm">
                  <span>
                    {reconciled.text_id} · {reconciled.title}
                  </span>
                  <Button onClick={useExisting}>{t('localAi.useExistingTest')}</Button>
                </div>
              )}
            </div>
          )}
          {receipt?.phase === 'created' && busy !== 'publish' && (
            <div className="space-y-2">
              <p className="text-sm text-ui-text-2">{t('localAi.pendingLink')}</p>
            </div>
          )}
          {receipt && !pendingWrite && discardOpen && (
            <div className="space-y-2 rounded-md border border-ui-line p-2">
              <p className="text-sm text-ui-text-2">
                {t(
                  receipt.phase === 'creating'
                    ? 'localAi.discardUnknown'
                    : 'localAi.discardCreated',
                )}
              </p>
            </div>
          )}
          {!receipt && draft && (
            <>
              <p className="text-sm text-ui-text-2">{t('localAi.reviewDraft')}</p>
              <DraftEditor
                draft={draft}
                options={options}
                optionIndex={optionIndex}
                onOption={setOptionIndex}
                disabled={Boolean(busy)}
                onChange={setDraft}
              />
            </>
          )}
        </div>
      </Modal>
    </>
  )
}

export default function AiTestDraft(props) {
  const { projectId, requirementId, viewerId, scopeKey } = props
  if (!projectId || !requirementId || !viewerId) return null
  return (
    <TestDraftSession
      key={JSON.stringify([projectId, viewerId, requirementId, scopeKey])}
      {...props}
    />
  )
}
