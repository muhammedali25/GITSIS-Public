import { useCallback, useState } from 'react'
import { Button } from '../../components/ui/index.js'
import { searchScenarioTargets } from '../../services/whatIfService.js'
import { useRead } from './whatIfRequests.js'
import { field, ReadStatus } from './whatIfUi.jsx'

export default function TargetPicker({
  pid,
  t,
  selected,
  choose,
  disabled,
  entities,
  label = t.target,
  actor,
  purpose,
}) {
  const [entity, setEntity] = useState(() =>
    entities.includes(selected?.entity) ? selected.entity : entities[0],
  )
  const [text, setText] = useState('')
  const [cursors, setCursors] = useState([null])
  const cursor = cursors.at(-1)
  const load = useCallback(
    (signal) =>
      actor
        ? searchScenarioTargets(
            pid,
            entity,
            text,
            cursor,
            signal,
            actor,
            entity === 'documentNode' ? purpose : undefined,
          )
        : searchScenarioTargets(pid, entity, text, cursor, signal),
    [pid, entity, text, cursor, actor, purpose],
  )
  const list = useRead(load)
  const matches = list.data?.data || []
  const current = selected?.entity === entity ? selected : null
  const pinned = current && !matches.some((match) => match.id === current.id)
  function filter(fn, value) {
    setCursors([null])
    fn(value)
  }
  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-2 sm:grid-cols-2">
      <legend className="mb-2 font-medium">{label}</legend>
      <label>
        {t.type}
        <select
          className={field}
          value={entity}
          onChange={(e) => filter(setEntity, e.target.value)}
        >
          {entities.map((kind) => (
            <option key={kind} value={kind}>
              {t[kind]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.term}
        <input
          className={field}
          value={text}
          maxLength={150}
          onChange={(e) => filter(setText, e.target.value)}
        />
      </label>
      <div className="sm:col-span-2">
        <ReadStatus resource={list} t={t} />
        {list.data && !matches.length && <p>{t.emptyTargets}</p>}
        {selected && !current && (
          <p className="break-words text-sm">
            {t.selectedTarget} · {selected.code} · {selected.title}
          </p>
        )}
        {(current || matches.length > 0) && (
          <label>
            {t.matches}
            <select
              className={field}
              value={current?.id || ''}
              onChange={(e) => {
                const id = e.target.value
                if (!id) {
                  if (current) choose(null)
                  return
                }
                const row = matches.find((item) => item.id === id)
                if (row) choose({ ...row, entity })
              }}
            >
              <option value="">{t.select}</option>
              {pinned && (
                <option value={current.id}>
                  {t.selectedTarget} · {current.code} · {current.title}
                </option>
              )}
              {matches.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.code} · {row.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {list.data?.nextCursor && (
          <Button onClick={() => setCursors((history) => [...history, list.data.nextCursor])}>
            {t.next}
          </Button>
        )}
        {cursor && (
          <Button onClick={() => setCursors((history) => history.slice(0, -1))}>{t.prev}</Button>
        )}
      </div>
    </fieldset>
  )
}
