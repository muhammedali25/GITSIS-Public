import { useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { resultLink } from '../../utils/searchUtils.js'
import { foldLoose } from '../../utils/search.js'
import { LINK_TYPE } from '../../utils/constants.js'

export function traceFocusRows(requirements, tests, links, sourceId) {
  const reqs = new Map(requirements.map((r) => [r.id, r]))
  const testMap = new Map(tests.map((r) => [r.id, r]))
  const related = new Map()
  if (!reqs.has(sourceId)) return { source: null, related: [], tests: [], edges: [] }
  for (const link of links) {
    if (link.type === LINK_TYPE.VERIFIES) continue
    const other = link.fromId === sourceId ? link.toId : link.toId === sourceId ? link.fromId : null
    if (other && reqs.has(other)) related.set(other, reqs.get(other))
  }
  const included = new Set([sourceId, ...related.keys()])
  const edges = links.filter(
    (l) => l.type === LINK_TYPE.VERIFIES && included.has(l.fromId) && testMap.has(l.toId),
  )
  return {
    source: reqs.get(sourceId),
    related: [...related.values()],
    tests: [...new Set(edges.map((e) => e.toId))].map((id) => testMap.get(id)),
    edges,
  }
}

function TraceContents({ requirements, testCases, links, onNavigate }) {
  const { t } = useLang()
  const [query, setQuery] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [focusId, setFocusId] = useState('')
  const rows = useMemo(
    () => traceFocusRows(requirements, testCases, links, sourceId),
    [requirements, testCases, links, sourceId],
  )
  const matches = requirements.filter((r) =>
    foldLoose(`${r.text_id} ${r.title || ''}`).includes(foldLoose(query)),
  )
  const highlighted = new Set([focusId || sourceId])
  for (const edge of rows.edges) {
    if (
      edge.fromId === focusId ||
      edge.toId === focusId ||
      (!focusId && edge.fromId === sourceId)
    ) {
      highlighted.add(edge.fromId)
      highlighted.add(edge.toId)
    }
  }
  const record = (r, type) => (
    <li key={r.id}>
      <button
        type="button"
        className="ov-trace-record"
        aria-label={`${r.text_id} ${r.title || r.text_id}`}
        data-highlighted={highlighted.has(r.id)}
        onFocus={() => setFocusId(r.id)}
        onMouseEnter={() => setFocusId(r.id)}
        onMouseLeave={() => setFocusId('')}
        onBlur={() => setFocusId('')}
        onClick={() => {
          const target = resultLink({ id: r.id, type, subtype: r.type })
          if (target) onNavigate(target.page, target.search)
        }}
      >
        <strong>{r.text_id}</strong>
        <span>{r.title || r.text_id}</span>
      </button>
    </li>
  )
  return (
    <section aria-label={t('ov50.workspace.trace.title')}>
      <p className="ov-scope-note">{t('ov50.workspace.trace.hint')}</p>
      <label className="grid gap-1 text-sm">
        {t('ov50.workspace.trace.search')}
        <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <label className="mt-2 grid gap-1 text-sm">
        {t('ov50.workspace.trace.source')}
        <select
          className="input"
          value={rows.source?.id || ''}
          onChange={(e) => {
            setSourceId(e.target.value)
            setFocusId('')
          }}
        >
          <option value="">{t('ov50.workspace.trace.choose')}</option>
          {matches.slice(0, 100).map((r) => (
            <option key={r.id} value={r.id}>
              {r.text_id} · {r.title}
            </option>
          ))}
          {rows.source && !matches.slice(0, 100).some((r) => r.id === rows.source.id) && (
            <option value={rows.source.id}>
              {rows.source.text_id} · {rows.source.title}
            </option>
          )}
        </select>
      </label>
      {matches.length > 100 && (
        <p role="status" className="text-sm">
          {t('ov50.workspace.trace.limit')}
        </p>
      )}
      {rows.source && (
        <div className="ov-trace-columns">
          <section>
            <h3>{t('ov50.workspace.trace.source')}</h3>
            <ul>{record(rows.source, 'requirement')}</ul>
          </section>
          <section>
            <h3>{t('ov50.workspace.trace.related')}</h3>
            <ul>{rows.related.map((r) => record(r, 'requirement'))}</ul>
            {!rows.related.length && <p>{t('ov50.workspace.trace.none')}</p>}
          </section>
          <section>
            <h3>{t('ov50.workspace.trace.tests')}</h3>
            <ul>{rows.tests.map((r) => record(r, 'testcase'))}</ul>
            {!rows.tests.length && <p>{t('ov50.workspace.trace.none')}</p>}
          </section>
        </div>
      )}
    </section>
  )
}

export default function OverviewTraceFocus({ projectId, onNavigate }) {
  const scope = useReadAccessScope(projectId)
  const { requirements = [], testCases = [], links = [] } = useApp()
  if (!scope.enabled) return null
  return (
    <TraceContents
      key={scope.key}
      requirements={requirements}
      testCases={testCases}
      links={links}
      onNavigate={onNavigate}
    />
  )
}
