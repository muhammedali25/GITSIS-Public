import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../components/ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import * as api from '../../services/apiClient.js'
import { foldLoose } from '../../utils/search.js'
import { buildIndex, childrenOf, descendantIds, pathOf } from './treeModel.js'

const field =
  'ui-focus h-7 min-w-0 max-w-full rounded-md border border-ui-field bg-ui-surface px-2 text-xs text-ui-text'
const pageSize = 200

function ProjectPicker({ base, project, onPick, disabled }) {
  const { t } = useLang()
  const [request, setRequest] = useState({ query: '' })
  const [projects, setProjects] = useState([])
  const [nextCursor, setNextCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const query = request.query.trim()
    const { cursor } = request
    const load = async () => {
      try {
        const body = {}
        if (query) body.query = query
        if (cursor) body.cursor = cursor
        const data = await api.post(base + '/projects/search', body)
        if (!active) return
        if (!Array.isArray(data?.items) || data.items.some((p) => !p?.projectId)) {
          setError('invalid')
          return
        }
        setProjects((previous) => {
          const items = cursor ? [...previous, ...data.items] : data.items
          return [...new Map(items.map((item) => [item.projectId, item])).values()]
        })
        setNextCursor(data.nextCursor && data.nextCursor !== cursor ? data.nextCursor : null)
      } catch (e) {
        if (active) setError(e?.message || 'CMS')
      } finally {
        if (active) setLoading(false)
      }
    }
    const timer = query && !cursor ? setTimeout(load, 250) : null
    if (timer === null) load()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [base, request])

  const search = (query, cursor) => {
    if (!cursor) setProjects([])
    setNextCursor(null)
    setError('')
    setLoading(true)
    setRequest({ query, cursor })
  }
  // Filtering the project list alone must not discard the open tree or its selection.
  const options =
    project && !projects.some((p) => p.projectId === project.projectId)
      ? [project, ...projects]
      : projects
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <input
        type="search"
        aria-label={t('cms.sourceSearch')}
        data-ot-arama=""
        placeholder={t('cms.sourceSearch')}
        maxLength={200}
        className={field + ' w-48'}
        disabled={disabled}
        value={request.query}
        onChange={(e) => search(e.target.value)}
      />
      <label className="flex min-w-0 max-w-full items-center gap-1 font-medium">
        {t('cms.sourceProject')}
        <select
          className={field + ' w-64'}
          data-testid="cms-project-select"
          disabled={disabled || !options.length}
          value={project?.projectId ?? ''}
          onChange={(e) =>
            onPick(options.find((p) => String(p.projectId) === e.target.value) ?? null)
          }
        >
          <option value="">{t('cms.sourceChoose')}</option>
          {options.map((p) => (
            <option key={p.projectId} value={p.projectId}>
              {[p.name, p.projectId].filter(Boolean).join(' · ')}
            </option>
          ))}
        </select>
      </label>
      {nextCursor && (
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={() => search(request.query, nextCursor)}
        >
          {t('cms.sourceMore')}
        </Button>
      )}
      {loading && <span role="status">{t('cms.sourceLoading')}</span>}
      {!loading && !error && !projects.length && !nextCursor && (
        <span role="status">{t('cms.sourceEmpty')}</span>
      )}
      {error && (
        <>
          <span role="alert" className="text-ui-err">
            {error === 'invalid' ? t('cms.treeInvalid') : t('cms.bomError', { msg: error })}
          </span>
          <Button
            size="sm"
            disabled={disabled}
            onClick={() => search(request.query, request.cursor)}
          >
            {t('cms.sourceRetry')}
          </Button>
        </>
      )}
    </div>
  )
}

// An occurrence is unique inside its snapshot, not across BOMs. Never key a pick by part number.
const rootKey = ({ bomId, revisionId, snapshotId }) =>
  JSON.stringify([bomId, revisionId, snapshotId])

function indexRoot(root) {
  const index = buildIndex(
    root.items.map((item, sortIndex) => ({
      ...item,
      id: item.occurrenceId,
      parentId: item.parentOccurrenceId,
      sortIndex,
      search: foldLoose([item.partNo, item.name].join(' ')),
    })),
  )
  return { ...root, key: rootKey(root), index }
}

function RootItems({ root, ids, checked, onPick, filtered, disabled }) {
  const { t } = useLang()
  const [limit, setLimit] = useState(pageSize)
  const { index, bomId, revisionId } = root
  const revision = revisionId.startsWith(bomId + '~')
    ? revisionId.slice(bomId.length + 1)
    : revisionId
  const title = [bomId, t('cms.revision') + ' ' + revision].join(' · ')
  return (
    <fieldset className="min-w-0" data-testid="cms-tree-root" data-bom-id={bomId}>
      <legend className="max-w-full break-words py-1 font-medium text-ui-text-2">{title}</legend>
      <ul>
        {ids.slice(0, limit).map((id) => {
          const item = index.byId.get(id)
          const name = [item.partNo, item.name].filter(Boolean).join(' · ') || id
          const path = filtered
            ? pathOf(index, id)
                .slice(0, -1)
                .map((p) => p.partNo || p.name)
                .join(' / ')
            : ''
          return (
            <li
              key={id}
              className={
                'flex items-center gap-1 rounded px-1 ' +
                (checked.has(id) ? 'bg-ui-accent-soft' : 'hover:bg-ui-surface-2')
              }
              style={{
                paddingInlineStart: filtered
                  ? undefined
                  : `${Math.min(8, index.depth.get(id) - 1) * 0.8 + 0.25}rem`,
              }}
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1">
                <input
                  type="checkbox"
                  className="ui-focus shrink-0"
                  data-testid="cms-occurrence"
                  data-bom-id={bomId}
                  data-occurrence-id={id}
                  aria-label={`${name} · ${bomId} · ${id}`}
                  checked={checked.has(id)}
                  disabled={disabled}
                  onChange={(e) => onPick(id, e.target.checked, false)}
                />
                <span className="min-w-0 break-words">
                  {path && <span className="block text-ui-text-2">{path}</span>}
                  {name}
                </span>
              </label>
              {childrenOf(index, id).length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="cms-select-branch"
                  data-bom-id={bomId}
                  data-occurrence-id={id}
                  aria-label={`${t('cms.treeBranch')} · ${name} · ${bomId} · ${id}`}
                  title={t('cms.treeBranchHint')}
                  disabled={disabled}
                  onClick={() => onPick(id, true, true)}
                >
                  {t('cms.treeBranch')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {ids.length > limit && (
        <Button size="sm" variant="ghost" onClick={() => setLimit(limit + pageSize)}>
          {t('cms.treeMore')}
        </Button>
      )}
    </fieldset>
  )
}

function SourceTree({ base, sourceProjectId, value, onChange, disabled }) {
  const { t } = useLang()
  const [attempt, setAttempt] = useState(0)
  const [roots, setRoots] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const data = await api.post(base + '/tree-import/source', { sourceProjectId })
        if (!active) return
        if (
          data?.sourceProjectId !== sourceProjectId ||
          !Array.isArray(data.roots) ||
          data.roots.some(
            (r) =>
              !r?.bomId ||
              typeof r.revisionId !== 'string' ||
              !r.revisionId ||
              !r.snapshotId ||
              !Array.isArray(r.items) ||
              r.items.some((item) => !item?.occurrenceId),
          )
        ) {
          setError('invalid')
          return
        }
        const indexed = data.roots.map(indexRoot)
        if (
          new Set(indexed.map((r) => r.bomId)).size !== indexed.length ||
          indexed.some((r) => r.index.byId.size !== r.items.length)
        ) {
          setError('invalid')
          return
        }
        setRoots(indexed)
      } catch (e) {
        if (active) setError(e?.message || 'CMS')
      }
    }
    load()
    return () => {
      active = false
    }
  }, [base, sourceProjectId, attempt])

  const reload = () => {
    onChange(null)
    setRoots(null)
    setError('')
    setQuery('')
    setAttempt((n) => n + 1)
  }
  const term = foldLoose(query.trim())
  const visible = useMemo(
    () =>
      (roots || [])
        .map((root) => ({
          root,
          ids: term
            ? root.index.order.filter((id) => root.index.byId.get(id).search.includes(term))
            : root.index.order,
        }))
        .filter(({ ids }) => ids.length),
    [roots, term],
  )
  const selection = useMemo(
    () => new Map(value?.roots.map((r) => [rootKey(r), new Set(r.occurrenceIds)])),
    [value],
  )
  const pick = (root, id, check, branch) => {
    const next = new Set(selection.get(root.key))
    if (check) next.add(id)
    else next.delete(id)
    if (branch) for (const child of descendantIds(root.index, id)) next.add(child)
    // Keep snapshot order regardless of click order. No implied parent or sibling picks.
    const selected = roots.flatMap(({ key, bomId, revisionId, snapshotId, index }) => {
      const chosen = key === root.key ? next : selection.get(key)
      if (!chosen?.size) return []
      return [
        {
          bomId,
          revisionId,
          snapshotId,
          occurrenceIds: index.order.filter((itemId) => chosen.has(itemId)),
        },
      ]
    })
    onChange(selected.length ? { sourceProjectId, roots: selected } : null)
  }
  if (error)
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span role="alert" className="text-ui-err">
          {error === 'invalid' ? t('cms.treeInvalid') : t('cms.bomError', { msg: error })}
        </span>
        <Button size="sm" onClick={reload}>
          {t('cms.sourceRetry')}
        </Button>
      </div>
    )
  if (!roots)
    return (
      <p role="status" className="text-xs">
        {t('cms.treeLoading')}
      </p>
    )
  const total = roots.reduce((n, root) => n + root.items.length, 0)
  const count = value?.roots.reduce((n, r) => n + r.occurrenceIds.length, 0) || 0
  return (
    <div className="space-y-1 text-xs" data-testid="cms-project-tree">
      <div className="flex flex-wrap items-center gap-2">
        {total > 0 ? (
          <>
            <input
              type="search"
              aria-label={t('cms.treeSearch')}
              data-ot-arama=""
              placeholder={t('cms.treeSearch')}
              value={query}
              className={field + ' w-48'}
              onChange={(e) => setQuery(e.target.value)}
            />
            <span role="status">{t('cms.treeSelected', { n: count, total })}</span>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || !count}
              onClick={() => onChange(null)}
            >
              {t('cms.bomLeavesClear')}
            </Button>
          </>
        ) : (
          <span role="status">{t('cms.treeEmpty')}</span>
        )}
        <Button size="sm" variant="ghost" disabled={disabled} onClick={reload}>
          {t('cms.treeReload')}
        </Button>
      </div>
      {total > 0 && <p className="text-ui-text-2">{t('cms.treeHint')}</p>}
      {!!total && !visible.length && <p role="status">{t('cms.treeNoMatch')}</p>}
      <div className="max-h-56 overflow-y-auto">
        {visible.map(({ root, ids }) => (
          <RootItems
            key={root.key}
            root={root}
            ids={ids}
            checked={selection.get(root.key) || new Set()}
            filtered={!!term}
            disabled={disabled}
            onPick={(...args) => pick(root, ...args)}
          />
        ))}
      </div>
    </div>
  )
}

export default function CmsProjectTree({ base, value, onChange, disabled }) {
  const [project, setProject] = useState(null)
  const choose = (next) => {
    onChange(null)
    setProject(next)
  }
  return (
    <>
      <ProjectPicker base={base} project={project} onPick={choose} disabled={disabled} />
      {project && (
        <SourceTree
          key={project.projectId}
          base={base}
          sourceProjectId={project.projectId}
          value={value}
          onChange={onChange}
          disabled={disabled}
        />
      )}
    </>
  )
}
