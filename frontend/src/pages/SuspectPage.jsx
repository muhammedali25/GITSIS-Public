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
import { Badge, Button, EmptyState, Select, SkeletonRows } from '../components/ui/index.js'
import { IconAlert } from '../components/common/Icons.jsx'
import SuspectDot from '../components/trace-visuals/SuspectDot.jsx'
import SuspectClearDialog from '../components/suspect/SuspectClearDialog.jsx'
import {
  SIDES,
  canClearLink,
  clearBody,
  causeDepthKey,
  openCauseCount,
} from '../components/suspect/suspectUtils.js'
import { clearSuspectBulk, listChangeRequests, listSuspects } from '../services/changeService.js'
import { getItemVersionDiff } from '../services/docBaselineService.js'
import {
  ApprovalChange,
  AttributeChanges,
  FieldChangeView,
} from '../components/baselines/FieldChanges.jsx'
import { formatDateTime } from '../utils/format.js'
import { errorText } from '../utils/errors.js'
import { emitApiError, emitNotice } from '../utils/notify.js'
import { linkNameOf, linkTypeLabel } from '../utils/valueLabels.js'

const PAGE = 100

function ItemChip({ item }) {
  if (!item) return null
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">{item.code}</span>
      <span className="truncate text-[12px] text-ui-text-2" title={item.title}>
        {item.title}
      </span>
    </span>
  )
}

/** Nedenin iki sürümü arasındaki alan farkı (sürüm farkı ucu; Sürümler sekmesiyle aynı çizim). */
function CauseDiff({ projectId, cause, t }) {
  const [state, setState] = useState({ loading: true, diff: null, error: '' })
  const kind = cause.originType === 'testcase' ? 'testcase' : 'requirement'
  useEffect(() => {
    let stop = false
    getItemVersionDiff(projectId, kind, cause.originId, {
      from: cause.fromVersion,
      to: cause.toVersion,
    })
      .then((diff) => !stop && setState({ loading: false, diff, error: '' }))
      .catch(
        (e) =>
          !stop &&
          setState({ loading: false, diff: null, error: errorText(e, t, t('ec.sx.diffError')) }),
      )
    return () => {
      stop = true
    }
  }, [projectId, kind, cause.originId, cause.fromVersion, cause.toVersion, t])
  const { loading, diff, error } = state
  return (
    <div
      className="mt-1 w-full space-y-2 rounded-md border border-ui-line bg-ui-surface-2 p-2"
      data-testid={`sx-cause-diff-${cause.id}`}
    >
      {loading && (
        <p role="status" className="text-[12px] text-ui-text-3">
          {t('app.loading')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[12px] text-ui-err">
          {error}
        </p>
      )}
      {diff && !diff.fields?.length && !diff.attributes?.length && !diff.approval && (
        <p className="text-[12px] text-ui-text-3">{t('bl.ver.noDiff')}</p>
      )}
      {diff && (
        <>
          {(diff.fields || []).map((f) => (
            <FieldChangeView key={f.field} fc={f} entityType={kind} />
          ))}
          <AttributeChanges attributes={diff.attributes} />
          <ApprovalChange approval={diff.approval} />
        </>
      )}
    </div>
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
      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-ui-text-2"
    >
      {!disabled && (
        <label className="ui-check-hit">
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            aria-label={t('sx.cause.select', { code: cause.originCode })}
            data-testid={`sx-cause-select-${cause.id}`}
          />
        </label>
      )}
      <span className="font-mono font-bold text-ui-text">{cause.originCode}</span>
      {versions &&
        (diffable ? (
          <button
            type="button"
            className="ui-focus rounded tabular-nums text-ui-accent-soft-fg underline"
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
      <span className="text-ui-text-3">
        {cause.changedByName || cause.changedBy
          ? `${cause.changedByName || cause.changedBy} · `
          : ''}
        {formatDateTime(cause.changedAt)}
      </span>
      <Badge
        tone={causeDepthKey(cause) === 'transitive' ? 'violet' : 'neutral'}
        title={(cause.path || []).join(' → ')}
      >
        {causeDepthKey(cause) === 'transitive'
          ? t('sx.cause.transitive', { n: cause.depth })
          : t('sx.cause.direct')}
      </Badge>
      {cause.changeRequestId && (
        <Badge tone="info" glyph="⇄" data-testid={`sx-cause-cr-${cause.id}`}>
          {crCode || t('sx.cause.cr')}
        </Badge>
      )}
      {open && diffable && <CauseDiff projectId={projectId} cause={cause} t={t} />}
    </li>
  )
}

export default function SuspectPage({ focusId = null }) {
  const { t } = useLang()
  const { projectId, refresh } = useApp()
  const { can, isProjectLead } = useAuth()
  const [filters, setFilters] = useState({
    type: '',
    side: '',
    originId: '',
    changeRequestId: '',
    itemId: focusId || '',
  })
  const [state, setState] = useState({ loading: true, error: null, res: null, rows: [] })
  const [crs, setCrs] = useState([])
  const [pickedLinks, setPickedLinks] = useState(() => new Set())
  const [pickedCauses, setPickedCauses] = useState(() => new Set())
  const [dialog, setDialog] = useState(null) // { linkIds, causeIds }
  const [more, setMore] = useState(false)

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
  const origins = useMemo(() => {
    const m = new Map()
    for (const r of state.rows)
      for (const c of r.causes || []) if (c.originId) m.set(c.originId, c.originCode)
    return [...m.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])))
  }, [state.rows])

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
    <div className="mx-auto max-w-[1400px] space-y-4" data-testid="suspect-page">
      <div className="gx-page-bar">
        <HeadingHelp title={t('nav.suspect')} help={t('sx.sub')}>
          <h2 className="flex items-center gap-2 text-base font-bold text-ui-text">
            <IconAlert size={20} className="text-ui-warn" />
            {t('nav.suspect')}
          </h2>
        </HeadingHelp>
        <div className="ml-auto flex items-center gap-2 rounded-lg bg-ui-warn-bg px-2 py-1">
          <div className="text-base font-extrabold text-ui-warn" data-testid="sx-total">
            {res?.total ?? 0}
          </div>
          <div className="text-xs font-semibold uppercase text-ui-text-3">
            {t('suspect.totalSuffix')}
          </div>
        </div>
      </div>

      {summary && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="sx-summary">
          {Object.entries(summary.byType || {}).map(([type, n]) => (
            <button
              key={type}
              type="button"
              aria-pressed={filters.type === type}
              onClick={() => setFilters((f) => ({ ...f, type: f.type === type ? '' : type }))}
              data-testid={`sx-type-${type}`}
              className={`ui-focus inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                filters.type === type
                  ? 'border-ui-warn bg-ui-warn-bg text-ui-warn'
                  : 'border-ui-field text-ui-text-2 hover:bg-ui-surface-3'
              }`}
            >
              {linkTypeLabel(type, t)} <span className="tabular-nums opacity-70">{n}</span>
            </button>
          ))}
          <span className="ml-2 text-[12px] text-ui-text-3">
            {t('sx.bySide', {
              source: summary.bySide?.source ?? 0,
              target: summary.bySide?.target ?? 0,
              both: summary.bySide?.both ?? 0,
            })}
          </span>
        </div>
      )}

      {filters.itemId && (
        <div
          className="flex flex-wrap items-center gap-3 rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2 text-[13px]"
          data-testid="sx-item-filter"
        >
          <span className="text-ui-text-2">{t('sx.itemFilter')}</span>
          {counts && (
            <ul className="flex flex-wrap gap-1.5" data-testid="sx-counts">
              {['fromChildren', 'fromParent', 'verifies', 'linked'].map((k) => (
                <li key={k}>
                  <Badge tone={counts[k] ? 'warn' : 'neutral'} data-testid={`sx-count-${k}`}>
                    {t(`sx.count.${k}`, { n: counts[k] ?? 0 })}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <Button
            size="sm"
            className="ml-auto"
            onClick={() => setFilters((f) => ({ ...f, itemId: '' }))}
            data-testid="sx-item-clear"
          >
            {t('sx.itemFilter.clear')}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3" data-testid="sx-filters">
        <label className="text-xs font-semibold text-ui-text-2">
          {t('sx.filter.side')}
          <Select
            value={filters.side}
            onChange={(e) => setFilters((f) => ({ ...f, side: e.target.value }))}
            data-testid="sx-filter-side"
            className="mt-1 w-44"
          >
            <option value="">{t('sx.filter.all')}</option>
            {SIDES.map((s) => (
              <option key={s} value={s}>
                {t(`sx.side.${s}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs font-semibold text-ui-text-2">
          {t('sx.filter.origin')}
          <Select
            value={filters.originId}
            onChange={(e) => setFilters((f) => ({ ...f, originId: e.target.value }))}
            data-testid="sx-filter-origin"
            className="mt-1 w-44"
          >
            <option value="">{t('sx.filter.all')}</option>
            {origins.map(([id, code]) => (
              <option key={id} value={id}>
                {code}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs font-semibold text-ui-text-2">
          {t('sx.filter.cr')}
          <Select
            value={filters.changeRequestId}
            onChange={(e) => setFilters((f) => ({ ...f, changeRequestId: e.target.value }))}
            data-testid="sx-filter-cr"
            className="mt-1 w-52"
          >
            <option value="">{t('sx.filter.all')}</option>
            {crs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
              </option>
            ))}
          </Select>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[12px] text-ui-text-3" aria-live="polite">
            {t('sx.selected', { n: selectedCount })}
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={selectedCount === 0}
            onClick={() => openDialog([...pickedLinks], [...pickedCauses])}
            data-testid="sx-clear-selected"
          >
            {t('sx.clearSelected')}
          </Button>
        </div>
      </div>

      {state.loading && rows.length === 0 ? (
        <SkeletonRows rows={6} label={t('app.loading')} />
      ) : state.error ? (
        <EmptyState
          title={errorText(state.error, t)}
          action={<Button onClick={load}>{t('app.retry')}</Button>}
        />
      ) : rows.length === 0 ? (
        <EmptyState title={t('suspect.empty')} hint={t('suspect.emptySub')} />
      ) : (
        <ul className="space-y-2" data-testid="sx-list">
          {rows.map((row) => {
            const ok = allowed(row)
            return (
              <li
                key={row.linkId}
                data-testid={`sx-row-${row.linkId}`}
                className="rounded-lg border border-ui-line border-l-4 border-l-ui-warn bg-ui-surface px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {ok && (
                    <label className="ui-check-hit">
                      <input
                        type="checkbox"
                        checked={pickedLinks.has(row.linkId)}
                        onChange={() => toggleLink(row.linkId)}
                        aria-label={t('sx.row.select', { from: row.from?.code, to: row.to?.code })}
                        data-testid={`sx-link-select-${row.linkId}`}
                      />
                    </label>
                  )}
                  <SuspectDot />
                  <Badge tone="warn" glyph="!">
                    {linkNameOf(row.type, row.linkTypeNameTr, t)}
                  </Badge>
                  <ItemChip item={row.from} />
                  <span aria-hidden="true" className="text-ui-text-3">
                    →
                  </span>
                  <ItemChip item={row.to} />
                  {row.legacy && (
                    <Badge tone="neutral" title={t('sx.legacy.hint')}>
                      {t('sx.legacy')}
                    </Badge>
                  )}
                  <span className="ml-auto flex items-center gap-2">
                    {(row.reviewers || []).length > 0 && (
                      <span
                        className="text-xs text-ui-text-3"
                        data-testid={`sx-reviewers-${row.linkId}`}
                      >
                        {t('sx.reviewers')}: {row.reviewers.map((r) => r.name).join(', ')}
                      </span>
                    )}
                    {ok && (
                      <Button
                        size="sm"
                        onClick={() => openDialog([row.linkId], [])}
                        data-testid={`sx-clear-link-${row.linkId}`}
                      >
                        {t('sx.clearLink')}
                      </Button>
                    )}
                  </span>
                </div>
                <ul className="mt-1.5 space-y-0.5 pl-1" aria-label={t('sx.causes')}>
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
                    <li className="text-[12px] text-ui-text-3">{t('sx.legacy.hint')}</li>
                  )}
                  {row.hiddenCauses > 0 && (
                    <li
                      className="text-[12px] text-ui-text-3"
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
        <Button loading={more} onClick={loadMore} data-testid="sx-more">
          {t('ie.table.more')}
        </Button>
      )}

      <SuspectClearDialog
        open={Boolean(dialog)}
        scope={dialog ? { links: dialog.linkIds.length, causes: dialog.causeIds.length } : null}
        onClose={() => setDialog(null)}
        onConfirm={confirm}
      />
    </div>
  )
}
