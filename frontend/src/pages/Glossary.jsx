// ============================================================================
//  Glossary.jsx  —  Sozluk (Glossary) sayfasi.
//  Terimler projeye ozeldir. 'Assigned To' bagi ile User / System / Sub-system
//  gereksinimlerine esnek sekilde atanabilir (LinkManager).
//  Toplu islem: coklu secim + 5 sn geri alinabilir toplu silme + toplu atama.
// ============================================================================
import { useMemo, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import GlossaryForm from '../components/glossary/GlossaryForm.jsx'
import LinkManager from '../components/traceability/LinkManager.jsx'
import BulkActionBar from '../components/common/BulkActionBar.jsx'
import BulkLinkModal from '../components/common/BulkLinkModal.jsx'
import UndoToast from '../components/common/UndoToast.jsx'
import ReasonModal from '../components/common/ReasonModal.jsx'
import {
  IconPlus,
  IconEdit,
  IconTrash,
  IconLink,
  IconComment,
} from '../components/common/Icons.jsx'
import CommentsModal from '../components/comments/CommentsModal.jsx'
import { buildAssignedToCounts } from '../utils/rowIndexes.js'
import { searchMatches } from '../utils/search.js'
import { Tabs, tabPanelProps } from '../components/ui/index.js'
import {
  DocAbbreviations,
  TermUsageModal,
  UndefinedCandidates,
  UnusedTerms,
} from '../components/glossary/GlossaryUsage.jsx'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useUndoableDelete } from '../hooks/useUndoableDelete.js'
import useTableQuery from '../hooks/useTableQuery.js'
import useQueryText from '../hooks/useQueryText.js'
import QueryBar from '../components/query/QueryBar.jsx'

export default function Glossary() {
  const { glossary, links, bulkRemoveGlossary, restoreDeleted } = useApp()
  const { t } = useLang()
  const { can } = useAuth()
  const canAssign = can('link_assigned')
  // Sunucu izin matrisi: ekle/duzenle = write, sil = delete (bilesensiz anahtar).
  const canWrite = can('write')
  const canDelete = can('delete')
  const [q, setQ] = useState('')
  const [queryText, setQueryText] = useQueryText('glossary')
  const qry = useTableQuery({
    entity: 'glossary',
    navKey: 'glossary',
    text: queryText,
    setText: setQueryText,
    enabled: can('read'),
    rev: glossary.map((g) => `${g.id}:${g.updatedAt || ''}:${g.term}:${g.definition}`).join('|'),
  })
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [linkTarget, setLinkTarget] = useState(null)
  // Aşama 6 (14 §8): kullanım görünümleri.
  const [tab, setTab] = useState('terms')
  const [usageTerm, setUsageTerm] = useState(null)
  const [prefill, setPrefill] = useState(null)
  const [bulkLinkOpen, setBulkLinkOpen] = useState(false)
  // Yorumlari acilan sozluk terimi (gereksinim/test ile AYNI bilesen).
  const [commentTarget, setCommentTarget] = useState(null)
  // Silme oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [deleteTarget, setDeleteTarget] = useState(null) // { ids, label } | null

  const del = useUndoableDelete(bulkRemoveGlossary, {
    restoreFn: (ids) => restoreDeleted('glossary', ids),
  })
  const pendingSet = useMemo(() => new Set(del.pendingIds), [del.pendingIds])

  const rows = useMemo(() => {
    if (qry.qb.active) return qry.qb.rows
    return glossary
      .filter((g) => searchMatches(q, g.text_id, g.term, g.definition))
      .sort((a, b) => (a.term || '').localeCompare(b.term || '', 'tr'))
  }, [glossary, q, qry.qb.active, qry.qb.rows])

  const visibleRows = useMemo(() => rows.filter((g) => !pendingSet.has(g.id)), [rows, pendingSet])
  const visibleIds = useMemo(() => visibleRows.map((g) => g.id), [visibleRows])
  const sel = useBulkSelection(visibleIds)

  const assignCounts = useMemo(() => buildAssignedToCounts(links), [links])
  const assignCount = (id) => assignCounts.get(id) || 0

  const openCreate = () => {
    setEditing(null)
    setPrefill(null)
    setFormOpen(true)
  }
  // Tanımlanmamış aday -> "Sözlüğe ekle": form aday adıyla açılır, tanım kullanıcıdan alınır.
  const addCandidate = (c) => {
    setEditing(null)
    setPrefill({ term: c.candidate, definition: '' })
    setFormOpen(true)
  }
  const openEdit = (g) => {
    setEditing(g)
    setFormOpen(true)
  }

  const handleDelete = (g) => {
    setDeleteTarget({ ids: [g.id], label: `${g.text_id} — ${g.term}` })
  }
  const handleBulkDelete = () => {
    if (sel.count === 0) return
    setDeleteTarget({ ids: sel.selectedIds, label: `${sel.count} ${t('glo.records')}` })
  }
  const confirmDelete = async (reason) => {
    const { ids } = deleteTarget
    sel.clear()
    await del.schedule(ids, reason)
    setDeleteTarget(null)
  }

  const selectedRows = useMemo(
    () => visibleRows.filter((g) => sel.selectedSet.has(g.id)),
    [visibleRows, sel.selectedSet],
  )

  return (
    <div className="space-y-4">
      <div className="gx-page-bar">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">{t('nav.glossary')}</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          <span className="font-bold text-slate-800 dark:text-slate-100">
            {visibleRows.length}
          </span>{' '}
          {t('glo.records')}
        </p>
        <Tabs
          variant="segment"
          className="min-w-0 max-w-full overflow-x-auto [&>button]:shrink-0"
          idPrefix="glo"
          ariaLabel={t('glx.tabs')}
          value={tab}
          onChange={setTab}
          testIdPrefix="glo-tab-"
          tabs={[
            { key: 'terms', label: t('glx.tab.terms') },
            { key: 'unused', label: t('glx.tab.unused') },
            { key: 'candidates', label: t('glx.tab.candidates') },
            { key: 'abbr', label: t('glx.tab.abbr') },
          ]}
        />
        {canWrite && (
          <button onClick={openCreate} className="btn-primary ml-auto" data-testid="glossary-add">
            <IconPlus size={18} /> {t('glo.add')}
          </button>
        )}
      </div>
      {tab === 'unused' && (
        <div {...tabPanelProps('glo', tab)}>
          <UnusedTerms />
        </div>
      )}
      {tab === 'candidates' && (
        <div {...tabPanelProps('glo', tab)}>
          <UndefinedCandidates onAdd={addCandidate} canAdd={canWrite} />
        </div>
      )}
      {tab === 'abbr' && (
        <div {...tabPanelProps('glo', tab)}>
          <DocAbbreviations />
        </div>
      )}
      {tab === 'terms' && (
        <div ref={qry.tableRef} className="space-y-3">
          <QueryBar {...qry.barProps} />
          <label className="block space-y-1 text-xs text-ui-text-3">
            <span>{t('qry.simpleSearch')}</span>
            <input
              className="input !py-1.5 text-sm"
              placeholder={t('glo.searchPh')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              disabled={qry.qb.active}
            />
          </label>
          {qry.qb.active && qry.qb.hasMore && (
            <button
              type="button"
              className="btn-secondary"
              disabled={qry.qb.loadingMore}
              onClick={qry.qb.loadMore}
            >
              {t('qry.more', { n: qry.qb.total - qry.qb.rows.length })}
            </button>
          )}

          {visibleRows.length > 0 && (
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-brand-600 dark:border-slate-600"
                checked={sel.allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = sel.someSelected
                }}
                onChange={sel.toggleAll}
              />
              {t('bulk.selectAll')}
            </label>
          )}

          <BulkActionBar
            count={sel.count}
            onDelete={canDelete ? handleBulkDelete : undefined}
            onLink={canAssign ? () => setBulkLinkOpen(true) : undefined}
            onClear={sel.clear}
            canLink={canAssign}
          />

          {visibleRows.length === 0 ? (
            <div className="card flex flex-col items-center justify-center gap-2 py-16 text-center">
              <p className="text-base font-semibold text-slate-600 dark:text-slate-300">
                {t('tbl.noResult')}
              </p>
              <p className="text-sm text-slate-400">{t('glo.emptySub')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visibleRows.map((g) => {
                const checked = sel.selectedSet.has(g.id)
                return (
                  <div
                    key={g.id}
                    className={`card flex flex-col gap-2 p-4 ${checked ? 'ring-2 ring-brand-400 dark:ring-brand-500' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <label className="ui-check-hit -mt-0.5">
                          <input
                            type="checkbox"
                            className="h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-brand-600 dark:border-slate-600"
                            checked={checked}
                            onChange={() => sel.toggleRow(g.id)}
                          />
                        </label>
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-bold text-brand-600 dark:text-brand-400">
                            {g.text_id}
                          </div>
                          <div className="text-base font-bold text-slate-900 dark:text-white">
                            {g.term}
                          </div>
                        </div>
                      </div>
                      <span
                        className="shrink-0 rounded-full bg-cyan-100 px-2 py-0.5 text-[11px] font-bold text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300"
                        title={t('glo.assignedCount')}
                      >
                        {assignCount(g.id)} {t('glo.assigned')}
                      </span>
                    </div>
                    <p className="flex-1 text-sm text-slate-600 dark:text-slate-300">
                      {g.definition || '—'}
                    </p>
                    <div className="flex items-center justify-end gap-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                      {canAssign && (
                        <button
                          onClick={() => setLinkTarget(g)}
                          className="btn-ghost !px-2 !py-1.5 text-brand-600 dark:text-brand-400"
                          title={t('glo.manageAssign')}
                        >
                          <IconLink size={16} />
                        </button>
                      )}
                      <button
                        onClick={() => setUsageTerm(g)}
                        className="btn-ghost !px-2 !py-1.5 text-xs font-semibold"
                        title={t('glx.usedIn.title')}
                        data-testid={`glossary-usage-${g.id}`}
                      >
                        {t('glx.usedIn.short')}
                      </button>
                      <button
                        onClick={() => setCommentTarget(g)}
                        className="btn-ghost !px-2 !py-1.5"
                        title={t('view.tab.comments')}
                        data-testid={`glossary-comments-${g.id}`}
                      >
                        <IconComment size={16} />
                      </button>
                      {canWrite && (
                        <button
                          onClick={() => openEdit(g)}
                          className="btn-ghost !px-2 !py-1.5"
                          title={t('tbl.edit')}
                          data-testid={`glossary-edit-${g.id}`}
                        >
                          <IconEdit size={16} />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleDelete(g)}
                          className="btn-ghost !px-2 !py-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title={t('tbl.delete')}
                          data-testid={`glossary-delete-${g.id}`}
                        >
                          <IconTrash size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
      <GlossaryForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        initial={prefill}
      />
      {usageTerm && <TermUsageModal term={usageTerm} onClose={() => setUsageTerm(null)} />}
      <LinkManager
        open={Boolean(linkTarget)}
        onClose={() => setLinkTarget(null)}
        subject={linkTarget}
        subjectKind="glossary"
      />
      <BulkLinkModal
        open={bulkLinkOpen}
        onClose={() => setBulkLinkOpen(false)}
        subjectKind="glossary"
        sources={selectedRows}
        onDone={sel.clear}
      />
      <UndoToast
        open={del.isPending}
        count={del.pendingIds.length}
        secondsLeft={del.secondsLeft}
        onUndo={del.undo}
        error={del.error}
        skipped={del.skipped}
        onDismiss={del.dismiss}
      />
      <CommentsModal
        entityType="glossary"
        row={commentTarget}
        title={commentTarget ? `${commentTarget.text_id} — ${commentTarget.term}` : ''}
        onClose={() => setCommentTarget(null)}
      />
      <ReasonModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        itemLabel={deleteTarget?.label}
      />
    </div>
  )
}
