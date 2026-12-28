import HeadingHelp from '../components/common/HeadingHelp.jsx'
// ============================================================================
//  SuspectPage.jsx — Şüpheli bağlar (12 §4, §10.4). `GET /suspects` ile iki ucu da okunabilir
//  şüpheli bağlar NEDENLERİYLE listelenir: kaynak öğe, sürüm (n → m), kim, ne zaman, doğrudan ya da
//  zincirleme (derinlik / yol), değişiklik talebi. Süzgeçler: bağ tipi, taraf, kaynak öğe, talep.
//  Temizleme: seçili NEDENLER (kısmi) ya da seçili bağlar (toplu); gerekçe zorunlu, çözüm
//  (Etkilenmiyor / Güncellendi). Satır sayaçları (`counts`) kayıt satırı rozetleriyle aynıdır.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { Button, EmptyState, Select, SkeletonRows } from '../components/ui/index.js'
import LoadError from '../components/common/LoadError.jsx'
import { IconLink } from '../components/common/Icons.jsx'
import { ROWS } from '../components/common/pageClasses.js'
import FilterFoldButton, { useFilterFold } from '../components/common/FilterFold.jsx'
import SuspectDot from '../components/trace-visuals/SuspectDot.jsx'
import SuspectClearDialog from '../components/suspect/SuspectClearDialog.jsx'
import CauseDiff from '../components/suspect/CauseDiff.jsx'
import {
  SIDES,
  canClearLink,
  clearBody,
  causeDepthKey,
  openCauseCount,
} from '../components/suspect/suspectUtils.js'
import { clearSuspectBulk, listChangeRequests, listSuspects } from '../services/changeService.js'
import { formatDateTime } from '../utils/format.js'
import { emitApiError, emitNotice } from '../utils/notify.js'
import { linkNameOf, linkTypeLabel } from '../utils/valueLabels.js'
import { LINK_TYPE } from '../utils/constants.js'

const PAGE = 100
const NO_FILTERS = { type: '', side: '', originId: '', changeRequestId: '', itemId: '' }
/** Bu bağlar alttan üste okunur: alt madde üst maddeyi karşılar, test gereksinimi doğrular. */
const READ_UPWARD = [LINK_TYPE.SATISFIES, LINK_TYPE.VERIFIES]
const endsOf = (row) => (READ_UPWARD.includes(row.type) ? [row.to, row.from] : [row.from, row.to])

function ItemChip({ item }) {
  if (!item) return null
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="font-mono text-xs text-ui-text-2">{item.code}</span>
      <span className="truncate text-[13px] text-ui-text" title={item.title}>
        {item.title}
      </span>
    </span>
  )
}

function CauseLine({ cause, checked, onToggle, disabled, crCode, projectId, t }) {
  const [open, setOpen] = useState(false)
  const versions =
    cause.fromVersion != null && cause.toVersion != null
      ? t('sx.cause.versions', { from: cause.fromVersion, to: cause.toVersion })
      : null
  // Fark yalnız iki sürüm ve kaynak öğe biliniyorsa açılabilir.
  const diffable = Boolean(versions && cause.originId && projectId)
  return (
    <li
      data-testid={`sx-cause-${cause.id}`}
      className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ui-text-2"
    >
      {!disabled && (
        <label className="ui-check-hit -mr-1">
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            aria-label={t('sx.cause.select', { code: cause.originCode })}
            data-testid={`sx-cause-select-${cause.id}`}
          />
        </label>
      )}
      <span className="font-mono text-xs">{cause.originCode}</span>
      {versions &&
        (diffable ? (
          <button
            type="button"
            className="ui-focus rounded tabular-nums text-ui-accent-soft-fg hover:underline"
            aria-expanded={open}
            aria-label={`${versions}: ${t(open ? 'ec.sx.diffHide' : 'ec.sx.diffShow')}`}
            title={t(open ? 'ec.sx.diffHide' : 'ec.sx.diffShow')}
            onClick={() => setOpen((o) => !o)}
            data-testid={`sx-cause-versions-${cause.id}`}
          >
            {versions}
          </button>
        ) : (
          <span className="tabular-nums">{versions}</span>
        ))}
      <span>
        {cause.changedByName || cause.changedBy
          ? `${cause.changedByName || cause.changedBy} · `
          : ''}
        {formatDateTime(cause.changedAt)}
      </span>
      <span title={(cause.path || []).join(' → ')}>
        {causeDepthKey(cause) === 'transitive'
          ? t('sx.cause.transitive', { n: cause.depth })
          : t('sx.cause.direct')}
      </span>
      {cause.changeRequestId && (
        <span className="font-mono text-xs" data-testid={`sx-cause-cr-${cause.id}`}>
          {crCode || t('sx.cause.cr')}
        </span>
      )}
      {open && diffable && <CauseDiff projectId={projectId} cause={cause} t={t} />}
    </li>
  )
}

export default function SuspectPage({ focusId = null }) {
  const { t } = useLang()
  const { projectId, refresh } = useApp()
  const { can, isProjectLead } = useAuth()
  const [filters, setFilters] = useState({ ...NO_FILTERS, itemId: focusId || '' })
  const [state, setState] = useState({ loading: true, error: null, res: null, rows: [] })
  const [crs, setCrs] = useState([])
  const [pickedLinks, setPickedLinks] = useState(() => new Set())
  const [pickedCauses, setPickedCauses] = useState(() => new Set())
  const [dialog, setDialog] = useState(null) // { linkIds, causeIds }
  const [more, setMore] = useState(false)
  const fold = useFilterFold()

  useEffect(() => {
    setFilters((f) => ({ ...f, itemId: focusId || '' }))
  }, [focusId])

  const params = useMemo(() => {
    const p = { limit: PAGE }
    for (const k of ['type', 'side', 'originId', 'changeRequestId', 'itemId'])
      if (filters[k]) p[k] = filters[k]
    return p
  }, [filters])

  const load = useCallback(async () => {
    if (!projectId) return
    setState((s) => ({ ...s, loading: true, error: null }))
    try {
      const res = await listSuspects(projectId, params)
      setState({ loading: false, error: null, res, rows: res.data || [] })
      setPickedLinks(new Set())
      setPickedCauses(new Set())
    } catch (error) {
      setState({ loading: false, error, res: null, rows: [] })
    }
  }, [projectId, params])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (!projectId) return
    listChangeRequests(projectId, { limit: 200 })
      .then((r) => setCrs(r.data || []))
      .catch(() => setCrs([]))
  }, [projectId])

  const loadMore = async () => {
    if (state.res?.nextOffset == null) return
    setMore(true)
    try {
      const res = await listSuspects(projectId, { ...params, offset: state.res.nextOffset })
      setState((s) => ({ ...s, res, rows: [...s.rows, ...(res.data || [])] }))
    } catch (e) {
      emitApiError(e)
    } finally {
      setMore(false)
    }
  }

  const crCode = useMemo(() => new Map(crs.map((c) => [c.id, c.code])), [crs])
  // Seçili kaynağın son kaydı temizlenince de kutuda adı kalır, süzgeç sessizce sürmez.
  const [originCode, setOriginCode] = useState('')
  const origins = useMemo(() => {
    const m = new Map()
    for (const r of state.rows)
      for (const c of r.causes || []) if (c.originId) m.set(c.originId, c.originCode)
    if (filters.originId && !m.has(filters.originId)) m.set(filters.originId, originCode)
    return [...m.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])))
  }, [state.rows, filters.originId, originCode])
  const filtered = Object.values(filters).some(Boolean)

  const allowed = (row) => canClearLink(row, { can, isProjectLead })
  const toggle = (setter) => (id) =>
    setter((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const toggleLink = toggle(setPickedLinks)
  const toggleCause = toggle(setPickedCauses)

  const confirm = async ({ reason, resolution }) => {
    const body = clearBody({
      linkIds: dialog.linkIds,
      causeIds: dialog.causeIds,
      reason,
      resolution,
    })
    if (!body) return
    const res = await clearSuspectBulk(projectId, body)
    setDialog(null)
    emitNotice('sx.cleared', 'success', { n: res?.clearedLinks ?? 0, c: res?.causes ?? 0 })
    await load()
    refresh?.()
  }

  const { res, rows } = state
  const summary = res?.summary
  const counts = res?.counts
  const openDialog = (linkIds, causeIds) => setDialog({ linkIds, causeIds })
  const selectedCount = pickedLinks.size + pickedCauses.size

  return (
    <div className="space-y-3" data-testid="suspect-page">
      <div className="gx-page-bar">
        <HeadingHelp title={t('nav.suspect')} help={t('sx.sub')}>
          <h2 className="text-base font-bold tracking-tight text-ui-text">{t('nav.suspect')}</h2>
        </HeadingHelp>
        {res && (
          <p className="text-[13px] text-ui-text-2 max-sm:order-last max-sm:basis-full">
            <span className="tabular-nums" data-testid="sx-total">
              {res.total ?? 0}
            </span>{' '}
            {t(filtered ? 'sx.totalFiltered' : 'suspect.totalSuffix')}
          </p>
        )}
        <FilterFoldButton
          fold={fold}
          count={[filters.side, filters.originId, filters.changeRequestId].filter(Boolean).length}
          className="ml-auto"
        />
      </div>

      {filters.itemId && (
        <div
          className="card flex flex-wrap items-center gap-3 px-4 py-1.5 text-[13px]"
          data-testid="sx-item-filter"
        >
          <span className="text-ui-text-2">{t('sx.itemFilter')}</span>
          {counts && (
            <ul className="flex flex-wrap gap-x-3" data-testid="sx-counts">
              {['fromChildren', 'fromParent', 'verifies', 'linked'].map((k) => (
                <li key={k}>
                  <span className="text-ui-text-2" data-testid={`sx-count-${k}`}>
                    {t(`sx.count.${k}`, { n: counts[k] ?? 0 })}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Button
            className="ml-auto"
            onClick={() => setFilters((f) => ({ ...f, itemId: '' }))}
            data-testid="sx-item-clear"
          >
            {t('sx.itemFilter.clear')}
          </Button>
        </div>
      )}

      <section className="card overflow-hidden" aria-label={t('nav.suspect')}>
        <div
          className={`flex min-h-11 flex-wrap items-center gap-2 border-b border-ui-line px-4 py-1.5 ${selectedCount ? '' : fold.className}`}
          data-testid="sx-filters"
        >
          <div
            id={fold.id}
            className={`grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto [&>*]:sm:!w-52 ${fold.className}`}
          >
            <Select
              aria-label={t('sx.filter.side')}
              value={filters.side}
              onChange={(e) => setFilters((f) => ({ ...f, side: e.target.value }))}
              data-testid="sx-filter-side"
            >
              <option value="">{`${t('sx.filter.side')} · ${t('sx.filter.all')}`}</option>
              {SIDES.map((s) => (
                <option key={s} value={s}>
                  {t(`sx.side.${s}`)}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t('sx.filter.origin')}
              value={filters.originId}
              onChange={(e) => {
                setOriginCode(e.target.selectedOptions[0]?.textContent || '')
                setFilters((f) => ({ ...f, originId: e.target.value }))
              }}
              data-testid="sx-filter-origin"
            >
              <option value="">{`${t('sx.filter.origin')} · ${t('sx.filter.all')}`}</option>
              {origins.map(([id, code]) => (
                <option key={id} value={id}>
                  {code}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t('sx.filter.cr')}
              value={filters.changeRequestId}
              onChange={(e) => setFilters((f) => ({ ...f, changeRequestId: e.target.value }))}
              data-testid="sx-filter-cr"
            >
              <option value="">{`${t('sx.filter.cr')} · ${t('sx.filter.all')}`}</option>
              {crs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </Select>
          </div>
          {selectedCount > 0 && (
            <div className="ml-auto flex items-center gap-3">
              <span className="text-[13px] text-ui-text-2" aria-live="polite">
                {t('sx.selected', { n: selectedCount })}
              </span>
              <Button
                variant="soft"
                onClick={() => openDialog([...pickedLinks], [...pickedCauses])}
                data-testid="sx-clear-selected"
              >
                {t('sx.clearSelected')}
              </Button>
            </div>
          )}
        </div>
        {summary && (Object.keys(summary.byType || {}).length > 0 || filters.type) && (
          <div
            className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b border-ui-line px-4 py-1.5"
            data-testid="sx-summary"
          >
            {/* Seçili tür, son kaydı temizlense de düğme olarak kalır. */}
            {Object.entries({
              ...(filters.type ? { [filters.type]: 0 } : {}),
              ...summary.byType,
            }).map(([type, n]) => (
              <button
                key={type}
                type="button"
                aria-pressed={filters.type === type}
                onClick={() => setFilters((f) => ({ ...f, type: f.type === type ? '' : type }))}
                data-testid={`sx-type-${type}`}
                className={`ui-focus -mx-2 inline-flex h-7 items-center gap-2 rounded-full px-2 text-[13px] ${
                  filters.type === type
                    ? 'bg-ui-accent-soft font-semibold text-ui-accent-soft-fg'
                    : 'text-ui-text-2 hover:text-ui-text'
                }`}
              >
                {linkTypeLabel(type, t)} <span className="tabular-nums">{n}</span>
              </button>
            ))}
            <span className="ml-auto text-[13px] text-ui-text-2">
              {t('sx.bySide', {
                source: summary.bySide?.source ?? 0,
                target: summary.bySide?.target ?? 0,
                both: summary.bySide?.both ?? 0,
              })}
            </span>
          </div>
        )}

        {state.loading && rows.length === 0 ? (
          <SkeletonRows rows={6} label={t('app.loading')} />
        ) : state.error ? (
          <LoadError error={state.error} onRetry={load} testId="sx-error" />
        ) : rows.length === 0 && filtered ? (
          <EmptyState
            icon={<IconLink size={32} />}
            title={t('sx.filter.empty')}
            hint={t('sx.filter.emptySub')}
            action={
              <Button onClick={() => setFilters(NO_FILTERS)} data-testid="sx-filters-clear">
                {t('sx.filter.clear')}
              </Button>
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<IconLink size={32} />}
            title={t('suspect.empty')}
            hint={t('suspect.emptySub')}
          />
        ) : (
          <ul className={ROWS} data-testid="sx-list">
            {rows.map((row) => {
              const ok = allowed(row)
              const [left, right] = endsOf(row)
              return (
                <li key={row.linkId} data-testid={`sx-row-${row.linkId}`} className="px-4 py-2">
                  <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
                    {ok && (
                      <label className="ui-check-hit -ml-1">
                        <input
                          type="checkbox"
                          checked={pickedLinks.has(row.linkId)}
                          onChange={() => toggleLink(row.linkId)}
                          aria-label={t('sx.row.select', { from: left?.code, to: right?.code })}
                          data-testid={`sx-link-select-${row.linkId}`}
                        />
                      </label>
                    )}
                    <SuspectDot size={16} />
                    <span className="text-[13px] font-semibold text-ui-text">
                      {linkNameOf(row.type, row.linkTypeNameTr, t)}
                    </span>
                    <ItemChip item={left} />
                    <span aria-hidden="true" className="text-ui-text-3">
                      →
                    </span>
                    <ItemChip item={right} />
                    {row.legacy && (
                      <span className="text-[13px] text-ui-text-2" title={t('sx.legacy.hint')}>
                        {t('sx.legacy')}
                      </span>
                    )}
                    <span className="ml-auto flex items-center gap-1 max-sm:basis-full max-sm:justify-between max-sm:pl-7">
                      {(row.reviewers || []).length > 0 && (
                        <span
                          className="text-[13px] text-ui-text-2"
                          data-testid={`sx-reviewers-${row.linkId}`}
                        >
                          {t('sx.reviewers')}: {row.reviewers.map((r) => r.name).join(', ')}
                        </span>
                      )}
                      {ok && (
                        <Button
                          variant="ghost"
                          className="-mr-[13px]"
                          onClick={() => openDialog([row.linkId], [])}
                          data-testid={`sx-clear-link-${row.linkId}`}
                        >
                          {t('sx.clearLink')}
                        </Button>
                      )}
                    </span>
                  </div>
                  <ul className="pl-7" aria-label={t('sx.causes')}>
                    {(row.causes || []).map((c) => (
                      <CauseLine
                        key={c.id}
                        cause={c}
                        checked={pickedCauses.has(c.id)}
                        onToggle={() => toggleCause(c.id)}
                        disabled={!ok}
                        crCode={crCode.get(c.changeRequestId)}
                        projectId={projectId}
                        t={t}
                      />
                    ))}
                    {row.legacy && (row.causes || []).length === 0 && (
                      <li className="text-[13px] text-ui-text-2">{t('sx.legacy.hint')}</li>
                    )}
                    {row.hiddenCauses > 0 && (
                      <li
                        className="text-[13px] text-ui-text-2"
                        data-testid={`sx-hidden-${row.linkId}`}
                      >
                        <span aria-hidden="true">🔒 </span>
                        {t('sx.hiddenCauses', { n: row.hiddenCauses })}
                      </li>
                    )}
                  </ul>
                  <span className="sr-only">{openCauseCount(row)}</span>
                </li>
              )
            })}
          </ul>
        )}
        {res?.nextOffset != null && (
          <div className="border-t border-ui-line px-4 py-3 text-center">
            <Button loading={more} onClick={loadMore} data-testid="sx-more">
              {t('ie.table.more')}
            </Button>
          </div>
        )}
      </section>

      <SuspectClearDialog
        open={Boolean(dialog)}
        scope={dialog ? { links: dialog.linkIds.length, causes: dialog.causeIds.length } : null}
        onClose={() => setDialog(null)}
        onConfirm={confirm}
      />
    </div>
  )
}
