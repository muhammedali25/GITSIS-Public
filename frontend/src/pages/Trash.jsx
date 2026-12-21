// ============================================================================
//  Dosya ve doküman arşivleri yalnız tekil, gerekçeli geri yüklemeyi destekler.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import useLoadMoreSentinel from '../hooks/useLoadMoreSentinel.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { moveToBin } from '../utils/navigationMotion.js'
import { typeLabel } from '../utils/valueLabels.js'
import * as data from '../services/dataService.js'
import * as api from '../services/apiClient.js'
import { invalidateSpecDocuments } from '../components/spec/useSpecResources.js'
import { formatDateTime, humanizeIds, normalizePage } from '../utils/format.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import { TabList, tabPanelProps } from '../components/common/Tabs.jsx'
import { IconTrash, IconReset } from '../components/common/Icons.jsx'
import Modal from '../components/common/Modal.jsx'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { explicitSubmit } from '../components/ui/explicitSubmit.js'
import { trashBulk, plusErrorText } from '../admin/adminPlusService.js'
import '../styles/admin-plus.css'

function hasSkippedLinks(result) {
  return Boolean(result?.skippedLinks?.length || result?.skippedParents?.length)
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
    >
      <form {...explicitSubmit(submit)} className="space-y-3" data-testid="trash-bulk-purge">
        <div className="ap-note ap-note--error">{t('adp.trash.purgeWarn', { n: count })}</div>
        {error && (
          <div role="alert" className="ap-note ap-note--error">
            {error}
          </div>
        )}
        <label className="label" htmlFor="ap-bulk-reason">
          {t('adp.trash.reason')}
        </label>
        <textarea
          id="ap-bulk-reason"
          className="input"
          rows={2}
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          data-modal-initial-focus=""
        />
        <label className="label" htmlFor="ap-bulk-count">
          {t('adp.trash.typeCount', { n: count })}
        </label>
        <input
          id="ap-bulk-count"
          className="input"
          inputMode="numeric"
          autoComplete="off"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          required
        />
        <div className="ui-dialog-actions">
          <button type="submit" className="btn-danger" disabled={busy || !ready}>
            {t('adp.trash.purgeN', { n: count })}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
        </div>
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

export default function TrashPage() {
  const { projectId } = useApp()
  const { currentUser, projectAccess, can } = useAuth()
  const { t } = useLang()
  const [selectedTab, setTab] = useState('requirement')
  const tabs = [...TABS]
  if (can('read') && can('delete')) tabs.push({ key: 'file', labelKey: 'trashPlus.files' })
  if (can('read') && can('manage_documents'))
    tabs.push({ key: 'document', labelKey: 'trashPlus.documents' })
  const tab = tabs.some((item) => item.key === selectedTab) ? selectedTab : 'requirement'
  const scope = JSON.stringify([
    projectId,
    currentUser?.id,
    projectAccess?.roleKey,
    projectAccess?.permissions,
    tab,
  ])
  return (
    <div className="space-y-4">
      <TabList
        idPrefix="trash"
        ariaLabel={t('trash.tabsLabel')}
        value={tab}
        onChange={setTab}
        className="flex flex-wrap gap-2"
        tabClassName={(active) => (active ? 'btn-primary' : 'btn-secondary')}
        tabs={tabs.map((x) => ({ key: x.key, label: t(x.labelKey) }))}
      />
      <TrashRows key={scope} tab={tab} />
    </div>
  )
}

function archiveError(error, t) {
  if (error?.status === 404) return t('trashPlus.missing')
  if (error?.status === 403) return t('trashPlus.denied')
  if ([409, 423].includes(error?.status)) return t('trashPlus.conflict')
  return t('trashPlus.failed')
}

function TrashRows({ tab }) {
  const { projectId, refresh, assignees } = useApp()
  const { can, isProjectLead } = useAuth()
  const { t, lang } = useLang()
  const en = lang === 'en'
  const [reasonId, setReasonId] = useState(null)
  const archived = tab === 'file' || tab === 'document'
  const [restoreTarget, setRestoreTarget] = useState(null)
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(null)
  const [nextCursor, setNextCursor] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [purgeTarget, setPurgeTarget] = useState(null)
  // 409 HAS_EVIDENCE: { row, reason, runs } — kosum kayitlari (kanit) imha onayi.
  const [evidence, setEvidence] = useState(null)
  // Gereksinim geri yuklemede: cascade ile birlikte silinen alt agaci da getir.
  const [withChildren, setWithChildren] = useState(false)
  const [notice, setNotice] = useState('')
  const epoch = useRef(0)
  // Madde 44: çoklu seçim (yalnız yüklenmiş satırlar) ve toplu işlem sonucu.
  const [selected, setSelected] = useState(() => new Set())
  const [bulkPurgeOpen, setBulkPurgeOpen] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkFailures, setBulkFailures] = useState([])
  const canSelect = !archived && (can('delete') || isProjectLead)
  const canRestore = archived ? tab === 'document' || can('write') : can('delete')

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
      else setError(archived ? archiveError(e, t) : e?.message || String(e))
    } finally {
      if (my === epoch.current) setLoading(false)
    }
  }, [archived, list, projectId, t])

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
    try {
      await api.post(`/projects/${projectId}/trash-plus/${restoreTarget.id}/restore`, { reason })
    } catch (error) {
      if (error?.code === 'REASON_REQUIRED' || error?.code === 'REASON_TOO_LONG') throw error
      throw new Error(archiveError(error, t), { cause: error })
    }
    if (tab === 'document') invalidateSpecDocuments(projectId)
    if (my !== epoch.current) return
    moveToBin(restoreTarget.id, true, tab === 'file')
    setRestoreTarget(null)
    setNotice(t('trashPlus.restored'))
    await load()
    if (epoch.current === my + 1) await refresh?.()
  }

  const restore = async (row) => {
    if (archived) {
      setNotice('')
      setRestoreTarget(row)
      return
    }
    setError('')
    setNotice('')
    try {
      const useChildren = tab === 'requirement' && withChildren
      const res = useChildren
        ? await data.restoreTrashItem(projectId, tab, row.id, { withChildren: true })
        : await data.restoreTrashItem(projectId, tab, row.id)
      const n = Array.isArray(res?.restoredChildren) ? res.restoredChildren.length : 0
      const notices = []
      if (useChildren) notices.push(t('trash.restoredChildren', { count: n }))
      if (hasSkippedLinks(res)) notices.push(t('trashPlus.linksSkipped'))
      setNotice(notices.join(' '))
      await load()
      await refresh?.()
    } catch (e) {
      setError(e?.message || String(e))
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
    setNotice('')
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
    const partial = action === 'restore' && res?.results?.some(hasSkippedLinks)
    setNotice(partial ? `${summary} ${t('trashPlus.linksSkipped')}` : summary)
    await load()
    if (action === 'restore') await refresh?.()
  }
  const bulkRestore = async () => {
    setBulkBusy(true)
    try {
      await runBulk('restore', tab === 'requirement' && withChildren ? { withChildren: true } : {})
    } catch (e) {
      setError(plusErrorText(e, t, e?.message || String(e)))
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
    await load()
  }
  const reasonRow = reasonId && rows.find((r) => r.id === reasonId)
  const rowLabel = (r) => r.text_id || r.title || r.term || t('trash.th.actions')
  const rowActions = (r) => {
    const inSelection = canSelect && selected.has(r.id)
    return [
      canRestore && {
        key: 'restore',
        label: en ? 'Restore' : 'Geri Yükle',
        disabled: bulkBusy,
        onSelect: () => restore(r),
      },
      r.deleteReason && {
        key: 'reason',
        label: en ? 'Show Deletion Reason' : 'Silme Gerekçesini Göster',
        onSelect: () => setReasonId(r.id),
      },
      inSelection &&
        selected.size > 1 &&
        can('delete') && {
          key: 'bulk',
          label: (en ? 'Restore Selected' : 'Seçilenleri Geri Yükle') + ' (' + selected.size + ')',
          separatorBefore: true,
          disabled: bulkBusy,
          onSelect: bulkRestore,
        },
      inSelection && {
        key: 'clear',
        label: en ? 'Clear Selection' : 'Seçimi Temizle',
        disabled: bulkBusy,
        onSelect: () => setSelected(new Set()),
      },
      !archived &&
        isProjectLead && {
          key: 'purge',
          label: en ? 'Review Permanent Deletion' : 'Kalıcı Silme İsteğini Aç',
          danger: true,
          separatorBefore: true,
          disabled: bulkBusy,
          onSelect: () => setPurgeTarget(r),
        },
    ]
  }

  return (
    <div className="space-y-4">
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
      {tab === 'requirement' && can('delete') && (
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            checked={withChildren}
            onChange={(e) => setWithChildren(e.target.checked)}
            data-testid="trash-with-children"
            className="h-4 w-4 rounded border-slate-300"
          />
          <span>
            <span className="font-semibold">{t('trash.withChildren')}</span>
            <span className="ml-1 text-xs text-slate-500">{t('trash.withChildrenHint')}</span>
          </span>
        </label>
      )}

      {notice && (
        <div
          role="status"
          data-testid="trash-notice"
          className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          {notice}
        </div>
      )}

      {bulkFailures.length > 0 && (
        <div role="alert" className="ap-note ap-note--warn" data-testid="trash-bulk-failures">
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

      {selected.size > 0 && (
        <div
          className="ap-bulkbar"
          role="region"
          aria-label={t('adp.trash.barLabel')}
          data-testid="trash-bulkbar"
        >
          <span className="flex-1 font-semibold" aria-live="polite">
            {t('adp.trash.selected', { n: selected.size })}
          </span>
          {can('delete') && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={bulkBusy}
              onClick={bulkRestore}
            >
              <IconReset size={14} /> {t('adp.trash.restoreN', { n: selected.size })}
            </button>
          )}
          {isProjectLead && (
            <button
              type="button"
              className="btn-secondary btn-sm text-rose-600"
              disabled={bulkBusy}
              onClick={() => setBulkPurgeOpen(true)}
            >
              <IconTrash size={14} /> {t('adp.trash.purgeN', { n: selected.size })}
            </button>
          )}
          <button type="button" className="btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
            {t('adp.trash.clear')}
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      <div className="card overflow-hidden" {...tabPanelProps('trash', tab)}>
        {unavailable ? (
          <div className="flex flex-col items-center gap-2 py-16 text-slate-400">
            <IconTrash size={30} />
            <p className="text-sm font-medium">{t('trash.unavailable')}</p>
          </div>
        ) : loading ? (
          <div className="py-16 text-center text-sm text-slate-400" role="status">
            {t('trash.loading')}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-slate-400">
            <IconTrash size={30} />
            <p className="text-sm font-medium">{t('trash.empty')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                  {canSelect && (
                    <th scope="col" className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-slate-300"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label={t('adp.trash.selectAll')}
                        data-testid="trash-select-all"
                      />
                    </th>
                  )}
                  {tab !== 'file' && (
                    <th scope="col" className="px-4 py-3">
                      {t('trash.th.code')}
                    </th>
                  )}
                  <th scope="col" className="px-4 py-3">
                    {t('trash.th.title')}
                  </th>
                  {tab !== 'document' && (
                    <th scope="col" className="px-4 py-3">
                      {t('trash.th.type')}
                    </th>
                  )}
                  <th scope="col" className="px-4 py-3">
                    {t('trash.th.deletedBy')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('trash.th.deletedAt')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('trash.th.reason')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    <span className="sr-only">{t('trash.th.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.id} data-motion-doc={archived ? r.id : undefined} {...actionTarget}>
                    {canSelect && (
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-slate-300"
                          checked={selected.has(r.id)}
                          onChange={() => toggle(r.id)}
                          aria-label={t('adp.trash.selectRow', { code: r.text_id })}
                          data-testid={`trash-select-${r.id}`}
                        />
                      </td>
                    )}
                    {tab !== 'file' && (
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-brand-600 dark:text-brand-400">
                        {r.text_id}
                      </td>
                    )}
                    <td className="px-4 py-3">{r.title || r.term || '—'}</td>
                    {tab !== 'document' && (
                      <td className="px-4 py-3">
                        {r.ext || (r.type ? typeLabel(r.type, t) : '—')}
                      </td>
                    )}
                    <td className="whitespace-nowrap px-4 py-3">
                      {r.deletedByName || userName(r.deletedBy)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                      {formatDateTime(r.deletedAt)}
                    </td>
                    <td className="px-4 py-3 text-xs">{r.deleteReason || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <ContextActions label={rowLabel(r)} items={rowActions(r)} />
                        {canRestore && (
                          <button
                            data-context-delegate=""
                            className="btn-secondary !py-1 text-xs"
                            onClick={() => restore(r)}
                          >
                            <IconReset size={14} /> {t('trash.restore')}
                          </button>
                        )}
                        {!archived && isProjectLead && (
                          <button
                            className="btn-secondary !py-1 text-xs text-rose-600"
                            onClick={() => setPurgeTarget(r)}
                          >
                            <IconTrash size={14} /> {t('trash.purge')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {nextCursor && !loading && !unavailable && (
          <div className="border-t border-slate-200 p-3 text-center dark:border-slate-800">
            <div
              ref={sentinelRef}
              aria-hidden="true"
              data-testid="trash-sentinel"
              className="h-px"
            />
            <button
              type="button"
              className="btn-secondary btn-sm"
              data-testid="trash-load-more"
              disabled={loadingMore}
              onClick={loadMore}
            >
              {loadingMore
                ? t('trash.loading')
                : total != null
                  ? t('trash.showMore', { shown: rows.length, total })
                  : t('trash.showMoreNoTotal')}
            </button>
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
