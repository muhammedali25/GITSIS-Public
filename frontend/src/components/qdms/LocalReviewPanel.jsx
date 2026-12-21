import CopyButton from '../ui/CopyButton.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { stageText } from '../spec/docStage.js'
import { LiveCommentInput, InlineDraftList, useInlineDrafts } from '../spec/LiveComments.jsx'
import ResolutionMotion from '../review/ResolutionMotion.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../ui/index.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { qdmsPolicy } from './useQdmsWorkflow.js'
import {
  IconCheckCircle,
  IconEdit,
  IconSend,
  IconComment,
  IconHistory,
  IconRefresh,
} from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import { formatDateTime } from '../../utils/format.js'
import { useProjectAddress } from '../../context/ProjectAddress.jsx'
import { nodeTitleOf } from '../spec/documentModel.js'
import { MemberList, field } from './Participants.jsx'
import ReturnPreview from './ReturnPreview.jsx'
import {
  actionLabel,
  card,
  expired,
  isRound,
  localStatus,
  muted,
  nameOf,
  transition,
} from './localReview.js'
import {
  Blockers,
  Change,
  Counters,
  Deadline,
  Extension,
  FixedCopy,
  History,
  eventLabel,
  validDeadline,
} from './LocalReviewDetails.jsx'

const label = (node, q) =>
  node
    ? [node.number, nodeTitleOf(node)].filter(Boolean).join(' · ') || q('block')
    : q('blockMissing')
const steps = ['review', 'control', 'localApproval', 'localConfiguration']

function Steps({ data, q }) {
  // Yanıtların tamamlanması belgeyi bir sonraki aşamaya taşımaz.
  const step = {
    draft: 0,
    review: 0,
    control: 1,
    approval: 2,
    approved: 3,
    published: steps.length,
  }[data.stage]
  return (
    <ol className="flex gap-1.5" aria-label={q('localStage')}>
      {steps.map((key, i) => {
        const past = i < step
        const active = i === step
        return (
          <li
            key={key}
            aria-current={active ? 'step' : undefined}
            className={
              'min-w-0 flex-1 text-xs capitalize ' +
              (active ? 'font-bold text-ui-accent-soft-fg' : 'text-ui-text-2')
            }
          >
            <div
              className={
                'mb-2 h-1 rounded-full ' +
                (past ? 'bg-ui-ok' : active ? 'bg-ui-accent' : 'bg-ui-line')
              }
            />
            <div className="flex flex-wrap items-center gap-1 [overflow-wrap:anywhere]">
              {past ? <IconCheckCircle size={14} /> : <span>{i + 1}.</span>}
              {q(key)}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function CommentCard({ comment: c, workflow, q, nodes, locate, onDraft, onQuote, cellLink }) {
  const [mode, setMode] = useState(null)
  const input = useRef(null)
  useEffect(() => {
    if (mode) input.current?.focus()
  }, [mode])
  const [text, setText] = useState('')
  const { data, busy, unavailable, run } = workflow
  const closed = !!c.resolvedAt
  const target = c.nodeId && locate?.(c.nodeId)
  const showLocation = target || (c.textAnchor?.current && onQuote && (() => onQuote(c.textAnchor)))
  const canReply =
    !c.legacy &&
    !closed &&
    !expired(data) &&
    (data.rights.canResolve || (data.rights.canComment && data.round === c.round))
  const allowed =
    mode === 'reply' ? canReply : data.rights.canResolve && closed === (mode === 'reopen')
  const reset = () => {
    setText('')
    onDraft?.(c.id, false)
    setMode(null)
  }
  const submit = async () => {
    if (
      !mode ||
      busy ||
      unavailable ||
      !allowed ||
      !text.trim() ||
      (mode === 'reply' && expired(data))
    )
      return
    const ok = await run(
      mode === 'reply' ? 'comment' : mode,
      mode === 'reply'
        ? { body: text, parentId: c.id }
        : { commentId: c.id, legacy: !!c.legacy, note: text, replies: c.replies.length },
    )
    if (ok) reset()
  }
  const action = mode === 'reply' ? 'localReply' : mode === 'reopen' ? 'localReopen' : 'localClosed'
  const hint = mode === 'reply' ? 'localNew' : mode === 'reopen' ? 'localReason' : 'localResolution'
  return (
    <article {...actionTarget} className={card + ' space-y-2 [overflow-wrap:anywhere]'}>
      <header className="flex flex-wrap items-center gap-2 text-xs">
        <strong>{c.authorName}</strong>
        <time className={muted}>{formatDateTime(c.createdAt)}</time>
        <span
          className={
            'ml-auto rounded-full px-2 py-0.5 font-semibold ' +
            (closed ? 'bg-ui-ok-bg text-ui-ok' : 'bg-ui-warn-bg text-ui-warn')
          }
        >
          {q(closed ? 'localClosed' : 'localOpen')}
        </span>
        <ContextActions
          label={[c.authorName, formatDateTime(c.createdAt)].join(' · ')}
          items={[
            showLocation && { key: 'locate', label: q('menuLocate'), onSelect: showLocation },
            mode && { key: 'draft', label: q('menuDraft'), onSelect: () => input.current?.focus() },
            !mode &&
              canReply && {
                key: 'reply',
                label: q('localReply'),
                disabled: !!busy || unavailable,
                onSelect: () => {
                  if (!expired(data)) setMode('reply')
                },
              },
            !mode &&
              data.rights.canResolve && {
                key: closed ? 'reopen' : 'resolve',
                label: q(closed ? 'menuReopen' : 'menuResolve'),
                disabled: !!busy || unavailable,
                onSelect: () => setMode(closed ? 'reopen' : 'resolve'),
              },
          ]}
        />
      </header>
      <p className={muted}>
        {q(c.legacy ? 'localEarlier' : c.stage)} ·{' '}
        {c.cellAnchor ? (
          <bdi>
            {c.cellAnchor.sheet} · {c.cellAnchor.cell}
          </bdi>
        ) : c.nodeId ? (
          label(
            nodes.find((n) => n.id === c.nodeId),
            q,
          )
        ) : (
          q('document')
        )}
      </p>
      {c.cellAnchor && cellLink?.(c)}
      {target && (
        <Button size="sm" onClick={target}>
          {q('localLocate')}
        </Button>
      )}
      {c.textAnchor && (
        <div className="rounded-md border-l-2 border-ui-accent bg-ui-surface-2 px-2.5 py-2 text-sm">
          <p className={muted}>{q(c.textAnchor.current ? 'officeSelected' : 'officeOld')}</p>
          {onQuote ? (
            <button
              type="button"
              className="ui-focus w-full whitespace-pre-wrap text-left hover:text-ui-accent"
              onClick={() => onQuote(c.textAnchor)}
            >
              {c.textAnchor.quote}
              <span className="mt-1 block text-xs font-semibold text-ui-accent">
                {q('officeGo')} →
              </span>
            </button>
          ) : (
            <blockquote className="whitespace-pre-wrap">{c.textAnchor.quote}</blockquote>
          )}
        </div>
      )}
      <p className="whitespace-pre-wrap text-sm">{c.body}</p>
      {c.replies.map((r, i) => (
        <div key={r.id || i} className="ml-2 border-l-2 border-ui-line pl-3">
          <p className={muted}>
            {r.authorName} · {formatDateTime(r.createdAt)}
          </p>
          <p className="whitespace-pre-wrap">{r.body}</p>
        </div>
      ))}
      {closed && (
        <div className="rounded-lg bg-ui-surface-2 p-2">
          <p className={muted}>
            {q('localClosed')} · {formatDateTime(c.resolvedAt)}
          </p>
          <p className="whitespace-pre-wrap">{c.resolution}</p>
        </div>
      )}
      {c.change && (
        <div>
          <strong>{q('localApplied')}</strong>
          <Change change={c.change} q={q} />
        </div>
      )}
      {mode ? (
        <div data-unsaved-draft={text ? 'true' : undefined}>
          <label className="text-xs font-semibold">
            {q(hint)}
            <LiveCommentInput
              ref={input}
              review
              data-presence-comment={mode === 'reply' ? c.nodeId || '' : undefined}
              className={field}
              rows={2}
              maxLength={mode === 'reply' ? 2000 : 1000}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                onDraft?.(c.id, !!e.target.value.trim())
              }}
            />
          </label>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button size="sm" disabled={!!busy} onClick={reset}>
              {q('localCancel')}
            </Button>
            <Button
              size="sm"
              disabled={!!busy || unavailable || !text.trim() || !allowed}
              onClick={submit}
            >
              {q(action)}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canReply && (
            <Button size="sm" variant="ghost" onClick={() => setMode('reply')}>
              {q('localReply')}
            </Button>
          )}
          {data.rights.canResolve && (
            <Button size="sm" onClick={() => setMode(closed ? 'reopen' : 'resolve')}>
              {q(closed ? 'localReopen' : 'localClosed')}
            </Button>
          )}
        </div>
      )}
    </article>
  )
}

const isClosedComment = (comment) => Boolean(comment.resolvedAt)

export function ReviewComments({
  workflow,
  q,
  nodes,
  nodeId,
  selectedId,
  onDraft,
  locate,
  filter: controlledFilter,
  onFilter,
  office,
}) {
  const [ownFilter, setOwnFilter] = useState('localAll')
  const { lang } = useLang()
  const commentsRoot = useRef(null)
  const completed = useRef(null)
  const [draftIds, setDraftIds] = useState({})
  const trackReply = (id, dirty) => {
    setDraftIds((old) => ({ ...old, [id]: dirty }))
    onDraft?.(id, dirty)
  }
  const filter = controlledFilter ?? ownFilter
  const setFilter = onFilter || setOwnFilter
  const [target, setTarget] = useState('')
  const [text, setText] = useState('')
  const { data, userId, busy, unavailable } = workflow
  const previews = useInlineDrafts(nodeId)
  const list = useMemo(
    () => (nodeId ? data.comments.filter((c) => c.nodeId === nodeId) : data.comments),
    [data.comments, nodeId],
  )
  const closedCount = useMemo(() => list.filter(isClosedComment).length, [list])
  const filters = ['localAll', 'localOpen', 'localClosed', 'localMine']
  if (!nodeId) filters.push('localGeneral')
  const visible = new Set(
    list.filter((c) => {
      if (filter === 'localAll') return true
      if (filter === 'localGeneral') return !c.nodeId && !c.textAnchor && !c.cellAnchor
      if (filter === 'localOpen') return !c.resolvedAt
      if (filter === 'localClosed') return !!c.resolvedAt
      return c.userId === userId || c.replies.some((r) => r.userId === userId)
    }),
  )
  const canComment = data.rights.canComment && !expired(data)
  const selected = nodes.find((n) => n.id === selectedId)
  const add = async () => {
    if (office?.cells?.anchor && !office.cells.validate()) return
    if (
      await workflow.run('comment', {
        nodeId: nodeId || target || null,
        body: text,
        ...(office?.anchor && { textAnchor: office.anchor }),
        ...(office?.cells?.anchor && { cellAnchor: office.cells.anchor }),
      })
    ) {
      setText('')
      office?.clear()
      onDraft?.('new', false)
      setFilter('localAll')
    }
  }
  return (
    <section ref={commentsRoot} className="mb-2 space-y-3" aria-label={q('comments')}>
      <ResolutionMotion
        root={commentsRoot}
        target={completed}
        rows={list}
        scope={JSON.stringify([workflow.scope, nodeId, filter])}
        isClosed={isClosedComment}
      />
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold">
          <IconComment size={15} />
          {q('comments')} · {list.length}
        </h3>
        <div className="flex flex-wrap gap-1 rounded-lg bg-ui-surface-2 p-1">
          {filters.map((k) => (
            <button
              type="button"
              key={k}
              ref={k === 'localClosed' ? completed : undefined}
              aria-pressed={filter === k}
              className={
                'ui-focus rounded-md px-2 py-1 text-xs font-semibold ' +
                (filter === k ? 'bg-ui-surface text-ui-text shadow-e1' : 'text-ui-text-2')
              }
              onClick={() => setFilter(k)}
            >
              {k === 'localClosed' ? (lang === 'en' ? 'Completed' : 'Tamamlananlar') : q(k)}
              {k === 'localOpen' && ' ' + (list.length - closedCount)}
              {k === 'localClosed' && ' ' + closedCount}
            </button>
          ))}
        </div>
      </header>
      {(canComment || text) && (
        <div className="space-y-2" data-unsaved-draft={text ? 'true' : undefined}>
          {!nodeId && selected && (
            <select
              className={field}
              aria-label={q('target')}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">{q('document')}</option>
              <option value={selected.id}>{label(selected, q)}</option>
            </select>
          )}
          {office?.anchor && (
            <div className="rounded-md border-l-2 border-ui-accent bg-ui-surface-2 p-2">
              <div className="flex items-center justify-between gap-1">
                <span className={muted}>{q('officeSelected')}</span>
                <button
                  type="button"
                  className="ui-focus text-xs text-ui-accent"
                  disabled={!!busy}
                  onClick={office.clear}
                >
                  {q('officeClear')}
                </button>
              </div>
              <blockquote className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
                {office.anchor.quote}
              </blockquote>
            </div>
          )}
          {canComment && office?.cells?.picker}
          <LiveCommentInput
            review
            ref={office?.input}
            data-presence-comment={nodeId || target || ''}
            aria-label={nodeId ? q('comment') : q('target')}
            className={field}
            rows={3}
            placeholder={
              nodeId || target || office?.anchor || office?.cells?.anchor
                ? q('localNew')
                : q('document') + ' · ' + q('localNew')
            }
            readOnly={!!office && (!canComment || !!busy)}
            value={text}
            maxLength={2000}
            onChange={(e) => {
              setText(e.target.value)
              onDraft?.('new', !!e.target.value.trim())
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className={muted}>{text.length} / 2000</span>
            <Button
              size="sm"
              onClick={add}
              data-cell-submit={office?.cells?.anchor ? '' : undefined}
              disabled={
                !text.trim() ||
                unavailable ||
                !!busy ||
                !canComment ||
                office?.cells?.stale ||
                (!!target && target !== selected?.id)
              }
            >
              <IconSend size={14} />
              {q('add')}
            </Button>
          </div>
        </div>
      )}
      <InlineDraftList drafts={previews} />
      {nodeId && workflow.error && (
        <p role="alert" className="text-ui-err">
          {q(workflow.error)}
        </p>
      )}
      {list.map((c) => {
        const hidden = !visible.has(c)
        if (hidden && !draftIds[c.id]) return null
        return (
          <div hidden={hidden} key={c.id} data-resolution-source={c.id}>
            <CommentCard
              comment={c}
              {...{ workflow, q, nodes, locate }}
              onDraft={trackReply}
              onQuote={office?.locate}
              cellLink={office?.cells?.link}
            />
          </div>
        )
      })}
      {!visible.size && !previews.length && <p className={muted}>{q('localEmpty')}</p>}
    </section>
  )
}

function Roster({ data, q, mode, run, disabled, blocked, onDraft }) {
  const people = data.members.filter((m) => m.selectable)
  const eligible = people.filter((m) => m.canApprove !== false)
  const fresh = (ids) => ids.filter((id) => people.some((p) => p.id === id))
  const [reviewerIds, setReviewers] = useState(() => fresh(data.reviewerIds))
  const [controllerIds, setControllers] = useState(() => fresh(data.controllerIds))
  const [approverId, setApprover] = useState(
    () => eligible.find((m) => m.id === data.approverId)?.id || '',
  )
  const [deadline, setDeadline] = useState('')
  const [note, setNote] = useState('')
  const review = mode === 'review' || (mode === 'participants' && data.stage !== 'control')
  const removal =
    mode === 'participants' &&
    isRound(data.stage) &&
    (data.reviewerIds.some((id) => !reviewerIds.includes(id)) ||
      data.controllerIds.some((id) => !controllerIds.includes(id)) ||
      (data.approverId && data.approverId !== approverId))
  const timed = isRound(mode)
  const missingReason = removal && !note.trim()
  const badTime = timed && !!deadline && !validDeadline(deadline)
  const showControl = mode !== 'submit'
  const allowSave = mode === 'review' || mode === 'participants'
  const controller = (
    <MemberList
      members={people}
      ids={controllerIds}
      label={q('localCheck')}
      onChange={setControllers}
      q={q}
    />
  )
  const approver = (
    <MemberList
      single
      members={eligible}
      ids={approverId ? [approverId] : []}
      label={q('localApprover')}
      onChange={([id]) => setApprover(id || '')}
      q={q}
    />
  )
  const ready =
    mode === 'submit'
      ? eligible.some((m) => m.id === approverId)
      : review
        ? reviewerIds.length
        : controllerIds.length
  const execute = (action) => {
    if (!ready || missingReason || (action !== 'participants' && blocked)) return
    if (isRound(action) && deadline && !validDeadline(deadline)) return
    return run(action, {
      reviewerIds,
      controllerIds,
      approverId: approverId || null,
      ...(removal && { note: note.trim() }),
      ...(isRound(action) && deadline && { deadlineAt: new Date(deadline).toISOString() }),
    })
  }
  return (
    <fieldset
      disabled={disabled}
      className={card + ' min-w-0 space-y-3 [&_legend]:capitalize'}
      data-testid="review-roster"
      onChange={(e) => {
        if (e.target.type !== 'search') onDraft('roster', true)
      }}
    >
      {mode === 'submit' && !eligible.length && (
        <p className="text-xs text-ui-warn">{q('localNoApprover')}</p>
      )}
      {!ready && (mode === 'submit' ? eligible : people).length > 0 && (
        <button
          type="button"
          className="ui-focus rounded text-xs font-semibold text-ui-accent-soft-fg underline"
          onClick={(e) => e.currentTarget.closest('fieldset').querySelector('input')?.focus()}
        >
          {q('localSelectPeople')} ·{' '}
          {q(review ? 'reviewers' : mode === 'submit' ? 'localApprover' : 'localCheck')}
        </button>
      )}
      {review && (
        <MemberList
          members={people}
          ids={reviewerIds}
          label={q('reviewers')}
          onChange={setReviewers}
          q={q}
        />
      )}
      {review ? (
        <details>
          <summary className="ui-focus cursor-pointer font-semibold capitalize">
            {q('localOptional')}
          </summary>
          <div className="mt-2 space-y-2">
            {controller}
            {approver}
          </div>
        </details>
      ) : (
        <>
          {showControl && controller}
          {mode !== 'control' && approver}
        </>
      )}
      {timed && <Deadline q={q} value={deadline} onChange={setDeadline} />}
      {removal && (
        <label className="block font-semibold">
          {q('localRemovalReason')}
          <textarea
            className={field}
            required
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      )}
      {mode === 'submit' && <p className={muted}>{q('localFreeze')}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {allowSave && (
          <Button
            className="capitalize"
            variant={mode === 'participants' ? 'primary' : 'secondary'}
            disabled={!ready || !!missingReason}
            onClick={() => execute('participants')}
          >
            {q('save')}
          </Button>
        )}
        {mode !== 'participants' && (
          <Button
            variant="primary"
            className="capitalize"
            disabled={!ready || !!missingReason || blocked || badTime}
            onClick={() => execute(mode)}
          >
            <IconSend size={15} />
            {q(actionLabel[mode])}
          </Button>
        )}
      </div>
    </fieldset>
  )
}

function Progress({ data, q, status }) {
  const { active, stale, pending } = status
  const done = active.length - pending.length
  if (!active.length) return null
  return (
    <section className={card + ' space-y-2'}>
      <h3 className="flex flex-wrap justify-between gap-1 font-semibold capitalize">
        {q(data.stage === 'review' ? 'reviewers' : 'localCheck')}
        <span className="tabular-nums">
          {done}/{active.length} {q('localProgress')}
        </span>
      </h3>
      <progress
        value={done}
        max={active.length}
        aria-label={q('localProgress')}
        className="block h-1.5 w-full accent-ui-accent"
      />
      <div className="max-h-52 divide-y divide-ui-line overflow-y-auto">
        {[...pending, ...active.filter((id) => !pending.includes(id))].map((id) => {
          const status = data.done[id]
          const notes = data.comments.filter((c) => c.round === data.round && c.userId === id)
          return (
            <div key={id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1 break-words font-medium">{nameOf(data, id, q)}</span>
              {notes.length > 0 && (
                <span className={muted}>
                  {notes.filter((c) => c.resolvedAt).length}/{notes.length} {q('localClosed')}
                </span>
              )}
              <span
                className={
                  'text-xs font-semibold ' +
                  (stale.has(id) ? 'text-ui-warn' : status ? 'text-ui-ok' : 'text-ui-text-2')
                }
              >
                {q(
                  stale.has(id)
                    ? 'localRecheckPending'
                    : !status
                      ? 'localPending'
                      : status.answer === 'none'
                        ? 'localNone'
                        : 'localDone',
                )}
              </span>
              {status && <time className={muted}>{formatDateTime(status.at)}</time>}
            </div>
          )
        })}
      </div>
      {data.stage === 'review' && data.controllerIds.length > 0 && (
        <p className={muted}>
          {q('localCheck')} · {data.controllerIds.map((id) => nameOf(data, id, q)).join(', ')}
        </p>
      )}
      {data.approverId && (
        <p className={muted}>
          {q('localApprover')} · {nameOf(data, data.approverId, q)}
        </p>
      )}
      {data.rights.canManage && data.open > 0 && <p className={muted}>{q('localChange')}</p>}
    </section>
  )
}

// These commands only navigate. The destination form owns validation and submission.
function ProcessActions({
  workflow,
  doc,
  q,
  status,
  go,
  inside = false,
  locked = false,
  edit = false,
  rosterDirty = false,
}) {
  const { data, userId, busy, unavailable, refreshing, error } = workflow
  const { stage, rights, approverId } = data
  const policy = qdmsPolicy(data, userId, doc.ownerId)
  const { next, open } = status
  const approved = stage === 'approved' || stage === 'published'
  const publish = policy.publish && userId !== doc.ownerId && userId !== approverId
  // Opening the panel refreshes the source and clears any previous publication error.
  const canReturn = rights.canReturn || (inside && publish && error === 'sourceChanged')
  const disabled = !!(locked || busy || unavailable || refreshing)
  const link = (key, label, id = key, blocked = false) => ({
    key,
    label: q(label),
    onSelect: () => go(id),
    disabled: blocked,
  })
  const form = (key, label, id = key) => link(key, label, id, disabled || edit)
  const back = canReturn && form('return', stage === 'control' ? 'menuReturn' : 'menuReturnControl')
  const step = {
    review: policy.advance === 'review' && form('review', 'menuReview', 'roster'),
    control: policy.advance === 'control' && form('control', 'menuControl', 'roster'),
    submit: policy.advance === 'submit' && form('submit', 'menuSubmit', 'roster'),
    approve: policy.approve && userId !== doc.ownerId && form('approve', 'menuApprove', 'fixed'),
    publish: publish && form('publish', 'menuPublish', 'fixed'),
    revise: stage === 'published' && userId === doc.ownerId && form('revise', 'menuRevise'),
    shareChanges: policy.manage && form('shareChanges', 'menuShare'),
    recheck: form('recheck', 'menuRecheck', 'finish'),
    finish: form('finish', 'menuFinish'),
    extend: policy.manage && form('extend', 'localExtend'),
    return: back,
  }[next]
  return (
    <ContextActions
      label={[doc.code || doc.title, q(stage)].filter(Boolean).join(' · ')}
      items={[
        link('summary', inside ? 'menuRound' : 'menuWorkflow'),
        stage !== 'draft' && open > 0 && link('comments', 'menuComments'),
        stage !== 'draft' && link('changes', 'menuChanges'),
        approved && link('fixed', 'menuFixed'),
        approved && link('conditions', 'menuConditions'),
        step,
        policy.manage &&
          stage !== 'draft' &&
          link(
            'participants',
            'menuParticipants',
            'participants',
            disabled || (!edit && rosterDirty),
          ),
        policy.manage && rights.canExtend && next !== 'extend' && form('extend', 'localExtend'),
        next !== 'return' && back,
      ]}
    />
  )
}

function PublishedWord({ workflow, q }) {
  const { data, busy, unavailable, refreshing, run, error } = workflow
  const versions = data.wordPublications
  if (!versions?.length || unavailable) return null
  return (
    <details className="rounded-lg border border-ui-line p-2" open={data.stage === 'published'}>
      <summary className="ui-focus cursor-pointer text-sm font-semibold">
        {q('published')} · Word ({versions.length})
      </summary>
      <ul className="mt-2 max-h-64 divide-y divide-ui-line overflow-y-auto">
        {versions.map(({ baselineId, versionLabel, publishedAt, format, language }) => {
          const label = [
            q('version') + ' ' + versionLabel,
            format.toUpperCase(),
            language.toUpperCase(),
          ].join(' · ')
          return (
            <li key={baselineId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <strong>{label}</strong>
                <div className={muted}>{formatDateTime(publishedAt)}</div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                aria-label={q('file') + ' · ' + label}
                disabled={!!busy || !!refreshing}
                onClick={() => run('wordPublication', { baselineId })}
              >
                {q('file')}
              </Button>
            </li>
          )
        })}
      </ul>
      {!data.visible && error && <p role="alert">{q(error)}</p>}
    </details>
  )
}

function LocalBody({
  workflow,
  q,
  doc,
  nodes,
  selectedId,
  onChanged,
  onLocateNode,
  onOpenBlocker,
  seen,
  setSeen,
  close,
  status,
  initial,
}) {
  const { data, userId, busy, refresh, unavailable, error, refreshing } = workflow
  const { rights } = data
  const { next, active, stale, closed, changes, comparison, version, fixed, returnRequired } =
    status
  const [edit, setEdit] = useState(
    initial === 'participants' && rights.canManage && data.stage !== 'draft',
  )
  const [drafts, setDrafts] = useState({})
  const [reason, setReason] = useState('')
  const [copied, setCopied] = useState('')
  const [filter, setFilter] = useState(initial === 'comments' ? 'localOpen' : 'localAll')
  const [destination, setDestination] = useState({ id: edit ? 'roster' : initial })
  const sections = useRef({})
  const { ask, dialog } = useConfirm()
  const address = useProjectAddress()
  const changed = seen !== data.contentHash
  const notice = useRef(null)
  useEffect(() => {
    if (changed || error) notice.current?.scrollIntoView?.({ block: 'center' })
  }, [changed, error])
  const reload = async () => {
    const fresh = await refresh(true)
    if (!fresh?.local) return
    if ((changed || fresh.contentHash !== seen) && (await onChanged?.(true)) === false) return
    setSeen(fresh.contentHash)
  }
  const onDraft = (id, dirty) => setDrafts((old) => ({ ...old, [id]: dirty }))
  const draft = Object.entries(drafts).some(([id, value]) => value && id !== 'roster')
  const dirty = draft || drafts.roster || !!reason
  const leave = async (after) => {
    if (busy || (dirty && !(await ask({ message: q('unsaved'), confirmLabel: q('discard') }))))
      return
    close()
    after?.()
  }
  const locate = (id) =>
    onLocateNode && nodes.some((n) => n.id === id) ? () => leave(() => onLocateNode(id)) : null
  const jump = (id) => {
    if (id === 'comments') setFilter('localOpen')
    if (id === 'participants') {
      setEdit(true)
      setDestination({ id: 'roster' })
      return
    }
    setDestination({ id })
  }
  const section = (id) => ({
    ref: (el) => {
      sections.current[id] = el
    },
    tabIndex: -1,
    className: 'ui-focus rounded-lg',
  })
  useEffect(() => {
    const el = sections.current[destination.id]
    if (!el) return
    if (el.tagName === 'DETAILS') el.open = true
    const target =
      el.querySelector('textarea[required]') ||
      el.querySelector('summary, input[type="datetime-local"]') ||
      el
    target.focus({ preventScroll: true })
    el.scrollIntoView?.({ block: 'nearest' })
  }, [destination])
  const started = data.history
    .slice()
    .reverse()
    .find((e) => transition(e) === data.stage)
  const showChanges = !!changes?.length || !!stale.size || next === 'recheck'
  const guarded = changed || error === 'localContentChanged' || (!!refreshing && !!data.contentHash)
  const canSelect = ['review', 'control', 'submit'].includes(next)
  const mode = edit ? 'participants' : next
  const hasNote = data.comments.some(
    (c) =>
      (c.userId === userId && c.round === data.round) ||
      c.replies.some((r) => r.round === data.round && r.userId === userId),
  )
  const disabled = !!busy || !!unavailable || guarded
  const run = async (action, payload = {}) => {
    if (disabled) return false
    if (await workflow.run(action, payload)) {
      if (action !== 'extend') {
        setReason('')
        setEdit(false)
        onDraft('roster', false)
      }
      if (!['participants', 'finish', 'shareChanges', 'recheck', 'extend'].includes(action))
        onChanged?.()
      setDestination({ id: 'summary' })
      return true
    }
    return false
  }
  const copy = async () => {
    const search = '?doc=' + encodeURIComponent(doc.id)
    try {
      const url = address ? await address.share(search) : window.location.href
      try {
        await navigator.clipboard.writeText(url)
        setCopied(q('localCopied'))
        return true
      } catch {
        setCopied(url)
      }
    } catch {
      setCopied(q('failed'))
    }
  }
  return (
    <Modal
      open
      persistent
      dirty={dirty}
      title={q('localTitle')}
      subtitle={[doc.code, doc.title, q('version') + ' ' + (version || q('localAutoVersion'))]
        .filter(Boolean)
        .join(' · ')}
      maxWidth="max-w-3xl"
      onClose={() => leave()}
    >
      <div
        className="space-y-3 text-[13px] text-ui-text [overflow-wrap:anywhere]"
        aria-busy={!!busy}
      >
        <div {...section('summary')} {...actionTarget}>
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong className="capitalize">{q(data.stage)}</strong>
            {isRound(data.stage) && data.round > 0 && (
              <span>
                {q('localRound')} {data.round}
              </span>
            )}
            {started && (
              <span className={muted}>
                {q('localStarted')} · {formatDateTime(started.at)}
              </span>
            )}
            {isRound(data.stage) && data.deadlineAt && (
              <span className={muted}>
                {q('deadline')} · {formatDateTime(data.deadlineAt)}
              </span>
            )}
            <ProcessActions
              {...{ workflow, doc, q, status, edit }}
              inside
              go={jump}
              locked={disabled}
              rosterDirty={!!drafts.roster}
            />
          </div>
          <Steps data={data} q={q} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={muted}>{q('localMode')}</span>
          <div className="flex flex-wrap gap-1">
            <CopyButton variant="ghost" size="sm" onCopy={copy}>
              {q('localLink')}
            </CopyButton>
            <Button size="sm" variant="ghost" onClick={reload} disabled={!!busy || !!refreshing}>
              <IconRefresh size={14} />
              {q('refresh')}
            </Button>
          </div>
        </div>
        {copied && (
          <p role="status" className="select-all break-all">
            {copied}
          </p>
        )}
        {(unavailable || changed || error) && (
          <p
            ref={notice}
            role="alert"
            className="rounded-lg border border-ui-err/40 bg-ui-err-bg p-2 text-ui-err"
          >
            {q(unavailable ? 'localStale' : changed ? 'localContentChanged' : error)}
          </p>
        )}
        {started?.action === 'return' && (
          <div className="rounded-lg bg-ui-surface-2 p-2">
            <strong>
              {eventLabel(started, q)} · {started.name}
            </strong>
            <p className="whitespace-pre-wrap">{started.note}</p>
          </div>
        )}
        {data.stage !== 'draft' && <Counters {...{ status, q, jump }} />}
        <PublishedWord workflow={workflow} q={q} />
        {(data.stage === 'approved' || data.stage === 'published') && (
          <details {...section('conditions')}>
            <summary className="ui-focus cursor-pointer font-semibold">
              {q('menuConditions')}
            </summary>
            <p className={muted}>{q('localDestination')}</p>
            <p className={muted}>{q('localPublicationRules')}</p>
          </details>
        )}
        <Blockers
          {...{ data, status, q, jump }}
          onOpenBlocker={onOpenBlocker && ((code) => leave(() => onOpenBlocker(code)))}
        />
        {rights.canExtend && (
          <details {...section('extend')} open={closed}>
            <summary className="ui-focus cursor-pointer font-semibold">
              {q('localNewDeadline')}
            </summary>
            <Extension
              {...{ data, q, run }}
              disabled={disabled || edit || !!drafts.roster}
              primary={next === 'extend' && !edit}
            />
          </details>
        )}
        {data.stage !== 'draft' && (
          <details
            {...section('changes')}
            open={
              showChanges &&
              (fixed || next === 'recheck' || next === 'shareChanges' || returnRequired)
            }
          >
            <summary className="ui-focus cursor-pointer font-semibold">
              {q(comparison ? 'localSincePublication' : 'localChanges')} · {status.changeCount}
            </summary>
            {changes?.length ? (
              <div className="max-h-64 divide-y divide-ui-line overflow-y-auto" tabIndex={0}>
                {changes.map((change) => (
                  <Change key={change.id} {...{ change, q, locate }} />
                ))}
              </div>
            ) : (
              <p className={muted}>
                {q(!changes || stale.size ? 'localFullCopy' : 'localNoChanges')}
              </p>
            )}
          </details>
        )}
        {next === 'shareChanges' && !edit && (
          <div
            {...section('shareChanges')}
            className="flex flex-wrap items-center justify-between gap-2 ui-focus"
          >
            <p className={muted}>{q('localShareHint')}</p>
            <Button
              variant="primary"
              disabled={disabled || draft || status.blockers.has('EDITOR_ACTIVE')}
              onClick={() => run('shareChanges')}
            >
              {q('localShare')}
            </Button>
          </div>
        )}
        {stale.has(userId) && !rights.canRecheck && !closed && !returnRequired && (
          <p role="status">{q('localWaitingShare')}</p>
        )}
        {fixed && (
          <div {...section('fixed')}>
            <FixedCopy
              key={JSON.stringify([
                data.revision,
                data.contentHash,
                data.approvalSummary?.hash,
                version,
                data.requiresSignature,
                rights.canApprove,
                data.stage,
              ])}
              {...{ data, status, doc, q, run }}
              disabled={
                disabled || !!reason || (next === 'approve' && error === 'localAlreadySigned')
              }
            />
          </div>
        )}
        {active.length > 0 && (
          <div {...section('people')}>
            <Progress {...{ data, q, status }} />
          </div>
        )}
        {rights.canManage && data.stage !== 'draft' && (
          <Button
            size="sm"
            className="capitalize"
            aria-expanded={edit}
            disabled={disabled}
            onClick={() => {
              onDraft('roster', false)
              setEdit(!edit)
            }}
          >
            {q(edit ? 'localCancel' : 'localRoster')}
          </Button>
        )}
        {rights.canManage && (edit || canSelect) && (
          <div {...section('roster')}>
            <Roster
              key={JSON.stringify([
                mode,
                data.stage,
                data.reviewerIds,
                data.controllerIds,
                data.approverId,
              ])}
              {...{ data, q, mode, run, disabled, onDraft }}
              blocked={status.blocked || draft}
            />
          </div>
        )}
        {rights.canRevise && (
          <section {...section('revise')} className={card + ' ui-focus'}>
            <p className={muted}>{q('localReviseHint')}</p>
            <Button
              className="mt-2 capitalize"
              variant="primary"
              disabled={disabled}
              onClick={async () => {
                if (await run('revise')) close()
              }}
            >
              <IconEdit size={14} />
              {q('localRevise')}
            </Button>
          </section>
        )}
        {(rights.canReturn || (rights.canPublish && error === 'sourceChanged')) && (
          <details {...section('return')} open={returnRequired} data-testid="local-review-return">
            <summary className="ui-focus cursor-pointer font-semibold capitalize">
              {q(data.stage === 'control' ? 'localBack' : 'localCheckBack')}
            </summary>
            <label className="mt-2 block font-semibold">
              {q('localReturnReason')}
              <textarea
                data-testid="local-return-reason"
                className={field + ' mb-2'}
                maxLength={1000}
                required
                placeholder={q('localReason')}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <ReturnPreview
              key={JSON.stringify([doc.id, doc.ownerId, userId, data.stage, data.revision])}
              {...{ data, doc, userId, status, q }}
              reason={reason.trim()}
              disabled={disabled || draft || edit}
            />
            <Button
              data-testid="local-return-submit"
              className="capitalize"
              variant={returnRequired && !edit ? 'primary' : 'secondary'}
              disabled={disabled || !reason.trim() || draft || edit}
              onClick={() => run('return', { note: reason.trim() })}
            >
              {q(data.stage === 'control' ? 'localBack' : 'localCheckBack')}
            </Button>
          </details>
        )}
        {data.stage !== 'draft' && (
          <div {...section('comments')}>
            <ReviewComments
              {...{ q, nodes, selectedId, onDraft, filter, locate }}
              onFilter={setFilter}
              workflow={guarded ? { ...workflow, unavailable: true } : workflow}
            />
          </div>
        )}
        {(next === 'finish' || next === 'recheck') && (
          <div
            {...section('finish')}
            className="ui-focus flex flex-wrap items-center justify-between gap-2 border-t border-ui-line pt-3"
          >
            <p className={muted}>
              {q(next === 'recheck' ? 'localRecheckHint' : 'localFinishHint')}
            </p>
            <Button
              variant="primary"
              className="capitalize"
              disabled={disabled || draft || !!reason}
              onClick={() =>
                next === 'recheck'
                  ? run('recheck')
                  : run('finish', { answer: hasNote ? 'commented' : 'none' })
              }
            >
              {q(
                next === 'recheck' ? 'localRecheck' : hasNote ? 'localOpinions' : 'localNoOpinion',
              )}
            </Button>
          </div>
        )}
        {data.history.length > 0 && <History {...{ data, q, locate }} />}
        {dialog}
      </div>
    </Modal>
  )
}

export function PreviewWorkflow({ stage, q, doc, onExit }) {
  const [open, setOpen] = useState(false)
  const { t } = useLang()
  const step =
    { review_comments: 'review', reviewed: 'control', checked: 'approval' }[stage] || stage
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <IconHistory size={14} />
        {q('previewDetails')}
      </Button>
      {open && (
        <Modal
          open
          title={q('localTitle')}
          subtitle={doc.code + ' · ' + doc.title}
          onClose={() => setOpen(false)}
        >
          <div className="space-y-4">
            <Steps data={{ stage: step }} q={q} />
            <p className="font-semibold">{stageText(stage, t)}</p>
            <p className={muted}>{q('previewExplanation')}</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setOpen(false)}>{t('view.close')}</Button>
              <Button onClick={onExit}>{q('previewExit')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

export default function LocalReviewPanel(props) {
  const { workflow, q } = props
  const [opened, setOpened] = useState(null)
  const { data } = workflow
  // A background poll must not silently replace the copy that was read,
  // even when the reader closes and reopens the workflow panel.
  const [seen, setSeen] = useState(data.contentHash)
  if (!data.visible) return <PublishedWord workflow={workflow} q={q} />
  const status = localStatus(data, props.doc, props.editing, workflow.userId)
  const { next } = status
  const show = (id) => {
    setOpened(id)
    void workflow.refresh(true)
  }
  return (
    <>
      <div
        {...actionTarget}
        className="gx-review-actions flex max-w-full flex-wrap items-center gap-1"
        data-gate-free=""
      >
        {next && data.stage !== 'draft' && (
          <Button
            size="sm"
            variant="ghost"
            className="capitalize"
            aria-haspopup="dialog"
            aria-expanded={!!opened}
            onClick={() => show('summary')}
          >
            {q(data.stage)}
          </Button>
        )}
        <Button
          size="sm"
          className="max-w-full capitalize"
          variant={next ? 'primary' : 'secondary'}
          data-gate-free=""
          aria-haspopup="dialog"
          aria-expanded={!!opened}
          data-testid="local-review-open"
          onClick={() => show(next === 'return' || next === 'extend' ? next : 'summary')}
        >
          {next === 'revise' ? (
            <IconEdit size={14} />
          ) : next ? (
            <IconSend size={14} />
          ) : (
            <IconComment size={14} />
          )}
          {q(
            next === 'return' && data.stage !== 'control'
              ? 'localCheckBack'
              : actionLabel[next] || (data.stage === 'published' ? 'localSaved' : data.stage),
          )}
        </Button>
        {data.stage !== 'draft' && <Counters compact {...{ q, status }} jump={show} />}
        <ProcessActions
          {...{ workflow, q, status }}
          doc={props.doc}
          go={show}
          locked={seen !== data.contentHash || workflow.error === 'localContentChanged'}
        />
      </div>
      {opened && (
        <LocalBody
          {...props}
          seen={seen}
          setSeen={setSeen}
          status={status}
          initial={opened}
          close={() => setOpened(null)}
        />
      )}
    </>
  )
}
