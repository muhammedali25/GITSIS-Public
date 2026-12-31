import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { getSpecDocument } from '../../services/specDocumentsService.js'
import { isReadableDocument } from './useParallelReading.js'
import Modal from '../common/Modal.jsx'
import { Button, Select, SkeletonRows } from '../ui/index.js'
import { IconComment, IconEdit, IconLink } from '../common/Icons.jsx'
import { DocumentReadingNode } from './SpecPrintView.jsx'
import { numberTadCases } from './tadModel.js'
import { captureAnchor } from '../review/anchor.js'
import DiscussionTab from '../review/DiscussionTab.jsx'
import { DiscussionContext } from '../review/DiscussionContext.js'
import LinkDropDialog from '../links/LinkDropDialog.jsx'
import { endpoint, linkedPeers, permittedDirections } from './parallelWork.js'
import useParallelEditor from './useParallelEditor.js'
import './parallelReading.css'
import ReadingSplit from './ReadingSplit.jsx'

const caption = (doc) => [doc.code, doc.title].filter(Boolean).join(' · ')
const empty = new Map()

function useSide(projectId, id) {
  const [result, setResult] = useState(null)
  const sequence = useRef(null)
  const load = useCallback(async () => {
    const token = Symbol()
    sequence.current = token
    if (!id) return
    try {
      const data = await getSpecDocument(projectId, id)
      if (token !== sequence.current) return
      if (
        data?.document?.id !== id ||
        !isReadableDocument(data.document) ||
        !Array.isArray(data.nodes)
      )
        throw new Error()
      const nodes = data.document.purposeKey === 'tdk21' ? numberTadCases(data.nodes) : data.nodes
      const records = new Map()
      for (const n of nodes) {
        const item = endpoint(n)
        if (item) records.set(item.id, item)
      }
      setResult({ id, doc: data.document, nodes, records })
      return { ...data, nodes }
    } catch (error) {
      if (token === sequence.current)
        setResult((old) =>
          old?.doc &&
          old.id === id &&
          ![401, 403, 404].includes(error?.status ?? error?.response?.status)
            ? { ...old, stale: true }
            : { id, failed: true },
        )
    }
  }, [projectId, id])
  useEffect(() => {
    void load()
    return () => {
      sequence.current = null
    }
  }, [load])
  return { ...(result?.id === id ? result : {}), load }
}

function ReadingPane({
  side,
  value,
  onPick,
  peers,
  onJump,
  focus,
  onEdit,
  offset,
  parkedDirty,
  guardDraft,
}) {
  const { t } = useLang()
  const { doc, nodes, load } = side
  const pane = useRef(null)
  const [comments, setComments] = useState(null)
  const [draftAnchor, setDraftAnchor] = useState(null)
  const [selection, setSelection] = useState(null)
  const thread = useRef(null)
  const restored = useRef(false)
  const selected = nodes.find((n) => n.id === value)
  const jumpTo = useCallback((id) => {
    const el = [...(pane.current?.children || [])].find((row) => row.dataset.peerId === id)
    el?.scrollIntoView({ block: 'center', behavior: 'instant' })
    el?.focus({ preventScroll: true })
  }, [])
  const { owner, canDiscuss, canEditNode, managed } = useParallelEditor({
    doc,
    nodes,
    parkedDirty: parkedDirty || side.stale,
  })
  useEffect(() => {
    if (!restored.current && pane.current && offset != null) pane.current.scrollTop = offset
    restored.current = true
    if (focus?.id) jumpTo(focus.id)
  }, [focus, jumpTo, offset])
  useEffect(() => {
    const box = thread.current
    if (!comments || !box) return
    if (!box.contains(document.activeElement)) box.scrollIntoView?.({ block: 'nearest' })
  }, [comments, draftAnchor])
  const edit = (node) => {
    if (canEditNode(node)) onEdit(doc.id, node.id)
  }
  const selectText = (e, node) => {
    if (!canDiscuss(node)) return
    const a = captureAnchor(e.currentTarget)
    setSelection(a ? { id: node.id, ...a } : null)
    if (a) onPick(node.id)
  }
  const showComments = () => {
    if (!selected || (comments && !guardDraft(thread.current))) return
    const entityId = selected.requirementId || selected.testCaseId || selected.id
    setDraftAnchor(selection?.id === value ? { ...selection, entityId } : null)
    setSelection(null)
    setComments(value === comments && !selection ? null : value)
  }
  const matches = peers.get(value)
  return (
    <section className="flex min-h-0 min-w-0 flex-col" aria-label={caption(doc)}>
      <div className="flex min-w-0 flex-wrap items-center gap-1 border-b border-ui-line py-1.5">
        {nodes.some((n) => n.kind === 'heading') && (
          <Select
            value=""
            className="min-w-0 max-w-[40%] flex-1"
            aria-label={t('spec.s.jumpToSectionIn') + caption(doc)}
            onChange={(e) => {
              onPick(e.target.value)
              jumpTo(e.target.value)
            }}
          >
            <option value="" disabled>
              {t('spec.s.section')}
            </option>
            {nodes.map(
              (node) =>
                node.kind === 'heading' && (
                  <option key={node.id} value={node.id}>
                    {node.number} {node.heading}
                  </option>
                ),
            )}
          </Select>
        )}
        {selected && canEditNode(selected) && (
          <Button size="sm" onClick={() => edit(selected)} data-testid="parallel-edit">
            <IconEdit size={14} />
            {t('spec.s.edit')}
          </Button>
        )}
        {selected && !managed && (
          <Button
            size="sm"
            onClick={showComments}
            aria-expanded={comments === value}
            onPointerDown={(e) => {
              if (selection) e.preventDefault()
            }}
            data-testid="parallel-comment"
          >
            <IconComment size={14} />
            {selection?.id === value ? t('spec.s.commentOnText') : t('spec.s.comments')}
          </Button>
        )}
        {matches?.size === 1 && (
          <Button
            size="sm"
            onClick={() => onJump(matches.values().next().value.nodeId)}
            data-testid="parallel-follow"
          >
            {t('spec.s.goToLinkedItem')}
          </Button>
        )}
        {matches?.size > 1 && (
          <Select
            value=""
            className="max-w-[48%]"
            aria-label={t('spec.s.goToLinkedItem')}
            onChange={(e) => onJump(e.target.value)}
          >
            <option value="" disabled>
              {t('spec.s.linkedItems')} ({matches.size})
            </option>
            {[...matches.values()].map((m) => (
              <option key={m.nodeId} value={m.nodeId}>
                {m.node.text_id} · {m.node.title}
              </option>
            ))}
          </Select>
        )}
      </div>
      {parkedDirty && (
        <p role="status" className="text-xs text-ui-warn">
          {t('spec.s.saveYourDraftInTheOriginal')}
        </p>
      )}
      {side.stale && (
        <button type="button" className="ui-focus text-ui-warn" onClick={load}>
          {t('spec.s.refreshFailedRetry')}
        </button>
      )}
      <div
        className="gx-reading-page ui-focus min-h-0 flex-1 overflow-auto overscroll-contain"
        ref={pane}
        data-reading-doc={doc.id}
        tabIndex={0}
        role="region"
        aria-label={caption(doc)}
      >
        {!nodes.length && <p>{t('spec.s.noReadableBlocks')}</p>}
        {nodes.map((node) => {
          const record = node.kind === 'requirement' ? node.requirement : node.testCase
          const body =
            node.kind === 'text' || node.kind === 'clause' ? node.body : record?.description
          const current = value === node.id
          return (
            <div
              key={node.id}
              tabIndex={0}
              data-peer-id={node.id}
              aria-current={current || undefined}
              className="gx-peer-row ui-focus"
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget || !['Enter', ' '].includes(e.key)) return
                e.preventDefault()
                onPick(node.id)
              }}
            >
              <div
                onClick={() => onPick(node.id)}
                onDoubleClick={() => {
                  if (window.getSelection()?.isCollapsed) edit(node)
                }}
                onPointerUp={(e) => selectText(e, node)}
                onKeyUp={(e) => selectText(e, node)}
              >
                <DocumentReadingNode node={node} html={body} t={t} />
              </div>
              {comments === node.id && !managed && (
                <div
                  ref={thread}
                  className="mt-2 border-t border-ui-line p-2"
                  data-testid="parallel-discussion"
                >
                  <DiscussionContext.Provider value={{ draftAnchor, setDraftAnchor }}>
                    <DiscussionTab
                      compact
                      focusComposer
                      entityType={
                        node.requirementId
                          ? 'requirement'
                          : node.testCaseId
                            ? 'testcase'
                            : 'documentNode'
                      }
                      entityId={node.requirementId || node.testCaseId || node.id}
                      fields={record || node}
                      canComment={canDiscuss(node)}
                      canResolve={owner && !parkedDirty}
                    />
                  </DiscussionContext.Provider>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

export default function ParallelReading({
  projectId,
  documents,
  initial,
  title,
  onClose,
  dirtyIds,
  onEdit,
}) {
  const { t } = useLang()
  const auth = useAuth()
  const app = useApp()
  const { model } = useDataModel()
  const [pair, setPair] = useState([initial.first, initial.second])
  const [picked, setPicked] = useState(initial.picked || {})
  const [focus, setFocus] = useState({})
  const host = useRef(null)
  const ratio = useRef(initial.ratio ?? 0.5)
  const [dialog, setDialog] = useState(null)
  const [blocked, setBlocked] = useState(false)
  const guardDraft = (container = host.current) => {
    const draft = container?.querySelector('[data-unsaved-draft="true"]')
    if (!draft) {
      setBlocked(false)
      return true
    }
    setBlocked(true)
    draft.scrollIntoView?.({ block: 'nearest' })
    draft.querySelector('textarea, [contenteditable="true"]')?.focus({ preventScroll: true })
    return false
  }
  const openEditor = (docId, nodeId) => {
    if (dialog || !onEdit || !guardDraft()) return
    const offsets = {}
    for (const el of host.current.querySelectorAll('[data-reading-doc]')) {
      offsets[el.dataset.readingDoc] = el.scrollTop
    }
    onEdit(docId, nodeId, {
      projectId,
      first: pair[0],
      second: pair[1],
      offsets,
      ratio: ratio.current,
      picked: {
        ...Object.fromEntries(pair.map((key) => [key, picked[key]])),
        [docId]: nodeId,
      },
    })
  }
  const selected = pair.map((id) => documents.find((item) => item.id === id))
  const sides = [useSide(projectId, selected[0]?.id), useSide(projectId, selected[1]?.id)]
  const left = sides[0].records || empty
  const right = sides[1].records || empty
  const links = app.links
  const peers = useMemo(
    () => [linkedPeers(links, left, right), linkedPeers(links, right, left)],
    [links, left, right],
  )
  const records = sides.map((side) => endpoint(side.nodes?.find((n) => n.id === picked[side.id])))
  const [a, b] = records
  const directions = permittedDirections(a, b, model, auth)
  const linked = a && b && peers[0].get(a.nodeId)?.has(b.nodeId)
  const canLink =
    !linked &&
    directions.size > 0 &&
    sides.every((side) => !side.stale && !side.doc?.rights?.qdmsManaged && !dirtyIds?.has(side.id))
  const choose = (index, id) => {
    if (!documents.some((item) => item.id === id) || !guardDraft()) return
    setPair((current) => {
      if (id === current[1 - index]) return current[index] ? [current[1], current[0]] : current
      return index === 0 ? [id, current[1]] : [current[0], id]
    })
  }
  const labels = [t('spec.s.selectFirst'), t('spec.s.selectSecond')]
  const pick = (id, nodeId) =>
    setPicked((old) => (old[id] === nodeId ? old : { ...old, [id]: nodeId }))
  const jump = (id, nodeId) => {
    if (!id || !nodeId) return
    pick(id, nodeId)
    setFocus((old) => ({ ...old, [id]: { id: nodeId } }))
  }
  const close = () => {
    if (dialog || !guardDraft()) return
    onClose()
  }
  return (
    <Modal open fullScreen title={title} onClose={close}>
      <div
        ref={host}
        data-testid="parallel-reading"
        onInput={() => setBlocked(false)}
        className="flex h-full min-h-0 flex-col gap-2"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-ui-text-2">
          <span role="status" className={blocked ? 'text-ui-warn' : ''}>
            {blocked
              ? t('spec.s.sendOrClearTheCommentDraft')
              : linked
                ? t('spec.s.theseItemsAreAlreadyLinked')
                : t('spec.s.selectABlockToEditOr')}
          </span>
          {a && b && (
            <span className="font-mono">
              {a.node.text_id} · {b.node.text_id}
            </span>
          )}
          {canLink && (
            <Button
              size="sm"
              variant="primary"
              data-testid="parallel-link"
              onClick={() =>
                setDialog({
                  ids: [a.id, b.id],
                  directions,
                  rows: new Map(
                    [a, b].map((r) => [r.id, { ...r.node, code: r.node.text_id, kind: r.kind }]),
                  ),
                })
              }
            >
              <IconLink size={14} />
              {t('spec.s.linkItems')}
            </Button>
          )}
        </div>
        <ReadingSplit ratio={ratio}>
          {selected.map((doc, index) => {
            const side = sides[index]
            return (
              <div key={doc?.id || 'empty'} className="flex min-h-0 min-w-0 flex-col gap-1">
                <Select
                  className="min-w-0 max-w-full"
                  aria-label={labels[index]}
                  data-testid={index ? 'reading-peer' : 'reading-first'}
                  value={doc?.id || ''}
                  onChange={(event) => choose(index, event.target.value)}
                >
                  <option value="" disabled>
                    {labels[index]}
                  </option>
                  {documents.map((item) => (
                    <option
                      key={item.id}
                      value={item.id}
                      disabled={!doc && selected[1 - index]?.id === item.id}
                    >
                      {caption(item)}
                    </option>
                  ))}
                </Select>
                {!doc ? (
                  <p className="grid flex-1 place-items-center rounded-lg bg-ui-surface-2 p-4 text-center text-sm text-ui-text-2">
                    {t('spec.s.selectADocumentAbove')}
                  </p>
                ) : side.failed ? (
                  <p role="alert">
                    {t('spec.s.documentUnavailable')}
                    <Button size="sm" onClick={side.load}>
                      {t('spec.s.retry')}
                    </Button>
                  </p>
                ) : !side.doc ? (
                  <SkeletonRows rows={5} label={t('spec.s.loadingDocument')} />
                ) : (
                  <ReadingPane
                    side={side}
                    value={picked[doc.id]}
                    onPick={(id) => {
                      pick(doc.id, id)
                      const matches = peers[index].get(id)
                      if (matches?.size === 1 && id !== picked[doc.id]) {
                        jump(selected[1 - index]?.id, matches.values().next().value.nodeId)
                      }
                    }}
                    focus={focus[doc.id]}
                    peers={peers[index]}
                    onJump={(id) => jump(selected[1 - index]?.id, id)}
                    onEdit={openEditor}
                    guardDraft={guardDraft}
                    offset={initial.offsets?.[doc.id]}
                    parkedDirty={dirtyIds?.has(doc.id)}
                  />
                )}
              </div>
            )
          })}
        </ReadingSplit>
      </div>
      {dialog && dialog.ids[0] === a?.id && dialog.ids[1] === b?.id && (
        <LinkDropDialog
          open
          projectId={projectId}
          sourceIds={[a.id]}
          targetId={b.id}
          rowsById={dialog.rows}
          directions={dialog.directions}
          showFlow
          requireExplicitChoice
          onChanged={() => app.refresh?.()}
          onClose={() => setDialog(null)}
        />
      )}
    </Modal>
  )
}
