import { BAR_ICONS } from '../../components/common/actionIcons.js'
import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/index.js'
import { useAppOptional } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { createScenario, listScenarios } from '../../services/whatIfService.js'
import { confirmLeave } from '../../utils/unsavedChanges.js'
import WhatIfPlan from './WhatIfPlan.jsx'
import WhatIfEffortSettings from './WhatIfEffortSettings.jsx'
import { field, ReadStatus } from './whatIfUi.jsx'
import { useDraftGuard, useRead, useWrite } from './whatIfRequests.js'
import { errorText, labels } from './whatIfText.js'

function NewScenario({ pid, t, open, back }) {
  const [name, setName] = useState(''),
    [description, setDescription] = useState(''),
    [visibility, setVisibility] = useState('private'),
    [error, setError] = useState(null)
  const { write, saving } = useWrite(setError)
  useDraftGuard(Boolean(name || description || visibility !== 'private'))
  return (
    <form
      className="max-w-xl space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        write(
          (signal, actor) => createScenario(pid, { name, description, visibility }, signal, actor),
          (row) => open(row.id),
        )
      }}
    >
      <h2 className="font-semibold">{t.newScenario}</h2>
      <label className="block">
        {t.name}
        <input
          autoFocus
          required
          maxLength={250}
          disabled={saving}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={field}
        />
      </label>
      <label className="block">
        {t.description}
        <textarea
          maxLength={5000}
          disabled={saving}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={field}
        />
      </label>
      <label className="block">
        {t.visibility}
        <select
          disabled={saving}
          value={visibility}
          onChange={(e) => setVisibility(e.target.value)}
          className={field}
        >
          <option value="private">{t.private}</option>
          <option value="project">{t.project}</option>
        </select>
      </label>
      {error && <p role="alert">{errorText(error, t)}</p>}
      <div className="flex gap-2">
        <Button variant="primary" type="submit" disabled={saving || !name.trim()}>
          {t.create}
        </Button>
        <Button disabled={saving} onClick={back}>
          {t.cancel}
        </Button>
      </div>
    </form>
  )
}

function ScenarioBar({ title, children }) {
  return (
    <div className="gx-page-bar">
      <h1 className="text-base font-bold tracking-tight">{title}</h1>
      {children}
    </div>
  )
}

function ScenarioList({ pid, t, open, create, canCreate, canEditEffort }) {
  const [cursors, setCursors] = useState([null])
  const [settings, setSettings] = useState(false)
  const cursor = cursors.at(-1)
  const load = useCallback((signal) => listScenarios(pid, cursor, signal), [pid, cursor])
  const list = useRead(load)
  const leave = (action) => {
    if (!settings) return action()
    return confirmLeave().then((allowed) => {
      if (allowed) action()
    })
  }
  return (
    <section className="space-y-3">
      <ScenarioBar title={t.title}>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canCreate && (
            <Button variant="soft" onClick={() => leave(create)} data-icon-only="">
              <BAR_ICONS.add size={16} />
              {t.newScenario}
            </Button>
          )}
          <Button disabled={list.loading} onClick={list.reload}>
            {t.reload}
          </Button>
          {canEditEffort && list.data?.capabilities?.effortModel === true && (
            <Button
              aria-expanded={settings}
              onClick={async () => {
                if (!settings || (await confirmLeave())) setSettings(!settings)
              }}
            >
              {settings ? t.closeEffortSettings : t.effortSettings}
            </Button>
          )}
        </div>
      </ScenarioBar>
      {canEditEffort &&
        settings &&
        (list.loading || list.data?.capabilities?.effortModel === true) && (
          <WhatIfEffortSettings pid={pid} t={t} />
        )}
      <ReadStatus resource={list} t={t} />
      {list.data?.data.length === 0 && <p>{t.empty}</p>}
      {list.data?.data?.length > 0 && (
        <ul className="divide-y divide-ui-line rounded border border-ui-line">
          {list.data.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <button
                type="button"
                className="ui-focus min-w-0 break-words text-left font-semibold text-ui-accent-soft-fg underline"
                onClick={() => leave(() => open(s.id))}
              >
                {s.code} · {s.name}
              </button>
              <span className="text-sm text-ui-text-3">
                {t[s.visibility]} · {t[s.status] || s.status}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        {cursors.length > 1 && (
          <Button disabled={list.loading} onClick={() => setCursors((c) => c.slice(0, -1))}>
            {t.prev}
          </Button>
        )}
        {list.data?.nextCursor && (
          <Button onClick={() => setCursors((c) => [...c, list.data.nextCursor])}>{t.next}</Button>
        )}
      </div>
    </section>
  )
}

function Workspace({ pid, t, canCreate, canEditEffort }) {
  const [params, setParams] = useSearchParams()
  const id = params.get('scenario')
  const isNew = params.get('mode') === 'new'
  function navigate(view) {
    const next = new URLSearchParams(params)
    next.delete('mode')
    next.delete('scenario')
    if (view.new) next.set('mode', 'new')
    if (view.id) next.set('scenario', view.id)
    setParams(next)
  }
  const open = (id) => navigate({ id })
  const back = async () => {
    if (await confirmLeave()) navigate({})
  }
  return (
    <main className="min-w-0 space-y-3 text-ui-text">
      {(id || (isNew && canCreate)) && <ScenarioBar title={t.title} />}
      {id ? (
        <WhatIfPlan key={id} pid={pid} id={id} t={t} back={back} />
      ) : isNew && canCreate ? (
        <NewScenario pid={pid} t={t} open={open} back={back} />
      ) : (
        <ScenarioList
          pid={pid}
          t={t}
          open={open}
          create={() => navigate({ new: true })}
          canCreate={canCreate}
          canEditEffort={canEditEffort}
        />
      )}
    </main>
  )
}

export default function WhatIfPage({ projectId: override }) {
  const app = useAppOptional()
  const pid = override || app?.projectId
  const auth = useAuth()
  const scope = useReadAccessScope(pid)
  const { lang } = useLang()
  const t = labels[lang] || labels.tr
  if (!scope.enabled) return null
  if (!auth.can('read')) return <p role="alert">{t.denied}</p>
  const write = auth.projectAccess?.permissions?.write
  const canCreate = Boolean(write?.enabled && write.components?.length)
  return (
    <Workspace
      key={JSON.stringify([scope.key, auth.isProjectLead])}
      pid={pid}
      t={t}
      canCreate={canCreate}
      canEditEffort={Boolean(auth.isProjectLead && canCreate)}
    />
  )
}
