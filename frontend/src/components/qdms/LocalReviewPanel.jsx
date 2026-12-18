import { versionNumber } from '../../utils/docRevision.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { stageText } from '../spec/docStage.js'
import { LiveCommentInput, InlineDraftList, useInlineDrafts } from '../spec/LiveComments.jsx'
import { useState } from 'react'
import { Button } from '../ui/index.js'
import {
  IconCheckCircle,
  IconEdit,
  IconSend,
  IconComment,
  IconHistory,
  IconLink,
  IconRefresh,
} from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import { formatDateTime } from '../../utils/format.js'
import { useProjectAddress } from '../../context/ProjectAddress.jsx'
import { nodeTitleOf } from '../spec/documentModel.js'
import { MemberList, field } from './Participants.jsx'

const actionLabel = {
  revise:'localRevise',
  review: 'reviewAction',
  control: 'controlAction',
  submit: 'submit',
  approve: 'localApprove',
  publish: 'localLibrary',
}
const historyLabel = {
  ...actionLabel,
  review: 'localStart',
  participants: 'participants',
  finish: 'localFinish',
  comment: 'comment',
  resolve: 'localClosed',
  reopen: 'localReopen',
  return: 'localReturned',
  approve: 'approved',
  publish: 'localSaved',
}
const choice = (rights) =>
  rights.canRevise ? 'revise' : rights.canReview
    ? 'review'
    : rights.canControl
      ? 'control'
      : rights.canSubmit
        ? 'submit'
        : rights.canApprove
          ? 'approve'
          : rights.canPublish
            ? 'publish'
            : null
const muted = 'text-xs leading-5 text-ui-text-2'
const card = 'rounded-xl border border-ui-line bg-ui-surface p-3'
const label = (node, q) =>
  node
    ? [node.number, nodeTitleOf(node)].filter(Boolean).join(' · ') || q('block')
    : q('blockMissing')
const assigned = (data) =>
  data.stage === 'control' ? data.controllerIds : data.stage === 'review' ? data.reviewerIds : []
const nameOf = (data, id, q) => data.members.find((m) => m.id === id)?.name || q('localMissing')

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
          </li>
        )
      })}
    </ol>
  )
}

function CommentCard({ comment: c, workflow, q, nodes }) {
  const [mode, setMode] = useState(null)
  const [text, setText] = useState('')
  const { data, busy, unavailable, run } = workflow
  const closed = !!c.resolvedAt
  const canReply =
    !c.legacy &&
    !closed &&
    (data.rights.canResolve || (data.rights.canComment && data.round === c.round))
  const submit = async () => {
    const ok = await run(
      mode === 'reply' ? 'comment' : mode,
      mode === 'reply'
        ? { body: text, parentId: c.id }
        : { commentId: c.id, legacy: !!c.legacy, note: text, replies: c.replies.length },
    )
    if (ok) {
      setText('')
      setMode(null)
    }
  }
  const action = mode === 'reply' ? 'localReply' : mode === 'reopen' ? 'localReopen' : 'localClosed'
  const hint = mode === 'reply' ? 'localNew' : mode === 'reopen' ? 'localReason' : 'localResolution'
  return (
    <article className={card + ' space-y-2 [overflow-wrap:anywhere]'}>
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
      </header>
      <p className={muted}>
        {q(c.legacy ? 'localEarlier' : c.stage)} ·{' '}
        {c.nodeId
          ? label(
              nodes.find((n) => n.id === c.nodeId),
              q,
            )
          : q('document')}
      </p>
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
      {mode ? (
        <div data-unsaved-draft={text ? 'true' : undefined}>
          <label className="text-xs font-semibold">
            {q(hint)}
            <LiveCommentInput
              review
              data-presence-comment={mode === 'reply' ? c.nodeId || '' : undefined}
              className={field}
              rows={2}
              maxLength={mode === 'reply' ? 2000 : 1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              disabled={!!busy}
              onClick={() => {
                setMode(null)
                setText('')
              }}
            >
              {q('localCancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!!busy || unavailable || !text.trim()}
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

export function ReviewComments({ workflow, q, nodes, nodeId, selectedId, onDraft }) {
  const [filter, setFilter] = useState('localAll')
  const [target, setTarget] = useState('')
  const [text, setText] = useState('')
  const { data, userId, busy, unavailable } = workflow
  const previews = useInlineDrafts(nodeId)
  const list = data.comments.filter((c) => !nodeId || c.nodeId === nodeId)
  const visible = list.filter(
    (c) =>
      filter === 'localAll' ||
      (filter === 'localOpen'
        ? !c.resolvedAt
        : c.userId === userId || c.replies.some((r) => r.userId === userId)),
  )
  const selected = nodes.find((n) => n.id === selectedId)
  const add = async () => {
    if (await workflow.run('comment', { nodeId: nodeId || target || null, body: text })) {
      setText('')
      onDraft?.(false)
      setFilter('localAll')
    }
  }
  return (
    <section className="mb-2 space-y-3" aria-label={q('comments')}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold">
          <IconComment size={15} />
          {q('comments')} · {list.length}
        </h3>
        <div className="flex flex-wrap gap-1 rounded-lg bg-ui-surface-2 p-1">
          {['localAll', 'localOpen', 'localMine'].map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={filter === k}
              className={
                'ui-focus rounded-md px-2 py-1 text-xs font-semibold ' +
                (filter === k ? 'bg-ui-surface text-ui-text shadow-e1' : 'text-ui-text-2')
              }
              onClick={() => setFilter(k)}
            >
              {q(k)}
              {k === 'localOpen' && ' ' + list.filter((c) => !c.resolvedAt).length}
            </button>
          ))}
        </div>
      </header>
      {data.rights.canComment && (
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
          <LiveCommentInput
            review
            data-presence-comment={nodeId || target || ''}
            aria-label={nodeId ? q('comment') : q('target')}
            className={field}
            rows={3}
            placeholder={nodeId || target ? q('localNew') : q('document') + ' · ' + q('localNew')}
            value={text}
            maxLength={2000}
            onChange={(e) => {
              setText(e.target.value)
              onDraft?.(!!e.target.value.trim())
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className={muted}>{text.length} / 2000</span>
            <Button
              size="sm"
              variant="primary"
              onClick={add}
              disabled={!text.trim() || unavailable || !!busy}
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
      {visible.map((c) => (
        <CommentCard key={c.id} comment={c} {...{ workflow, q, nodes }} />
      ))}
      {!visible.length && !previews.length && <p className={muted}>{q('localEmpty')}</p>}
    </section>
  )
}

function Roster({ data, q, mode, run, disabled }) {
  const people = data.members.filter((m) => m.selectable)
  const fresh = (ids) => ids.filter((id) => people.some((p) => p.id === id))
  const [reviewerIds, setReviewers] = useState(() => fresh(data.reviewerIds))
  const [controllerIds, setControllers] = useState(() => fresh(data.controllerIds))
  const [approverId, setApprover] = useState(() => fresh([data.approverId])[0] || '')
  const review = mode === 'review' || (mode === 'participants' && data.stage !== 'control')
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
      members={people}
      ids={approverId ? [approverId] : []}
      label={q('localApprover')}
      onChange={([id]) => setApprover(id || '')}
      q={q}
    />
  )
  const ready =
    mode === 'submit'
      ? approverId && data.minApprovers === 1
      : review
        ? reviewerIds.length
        : controllerIds.length
  const execute = (action) =>
    run(action, { reviewerIds, controllerIds, approverId: approverId || null })
  return (
    <fieldset
      disabled={disabled}
      className={card + ' min-w-0 space-y-3'}
      data-testid="review-roster"
    >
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
          <summary className="ui-focus cursor-pointer font-semibold">{q('localOptional')}</summary>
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
      {mode === 'submit' && (
        <p className={muted}>{q(data.minApprovers > 1 ? 'minimum' : 'localFreeze')}</p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {allowSave && (
          <Button disabled={!ready} onClick={() => execute('participants')}>
            {q('save')}
          </Button>
        )}
        {mode !== 'participants' && (
          <Button variant="primary" disabled={!ready} onClick={() => execute(mode)}>
            <IconSend size={15} />
            {q(actionLabel[mode])}
          </Button>
        )}
      </div>
    </fieldset>
  )
}

function Progress({ data, q }) {
  const active = assigned(data)
  const done = active.filter((id) => data.done[id]).length
  if (!active.length) return null
  return (
    <section className={card + ' space-y-2'}>
      <h3 className="flex flex-wrap justify-between gap-1 font-semibold">
        {q(data.stage === 'review' ? 'reviewers' : 'localCheck')}
        <span className="tabular-nums">
          {done}/{active.length} {q('localProgress')}
        </span>
      </h3>
      <div className="max-h-52 divide-y divide-ui-line overflow-y-auto">
        {active.map((id) => {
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
                className={'text-xs font-semibold ' + (status ? 'text-ui-ok' : 'text-ui-text-2')}
              >
                {q(!status ? 'localPending' : status.answer === 'none' ? 'localNone' : 'localDone')}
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
      {data.rights.canManage && (
        <p className={muted}>
          {!data.rights.finished && <span className="block">{q('localWaiting')}</span>}
          {data.open > 0 && q('localChange')}
          {data.rights.finished && !data.open && q('localReady')}
        </p>
      )}
    </section>
  )
}

function LocalBody({ workflow, q, doc, nodes, selectedId, onChanged, editing, close }) {
  const { data, userId, busy, refresh, unavailable, error } = workflow
  const { rights } = data
  const [edit, setEdit] = useState(false)
  const [draft, setDraft] = useState(false)
  const [password, setPassword] = useState('')
  const [reason, setReason] = useState('')
  const [copied, setCopied] = useState('')
  const address = useProjectAddress()
  const next = choice(rights)
  const hasNote = data.comments.some(
    (c) =>
      (c.userId === userId && c.round === data.round) ||
      c.replies.some((r) => r.round === data.round && r.userId === userId),
  )
  const disabled = !!busy || !!unavailable
  const run = async (action, payload = {}) => {
    if (await workflow.run(action, payload)) {
      setPassword('')
      setReason('')
      setEdit(false)
      if (!['participants', 'finish'].includes(action)) onChanged?.()
      return true
    }
  }
  const copy = async () => {
    const search = '?doc=' + encodeURIComponent(doc.id)
    try {
      const url = address ? await address.share(search) : window.location.href
      try {
        await navigator.clipboard.writeText(url)
        setCopied(q('localCopied'))
      } catch {
        setCopied(url)
      }
    } catch {
      setCopied(q('failed'))
    }
  }
  const canSelect = ['review', 'control', 'submit'].includes(next)
  const mode = edit ? 'participants' : next
  return (
    <Modal
      open
      persistent
      dirty={draft || !!reason || !!password}
      title={q('localTitle')}
      subtitle={doc.code + ' · ' + doc.title}
      maxWidth="max-w-3xl"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <div className="space-y-4 text-[13px] text-ui-text">
        <Steps data={data} q={q} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={muted}>{q('localMode')}</span>
          <div className="flex flex-wrap gap-1">
            <Button variant="ghost" size="sm" onClick={copy}>
              <IconLink size={14} />
              {q('localLink')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => refresh(true)} disabled={!!busy}>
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
        {(unavailable || error) && (
          <p
            role="alert"
            className="rounded-lg border border-ui-err/40 bg-ui-err-bg p-2 text-ui-err"
          >
            {q(unavailable ? 'localStale' : error)}
          </p>
        )}
        {data.visible && <Progress data={data} q={q} />}
        {rights.canManage && data.stage !== 'draft' && (
          <Button size="sm" aria-expanded={edit} disabled={disabled} onClick={() => setEdit(!edit)}>
            {q(edit ? 'localCancel' : 'localRoster')}
          </Button>
        )}
        {editing && rights.canManage && (
          <p role="status" className={muted}>
            {q('finish')}
          </p>
        )}
        {rights.canManage && (edit || canSelect) && (
          <Roster
            key={mode + ':' + data.revision}
            {...{ data, q, mode, run }}
            disabled={disabled || editing}
          />
        )}
        {rights.canApprove && (
          <section className={card + ' space-y-2'}>
            <strong>
              {q('localApproval')} · {doc.code} · {data.versionLabel}
            </strong>
            {data.requiresSignature && (
              <label className="block">
                {q('password')}
                <input
                  type="password"
                  autoComplete="current-password"
                  className={field}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}
            <Button
              variant="primary"
              disabled={disabled || (data.requiresSignature && !password)}
              onClick={() => run('approve', { password })}
            >
              {q('localApprove')}
            </Button>
          </section>
        )}
        {data.stage === 'approved' && (
          <strong className="block text-ui-ok">
            {q('approved')} · {data.versionLabel}
          </strong>
        )}
        {rights.canPublish && (
          <section className={card + ' space-y-2'}>
            <p>{q('localDestination')}</p>
            <Button variant="primary" disabled={disabled} onClick={() => run('publish')}>
              {q('localLibrary')}
            </Button>
          </section>
        )}
        {data.stage === 'published' && (
          <p role="status">
            {q('localSaved')} · {versionNumber(data.versionLabel)}
          </p>
        )}
        {rights.canRevise && <section className={card}><p className={muted}>{q('localReviseHint')}</p><Button className="mt-2" variant="primary" disabled={disabled} onClick={async()=>{if(await run('revise'))close()}}><IconEdit size={14}/>{q('localRevise')}</Button></section>}
        {rights.canReturn && (
          <details>
            <summary className="ui-focus cursor-pointer font-semibold">
              {q(data.stage === 'control' ? 'localBack' : 'localCheckBack')}
            </summary>
            <textarea
              className={field + ' mb-2'}
              maxLength={1000}
              aria-label={q('localReason')}
              placeholder={q('localReason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              disabled={disabled || !reason.trim()}
              onClick={() => run('return', { note: reason })}
            >
              {q(data.stage === 'control' ? 'localBack' : 'localCheckBack')}
            </Button>
          </details>
        )}
        {data.visible && data.stage !== 'draft' && (
          <ReviewComments onDraft={setDraft} {...{ workflow, q, nodes, selectedId }} />
        )}
        {rights.canFinish && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ui-line pt-3">
            <p className={muted}>{q('localFinishHint')}</p>
            <Button
              variant="primary"
              disabled={disabled || draft}
              onClick={() => run('finish', { answer: hasNote ? 'commented' : 'none' })}
            >
              {q(hasNote ? 'localOpinions' : 'localNoOpinion')}
            </Button>
          </div>
        )}
        {data.history.length > 0 && (
          <details>
            <summary className="ui-focus cursor-pointer font-semibold">
              <IconHistory size={15} className="mr-1 inline" /> {q('localHistory')} (
              {data.history.length})
            </summary>
            <ol className="mt-2 divide-y divide-ui-line">
              {data.history
                .slice()
                .reverse()
                .map((e, i) => (
                  <li className="py-2" key={i}>
                    <p>
                      {e.name} · {q(historyLabel[e.action])}{' '}
                      <time className={muted}>{formatDateTime(e.at)}</time>
                    </p>
                    {e.note && (
                      <p className="whitespace-pre-wrap break-words text-ui-text-2">{e.note}</p>
                    )}
                  </li>
                ))}
            </ol>
          </details>
        )}
      </div>
    </Modal>
  )
}

export function PreviewWorkflow({stage, q, doc, onExit}) {
  const [open, setOpen] = useState(false)
  const { t } = useLang()
  const step = ({review_comments:'review',reviewed:'control',checked:'approval'})[stage] || stage
  return <><Button size="sm" variant="secondary" aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}><IconHistory size={14}/>{q('previewDetails')}</Button>
  {open && <Modal open title={q('localTitle')} subtitle={doc.code+' · '+doc.title} onClose={()=>setOpen(false)}>
    <div className="space-y-4"><Steps data={{stage:step}} q={q}/><p className="font-semibold">{stageText(stage,t)}</p><p className={muted}>{q('previewExplanation')}</p>
    <div className="flex justify-end gap-2"><Button onClick={()=>setOpen(false)}>{t('view.close')}</Button><Button onClick={onExit}>{q('previewExit')}</Button></div></div>
  </Modal>}</>
}

export default function LocalReviewPanel(props) {
  const { workflow, q } = props
  const [opened, setOpened] = useState(false)
  const { data } = workflow
  const next = choice(data.rights)
  if (!data.visible) return null
  return (
    <>
      <Button
        size="sm"
        variant={next ? 'primary' : 'secondary'}
        data-gate-free=""
        aria-haspopup="dialog"
        aria-expanded={opened}
        data-testid="local-review-open"
        onClick={() => {
          setOpened(true)
          void workflow.refresh(true)
        }}
      >
        {next === 'revise' ? <IconEdit size={14}/> : next ? <IconSend size={14} /> : <IconComment size={14} />}
        {q(actionLabel[next] || (data.stage === 'published' ? 'localSaved' : data.stage))}
        {!next && data.open > 0 && (
          <span className="rounded-full bg-ui-accent-soft px-1.5 text-ui-accent-soft-fg">
            {data.open}
          </span>
        )}
      </Button>
      {opened && <LocalBody {...props} close={() => setOpened(false)} />}
    </>
  )
}
