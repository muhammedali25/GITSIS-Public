// ============================================================================
//  Dosya ve doküman arşivleri yalnız tekil, gerekçeli geri yüklemeyi destekler.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext.jsx'
import useLoadMoreSentinel from '../hooks/useLoadMoreSentinel.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { moveToBin } from '../utils/navigationMotion.js'
import { restoreNotes } from '../utils/restoreNotes.js'
import { typeLabel } from '../utils/valueLabels.js'
import { projectPath } from '../utils/routes.js'
import * as data from '../services/dataService.js'
import * as api from '../services/apiClient.js'
import { invalidateSpecDocuments } from '../components/spec/useSpecResources.js'
import { formatDateTime, humanizeIds, normalizePage } from '../utils/format.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import HeadSlot from '../components/common/HeadSlot.jsx'
import LoadError from '../components/common/LoadError.jsx'
import {
  LIST_HEAD,
  TABLE,
  TAB_STRIP,
  TD,
  TD_TOOL,
  TEXTAREA,
  TH,
} from '../components/common/pageClasses.js'
import { IconTrash } from '../components/common/Icons.jsx'
import Modal from '../components/common/Modal.jsx'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { explicitSubmit } from '../components/ui/explicitSubmit.js'
import {
  Button,
  EmptyState,
  Field,
  Input,
  SkeletonRows,
  Tabs,
  tabPanelProps,
} from '../components/ui/index.js'
import { trashBulk, plusErrorText } from '../admin/adminPlusService.js'

function hasSkippedLinks(result) {
  return Boolean(result?.skippedLinks?.length || result?.skippedParents?.length)
}

/** Geri yüklenen maddenin nerede olduğu ve oradan yapılacak tek iş. Eski yanıtta bilgi yoksa null. */
function placementNotice(row, res, tab, t) {
  if (!res || !Object.hasOwn(res, 'placement')) return null
  const code = row?.text_id || res.code || ''
  const { placement, unfiledFrom } = res
  if (placement?.hidden) return { text: t('trash.restoredPlacedHidden', { code }) }
  if (placement)
    return {
      text: t('trash.restoredPlaced', { code, doc: placement.code }),
      link: {
        label: t('trash.openDocument'),
        page: 'spec-document',
        search: `doc=${encodeURIComponent(placement.documentId)}`,
      },
    }
  return {
    text: unfiledFrom?.code
      ? t('trash.restoredApproved', { code, doc: unfiledFrom.code })
      : t('trash.restoredUnfiled', { code }),
    link: {
      label: t('trash.placeLink'),
      page: 'spec-documents',
      // Adres yalnız gereksinimi satırına kadar götürür, test aynı sayfada elle seçilir.
      search: tab === 'requirement' && row ? `unfiled=${encodeURIComponent(row.id)}` : '',
    },
  }
}

function NoticeLink({ projectId, link }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      className="ui-focus ml-2 rounded font-semibold underline underline-offset-2"
      data-testid="trash-notice-link"
      onClick={() =>
        navigate(projectPath(projectId, link.page) + (link.search ? `?${link.search}` : ''))
      }
    >
      {link.label}
    </button>
  )
}

// Madde 44: toplu kalıcı silme — gerekçe + seçilen kayıt sayısının elle yazılması.
function BulkPurgeModal({ count, onClose, onConfirm }) {
  const { t } = useLang()
  const [reason, setReason] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = reason.trim().length >= 3 && typed.trim() === String(count)
  const submit = async () => {
    if (busy || !ready) return
    setBusy(true)
    setError('')
    try {
      await onConfirm(reason.trim(), Number(typed.trim()))
    } catch (err) {
      setError(plusErrorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('adp.trash.purgeTitle', { n: count })}
      maxWidth="max-w-md"
      footer={
        <>
          <Button type="submit" form="ap-purge-form" variant="danger" disabled={busy || !ready}>
            {t('adp.trash.purgeN', { n: count })}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <form
        id="ap-purge-form"
        {...explicitSubmit(submit)}
        className="space-y-3"
        data-testid="trash-bulk-purge"
      >
        <p className="text-[13px] text-ui-text">{t('adp.trash.purgeWarn', { n: count })}</p>
        <Field label={t('adp.trash.reason')}>
          <textarea
            className={TEXTAREA}
            rows={2}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            data-modal-initial-focus=""
          />
        </Field>
        <Field label={t('adp.trash.typeCount', { n: count })}>
          <Input
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            required
          />
        </Field>
        {error && (
          <p role="alert" className="text-[13px] text-ui-err">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}

const TABS = [
  { key: 'requirement', labelKey: 'trash.tab.requirement' },
  { key: 'testcase', labelKey: 'trash.tab.testcase' },
  { key: 'glossary', labelKey: 'trash.tab.glossary' },
]

// Sunucu tarafli sayfalama: tek istekte bu kadar kayit.
export const TRASH_PAGE = 50

export default function TrashPage({ initialTab } = {}) {
  const { projectId } = useApp()
  const { currentUser, projectAccess, can } = useAuth()
  const { t } = useLang()
  const [selectedTab, setTab] = useState(initialTab || null)
  const [counts, setCounts] = useState(null)
  const loadCounts = useCallback(async () => {
    if (!projectId) return
    // Sayı yalnız kolaylıktır: okunamazsa sekmeler adlarıyla çalışır.
    const res = await Promise.resolve(api.get(`/projects/${projectId}/trash/counts`)).catch(
      () => null,
    )
    if (res?.counts) setCounts({ projectId, ...res.counts })
  }, [projectId])
  useEffect(() => {
    loadCounts()
  }, [loadCounts])
  const known = counts?.projectId === projectId ? counts : null
  const tabs = [...TABS]
  if (can('read') && can('delete')) tabs.push({ key: 'file', labelKey: 'trashPlus.files' })
  if (can('read') && can('manage_documents'))
    tabs.push({ key: 'document', labelKey: 'trashPlus.documents' })
  if (can('read')) tabs.push({ key: 'node', labelKey: 'trashPlus.nodes' })
  // Adres ya da kişi sekme seçmediyse kaydı olan ilk sekme açılır. Sonradan kendiliğinden değişmez.
  const firstFilled = known && tabs.find((item) => known[item.key] > 0)?.key
  useEffect(() => {
    if (firstFilled) setTab((cur) => cur ?? firstFilled)
  }, [firstFilled])
  const tab = tabs.some((item) => item.key === selectedTab) ? selectedTab : 'requirement'
  const scope = JSON.stringify([
    projectId,
    currentUser?.id,
    projectAccess?.roleKey,
    projectAccess?.permissions,
    tab,
  ])
  return (
    <>
      <HeadSlot>
        <Tabs
          idPrefix="trash"
          ariaLabel={t('trash.tabsLabel')}
          value={tab}
          onChange={setTab}
          className={TAB_STRIP}
          tabs={tabs.map((x) => ({
            key: x.key,
            label: known?.[x.key]
              ? t('trash.tabCount', { label: t(x.labelKey), n: known[x.key] })
              : t(x.labelKey),
          }))}
        />
      </HeadSlot>
      <TrashRows key={scope} tab={tab} onChanged={loadCounts} />
    </>
  )
}

function archiveError(error, t) {
  if (error?.status === 404) return t('trashPlus.missing')
  if (error?.status === 403) return t('trashPlus.denied')
  if (error?.code === 'DOCUMENT_APPROVED') return t('trashPlus.approved')
  if ([409, 423].includes(error?.status)) return t('trashPlus.conflict')
  return t('trashPlus.failed')
}

function TrashRows({ tab, onChanged }) {
  const { projectId, refresh, assignees } = useApp()
  const { can, isProjectLead } = useAuth()
  const { t, lang } = useLang()
  const inRouter = useInRouterContext()
  const en = lang === 'en'
  const [reasonId, setReasonId] = useState(null)
  const archived = ['file', 'document', 'node'].includes(tab)
  const [restoreTarget, setRestoreTarget] = useState(null)
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(null)
  const [nextCursor, setNextCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState(null)
  const [purgeTarget, setPurgeTarget] = useState(null)
  // 409 HAS_EVIDENCE: { row, reason, runs } — kosum kayitlari (kanit) imha onayi.
  const [evidence, setEvidence] = useState(null)
  // Gereksinim geri yuklemede: cascade ile birlikte silinen alt agaci da getir.
  const [withChildren, setWithChildren] = useState(false)
  // { text, link? }: tek satır, en çok bir bağlantı.
  const [notice, setNotice] = useState(null)
  const noticeRef = useRef(null)
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [notice])
  const epoch = useRef(0)
  // Madde 44: çoklu seçim (yalnız yüklenmiş satırlar) ve toplu işlem sonucu.
  const [selected, setSelected] = useState(() => new Set())
  const [bulkPurgeOpen, setBulkPurgeOpen] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkFailures, setBulkFailures] = useState([])
  const canSelect = !archived && (can('delete') || isProjectLead)
  const canRestore = archived ? tab !== 'file' || can('write') : can('delete')

  const list = useCallback(
    (params) =>
      archived
        ? api.get(`/projects/${projectId}/trash-plus`, { kind: tab, ...params })
        : data.listTrash(projectId, tab, params),
    [archived, projectId, tab],
  )

  const userName = (id) => {
    if (!id) return '—'
    const u = (assignees || []).find((a) => a.id === id)
    return u?.name || u?.username || humanizeIds(id, null)
  }

  const load = useCallback(async () => {
    if (!projectId) return
    const my = ++epoch.current
    setLoading(true)
    setError('')
    setLoadError(null)
    setUnavailable(false)
    try {
      const page = normalizePage(await list({ limit: TRASH_PAGE }))
      if (my !== epoch.current) return
      setRows(page.data)
      setSelected(new Set())
      setTotal(page.total)
      setNextCursor(page.nextCursor)
    } catch (e) {
      if (my !== epoch.current) return
      setRows([])
      setTotal(null)
      setNextCursor(null)
      if (e?.status === 404) setUnavailable(true)
      else setLoadError(e)
    } finally {
      if (my === epoch.current) setLoading(false)
    }
  }, [list, projectId])

  useEffect(() => {
    load()
    return () => {
      epoch.current += 1
    }
  }, [load])

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return
    const my = epoch.current
    setLoadingMore(true)
    setError('')
    try {
      const page = normalizePage(await list({ limit: TRASH_PAGE, cursor: nextCursor }))
      if (my !== epoch.current) return
      setRows((cur) => [...cur, ...page.data])
      setNextCursor(page.nextCursor)
    } catch (e) {
      if (my === epoch.current) setError(archived ? archiveError(e, t) : e?.message || String(e))
    } finally {
      setLoadingMore(false)
    }
  }

  // Sona gelince sonraki sayfa kendiliğinden yüklenir (düğme yedek); hata varsa yeniden denemez.
  const sentinelRef = useLoadMoreSentinel(
    loadMore,
    Boolean(nextCursor) && !loading && !loadingMore && !unavailable && !error,
  )

  const restoreArchive = async (reason) => {
    const my = epoch.current
    let out
    try {
      out = await api.post(`/projects/${projectId}/trash-plus/${restoreTarget.id}/restore`, {
        reason,
      })
    } catch (error) {
      if (error?.code === 'REASON_REQUIRED' || error?.code === 'REASON_TOO_LONG') throw error
      throw new Error(archiveError(error, t), { cause: error })
    }
    if (tab !== 'file') invalidateSpecDocuments(projectId)
    if (my !== epoch.current) return
    moveToBin(restoreTarget.id, true, tab === 'file')
    setRestoreTarget(null)
    setNotice({ text: [t('trashPlus.restored'), ...restoreNotes(out, t)].join(' ') })
    onChanged()
    await load()
    if (epoch.current === my + 1) await refresh?.()
  }

  const restore = async (row) => {
    if (archived) {
      setNotice(null)
      setRestoreTarget(row)
      return
    }
    setError('')
    setNotice(null)
    try {
      const useChildren = tab === 'requirement' && withChildren
      const res = useChildren
        ? await data.restoreTrashItem(projectId, tab, row.id, { withChildren: true })
        : await data.restoreTrashItem(projectId, tab, row.id)
      const n = Array.isArray(res?.restoredChildren) ? res.restoredChildren.length : 0
      const placed = placementNotice(row, res, tab, t)
      const notices = placed ? [placed.text] : []
      if (useChildren) notices.push(t('trash.restoredChildren', { count: n }))
      if (hasSkippedLinks(res)) notices.push(t('trashPlus.linksSkipped'))
      setNotice(notices.length ? { text: notices.join(' '), link: placed?.link } : null)
      if (placed) invalidateSpecDocuments(projectId)
      onChanged()
      await load()
      await refresh?.()
    } catch (e) {
      if (!e?.cancelled) setError(e?.message || String(e))
    }
  }

  const purge = async (reason) => {
    const row = purgeTarget
    try {
      await data.purgeTrashItem(projectId, tab, row.id, reason)
    } catch (e) {
      // Test senaryosunun kosum kayitlari (kanit) var: acik onay olmadan silinmez.
      if (e?.status === 409 && ['HAS_EVIDENCE', 'PURGE_EVIDENCE_REQUIRED'].includes(e?.code)) {
        const runs = Number(e?.data?.details?.runs ?? e?.details?.runs ?? 0)
        setPurgeTarget(null)
        setEvidence({ row, reason, runs })
        return
      }
      throw e
    }
    setPurgeTarget(null)
    onChanged()
    await load()
  }

  const toggle = (id) =>
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))

  const runBulk = async (action, extra = {}) => {
    const items = rows.filter((r) => selected.has(r.id)).map((r) => ({ entityType: tab, id: r.id }))
    if (!items.length) return
    setError('')
    setNotice(null)
    setBulkFailures([])
    const res = await trashBulk(projectId, { action, items, ...extra })
    const byId = new Map(rows.map((r) => [r.id, r]))
    const failed = (res?.results || []).filter((x) => !x.ok)
    setBulkFailures(
      failed.map((x) => ({
        id: x.id,
        label: byId.get(x.id)?.text_id || x.id,
        message: plusErrorText({ code: x.code, message: x.error }, t, x.error),
      })),
    )
    const summary = t(
      action === 'purge' ? 'adp.trash.purgedSummary' : 'adp.trash.restoredSummary',
      {
        done: res?.done ?? 0,
        failed: res?.failed ?? 0,
      },
    )
    const restored = action === 'restore' ? (res?.results || []).filter((x) => x.ok) : []
    const placeKnown = restored.filter((x) => Object.hasOwn(x, 'placement'))
    const unfiled = placeKnown.filter((x) => !x.placement).length
    setNotice({
      text: [
        summary,
        unfiled > 0 && t('trash.bulkUnfiled', { n: unfiled }),
        restored.some(hasSkippedLinks) && t('trashPlus.linksSkipped'),
      ]
        .filter(Boolean)
        .join(' '),
      link: unfiled > 0 ? { label: t('trash.openUnfiled'), page: 'spec-documents' } : undefined,
    })
    if (placeKnown.length) invalidateSpecDocuments(projectId)
    onChanged()
    await load()
    if (action === 'restore') await refresh?.()
  }
  const bulkRestore = async () => {
    setBulkBusy(true)
    try {
      await runBulk('restore', tab === 'requirement' && withChildren ? { withChildren: true } : {})
    } catch (e) {
      if (!e?.cancelled) setError(plusErrorText(e, t, e?.message || String(e)))
    } finally {
      setBulkBusy(false)
    }
  }
  const bulkPurge = async (reason, confirmCount) => {
    await runBulk('purge', { reason, confirmCount })
    setBulkPurgeOpen(false)
  }

  const purgeWithEvidence = async (reason) => {
    await data.purgeTrashItem(projectId, tab, evidence.row.id, reason, { purgeEvidence: true })
    setEvidence(null)
    onChanged()
    await load()
  }
  const reasonRow = reasonId && rows.find((r) => r.id === reasonId)
  const rowLabel = (r) => r.text_id || r.title || r.term || t('trash.th.actions')
  const blockText = (r) =>
    ['owner', 'stage'].includes(r.restoreBlock) ? t(`trash.block.${r.restoreBlock}`) : null
  const rowActions = (r) => {
    const inSelection = canSelect && selected.has(r.id)
    return [
      canRestore && {
        key: 'restore',
        glyph: 'fromTrash',
        label: en ? 'Restore' : 'Geri yükle',
        disabled: bulkBusy || Boolean(blockText(r)),
        reason: blockText(r) || undefined,
        onSelect: () => restore(r),
      },
      r.deleteReason && {
        key: 'reason',
        label: en ? 'Show deletion reason' : 'Silme gerekçesini göster',
        onSelect: () => setReasonId(r.id),
      },
      inSelection &&
        selected.size > 1 &&
        can('delete') && {
          key: 'bulk',
          label: (en ? 'Restore selected' : 'Seçilenleri geri yükle') + ' (' + selected.size + ')',
          separatorBefore: true,
          disabled: bulkBusy,
          onSelect: bulkRestore,
        },
      inSelection && {
        key: 'clear',
        label: en ? 'Clear selection' : 'Seçimi temizle',
        disabled: bulkBusy,
        onSelect: () => setSelected(new Set()),
      },
      !archived &&
        isProjectLead && {
          key: 'purge',
          label: t('trash.purge'),
          danger: true,
          separatorBefore: true,
          disabled: bulkBusy,
          onSelect: () => setPurgeTarget(r),
        },
    ]
  }

  return (
    <div className="space-y-3">
      {reasonRow && (
        <Modal
          open
          title={t('trash.th.reason')}
          onClose={() => setReasonId(null)}
          maxWidth="max-w-md"
        >
          <p className="break-words font-semibold">{rowLabel(reasonRow)}</p>
          <p className="mt-2 whitespace-pre-wrap break-words">{reasonRow.deleteReason}</p>
        </Modal>
      )}
      {notice && (
        <div
          ref={noticeRef}
          role="status"
          data-testid="trash-notice"
          className="rounded-xl bg-ui-ok-bg px-4 py-3 text-[13px] text-ui-ok"
        >
          {notice.text}
          {notice.link && inRouter && <NoticeLink projectId={projectId} link={notice.link} />}
        </div>
      )}

      {bulkFailures.length > 0 && (
        <div
          role="alert"
          className="rounded-xl bg-ui-warn-bg px-4 py-3 text-[13px] text-ui-warn"
          data-testid="trash-bulk-failures"
        >
          <p className="font-semibold">
            {t('adp.trash.failuresTitle', { n: bulkFailures.length })}
          </p>
          <ul className="mt-1 list-disc pl-5">
            {bulkFailures.map((f) => (
              <li key={f.id}>
                <span className="font-mono">{f.label}</span>: {f.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl bg-ui-err-bg px-4 py-3 text-[13px] text-ui-err">
          {error}
        </div>
      )}

      <div className="card overflow-hidden" {...tabPanelProps('trash', tab)}>
        {loading ? (
          <SkeletonRows label={t('trash.loading')} />
        ) : unavailable || loadError ? (
          <LoadError
            fill
            error={loadError || { status: 404 }}
            title={unavailable ? t('trash.unavailable') : t('eksikD.err.load')}
            onRetry={unavailable ? null : load}
          />
        ) : rows.length === 0 ? (
          <EmptyState icon={<IconTrash size={32} />} title={t('trash.empty')} />
        ) : (
          <>
            {canSelect && (
              <div className={`text-[13px] text-ui-text-2 ${LIST_HEAD}`}>
                <label className="flex min-h-6 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-4 w-4 cursor-pointer"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = selected.size > 0 && !allSelected
                    }}
                    onChange={toggleAll}
                    aria-label={t('adp.trash.selectAll')}
                    data-testid="trash-select-all"
                  />
                  {selected.size === 0 && t('bulk.selectAll')}
                </label>
                {selected.size > 0 && (
                  <div
                    className="flex flex-wrap items-center gap-x-1"
                    role="region"
                    aria-label={t('adp.trash.barLabel')}
                    data-testid="trash-bulkbar"
                  >
                    <span className="mr-2 text-ui-text" aria-live="polite">
                      {t('adp.trash.selected', { n: selected.size })}
                    </span>
                    {can('delete') && (
                      <Button
                        variant="ghost"
                        disabled={bulkBusy}
                        onClick={bulkRestore}
                        aria-label={t('adp.trash.restoreN', { n: selected.size })}
                      >
                        {t('trash.restore')}
                      </Button>
                    )}
                    {isProjectLead && (
                      <Button
                        variant="ghost"
                        className="hover:!text-ui-err"
                        disabled={bulkBusy}
                        onClick={() => setBulkPurgeOpen(true)}
                        aria-label={t('adp.trash.purgeN', { n: selected.size })}
                      >
                        {t('trash.purge')}
                      </Button>
                    )}
                    <Button variant="ghost" onClick={() => setSelected(new Set())}>
                      {t('adp.trash.clear')}
                    </Button>
                  </div>
                )}
                {tab === 'requirement' && can('delete') && (
                  <div className="sm:ml-auto">
                    <HeadingHelp
                      title={t('trash.withChildren')}
                      help={t('trash.withChildrenHint').replace(/^\(|\)$/g, '')}
                    >
                      <label className="flex min-h-6 cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          className="h-4 w-4 cursor-pointer"
                          checked={withChildren}
                          onChange={(e) => setWithChildren(e.target.checked)}
                          data-testid="trash-with-children"
                        />
                        {t('trash.withChildren')}
                      </label>
                    </HeadingHelp>
                  </div>
                )}
              </div>
            )}
            <div className="relative overflow-x-auto">
              <table className={TABLE}>
                <thead className="border-b border-ui-line text-xs">
                  <tr className="h-9">
                    {canSelect && <td className="w-11" />}
                    {[
                      tab !== 'file' && 'code',
                      'title',
                      tab !== 'document' && tab !== 'node' && 'type',
                      'deletedBy',
                      'deletedAt',
                      'reason',
                    ]
                      .filter(Boolean)
                      .map((key) => (
                        <th
                          key={key}
                          scope="col"
                          className={`${key === 'title' ? 'min-w-[12rem]' : ''} ${TH} ${canSelect && key === 'code' ? '!pl-0' : ''}`}
                        >
                          {t(`trash.th.${key}`)}
                        </th>
                      ))}
                    <th scope="col" className={TH}>
                      <span className="sr-only">{t('trash.th.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ui-line">
                  {rows.map((r) => (
                    <tr key={r.id} data-motion-doc={archived ? r.id : undefined} {...actionTarget}>
                      {canSelect && (
                        <td className="w-11 py-3 pl-4 pr-3 align-top">
                          <input
                            type="checkbox"
                            className="mt-0.5 block h-4 w-4 cursor-pointer"
                            checked={selected.has(r.id)}
                            onChange={() => toggle(r.id)}
                            aria-label={t('adp.trash.selectRow', { code: r.text_id })}
                            data-testid={`trash-select-${r.id}`}
                          />
                        </td>
                      )}
                      {tab !== 'file' && (
                        <td className={`whitespace-nowrap ${TD} ${canSelect ? '!pl-0' : ''}`}>
                          <span className="font-mono">{r.text_id}</span>
                        </td>
                      )}
                      <td className={TD}>
                        <span className="text-ui-text">
                          {r.title || r.term || r.excerpt || '—'}
                        </span>
                        {canRestore && blockText(r) && (
                          <p id={`trash-block-${r.id}`} className="text-xs">
                            {blockText(r)}
                          </p>
                        )}
                      </td>
                      {tab !== 'document' && tab !== 'node' && (
                        <td className={TD}>{r.ext || (r.type ? typeLabel(r.type, t) : '—')}</td>
                      )}
                      <td className={`whitespace-nowrap ${TD}`}>
                        {r.deletedByName || userName(r.deletedBy)}
                      </td>
                      <td className={`whitespace-nowrap tabular-nums ${TD}`}>
                        {formatDateTime(r.deletedAt)}
                      </td>
                      <td className={TD}>{r.deleteReason || '—'}</td>
                      <td className={`whitespace-nowrap text-right ${TD_TOOL}`}>
                        <div className="flex items-center justify-end gap-1">
                          {canRestore && (
                            <Button
                              variant="ghost"
                              data-context-delegate=""
                              disabled={Boolean(blockText(r))}
                              aria-describedby={blockText(r) ? `trash-block-${r.id}` : undefined}
                              onClick={() => restore(r)}
                            >
                              {t('trash.restore')}
                            </Button>
                          )}
                          <ContextActions
                            label={rowLabel(r)}
                            items={rowActions(r)}
                            className="-mr-[9px]"
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {nextCursor && !loading && !unavailable && (
          <div className="border-t border-ui-line px-4 py-3 text-center">
            <div
              ref={sentinelRef}
              aria-hidden="true"
              data-testid="trash-sentinel"
              className="h-px"
            />
            <Button data-testid="trash-load-more" disabled={loadingMore} onClick={loadMore}>
              {loadingMore
                ? t('trash.loading')
                : total != null
                  ? t('trash.showMore', { shown: rows.length, total })
                  : t('trash.showMoreNoTotal')}
            </Button>
          </div>
        )}
      </div>

      <ReasonModal
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={restoreArchive}
        itemLabel={[restoreTarget?.text_id, restoreTarget?.title].filter(Boolean).join(' — ')}
        title={t('trash.restore')}
        hint={t('trashPlus.restoreHint')}
        placeholder={t('trashPlus.restorePlaceholder')}
        confirmLabel={t('trash.restore')}
        initialReason={t('trash.restoreReason')}
        tone="primary"
      />

      <ReasonModal
        open={Boolean(purgeTarget)}
        onClose={() => setPurgeTarget(null)}
        onConfirm={purge}
        itemLabel={purgeTarget?.text_id}
        title={t('trash.purgeTitle')}
        warning={t('trash.purgeWarn')}
      />

      {bulkPurgeOpen && (
        <BulkPurgeModal
          count={selected.size}
          onClose={() => setBulkPurgeOpen(false)}
          onConfirm={bulkPurge}
        />
      )}

      {/* 409 HAS_EVIDENCE: kosum kayitlari (kanit) imha onayi */}
      <ReasonModal
        open={Boolean(evidence)}
        onClose={() => setEvidence(null)}
        onConfirm={purgeWithEvidence}
        itemLabel={evidence?.row?.text_id}
        title={t('trash.evidenceTitle')}
        warning={t('trash.evidenceWarn', { runs: evidence?.runs ?? 0 })}
        hint={t('trash.evidenceHint')}
        ackLabel={t('trash.evidenceAck')}
        initialReason={evidence?.reason || ''}
        confirmLabel={t('trash.evidenceConfirm')}
      />
    </div>
  )
}
