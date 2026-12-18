import { useState } from 'react'
import { Button } from '../ui/index.js'

export const field =
  'ui-focus mt-1 block min-h-9 w-full rounded-md border border-ui-field bg-ui-surface px-2 py-1 text-[13px] font-normal text-ui-text disabled:opacity-70'

const memberName = (m) =>
  [m.name, m.username && '@' + m.username].filter(Boolean).join(' · ') || m.id
const labels = {
  reviewerIds: 'reviewers',
  controllerIds: 'controllers',
  approverId: 'approver',
  publisherId: 'publisher',
}

export function MemberList({ label, members, ids, onChange, q, single = false }) {
  const [search, setSearch] = useState('')
  const shown = members.filter((m) =>
    memberName(m).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )
  return (
    <fieldset className="min-w-0">
      <legend className="font-semibold">
        {label} ({ids.length}
        {single ? '/1' : ''})
        {single && (
          <span className="ml-2 text-xs font-normal text-ui-text-3">{q('singleChoice')}</span>
        )}
      </legend>
      {members.length > 8 && (
        <input
          type="search"
          className={field}
          aria-label={label + ' · ' + q('filter')}
          placeholder={q('filter')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      <div className="mt-1 max-h-40 overflow-y-auto rounded-md border border-ui-line p-1">
        {shown.map((m) => (
          <label
            key={m.id}
            className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 ${ids.includes(m.id) ? 'bg-ui-accent-soft text-ui-accent-soft-fg' : 'hover:bg-ui-surface-2'}`}
          >
            <input
              type="checkbox"
              className="ui-focus accent-ui-accent"
              checked={ids.includes(m.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? single
                      ? [m.id]
                      : [...ids, m.id]
                    : ids.filter((id) => id !== m.id),
                )
              }
            />
            <span className="break-words [overflow-wrap:anywhere]">{memberName(m)}</span>
          </label>
        ))}
        {!shown.length && <p className="p-2 text-ui-text-3">{q('none')}</p>}
      </div>
    </fieldset>
  )
}

export default function Participants({ data, policy, q, run, disabled, draft, setDraft }) {
  const { members = [], reviewerIds = [], controllerIds = [], approverId, publisherId } = data
  const saved = { reviewerIds, controllerIds, approverId, publisherId }
  const values = draft?.values || saved
  const stale = Boolean(
    draft &&
    (draft.base !== JSON.stringify(saved) ||
      (policy.fixed && (values.approverId !== approverId || values.publisherId !== publisherId))),
  )
  const update = (key, value) =>
    setDraft({
      base: draft?.base || JSON.stringify(saved),
      values: { ...values, [key]: value },
    })
  const names = new Map(members.map((m) => [m.id, m.name || m.username]))
  const name = (id) => names.get(id) || id
  const publishers = members.filter((m) => m.canPublish === true)
  const reviewers = members.filter((m) => m.canReview !== false)
  const approvers = members.filter((m) => m.canApprove !== false)
  const invalidLists = ['reviewerIds', 'controllerIds'].some(
    (key) =>
      values[key].length > 200 || values[key].some((id) => !reviewers.some((m) => m.id === id)),
  )
  const incompatible =
    invalidLists ||
    !reviewers.length ||
    !approvers.length ||
    !publishers.length ||
    (values.approverId && !approvers.some((m) => m.id === values.approverId)) ||
    (values.publisherId && !publishers.some((m) => m.id === values.publisherId))
  const complete =
    data.ready &&
    !incompatible &&
    values.reviewerIds.length &&
    values.controllerIds.length &&
    values.approverId &&
    values.publisherId
  const editable = policy.manage && data.enabled === true && data.ready === true
  const summary = (key) => (
    <div key={key} className="min-w-0 break-words">
      <dt className="font-semibold">{q(labels[key])}</dt>
      <dd className="mt-1 text-ui-text-2">
        {[saved[key]].flat().filter(Boolean).map(name).join(', ') || '—'}
      </dd>
    </div>
  )
  return (
    <details open={!data.managed || undefined} className="rounded-lg border border-ui-line">
      <summary className="ui-focus cursor-pointer rounded-lg bg-ui-surface-2 px-3 py-2 font-semibold">
        {q('participants')} · {reviewerIds.length} / {controllerIds.length}
      </summary>
      {!editable ? (
        <dl className="grid gap-3 p-3 sm:grid-cols-2">{Object.keys(labels).map(summary)}</dl>
      ) : (
        <form
          className="space-y-3 p-3"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!complete || disabled || stale) return
            if (await run('participants', values)) setDraft(null)
          }}
        >
          <fieldset disabled={disabled || stale} className="grid min-w-0 gap-3 sm:grid-cols-2">
            {['reviewerIds', 'controllerIds'].map((key) => (
              <MemberList
                key={key}
                label={q(labels[key])}
                members={reviewers}
                ids={values[key]}
                onChange={(ids) => update(key, ids)}
                q={q}
              />
            ))}
            {policy.fixed ? (
              <dl className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
                {summary('approverId')}
                {summary('publisherId')}
              </dl>
            ) : (
              ['approverId', 'publisherId'].map((key) => {
                const options = key === 'publisherId' ? publishers : approvers
                if (key === 'approverId')
                  return (
                    <MemberList
                      key={key}
                      single
                      label={q(labels[key])}
                      members={options}
                      ids={values[key] ? [values[key]] : []}
                      onChange={([id]) => update(key, id || '')}
                      q={q}
                    />
                  )
                return (
                  <label key={key} className="min-w-0 font-semibold">
                    {q(labels[key])}
                    <select
                      required
                      className={field}
                      value={options.some((m) => m.id === values[key]) ? values[key] : ''}
                      onChange={(e) => update(key, e.target.value)}
                    >
                      <option value="">{q(options.length ? 'select' : 'none')}</option>
                      {options.map((m) => (
                        <option key={m.id} value={m.id}>
                          {memberName(m)}
                        </option>
                      ))}
                    </select>
                  </label>
                )
              })
            )}
          </fieldset>
          <p className="text-xs text-ui-text-2">{q(policy.fixed ? 'fixed' : 'eligible')}</p>
          {incompatible && (
            <p role="alert" className="rounded-md bg-ui-warn-bg p-2">
              {q('incompatible')}
            </p>
          )}
          {invalidLists && (
            <Button
              disabled={disabled}
              onClick={() =>
                setDraft({
                  base: draft?.base || JSON.stringify(saved),
                  values: { ...values, reviewerIds: [], controllerIds: [] },
                })
              }
            >
              {q('resetLists')}
            </Button>
          )}
          {stale ? (
            <div role="alert" className="flex flex-wrap items-center gap-2">
              {q('conflict')} <Button onClick={() => setDraft(null)}>{q('refresh')}</Button>
            </div>
          ) : (
            <Button
              type="submit"
              variant="primary"
              disabled={!complete || disabled || (!draft && data.managed)}
            >
              {q(data.managed ? 'save' : 'activate')}
            </Button>
          )}
        </form>
      )}
    </details>
  )
}
