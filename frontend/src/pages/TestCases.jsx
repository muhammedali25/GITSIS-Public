// ============================================================================
//  TestCases.jsx  —  Test senaryosu sayfasi (Acceptance / System / Sub-system).
//  Tek bilesen, `pageKey` ile hangi test tipinin gosterilecegini belirler
//  (TEST_PAGES). Tip kilitli. Verifies bagi (strict) LinkManager ile yonetilir.
//  Test SONUCU (Passed/Failed/In Review) formdan ELLE girilmez: tablodaki
//  Onay (checkmark, tam konsensus) / Reddet (tek yetkili, derhal) aksiyonlarindan
//  turetilir; bu sonuc backend'de bagli gereksinim(ler)e cascade edilir (bkz.
//  cascade.js, server.js recomputeApproval/reject).
//  Toplu islem: coklu secim + 5 sn geri alinabilir toplu silme + toplu linkle.
//  Izin/onay: 12 kademeli RBAC (can) + consensus onay + kilit (freeze).
//  Kayitli Gorunum (Issue #105): filtre + sutun duzeni + satir duzeni bir
//  isimle kalici saklanir (ViewBar / useEntityViews); gorunum secilmediginde
//  sayfa eskisi gibi (sessionStorage filtreleri, varsayilan sutunlar) calisir.
// ============================================================================
import { useCallback, useMemo, useRef, useState } from 'react'
import { getTestCase } from '../services/dataService.js'
import useCellCommit from '../hooks/useCellCommit.js'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { useThreadCounts } from '../components/review/useThreadCounts.js'
import NoReadAccess from '../components/common/NoReadAccess.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import EntityTable from '../components/common/EntityTable.jsx'
import TestForm from '../components/tests/TestForm.jsx'
import { emitNotice } from '../utils/notify.js'
import BatchRun from '../components/tests/BatchRun.jsx'
import { RunSuccessHost } from '../components/tests/RunSuccess.jsx'
import { decisionIndex } from '../utils/itemStatus.js'
import { VERIFICATION_METHODS } from '../utils/testVerification.js'
import AttributeManager from '../components/requirements/AttributeManager.jsx'
import LinkManager from '../components/traceability/LinkManager.jsx'
import BulkActionBar from '../components/common/BulkActionBar.jsx'
import BulkLinkModal from '../components/common/BulkLinkModal.jsx'
import BulkAssignModal from '../components/common/BulkAssignModal.jsx'
import BulkTransitionDialog from '../components/workflow/BulkTransitionDialog.jsx'
import BulkAssignResultToast from '../components/common/BulkAssignResultToast.jsx'
import BulkFieldModal from '../components/common/BulkFieldModal.jsx'
import DuplicateDialog from '../components/common/DuplicateDialog.jsx'
import ViewExcelMenu from '../components/common/ViewExcelMenu.jsx'
import DocScopeBar from '../components/common/DocScopeBar.jsx'
import { useDocumentScope } from '../hooks/useDocumentScope.js'
import { ownerBlockOf } from '../utils/docTable.js'
import UndoToast from '../components/common/UndoToast.jsx'
import { useItemDeepLink } from '../hooks/useItemDeepLink.js'
import { copyItemLink } from '../utils/routes.js'
import { pageNavLabel, pageAddLabel } from '../utils/pageLabels.js'
import ViewModal from '../components/common/ViewModal.jsx'
import ImpactDialog from '../components/impact/ImpactDialog.jsx'
import { useCreateIntent } from '../hooks/useCreateIntent.js'
import { useShell } from '../components/shell/ShellContext.jsx'
import RecordPanel from '../components/shell/RecordPanel.jsx'
import ToolPanel from '../components/shell/ToolPanel.jsx'
import DensityControl from '../components/shell/DensityControl.jsx'
import { useRecordPanel } from '../components/shell/useRecordPanel.js'
import { panelColumnKeys } from '../components/shell/panelColumns.js'
import { SplitPane, useMediaQuery } from '../components/ui/index.js'
import { useUiPref } from '../utils/uiPrefs.js'
import { sharedCodePrefix } from '../utils/traceState.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import FilterBar, { FilterSummary } from '../components/common/FilterBar.jsx'
import ViewBar, { TablePager } from '../components/common/ViewBar.jsx'
import QueryBar, { ChipsGuard } from '../components/query/QueryBar.jsx'
import QueryMore from '../components/query/QueryMore.jsx'
import useTableQuery from '../hooks/useTableQuery.js'
import { freshestRows, queryPageInfo, typeScopeOf } from '../utils/queryTable.js'
import { quoteValue } from '../utils/queryLang.js'
import { TypeBadge } from '../components/common/Badge.jsx'
import { IconPlus } from '../components/common/Icons.jsx'
import { testPageConfig } from '../utils/pageConfig.js'
import { componentKeyOf } from '../utils/permissions.js'
import useDataModel from '../hooks/useDataModel.js'
import { buildSuspectIndex, suspectCountOf } from '../utils/rowIndexes.js'
import { buildLinkIndex, linkCountOf, linkSummaryOf } from '../utils/linkIndex.js'
import { getDisplayLabel } from '../utils/format.js'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useUndoableDelete } from '../hooks/useUndoableDelete.js'
import { useEntityFilters, matchesFilters } from '../hooks/useEntityFilters.js'
import useWorkflowStates, { workflowRev } from '../hooks/useWorkflowStates.js'
import { dataRev } from '../utils/dataRev.js'
import { filterableAttrDefs, testStatusOptions, testStatusOf } from '../utils/filterOptions.js'
import { useEntityViews } from '../hooks/useEntityViews.js'
import {
  DEFAULT_ROW_LAYOUT,
  columnCatalog,
  entityAttrDefs,
  nextSortLayout,
  paginate,
  sortRows,
} from '../utils/viewConfig.js'

export default function TestCases({
  pageKey,
  navKey = pageKey,
  titleOverride = null,
  fieldFilter = null,
  onOpenSuspect,
}) {
  // titleOverride / fieldFilter: menuye eklenen OZEL sayfalar icin (Issue #9).
  const { model } = useDataModel()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cfg = useMemo(() => testPageConfig(pageKey), [pageKey, model])
  const {
    testCases,
    links,
    requirements,
    fields,
    attributeDefs,
    personnel,
    approvals,
    bulkRemoveTestCases,
    restoreDeleted,
    editTestCase,
    projectId,
    loading,
    loadedProjectId,
  } = useApp()
  const { t } = useLang()
  const { can, isProjectLead, currentUser } = useAuth()
  const fx = useEntityFilters(navKey)
  // 5b: yaşam döngüsü durumu — tek toplu çağrı (sütun, süzgeç).
  const verificationMethods = useMemo(
    () => VERIFICATION_METHODS.map((key) => ({ key, label: t(`tv.method.${key}`) })),
    [t],
  )
  const wfStates = useWorkflowStates('testcase', { rev: workflowRev(testCases) })
  // 2b-3 (K-2): belge süzgeci + "Belge" sütunu.
  const dscope = useDocumentScope({ projectId, enabled: can('read') })
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [linkTarget, setLinkTarget] = useState(null)
  const [bulkLinkOpen, setBulkLinkOpen] = useState(false)
  // Issue #120: toplu atama modali + islem sonucu ozeti (atlanan kayitlar).
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false)
  const [assignResult, setAssignResult] = useState(null)
  // 2b-2: toplu alan değiştirme, çoğaltma, görünüm Excel'i.
  const [bulkEditOpen, setBulkEditOpen] = useState(false)
  const [dupRows, setDupRows] = useState(null)
  // Toplu koşum: başlatıldığı andaki sıralı test kimlikleri.
  const [batchIds, setBatchIds] = useState(null)
  const columnsRef = useRef(null)
  const [viewRow, setViewRow] = useState(null)
  // Kosum kaydi sonrasi liste tazelenir; modal guncel kaydi gostersin.
  const viewRowLive = useMemo(
    () => (viewRow ? testCases.find((x) => x.id === viewRow.id) || viewRow : null),
    [viewRow, testCases],
  )
  // ?item=<id> ile ayrinti modalini URL'ye bagla (derin baglanti).
  const probeTest = useCallback((id) => getTestCase(projectId, id), [projectId])
  useItemDeepLink(testCases, viewRow, setViewRow, {
    ready: !loading && loadedProjectId === projectId,
    probe: probeTest,
  })
  // Yeni kabuk: sikı tablo + sag yan panel (Klasik gorunumde / dar ekranda modal korunur).
  const shell = useShell()
  const wide = useMediaQuery('(min-width: 768px)', true)
  const v2 = shell.v2
  const panelMode = v2 && wide
  const [density, setDensity] = useUiPref('density')
  const [panelWidth, setPanelWidth] = useUiPref('panelWidth')
  // Etki analizi: GET /impact?itemType=testcase (dogruladigi gereksinimler + ust zincir).
  const [impactRow, setImpactRow] = useState(null)
  // Issue #123: genisletilmis satirdaki bag kodundan acilan HEDEF gereksinim.
  const [linkedRow, setLinkedRow] = useState(null)
  const [attrMgr, setAttrMgr] = useState(false)
  // Silme oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [deleteTarget, setDeleteTarget] = useState(null) // { ids, label } | null

  const comp = pageKey // izin bileson anahtari = sayfa anahtari
  // Test sayfalari daima tek tipe kilitlidir (TEST_PAGES); tabloda tekrari
  // onlemek icin 'type' sutunu kaldirilir, baslik yaninda rozet gosterilir.
  // Yöntem ve çoklu atanan sütunları Görünüm'den isteğe bağlı açılır.
  const tableColumns = useMemo(
    () =>
      (cfg?.allTypes?.length || 0) <= 1
        ? [
            'field',
            'workflowState',
            'status',
            'links',
            'linkTargets',
            'verificationMethod',
            'assignees',
            'document',
          ]
        : [
            'type',
            'field',
            'workflowState',
            'status',
            'links',
            'linkTargets',
            'verificationMethod',
            'assignees',
            'document',
          ],
    [cfg],
  )
  // Issue #97: tek kimlik dunyasi — oy veren kimligi her zaman kullanici id'si.
  const canRead = can('read', comp)
  const canAdd = can('add_test', comp)
  const canFields = can('manage_fields')
  const canEditRow = () => can('write', comp)
  const canDeleteRow = () => can('delete', comp)
  const ownerBlockFor = (r) => ownerBlockOf(dscope.placementFor(r), currentUser?.id, t)
  const canLinksRow = () => can('link_verifies', comp)
  // Koşum onaylı (kilitli) testte de yapılır; izin testin tipine göredir.
  const canRunRow = useCallback((r) => can('execute_test', componentKeyOf('test', r.type)), [can])

  const del = useUndoableDelete(bulkRemoveTestCases, {
    restoreFn: (ids) => restoreDeleted('testcase', ids),
  })
  const pendingSet = useMemo(() => new Set(del.pendingIds), [del.pendingIds])

  // Test sayfalari DAIMA tek tipe kilitlidir (TEST_PAGES), bu yuzden filtre
  // cubugunda Tip secenegi gosterilmez — tablodaki 'type' sutunuyla ayni kural.
  // Durum burada test SONUCUDUR; gereksinim sayfalarindaki "dogrulanamaz"
  // ayrimi test tarafinda anlamsizdir (bkz. filterOptions.js).
  const filterAttrDefs = useMemo(
    () => filterableAttrDefs(attributeDefs, 'testcase'),
    [attributeDefs],
  )
  const statusOptions = useMemo(() => testStatusOptions(t), [t])

  // --- Kayitli Gorunum (Saved View) ------------------------------------------
  //  Sutun katalogu EntityTable'in cizebilecegi TUM sutunlardir (onay
  //  sutunlari dahil); oznitelik sutunlari icin EntityTable ile AYNI liste
  //  kullanilir (entityAttrDefs).
  const columnAttrDefs = useMemo(() => entityAttrDefs(attributeDefs, 'testcase'), [attributeDefs])
  const catalog = useMemo(
    () =>
      columnCatalog({
        t,
        columns: tableColumns,
        attrDefs: columnAttrDefs,
        showApproval: true,
        statusLabel: t('tbl.th.testResult'),
        approvalStatusLabel: t('tbl.th.defApproval'),
      }),
    [t, tableColumns, columnAttrDefs],
  )
  const vw = useEntityViews({
    projectId,
    navKey,
    catalog,
    filters: fx.filters,
    onApplyFilters: fx.replace,
  })

  // Adım 12 (A2): sorgu satırı doluyken satırlar sunucudan gelir; sayfanın tip kısıtı sunucuya `scope` ile gider,
  // alan süzgeci (sorgu dilinde alan yok) istemcide uygulanır. Boşken eski yol aynen çalışır.
  const pageTypes = cfg?.allTypes || [cfg?.lockedType]
  const tq = useTableQuery({
    entity: 'testcase',
    navKey,
    fx,
    rowLayout: vw.rowLayout,
    scope: typeScopeOf(pageTypes, quoteValue),
    // Koşum kaydı sürümü artırmaz: sorgu satırı veri imzasıyla yeniden okur.
    rev: dataRev(testCases),
    enabled: canRead,
  })
  const qb = tq.qb
  // Hücre kaydı (PATCH …/field) + "aşağı doldur" (toplu düzenleme penceresi önayarlı açılır).
  const cell = useCellCommit('testcase', { onRow: qb.patchRow })
  const [fill, setFill] = useState(null) // { rows, preset }
  const queryRows = useMemo(
    () =>
      qb.active
        ? freshestRows(qb.rows, testCases).filter(
            (tc) => pageTypes.includes(tc.type) && (!fieldFilter || tc.field === fieldFilter),
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qb.active, qb.rows, testCases, cfg, fieldFilter],
  )

  const rows = useMemo(() => {
    if (queryRows) return queryRows
    return testCases
      .filter((tc) => (cfg?.allTypes || [cfg?.lockedType]).includes(tc.type))
      .filter((tc) => !fieldFilter || tc.field === fieldFilter)
      .filter((tc) =>
        matchesFilters(tc, fx.filters, testStatusOf, filterAttrDefs, wfStates.stateOf),
      )
      .filter(dscope.matches)
      .sort((a, b) => a.text_id.localeCompare(b.text_id, undefined, { numeric: true }))
  }, [
    queryRows,
    testCases,
    cfg,
    fx.filters,
    fieldFilter,
    filterAttrDefs,
    dscope.matches,
    wfStates.stateOf,
  ])

  const visibleRows = useMemo(() => rows.filter((r) => !pendingSet.has(r.id)), [rows, pendingSet])
  // Gorunumun satir duzeni: once siralama olcutu, sonra sayfalama.
  // Belge süzgeci etkinken (ve kullanıcı kendi sıralamasını seçmediyse) belge sırası.
  const userSorted = vw.rowLayout.sortBy !== DEFAULT_ROW_LAYOUT.sortBy
  const sortedRows = useMemo(
    () =>
      qb.active
        ? visibleRows // sıralama sunucuda (`sort`)
        : dscope.active && !userSorted
          ? dscope.orderRows(visibleRows, false)
          : sortRows(visibleRows, vw.rowLayout),
    [qb.active, visibleRows, vw.rowLayout, dscope, userSorted],
  )
  // Alan kapsamı istemcide uygulanıyorsa sunucu toplamı görünen satırları yansıtmaz: görünen sayı gösterilir.
  const narrowed = qb.active && Boolean(fieldFilter)
  const pageInfo = useMemo(
    () =>
      qb.active
        ? queryPageInfo(sortedRows, narrowed ? sortedRows.length : qb.total)
        : paginate(sortedRows, vw.rowLayout.pageSize, vw.page),
    [qb.active, qb.total, narrowed, sortedRows, vw.rowLayout.pageSize, vw.page],
  )
  const shownCount = qb.active && !narrowed ? qb.total : visibleRows.length
  // Toplu secim O ANDA GORUNEN sayfayla sinirlidir (bkz. Hierarchy.jsx).
  const visibleIds = useMemo(() => pageInfo.rows.map((r) => r.id), [pageInfo.rows])
  // Onaylı testi yalnız koşturabilecek kullanıcı seçer; öteki toplu işlemler onu atlar.
  const lockedIds = useMemo(
    () => new Set(pageInfo.rows.filter((r) => r.locked && !canRunRow(r)).map((r) => r.id)),
    [pageInfo.rows, canRunRow],
  )
  const [bulkTransitionOpen, setBulkTransitionOpen] = useState(false)
  const sel = useBulkSelection(visibleIds, lockedIds)

  // Issue #123: bag indeksi TEK GECISTE kurulur; sayac ve satir genisletmedeki
  // "doğruladığı gereksinimler" listesi ayni indeksten okunur (satir basina
  // tarama/istek yok).
  const linkIndex = useMemo(
    () => buildLinkIndex({ links, requirements, testCases }),
    [links, requirements, testCases],
  )
  const linkCountFor = (id) => linkCountOf(linkIndex, id)
  const linkSummaryFor = (tc) => linkSummaryOf(linkIndex, tc)

  // Issue #57: testin supheli GIRIS bag sayisi (gelen Verifies) — gosterge.
  const suspectIndex = useMemo(() => buildSuspectIndex(links), [links])
  const suspectCountFor = (tc) => suspectCountOf(suspectIndex, tc.id, 'test')

  // --- Onay bilgisi ----------------------------------------------------------
  const decisions = useMemo(() => decisionIndex(approvals), [approvals])
  const approvalInfoFor = (r) => ({
    votes: decisions.get(`testcase:${r.id}`) || null,
    approved: r.approvalStatus === 'Approved',
  })

  // Aşama 2: satırlardaki açık tartışma çipleri (toplu okunur, satır başına istek yok).
  const threadCounts = useThreadCounts(projectId, 'testcase')

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }
  // Süzgeç açıkken eklenen test listede görünmeyebilir: kullanıcı kaydın kaybolduğunu sanmasın.
  const announceHidden = (tc) => {
    if (!dscope.active && !fx.activeCount) return
    emitNotice(
      'test.hiddenByFilter',
      'info',
      { code: tc?.text_id || '' },
      {
        action: {
          labelKey: 'test.showAll',
          onClick: () => {
            if (dscope.active) dscope.setDoc('')
            if (fx.activeCount) fx.clear()
          },
        },
      },
    )
  }
  const openEdit = (tc) => {
    setEditing(tc)
    setFormOpen(true)
  }
  // Kullanicinin ACTIGI surum gonderilir (sonradan tazelenen listeden degil).
  // `extra`: değişiklik notu (CHANGE_NOTE_REQUIRED sonrası istenir) gibi ek alanlar.
  const saveDescription = (r, html, extra = {}) =>
    editTestCase(r.id, { description: html, expectedVersion: r.version, ...extra })

  const handleDelete = (tc) => {
    setDeleteTarget({ ids: [tc.id], label: `${tc.text_id} — ${getDisplayLabel(tc).text}` })
  }
  const handleBulkDelete = () => {
    if (editableRows.length === 0) return
    setDeleteTarget({
      ids: editableRows.map((r) => r.id),
      label: `${editableRows.length} ${t('test.records')}`,
    })
  }
  const confirmDelete = async (reason) => {
    const { ids } = deleteTarget
    sel.clear()
    await del.schedule(ids, reason)
    setDeleteTarget(null)
  }

  const selectedRows = useMemo(
    () => pageInfo.rows.filter((r) => sel.selectedSet.has(r.id)),
    [pageInfo.rows, sel.selectedSet],
  )
  // Koşum dışındaki toplu işlemler onaylı testlere uygulanmaz.
  const editableRows = useMemo(() => selectedRows.filter((r) => !r.locked), [selectedRows])
  const runnableRows = selectedRows.filter(canRunRow)
  const startBatch = () =>
    setBatchIds(
      [...runnableRows]
        .sort((a, b) => a.text_id.localeCompare(b.text_id, undefined, { numeric: true }))
        .map((r) => r.id),
    )

  useCreateIntent(openCreate, { ready: !loading && loadedProjectId === projectId, allowed: canAdd })
  const { index: panelIndex, step: stepPanel } = useRecordPanel({
    enabled: panelMode,
    rows: pageInfo.rows,
    viewRow,
    setViewRow,
    ready: !loading && loadedProjectId === projectId,
    userId: currentUser?.id ?? null,
    navKey,
  })
  const codePrefix = useMemo(() => sharedCodePrefix(testCases.map((x) => x.text_id)), [testCases])

  if (!cfg) return null
  if (!canRead) return <NoReadAccess />

  const panel =
    panelMode && viewRowLive ? (
      <RecordPanel
        key={viewRowLive.id}
        row={viewRowLive}
        canWrite={can('write', comp)}
        onSaveDescription={saveDescription}
        statusLabel={t('tbl.th.testResult')}
        commentEntityType="testcase"
        baselineEntityType="testcase"
        approvalEntityType="testcase"
        showTestRuns
        canRecordRun={can('execute_test', comp)}
        onClose={() => setViewRow(null)}
        onPrev={panelIndex > 0 ? () => stepPanel(-1) : null}
        onNext={
          panelIndex >= 0 && panelIndex < pageInfo.rows.length - 1 ? () => stepPanel(1) : null
        }
        onCopyLink={(r) => copyItemLink(r.id)}
        canEdit={can('write', comp) && !viewRowLive.locked}
        onEdit={openEdit}
        ownerBlock={ownerBlockFor(viewRowLive)}
        linkKind="test"
        canManageLinks={canLinksRow()}
        onOpenLinked={(item) => setLinkedRow(item.node)}
        onImpact={setImpactRow}
        // Görev tanımı 27: maddenin işleri satır menüsünde değil, panelin "İşlemler" bölümündedir.
        itemActions={[
          canAdd && {
            key: 'duplicate',
            label: t('tbl2.dup.btn'),
            onSelect: () => setDupRows([viewRowLive]),
          },
          canDeleteRow(viewRowLive) && {
            key: 'delete',
            label: viewRowLive.locked ? t('tbl.lockedAction') : t('tbl.delete'),
            danger: true,
            disabled: Boolean(viewRowLive.locked),
            closedBy: 'edit',
            onSelect: () => handleDelete(viewRowLive),
          },
        ].filter(Boolean)}
      />
    ) : null

  const Title = v2 ? 'h1' : 'h2'
  const anyEditable = editableRows.length > 0
  const lockedCount = selectedRows.length - editableRows.length
  const canChange = canEditRow() && anyEditable
  const ownerOnlyNote =
    canDeleteRow() && editableRows.some(ownerBlockFor) ? t('tbl.ownerOnlyBulk') : ''
  const bulkBlock = (
    <>
      <BulkActionBar
        count={sel.count}
        onRun={runnableRows.length ? startBatch : undefined}
        note={
          [
            lockedCount &&
              (canEditRow() || canDeleteRow() || canLinksRow() || canAdd) &&
              t('tf.batch.lockedSkipped', { n: lockedCount }),
            ownerOnlyNote,
          ]
            .filter(Boolean)
            .join(' ') || null
        }
        onDelete={canDeleteRow() && anyEditable && !ownerOnlyNote ? handleBulkDelete : undefined}
        onLink={canLinksRow() && anyEditable ? () => setBulkLinkOpen(true) : undefined}
        onAssign={canChange ? () => setBulkAssignOpen(true) : undefined}
        onEdit={canChange ? () => setBulkEditOpen(true) : undefined}
        onTransition={canChange ? () => setBulkTransitionOpen(true) : undefined}
        onDuplicate={canAdd && anyEditable ? () => setDupRows(editableRows) : undefined}
        onClear={sel.clear}
        canLink={canLinksRow()}
        canAssign={canEditRow()}
      />
    </>
  )
  const tableBlock = (
    <>
      <EntityTable
        threadCounts={threadCounts}
        workflowStateFor={wfStates.stateOf}
        rows={pageInfo.rows}
        {...(v2
          ? {
              density,
              stickyCode: true,
              actionsMenu: true,
              codePrefix,
              shortenCodes: panelMode && Boolean(viewRowLive),
              scrollY: panelMode,
              activeRowId: panelMode ? (viewRow?.id ?? null) : null,
              onRowActivate: canRead ? setViewRow : undefined,
            }
          : {})}
        // Yan panel varken satırda düğme / menü yoktur: her iş panelde, tek yerdedir.
        hideActions={panelMode}
        onImpact={panelMode ? undefined : setImpactRow}
        cellEdit={{
          entityType: 'testcase',
          methods: verificationMethods,
          // Adım 12 (A1): PATCH …/field (expectedVersion = satırın sürümü); yanıtla YALNIZ o satır yerinde güncellenir.
          onCommit: cell.onCommit,
          onRefreshRow: cell.onRefreshRow,
          onFillDown: ({ rows: target, preset }) => {
            setFill({ rows: target.filter((r) => !r.locked), preset })
            setBulkEditOpen(true)
          },
        }}
        visibleColumnsRef={columnsRef}
        onDuplicate={panelMode ? undefined : (r) => setDupRows([r])}
        canDuplicateRow={() => canAdd}
        columns={tableColumns}
        columnKeys={dscope.withDocColumn(
          panelMode && viewRowLive ? panelColumnKeys(vw.columnKeys) : vw.columnKeys,
        )}
        placementFor={dscope.placementFor}
        sortBy={vw.rowLayout.sortBy}
        sortDir={vw.rowLayout.sortDir}
        onSort={(field) => {
          vw.setRowLayout(nextSortLayout(vw.rowLayout, field))
          vw.setPage(1)
        }}
        attributeEntityType="testcase"
        statusLabel={t('tbl.th.testResult')}
        approvalStatusLabel={t('tbl.th.defApproval')}
        testMode
        linkCountFor={linkCountFor}
        expandable
        linkSummaryFor={linkSummaryFor}
        onOpenLinked={canRead ? (item) => setLinkedRow(item.node) : undefined}
        // Bir test senaryosunun ALTI yoktur: genisletilmis satirda yalnizca DOGRULADIGI gereksinimler.
        expandShowsChildren={false}
        suspectCountFor={suspectCountFor}
        onOpenSuspect={onOpenSuspect}
        onView={canRead && !panelMode ? setViewRow : undefined}
        onCopyLink={canRead && !panelMode ? (r) => copyItemLink(r.id) : undefined}
        onEdit={panelMode ? undefined : openEdit}
        onDelete={panelMode ? undefined : handleDelete}
        onManageLinks={panelMode ? undefined : setLinkTarget}
        canEditRow={canEditRow}
        canDeleteRow={canDeleteRow}
        ownerBlockFor={ownerBlockFor}
        canManageLinksRow={canLinksRow}
        showApproval
        // Onay belge düzeyindedir (07-belge-onayi §5.2): tablo yalnız onay durumunu gösterir.
        approvalInfoFor={approvalInfoFor}
        selectable
        lockedSelectable={canRunRow}
        selectedIds={sel.selectedSet}
        onToggleRow={sel.toggleRow}
        onSelectRange={sel.selectMany}
        onToggleAll={sel.toggleAll}
        allSelected={sel.allSelected}
        someSelected={sel.someSelected}
      />
    </>
  )
  const pagerBlock = qb.active ? (
    <QueryMore qb={qb} shown={narrowed ? visibleRows.length : undefined} />
  ) : (
    <TablePager
      page={pageInfo.page}
      pageCount={pageInfo.pageCount}
      pageSize={pageInfo.pageSize}
      total={pageInfo.total}
      onPage={vw.setPage}
    />
  )
  const queryBlock = (
    <QueryBar {...tq.barProps} note={qb.active && fieldFilter ? t('qry.fieldNote') : null} />
  )
  const modals = (
    <>
      <TestForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        pageConfig={cfg}
        onCreated={announceHidden}
      />
      <AttributeManager open={attrMgr} onClose={() => setAttrMgr(false)} />
      <LinkManager
        open={Boolean(linkTarget)}
        onClose={() => setLinkTarget(null)}
        subject={linkTarget}
        subjectKind="test"
      />
      <BulkLinkModal
        open={bulkLinkOpen}
        onClose={() => setBulkLinkOpen(false)}
        subjectKind="test"
        sources={editableRows}
        onDone={sel.clear}
      />
      <BulkAssignModal
        open={bulkAssignOpen}
        onClose={() => setBulkAssignOpen(false)}
        rows={editableRows}
        entity="testcase"
        onDone={(result) => {
          setAssignResult(result)
          sel.clear()
        }}
      />
      <BulkAssignResultToast result={assignResult} onClose={() => setAssignResult(null)} />
      <BulkTransitionDialog
        open={bulkTransitionOpen}
        onClose={() => setBulkTransitionOpen(false)}
        entityType="testcase"
        rows={editableRows}
        onDone={() => sel.clear()}
      />
      <BulkFieldModal
        open={bulkEditOpen}
        onClose={() => {
          setBulkEditOpen(false)
          setFill(null)
        }}
        entityType="testcase"
        rows={fill ? fill.rows : editableRows}
        preset={fill?.preset || null}
        onDone={() => {
          sel.clear()
          setFill(null)
        }}
      />
      {batchIds && (
        <BatchRun
          ids={batchIds}
          onClose={(_saved, finished) => {
            setBatchIds(null)
            sel.selectMany(finished, false)
          }}
        />
      )}
      <DuplicateDialog
        open={Boolean(dupRows)}
        onClose={() => setDupRows(null)}
        entityType="testcase"
        rows={dupRows || []}
        onDone={() => sel.clear()}
      />
      <ViewModal
        open={Boolean(viewRow) && !panelMode}
        row={viewRowLive}
        onImpact={setImpactRow}
        canWrite={can('write', comp)}
        ownerBlock={ownerBlockFor(viewRowLive)}
        onClose={() => setViewRow(null)}
        onSaveDescription={saveDescription}
        statusLabel={t('tbl.th.testResult')}
        commentEntityType="testcase"
        baselineEntityType="testcase"
        approvalEntityType="testcase"
        showTestRuns
        canRecordRun={can('execute_test', comp)}
      />
      {/* Issue #123: bag listesinden acilan HEDEF gereksinim — salt okunur. */}
      <ViewModal
        open={Boolean(linkedRow)}
        row={linkedRow}
        canWrite={false}
        showStatus={false}
        showVerification
        onClose={() => setLinkedRow(null)}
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
      <ReasonModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        itemLabel={deleteTarget?.label}
      />
      <ImpactDialog
        open={Boolean(impactRow)}
        onClose={() => setImpactRow(null)}
        requirement={impactRow}
        itemType="testcase"
      />
    </>
  )

  const page = (
    <div className={panelMode ? 'flex h-full min-h-0 flex-col' : 'space-y-4'}>
      {panelMode ? (
        <>
          <div className="gx-list-head space-y-2.5 px-4 pb-2 pt-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Title className="text-lg font-bold text-slate-900 dark:text-white">
                    {titleOverride || pageNavLabel(t, cfg.key)}
                  </Title>
                  {cfg.lockedType && <TypeBadge value={cfg.lockedType} />}
                </div>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  <FilterSummary
                    count={shownCount}
                    label={t('test.records')}
                    activeCount={fx.activeCount}
                  />
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {v2 && (
                  <ChipsGuard active={qb.active}>
                    <DocScopeBar
                      scope={dscope}
                      selectedId={viewRowLive?.id}
                      projectId={projectId}
                    />
                  </ChipsGuard>
                )}
                {!v2 && (
                  <ViewExcelMenu
                    entityType="testcase"
                    rowIds={sortedRows.map((r) => r.id)}
                    columnsRef={columnsRef}
                    canUpdate={canEditRow()}
                  />
                )}
                {canFields && !v2 && (
                  <button onClick={() => setAttrMgr(true)} className="btn-secondary">
                    {t('attr.manage')}
                  </button>
                )}
                {canAdd && (
                  <button data-icon-only="" onClick={openCreate} className="btn-primary">
                    <IconPlus size={18} /> {pageAddLabel(t, cfg.key)}
                  </button>
                )}
                {/* Görev tanımı 27: ikincil işler yan yana değil, tek açılır sütunda. */}
                {v2 && (
                  <ToolPanel label={t('ap.sec.actions')} testId="table-tools">
                    <ViewExcelMenu
                      entityType="testcase"
                      rowIds={sortedRows.map((r) => r.id)}
                      columnsRef={columnsRef}
                      canUpdate={canEditRow()}
                    />
                    <DensityControl value={density} onChange={setDensity} />
                  </ToolPanel>
                )}
              </div>
            </div>

            {queryBlock}
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[240px] flex-1" {...tq.chipsGuardProps}>
                <FilterBar
                  filters={fx.filters}
                  onSet={fx.set}
                  onSetAttr={fx.setAttr}
                  onClear={fx.clear}
                  fields={fieldFilter ? null : fields}
                  statusOptions={statusOptions}
                  workflowOptions={wfStates.options}
                  assignees={personnel}
                  attrDefs={filterAttrDefs}
                  activeCount={fx.activeCount}
                />
              </div>
              <ViewBar
                views={vw.views}
                selected={vw.selected}
                selectedId={vw.selectedId}
                onSelect={vw.selectView}
                dirty={vw.dirty}
                catalog={catalog}
                columnLayout={vw.columnLayout}
                onColumnLayout={vw.setColumnLayout}
                rowLayout={vw.rowLayout}
                onRowLayout={vw.setRowLayout}
                onSave={vw.update}
                onSaveAs={vw.saveAs}
                onMakeDefault={vw.makeDefault}
                onRename={vw.rename}
                onDelete={vw.remove}
                canShare={isProjectLead}
              />
            </div>
          </div>
          <SplitPane
            side={panel}
            width={panelWidth}
            onWidthChange={setPanelWidth}
            resizeLabel={t('shell.panel.resize')}
          >
            <div className="flex h-full min-h-0 flex-col">
              <div className="gx-list-note space-y-2 px-4 sm:px-5">{bulkBlock}</div>
              <div ref={tq.tableRef} className="min-h-0 flex-1 border-t border-ui-line">
                {tableBlock}
              </div>
              <div className="px-4 sm:px-5">{pagerBlock}</div>
            </div>
          </SplitPane>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Title className="text-lg font-bold text-slate-900 dark:text-white">
                  {titleOverride || pageNavLabel(t, cfg.key)}
                </Title>
                {cfg.lockedType && <TypeBadge value={cfg.lockedType} />}
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                <FilterSummary
                  count={shownCount}
                  label={t('test.records')}
                  activeCount={fx.activeCount}
                />
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {v2 && <DensityControl value={density} onChange={setDensity} />}
              <ViewExcelMenu
                entityType="testcase"
                rowIds={sortedRows.map((r) => r.id)}
                columnsRef={columnsRef}
                canUpdate={canEditRow()}
              />
              {canFields && !v2 && (
                <button onClick={() => setAttrMgr(true)} className="btn-secondary">
                  {t('attr.manage')}
                </button>
              )}
              {canAdd && (
                <button onClick={openCreate} className="btn-primary">
                  <IconPlus size={18} /> {pageAddLabel(t, cfg.key)}
                </button>
              )}
            </div>
          </div>

          {queryBlock}
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[240px] flex-1" {...tq.chipsGuardProps}>
              <FilterBar
                filters={fx.filters}
                onSet={fx.set}
                onSetAttr={fx.setAttr}
                onClear={fx.clear}
                fields={fieldFilter ? null : fields}
                statusOptions={statusOptions}
                workflowOptions={wfStates.options}
                assignees={personnel}
                attrDefs={filterAttrDefs}
                activeCount={fx.activeCount}
              />
            </div>
            <ViewBar
              views={vw.views}
              selected={vw.selected}
              selectedId={vw.selectedId}
              onSelect={vw.selectView}
              dirty={vw.dirty}
              catalog={catalog}
              columnLayout={vw.columnLayout}
              onColumnLayout={vw.setColumnLayout}
              rowLayout={vw.rowLayout}
              onRowLayout={vw.setRowLayout}
              onSave={vw.update}
              onSaveAs={vw.saveAs}
              onMakeDefault={vw.makeDefault}
              onRename={vw.rename}
              onDelete={vw.remove}
              canShare={isProjectLead}
            />
          </div>

          {bulkBlock}
          <div ref={tq.tableRef}>{tableBlock}</div>
          {pagerBlock}
        </>
      )}
      {modals}
    </div>
  )
  return <RunSuccessHost key={projectId}>{page}</RunSuccessHost>
}
