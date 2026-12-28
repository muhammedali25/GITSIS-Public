// ============================================================================
//  ChangeRequestList.jsx — Değişiklik talepleri listesi (12 §5.3): kod, başlık, durum, öncelik,
//  kategori, köken, sorumlu, hedef sayısı, güncelleme. Durum / "açık" / "bana ait" süzgeçleri
//  sunucuda, öncelik ve kategori süzgeçleri yüklenen sayfada uygulanır; arama kod ve başlıktadır.
//  Süzgeçler dışarıdan (`filters` + `onFilters`) yönetilir: sayfa bunu URL'ye yazar.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, EmptyState, SearchInput, Select, Skeleton } from '../ui/index.js'
import {
  CR_CATEGORIES,
  CR_PRIORITIES,
  CR_STATUSES,
  listChangeRequests,
} from '../../services/changeService.js'
import { formatDateTime } from '../../utils/format.js'
import LoadError from '../common/LoadError.jsx'
import { IconFilter, IconReset } from '../common/Icons.jsx'
import { IconDocPen } from '../common/glyphs.jsx'
import { PriorityChip, StatusChip } from './CrBadges.jsx'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { copyToClipboard } from '../../utils/unsavedText.js'
import { emitNotice } from '../../utils/notify.js'

const PAGE = 50
const day = (iso) => formatDateTime(iso).split(/,? /)[0]
const CARD = 'rounded-xl border border-ui-line bg-ui-surface shadow-e1'

/** Tabloyla aynı ölçüler: başlık şeridi ve 44 px satırlar. */
function ListSkeleton() {
  const { t } = useLang()
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('app.loading')}
      className={`overflow-hidden ${CARD}`}
    >
      <div className="h-[35px] border-b border-ui-line bg-ui-surface-2" />
      <div className="divide-y divide-ui-line">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex h-11 items-center gap-4 px-4">
            <Skeleton className="h-4 w-12" />
            <Skeleton className={i % 2 ? 'h-4 w-1/4' : 'h-4 w-1/3'} />
            <Skeleton className="ml-auto h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  )
}

export default function ChangeRequestList({
  projectId,
  filters,
  onFilters,
  onOpen,
  onCreate,
  canCreate,
  reloadKey = 0,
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
    { key: 'open', label: en ? 'Open request' : 'Talebi aç', onSelect: () => onOpen(r.id) },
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
      icon: <IconFilter size={16} />,
      separatorBefore: true,
      label: en ? 'Show same status' : 'Aynı durumdakileri göster',
      disabled: more,
      onSelect: () => filterFromRow({ status: r.status, open: false, mine: false }),
    },
    CR_PRIORITIES.includes(r.priority) && {
      key: 'priority',
      icon: <IconFilter size={16} />,
      label: en ? 'Filter loaded rows by priority' : 'Yüklenen satırları önceliğe göre süz',
      onSelect: () => filterFromRow({ priority: r.priority }),
    },
    CR_CATEGORIES.includes(r.category) && {
      key: 'category',
      icon: <IconFilter size={16} />,
      label: en ? 'Filter loaded rows by category' : 'Yüklenen satırları kategoriye göre süz',
      onSelect: () => filterFromRow({ category: r.category }),
    },
    {
      key: 'reset',
      icon: <IconReset size={16} />,
      label: en ? 'Clear filters' : 'Süzgeçleri temizle',
      disabled: more,
      onSelect: () => filterFromRow(null),
    },
  ]
  const th = 'whitespace-nowrap px-3 py-2 font-semibold first:pl-4'
  // Başlık birkaç satıra inerse öbür hücreler ilk satırının hizasında kalır.
  const td = 'px-3 py-3 align-top leading-5 first:pl-4'
  const scope = filters.mine ? 'mine' : filters.open ? 'open' : filters.status ? 'status' : 'all'

  return (
    <div className="space-y-3" data-testid="cr-list">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(12rem,1fr)_repeat(4,minmax(0,11rem))]">
        <SearchInput
          value={q}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('cr.filter.searchPh')}
          aria-label={t('cr.filter.search')}
          data-testid="cr-search"
          className="col-span-2 md:col-span-1"
        />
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
          aria-label={t('cr.filter.scope')}
          data-testid="cr-filter-scope"
        >
          <option value="all">{t('cr.filter.allRequests')}</option>
          <option value="open">{t('cr.filter.open')}</option>
          <option value="mine">{t('cr.filter.mine')}</option>
          {CR_STATUSES.map((s) => (
            <option key={s} value={`s:${s}`}>
              {t(`cr.status.${s}`)}
            </option>
          ))}
        </Select>
        <Select
          value={filters.priority}
          onChange={(e) => onFilters({ ...filters, priority: e.target.value })}
          aria-label={t('cr.field.priority')}
          data-testid="cr-filter-priority"
        >
          <option value="">{t('cr.filter.allPriorities')}</option>
          {CR_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {t(`cr.priority.${p}`)}
            </option>
          ))}
        </Select>
        <Select
          value={filters.category}
          onChange={(e) => onFilters({ ...filters, category: e.target.value })}
          aria-label={t('cr.field.category')}
          data-testid="cr-filter-category"
        >
          <option value="">{t('cr.filter.allCategories')}</option>
          {CR_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`cr.category.${c}`)}
            </option>
          ))}
        </Select>
        <Select
          value={filters.ownerId}
          onChange={(e) => onFilters({ ...filters, ownerId: e.target.value })}
          aria-label={t('cr.filter.owner')}
          data-testid="cr-filter-owner"
        >
          <option value="">{t('cr.filter.allOwners')}</option>
          {(personnel || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </div>

      {state.loading && !state.res ? (
        <ListSkeleton />
      ) : state.error ? (
        <div className={CARD}>
          <LoadError
            error={state.error}
            title={t('cr.list.loadFailed')}
            onRetry={load}
            testId="cr-list-error"
          />
        </div>
      ) : rows.length === 0 ? (
        <div className={CARD}>
          <EmptyState
            icon={<IconDocPen size={32} />}
            title={t('cr.list.empty')}
            hint={t(canCreate ? 'cr.list.emptyHint' : 'cr.list.emptyHintReader')}
            action={
              canCreate ? (
                <Button variant="primary" onClick={onCreate} data-testid="cr-empty-new">
                  {t('cr.new')}
                </Button>
              ) : null
            }
          />
        </div>
      ) : (
        <div className={`relative overflow-x-auto ${CARD}`}>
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
                  {t('cr.col.origin')}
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
                <th scope="col" className="w-px">
                  <span className="sr-only">{t('tbl.th.actions')}</span>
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
                  <td className={td}>
                    <button
                      type="button"
                      data-context-delegate=""
                      onClick={() => onOpen(r.id)}
                      className="ui-focus -my-0.5 block h-6 whitespace-nowrap rounded font-mono text-xs font-semibold text-ui-accent-soft-fg hover:underline"
                    >
                      {r.code}
                    </button>
                  </td>
                  <td className={`${td} w-full min-w-[12rem] text-ui-text`}>
                    <button
                      type="button"
                      data-context-delegate=""
                      onClick={() => onOpen(r.id)}
                      title={r.title}
                      className="ui-focus -my-0.5 block rounded py-0.5 text-left hover:underline"
                    >
                      <span data-row-title="" className="line-clamp-3 break-words">
                        {r.title}
                      </span>
                    </button>
                  </td>
                  <td className={td}>
                    <div className="flex">
                      <StatusChip status={r.status} />
                    </div>
                  </td>
                  <td className={td}>
                    <div className="flex">
                      <PriorityChip priority={r.priority} />
                    </div>
                  </td>
                  <td className={`${td} whitespace-nowrap text-ui-text-2`}>
                    {t(`cr.category.${r.category}`)}
                  </td>
                  <td className={`${td} whitespace-nowrap text-ui-text-2`}>
                    {t(`cr.origin.${r.originKind}`)}
                  </td>
                  <td className={`${td} text-ui-text-2`}>
                    <div className="w-max max-w-[12rem]">{names.get(r.ownerId) || '—'}</div>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{r.targetCount ?? 0}</td>
                  <td className={`${td} whitespace-nowrap tabular-nums text-ui-text-2`}>
                    {/* Saat ipucundadır: satır tek satırda kalır. */}
                    <time dateTime={r.updatedAt} title={formatDateTime(r.updatedAt)}>
                      {day(r.updatedAt)}
                    </time>
                  </td>
                  <td className="py-2 pr-2 align-top">
                    <div className="flex h-7 items-center">
                      <ContextActions label={r.code || r.title} items={actions(r)} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {state.res?.nextOffset != null && (
        <div className="text-center">
          <Button loading={more} onClick={loadMore} data-testid="cr-more">
            {t('ie.table.more')}
          </Button>
        </div>
      )}
    </div>
  )
}
