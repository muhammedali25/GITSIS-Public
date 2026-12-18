import { useEffect, useState, useSyncExternalStore } from 'react'
import { getQuestionAvailability } from '../../services/localAiService.js'

export const OPEN_QUESTION_EVENT = 'gitsis:open-query-question'
const targets = new Set()
const subscribers = new Set()

function subscribe(listener) {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}

export function registerQueryQuestion(target) {
  targets.add(target)
  subscribers.forEach((listener) => listener())
  return () => {
    targets.delete(target)
    subscribers.forEach((listener) => listener())
  }
}

export function useAvailableQueryQuestion(projectId) {
  return useSyncExternalStore(
    subscribe,
    () => {
      const candidates = [...targets].filter((target) => target.projectId === projectId)
      return candidates.length === 1 ? candidates[0] : null
    },
    () => null,
  )
}

export function openQueryQuestion({ projectId, entity, navKey }) {
  window.dispatchEvent(
    new CustomEvent(OPEN_QUESTION_EVENT, { detail: { projectId, entity, navKey } }),
  )
}

export default function useQuestionAvailability(projectId, entity, viewerId, enabled = true) {
  const key = JSON.stringify([projectId, entity, viewerId])
  const [availableKey, setAvailableKey] = useState(null)
  useEffect(() => {
    setAvailableKey(null)
    if (!projectId || !entity || !viewerId || !enabled) return
    const request = new AbortController()
    getQuestionAvailability(projectId, entity, request.signal, viewerId)
      .then((result) => {
        if (!request.signal.aborted && result?.available === true) setAvailableKey(key)
      })
      .catch(() => {})
    return () => request.abort()
  }, [projectId, entity, viewerId, enabled, key])
  return enabled && availableKey === key
}
