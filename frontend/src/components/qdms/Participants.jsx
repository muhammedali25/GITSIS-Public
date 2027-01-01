import { useState } from 'react'
import { Link, useInRouterContext, useMatch } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { projectPath } from '../../utils/routes.js'
import { foldLoose } from '../../utils/search.js'
import { Button } from '../ui/index.js'
import SearchSelect from '../common/SearchSelect.jsx'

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

function MembersLink({ fallback }) {
  const { t } = useLang()
  const { isProjectLead, projectAccess, accessStatus } = useSafeAuth()
  const projectId = useMatch({ path: '/p/:projectId', end: false })?.params.projectId
  // Match the Members tab gate, without using another project's cached access.
  if (
    !projectId ||
    accessStatus !== 'ready' ||
    projectAccess?.projectId !== projectId ||
    !isProjectLead
  )
    return fallback
  return (
    <Link
      className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline"
      to={`${projectPath(projectId, 'project-settings')}?tab=members`}
    >
      {t('nav2.set.tab.members')}
    </Link>
  )
}

function MemberHelp() {
  const { lang } = useLang()
  const inRouter = useInRouterContext()
  const contact =
    lang === 'en'
      ? 'Contact the project manager to check membership and roles.'
      : 'Üyelikleri ve rolleri kontrol etmek için proje yöneticisine başvurun.'
  return (
    <p className="mt-1 text-xs text-ui-text-2">
      {inRouter ? <MembersLink fallback={contact} /> : contact}
    </p>
  )
}

export function MemberList({ label, members, ids, onChange, q, single = false, showHelp = true }) {
  const [search, setSearch] = useState('')
  const needle = foldLoose(search).trim()
  const shown = members.filter((m) => foldLoose(memberName(m)).includes(needle))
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
      {showHelp && members.length === 0 && <MemberHelp />}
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
                showHelp={false}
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
                      showHelp={false}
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
                    <SearchSelect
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
                    </SearchSelect>
                  </label>
                )
              })
            )}
          </fieldset>
          {(!reviewers.length || (!policy.fixed && (!approvers.length || !publishers.length))) && (
            <MemberHelp />
          )}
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
