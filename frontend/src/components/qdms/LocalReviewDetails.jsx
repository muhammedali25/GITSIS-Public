import { useState } from 'react'
import { formatDateTime } from '../../utils/format.js'
import { versionNumber } from '../../utils/docRevision.js'
import { IconComment, IconEdit, IconHistory, IconUsers } from '../common/Icons.jsx'
import { Button } from '../ui/index.js'
import { field } from './Participants.jsx'
import { actionLabel, card, muted, nameOf, transition } from './localReview.js'
import WorkflowHandoff from './WorkflowHandoff.jsx'

export function Counters({ status, q, jump, compact = false }) {
  const { active, pending, open, changeCount } = status
  const total = active.length
  const counts = [
    total > 0 && ['people', total - pending.length + '/' + total, 'localPeopleCount', IconUsers],
    ['comments', open, 'localOpenCount', IconComment],
    ['changes', changeCount, 'localChanges', IconEdit],
  ].filter(Boolean)
  const buttons = (
    <div className="inline-flex max-w-full flex-wrap items-center gap-1 text-xs tabular-nums">
      {counts.map(([id, count, key, Icon]) => (
        <button
          key={id}
          type="button"
          title={compact ? q(key) : undefined}
          aria-haspopup={compact ? 'dialog' : undefined}
          className="ui-focus inline-flex items-center gap-1 rounded-md bg-ui-surface-2 px-2 py-1 text-ui-text-2 hover:bg-ui-surface-3"
          onClick={() => jump(id)}
        >
          {compact && <Icon size={14} aria-hidden="true" className="gx-counter-icon" />}
          <strong className="text-ui-text">{count}</strong>{' '}
          <span className={compact ? 'gx-counter-label' : undefined}>{q(key)}</span>
        </button>
      ))}
    </div>
  )
  if (compact) return buttons
  return (
    <>
      <WorkflowHandoff q={q} pending={pending} />
      {buttons}
    </>
  )
}

const blockerLabel = {
  REVIEW_EXPIRED: 'localExpired',
  REVIEW_RETURN_REQUIRED: 'localReturnRequired',
  CONTROL_RETURN_REQUIRED: 'localControlReturnRequired',
  EDITOR_ACTIVE: 'localEditorActive',
  QUALITY_REQUIRED: 'quality',
  APPROVER_MINIMUM: 'localMinimum',
  HIDDEN_CONTENT: 'accessMissing',
  PENDING_CHANGES: 'changes',
}

export function Blockers({ data, status, q, jump, onOpenBlocker }) {
  const { blockers, pending, open, next } = status
  const waiting = data.rights.canManage && (pending.length || open)
  if (!blockers.size && !waiting) return null
  const links = {
    REVIEW_EXPIRED: data.rights.canExtend && ['deadline', () => jump('extend')],
    REVIEW_RETURN_REQUIRED: data.rights.canReturn && ['localReturnReason', () => jump('return')],
    CONTROL_RETURN_REQUIRED: data.rights.canReturn && ['localReturnReason', () => jump('return')],
    PENDING_CHANGES: onOpenBlocker && [
      'localPendingChanges',
      () => onOpenBlocker('PENDING_CHANGES'),
    ],
    QUALITY_REQUIRED: onOpenBlocker && ['localQuality', () => onOpenBlocker('QUALITY_REQUIRED')],
  }
  const advance = data.stage === 'review' ? 'control' : data.stage === 'control' ? 'submit' : next
  const linkClass = 'ui-focus rounded text-left font-semibold underline underline-offset-2'
  return (
    <section className="space-y-1 rounded-lg bg-ui-warn-bg p-3 text-xs leading-5 text-ui-warn">
      <h3 className="font-semibold">
        {q('localBarriers')}
        {data.rights.canManage && advance && ' · ' + q(actionLabel[advance])}
      </h3>
      {!!waiting && (
        <div className="flex flex-wrap gap-x-4">
          {!!pending.length && (
            <button type="button" className={linkClass} onClick={() => jump('people')}>
              {q('localPending')} · {pending.length}
            </button>
          )}
          {!!open && (
            <button type="button" className={linkClass} onClick={() => jump('comments')}>
              {q('localOpenCount')} · {open}
            </button>
          )}
        </div>
      )}
      {[...blockers].map((code) => (
        <p key={code}>
          {q(blockerLabel[code] || 'baselineBlocked')}{' '}
          {links[code] && (
            <button type="button" className={linkClass} onClick={links[code][1]}>
              {q(links[code][0])}
            </button>
          )}
        </p>
      ))}
    </section>
  )
}

export function Deadline({ q, value, onChange, current, extension = false }) {
  return (
    <label className="block min-w-0 font-semibold">
      {q(extension ? 'localNewDeadline' : 'localOptionalDeadline')}
      <input
        type="datetime-local"
        className={field + ' min-w-0 max-w-full'}
        required={extension}
        value={value}
        aria-invalid={!!value && !validDeadline(value, current)}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && !validDeadline(value, current) && (
        <span role="alert" className="text-xs font-normal text-ui-err">
          {q('localDeadlineError')}
        </span>
      )}
    </label>
  )
}

export function validDeadline(value, current) {
  return Date.parse(value) > Math.max(Date.now(), Date.parse(current) || 0)
}

export function Extension({ data, q, run, disabled, primary }) {
  const [value, setValue] = useState('')
  const valid = () => validDeadline(value, data.deadlineAt)
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Deadline {...{ q, value }} current={data.deadlineAt} extension onChange={setValue} />
      <Button
        variant={primary ? 'primary' : 'secondary'}
        disabled={disabled || !valid()}
        onClick={async () => {
          if (valid() && (await run('extend', { deadlineAt: new Date(value).toISOString() })))
            setValue('')
        }}
      >
        {q('localExtend')}
      </Button>
    </div>
  )
}

const changeLabel = { added: 'localAdded', removed: 'localRemoved', changed: 'localChanged' }
export function Change({ change, q, locate }) {
  const { id, code, kind, before, after } = change
  const text = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
  const target = kind !== 'removed' && locate?.(id)
  const missing =
    (kind !== 'added' && !text(before)) ||
    (kind !== 'removed' && !text(after)) ||
    (kind === 'changed' && before === after)
  return (
    <div className="space-y-1 py-2 text-xs [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <strong>
          {code || q('localGeneral')} · {q(changeLabel[kind] || 'localChanged')}
        </strong>
        {target && (
          <Button size="sm" variant="ghost" onClick={target}>
            {q('localLocate')}
          </Button>
        )}
      </div>
      <dl className="grid gap-1 sm:grid-cols-2">
        {[
          [before, 'localBefore'],
          [after, 'localAfter'],
        ].map(
          ([value, key]) =>
            text(value) && (
              <div key={key} className="min-w-0 rounded-md bg-ui-surface-2 p-2">
                <dt className="font-semibold text-ui-text-2">{q(key)}</dt>
                <dd className="whitespace-pre-wrap">{text(value)}</dd>
              </div>
            ),
        )}
      </dl>
      {missing && <p className={muted}>{q('localFullCopy')}</p>}
    </div>
  )
}

const historyLabel = {
  ...actionLabel,
  shareChanges: 'localShared',
  recheck: 'localRechecked',
  extend: 'localExtended',
  review: 'localStart',
  participants: 'localParticipantEdit',
  finish: 'localFinish',
  comment: 'comment',
  reply: 'localReplyEvent',
  resolve: 'localClosed',
  reopen: 'localReopen',
  approve: 'approved',
  publish: 'localSaved',
}
export function eventLabel(event, q) {
  if (event.action === 'return')
    return q(event.stage === 'control' ? 'localReturnReview' : 'localReturnControl')
  if (event.action === 'comment' && event.parentId) return q('localReplyEvent')
  if (event.action === 'finish' && event.answer)
    return q(event.answer === 'none' ? 'localNone' : 'localDone')
  return q(historyLabel[event.action] || event.action)
}

export function History({ data, q, locate }) {
  const [stage, setStage] = useState('')
  const events = data.history.slice().reverse()
  const stages = [...new Set(events.flatMap((e) => [e.stage, transition(e)]).filter(Boolean))]
  return (
    <details>
      <summary className="ui-focus cursor-pointer font-semibold capitalize">
        <IconHistory size={15} className="mr-1 inline" /> {q('localHistory')} ({events.length})
      </summary>
      {!!stages.length && (
        <select
          className={field}
          aria-label={q('localHistory')}
          value={stage}
          onChange={(e) => setStage(e.target.value)}
        >
          <option value="">{q('localAll')}</option>
          {stages.map((s) => (
            <option key={s} value={s}>
              {q(s)}
            </option>
          ))}
        </select>
      )}
      <ol className="mt-2 divide-y divide-ui-line">
        {events
          .filter((e) => !stage || stage === e.stage || stage === transition(e))
          .map((e, i) => {
            const to = transition(e)
            const target = e.nodeId && locate?.(e.nodeId)
            return (
              <li className="space-y-1 py-2" key={e.eventId || e.id || i}>
                <p className={muted}>
                  {[e.stage && q(e.stage), to && q(to)].filter(Boolean).join(' → ')}
                  {e.round > 0 && ' · ' + q('localRound') + ' ' + e.round}
                  {e.versionLabel && ' · ' + q('version') + ' ' + versionNumber(e.versionLabel)}
                </p>
                <p>
                  {e.name} · <strong>{eventLabel(e, q)}</strong>{' '}
                  {e.action === 'recheck' &&
                    e.answer &&
                    q(e.answer === 'none' ? 'localNone' : 'localDone') + ' · '}
                  <time className={muted} dateTime={e.at}>
                    {formatDateTime(e.at)}
                  </time>
                </p>
                {e.deadlineAt && (
                  <p>
                    {q('deadline')} · {formatDateTime(e.deadlineAt)}
                  </p>
                )}
                {e.note && <p className="whitespace-pre-wrap text-ui-text-2">{e.note}</p>}
                {target && (
                  <Button size="sm" onClick={target}>
                    {q('localLocate')}
                  </Button>
                )}
              </li>
            )
          })}
      </ol>
    </details>
  )
}

export function FixedCopy({ data, status, doc, q, run, disabled }) {
  const [confirmed, setConfirmed] = useState(false)
  const [password, setPassword] = useState('')
  const { next, version, signed, blocked } = status
  const record = data.approvalSummary
  const documentLabel = [doc.code || doc.title, version].filter(Boolean).join(' ')
  const approve = () => {
    setPassword('')
    setConfirmed(false)
    void run('approve', data.requiresSignature ? { password } : {})
  }
  return (
    <section className={card + ' space-y-2'} aria-label={q('localFixed')}>
      <h3 className="font-semibold">
        {q('localFixed')} · {documentLabel}
      </h3>
      {signed ? (
        <p className="text-ui-ok">
          {q('localRecord')} · {record.approverName || nameOf(data, data.approverId, q)} ·{' '}
          <time dateTime={record.approvedAt}>{formatDateTime(record.approvedAt)}</time>
        </p>
      ) : (
        data.stage === 'approval' &&
        data.approverId && (
          <p>
            {q('localApprover')} · {record?.approverName || nameOf(data, data.approverId, q)} ·{' '}
            {q('localPending')}
          </p>
        )
      )}
      {next === 'approve' && (
        <fieldset className="min-w-0 space-y-2" disabled={disabled || blocked || !version}>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="ui-focus mt-1 accent-ui-accent"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {q('localConfirm').replace('{document}', () => documentLabel)}
          </label>
          {data.requiresSignature && (
            <label className="block font-semibold">
              <span className="capitalize">{q('password')}</span>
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
            className="capitalize"
            disabled={!confirmed || (data.requiresSignature && !password)}
            onClick={approve}
          >
            {q('localApprove')}
          </Button>
        </fieldset>
      )}
      {next === 'publish' && (
        <>
          <p className={muted}>{q('localDestination')}</p>
          <Button
            variant="primary"
            className="max-w-full capitalize"
            disabled={disabled || blocked}
            onClick={() => run('publish')}
          >
            {q('localLibrary')}
          </Button>
        </>
      )}
      {data.stage === 'published' && (
        <p role="status">
          {q('localSaved')}
          {data.baselineId && ' · ' + q('localReceipt') + ' ' + data.baselineId}
        </p>
      )}
    </section>
  )
}
