// ============================================================================
//  useTriage.js — Ayıklama ekranı durumu: yerel aday listesi (iyimser), sunucu sürümü ve
//  özeti, otomatik kayıt durumu. Yazma yolu opsQueue.js'tir.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as chain from '../../../services/chainService.js'
import { readProfile } from '../../../services/sessionStore.js'
import { applyTriageOps, decisionChange, risksRichLoss } from './triageActions.js'
import { createOpsQueue } from './opsQueue.js'

// Yalnızca sunucunun aynı set işlemiyle eksiksiz geri yazabildiği alanlar.
export function inverseEdit(c, op) {
  if (!c) return null
  const undo = { op: 'set', id: c.id }
  if ((op.text !== undefined || op.clauseNo !== undefined) && risksRichLoss(c)) return null
  if (op.text !== undefined) {
    if (!c.text?.trim() || c.text.length > 20000 || c.text.trim() !== c.text) return null
    undo.text = c.text
  }
  if (op.clauseNo !== undefined) {
    if ((c.fullClauseNo && c.fullClauseNo !== c.clauseNo) || c.clauseNo?.length > 60) return null
    undo.clauseNo = c.clauseNo || null
  }
  if (op.level !== undefined) {
    if (!Number.isInteger(c.level) || c.level < 1 || c.level > 9) return null
    undo.level = c.level
  }
  if (op.title !== undefined) {
    if ((c.title && !c.explicitTitle) || c.title?.length > 500) return null
    undo.title = c.title || ''
  }
  if (op.decision !== undefined) undo.decision = c.decision ?? null
  // null seçimi kaldırır, içerik yeniden karar bekler.
  if (op.replaceRich !== undefined) undo.replaceRich = c.replaceRich ?? null
  return undo
}

export function useTriage(projectId, proposal, { delay = 350, actorId } = {}) {
  const [candidates, setCandidates] = useState(proposal.candidates || [])
  const [summary, setSummary] = useState(proposal.summary || {})
  const [saveStatus, setSaveStatus] = useState('saved')
  const [saveError, setSaveError] = useState(null)
  const [reloading, setReloading] = useState(false)
  const reloadPending = useRef(false)
  const versionRef = useRef(proposal.version)
  const [version, setVersion] = useState(proposal.version)
  const idRef = useRef(proposal.id)
  const candRef = useRef(candidates)
  const history = useRef({ undo: [], redo: [] })
  const [restructuring, setRestructuring] = useState(false)
  const structurePending = useRef(false)

  const replaceCandidates = useCallback((list) => {
    candRef.current = list
    setCandidates(list)
  }, [])

  const clearStructure = useCallback(() => {
    structurePending.current = false
    setRestructuring(false)
  }, [])

  const adopt = useCallback(
    (p) => {
      history.current = { undo: [], redo: [] }
      clearStructure()
      versionRef.current = p.version
      setVersion(p.version)
      setSummary(p.summary || {})
      if (p.candidates) replaceCandidates(p.candidates)
    },
    [clearStructure, replaceCandidates],
  )

  const queue = useMemo(
    () =>
      createOpsQueue({
        delay,
        getVersion: () => versionRef.current,
        send: async (ops, expectedVersion) => {
          // Unmount sırasında bekleyen yığını farklı bir oturumun adına göndermeyin.
          if (actorId && readProfile()?.id !== actorId) throw new Error('SESSION_CHANGED')
          return chain.patchCandidates(projectId, idRef.current, { expectedVersion, ops })
        },
        onSaved: (res, { idle }) => {
          versionRef.current = res.version
          setVersion(res.version)
          setSummary(res.summary || {})
          // Sırada başka işlem varsa yerel (daha yeni) hali koru; boşsa sunucunun kanonik listesi.
          if (idle && res.candidates) {
            replaceCandidates(res.candidates)
            clearStructure()
          }
          setSaveError(null)
        },
        onStatus: (s, e) => {
          setSaveStatus(s)
          if (s === 'error' || s === 'conflict') setSaveError(e || null)
        },
      }),
    [projectId, delay, actorId, replaceCandidates, clearStructure],
  )

  useEffect(() => () => queue.dispose(), [queue])

  /** Sunucudaki gerçek hali yeniden okur (çatışma / hata sonrası geri alma). */
  const reload = useCallback(async () => {
    if (reloadPending.current) return null
    reloadPending.current = true
    setReloading(true)
    try {
      await queue.flush()
      const p = await chain.getIngestion(projectId, idRef.current)
      queue.reset()
      adopt(p)
      setSaveStatus('saved')
      setSaveError(null)
      return p
    } finally {
      reloadPending.current = false
      setReloading(false)
    }
  }, [projectId, queue, adopt])

  const apply = useCallback(
    (ops, replay = false) => {
      if (reloadPending.current || structurePending.current) return
      const list = Array.isArray(ops) ? ops : [ops]
      const before = candRef.current
      const after = applyTriageOps(before, list)
      if (!replay) {
        const edited = list.some(
          (op) =>
            op.op === 'set' && Object.keys(op).some((k) => !['id', 'op', 'decision'].includes(k)),
        )
        const inverse =
          edited &&
          list.length === 1 &&
          inverseEdit(
            before.find((c) => c.id === list[0].id),
            list[0],
          )
        if (edited && !inverse) {
          history.current = { undo: [], redo: [] }
        } else {
          const change = inverse ? { undo: [inverse], redo: list } : decisionChange(before, after)
          if (change) {
            history.current.undo.push(change)
            if (history.current.undo.length > 20) history.current.undo.shift()
            history.current.redo = []
          }
        }
      }
      replaceCandidates(after)
      queue.push(list)
    },
    [queue, replaceCandidates],
  )

  const replay = (direction) => {
    if (
      reloadPending.current ||
      structurePending.current ||
      saveStatus !== 'saved' ||
      queue.hasPending()
    )
      return
    const change = history.current[direction].pop()
    if (!change) return
    history.current[direction === 'undo' ? 'redo' : 'undo'].push(change)
    apply(change[direction], true)
  }

  // Kimlikler değişirken eski listeye yeni karar yazma. Hata olursa yeniden deneme
  // veya yeniden okuma sonuçlanana dek aynı koruma geçerlidir.
  const structural = useCallback(
    (op) => {
      if (reloadPending.current || structurePending.current) return Promise.resolve(false)
      history.current = { undo: [], redo: [] }
      structurePending.current = true
      setRestructuring(true)
      return queue.pushNow(op)
    },
    [queue],
  )

  const flush = useCallback(
    () => (reloadPending.current ? Promise.resolve(false) : queue.flush()),
    [queue],
  )
  const retry = useCallback(
    () => (reloadPending.current ? Promise.resolve(false) : queue.retry()),
    [queue],
  )

  const getVersion = useCallback(() => versionRef.current, [])

  return {
    candidates,
    summary,
    version,
    saveStatus,
    saveError,
    reloading,
    restructuring,
    canUndo: history.current.undo.length > 0 && saveStatus === 'saved',
    canRedo: history.current.redo.length > 0 && saveStatus === 'saved',
    replay,
    apply,
    structural,
    flush,
    retry,
    reload,
    getVersion,
  }
}
