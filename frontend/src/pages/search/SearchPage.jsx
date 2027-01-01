import { BAR_ICONS } from '../../components/common/actionIcons.js'
import HeadingHelp from '../../components/common/HeadingHelp.jsx'
import FilterFoldButton, { useFilterFold } from '../../components/common/FilterFold.jsx'
import ContextActions, { actionTarget } from '../../components/ui/ContextActions.jsx'
// ============================================================================
//  SearchPage.jsx — "Ara" (Aşama 2b-3, Y-3): sunucu tarafı tam metin arama sayfası (araçlar).
//  Kod, başlık, açıklama (HTML'siz), öznitelik, bölüm numarası, test adımı, belge başlığı, sözlük,
//  yorum ve bulgu aranır. Süzgeçler: tür / belge / durum / seviye; kapsam: bu proje ya da tüm
//  projelerim. Sonuçta eşleşen parça vurgulanır, belge › bölüm izi gösterilir. Kayıtlı aramalar
//  kullanıcı + proje başına tarayıcıda tutulur (readSavedSearches). Durum URL'dedir (?q&types&doc&status&level&scope).
//  Erişilebilirlik: sonuç listesi odaklanabilir bağlantılardır; Yukarı/Aşağı oklar satırlar arasında gezinir.
// ============================================================================
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import useHazardModule from '../../hooks/useHazardModule.js'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import {
  Badge,
  Button,
  EmptyState,
  Field,
  IconButton,
  Input,
  Menu,
  Select,
  SkeletonRows,
  VocabBadge,
} from '../../components/ui/index.js'
import LoadError from '../../components/common/LoadError.jsx'
import { LIST_HEAD, ROWS } from '../../components/common/pageClasses.js'
import { IconClose, IconSearch } from '../../components/common/Icons.jsx'
import ItemStatusBadge from '../../components/approval/ItemStatusBadge.jsx'
import StageBadge from '../../components/spec/StageBadge.jsx'
import HighlightedText from '../../components/search/HighlightedText.jsx'
import { useSpecDocuments } from '../../components/spec/useSpecResources.js'
import { isAbort, searchEverywhere, searchProject } from '../../services/searchService.js'
import {
  RESULT_TYPES,
  deleteSavedSearch,
  readSavedSearches,
  resultLink,
  resultVerificationState,
  saveSearch,
  searchParams,
} from '../../utils/searchUtils.js'
import { projectPath } from '../../utils/routes.js'
import { statusLabel } from '../../utils/valueLabels.js'
import { searchTablePath, searchTableTargets, tablePageFor } from './searchTableRoute.js'

const STATUSES = ['approved', 'pending', 'draft', 'passed', 'failed', 'open', 'resolved']
const LEVELS = ['user', 'system', 'software', 'hardware', 'acceptance', 'sub-system']
const EMPTY_SEARCH = { status: 'idle', items: [], counts: {}, total: 0, next: null }

const csv = (v) =>
  String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

// Sonuç durumu: türe göre çevrilmiş etiket (belge: Taslak; yorum: Açık; bulgu: Karara bağlandı ...);
// bilinmeyen değer aynen gösterilir. Depolanan değer değişmez.
const STATUS_KEY_OF_TYPE = {
  document: 'spec.status.',
  thread: 'review.thread.status.',
  finding: 'review.findingStatus.',
  hazard: 'hz.status.',
}
export function resultStatusText(r, t) {
  // Süreçteki doküman gözden geçirme, kontrol veya onay adımında olabilir.
  if (r.type === 'document' && r.status === 'in_review') return t('ov50.relations.inReview')
  const prefix = STATUS_KEY_OF_TYPE[r.type]
  if (prefix && t(prefix + r.status) !== prefix + r.status) return t(prefix + r.status)
  return statusLabel(r.status, t)
}
/**
 * Sonuç satırının durum rozetleri. Gereksinim ve testte ONAY ile DOĞRULAMA ayrı rozetlerdir; onay
 * yalnız karar verilmişse yazılır (arama oyları ve yaşam döngüsünü bilmez). Dokümanda listedeki aşama
 * rozeti kullanılır. Diğer türler tek etiket.
 */
function ResultStatus({ r, doc, t }) {
  // Arama yanıtı süreçteki dokümanın adımını bilmez. Adım yalnız proje listesinden okunabiliyorsa yazılır.
  if (r.type === 'document' && (doc || (r.status && r.status !== 'in_review')))
    return <StageBadge doc={doc || r} />
  if (r.type !== 'requirement' && r.type !== 'testcase')
    return r.status ? <Badge tone="info">{resultStatusText(r, t)}</Badge> : null
  const decided = r.approvalStatus === 'Approved' || r.approvalStatus === 'Rejected'
  const state = r.type === 'requirement' ? resultVerificationState(r) : null
  return (
    <>
      {decided && <ItemStatusBadge approvalStatus={r.approvalStatus} />}
      {state && <VocabBadge family="verification" value={state} />}
      {r.type === 'testcase' && (
        <VocabBadge family="testResult" value={r.verificationStatus || 'Not Run'} />
      )}
    </>
  )
}

const severityText = (v, t) =>
  t(`review.severity.${v}`) !== `review.severity.${v}` ? t(`review.severity.${v}`) : v

/** URL -> süzgeç durumu. */
export function filtersFromParams(params) {
  const scope = params.get('scope') === 'all' ? 'all' : 'project'
  return {
    q: params.get('q') || '',
    types: csv(params.get('types')).filter((x) => RESULT_TYPES.includes(x)),
    doc: scope === 'all' ? '' : params.get('doc') || '',
    status: params.get('status') || '',
    level: params.get('level') || '',
    scope,
  }
}

/** Süzgeç -> URL parametreleri (boşlar yazılmaz). */
export function paramsFromFilters(f) {
  const p = new URLSearchParams()
  if (f.q) p.set('q', f.q)
  if (f.types.length) p.set('types', f.types.join(','))
  if (f.scope !== 'all' && f.doc) p.set('doc', f.doc)
  if (f.status) p.set('status', f.status)
  if (f.level) p.set('level', f.level)
  if (f.scope === 'all') p.set('scope', 'all')
  return p
}

function ResultRow({ r, doc, onOpen, showProject, onFilter, t }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const type = t(`nav2.search.type.${r.type}`)
  const caption = r.code || r.title || type
  const crumbs = r.breadcrumb?.length ? r.breadcrumb : null
  return (
    <li {...actionTarget} className="flex items-start gap-1 pr-[7px] hover:bg-ui-surface-2">
      <a
        href="#open"
        data-context-delegate=""
        data-result
        data-testid="search-result"
        data-type={r.type}
        onClick={(e) => {
          e.preventDefault()
          onOpen(r)
        }}
        className="ui-focus block min-w-0 flex-1 px-4 py-3"
      >
        <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="w-28 text-xs text-ui-text-2 max-sm:w-auto">
            {t(`nav2.search.type.${r.type}`)}
          </span>
          {r.code && (
            <span className="font-mono text-xs text-ui-text-2">
              <HighlightedText text={r.code} ranges={r.codeRanges} />
            </span>
          )}
          {r.title && (
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ui-text">
              <HighlightedText text={r.title} ranges={r.titleRanges} />
            </span>
          )}
          <ResultStatus r={r} doc={doc} t={t} />
          {r.severity && <Badge tone="warn">{severityText(r.severity, t)}</Badge>}
          {showProject && r.projectName && (
            <Badge tone="neutral" data-testid="result-project">
              {r.projectName}
            </Badge>
          )}
        </div>
        {crumbs && (
          <div
            data-testid="result-breadcrumb"
            className="mt-1 truncate text-xs text-ui-text-2 sm:pl-[7.75rem]"
            aria-label={t('nav2.search.location')}
          >
            {crumbs.join(' › ')}
          </div>
        )}
        {r.snippet?.text && (
          <p
            data-testid="result-snippet"
            className="mt-1 text-[13px] leading-5 text-ui-text-2 sm:pl-[7.75rem]"
          >
            {r.snippet.before ? '… ' : ''}
            <HighlightedText text={r.snippet.text} ranges={r.snippet.ranges} />
            {r.snippet.after ? ' …' : ''}
          </p>
        )}
      </a>
      <span className="py-1.5">
        <ContextActions
          label={`${caption} · ${en ? 'Result actions' : 'Sonuç işlemleri'}`}
          items={[
            resultLink(r) && {
              key: 'open',
              label: en ? 'Open result' : 'Sonucu aç',
              onSelect: () => onOpen(r),
            },
            RESULT_TYPES.includes(r.type) && {
              key: 'type',
              label: en ? `Show only this type · ${type}` : `Yalnız bu türü göster · ${type}`,
              onSelect: () => onFilter({ types: [r.type] }),
            },
            r.status &&
              STATUSES.includes(r.status) && {
                key: 'status',
                label: en ? 'Show same status' : 'Aynı durumdakileri göster',
                onSelect: () => onFilter({ status: r.status }),
              },
          ]}
        />
      </span>
    </li>
  )
}

function ProjectSearch({ projectId }) {
  const { t } = useLang()
  const { currentUser, can } = useAuth()
  const hazardModule = useHazardModule()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => filtersFromParams(params), [params])
  const [draft, setDraft] = useState(filters.q)
  const [searchResult, setState] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [tableError, setTableError] = useState(null)
  const [saved, setSaved] = useState(() => readSavedSearches(currentUser?.id, projectId))
  const [saveName, setSaveName] = useState('')
  const listRef = useRef(null)
  const readRequest = useRef(null)
  const tableRequest = useRef(null)
  const { documents } = useSpecDocuments(projectId, can('read'))
  const documentById = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents])

  useEffect(() => setDraft(filters.q), [filters.q])
  useEffect(
    () => setSaved(readSavedSearches(currentUser?.id, projectId)),
    [currentUser?.id, projectId],
  )

  // Süzgeç değişimi kutudaki GÜNCEL metni de gönderir: kutu daha yeni (gönderilmemiş) metni
  // gösterirken son gönderilen sorgu yeniden çalışmasın.
  const setFilters = useCallback(
    (next) =>
      setParams(paramsFromFilters({ ...filters, q: draft.trim(), ...next }), { replace: true }),
    [filters, draft, setParams],
  )

  // Süzgeç/sorgu değişince yeni arama (önceki istek iptal edilir).
  const key = JSON.stringify(filters)
  const state = searchResult?.key === key ? searchResult : EMPTY_SEARCH
  useLayoutEffect(() => () => tableRequest.current?.abort(), [key])
  useEffect(() => {
    setTableError(null)
    if (!filters.q.trim() || !projectId) {
      setState(null)
      return undefined
    }
    const ctl = new AbortController()
    readRequest.current = ctl
    setState({ ...EMPTY_SEARCH, key, status: 'loading' })
    const call =
      filters.scope === 'all'
        ? (p, o) => searchEverywhere(p, o)
        : (p, o) => searchProject(projectId, p, o)
    call(searchParams(filters), { signal: ctl.signal, expectedActorId: currentUser?.id })
      .then((res) => {
        if (!ctl.signal.aborted)
          setState({
            key,
            status: 'ready',
            items: res.items || [],
            counts: res.counts || {},
            total: res.total ?? (res.items || []).length,
            similar: res.similar === true,
            next: res.nextCursor || null,
          })
      })
      .catch((e) => {
        if (ctl.signal.aborted || isAbort(e)) return
        setState({
          key,
          status: 'error',
          items: [],
          counts: {},
          total: 0,
          next: null,
          error: e,
        })
      })
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, projectId, currentUser?.id, attempt])

  const loadMore = async () => {
    const ctl = readRequest.current
    if (!state.next || !ctl || ctl.signal.aborted) return
    setState((s) => ({ ...s, status: 'more' }))
    try {
      const call =
        filters.scope === 'all'
          ? searchEverywhere
          : (p, options) => searchProject(projectId, p, options)
      const res = await call(searchParams({ ...filters, cursor: state.next }), {
        signal: ctl.signal,
        expectedActorId: currentUser?.id,
      })
      if (ctl.signal.aborted) return
      setState((s) => ({
        ...s,
        status: 'ready',
        items: [...s.items, ...(res.items || [])],
        next: res.nextCursor || null,
      }))
    } catch (e) {
      if (ctl.signal.aborted || isAbort(e)) return
      setState((s) => ({ ...s, status: 'error', error: e }))
    }
  }

  const open = (r) => {
    const link = resultLink(r)
    if (!link) return
    if (r.projectId && r.projectId !== projectId) {
      // Başka projenin sonucu: o projenin çalışma alanına git.
      navigate(`${projectPath(r.projectId, link.page)}${link.search ? `?${link.search}` : ''}`)
      return
    }
    navigate(`${projectPath(projectId, link.page)}${link.search ? `?${link.search}` : ''}`)
  }

  const openTable = async ({ result, query }) => {
    const search = readRequest.current
    if (!search || search.signal.aborted) return
    tableRequest.current?.abort()
    const request = new AbortController()
    tableRequest.current = request
    const current = () =>
      !request.signal.aborted && readRequest.current === search && !search.signal.aborted
    setTableError(null)
    try {
      const page = await tablePageFor(result, projectId, {
        signal: request.signal,
        expectedActorId: currentUser?.id,
      })
      if (!current()) return
      if (page) navigate(searchTablePath(result.projectId, page, query))
      else setTableError(t('nav2.search.error'))
    } catch {
      if (current()) setTableError(t('nav2.search.error'))
    }
  }

  const onSubmit = (e) => {
    e.preventDefault()
    setFilters({ q: draft.trim() })
  }
  const toggleType = (ty) =>
    setFilters({
      types: filters.types.includes(ty)
        ? filters.types.filter((x) => x !== ty)
        : [...filters.types, ty],
    })

  // Sonuçlar arasında Yukarı/Aşağı/Home/End ile gezinme.
  const onListKey = (e) => {
    const rows = [...(listRef.current?.querySelectorAll('[data-result]') || [])]
    const at = rows.indexOf(document.activeElement)
    let to = null
    if (e.key === 'ArrowDown') to = rows[Math.min(rows.length - 1, at + 1)]
    else if (e.key === 'ArrowUp') to = rows[Math.max(0, at - 1)]
    else if (e.key === 'Home') to = rows[0]
    else if (e.key === 'End') to = rows[rows.length - 1]
    if (to) {
      e.preventDefault()
      to.focus()
    }
  }

  const allProjects = filters.scope === 'all'
  const tableTargets = searchTableTargets(state.items, projectId, allProjects)

  const doSave = (e) => {
    e.preventDefault()
    setSaved(
      saveSearch(currentUser?.id, projectId, {
        name: saveName,
        q: filters.q,
        filters: {
          types: filters.types,
          doc: filters.doc,
          status: filters.status,
          level: filters.level,
          scope: filters.scope,
        },
      }),
    )
    setSaveName('')
  }

  const busy = state.status === 'loading'
  const fold = useFilterFold('md')
  const activeFilters =
    filters.types.length +
    [filters.doc, filters.status, filters.level, allProjects].filter(Boolean).length
  return (
    <div className="space-y-3" data-testid="search-page">
      <div className="gx-page-bar">
        <HeadingHelp
          title={t('nav2.search.title')}
          help={`${t('nav2.search.sub')} ${t('nav2.search.syntax')}`}
        >
          <h1 className="text-base font-bold tracking-tight text-ui-text">
            {t('nav2.search.title')}
          </h1>
        </HeadingHelp>
        <FilterFoldButton fold={fold} count={activeFilters} className="ml-auto" />
        <form
          role="search"
          onSubmit={onSubmit}
          className="flex min-w-0 flex-1 basis-72 flex-wrap items-center gap-2"
        >
          <Input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={t('nav2.search.input')}
            data-ot-arama=""
            placeholder={t('nav2.search.placeholder')}
            data-testid="search-input"
            className="!h-[--ui-h-bar] min-w-0 flex-1"
          />
          <Button type="submit" className="!h-[--ui-h-bar]" data-testid="search-submit">
            {t('nav2.search.go')}
          </Button>
        </form>
      </div>

      <div className="grid items-start gap-3 md:grid-cols-[16rem_minmax(0,1fr)]">
        <aside
          id={fold.id}
          aria-label={t('nav2.search.filters')}
          className={`card grid grid-cols-2 content-start gap-3 p-4 md:grid-cols-1 ${fold.className}`}
        >
          <fieldset className="max-md:col-span-2">
            <legend className="mb-1 text-xs font-semibold text-ui-text-2">
              {t('nav2.search.f.scope')}
            </legend>
            <div className="flex flex-wrap gap-x-3 text-[13px]">
              {['project', 'all'].map((sc) => (
                <label key={sc} className="flex min-h-6 cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="scope"
                    checked={filters.scope === sc}
                    onChange={() => setFilters({ scope: sc })}
                    data-testid={`scope-${sc}`}
                  />
                  {t(`nav2.search.scope.${sc}`)}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="max-md:col-span-2">
            <legend className="mb-1 text-xs font-semibold text-ui-text-2">
              {t('nav2.search.f.type')}
            </legend>
            <div className="grid grid-cols-2 gap-x-6 md:grid-cols-1">
              {RESULT_TYPES.filter(
                (ty) =>
                  ty !== 'hazard' ||
                  (hazardModule.enabled && hazardModule.projectId === projectId) ||
                  state.counts.hazard > 0,
              ).map((ty) => (
                <label
                  key={ty}
                  className="flex min-h-6 cursor-pointer items-center gap-2 text-[13px]"
                >
                  <input
                    type="checkbox"
                    checked={filters.types.includes(ty)}
                    onChange={() => toggleType(ty)}
                    data-testid={`type-${ty}`}
                  />
                  <span className="flex-1">{t(`nav2.search.type.${ty}`)}</span>
                  {state.counts[ty] != null && (
                    <span className="text-xs tabular-nums text-ui-text-2">{state.counts[ty]}</span>
                  )}
                </label>
              ))}
            </div>
          </fieldset>

          <Field label={t('nav2.search.f.doc')}>
            <Select
              value={filters.doc}
              onChange={(e) => setFilters({ doc: e.target.value })}
              data-testid="filter-doc"
              disabled={filters.scope === 'all'}
            >
              <option value="">{t('nav2.search.any')}</option>
              {documents.map((d) => (
                <option key={d.id} value={d.code}>
                  {d.code} — {d.title}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('nav2.search.f.status')}>
            <Select
              value={filters.status}
              onChange={(e) => setFilters({ status: e.target.value })}
              data-testid="filter-status"
            >
              <option value="">{t('nav2.search.any')}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`nav2.search.status.${s}`)}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('nav2.search.f.level')}>
            <Select
              value={filters.level}
              onChange={(e) => setFilters({ level: e.target.value })}
              data-testid="filter-level"
            >
              <option value="">{t('nav2.search.any')}</option>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {t(`nav2.search.level.${l}`)}
                </option>
              ))}
            </Select>
          </Field>

          <section aria-labelledby="saved-h" className="max-md:col-span-2">
            <h2 id="saved-h" className="mb-1 text-xs font-semibold text-ui-text-2">
              {t('nav2.search.saved')}
            </h2>
            {saved.length === 0 && (
              <p className="text-xs text-ui-text-2">{t('nav2.search.savedNone')}</p>
            )}
            <ul className="space-y-1">
              {saved.map((s) => (
                <li key={s.id} className="flex items-center gap-1" data-testid="saved-search">
                  <button
                    type="button"
                    onClick={() =>
                      setParams(
                        paramsFromFilters({
                          q: s.q,
                          types: s.filters?.types || [],
                          doc: s.filters?.doc || '',
                          status: s.filters?.status || '',
                          level: s.filters?.level || '',
                          scope: s.filters?.scope || 'project',
                        }),
                        { replace: true },
                      )
                    }
                    className="ui-focus min-w-0 flex-1 truncate rounded py-1 text-left text-[13px] text-ui-text-2 hover:text-ui-text"
                    title={s.q}
                  >
                    {s.name}
                  </button>
                  <IconButton
                    label={t('nav2.search.savedDelete', { name: s.name })}
                    onClick={() => setSaved(deleteSavedSearch(currentUser?.id, projectId, s.id))}
                    className="-mr-[9px]"
                  >
                    <IconClose size={14} />
                  </IconButton>
                </li>
              ))}
            </ul>
            {filters.q.trim() && (
              <form onSubmit={doSave} className="mt-2 flex gap-2">
                <Input
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  aria-label={t('nav2.search.saveName')}
                  placeholder={t('nav2.search.saveName')}
                  data-testid="save-name"
                  className="min-w-0 flex-1"
                />
                <Button type="submit" disabled={!saveName.trim()} data-testid="save-submit">
                  {t('nav2.search.save')}
                </Button>
              </form>
            )}
          </section>
        </aside>

        <section
          aria-label={t('nav2.search.results')}
          aria-busy={busy}
          className="card min-w-0 overflow-hidden"
        >
          <div className={state.status === 'idle' ? 'sr-only' : LIST_HEAD}>
            <p role="status" data-testid="search-status" className="text-[13px] text-ui-text-2">
              {busy
                ? t('nav2.search.searching')
                : state.status === 'ready'
                  ? t('nav2.search.count', { n: state.total })
                  : ''}
            </p>
            {tableTargets.length > 0 && (
              <div className="-my-1 ml-auto">
                <Menu
                  label={t('nav2.search.openTable')}
                  align="end"
                  buttonProps={{ 'data-testid': 'search-open-table', 'data-icon-only': '' }}
                  triggerClassName="ui-focus inline-flex h-8 items-center rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
                  trigger={
                    <>
                      <BAR_ICONS.table size={16} />
                      {t('nav2.search.openTable')}
                    </>
                  }
                  items={tableTargets.map((target) => {
                    const { result, count, part } = target
                    const local = result.projectId === projectId
                    const page = local ? resultLink(result)?.page : null
                    const name = page
                      ? t(`nav2.search.table.${page}`)
                      : result.subtype || t(`nav2.search.type.${result.type}`)
                    return {
                      key: target.key,
                      label: [
                        allProjects && (result.projectName || result.projectId),
                        name,
                        t('nav2.search.count', { n: count }),
                        part,
                      ]
                        .filter(Boolean)
                        .join(' · '),
                      testId: page ? `open-table-${page}` : undefined,
                      onSelect: () => openTable(target),
                    }
                  })}
                />
              </div>
            )}
          </div>

          {tableError && (
            <p role="alert" className="border-b border-ui-line px-4 py-3 text-[13px] text-ui-err">
              {tableError}
            </p>
          )}
          {busy && <SkeletonRows label={t('nav2.search.searching')} />}
          {state.status === 'error' && (
            <LoadError
              error={state.error}
              title={t('nav2.search.error')}
              onRetry={state.items.length === 0 ? () => setAttempt((n) => n + 1) : null}
            />
          )}
          {state.status === 'idle' && (
            <EmptyState
              icon={<IconSearch size={32} />}
              title={t('nav2.search.start')}
              hint={t('nav2.search.startHint')}
            />
          )}
          {state.status === 'ready' && state.items.length === 0 && (
            <EmptyState
              icon={<IconSearch size={32} />}
              title={t('nav2.search.none')}
              hint={t('nav2.search.noneHint')}
            />
          )}
          {state.similar && state.items.length > 0 && (
            <p
              data-testid="search-similar"
              className="border-b border-ui-line px-4 py-3 text-[13px] text-ui-text-2"
            >
              {t('nav2.search.similar')}
            </p>
          )}
          {state.items.length > 0 && (
            <ol
              ref={listRef}
              onKeyDown={onListKey}
              aria-label={t('nav2.search.results')}
              className={ROWS}
            >
              {state.items.map((r) => (
                <ResultRow
                  key={`${r.projectId}:${r.type}:${r.id}`}
                  r={r}
                  doc={r.type === 'document' ? documentById.get(r.id) : null}
                  onOpen={open}
                  onFilter={setFilters}
                  showProject={filters.scope === 'all'}
                  t={t}
                />
              ))}
            </ol>
          )}
          {state.next && (
            <div className="border-t border-ui-line px-4 py-3 text-center">
              <Button
                onClick={loadMore}
                loading={state.status === 'more'}
                data-testid="search-more"
              >
                {t('nav2.search.more')}
              </Button>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

export default function SearchPage() {
  const { activeProjectId } = useProject()
  const scope = useReadAccessScope(activeProjectId)
  return <ProjectSearch key={scope.key} projectId={activeProjectId} />
}
