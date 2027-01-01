import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { windowTitle } from '../../utils/uiHeading.js'
import ReviewSubmissionNote from '../approval/ReviewSubmissionNote.jsx'
import { canExportStructured } from '../../utils/documentOwnership.js'
import CopyButton from '../ui/CopyButton.jsx'
import { emitNotice } from '../../utils/notify.js'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { stageText } from '../spec/docStage.js'
import { LiveCommentInput, InlineDraftList, useInlineDrafts } from '../spec/LiveComments.jsx'
import ResolutionMotion from '../review/ResolutionMotion.jsx'
import { useCommentFocus } from '../review/DiscussionContext.js'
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
  IconUsers,
} from '../common/Icons.jsx'
import { ITEM_ACTION_ICONS } from '../common/actionIcons.js'
import Modal from '../common/Modal.jsx'
import { formatDateTime } from '../../utils/format.js'
import { useProjectAddress } from '../../context/ProjectAddress.jsx'
import { nodeTitleOf } from '../spec/documentModel.js'
import { MemberList, field } from './Participants.jsx'
import ReturnPreview from './ReturnPreview.jsx'
import {
  actionLabel,
  card,
  disabledReason,
  expired,
  isRound,
  localStatus,
  muted,
  namesOf,
  sectionOf,
  suggestionSource,
  transition,
  turnSentence,
} from './localReview.js'
import {
  Blockers,
  Change,
  Counters,
  Deadline,
  Decision,
  Extension,
  FixedCopy,
  History,
  PrimaryAction,
  Progress,
  ReasonField,
  Verdict,
  eventLabel,
  validDeadline,
} from './LocalReviewDetails.jsx'
import SearchSelect from '../common/SearchSelect.jsx'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'

const label = (node, q) =>
  node
    ? [node.number, nodeTitleOf(node)].filter(Boolean).join(' · ') || q('block')
    : q('blockMissing')
const WithdrawIcon = ITEM_ACTION_ICONS.withdraw
const steps = ['review', 'control', 'localApproval', 'localConfiguration']

// Her adımın altında o adımı yapacak kişiler durur. Yayımlayan önceden atanmaz, rolü yazar.
function stepPeople(data, q) {
  if (!data.members) return []
  const names = (ids) => namesOf(data, ids || [], q) || q('localNotChosen')
  const publisher =
    data.stage === 'published'
      ? data.history?.findLast((e) => e.action === 'publish')?.name
      : data.publishers?.map((p) => p.name).join(', ') || (data.publishers && q('localNoPublisher'))
  return [
    names(data.reviewerIds),
    names(data.controllerIds),
    names([data.approverId]),
    publisher || q('localPublisherRole'),
  ]
}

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
  const people = stepPeople(data, q)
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
              'min-w-0 flex-1 text-xs ' +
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
            {people[i] && (
              <p className="mt-0.5 font-normal text-ui-text-2 [overflow-wrap:anywhere]">
                {people[i]}
              </p>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function CommentCard({
  comment: c,
  workflow,
  q,
  nodes,
  locate,
  onDraft,
  onQuote,
  cellLink,
  onUseSuggestion,
}) {
  const [mode, setMode] = useState(null)
  const input = useRef(null)
  useEffect(() => {
    if (mode) input.current?.focus()
  }, [mode])
  const [text, setText] = useState('')
  const [applying, setApplying] = useState(false)
  const { data, userId, busy, unavailable, run } = workflow
  const closed = !!c.resolvedAt
  const [assigneeId, setAssigneeId] = useState('')
  const check = c.check || {}
  const canRespond = data.rights.canRespond
  const canDecide = closed ? check.canReopen : check.canResolve
  const person = (id) => data.members?.find((m) => m.id === id)?.name || q('localMissing')
  const statusLabel = { waiting: 'localCheckPending', rejected: 'localFixRejected' }[check.status]
  const choices = check.candidates || []
  const resolution = closed
    ? data.history?.findLast((e) => e.action === 'resolve' && e.commentId === c.id)
    : null
  const resolver =
    closed && (resolution?.name || data.members?.find((m) => m.id === c.resolvedBy)?.name)
  const target = c.nodeId && locate?.(c.nodeId)
  const showLocation = target || (c.textAnchor?.current && onQuote && (() => onQuote(c.textAnchor)))
  const canReply =
    !c.legacy &&
    !closed &&
    !expired(data) &&
    (canRespond || (data.rights.canComment && data.round === c.round))
  // Kişi yalnız son sözünü düzeltebilir. Yanıt geldikten sonra yorum değişmez.
  const last = c.replies?.at(-1) || c
  const editable =
    !c.legacy &&
    !closed &&
    !expired(data) &&
    data.rights.canComment &&
    data.round === c.round &&
    !check.locked &&
    last.userId === userId
  const allowed =
    mode === 'reply'
      ? canReply
      : mode === 'edit'
        ? editable
        : {
            reportFix: check.canReport,
            rejectFix: check.canReject,
            delegateCheck: choices.includes(assigneeId),
            resolve: check.canResolve,
            reopen: check.canReopen,
          }[mode]
  // Sahip bu konuda zaten yanıt yazdıysa aynı şeyi ikinci kez yazmaz.
  const answered =
    ['resolve', 'reportFix'].includes(mode) && !!c.replies?.some((r) => r.userId === userId)
  const node = nodes.find((n) => n.id === c.nodeId)
  const source = c.suggestion && suggestionSource(node)
  const canUse =
    c.suggestion?.current && !closed && check.canReport && !!onUseSuggestion && !!source
  const reset = () => {
    setText('')
    setAssigneeId('')
    onDraft?.(c.id, false)
    setMode(null)
  }
  const closing = (note) => ({
    commentId: c.id,
    ...(mode === 'delegateCheck' && { assigneeId }),
    legacy: !!c.legacy,
    note,
    replies: c.replies?.length ?? 0,
  })
  const submit = async () => {
    if (
      !mode ||
      busy ||
      unavailable ||
      !allowed ||
      (!text.trim() && !answered) ||
      (mode === 'reply' && expired(data))
    )
      return
    const ok =
      mode === 'edit'
        ? await run('editComment', { commentId: last.id, body: text })
        : await run(
            mode === 'reply' ? 'comment' : mode,
            mode === 'reply' ? { body: text, parentId: c.id } : closing(text),
          )
    if (ok) reset()
  }
  const useSuggestion = async () => {
    if (applying || busy || unavailable) return
    setApplying(true)
    try {
      if (!(await onUseSuggestion(c))) return
      // Öneriyi uygulamak yorumu kapatmaz. İncelemeci güncel metni doğrular.
      const fresh = await workflow.refresh(true)
      if (fresh?.local) await run('reportFix', closing(q('localSuggestionUsed')), fresh)
    } finally {
      setApplying(false)
    }
  }
  const action = {
    reply: 'localReply',
    edit: 'localSaveComment',
    reopen: 'localReopen',
    reportFix: 'localCheckPending',
    rejectFix: 'localFixRejected',
    delegateCheck: 'localDelegate',
    resolve: 'localClosed',
  }[mode]
  const hint = {
    reply: 'localNew',
    edit: 'localCommentText',
    reopen: 'localReason',
    reportFix: answered ? 'localResolutionOptional' : 'localResolution',
    rejectFix: 'localReason',
    delegateCheck: 'localReason',
    resolve: answered ? 'localResolutionOptional' : 'localVerificationReason',
  }[mode]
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
          {q(closed ? 'localClosed' : statusLabel || 'localOpen')}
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
              editable && {
                key: 'edit',
                label: q('localEditComment'),
                disabled: !!busy || unavailable,
                onSelect: () => {
                  setText(last.body)
                  setMode('edit')
                },
              },
            !mode &&
              canDecide && {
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
          label(node, q)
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
      {c.suggestion && (
        <div className="space-y-1 rounded-md bg-ui-surface-2 p-2">
          <p className={muted}>{q('localSuggestBody')}</p>
          {!closed && c.suggestion.current && source?.text ? (
            <Change
              change={{
                id: c.nodeId,
                code: node.number || nodeTitleOf(node),
                kind: 'changed',
                before: source.text,
                after: c.suggestion.text,
              }}
              q={q}
            />
          ) : (
            <blockquote className="whitespace-pre-wrap">{c.suggestion.text}</blockquote>
          )}
          {!closed &&
            canRespond &&
            (!c.suggestion.current || source?.rich ? (
              <p className={muted}>
                {q(c.suggestion.current ? 'localSuggestionRich' : 'localSuggestionOld')}
              </p>
            ) : (
              canUse && (
                <Button
                  size="sm"
                  disabled={!!busy || unavailable || applying || !!mode}
                  onClick={useSuggestion}
                >
                  <IconCheckCircle size={14} />
                  {q('localUseSuggestion')}
                </Button>
              )
            ))}
        </div>
      )}
      {c.replies?.map((r, i) => (
        <div
          key={r.id || i}
          data-comment-id={r.id}
          tabIndex={-1}
          className="ml-2 border-l-2 border-ui-line pl-3 focus:ring-2 focus:ring-ui-accent"
        >
          <p className={muted}>
            {r.authorName} · {formatDateTime(r.createdAt)}
          </p>
          <p className="whitespace-pre-wrap">{r.body}</p>
        </div>
      ))}
      {check.assigneeId && !closed && (
        <div className="rounded-lg bg-ui-surface-2 p-2">
          <p className={muted}>
            {check.displaced
              ? q('localNeedDelegate')
              : q('localCheckBy') + ' · ' + person(check.assigneeId)}
          </p>
          {check.reason && <p className="whitespace-pre-wrap">{check.reason}</p>}
        </div>
      )}
      {closed && (
        <div className="rounded-lg bg-ui-surface-2 p-2">
          <p className={muted}>
            {[q('localClosed'), resolver, formatDateTime(c.resolvedAt)].filter(Boolean).join(' · ')}
          </p>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            {c.resolution || resolution?.note}
          </p>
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
          {mode === 'delegateCheck' && (
            <label className="block text-xs font-semibold">
              {q('localCheckBy')}
              <SearchSelect
                className={field}
                value={assigneeId}
                onChange={(e) => {
                  setAssigneeId(e.target.value)
                  onDraft?.(c.id, true)
                }}
              >
                <option value="">{q('localSelectCheck')}</option>
                {choices.map((id) => (
                  <option key={id} value={id}>
                    {person(id)}
                  </option>
                ))}
              </SearchSelect>
            </label>
          )}
          <label className="text-xs font-semibold">
            {q(hint)}
            <LiveCommentInput
              ref={input}
              review
              audience={null}
              data-presence-comment={mode === 'reply' ? c.nodeId || '' : undefined}
              className={field}
              rows={2}
              maxLength={mode === 'reply' || mode === 'edit' ? 2000 : 1000}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                onDraft?.(
                  c.id,
                  !!e.target.value.trim() && !(mode === 'edit' && e.target.value === last.body),
                )
              }}
            />
          </label>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              disabled={!!busy || unavailable || (!text.trim() && !answered) || !allowed}
              onClick={submit}
            >
              {q(action)}
            </Button>
            <Button size="sm" disabled={!!busy} onClick={reset}>
              {q('localCancel')}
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
          {check.canReport && (
            <Button size="sm" onClick={() => setMode('reportFix')}>
              {q('localCheckPending')}
            </Button>
          )}
          {check.canReject && (
            <Button size="sm" onClick={() => setMode('rejectFix')}>
              {q('localFixRejected')}
            </Button>
          )}
          {choices.length > 0 && (
            <Button size="sm" onClick={() => setMode('delegateCheck')}>
              {q('localDelegate')}
            </Button>
          )}
          {canDecide && (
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
  focusCommentId,
  q,
  nodes,
  nodeId,
  selectedId,
  onDraft,
  locate,
  filter: controlledFilter,
  onFilter,
  office,
  onUseSuggestion,
  suggest,
  onSuggestOpened,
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
  const [suggesting, setSuggesting] = useState(false)
  const [suggestion, setSuggestion] = useState('')
  const { data, userId, busy, unavailable } = workflow
  const previews = useInlineDrafts(nodeId)
  const list = useMemo(
    () => (nodeId ? data.comments.filter((c) => c.nodeId === nodeId) : data.comments),
    [data.comments, nodeId],
  )
  useEffect(() => {
    if (focusCommentId) setFilter('localAll')
  }, [focusCommentId, setFilter])
  useCommentFocus(commentsRoot, filter === 'localAll' && focusCommentId, list)
  const closedCount = useMemo(() => list.filter(isClosedComment).length, [list])
  const filters = ['localAll', 'localOpen', 'localClosed', 'localMine']
  if (!nodeId) filters.push('localGeneral')
  const visible = new Set(
    list.filter((c) => {
      if (filter === 'localAll') return true
      if (filter === 'localGeneral') return !c.nodeId && !c.textAnchor && !c.cellAnchor
      if (filter === 'localOpen') return !c.resolvedAt
      if (filter === 'localClosed') return !!c.resolvedAt
      return c.userId === userId || c.replies?.some((r) => r.userId === userId)
    }),
  )
  const canComment = data.rights.canComment && !expired(data)
  const selected = nodes.find((n) => n.id === selectedId)
  // Yeni metin yalnız yazılı bir maddeye önerilir. Dosya olarak düzenlenen dokümanda kutu çıkmaz.
  const suggestNode = !office && canComment ? nodes.find((n) => n.id === (nodeId || target)) : null
  const source = suggestionSource(suggestNode)
  const proposed =
    suggesting && !!source && !!suggestion.trim() && suggestion.trim() !== source.text.trim()
  const openSuggestion = (on, from = source) => {
    setSuggesting(on)
    setSuggestion(on && from ? from.text : '')
    onDraft?.('new', !!text.trim())
  }
  // Madde menüsünden gelen istek bir kez kullanılır.
  useEffect(() => {
    if (!suggest?.nodeId || !canComment || office) return
    if (nodeId ? nodeId !== suggest.nodeId : selected?.id !== suggest.nodeId) return
    const from = suggestionSource(nodes.find((n) => n.id === suggest.nodeId))
    if (!from) return
    if (!nodeId) setTarget(suggest.nodeId)
    setSuggesting(true)
    setSuggestion(suggest.text ?? from.text)
    onSuggestOpened?.()
    // Menü kapanırken odağı kendi düğmesine verir, kutu ondan sonra odaklanır.
    setTimeout(() => commentsRoot.current?.querySelector('[data-suggest-text]')?.focus(), 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggest, canComment])
  const add = async () => {
    if (office?.cells?.anchor && !office.cells.validate()) return
    if (
      await workflow.run('comment', {
        nodeId: nodeId || target || null,
        body: text.trim() ? text : q('localSuggestBody'),
        ...(proposed && { suggestion: suggestion.trim() }),
        ...(office?.anchor && { textAnchor: office.anchor }),
        ...(office?.cells?.anchor && { cellAnchor: office.cells.anchor }),
      })
    ) {
      setText('')
      setSuggesting(false)
      setSuggestion('')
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
        <div className="space-y-2" data-unsaved-draft={text || proposed ? 'true' : undefined}>
          {!nodeId && selected && (
            <select
              className={field}
              aria-label={q('target')}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value)
                openSuggestion(false)
              }}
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
              onDraft?.('new', !!e.target.value.trim() || proposed)
            }}
          />
          {source && (
            <>
              <label className="flex min-h-6 items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  className="ui-focus accent-ui-accent"
                  checked={suggesting}
                  disabled={!!busy}
                  onChange={(e) => openSuggestion(e.target.checked)}
                />
                {q('localSuggest')}
              </label>
              {suggesting && (
                <label className="block text-xs font-semibold">
                  {q('localSuggestText')}
                  <textarea
                    data-suggest-text=""
                    className={field}
                    rows={4}
                    maxLength={5000}
                    value={suggestion}
                    onChange={(e) => {
                      setSuggestion(e.target.value)
                      onDraft?.(
                        'new',
                        !!text.trim() || e.target.value.trim() !== source.text.trim(),
                      )
                    }}
                  />
                </label>
              )}
            </>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className={muted}>{text.length} / 2000</span>
            <Button
              size="sm"
              onClick={add}
              data-cell-submit={office?.cells?.anchor ? '' : undefined}
              disabled={
                (!text.trim() && !proposed) ||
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
          <div
            hidden={hidden}
            key={c.id}
            data-resolution-source={c.id}
            data-comment-id={c.commentId || c.id}
            tabIndex={-1}
            className="focus:ring-2 focus:ring-ui-accent"
          >
            <CommentCard
              comment={c}
              {...{ workflow, q, nodes, locate, onUseSuggestion }}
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

// Numaralı satır: kim seçilecek ve ne yapacak.
function RosterRow({ step, hint, children }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden="true" className="font-semibold tabular-nums text-ui-text-2">
        {step}.
      </span>
      <div className="min-w-0 flex-1">
        {children}
        <p className={muted + ' mt-1'}>{hint}</p>
      </div>
    </li>
  )
}

function Roster({
  workflow,
  data,
  q,
  mode,
  run,
  ask,
  disabled,
  changed,
  draft,
  status,
  office,
  slot,
  onDraft,
  onCancel,
  reviewNote,
  setReviewNote,
}) {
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
    (!data.rights.canManage ||
      data.reviewerIds.some((id) => !reviewerIds.includes(id)) ||
      data.controllerIds.some((id) => !controllerIds.includes(id)) ||
      (data.approverId && data.approverId !== approverId))
  const timed = isRound(mode)
  const missingReason = removal && !note.trim()
  const badTime = timed && !!deadline && !validDeadline(deadline)
  const showControl = mode !== 'submit'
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
  const missing = !ready
    ? mode === 'submit'
      ? 'localChooseApprover'
      : review
        ? 'localChooseReviewer'
        : 'localChooseController'
    : missingReason
      ? 'localReasonFirst'
      : badTime
        ? 'localDeadlineError'
        : null
  const saving = mode === 'participants'
  const blocked = !saving && (status.blocked || draft)
  const execute = async (action) => {
    if (!ready || missingReason || (action !== 'participants' && blocked)) return
    if (isRound(action) && deadline && !validDeadline(deadline)) return
    const payload = {
      reviewerIds,
      controllerIds,
      approverId: approverId || null,
      ...(removal && { note: note.trim() }),
      ...(action === 'review' && reviewNote.trim() && { note: reviewNote.trim() }),
      ...(isRound(action) && deadline && { deadlineAt: new Date(deadline).toISOString() }),
    }
    if (await run(action, payload)) return
    // Boş doküman sunucuda durur. Sahip isterse yine de gönderir, bu geçmişe yazılır.
    if (
      action === 'review' &&
      workflow.lastError?.() === 'DOCUMENT_EMPTY' &&
      (await ask({ message: q('localEmptyDocument'), confirmLabel: q('localSendAnyway') }))
    )
      await run(action, { ...payload, confirmEmpty: true })
  }
  return (
    <fieldset
      disabled={disabled}
      className="min-w-0 space-y-3"
      data-testid="review-roster"
      onChange={(e) => {
        if (e.target.type !== 'search') onDraft('roster', true)
      }}
    >
      {mode === 'submit' && !eligible.length && (
        <p className="text-xs text-ui-warn">{q('localNoApprover')}</p>
      )}
      <ol className="space-y-3">
        {review && (
          <RosterRow step={1} hint={q('localRoleReview')}>
            <MemberList
              members={people}
              ids={reviewerIds}
              label={q('reviewers')}
              onChange={setReviewers}
              q={q}
            />
          </RosterRow>
        )}
        {showControl && (
          <RosterRow
            step={2}
            hint={q(mode === 'review' ? 'localRoleControl' : 'localRoleControlNow')}
          >
            {controller}
          </RosterRow>
        )}
        {mode !== 'control' && (
          <RosterRow
            step={3}
            hint={q(mode === 'submit' ? 'localRoleApproveNow' : 'localRoleApprove')}
          >
            {approver}
          </RosterRow>
        )}
        <RosterRow step={4} hint={q('localRolePublish')}>
          <strong>{q('localPublisherLabel')}</strong>
        </RosterRow>
      </ol>
      {timed && <Deadline q={q} value={deadline} onChange={setDeadline} />}
      {mode === 'review' && (
        <ReviewSubmissionNote
          summary={data.reviewSummary}
          value={reviewNote}
          onChange={setReviewNote}
        />
      )}
      {removal && (
        <label className="block font-semibold">
          {q(data.rights.canManage ? 'localRemovalReason' : 'localRosterReason')}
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
      {(mode === 'review' || onCancel) && (
        <div className="flex flex-wrap justify-end gap-2">
          {onCancel ? (
            <Button variant="ghost" onClick={onCancel}>
              {q('localCancel')}
            </Button>
          ) : (
            <Button
              variant="ghost"
              disabled={!ready || !!missingReason}
              onClick={() => execute('participants')}
            >
              {q('save')}
            </Button>
          )}
        </div>
      )}
      <PrimaryAction
        slot={slot}
        reason={disabledReason(
          {
            workflow,
            changed,
            draft: !saving && draft,
            missing,
            status: saving ? null : status,
            office,
          },
          q,
        )}
      >
        <Button
          variant="primary"
          disabled={disabled || !!missing || blocked}
          onClick={() => execute(mode)}
        >
          {!saving && <IconSend size={15} />}
          {q(saving ? 'save' : actionLabel[mode])}
        </Button>
      </PrimaryAction>
    </fieldset>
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
  // Taslakta araç çubuğunda ikinci bir menü durmaz, bütün işler pencerenin içindedir.
  if (stage === 'draft' && !inside) return null
  const approved = stage === 'approved' || stage === 'published'
  const publish = policy.publish && userId !== doc.ownerId && userId !== approverId
  const disabled = !!(locked || busy || unavailable || refreshing)
  const link = (key, label, id = key, blocked = false) => ({
    key,
    label: q(label),
    onSelect: () => go(id),
    disabled: blocked,
  })
  const form = (key, label, id = key) => link(key, label, id, disabled || edit)
  // Onaylayan kararını, kontrol eden görüşünü tek yerde verir. Bu yol yalnız onay kopyası
  // doğrulanamadığında veya kaynak değiştiğinde açılır.
  const canReturn =
    (rights.canReturn && !rights.canApprove && !rights.canResubmit && stage !== 'control') ||
    (inside && publish && error === 'sourceChanged')
  const allowed = {
    review: policy.advance === 'review',
    control: policy.advance === 'control',
    submit: policy.advance === 'submit',
    approve: policy.approve && userId !== doc.ownerId,
    publish,
    revise: stage === 'published' && userId === doc.ownerId,
    shareChanges: policy.manage,
    recheck: true,
    finish: true,
    extend: policy.manage,
    resubmit: rights.canResubmit,
    return: canReturn,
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
        allowed && form(next, actionLabel[next], sectionOf[next]),
        (policy.manage || rights.canManageRoster) &&
          stage !== 'draft' &&
          link(
            'participants',
            'menuParticipants',
            'participants',
            disabled || (!edit && rosterDirty),
          ),
        policy.manage && status.canExtend && next !== 'extend' && form('extend', 'localExtend'),
        canReturn && next !== 'return' && form('return', 'localCheckBack'),
        rights.canWithdraw && form('withdraw', 'localWithdraw'),
      ]}
    />
  )
}

function PublishedWord({ workflow, projectId, doc, q }) {
  const auth = useSafeAuth()
  const canExport = canExportStructured(doc, projectId, auth)
  const { data, busy, unavailable, refreshing, run, error } = workflow
  const versions = data.wordPublications
  if (!versions?.length || unavailable) return null
  return (
    <details className="rounded-lg border border-ui-line p-2" open={data.stage === 'published'}>
      <summary className="ui-focus cursor-pointer text-sm font-semibold">
        {q('localPublishedWord')} ({versions.length})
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
              {canExport && (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={q('file') + ' · ' + label}
                  disabled={!!busy || !!refreshing}
                  onClick={() => run('wordPublication', { baselineId })}
                >
                  {q('file')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {!data.visible && error && <p role="alert">{q(error)}</p>}
    </details>
  )
}

// Aşamayı değiştiren işler. Değişikliği olmayan dosya düzenleyicisi önce kapatılır.
const movesStage = new Set([
  'review',
  'control',
  'submit',
  'approve',
  'publish',
  'revise',
  'return',
  'resubmit',
  'withdraw',
  'shareChanges',
])
const sentText = {
  review: 'localSentReview',
  control: 'localSentControl',
  submit: 'localSentApproval',
  return: 'localSentReturn',
  resubmit: 'localSentAgain',
  withdraw: 'localSentWithdraw',
  shareChanges: 'localSentShare',
  approve: 'localSentApprove',
  publish: 'localSentPublish',
  revise: 'localSentRevise',
  finish: 'localSentVerdict',
  recheck: 'localSentVerdict',
  extend: 'localSentExtend',
}

function Resubmit({
  workflow,
  data,
  q,
  run,
  disabled,
  changed,
  draft,
  slot,
  status,
  onDraft,
  editorKey,
}) {
  const [note, setNote] = useState('')
  const [deadline, setDeadline] = useState('')
  // Onaylayan geri çevirdiyse veya metin değiştiyse herkes baştan bakar.
  const all =
    ['approval', 'approved'].includes(data.returned?.from) ||
    status.blockers.has('REVIEW_RETURN_REQUIRED') ||
    !!data.changes?.length
  const badTime = !!deadline && !validDeadline(deadline)
  const editing = status.blockers.has('EDITOR_ACTIVE')
  return (
    <div className="space-y-2">
      <p>{q(all ? 'localAgain' : 'localAgainSame')}</p>
      <label className="block font-semibold">
        {q('localWhatChanged')}
        <textarea
          className={field}
          rows={2}
          maxLength={1000}
          value={note}
          onChange={(e) => {
            setNote(e.target.value)
            onDraft('resubmit', !!e.target.value.trim())
          }}
        />
      </label>
      <Deadline q={q} value={deadline} onChange={setDeadline} />
      <PrimaryAction
        slot={slot}
        reason={disabledReason(
          {
            workflow,
            changed,
            draft,
            missing: editing ? editorKey : badTime && 'localDeadlineError',
          },
          q,
        )}
      >
        <Button
          variant="primary"
          disabled={disabled || draft || editing || badTime}
          onClick={async () => {
            const sent = await run('resubmit', {
              ...(note.trim() && { note: note.trim() }),
              ...(deadline && { deadlineAt: new Date(deadline).toISOString() }),
            })
            if (sent) onDraft('resubmit', false)
          }}
        >
          <IconSend size={15} />
          {q('localResubmit')}
        </Button>
      </PrimaryAction>
    </div>
  )
}

function LocalBody({
  workflow,
  focusCommentId,
  stageLabel,
  projectId,
  q,
  doc,
  nodes,
  selectedId,
  onChanged,
  onRevised,
  onLocateNode,
  onOpenBlocker,
  onOpenHistory,
  onUseSuggestion,
  suggest,
  onSuggestOpened,
  office,
  officeChanged,
  seen,
  setSeen,
  syncing,
  moved,
  close,
  status,
  initial,
}) {
  const { data, userId, busy, refresh, unavailable, error, refreshing } = workflow
  const { rights } = data
  const { next, active, stale, closed, changes, comparison, sinceYou, version, fixed } = status
  const { returnRequired } = status
  const [edit, setEdit] = useState(
    initial === 'participants' &&
      (rights.canManageRoster || rights.canManage) &&
      data.stage !== 'draft',
  )
  const [withdrawing, setWithdrawing] = useState(initial === 'withdraw' && rights.canWithdraw)
  const [withdrawReason, setWithdrawReason] = useState('')
  const [drafts, setDrafts] = useState({})
  const [reason, setReason] = useState('')
  const [reviewNote, setReviewNote] = useState('')
  const [copied, setCopied] = useState('')
  const [sent, setSent] = useState(null)
  const [refreshed, fireRefreshed] = useOutcomeSignal()
  const [held, setHeld] = useState(null)
  const [slot, setSlot] = useState(null)
  const [filter, setFilter] = useState(
    initial === 'comments' && !focusCommentId ? 'localOpen' : 'localAll',
  )
  const [destination, setDestination] = useState({ id: edit ? 'roster' : initial })
  const sections = useRef({})
  const ownEdit = useRef(false)
  const { ask, dialog } = useConfirm()
  const address = useProjectAddress()
  // Güncel kopya okunurken uyarı yazılmaz, düğmeler kapalı bekler.
  const changed = seen !== data.contentHash && !refreshing && !syncing
  const problem = held || error
  const notice = useRef(null)
  useEffect(() => {
    if (changed || problem) notice.current?.scrollIntoView?.({ block: 'center' })
  }, [changed, problem])
  const reload = async () => {
    setHeld(null)
    const fresh = await refresh(true)
    fireRefreshed(Boolean(fresh?.local))
    if (!fresh?.local) return
    if ((changed || fresh.contentHash !== seen) && (await onChanged?.(true)) === false) return
    setSeen(fresh.contentHash)
  }
  // Kişinin kendi kaydı içeriği değiştirir. Pencere bunu başkasının değişikliği sayıp kilitlemez.
  const acceptOwn = async (manual) => {
    const fresh = await refresh(manual)
    if (ownEdit.current && fresh?.local) {
      ownEdit.current = false
      setSeen(fresh.contentHash)
    }
    return fresh
  }
  const saveOffice = async () => {
    setHeld(null)
    const saved = await office.save()
    if (saved?.cancelled) return
    if (!saved?.ok) {
      setHeld('localEditorActive')
      return
    }
    ownEdit.current = true
    await acceptOwn(true)
  }
  const onDraft = (id, dirty) => setDrafts((old) => ({ ...old, [id]: dirty }))
  // Yazılmakta olan yorum, süreç işini kapatır. Formların kendi notları kapatmaz.
  const draft = Object.entries(drafts).some(
    ([id, value]) => value && id !== 'roster' && id !== 'resubmit',
  )
  const dirty =
    draft ||
    drafts.roster ||
    drafts.resubmit ||
    !!reason ||
    !!reviewNote ||
    (withdrawing && !!withdrawReason)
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
    if (id === 'withdraw') {
      setEdit(false)
      setWithdrawing(true)
    }
    if (id === 'participants') {
      setWithdrawing(false)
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
      (el.tagName === 'DETAILS' && el.querySelector('summary')) ||
      el
    target.focus({ preventScroll: true })
    el.scrollIntoView?.({ block: 'nearest' })
  }, [destination])
  const events = data.history || []
  const started = events.findLast((e) => transition(e) === data.stage)
  // Son düzeltme isteği, yeni sürüm açılana veya yayımlanana kadar görünür kalır.
  const lastReturn = events.findLast((e) => ['return', 'publish', 'revise'].includes(e.action))
  const ownReturn =
    data.returned?.by === userId || (lastReturn?.action === 'return' && lastReturn.actor === userId)
  // Doküman onaylanınca eski düzeltme isteği karşılanmıştır, yalnız geçmişte kalır.
  const settled = data.stage === 'approved' || data.stage === 'published'
  const request = data.returned || (ownReturn && !settled ? lastReturn : null)
  // Gönderenin notu yalnız bakanların işi sürerken gösterilir, sonrası geçmiştedir.
  const senderNote =
    (isRound(data.stage) || data.stage === 'approval') &&
    events.findLast((e) => ['review', 'resubmit', 'return'].includes(e.action))
  const showChanges = !!changes?.length || !!stale.size || next === 'recheck'
  const guarded =
    changed || syncing || error === 'localContentChanged' || (!!refreshing && !!data.contentHash)
  const canSelect = ['review', 'control', 'submit'].includes(next)
  const mode = edit ? 'participants' : next
  // Altlıkta aynı anda tek iş durur.
  const action = withdrawing && rights.canWithdraw ? 'withdraw' : mode
  const deciding = rights.canApprove && next === 'approve'
  const oldReturn =
    (rights.canReturn && !rights.canApprove && !rights.canResubmit && data.stage !== 'control') ||
    (rights.canPublish && error === 'sourceChanged')
  const hasNote = data.comments.some(
    (c) =>
      (c.userId === userId && c.round === data.round) ||
      c.replies?.some((r) => r.round === data.round && r.userId === userId),
  )
  const disabled = !!busy || !!unavailable || guarded
  const idle = !!office && !officeChanged
  const editorKey = office ? 'officeUnsaved' : 'localEditorActive'
  const turn = turnSentence(
    data,
    status,
    { userId, ownerId: doc.ownerId, ownerName: doc.ownerName },
    q,
  )
  const run = async (name, payload = {}) => {
    if (disabled) return false
    setSent(null)
    setHeld(null)
    if (idle && movesStage.has(name) && (await office.release()) === false) {
      setHeld('localEditorActive')
      return false
    }
    if (await workflow.run(name, payload)) {
      setSent(q(sentText[name] || 'localActionSaved'))
      if (name === 'review') setReviewNote('')
      if (name !== 'extend') {
        setReason('')
        setWithdrawReason('')
        setWithdrawing(false)
        setEdit(false)
        onDraft('roster', false)
      }
      if (!['participants', 'finish', 'shareChanges', 'recheck', 'extend'].includes(name))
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
  const primary = { workflow, changed, office }
  const changeList = (rows) => (
    <div className="max-h-64 divide-y divide-ui-line overflow-y-auto" tabIndex={0}>
      {rows.map((change) => (
        <Change key={change.id} {...{ change, q, locate }} />
      ))}
    </div>
  )
  const changeTitle = sinceYou
    ? q('localSinceYou').replace('{at}', formatDateTime(sinceYou.at))
    : q(comparison ? 'localSincePublication' : 'localChanges')
  // Karşılaştıracak sürüm yoksa sıfır yazılmaz, nedeni yazılır.
  const emptyChanges =
    !changes || stale.size
      ? 'localFullCopy'
      : sinceYou
        ? 'localSameSinceYou'
        : status.noBase
          ? 'localFirstVersion'
          : 'localNoChanges'
  const published = sinceYou && fixed ? data.approvalSummary?.changes : null
  return (
    <Modal
      open
      persistent
      guarded
      dirty={dirty}
      title={windowTitle(q('localTitle'))}
      subtitle={[doc.code, doc.title, q('version') + ' ' + (version || q('localAutoVersion'))]
        .filter(Boolean)
        .join(' · ')}
      maxWidth="max-w-3xl"
      onClose={() => leave()}
      footer={
        action ? (
          <div ref={setSlot} className="flex w-full flex-wrap items-center justify-end gap-3" />
        ) : undefined
      }
    >
      <div
        className="space-y-3 text-[13px] text-ui-text [overflow-wrap:anywhere]"
        aria-busy={!!busy}
      >
        <div {...section('summary')} {...actionTarget}>
          {turn && (
            <p className="mb-2 text-sm font-bold" data-testid="local-turn">
              {turn}
            </p>
          )}
          {request && (
            <div
              className={
                'mb-3 rounded-lg p-2 ' + (data.returned ? 'bg-ui-warn-bg' : 'bg-ui-surface-2')
              }
              data-testid="local-returned"
            >
              <strong>
                {ownReturn
                  ? q('localYourReturn')
                  : [q('localReturned'), request.name, request.at && formatDateTime(request.at)]
                      .filter(Boolean)
                      .join(' · ')}
              </strong>
              <p className="whitespace-pre-wrap break-words">{request.note}</p>
            </div>
          )}
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong>{stageLabel}</strong>
            {isRound(data.stage) && data.round > 0 && (
              <span>{q('localRoundNo').replace('{n}', data.round)}</span>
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
        <div className="flex flex-wrap items-center justify-end gap-1">
          <CopyButton variant="ghost" size="sm" onCopy={copy}>
            {q('localLink')}
          </CopyButton>
          <Button size="sm" variant="ghost" onClick={reload} disabled={!!busy || !!refreshing}>
            <OutcomeIcon an="yenile" signal={refreshed} size={14} />
            {q('refresh')}
          </Button>
        </div>
        {copied && (
          <p role="status" className="select-all break-all">
            {copied}
          </p>
        )}
        {sent && (
          <p role="status" className="font-semibold text-ui-ok" data-testid="local-sent">
            {(sent === q(sentText.approve) || sent === q(sentText.withdraw)) && (
              <OutcomeIcon
                key={sent}
                an="imza"
                state={sent === q(sentText.approve)}
                playOnMount
                className="mr-1"
              />
            )}
            {sent}
          </p>
        )}
        {unavailable || changed || problem ? (
          <p
            ref={notice}
            role="alert"
            className="rounded-lg border border-ui-err/40 bg-ui-err-bg p-2 text-ui-err"
          >
            {q(unavailable ? 'localStale' : changed ? 'localContentChanged' : problem)}
          </p>
        ) : (
          moved &&
          !sent && (
            <p role="status" className="rounded-lg bg-ui-surface-2 p-2">
              {q('localMoved')}
            </p>
          )
        )}
        {senderNote && senderNote.action !== 'return' && senderNote.note && (
          <div className="rounded-lg bg-ui-surface-2 p-2">
            <strong>
              {eventLabel(senderNote, q)} · {senderNote.name}
            </strong>
            <p className="whitespace-pre-wrap break-words">{senderNote.note}</p>
          </div>
        )}
        {next === 'resubmit' && !edit && action !== 'withdraw' && (
          <section {...section('resubmit')} className={card + ' ui-focus'}>
            <Resubmit
              {...{ workflow, data, q, run, disabled, changed, draft, slot, status, onDraft }}
              editorKey={editorKey}
            />
          </section>
        )}
        {rights.canWithdraw && withdrawing && (
          <section
            {...section('withdraw')}
            className={card + ' ui-focus space-y-2'}
            aria-label={q('localWithdraw')}
          >
            <h3 className="font-semibold">{q('localWithdraw')}</h3>
            <p className={muted}>
              {q(data.stage === 'approval' ? 'localWithdrawApproval' : 'localWithdrawDraft')}
            </p>
            <ReasonField
              testId="local-withdraw-reason"
              label={q('localWithdrawReason')}
              value={withdrawReason}
              onChange={setWithdrawReason}
            />
            <div className="flex justify-end">
              <Button
                variant="ghost"
                onClick={() => {
                  setWithdrawing(false)
                  setWithdrawReason('')
                }}
              >
                {q('localCancel')}
              </Button>
            </div>
            <PrimaryAction
              slot={slot}
              reason={disabledReason(
                { ...primary, draft, missing: !withdrawReason.trim() && 'localReasonFirst' },
                q,
              )}
            >
              <Button
                disabled={disabled || draft || !withdrawReason.trim()}
                onClick={() => run('withdraw', { note: withdrawReason.trim() })}
              >
                <WithdrawIcon size={15} />
                {q('localWithdraw')}
              </Button>
            </PrimaryAction>
          </section>
        )}
        {data.stage !== 'draft' && <Counters {...{ status, q, jump }} />}
        <PublishedWord workflow={workflow} projectId={projectId} doc={doc} q={q} />
        {data.stage === 'approved' && doc.ownerId === userId && (
          <p className={muted}>{q('localWithdrawLate')}</p>
        )}
        {rights.canManage && data.stage === 'control' && !returnRequired && !data.returned && (
          <p className={muted}>{q('localControlWarn')}</p>
        )}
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
          {...{ data, status, q, jump, office, disabled }}
          onSave={office && officeChanged ? saveOffice : null}
          onOpenBlocker={onOpenBlocker && ((code) => leave(() => onOpenBlocker(code)))}
        />
        {(rights.canRequestTime || data.timeRequests?.length > 0) && (
          <section className={card + ' space-y-2'}>
            <strong>{q('localTimeHeading')}</strong>
            {rights.canRequestTime && (
              <Button size="sm" disabled={disabled || draft} onClick={() => run('requestTime')}>
                {q('localRequestTime')}
              </Button>
            )}
            {data.timeRequests?.map((request) => (
              <div key={request.userId} className="flex flex-wrap items-center gap-2">
                <span>
                  {data.members.find((m) => m.id === request.userId)?.name || q('localMissing')} ·{' '}
                  {q('time_' + request.status)}
                </span>
                {rights.canExtend && request.status === 'pending' && (
                  <>
                    <Button
                      size="sm"
                      disabled={disabled || draft}
                      onClick={() => run('acceptTime', { requesterId: request.userId })}
                    >
                      {q('localAcceptTime')} ·{' '}
                      {formatDateTime(new Date(Date.parse(request.base) + 2 * 86400000))}
                    </Button>
                    <Button
                      size="sm"
                      disabled={disabled || draft}
                      onClick={() => run('declineTime', { requesterId: request.userId })}
                    >
                      {q('localDeclineTime')}
                    </Button>
                  </>
                )}
              </div>
            ))}
          </section>
        )}
        {status.canExtend && (
          <details {...section('extend')} open={closed && !data.returned}>
            <summary className="ui-focus cursor-pointer font-semibold">
              {q('localNewDeadline')}
            </summary>
            <Extension
              {...{ data, q, run, slot }}
              disabled={disabled || edit || !!drafts.roster}
              primary={action === 'extend'}
              reason={disabledReason(
                { ...primary, missing: !!drafts.roster && 'localRosterFirst' },
                q,
              )}
            />
          </details>
        )}
        {data.stage !== 'draft' && (
          <details
            {...section('changes')}
            open={
              moved ||
              (showChanges &&
                (fixed ||
                  !!sinceYou ||
                  next === 'recheck' ||
                  next === 'shareChanges' ||
                  returnRequired))
            }
          >
            <summary className="ui-focus cursor-pointer font-semibold">
              {changeTitle}
              {changes?.length > 0 && ' · ' + changes.length}
            </summary>
            {changes?.length ? changeList(changes) : <p className={muted}>{q(emptyChanges)}</p>}
          </details>
        )}
        {published?.length > 0 && (
          <details>
            <summary className="ui-focus cursor-pointer font-semibold">
              {q('localSincePublication')} · {published.length}
            </summary>
            {changeList(published)}
          </details>
        )}
        {action === 'shareChanges' && (
          <div {...section('shareChanges')}>
            <p className={muted}>{q('localShareHint')}</p>
            <PrimaryAction
              slot={slot}
              reason={disabledReason(
                {
                  ...primary,
                  draft,
                  missing: status.blockers.has('EDITOR_ACTIVE') && editorKey,
                },
                q,
              )}
            >
              <Button
                variant="primary"
                disabled={disabled || draft || status.blockers.has('EDITOR_ACTIVE')}
                onClick={() => run('shareChanges')}
              >
                {q('localShare')}
              </Button>
            </PrimaryAction>
          </div>
        )}
        {fixed && (
          <div {...section('fixed')}>
            <FixedCopy {...{ data, status, doc, q, projectId }}>
              {deciding && (
                <Decision
                  key={JSON.stringify([
                    data.revision,
                    data.contentHash,
                    data.approvalSummary?.hash,
                    version,
                    data.requiresSignature,
                  ])}
                  {...{ workflow, data, status, doc, q, run, changed, draft, slot, office }}
                  {...{ reason, setReason }}
                  documentLabel={[doc.code || doc.title, version].filter(Boolean).join(' ')}
                  disabled={disabled || error === 'localAlreadySigned'}
                />
              )}
              {next === 'publish' && (
                <>
                  <p className={muted}>{q('localDestination')}</p>
                  <PrimaryAction
                    slot={slot}
                    reason={disabledReason({ ...primary, draft, status }, q)}
                  >
                    <Button
                      variant="primary"
                      disabled={disabled || !!reason || draft || status.blocked}
                      onClick={() => run('publish')}
                    >
                      {q('localLibrary')}
                    </Button>
                  </PrimaryAction>
                </>
              )}
            </FixedCopy>
          </div>
        )}
        {active.length > 0 && (
          <div {...section('people')}>
            <Progress {...{ data, q, status }} />
          </div>
        )}
        {(rights.canManageRoster || rights.canManage) && data.stage !== 'draft' && !edit && (
          <Button
            size="sm"
            aria-expanded={edit}
            disabled={disabled}
            onClick={() => {
              onDraft('roster', false)
              jump('participants')
            }}
          >
            <IconUsers size={14} />
            {q('localRoster')}
          </Button>
        )}
        {(rights.canManageRoster || rights.canManage) &&
          action !== 'withdraw' &&
          (edit || canSelect) && (
            <div {...section('roster')}>
              <Roster
                key={JSON.stringify([
                  mode,
                  data.stage,
                  data.reviewerIds,
                  data.controllerIds,
                  data.approverId,
                ])}
                {...{ workflow, data, q, mode, run, ask, disabled, changed, draft, status, office }}
                {...{ slot, onDraft, reviewNote, setReviewNote }}
                onCancel={
                  edit
                    ? () => {
                        onDraft('roster', false)
                        setEdit(false)
                      }
                    : null
                }
              />
            </div>
          )}
        {rights.canRevise && (
          <section {...section('revise')} className={card + ' ui-focus'}>
            <p className={muted}>{q('localReviseHint')}</p>
            <PrimaryAction slot={slot} reason={disabledReason({ ...primary }, q)}>
              <Button
                variant="primary"
                disabled={disabled}
                onClick={async () => {
                  if (!(await run('revise'))) return
                  close()
                  emitNotice('toast.raw', 'success', { text: q('localSentRevise') })
                  onRevised?.()
                }}
              >
                <IconEdit size={14} />
                {q('localReviseStart')}
              </Button>
            </PrimaryAction>
          </section>
        )}
        {oldReturn && action !== 'withdraw' && (
          <details {...section('return')} open={returnRequired} data-testid="local-review-return">
            <summary className="ui-focus cursor-pointer font-semibold">
              {q('localCheckBack')}
            </summary>
            <div className="mt-2 space-y-2">
              <ReasonField
                testId="local-return-reason"
                label={q('localReturnReason')}
                value={reason}
                onChange={setReason}
              />
              <ReturnPreview
                key={JSON.stringify([doc.id, doc.ownerId, userId, data.stage, data.revision])}
                {...{ data, doc, userId, status, q }}
                reason={reason.trim()}
                disabled={disabled || draft || edit}
              />
              {action === 'return' ? (
                <PrimaryAction
                  slot={slot}
                  reason={disabledReason(
                    { ...primary, draft, missing: !reason.trim() && 'localReasonFirst' },
                    q,
                  )}
                >
                  <Button
                    data-testid="local-return-submit"
                    variant="primary"
                    disabled={disabled || !reason.trim() || draft}
                    onClick={() => run('return', { note: reason.trim() })}
                  >
                    {q('localCheckBack')}
                  </Button>
                </PrimaryAction>
              ) : (
                <Button
                  data-testid="local-return-submit"
                  disabled={disabled || !reason.trim() || draft || edit}
                  onClick={() => run('return', { note: reason.trim() })}
                >
                  {q('localCheckBack')}
                </Button>
              )}
            </div>
          </details>
        )}
        {(data.stage !== 'draft' || data.comments.length > 0) && (
          <div {...section('comments')}>
            <ReviewComments
              {...{ q, nodes, selectedId, onDraft, filter, locate, suggest, onSuggestOpened }}
              focusCommentId={focusCommentId}
              onFilter={setFilter}
              onUseSuggestion={
                onUseSuggestion &&
                (async (comment) => {
                  ownEdit.current = !!(await onUseSuggestion(comment))
                  return ownEdit.current
                })
              }
              workflow={{ ...workflow, refresh: acceptOwn, ...(guarded && { unavailable: true }) }}
            />
          </div>
        )}
        {(action === 'finish' || action === 'recheck') && (
          <div {...section('finish')} className="ui-focus border-t border-ui-line pt-3">
            <Verdict
              key={[data.round, next].join('/')}
              {...{ status, doc }}
              {...{ workflow, data, q, run, disabled, changed, draft, slot, reason, setReason }}
              answered={hasNote}
              recheck={next === 'recheck'}
            />
          </div>
        )}
        {events.length > 0 && (
          <History
            {...{ data, q, locate }}
            onOpenHistory={onOpenHistory && (() => leave(onOpenHistory))}
          />
        )}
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
          title={windowTitle(q('localTitle'))}
          subtitle={doc.code + ' · ' + doc.title}
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button onClick={onExit}>{q('previewExit')}</Button>
              <Button onClick={() => setOpen(false)}>{t('view.close')}</Button>
            </>
          }
        >
          <div className="space-y-4">
            <Steps data={{ stage: step }} q={q} />
            <p className="font-semibold">{stageText(stage, t)}</p>
            <p className={muted}>{q('previewExplanation')}</p>
          </div>
        </Modal>
      )}
    </>
  )
}

export default function LocalReviewPanel(props) {
  const { workflow, q, focusCommentId, openSection, onSectionOpened, office, officeChanged } = props
  const { t } = useLang()
  const [opened, setOpened] = useState(null)
  const { data } = workflow
  // Okunan kopya sessizce değişmez. Pencere açılırken güncel kopya okunur ve değiştiyse söylenir.
  // Pencere açıkken gelen değişiklik, kişi yenileyene kadar işlemi kapatır.
  const [seen, setSeen] = useState(data.contentHash)
  const [moved, setMoved] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const turn = useRef(0)
  const show = async (id) => {
    const mine = ++turn.current
    setOpened(id)
    setMoved(false)
    setSyncing(true)
    try {
      const fresh = await workflow.refresh(true)
      if (mine !== turn.current || !fresh?.local || fresh.contentHash === seen) return
      // Sayfa yenilenemediyse eski kopya ekrandadır, uyarı ve kilit kalır.
      if ((await props.onChanged?.(true)) === false || mine !== turn.current) return
      setSeen(fresh.contentHash)
      setMoved(props.doc.ownerId !== workflow.userId)
    } finally {
      if (mine === turn.current) setSyncing(false)
    }
  }
  useEffect(() => {
    if (focusCommentId && data.visible) void show('comments')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCommentId, data.visible])
  // Aramadan gelen istek bir kez kullanılır. Panel yeniden bağlanınca pencere tekrar açılmaz.
  useEffect(() => {
    if (!openSection || !data.visible) return
    void show(openSection)
    onSectionOpened?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSection, data.visible])
  if (!data.visible && !data.rights?.canManageRoster)
    return <PublishedWord workflow={workflow} projectId={props.projectId} doc={props.doc} q={q} />
  const status = localStatus(data, props.doc, props.editing, workflow.userId, {
    officeIdle: Boolean(office) && !officeChanged,
  })
  const { next } = status
  const stageLabel =
    data.milestone && data.milestone !== data.stage ? stageText(data.milestone, t) : q(data.stage)
  const primaryLabel =
    !data.visible && data.rights?.canManageRoster
      ? q('localRoster')
      : actionLabel[next] || data.stage === 'published'
        ? q(actionLabel[next] || 'localSaved')
        : stageLabel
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
            className="gx-review-summary"
            aria-haspopup="dialog"
            aria-expanded={!!opened}
            onClick={() => show('summary')}
          >
            {stageLabel}
          </Button>
        )}
        <Button
          size="sm"
          className="max-w-full"
          // Editör açıkken tek dolu düğme Kaydet'tir.
          variant={next && !office ? 'soft' : 'secondary'}
          data-gate-free=""
          aria-haspopup="dialog"
          aria-expanded={!!opened}
          data-testid="local-review-open"
          data-icon-only=""
          title={primaryLabel}
          onClick={() => show(!data.visible ? 'participants' : sectionOf[next] || 'summary')}
        >
          {next === 'revise' ? (
            <IconEdit size={14} />
          ) : next ? (
            <IconSend size={14} />
          ) : (
            <IconComment size={14} />
          )}
          <span>{primaryLabel}</span>
        </Button>
        {data.stage !== 'draft' && <Counters compact {...{ q, status }} jump={show} />}
        <ProcessActions
          {...{ workflow, q, status }}
          doc={props.doc}
          go={show}
          locked={workflow.error === 'localContentChanged'}
        />
      </div>
      {opened && (
        <LocalBody
          {...props}
          seen={seen}
          setSeen={setSeen}
          moved={moved}
          syncing={syncing}
          status={status}
          initial={opened}
          stageLabel={stageLabel}
          close={() => setOpened(null)}
        />
      )}
    </>
  )
}
