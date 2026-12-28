import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Modal from '../../components/common/Modal.jsx'
import { Button } from '../../components/ui/index.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { convertScenario, getScenarioConversionOptions } from '../../services/whatIfService.js'
import { projectPath } from '../../utils/routes.js'
import { confirmLeave } from '../../utils/unsavedChanges.js'
import { analysisLabel, indexNodes, nodeTitle } from './whatIfAnalysisData.js'
import { displayField, entityKey, fieldLabel } from './whatIfFields.js'
import { useDraftGuard, useRead, useWrite } from './whatIfRequests.js'
import { errorText } from './whatIfText.js'
import { field, ReadStatus } from './whatIfUi.jsx'

function proposalOptions(options, record) {
  if (
    options?.analysisId !== record.id ||
    !Number.isSafeInteger(options.expectedVersion) ||
    options.expectedVersion < 1 ||
    !Array.isArray(options.proposalOperationIds)
  )
    return null
  const ids = new Set(options.proposalOperationIds)
  if (ids.size !== options.proposalOperationIds.length) return null
  const matches = (record.data.operations || []).filter(
    (op) =>
      ids.has(op.operationId) &&
      ['edit', 'clause_change'].includes(op.kind) &&
      op.target &&
      op.field,
  )
  return matches.length === ids.size ? matches : null
}

function receiptValid(receipt) {
  return (
    typeof receipt?.changeRequest?.id === 'string' &&
    receipt.changeRequest.id.length > 0 &&
    typeof receipt.changeRequest.code === 'string' &&
    receipt.changeRequest.code.length > 0 &&
    receipt.impactSeq === 1 &&
    Array.isArray(receipt.proposalIds) &&
    Number.isSafeInteger(receipt.version) &&
    receipt.version > 0
  )
}

function ConversionReview({ pid, row, record, t, disabled, onConverted }) {
  const actor = useAuth().currentUser?.id
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [selected, setSelected] = useState([])
  const [attempt, setAttempt] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [error, setError] = useState(null)
  const closing = useRef(null)
  useLayoutEffect(
    () => () => {
      closing.current = null
    },
    [],
  )
  const { saving, write } = useWrite((failure) => {
    setError(failure)
    if (failure.actorChanged || (failure.status >= 400 && failure.status < 500)) {
      setAttempt(null)
      resource.reload()
    }
  })
  const load = useCallback(
    (signal) => getScenarioConversionOptions(pid, row.id, record.id, signal, actor),
    [pid, row.id, record.id, actor],
  )
  const resource = useRead(open && !attempt && !receipt ? load : null)
  const options = resource.data
  const proposals = proposalOptions(options, record)
  const targets = indexNodes(record.data.nodes)
  const eligibleIds = (proposals || []).map((op) => op.operationId)
  const chosen = eligibleIds.filter((id) => selected.includes(id))
  const canPublish = Boolean(
    proposals &&
    title.trim() &&
    title.length <= 250 &&
    description.length <= 5000 &&
    !saving &&
    !attempt &&
    !disabled,
  )
  useDraftGuard(!receipt && Boolean(attempt || (open && (title || description || selected.length))))

  function send(body) {
    if (saving || disabled || closing.current) return
    setError(null)
    setAttempt(body)
    write(
      (signal, expectedActor) => convertScenario(pid, row.id, body, signal, expectedActor),
      (result) => {
        if (!receiptValid(result)) throw new Error()
        setReceipt(result)
        setAttempt(null)
      },
    )
  }
  function endReview() {
    setOpen(false)
    setTitle('')
    setDescription('')
    setSelected([])
    setError(null)
    setAttempt(null)
    if (receipt || attempt) onConverted()
  }
  function close() {
    if (saving || closing.current) return
    if (!attempt) return endReview()
    const pending = {}
    closing.current = pending
    confirmLeave().then((allowed) => {
      if (closing.current !== pending) return
      closing.current = null
      if (allowed) endReview()
    })
  }
  const details =
    receipt &&
    `${projectPath(pid, 'change-requests')}?${new URLSearchParams({ cr: receipt.changeRequest.id, tab: 'impact' })}`
  return (
    <>
      <Button
        onClick={() => {
          resource.reload()
          setOpen(true)
        }}
        disabled={disabled || saving}
      >
        {t.convert}
      </Button>
      <Modal
        open={open}
        persistent
        guarded={Boolean(attempt)}
        title={t.convert}
        onClose={close}
        footer={
          receipt ? null : attempt ? (
            <>
              <Button disabled={saving || disabled} variant="primary" onClick={() => send(attempt)}>
                {t.retryConversion}
              </Button>
              <Button onClick={close} disabled={saving}>
                {t.close}
              </Button>
            </>
          ) : (
            <>
              <Button variant="primary" type="submit" form="what-if-form" disabled={!canPublish}>
                {t.createDraftRequest}
              </Button>
              <Button onClick={close}>{t.cancel}</Button>
            </>
          )
        }
      >
        {receipt ? (
          <div className="space-y-3">
            <p role="status">
              {receipt.changeRequest.code} · {t.convertedDraft}
            </p>
            <Link
              className="ui-focus inline-block rounded text-sm font-semibold text-ui-accent-soft-fg underline"
              to={details}
            >
              {t.openChangeRequest}
            </Link>
          </div>
        ) : attempt ? (
          <div className="space-y-3">
            <p className="text-sm">{analysisLabel(record, t)}</p>
            <p className="break-words font-semibold">{attempt.title}</p>
            <p role={saving ? 'status' : 'alert'}>
              {saving ? t.converting : t.conversionUncertain}
            </p>
          </div>
        ) : (
          <form
            id="what-if-form"
            className="min-w-0 space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (canPublish)
                send({
                  expectedVersion: options.expectedVersion,
                  analysisId: record.id,
                  title: title.trim(),
                  description: description.trim(),
                  proposalOperationIds: chosen,
                })
            }}
          >
            <div className="text-sm text-ui-text-2">
              <p className="font-semibold">{analysisLabel(record, t)}</p>
              <p>
                {t.frozenHash} <span className="break-all font-mono">{record.hash}</span>
              </p>
            </div>
            <p className="text-sm">{t.conversionScope}</p>
            <label className="block">
              {t.changeRequestTitle}
              <input
                className={field}
                required
                maxLength={250}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label className="block">
              {t.changeRequestDescription}
              <textarea
                className={field}
                rows={2}
                maxLength={5000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <ReadStatus resource={resource} t={t} />
            {!resource.loading && !resource.error && !proposals && (
              <div role="alert">
                {t.conversionInvalidOptions} <Button onClick={resource.reload}>{t.retry}</Button>
              </div>
            )}
            {proposals && (
              <fieldset className="min-w-0 space-y-2">
                <legend className="mb-1 font-semibold">{t.conversionProposals}</legend>
                {proposals.length === 0 && <p>{t.noConversionProposals}</p>}
                {proposals.map((op) => {
                  const target = targets.get(entityKey(op.target))
                  return (
                    <label
                      key={op.operationId}
                      className="flex min-w-0 items-start gap-2 rounded border border-ui-line p-2"
                    >
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={chosen.includes(op.operationId)}
                        onChange={(event) => {
                          const checked = event.target.checked
                          setSelected((ids) =>
                            checked
                              ? [...ids, op.operationId]
                              : ids.filter((id) => id !== op.operationId),
                          )
                        }}
                      />
                      <span className="min-w-0 break-words text-sm">
                        <span className="block font-semibold">
                          {target ? nodeTitle(target, t) : t[op.target.entityType]} ·{' '}
                          {fieldLabel(op.field, t)}
                        </span>
                        <span className="whitespace-pre-wrap">
                          {displayField(op.field, op.proposedValue, t)}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )}
            {error && !resource.error && (
              <p role="alert">
                {error.code === 'NO_CHANGE' ? t.conversionChanged : errorText(error, t)}
              </p>
            )}
          </form>
        )}
      </Modal>
    </>
  )
}

export default function WhatIfConversion({ row, record, ...props }) {
  const latest = (row.analyses || []).reduce(
    (best, analysis) =>
      analysis.planVersion === row.planVersion && (!best || analysis.seq > best.seq)
        ? analysis
        : best,
    null,
  )
  if (
    row.capabilities?.convert !== true ||
    !row.allowedActions?.includes('convert') ||
    row.status !== 'analysed' ||
    (record.data.structure && record.data.convertible !== true) ||
    latest?.id !== record.id
  )
    return null
  return <ConversionReview row={row} record={record} {...props} />
}
