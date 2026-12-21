// ============================================================================
//  ChangeRequestList.jsx — Değişiklik talepleri listesi (12 §5.3): kod, başlık, durum, öncelik,
//  kategori, köken, sorumlu, hedef sayısı, güncelleme. Durum / "açık" / "bana ait" süzgeçleri
//  sunucuda, öncelik ve kategori süzgeçleri yüklenen sayfada uygulanır; arama kod ve başlıktadır.
//  Süzgeçler dışarıdan (`filters` + `onFilters`) yönetilir: sayfa bunu URL'ye yazar.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, EmptyState, SearchInput, Select, SkeletonRows } from '../ui/index.js'
import {
  CR_CATEGORIES,
  CR_PRIORITIES,
  CR_STATUSES,
  listChangeRequests,
} from '../../services/changeService.js'
import { formatDateTime } from '../../utils/format.js'
import { errorText } from '../../utils/errors.js'
import { PriorityChip, StatusChip } from './CrBadges.jsx'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { copyToClipboard } from '../../utils/unsavedText.js'
import { emitNotice } from '../../utils/notify.js'

const PAGE = 50

export default function ChangeRequestList({
  projectId,
  filters,
  onFilters,
  onOpen,
  onCreate,
  canCreate,
  reloadKey = 0,
  headerExtra = null,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { personnel } = useApp()
  const [state, setState] = useState({ loading: true, error: null, res: null, rows: [] })
  const [more, setMore] = useState(false)
  const [q, setQ] = useState(filters.q)
  const debounce = useRef(null)
  useEffect(() => setQ(filters.q), [filters.q])

  const params = useMemo(() => {
    const p = { limit: PAGE }
    if (filters.status) p.status = filters.status
    if (filters.open) p.open = 'true'
    if (filters.mine) p.mine = 'true'
    if (filters.ownerId) p.ownerId = filters.ownerId
    if (filters.q) p.q = filters.q
    return p
  }, [filters.status, filters.open, filters.mine, filters.ownerId, filters.q])

  const load = useCallback(async () => {
    if (!projectId) return
    setState((s) => ({ ...s, loading: true, error: null }))
    try {
      const res = await listChangeRequests(projectId, params)
      setState({ loading: false, error: null, res, rows: res.data || [] })
    } catch (error) {
      setState({ loading: false, error, res: null, rows: [] })
    }
  }, [projectId, params])
  useEffect(() => {
    load()
  }, [load, reloadKey])

  const loadMore = async () => {
    if (state.res?.nextOffset == null) return
    setMore(true)
    try {
      const res = await listChangeRequests(projectId, { ...params, offset: state.res.nextOffset })
      setState((s) => ({ ...s, res, rows: [...s.rows, ...(res.data || [])] }))
    } finally {
      setMore(false)
    }
  }

  const names = useMemo(() => new Map((personnel || []).map((p) => [p.id, p.name])), [personnel])
  const rows = state.rows.filter(
    (r) =>
      (!filters.priority || r.priority === filters.priority) &&
      (!filters.category || r.category === filters.category),
  )
  const setQuery = (v) => {
    setQ(v)
    clearTimeout(debounce.current)
    debounce.current = setTimeout(() => onFilters({ ...filters, q: v }), 300)
  }
  useEffect(() => () => clearTimeout(debounce.current), [])
  const filterFromRow = (patch) => {
    clearTimeout(debounce.current)
    if (patch) onFilters({ ...filters, q, ...patch })
    else {
      setQ('')
      onFilters({
        status: '',
        open: false,
        mine: false,
        ownerId: '',
        priority: '',
        category: '',
        q: '',
      })
    }
  }
  const actions = (r) => [
    { key: 'open', label: en ? 'Open Request' : 'Talebi Aç', onSelect: () => onOpen(r.id) },
    r.code && {
      key: 'copy',
      label: en ? 'Copy Request Code' : 'Talep Kodunu Kopyala',
      onSelect: async () => {
        const ok = await copyToClipboard(r.code)
        emitNotice('toast.raw', ok ? 'success' : 'error', {
          text: ok
            ? en
              ? 'Code copied.'
              : 'Kod kopyalandı.'
            : en
              ? 'Could not copy the code.'
              : 'Kod kopyalanamadı.',
        })
      },
    },
    CR_STATUSES.includes(r.status) && {
      key: 'status',
      separatorBefore: true,
      label: en ? 'Show Same Status' : 'Aynı Durumdakileri Göster',
      disabled: more,
      onSelect: () => filterFromRow({ status: r.status, open: false, mine: false }),
    },
    CR_PRIORITIES.includes(r.priority) && {
      key: 'priority',
      label: en ? 'Filter Loaded Rows by Priority' : 'Yüklenen Satırları Önceliğe Göre Süz',
      onSelect: () => filterFromRow({ priority: r.priority }),
    },
    CR_CATEGORIES.includes(r.category) && {
      key: 'category',
      label: en ? 'Filter Loaded Rows by Category' : 'Yüklenen Satırları Kategoriye Göre Süz',
      onSelect: () => filterFromRow({ category: r.category }),
    },
    {
      key: 'reset',
      label: en ? 'Clear Filters' : 'Süzgeçleri Temizle',
      disabled: more,
      onSelect: () => filterFromRow(null),
    },
  ]
  const th = 'px-3 py-2 font-semibold'
  const scope = filters.mine ? 'mine' : filters.open ? 'open' : filters.status ? 'status' : 'all'

  return (
    <div className="space-y-3" data-testid="cr-list">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-ui-text-2">
          {t('cr.filter.scope')}
          <Select
            value={scope === 'status' ? `s:${filters.status}` : scope}
            onChange={(e) => {
              const v = e.target.value
              const base = { ...filters, status: '', open: false, mine: false }
              if (v === 'open') onFilters({ ...base, open: true })
              else if (v === 'mine') onFilters({ ...base, mine: true })
              else if (v.startsWith('s:')) onFilters({ ...base, status: v.slice(2) })
              else onFilters(base)
            }}
            data-testid="cr-filter-scope"
            className="mt-1 w-52"
          >
            <option value="all">{t('cr.filter.all')}</option>
            <option value="open">{t('cr.filter.open')}</option>
            <option value="mine">{t('cr.filter.mine')}</option>
            {CR_STATUSES.map((s) => (
              <option key={s} value={`s:${s}`}>
                {t(`cr.status.${s}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs font-semibold text-ui-text-2">
          {t('cr.field.priority')}
          <Select
            value={filters.priority}
            onChange={(e) => onFilters({ ...filters, priority: e.target.value })}
            data-testid="cr-filter-priority"
            className="mt-1 w-36"
          >
            <option value="">{t('cr.filter.all')}</option>
            {CR_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t(`cr.priority.${p}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs font-semibold text-ui-text-2">
          {t('cr.field.category')}
          <Select
            value={filters.category}
            onChange={(e) => onFilters({ ...filters, category: e.target.value })}
            data-testid="cr-filter-category"
            className="mt-1 w-40"
          >
            <option value="">{t('cr.filter.all')}</option>
            {CR_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`cr.category.${c}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs font-semibold text-ui-text-2">
          {t('cr.filter.owner')}
          <Select
            value={filters.ownerId}
            onChange={(e) => onFilters({ ...filters, ownerId: e.target.value })}
            data-testid="cr-filter-owner"
            className="mt-1 w-44"
          >
            <option value="">{t('cr.filter.all')}</option>
            {(personnel || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </label>
        <div className="min-w-[200px] flex-1">
          <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor="cr-search">
            {t('cr.filter.search')}
          </label>
          <SearchInput
            id="cr-search"
            value={q}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('cr.filter.searchPh')}
            data-testid="cr-search"
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
          {headerExtra}
          {canCreate && (
            <Button variant="primary" onClick={onCreate} data-testid="cr-new">
              {t('cr.new')}
            </Button>
          )}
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
        <EmptyState
          title={t('cr.list.empty')}
          hint={t('cr.list.emptyHint')}
          action={
            canCreate ? (
              <Button variant="primary" onClick={onCreate}>
                {t('cr.new')}
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-ui-line bg-ui-surface">
          <table className="w-full min-w-[980px] text-left text-[13px]">
            <caption className="sr-only">{t('cr.title')}</caption>
            <thead className="border-b border-ui-line bg-ui-surface-2 text-[11px] uppercase tracking-wide text-ui-text-3">
              <tr>
                <th scope="col" className={th}>
                  {t('cr.col.code')}
                </th>
                <th scope="col" className={th}>
                  {t('cr.col.title')}
                </th>
                <th scope="col" className={th}>
                  {t('cr.col.status')}
                </th>
                <th scope="col" className={th}>
                  {t('cr.field.priority')}
                </th>
                <th scope="col" className={th}>
                  {t('cr.field.category')}
                </th>
                <th scope="col" className={th}>
                  {t('cr.field.origin')}
                </th>
                <th scope="col" className={th}>
                  {t('cr.field.owner')}
                </th>
                <th scope="col" className={`${th} text-right`}>
                  {t('cr.col.targets')}
                </th>
                <th scope="col" className={th}>
                  {t('cr.col.updated')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {rows.map((r) => (
                <tr
                  {...actionTarget}
                  key={r.id}
                  data-testid={`cr-row-${r.id}`}
                  className="hover:bg-ui-surface-2"
                >
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      data-context-delegate=""
                      onClick={() => onOpen(r.id)}
                      className="whitespace-nowrap ui-focus rounded font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
                    >
                      {r.code}
                    </button>
                  </td>
                  <td className="max-w-[320px] px-3 py-2 text-ui-text">
                    <button
                      type="button"
                      data-context-delegate=""
                      onClick={() => onOpen(r.id)}
                      className="ui-focus block max-w-full truncate rounded text-left hover:underline"
                    >
                      {r.title}
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <StatusChip status={r.status} />
                  </td>
                  <td className="px-3 py-2">
                    <PriorityChip priority={r.priority} />
                  </td>
                  <td className="px-3 py-2 text-ui-text-2">{t(`cr.category.${r.category}`)}</td>
                  <td className="px-3 py-2 text-ui-text-2">{t(`cr.origin.${r.originKind}`)}</td>
                  <td className="px-3 py-2 text-ui-text-2">{names.get(r.ownerId) || '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.targetCount ?? 0}</td>
                  <td className="px-3 py-2 text-xs text-ui-text-3">
                    <ContextActions label={r.code || r.title} items={actions(r)} />
                    {formatDateTime(r.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {state.res?.nextOffset != null && (
        <Button loading={more} onClick={loadMore} data-testid="cr-more">
          {t('ie.table.more')}
        </Button>
      )}
    </div>
  )
}
