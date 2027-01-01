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
import { IconPlus, IconLink } from '../components/common/Icons.jsx'
import { LIST_HEAD, TAB_STRIP } from '../components/common/pageClasses.js'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import CommentsModal from '../components/comments/CommentsModal.jsx'
import { buildAssignedToCounts } from '../utils/rowIndexes.js'
import { searchMatches } from '../utils/search.js'
import {
  Button,
  EmptyState,
  Input,
  SkeletonRows,
  Tabs,
  tabPanelProps,
} from '../components/ui/index.js'
import LoadError from '../components/common/LoadError.jsx'
import {
  DocAbbreviations,
  TermUsageModal,
  UndefinedCandidates,
  UnusedTerms,
  useTermUsageCounts,
} from '../components/glossary/GlossaryUsage.jsx'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useUndoableDelete } from '../hooks/useUndoableDelete.js'
import useTableQuery from '../hooks/useTableQuery.js'
import useQueryText from '../hooks/useQueryText.js'
import QueryBar from '../components/query/QueryBar.jsx'

export default function Glossary() {
  const { projectId, glossary, links, bulkRemoveGlossary, restoreDeleted, loading, loadError } =
    useApp()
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
  const usage = useTermUsageCounts(projectId, glossary)
  const usageCounts = usage.data?.counts
  const noTerms = glossary.every((g) => pendingSet.has(g.id))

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
  const cardActions = (g) =>
    [
      can('read') && {
        key: 'comments',
        label: t('view.tab.comments'),
        onSelect: () => setCommentTarget(g),
        testId: `glossary-comments-${g.id}`,
      },
      canWrite && {
        key: 'edit',
        label: t('tbl.edit'),
        onSelect: () => openEdit(g),
        testId: `glossary-edit-${g.id}`,
      },
      canDelete && {
        key: 'delete',
        label: t('tbl.delete'),
        danger: true,
        onSelect: () => handleDelete(g),
        testId: `glossary-delete-${g.id}`,
      },
    ].filter(Boolean)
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
    <div className="space-y-3">
      <div className="gx-page-bar">
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('nav.glossary')}</h1>
        {!(noTerms && (loading || loadError)) && (
          <p className="text-[13px] tabular-nums text-ui-text-2">
            {visibleRows.length} {t('glo.records')}
          </p>
        )}
        {/* Telefonda şerit ikinci satıra iner; ekleme düğmesi başlığın karşısında kalır. */}
        <div className="flex min-w-0 max-sm:order-last max-sm:basis-full sm:-my-1">
          <Tabs
            className={TAB_STRIP}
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
        </div>
        {canWrite && (
          <Button
            variant="soft"
            onClick={openCreate}
            className="ml-auto"
            data-testid="glossary-add"
            data-icon-only=""
          >
            <IconPlus size={16} />
            <span className="max-sm:sr-only">{t('glo.add')}</span>
          </Button>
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
          <DocAbbreviations canAdd={canWrite} onAdd={addCandidate} terms={glossary} />
        </div>
      )}
      {tab === 'terms' && (
        <div ref={qry.tableRef} className="space-y-3">
          <QueryBar {...qry.barProps} />
          <div className="card overflow-hidden">
            {!noTerms && (
              <div className={LIST_HEAD}>
                {visibleRows.length > 0 && (
                  <label className="flex min-h-6 cursor-pointer items-center gap-3 text-[13px] text-ui-text-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer"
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
                  inline
                  count={sel.count}
                  onDelete={canDelete ? handleBulkDelete : undefined}
                  onLink={canAssign ? () => setBulkLinkOpen(true) : undefined}
                  onClear={sel.clear}
                  canLink={canAssign}
                />
                <label className="w-full sm:ml-auto sm:w-72">
                  <span className="sr-only">{t('qry.simpleSearch')}</span>
                  <Input
                    data-ot-arama=""
                    placeholder={t('glo.searchPh')}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    disabled={qry.qb.active}
                  />
                </label>
              </div>
            )}
            {qry.qb.status === 'loading' || (noTerms && loading) ? (
              <SkeletonRows label={t('app.loading')} />
            ) : noTerms && loadError ? (
              <LoadError fill error={loadError} title={t('eksikD.err.load')} />
            ) : visibleRows.length === 0 && qry.qb.error ? null : visibleRows.length === 0 ? (
              <EmptyState
                illustration={noTerms ? 'box' : 'search'}
                title={t(noTerms ? 'glo.empty' : 'tbl.noResult')}
                hint={noTerms ? t(canWrite ? 'glo.emptySub' : 'glo.emptyReadOnly') : null}
              />
            ) : (
              <ul>
                {visibleRows.map((g) => {
                  const checked = sel.selectedSet.has(g.id)
                  const assigned = assignCount(g.id)
                  const actions = cardActions(g)
                  return (
                    <li
                      key={g.id}
                      {...(actions.length > 0 && actionTarget)}
                      className={`grid grid-cols-[1rem_minmax(0,1fr)_2rem] items-center gap-x-3 gap-y-1 border-t border-ui-line px-4 py-1.5 first:border-t-0 lg:grid-cols-[1rem_18rem_minmax(0,1fr)_16rem_2rem] ${checked ? 'bg-ui-accent-soft/40' : ''}`}
                    >
                      <label className="-m-2 grid h-8 w-8 cursor-pointer place-items-center">
                        <input
                          type="checkbox"
                          aria-label={t('bulk.selectRow', {
                            code: [g.term, g.text_id].filter(Boolean).join(' — '),
                          })}
                          className="h-4 w-4 shrink-0 cursor-pointer"
                          checked={checked}
                          onChange={() => sel.toggleRow(g.id)}
                        />
                      </label>
                      <p className="flex min-w-0 items-baseline gap-3">
                        <span className="shrink-0 font-mono text-xs text-ui-text-2">
                          {g.text_id}
                        </span>
                        <span className="min-w-0 break-words text-[13px] font-semibold text-ui-text">
                          {g.term}
                        </span>
                      </p>
                      <p className="min-w-0 break-words text-[13px] text-ui-text-2 max-lg:col-span-2 max-lg:col-start-2 max-lg:row-start-2">
                        {g.definition || '—'}
                      </p>
                      {/* İki sütun da sabit genişliktedir: sayı gelince satır kaymaz. */}
                      <div className="flex min-h-8 items-center gap-3 max-lg:col-span-2 max-lg:col-start-2 max-lg:row-start-3 max-lg:-ml-[13px]">
                        <span className="flex w-36">
                          {!usage.loading && (
                            <Button
                              variant="ghost"
                              onClick={() => setUsageTerm(g)}
                              title={t('glx.usedIn.title')}
                              data-testid={`glossary-usage-${g.id}`}
                            >
                              {usageCounts
                                ? t('glx.usedIn.count', { n: usageCounts[g.id] || 0 })
                                : t('glx.usedIn.short')}
                            </Button>
                          )}
                        </span>
                        {canAssign ? (
                          <Button
                            variant="ghost"
                            onClick={() => setLinkTarget(g)}
                            title={t('glo.manageAssign')}
                            data-testid={`glossary-assign-${g.id}`}
                          >
                            <IconLink size={14} /> {assigned} {t('glo.assigned')}
                          </Button>
                        ) : (
                          assigned > 0 && (
                            <span
                              className="inline-flex items-center gap-1 px-[13px] text-[13px] text-ui-text-2"
                              title={t('glo.assignedCount')}
                              data-testid={`glossary-assign-${g.id}`}
                            >
                              <IconLink size={14} /> {assigned} {t('glo.assigned')}
                            </span>
                          )
                        )}
                      </div>
                      <div className="-mr-[9px] flex justify-end max-lg:col-start-3 max-lg:row-start-1">
                        <ContextActions
                          label={`${g.text_id} — ${g.term}`}
                          items={actions}
                          testId={`glossary-actions-${g.id}`}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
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
        onHold={del.hold}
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
