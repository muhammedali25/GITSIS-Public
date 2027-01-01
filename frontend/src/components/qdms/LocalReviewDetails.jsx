import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { formatDateTime } from '../../utils/format.js'
import { versionNumber } from '../../utils/docRevision.js'
import BlLink, { baselinesHref } from '../baselines/BlLink.jsx'
import { IconComment, IconEdit, IconHistory, IconUsers } from '../common/Icons.jsx'
import { Button } from '../ui/index.js'
import { SecretInput } from '../ui/Field.jsx'
import { field } from './Participants.jsx'
import ReturnPreview from './ReturnPreview.jsx'
import {
  actionLabel,
  blockerText,
  card,
  disabledReason,
  hasOwnOpenComment,
  isRound,
  muted,
  nameOf,
  namesOf,
  transition,
} from './localReview.js'
import WorkflowHandoff from './WorkflowHandoff.jsx'

/**
 * Panelin altında hep görünen tek düğme. Kapalıysa nedeni yanında yazar. Altlık henüz çizilmediyse
 * düğme yerinde durur. Portal formun dışına taştığı için `disabled` değerini kendi taşır.
 */
export function PrimaryAction({ slot, reason, children }) {
  const content = (
    <>
      {reason && (
        <p className={muted + ' min-w-0 flex-1 text-right'} data-testid="local-action-reason">
          {reason}
        </p>
      )}
      {children}
    </>
  )
  if (slot) return createPortal(content, slot)
  return <div className="flex flex-wrap items-center justify-end gap-3">{content}</div>
}

export function Counters({ status, q, jump, compact = false }) {
  const { active, pending, open, changeCount } = status
  const total = active.length
  const known = typeof changeCount === 'number'
  // Sıfır olan sayaç yazılmaz. Simge her zaman sözcükle birlikte durur.
  const counts = [
    // Pencerede kişi sayısı hemen alttaki listenin başlığında yazar.
    compact &&
      total > 0 && [
        'people',
        total - pending.length + '/' + total,
        q('localPeopleShort'),
        IconUsers,
      ],
    open > 0 && ['comments', open, q('localOpenCount'), IconComment],
    changeCount !== 0 && [
      'changes',
      known ? changeCount : '',
      known ? q('localChangeCount').replace('{n}', '').trim() : q('localChanges'),
      IconEdit,
    ],
  ].filter(Boolean)
  const buttons = counts.length > 0 && (
    <div className="inline-flex max-w-full flex-wrap items-center gap-1 text-xs tabular-nums">
      {counts.map(([id, count, text, Icon]) => (
        <button
          key={id}
          type="button"
          aria-haspopup={compact ? 'dialog' : undefined}
          className={
            'ui-focus inline-flex items-center gap-1 rounded-md bg-ui-surface-2 px-2 py-1 text-ui-text-2 hover:bg-ui-surface-3' +
            (compact ? ` gx-counter-${id}` : '') +
            (compact && id === 'people' ? ' max-sm:hidden' : '')
          }
          onClick={() => jump(id)}
        >
          {compact && <Icon size={14} aria-hidden="true" className="gx-counter-icon" />}
          {count !== '' && <strong className="text-ui-text">{count}</strong>} <span>{text}</span>
        </button>
      ))}
    </div>
  )
  if (compact) return buttons || null
  return (
    <>
      <WorkflowHandoff q={q} pending={pending} onlyMoving />
      {buttons}
    </>
  )
}

const linkClass =
  'ui-focus max-w-full whitespace-normal break-words rounded text-left font-semibold underline underline-offset-2 [overflow-wrap:anywhere]'

export function Blockers({ data, status, q, jump, onOpenBlocker, office, onSave, disabled }) {
  const { blockers, pending, open } = status
  // Üstteki cümle süreyi ve düzeltmeyi zaten söyler, aynı bilgi ikinci kez yazılmaz.
  const said = new Set()
  if (isRound(data.stage)) {
    said.add('REVIEW_RETURN_REQUIRED')
    if (pending.length || data.returned) said.add('REVIEW_EXPIRED')
  }
  const codes = [...blockers].filter((code) => !said.has(code))
  // Tek eksik varsa üstteki cümle yeter. Birden çoksa hepsi sayılır.
  const waiting =
    data.rights.canManage && !data.returned && !!pending.length && (!!open || !!codes.length)
  if (!codes.length && !waiting) return null
  const links = {
    REVIEW_EXPIRED: data.rights.canExtend && ['localExtend', () => jump('extend')],
    CONTROL_RETURN_REQUIRED: data.rights.canReturn && ['localReturnReason', () => jump('return')],
    EDITOR_ACTIVE: onSave && ['officeSave', onSave],
    PENDING_CHANGES: onOpenBlocker && [
      'localPendingChanges',
      () => onOpenBlocker('PENDING_CHANGES'),
    ],
    QUALITY_REQUIRED: onOpenBlocker && ['localQuality', () => onOpenBlocker('QUALITY_REQUIRED')],
  }
  return (
    <section className="space-y-1 rounded-lg bg-ui-warn-bg p-3 text-xs leading-5 text-ui-warn">
      <h3 className="font-semibold">
        {q(data.rights.canManage ? 'localBarriers' : 'localBlocked')}
      </h3>
      {waiting && (
        <div className="flex flex-wrap gap-x-4">
          <button type="button" className={linkClass} onClick={() => jump('people')}>
            {q('localWaitCount').replace('{n}', pending.length)}
          </button>
          {!!open && (
            <button type="button" className={linkClass} onClick={() => jump('comments')}>
              {q('localOpenFirst').replace('{n}', open)}
            </button>
          )}
        </div>
      )}
      {codes.map((code) => (
        <div key={code} className="flex flex-wrap items-baseline gap-x-2">
          <span className="min-w-0">{blockerText(code, q, office)}</span>
          {links[code] && (
            <button
              type="button"
              className={linkClass}
              disabled={code === 'EDITOR_ACTIVE' && disabled}
              onClick={links[code][1]}
            >
              {q(links[code][0])}
            </button>
          )}
        </div>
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

export function Extension({ data, q, run, disabled, primary, slot, reason }) {
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const valid = () => validDeadline(value, data.deadlineAt)
  const button = (
    <Button
      variant={primary ? 'primary' : 'secondary'}
      disabled={disabled || !valid()}
      onClick={async () => {
        if (
          valid() &&
          (await run('extend', {
            deadlineAt: new Date(value).toISOString(),
            ...(note.trim() && { note: note.trim() }),
          }))
        ) {
          setValue('')
          setNote('')
        }
      }}
    >
      {q('localExtend')}
    </Button>
  )
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Deadline {...{ q, value }} current={data.deadlineAt} extension onChange={setValue} />
      <label className="block min-w-0 flex-1 basis-52 font-semibold">
        {q('localExtensionReason')}
        <input
          className={field}
          maxLength={1000}
          disabled={disabled}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {primary ? (
        <PrimaryAction slot={slot} reason={reason || (!value && q('localDeadlineFirst'))}>
          {button}
        </PrimaryAction>
      ) : (
        button
      )}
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
          {code || q('localText')} · {q(changeLabel[kind] || 'localChanged')}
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
  requestTime: 'localRequestTime',
  acceptTime: 'time_accepted',
  declineTime: 'time_declined',
  reportFix: 'localCheckPending',
  rejectFix: 'localFixRejected',
  delegateCheck: 'localDelegate',
  review: 'localStart',
  participants: 'localParticipantEdit',
  finish: 'localFinish',
  comment: 'comment',
  editComment: 'localCommentEdited',
  reply: 'localReplyEvent',
  resolve: 'localClosed',
  reopen: 'localReopen',
  resubmit: 'localResubmitted',
  withdraw: 'localWithdrawn',
  return: 'localReturned',
  approve: 'approved',
  publish: 'localSaved',
}
const responseLabel = ({ verdict, answer }) =>
  verdict === 'ok'
    ? 'localVerdictOk'
    : verdict === 'changes'
      ? 'localVerdictChanges'
      : answer === 'none'
        ? 'localNone'
        : 'localDone'
export function eventLabel(event, q) {
  if (event.action === 'comment' && event.parentId) return q('localReplyEvent')
  if (event.action === 'finish' && (event.answer || event.verdict)) return q(responseLabel(event))
  return q(historyLabel[event.action] || event.action)
}

/** Yanıt bekleyenler, verilen görüşler ve geciken kişiler. */
export function Progress({ data, q, status }) {
  const { active, stale, pending, closed } = status
  const done = active.length - pending.length
  if (!active.length) return null
  // Düzeltme beklenirken sıra sahiptedir, katılımcı gecikmiş sayılmaz.
  const late = closed && !data.returned
  return (
    <section className={card + ' space-y-2'}>
      <h3 className="flex flex-wrap justify-between gap-1 font-semibold">
        {q(data.stage === 'review' ? 'reviewers' : 'localCheck')}
        <span className="tabular-nums">
          {done}/{active.length} {q('localPeopleCount')}
        </span>
      </h3>
      <progress
        value={done}
        max={active.length}
        aria-label={q('localPeopleCount')}
        className="ot-cubuk block h-1.5 w-full accent-ui-accent"
      />
      <div className="max-h-52 divide-y divide-ui-line overflow-y-auto">
        {[...pending, ...active.filter((id) => !pending.includes(id))].map((id) => {
          const response = data.done[id]
          const notes = data.comments.filter((c) => c.round === data.round && c.userId === id)
          const overdue = late && pending.includes(id)
          const warn = overdue || stale.has(id) || response?.verdict === 'changes'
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
                  (warn ? 'text-ui-warn' : response ? 'text-ui-ok' : 'text-ui-text-2')
                }
              >
                {q(
                  overdue
                    ? 'localLate'
                    : stale.has(id)
                      ? 'localRecheckPending'
                      : !response
                        ? data.returned
                          ? 'localAfterResubmit'
                          : 'localPending'
                        : responseLabel(response),
                )}
              </span>
              {response && <time className={muted}>{formatDateTime(response.at)}</time>}
            </div>
          )
        })}
      </div>
      {data.rights.canManage && data.open > 0 && <p className={muted}>{q('localChange')}</p>}
    </section>
  )
}

export function History({ data, q, locate, onOpenHistory }) {
  const [stage, setStage] = useState('')
  const events = data.history.slice().reverse()
  const stages = [...new Set(events.flatMap((e) => [e.stage, transition(e)]).filter(Boolean))]
  return (
    <details>
      <summary className="ui-focus cursor-pointer font-semibold">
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
      {onOpenHistory && (
        <Button size="sm" variant="ghost" className="mt-2" onClick={onOpenHistory}>
          {q('localFullHistory')}
        </Button>
      )}
      <ol className="mt-2 divide-y divide-ui-line">
        {events
          .filter((e) => !stage || stage === e.stage || stage === transition(e))
          .map((e, i) => {
            const to = transition(e)
            const target = e.nodeId && locate?.(e.nodeId)
            const people = [
              ['reviewers', e.reviewerIds],
              ['localCheck', e.controllerIds],
              ['localApprover', [e.approverId]],
            ]
              .map(([key, ids]) => [q(key), namesOf(data, ids || [], q)])
              .filter(([, names]) => names)
            return (
              <li className="space-y-1 py-2" key={e.eventId || e.id || i}>
                <p className={muted}>
                  {[e.stage && q(e.stage), to && q(to)].filter(Boolean).join(' → ')}
                  {e.round > 0 && ' · ' + q('localRoundNo').replace('{n}', e.round)}
                  {e.versionLabel && ' · ' + q('version') + ' ' + versionNumber(e.versionLabel)}
                </p>
                <p>
                  {e.name} · <strong>{eventLabel(e, q)}</strong>{' '}
                  {e.action === 'recheck' && (e.answer || e.verdict) && q(responseLabel(e)) + ' · '}
                  <time className={muted} dateTime={e.at}>
                    {formatDateTime(e.at)}
                  </time>
                </p>
                {e.deadlineAt && (
                  <p>
                    {q('deadline')} · {formatDateTime(e.deadlineAt)}
                  </p>
                )}
                {people.map(([role, names]) => (
                  <p key={role} className={muted}>
                    {role} · {names}
                  </p>
                ))}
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

/** Karar ve görüş için alt alta iki seçenek. */
function Choice({ legend, name, options, value, onChange, disabled }) {
  return (
    <fieldset className="min-w-0 space-y-1" disabled={disabled}>
      <legend className="font-semibold">{legend}</legend>
      {options.map(([id, text]) => (
        <label
          key={id}
          className={
            'flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 ' +
            (value === id ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-line')
          }
        >
          <input
            type="radio"
            name={name}
            value={id}
            className="ui-focus accent-ui-accent"
            checked={value === id}
            onChange={() => onChange(id)}
          />
          {text}
        </label>
      ))}
    </fieldset>
  )
}

export function ReasonField({ label, value, onChange, required = true, testId }) {
  return (
    <label className="block font-semibold">
      {label}
      <textarea
        data-testid={testId}
        className={field}
        rows={3}
        maxLength={1000}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

/** Onaylayanın kararı: onayla veya düzeltme iste. */
export function Decision({
  workflow,
  data,
  status,
  doc,
  q,
  run,
  disabled,
  changed,
  draft,
  slot,
  reason,
  setReason,
  office,
  documentLabel,
}) {
  const [choice, setChoice] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [password, setPassword] = useState('')
  const passwordId = useId()
  const owner = data.members.find((m) => m.id === doc.ownerId)?.name || doc.ownerName
  const back = choice === 'return'
  const choose = (value) => {
    setChoice(value)
    setPassword('')
    setConfirmed(false)
    if (value !== 'return') setReason('')
  }
  const missing = !choice
    ? 'localChooseDecision'
    : back
      ? !reason.trim() && 'localReasonFirst'
      : !confirmed
        ? 'localConfirmFirst'
        : data.requiresSignature && !password && 'localPasswordFirst'
  // Düzeltme istemek, onayı durduran bir eksik varken de açıktır.
  const blocked = !back && (status.blocked || !status.version)
  const send = () => {
    if (back) return void run('return', { note: reason.trim() })
    setPassword('')
    setConfirmed(false)
    void run('approve', data.requiresSignature ? { password } : {})
  }
  return (
    <div className="space-y-2">
      <Choice
        legend={q('localDecision')}
        name="local-decision"
        value={choice}
        onChange={choose}
        disabled={disabled}
        options={[
          ['approve', q('localDecideApprove')],
          ['return', q('localDecideReturn')],
        ]}
      />
      {choice === 'approve' && (
        <fieldset className="min-w-0 space-y-2" disabled={disabled || blocked}>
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
            <div className="font-semibold">
              <label htmlFor={passwordId}>{q('password')}</label>
              <SecretInput
                id={passwordId}
                autoComplete="current-password"
                className={field}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          )}
        </fieldset>
      )}
      {back && (
        <div className="space-y-2">
          <ReasonField
            testId="local-return-reason"
            label={q('localWhatToFix')}
            value={reason}
            onChange={setReason}
          />
          <p className={muted}>{q('localReturnEveryone')}</p>
          <p className={muted}>
            {q('localReturnGoes').replace('{owner}', () => owner || q('localOwner'))}
          </p>
          <ReturnPreview
            {...{ data, doc, status, q }}
            userId={workflow.userId}
            reason={reason.trim()}
            disabled={disabled || draft}
          />
        </div>
      )}
      <PrimaryAction
        slot={slot}
        reason={disabledReason(
          { workflow, changed, draft, missing, status: back ? null : status, office },
          q,
        )}
      >
        <Button
          variant="primary"
          data-testid={back ? 'local-return-submit' : undefined}
          disabled={disabled || draft || blocked || !!missing}
          onClick={send}
        >
          {q(back ? 'localDecideReturn' : choice ? 'localDecideApprove' : 'localDecide')}
        </Button>
      </PrimaryAction>
    </div>
  )
}

/** Gözden geçiren ve kontrol edenin görüşü. Oy değildir, sahip yorumları çözünce süreç ilerler. */
export function Verdict({
  workflow,
  data,
  status,
  doc,
  q,
  run,
  disabled,
  changed,
  draft,
  slot,
  reason,
  setReason,
  answered,
  recheck,
}) {
  const [choice, setChoice] = useState('')
  const [back, setBack] = useState(false)
  const changes = choice === 'changes'
  const note = changes ? reason.trim() : ''
  const optional = hasOwnOpenComment(data, workflow.userId) && !back
  const missing = !choice
    ? 'localChooseVerdict'
    : changes && !note && !optional
      ? 'localReasonFirst'
      : null
  const send = () => {
    if (changes && back) return void run('return', { note })
    void run(recheck ? 'recheck' : 'finish', {
      ...(!recheck && { answer: answered || note ? 'commented' : 'none' }),
      verdict: choice,
      ...(note && { note }),
    })
  }
  return (
    <div className="space-y-2">
      <Choice
        legend={q('localVerdict')}
        name="local-verdict"
        value={choice}
        onChange={(value) => {
          setChoice(value)
          if (value !== 'changes') {
            setReason('')
            setBack(false)
          }
        }}
        disabled={disabled}
        options={[
          ['ok', q('localVerdictOk')],
          ['changes', q('localVerdictChanges')],
        ]}
      />
      {changes && (
        <ReasonField
          testId="local-return-reason"
          label={q(optional ? 'localNoteOptional' : 'localWhatToFix')}
          required={!optional}
          value={reason}
          onChange={setReason}
        />
      )}
      {changes && data.stage === 'control' && data.rights.canReturn && (
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="ui-focus mt-1 accent-ui-accent"
            checked={back}
            disabled={disabled}
            onChange={(e) => setBack(e.target.checked)}
          />
          {q('localBackToReview')}
        </label>
      )}
      {changes && back && (
        <ReturnPreview
          {...{ data, doc, status, q }}
          userId={workflow.userId}
          reason={note}
          disabled={disabled || draft}
        />
      )}
      <p className={muted}>{q(recheck ? 'localRecheckHint' : 'localFinishHint')}</p>
      <PrimaryAction slot={slot} reason={disabledReason({ workflow, changed, draft, missing }, q)}>
        <Button
          variant="primary"
          data-testid={back ? 'local-return-submit' : undefined}
          disabled={disabled || draft || !!missing}
          onClick={send}
        >
          {q('localSendVerdict')}
        </Button>
      </PrimaryAction>
    </div>
  )
}

/** Onaya gönderilen kopyanın kaydı. Karar ve yayımlama düğmesi buranın altındadır. */
export function FixedCopy({ data, status, doc, q, projectId, children }) {
  const { t } = useLang()
  const { version, signed } = status
  const record = data.approvalSummary
  const documentLabel = [doc.code || doc.title, version].filter(Boolean).join(' ')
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
            {q('localApprovalPending')}
          </p>
        )
      )}
      {children}
      {/* Yayımlandığı pencerenin başında yazar, burada yalnız o sürüme gidilir. */}
      {data.stage === 'published' && data.baselineId && projectId && (
        <p>
          <BlLink
            newTab={false}
            className="font-sans"
            to={baselinesHref(projectId, doc.id, { baselineId: data.baselineId, tab: 'detail' })}
          >
            {t('spec.effective.open')}
          </BlLink>
        </p>
      )}
    </section>
  )
}
