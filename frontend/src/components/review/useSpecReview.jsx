// ============================================================================
//  useSpecReview — Şartname görünümünün tartışma katmanı. SpecDocument yalnız bu kancayı bağlar:
//   * belge zincirleri (GET /threads?documentId=) -> bloklardaki açık tartışma çipleri;
//     (`anchors`: üzerine yorum yazılmış sözcükler, blokta altları noktalı çizilir);
//   * seçili metinden tartışma başlatma (çapa), odaklanan zincir çapasının vurgusu, `?thread=` derin bağı.
//  Gözden geçirme kampanyaları kalktı (07-belge-onayi 2.3): eski `?review=` / `?finding=` bağları
//  adresten düşürülür; dönüşteki gözden geçirme alanları etkisizdir (SpecDocument aynı biçimi okur).
//  Dönüş: { active:false, campaign:null, meta(node), ctxReview:null, discussionCtx, banner:null,
//           sidePanel:null, dialogs:null, selectionBar, onKey() -> false, ownsItem(node),
//           reloadThreads, openThreads(nodeId) }
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { getThread, listThreads } from '../../services/discussionService.js'
import { assigneeIdsOf } from '../../utils/assignees.js'
import { applyAnchorMarks } from './anchor.js'
import { visibleBlock } from '../spec/liveEffects.js'
import SelectionBar from './SelectionBar.jsx'

export const entityKeyOf = (node) =>
  node.kind === 'requirement'
    ? `requirement:${node.requirementId}`
    : node.kind === 'testItem'
      ? `testcase:${node.testCaseId}`
      : `documentNode:${node.id}`
export const entityIdOf = (node) =>
  node.kind === 'requirement'
    ? node.requirementId
    : node.kind === 'testItem'
      ? node.testCaseId
      : node.id

async function readThreads(projectId, documentId, current) {
  const out = []
  let cursor = null
  for (let i = 0; i < 5; i += 1) {
    const res = await listThreads(projectId, {
      documentId,
      status: 'active',
      limit: 200,
      ...(cursor ? { cursor } : {}),
    })
    out.push(...(res?.data || []))
    cursor = res?.nextCursor
    if (!cursor || !current()) break
  }
  return out
}

/** Eski gözden geçirme bağlarının adres anahtarları: açılışta düşürülür (yönlendirme). */
export const LEGACY_REVIEW_PARAMS = ['review', 'finding']

const inactiveKey = () => false

export function useSpecReview({
  projectId,
  docId,
  doc,
  nodes,
  byId,
  params,
  setParams,
  select,
  jumpTo,
  docVersion,
}) {
  const app = useApp()
  const { paused } = useDocumentWindow()
  const { currentUser, isProjectLead } = useAuth()
  const me = currentUser?.id

  // --- Eski `?review=` / `?finding=` bağları: adres temizlenir, belge normal açılır -----------------
  const hasLegacy = LEGACY_REVIEW_PARAMS.some((k) => params.has(k))
  useEffect(() => {
    if (paused || !hasLegacy) return
    setParams(
      (p) => {
        const x = new URLSearchParams(p)
        for (const k of LEGACY_REVIEW_PARAMS) x.delete(k)
        return x
      },
      { replace: true },
    )
  }, [paused, hasLegacy, setParams])

  // --- Zincirler ---------------------------------------------------------------------------
  const [threads, setThreads] = useState([])
  const threadRequest = useRef(0)
  const loadThreads = useCallback(async () => {
    if (paused || !projectId || !docId) return
    const request = ++threadRequest.current
    const current = () => request === threadRequest.current
    try {
      const rows = await readThreads(projectId, docId, current)
      if (current()) setThreads(rows)
    } catch {
      if (current()) setThreads([])
    }
  }, [paused, projectId, docId])
  useEffect(() => {
    loadThreads()
    return () => {
      threadRequest.current += 1
    }
  }, [loadThreads, docVersion])
  const metaByKey = useMemo(() => {
    const m = new Map()
    for (const th of threads) {
      const k = `${th.entityType}:${th.entityId}`
      if (!m.has(k)) m.set(k, { threads: 0 })
      const row = m.get(k)
      row.threads += 1
      if (th.anchor && !th.anchor.outdated)
        row.anchors = [...(row.anchors || []), { ...th.anchor, id: th.id }]
    }
    return m
  }, [threads])
  const nodeByKey = useMemo(() => {
    const m = new Map()
    for (const n of nodes) m.set(entityKeyOf(n), n)
    return m
  }, [nodes])

  const meta = useCallback((node) => metaByKey.get(entityKeyOf(node)) || null, [metaByKey])

  // --- Tartışma odağı ----------------------------------------------------------------------------------
  const [focusThreadId, setFocusThreadId] = useState(params.get('thread') || null)
  const [draftAnchor, setDraftAnchor] = useState(null)
  const [tabRequest, setTabRequest] = useState(null)
  const [focusAnchor, setFocusAnchor] = useState(null) // { nodeId, anchor, id }
  const nonce = useRef(0)
  const requestTab = useCallback((node, tab) => {
    nonce.current += 1
    setTabRequest({ tab, entityId: entityIdOf(node), nonce: nonce.current })
  }, [])

  const focusThread = useCallback(
    (thread) => {
      setFocusThreadId(thread.id)
      const node = nodeByKey.get(`${thread.entityType}:${thread.entityId}`)
      if (node) {
        select(node.id, { open: true })
        jumpTo(node.id, 'center')
        requestTab(node, 'comments')
        setFocusAnchor(
          thread.anchor && !thread.anchor.outdated
            ? { nodeId: node.id, anchor: thread.anchor, id: thread.id }
            : null,
        )
      }
    },
    [nodeByKey, select, jumpTo, requestTab],
  )
  // ?thread= derin bağı
  const threadParam = params.get('thread')
  const commentParam = params.get('comment')
  const focusCommentId = threadParam === focusThreadId ? commentParam : null
  const handledThread = useRef(null)
  const onThread = useRef(focusThread)
  onThread.current = focusThread
  const hasNodes = nodes.length > 0
  useEffect(() => {
    if (!threadParam) {
      handledThread.current = null
      return
    }
    const target = JSON.stringify([projectId, docId, threadParam, commentParam])
    if (paused || handledThread.current === target || !hasNodes) return
    let cancelled = false
    getThread(projectId, threadParam)
      .then((thread) => {
        if (cancelled) return
        handledThread.current = target
        onThread.current(thread)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [paused, threadParam, commentParam, hasNodes, projectId, docId])

  // Odaklanan çapanın vurgusu: blok yeniden çizilince de tazelenir.
  const lastJump = useRef(null)
  useEffect(() => {
    if (!focusAnchor) lastJump.current = null
    if (paused || !focusAnchor) return undefined
    const el = document.getElementById(`spec-node-${focusAnchor.nodeId}`)
    if (!el) return undefined
    applyAnchorMarks(el, [{ ...focusAnchor.anchor, id: focusAnchor.id }])
    if (lastJump.current !== focusAnchor) {
      el.querySelector('mark.ui-anchor-mark')?.scrollIntoView?.({ block: 'nearest' })
      lastJump.current = focusAnchor
    }
    return () => applyAnchorMarks(el, [])
  }, [paused, focusAnchor, docVersion, nodes])

  const fieldFor = useCallback(
    (thread) => {
      if (paused || !thread.anchor || thread.anchor.outdated) return null
      const node = nodeByKey.get(`${thread.entityType}:${thread.entityId}`)
      if (!node) return null
      const block = document.getElementById('spec-node-' + node.id)
      if (!visibleBlock(block)) return null
      return Array.from(block.querySelectorAll('[data-anchor-field]')).find(
        (field) => field.dataset.anchorField === thread.anchor.field,
      )
    },
    [nodeByKey, paused],
  )
  const discussionCtx = useMemo(
    () => ({
      focusThreadId,
      focusCommentId,
      focusThread,
      draftAnchor,
      setDraftAnchor,
      tabRequest,
      fieldFor,
    }),
    [focusThreadId, focusCommentId, focusThread, draftAnchor, tabRequest, fieldFor],
  )

  // --- Seçimden tartışma başlatma ------------------------------------------------------------------------
  const onSelectionDiscuss = useCallback(
    ({ anchor, nodeId }) => {
      const node = byId.get(nodeId)
      if (!node || (node.kind === 'heading' && !anchor)) return
      select(nodeId, { open: true })
      setDraftAnchor({ ...anchor, entityId: entityIdOf(node) })
      requestTab(node, 'comments')
    },
    [byId, select, requestTab],
  )

  const ownsItem = useCallback(
    (node) => {
      if (isProjectLead) return true
      if (node.kind === 'requirement') {
        const r = app.requirements.find((x) => x.id === node.requirementId)
        return assigneeIdsOf(r).includes(me)
      }
      return Boolean(doc?.ownerId && doc.ownerId === me)
    },
    [isProjectLead, app.requirements, me, doc?.ownerId],
  )

  const openThreads = useCallback(
    (nodeId) => {
      const node = byId.get(nodeId)
      if (!node) return
      select(nodeId, { open: true })
      requestTab(node, 'comments')
    },
    [byId, select, requestTab],
  )

  return {
    active: false,
    campaign: null,
    meta,
    ctxReview: null,
    discussionCtx,
    banner: null,
    sidePanel: null,
    dialogs: null,
    selectionBar: <SelectionBar onDiscuss={onSelectionDiscuss} />,
    onKey: inactiveKey,
    ownsItem,
    reloadThreads: loadThreads,
    openThreads,
  }
}
