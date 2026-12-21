import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flyMarker, motionOff, visibleBlock, visibleBox } from './liveEffects.js'
import { get, post } from '../../services/apiClient.js'
import { getSessionNotice, subscribeSessionClock } from '../../utils/sessionClock.js'

const EMPTY = []
const item = (id) => document.getElementById('spec-node-' + id)
function shoulder(block, mode) {
  if (!visibleBlock(block)) return null
  const icon = ['edit', 'comment'].includes(mode) ? mode : 'read'
  return block?.querySelector(`[data-live-item] [data-activity="${icon}"]`)
}

// Record only on a real change of item, before React removes the old badge.
function departures(previous, people, userId) {
  if (!previous.length || motionOff()) return EMPTY
  const old = new Map(previous.map((p) => [p.userId, p]))
  const targets = []
  const routes = new Set()
  for (const person of people) {
    const prior = old.get(person.userId)
    if (
      !prior?.nodeId ||
      !person.nodeId ||
      prior.nodeId === person.nodeId ||
      person.userId === userId ||
      !person.userId ||
      prior.demo ||
      person.demo
    )
      continue
    // Aynı iki toplu simge arasındaki eşzamanlı geçişler tek iz paylaşır.
    const route = JSON.stringify([prior.nodeId, prior.mode, person.nodeId, person.mode])
    if (routes.has(route)) continue
    routes.add(route)
    const block = item(prior.nodeId)
    const source = visibleBox(shoulder(block, prior.mode))
    if (source) targets.push({ block, source, id: person.nodeId, mode: person.mode })
  }
  return targets
}
const interval = 4000
const tabKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')

// A map only reads the roster. A document publishes its own visible context.
// Nothing typed in a comment ever enters the payload.
export function useDocumentPresence({
  projectId,
  userId,
  docId,
  enabled,
  selectedId,
  editingId,
  mode,
  nodes,
  simulation = EMPTY,
}) {
  const [state, setState] = useState(null)
  const flights = useRef(EMPTY)
  const [tab] = useState(tabKey)
  const scope = JSON.stringify([projectId, userId, docId])
  const info = useRef()
  const requestUpdate = useRef()
  const sequence = useRef(0)
  info.current = { selectedId, editingId, mode, nodes }

  useEffect(() => {
    if (!enabled || !projectId || !userId) return
    const path = '/projects/' + encodeURIComponent(projectId) + '/document-presence'
    const config = { expectedActorId: userId, timeout: 6500 }
    let stopped = false,
      timer,
      typingTimer,
      request,
      comment,
      signature,
      previous = EMPTY,
      visible = false,
      sent = false,
      last = 0,
      failures = 0
    const schedule = (ms) => {
      clearTimeout(timer)
      if (!stopped && visible) timer = setTimeout(pulse, ms)
    }
    const changed = () => schedule(Math.max(260, 850 - (Date.now() - last)))
    const stopTyping = () => {
      if (comment) {
        comment = null
        changed()
      }
      clearTimeout(typingTimer)
    }
    const typing = (e) => {
      const input = e.target
      if (!input.matches?.('textarea[data-presence-comment]')) return
      if (!input.value.trim()) return stopTyping()
      const id = input.dataset.presenceComment
      const node = info.current.nodes?.find((n) =>
        [n.id, n.requirementId, n.testCaseId].includes(id),
      )
      if (comment?.nodeId !== (node?.id || null)) changed()
      comment = { nodeId: node?.id || null, input }
      clearTimeout(typingTimer)
      typingTimer = setTimeout(stopTyping, 5500)
    }
    const blur = (e) => {
      if (comment?.input === e.target) stopTyping()
    }
    function location() {
      const { mode, selectedId, editingId } = info.current
      if (comment && comment.input === document.activeElement && comment.input.value.trim())
        return { mode: 'comment', nodeId: comment.nodeId }
      if (mode === 'history') return { mode }
      if (editingId) return { mode: 'edit', nodeId: editingId }
      return { mode, nodeId: selectedId || null }
    }
    async function pulse() {
      if (stopped || !visible) return
      if (request) return schedule(500)
      last = Date.now()
      const controller = new AbortController()
      request = controller
      const opt = { ...config, signal: controller.signal }
      try {
        sent = true
        const data = docId
          ? await post(
              path,
              { tab, seq: ++sequence.current, documentId: docId, ...location() },
              opt,
            )
          : await get(path, undefined, opt)
        if (stopped || controller.signal.aborted) return
        const people = data?.people || EMPTY
        const next = JSON.stringify(people)
        if (next !== signature) {
          flights.current =
            docId && info.current.mode === 'read' ? departures(previous, people, userId) : EMPTY
          previous = people
          setState({ scope, people })
        }
        signature = next
        failures = 0
      } catch (err) {
        if (stopped || controller.signal.aborted) return
        failures++
        signature = null
        previous = EMPTY
        flights.current = EMPTY
        setState({ scope, people: EMPTY, unavailable: true })
        if ([401, 403, 404, 409].includes(err?.status)) failures = 4
      } finally {
        if (request === controller) {
          request = null
          schedule(interval * 2 ** Math.min(3, failures))
        }
      }
    }
    function leave() {
      visible = false
      clearTimeout(timer)
      stopTyping()
      request?.abort()
      request = null
      signature = null
      previous = EMPTY
      flights.current = EMPTY
      if (!stopped) setState(null)
      if (docId && sent)
        void post(path, { tab, seq: ++sequence.current, leave: true }, config).catch(() => {})
      sent = false
    }
    function visibility() {
      const next = !document.hidden && !getSessionNotice() && navigator.onLine !== false
      if (next === visible) return
      if (!next) return leave()
      visible = true
      schedule(80)
    }
    requestUpdate.current = changed
    const unsubscribe = subscribeSessionClock(visibility)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', visibility)
    window.addEventListener('online', visibility)
    window.addEventListener('offline', visibility)
    if (docId) {
      document.addEventListener('input', typing, true)
      document.addEventListener('focusout', blur, true)
    }
    visibility()
    return () => {
      stopped = true
      requestUpdate.current = null
      leave()
      unsubscribe()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', visibility)
      window.removeEventListener('online', visibility)
      window.removeEventListener('offline', visibility)
      document.removeEventListener('input', typing, true)
      document.removeEventListener('focusout', blur, true)
    }
  }, [scope, enabled, projectId, userId, docId, tab])
  useEffect(() => {
    requestUpdate.current?.()
  }, [selectedId, editingId, mode])

  const current = enabled && state?.scope === scope ? state : null
  const actual = current?.people || EMPTY
  useLayoutEffect(() => {
    const moves = flights.current
    flights.current = EMPTY
    if (!moves.length || !actual.length || mode !== 'read' || motionOff()) return
    // Tüm hedefleri işaretleri eklemeden önce aynı yerleşimde ölç.
    const paths = []
    for (const { block, source, id, mode: activity } of moves) {
      const target = item(id)
      const tree = block.closest('[role="tree"]')
      if (!tree?.contains(target) || !block.isConnected) continue
      const oldPosition = document.elementFromPoint(
        source.left + source.width / 2,
        source.top + source.height / 2,
      )
      if (!block.contains(oldPosition)) continue
      const button = shoulder(target, activity)
      const dest = visibleBox(button)
      if (dest) paths.push({ source, dest, color: getComputedStyle(button).color })
    }
    const cleanup = paths.map(({ source, dest, color }) => flyMarker(source, dest, 'person', color))
    return () => cleanup.forEach((remove) => remove?.())
  }, [actual, mode])
  const people = useMemo(
    () => (enabled && simulation.length ? [...actual, ...simulation] : actual),
    [enabled, actual, simulation],
  )
  const grouped = useMemo(() => {
    const groups = new Map()
    for (const person of people) {
      if (docId && person.userId === userId) continue
      const key = docId ? person.nodeId : person.documentId
      if (!key) continue
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(person)
    }
    return groups
  }, [people, docId, userId])
  return { people, grouped, tab, unavailable: current?.unavailable }
}
