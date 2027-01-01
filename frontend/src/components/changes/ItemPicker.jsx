// ============================================================================
//  ItemPicker.jsx — Kapsam öğesi seçici: kayıt ve belge bölümlerinde kod / başlık / metin. Seçilen
//  öğeler `{ entityType, entityId, code, title, intendedChange }` olarak döner (kapsam hedefleri).
//  Bütün sonuçlar arama kutusunun hemen altında, tek kaydırma alanındadır.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { searchProject } from '../../services/searchService.js'
import { Input } from '../ui/index.js'
import { recordLabel } from '../../utils/format.js'
import { searchMatches } from '../../utils/search.js'
import { CR_TARGET_TYPES } from './crUtils.js'

// The search service requires q. Keep the literal document name in the doc
// filter, not in the free-text query where it would also have to match the body.
const scopeTypes = CR_TARGET_TYPES.map((type) => `type:${type}`).join(' ')
const resultList = 'divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface'

// `alone`: kayıtlarda eşleşme yok, sonuç çıkmazsa bunu burası söyler.
function DocumentMatches({ projectId, query, taken, alone, onPick, onShown }) {
  const { t } = useLang()
  const { currentUser, can } = useAuth()
  const scope = useReadAccessScope(projectId)
  const actor = currentUser?.id
  const enabled = scope.enabled && can('read')
  const [result, setResult] = useState(null)
  const [page, setPage] = useState(null)
  const cursor = page?.key === scope.key ? page.cursor : null
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(
      async () => {
        const options = { expectedActorId: actor, signal }
        const [content, byDocument] = await Promise.allSettled([
          cursor
            ? null
            : searchProject(projectId, { q: query, types: ['documentNode'], limit: 20 }, options),
          /[^,\s]/.test(query)
            ? searchProject(projectId, { q: scopeTypes, doc: query, limit: 20, cursor }, options)
            : null,
        ])
        if (signal.aborted) return
        setResult((previous) => ({
          key: scope.key,
          items: [
            ...(cursor && previous?.key === scope.key
              ? previous.items
              : content.value?.items || []),
            ...(byDocument.value?.items || []),
          ],
          next: byDocument.value?.nextCursor,
          error: content.status === 'rejected' || byDocument.status === 'rejected',
        }))
      },
      cursor ? 0 : 250,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [actor, enabled, projectId, query, scope.key, cursor])
  useEffect(() => {
    if (result?.items.length) onShown()
  }, [result, onShown])
  if (!enabled || result?.key !== scope.key) return null
  const seen = new Set(taken)
  const matches = result.items.filter((row) => {
    const key = `${row.type}:${row.id}`
    if (
      !CR_TARGET_TYPES.includes(row.type) ||
      row.projectId !== projectId ||
      !row.id ||
      !row.documentId ||
      seen.has(key)
    )
      return false
    seen.add(key)
    return true
  })
  return (
    <>
      {result.error && <p role="alert">{t('nav2.search.error')}</p>}
      {alone && !matches.length && !result.error && !result.next && (
        <p role="status" className="text-[13px] text-ui-text-2">
          {t('nav2.search.none')}
        </p>
      )}
      {matches.length > 0 && (
        <ul className={resultList}>
          {matches.map((r) => {
            const title = r.title || r.snippet?.text || r.code
            const kind =
              r.type === 'documentNode'
                ? r.subtype
                : r.type === 'testcase'
                  ? 'testItem'
                  : 'requirement'
            return (
              <li key={`${r.type}:${r.id}`}>
                <button
                  type="button"
                  className="ui-focus w-full px-3 py-1.5 text-left text-[13px] hover:bg-ui-surface-2"
                  data-testid={`cr-pick-node-${r.id}`}
                  onClick={() =>
                    onPick({ entityType: r.type, entityId: r.id, code: r.code, title })
                  }
                >
                  <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                    {r.code}
                  </span>
                  <span className="ml-2 text-xs text-ui-text-2">{t(`spec.kind.${kind}`)}</span>
                  <span className="ml-2 normal-case text-ui-text [overflow-wrap:anywhere]">
                    {title}
                  </span>
                  {r.documentTitle && (
                    <span className="block normal-case text-xs text-ui-text-2">
                      {r.documentTitle}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {result.next && (
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={cursor === result.next}
          onClick={() => setPage({ key: scope.key, cursor: result.next })}
        >
          {t('nav2.search.more')}
        </button>
      )}
    </>
  )
}

export default function ItemPicker({ value, onChange, exclude = [], label }) {
  const { t } = useLang()
  const { projectId, requirements, testCases } = useApp()
  const [q, setQ] = useState('')
  const results = useRef(null)
  const reveal = useCallback(() => results.current?.scrollIntoView?.({ block: 'nearest' }), [])
  const taken = useMemo(
    () => new Set([...exclude, ...value.map((v) => `${v.entityType}:${v.entityId}`)]),
    [exclude, value],
  )
  const rows = useMemo(() => {
    const needle = q.trim()
    if (!needle) return []
    return [
      ...requirements.map((r) => ({ ...r, entityType: 'requirement' })),
      ...testCases.map((r) => ({ ...r, entityType: 'testcase' })),
    ]
      .filter(
        (r) =>
          !taken.has(`${r.entityType}:${r.id}`) &&
          searchMatches(needle, r.text_id, r.title, r.description),
      )
      .slice(0, 8)
  }, [q, requirements, testCases, taken])
  useEffect(() => {
    if (rows.length) reveal()
  }, [rows.length, reveal])
  const add = (target) => {
    onChange([...value, { ...target, intendedChange: '' }])
    setQ('')
  }
  const patch = (i, p) => onChange(value.map((v, j) => (j === i ? { ...v, ...p } : v)))
  return (
    <div className="space-y-2" data-testid="cr-item-picker">
      <label className="block text-xs font-semibold text-ui-text-2" htmlFor="cr-pick-q">
        {label || t('cr.targets.add')}
      </label>
      <Input
        id="cr-pick-q"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        data-ot-arama=""
        placeholder={t('cr.targets.searchPh')}
        aria-describedby={q.trim() ? undefined : 'cr-pick-help'}
        data-testid="cr-pick-q"
      />
      {q.trim() ? (
        <div
          ref={results}
          data-testid="cr-pick-results"
          className="max-h-60 space-y-2 overflow-y-auto empty:hidden"
        >
          {rows.length > 0 && (
            <ul className={resultList}>
              {rows.map((r) => (
                <li key={`${r.entityType}:${r.id}`}>
                  <button
                    type="button"
                    onClick={() =>
                      add({
                        entityType: r.entityType,
                        entityId: r.id,
                        code: r.text_id,
                        title: recordLabel(r),
                      })
                    }
                    data-testid={`cr-pick-${r.id}`}
                    className="ui-focus flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-ui-surface-2"
                  >
                    <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                      {r.text_id}
                    </span>
                    <span className="truncate text-ui-text">{recordLabel(r)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {projectId && (
            <DocumentMatches
              key={q.trim()}
              projectId={projectId}
              query={q.trim()}
              taken={[...taken, ...rows.map((r) => `${r.entityType}:${r.id}`)]}
              alone={!rows.length}
              onPick={add}
              onShown={reveal}
            />
          )}
        </div>
      ) : (
        <p id="cr-pick-help" className="text-xs text-ui-text-2">
          {t('cr.targets.documentHint')}
        </p>
      )}
      {value.length > 0 && (
        <ul className="space-y-2" data-testid="cr-picked">
          {value.map((v, i) => {
            const name = v.code || v.title || t('cr.targets.unknown')
            return (
              <li
                key={`${v.entityType}:${v.entityId}`}
                className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2"
              >
                <div className="flex items-center gap-2 text-[13px]">
                  {v.code && (
                    <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                      {v.code}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 text-ui-text [overflow-wrap:anywhere]">
                    {v.title || (!v.code && name)}
                  </span>
                  <button
                    type="button"
                    className="min-w-6 ui-focus rounded px-1 text-ui-text-3 hover:text-ui-err"
                    aria-label={t('cr.targets.remove', { code: name })}
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                  >
                    <Mark>×</Mark>
                  </button>
                </div>
                <label className="mt-1.5 block text-xs font-semibold text-ui-text-2">
                  {t('cr.targets.newText')}
                  <span className="sr-only"> ({name})</span>
                  <textarea
                    rows={2}
                    value={v.intendedChange}
                    onChange={(e) => patch(i, { intendedChange: e.target.value })}
                    className="input mt-1 font-normal"
                    data-testid={`cr-new-text-${v.entityId}`}
                  />
                </label>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
