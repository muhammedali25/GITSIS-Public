import { useCallback, useSyncExternalStore } from 'react'

const receiptStates = new Map()
const receiptListeners = new Map()
export const DRAFT_STEP_MAX = 200
export const DRAFT_STEP_TEXT_MAX = 4000
export const DRAFT_PRECONDITIONS_MAX = 10000
export const METHOD_BY_PLAN = { T: 'Test', A: 'Analysis', D: 'Demonstration', I: 'Inspection' }
export const DRAFT_STEP_KINDS = ['standard', 'boundary', 'negative']

export const receiptKeyOf = (projectId, viewerId, requirementId) =>
  `gitsis:ai-test-draft:${JSON.stringify([projectId, viewerId, requirementId])}`

function readStoredReceipt(key) {
  try {
    const record = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (!record || typeof record !== 'object') return null
    if (!['creating', 'created'].includes(record.phase)) return null
    if (record.phase === 'created' && !record.testId) return null
    return record
  } catch {
    return null
  }
}

export function draftReceiptState(key) {
  if (!receiptStates.has(key))
    receiptStates.set(key, { receipt: readStoredReceipt(key), pending: false })
  return receiptStates.get(key)
}

function updateDraftReceiptState(key, values) {
  receiptStates.set(key, { ...draftReceiptState(key), ...values })
  receiptListeners.get(key)?.forEach((listener) => listener())
}

export function writeDraftReceipt(key, record) {
  try {
    if (record) sessionStorage.setItem(key, JSON.stringify(record))
    else sessionStorage.removeItem(key)
  } catch {
    // Keep the same receipt in memory if this browser disables storage.
  }
  updateDraftReceiptState(key, { receipt: record })
}

export function setDraftWritePending(key, pending) {
  updateDraftReceiptState(key, { pending })
}

export function useDraftReceipt(key) {
  const subscribe = useCallback(
    (listener) => {
      if (!receiptListeners.has(key)) receiptListeners.set(key, new Set())
      const listeners = receiptListeners.get(key)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (!listeners.size) receiptListeners.delete(key)
      }
    },
    [key],
  )
  return useSyncExternalStore(subscribe, () => draftReceiptState(key))
}

export function validTestDraft(draft) {
  return Boolean(
    draft?.title.trim() &&
    draft.title.trim().length <= 500 &&
    draft.preconditions.trim().length <= DRAFT_PRECONDITIONS_MAX &&
    Object.values(METHOD_BY_PLAN).includes(draft.verificationMethod) &&
    draft.steps.length > 0 &&
    draft.steps.length <= DRAFT_STEP_MAX &&
    draft.steps.every(
      (step) =>
        step.action.trim() &&
        step.action.trim().length <= DRAFT_STEP_TEXT_MAX &&
        step.expected.trim() &&
        step.expected.trim().length <= DRAFT_STEP_TEXT_MAX &&
        DRAFT_STEP_KINDS.includes(step.kind),
    ),
  )
}

export const definitelyRejected = (error) =>
  error?.actorChanged === true ||
  (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500)
