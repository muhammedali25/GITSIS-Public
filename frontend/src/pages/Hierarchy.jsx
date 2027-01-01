// ============================================================================
//  Hierarchy.jsx  —  Hiyerarsi gereksinim sayfasi (User / System / Sub-system).
//  Tek bilesen, `pageKey` ile hangi hiyerarsi seviyesinin gosterilecegini
//  belirler (REQ_PAGES yapilandirmasi). Tip kilitli, Alan dinamik, durum
//  otomatik. Satisfies baglari LinkManager ile yonetilir.
//  Toplu islem: coklu secim + 5 sn geri alinabilir toplu silme + toplu linkle.
//  Izin: 12 kademeli RBAC (can). Gereksinimler KENDI baslarina onaylanmaz;
//  Durum sutunu bu gereksinimi DOGRULAYAN test senaryolarindan turetilir
//  (bkz. utils/verification.js) — onay/kilit yalnizca test tarafinda
//  (bkz. TestCases.jsx). Issue #105: Durum sutunu "Doğrulanamaz" /
//  "Doğrulanmayı Bekliyor" / "Doğrulandı" / "Doğrulama Başarısız" ayrimini
//  acikca gosterir; ayni degerler Durum filtresinde de secilebilir.
//  Kayitli Gorunum (Issue #105): filtre + sutun duzeni + satir duzeni bir
//  isimle kalici saklanir (ViewBar / useEntityViews); gorunum secilmediginde
//  sayfa eskisi gibi (sessionStorage filtreleri, varsayilan sutunlar) calisir.
// ============================================================================
import { useMemo, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { useThreadCounts } from '../components/review/useThreadCounts.js'
import NoReadAccess from '../components/common/NoReadAccess.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import EntityTable from '../components/common/EntityTable.jsx'
import RequirementForm from '../components/requirements/RequirementForm.jsx'
import MoveParentModal from '../components/requirements/MoveParentModal.jsx'
import { decisionIndex } from '../utils/itemStatus.js'
import DeriveChildDialog from '../components/requirements/DeriveChildDialog.jsx'
import { parentTypeOf } from '../utils/hierarchyOps.js'
import FieldManager from '../components/requirements/FieldManager.jsx'
import RequirementImportModal from '../components/requirements/RequirementImportModal.jsx'
import AttributeManager from '../components/requirements/AttributeManager.jsx'
import LinkManager from '../components/traceability/LinkManager.jsx'
import ImpactDialog from '../components/impact/ImpactDialog.jsx'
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
import VerifyingTestDialog from '../components/tests/VerifyingTestDialog.jsx'
import { usePlannedMethods } from '../components/spec/useSpecResources.js'
import useCellCommit from '../hooks/useCellCommit.js'
import UndoToast from '../components/common/UndoToast.jsx'
import DeleteChildrenModal from '../components/requirements/DeleteChildrenModal.jsx'
import { useItemDeepLink } from '../hooks/useItemDeepLink.js'
import { useCreateIntent } from '../hooks/useCreateIntent.js'
import { useShell } from '../components/shell/ShellContext.jsx'
import RecordPanel from '../components/shell/RecordPanel.jsx'
import ToolPanel from '../components/shell/ToolPanel.jsx'
import DensityControl from '../components/shell/DensityControl.jsx'
import { SplitPane, useMediaQuery } from '../components/ui/index.js'
import { useUiPref } from '../utils/uiPrefs.js'
import { useRecordPanel } from '../components/shell/useRecordPanel.js'
import { panelColumnKeys } from '../components/shell/panelColumns.js'
import { sharedCodePrefix } from '../utils/traceState.js'
import { NEEDS_REVIEW_STATUS } from '../utils/reviewState.js'
import { Button } from '../components/ui/index.js'
import { copyItemLink, projectPath, specDocumentPath } from '../utils/routes.js'
import { useSafeNavigate } from '../hooks/useSafeNavigate.js'
import { pageNavLabel, pageAddLabel } from '../utils/pageLabels.js'
import ViewModal from '../components/common/ViewModal.jsx'
import SourceDocumentModal from '../components/documents/SourceDocumentModal.jsx'
import ReasonModal from '../components/common/ReasonModal.jsx'
import FilterBar, { FilterSummary } from '../components/common/FilterBar.jsx'
import ViewBar, { TablePager } from '../components/common/ViewBar.jsx'
import QueryBar, { ChipsGuard } from '../components/query/QueryBar.jsx'
import QueryMore from '../components/query/QueryMore.jsx'
import useTableQuery from '../hooks/useTableQuery.js'
import { freshestRows, queryPageInfo, typeScopeOf } from '../utils/queryTable.js'
import { quoteValue } from '../utils/queryLang.js'
import { TypeBadge } from '../components/common/Badge.jsx'
import { IconPlus, IconUpload } from '../components/common/Icons.jsx'
import { reqPageConfig } from '../utils/pageConfig.js'
import useDataModel from '../hooks/useDataModel.js'
import { requirementsOfComponent } from '../utils/componentNav.js'
import { componentKeyOf } from '../utils/permissions.js'
import { canManageItemLinks } from '../utils/linkPermissions.js'
import { getModel } from '../utils/dataModelStore.js'
import { errorText } from '../utils/errors.js'
import QuickAdd from '../components/common/QuickAdd.jsx'
import { verifyingTestTypeOf } from '../utils/duplicate.js'
import { buildSuspectIndex, suspectCountOf } from '../utils/rowIndexes.js'
import { buildVerificationIndex, verificationOf } from '../utils/verification.js'
import { buildLinkIndex, linkCountOf, linkSummaryOf } from '../utils/linkIndex.js'
import { getDisplayLabel } from '../utils/format.js'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useUndoableDelete } from '../hooks/useUndoableDelete.js'
import { useEntityFilters, matchesFilters } from '../hooks/useEntityFilters.js'
import useWorkflowStates, { workflowRev } from '../hooks/useWorkflowStates.js'
import { dataRev } from '../utils/dataRev.js'
import useIntegrationBindings from '../hooks/useIntegrationBindings.js'
import useExternalStatuses from '../hooks/useExternalStatuses.js'
import { useEntityViews } from '../hooks/useEntityViews.js'
import {
  DEFAULT_ROW_LAYOUT,
  columnCatalog,
  entityAttrDefs,
  nextSortLayout,
  paginate,
  sortRows,
} from '../utils/viewConfig.js'
import {
  filterableAttrDefs,
  requirementStatusOptions,
  requirementStatusOf,
} from '../utils/filterOptions.js'

export default function Hierarchy({
  pageKey,
  navKey = pageKey,
  titleOverride = null,
  fieldFilter = null,
  componentId = null,
  onOpenSuspect,
}) {
  const componentMode = Boolean(componentId)
  const { model } = useDataModel()
  const cfg = useMemo(
    () =>
      componentMode
        ? {
            // Sanal sayfa: izin matrisinde KARSILIGI YOKTUR — yetki kontrolu
            // her KAYDIN kendi sayfa anahtari uzerinden yapilir (keyOfRow).
            key: 'req-component',
            navLabel: titleOverride || '',
            lockedType: null,
            typeOptions: model.reqTypes(),
            allTypes: model.reqTypes({ active: false }),
            addLabel: '',
          }
        : reqPageConfig(pageKey),
    [componentMode, titleOverride, pageKey, model],
  )
  const effectiveCfg = cfg
  const {
    requirements,
    testCases,
    links,
    glossary,
    fields,
    attributeDefs,
    personnel,
    approvals,
    bulkRemoveRequirements,
    restoreDeleted,
    editRequirement,
    addRequirement,
    components,
    projectId,
    loading,
    loadedProjectId,
  } = useApp()
  const { t } = useLang()
  const { can, isProjectLead, currentUser } = useAuth()
  const fx = useEntityFilters(navKey)
  // 5b: yaşam döngüsü durumu — tek toplu çağrı (sütun, süzgeç); liste tazelenince yeniden okunur.
  const wfStates = useWorkflowStates('requirement', { rev: workflowRev(requirements) })
  // Adım 11: "Dış durum" sütunu yalnız projede dış sistem bağlaması varsa sunulur.
  const extBind = useIntegrationBindings(projectId)
  // 2b-3 (K-2): belge süzgeci + "Belge" sütunu (yerleşimler istemcide birleştirilir).
  const dscope = useDocumentScope({ projectId, enabled: can('read') })
  const [formOpen, setFormOpen] = useState(false)
  // UI-27: "Alt gereksinim ekle" (ust dugum) ve "Tasi" baglam eylemleri.
  const [childParent, setChildParent] = useState(null)
  const [moveRow, setMoveRow] = useState(null)
  const [editing, setEditing] = useState(null)
  const [linkTarget, setLinkTarget] = useState(null)
  const [fieldMgr, setFieldMgr] = useState(false)
  const [attrMgr, setAttrMgr] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [bulkLinkOpen, setBulkLinkOpen] = useState(false)
  // Issue #120: toplu atama modali + islem sonucu ozeti (atlanan kayitlar).
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false)
  const [assignResult, setAssignResult] = useState(null)
  // 2b-2: toplu alan değiştirme, çoğaltma, doğrulayan test, görünüm Excel'i.
  const [bulkEditOpen, setBulkEditOpen] = useState(false)
  const [dupRows, setDupRows] = useState(null)
  const [verifyRow, setVerifyRow] = useState(null)
  const safeNavigate = useSafeNavigate()
  const columnsRef = useRef(null)
  const { methods: plannedMethods } = usePlannedMethods()
  const [viewRow, setViewRow] = useState(null)
  // ?item=<id> ile ayrinti modalini URL'ye bagla (derin baglanti).
  useItemDeepLink(requirements, viewRow, setViewRow, {
    ready: !loading && loadedProjectId === projectId,
  })
  // --- Yeni kabuk: sıkı tablo + iz sütunları + sağ yan panel (modal yerine) ---
  //  Klasik görünümde ya da dar ekranda (< 768 px) eski modal korunur.
  const shell = useShell()
  const wide = useMediaQuery('(min-width: 768px)', true)
  const v2 = shell.v2
  const panelMode = v2 && wide
  const [density, setDensity] = useUiPref('density')
  const [panelWidth, setPanelWidth] = useUiPref('panelWidth')
  // Issue #123: genisletilmis satirdaki bir bag kodundan acilan HEDEF kayit
  // (gereksinim ya da test senaryosu). Salt okunur gosterilir: buradaki
  // kayit bu sayfanin listesinden olmayabilir (orn. bir test senaryosu).
  const [linkedRow, setLinkedRow] = useState(null)
  // Kaynak dokumani acilacak gereksinim (ViewModal "Kaynak" satirindan).
  const [sourceRow, setSourceRow] = useState(null)
  const [impactRow, setImpactRow] = useState(null)
  // Silme oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [deleteTarget, setDeleteTarget] = useState(null) // { ids, label } | null

  // Izin bileson anahtari = sayfa anahtari. Bilesen gorunumunde tek bir sayfa
  // anahtari yoktur (liste seviyeler arasidir); bu yuzden yetki SATIR BAZINDA,
  // kaydin tipinden turetilen anahtarla sorulur.
  const comp = componentMode ? null : pageKey
  const keyOfRow = (r) => (componentMode ? componentKeyOf('requirement', r?.type) : comp)
  const types = useMemo(
    () => effectiveCfg?.allTypes || effectiveCfg?.typeOptions || [],
    [effectiveCfg],
  )
  // Tip kilitliyse (tek tip) tablo sutununda tekrari onlemek icin kaldirilir;
  // bunun yerine baslik yaninda tek bir rozet olarak gosterilir. Durum sutunu
  // bu gereksinimi DOGRULAYAN test senaryolarindan turetilir (degismez);
  // Onay sutunu (Issue #157) ise AYRI bir eksendir — konsensus onay/kilit
  // (approvalStatus/locked), TestCases'teki gibi.
  // Sorumlu ve Bilesen sutunlari VARSAYILAN GIZLIDIR (atama coklu oldugu icin satiri sisirirdi);
  // Gorunum'den acilir ve hucreden duzenlenir. Tum atananlar ViewModal'da sirayla gorunur.
  const baseColumns = useMemo(
    () =>
      effectiveCfg?.lockedType
        ? [
            'field',
            'workflowState',
            'status',
            'links',
            'linkTargets',
            'plannedMethod',
            'assignees',
            'component',
            'document',
          ]
        : [
            'type',
            'field',
            'workflowState',
            'status',
            'links',
            'linkTargets',
            'plannedMethod',
            'assignees',
            'component',
            'document',
          ],
    [effectiveCfg],
  )
  // Adım 11: "Dış durum" sütunu (katalogda ve tabloda) yalnız projede dış sistem bağlaması varsa sunulur.
  const tableColumns = useMemo(
    () => (extBind.enabled ? [...baseColumns, 'externalStatus'] : baseColumns),
    [baseColumns, extBind.enabled],
  )
  // Issue #97: tek kimlik dunyasi — oy veren kimligi her zaman kullanici id'si.
  // Issue #105: Durum sutunu gereksinimin KENDI onayindan degil, onu
  // DOGRULAYAN (Verifies) test senaryolarinin sonucundan turetilir. Indeks
  // proje genelinde TEK GECISTE kurulur (satir basina filtreleme yok).
  const verificationIndex = useMemo(
    () => buildVerificationIndex(links, testCases, requirements),
    [links, testCases, requirements],
  )
  const verificationFor = (r) => verificationOf(verificationIndex, r.id)

  // --- Izin cozumleyiciler ---------------------------------------------------
  // Bilesen gorunumunde satirlar zaten okunabilirlige gore SUZULUR (rows),
  // bu yuzden `canRead` her zaman dogrudur; yazma/silme/baglama haklari ise
  // satirin kendi sayfa anahtarindan gelir.
  const canRead = componentMode || can('read', comp)
  // Bilesen gorunumu SALT LISTEDIR: yeni kayit, ait olacagi hiyerarsi seviyesi
  // belirsiz oldugu icin buradan olusturulmaz — sabit sayfalardan eklenir.
  const canAdd = !componentMode && Boolean(model.authoringType('requirement', can))
  const canFields = can('manage_fields')
  const canEditRow = (r) => can('write', keyOfRow(r))
  const canDeleteRow = (r) => can('delete', keyOfRow(r))
  const canLinksRow = (r) => can('link_satisfies', keyOfRow(r))
  // Tek tek bağ ekle/kopar: üç bağ izninden biri yeter (form her hedefi ayrıca süzer); toplu bağ karşılama iznindedir.
  // Onaylı maddeye yalnız Proje Yürütücüsü bağ ekler (doküman ekranındaki panelle aynı kural).
  const canManageAnyLinkRow = (r) =>
    canManageItemLinks({ model: getModel(), can, row: r, isProjectLead })
  const canAddChildRow = (r) =>
    (!r.locked || isProjectLead) &&
    can('manage_documents') &&
    can('link_satisfies', 'req-system') &&
    model.primaryChildTypes(r.type).includes(model.authoringType('requirement', can))
  const canMoveRow = (r) => Boolean(parentTypeOf(r.type)) && canEditRow(r)
  const ownerBlockFor = (r) => ownerBlockOf(dscope.placementFor(r), currentUser?.id, t)
  // 2b-2: çoğaltma = aynı tipte yeni gereksinim ekleme izni; doğrulayan test = test ekleme + doğrulama bağı izni.
  const canDuplicateRow = (r) => can('add_requirement', keyOfRow(r))
  const canVerifyingTestRow = (r) => {
    const tt = verifyingTestTypeOf(r?.type)
    return (
      Boolean(tt) &&
      can('manage_documents') &&
      can('read', 'req-system') &&
      can('read', 'test-system') &&
      can('add_test', componentKeyOf('testcase', tt)) &&
      can('link_verifies', componentKeyOf('testcase', tt))
    )
  }
  // "Test yaz": kilitli gereksinime bağı yalnız proje lideri ekler (sunucu: APPROVAL_LOCKED).
  const canWriteTestRow = (r) => canVerifyingTestRow(r) && (!r.locked || isProjectLead)

  // 5 sn geri alinabilir toplu silme.
  const del = useUndoableDelete(bulkRemoveRequirements, {
    restoreFn: (ids, opts) => restoreDeleted('requirement', ids, opts),
  })
  const pendingSet = useMemo(() => new Set(del.pendingIds), [del.pendingIds])

  // Filtre cubugu secenekleri: Alan projeye gore dinamiktir, oznitelikler
  // runtime'da eklenip silinebilir; Tip yalnizca sayfa tek tipe kilitli
  // DEGILSE anlamlidir (tablo 'type' sutunuyla ayni kural, bkz. tableColumns).
  const filterAttrDefs = useMemo(
    () => filterableAttrDefs(attributeDefs, 'requirement'),
    [attributeDefs],
  )
  const statusOptions = useMemo(
    () => [
      ...requirementStatusOptions(t),
      { value: NEEDS_REVIEW_STATUS, label: t('review.badge') },
    ],
    [t],
  )

  // --- Kayitli Gorunum (Saved View) ------------------------------------------
  //  Sutun katalogu EntityTable'in cizebilecegi TUM sutunlardir; oznitelik
  //  sutunlari icin EntityTable ile AYNI liste kullanilir (entityAttrDefs).
  const columnAttrDefs = useMemo(
    () => entityAttrDefs(attributeDefs, 'requirement'),
    [attributeDefs],
  )
  const catalog = useMemo(
    () =>
      columnCatalog({
        t,
        columns: tableColumns,
        attrDefs: columnAttrDefs,
        showApproval: true,
        statusLabel: t('tbl.th.verification'),
      }),
    [t, tableColumns, columnAttrDefs],
  )
  const vw = useEntityViews({
    projectId,
    navKey,
    catalog,
    pendingColumnKey: extBind.loaded === false ? 'externalStatus' : undefined,
    filters: fx.filters,
    onApplyFilters: fx.replace,
  })

  // Bilesen gorunumunun kaynak kumesi: secilen bilesene ve ALT BILESENLERINE
  // bagli, kullanicinin okuma yetkisi olan kayitlar. Yetki suzgeci burada
  // uygulanir — yetkisiz kullanici sabit sayfalarda goremedigi bir kaydi bu
  // liste uzerinden de goremez.
  const sourceRows = useMemo(() => {
    if (!componentMode) return requirements
    return requirementsOfComponent(components, requirements, componentId, { can })
  }, [componentMode, components, requirements, componentId, can])

  // Adım 12 (A2): sorgu satırı doluyken satırlar sunucudan gelir (liste ucuyla aynı biçim); sayfanın kendi kısıtı
  // (tip kilidi sunucuya `scope` ile, alan ve bileşen görünümü istemcide) ayrıca uygulanır. Boşken eski yol aynen çalışır.
  const tq = useTableQuery({
    entity: 'requirement',
    navKey,
    fx,
    rowLayout: vw.rowLayout,
    scope: componentMode ? '' : typeScopeOf(types, quoteValue),
    // Koşum kaydı sürümü artırmaz: sorgu satırı veri imzasıyla yeniden okur.
    rev: dataRev(requirements),
    enabled: canRead,
  })
  const qb = tq.qb
  // Hücre kaydı (PATCH …/field) + "aşağı doldur" (toplu düzenleme penceresi önayarlı açılır).
  const cell = useCellCommit('requirement', { onRow: qb.patchRow })
  const [fill, setFill] = useState(null) // { rows, preset }
  const queryRows = useMemo(() => {
    if (!qb.active) return null
    const allowed = componentMode ? new Set(sourceRows.map((r) => r.id)) : null
    return freshestRows(qb.rows, requirements).filter(
      (r) =>
        (!fieldFilter || r.field === fieldFilter) &&
        (!allowed || allowed.has(r.id)) &&
        types.includes(r.type), // sayfanın tip kilidi her zaman uygulanır (sunucu kapsamı delinse de)
    )
  }, [qb.active, qb.rows, requirements, componentMode, sourceRows, fieldFilter, types])

  const rows = useMemo(() => {
    if (queryRows) return queryRows
    const statusOf = (r) => requirementStatusOf(r, verificationFor)
    return sourceRows
      .filter((r) => types.includes(r.type))
      .filter((r) => !fieldFilter || r.field === fieldFilter)
      .filter((r) => matchesFilters(r, fx.filters, statusOf, filterAttrDefs, wfStates.stateOf))
      .filter(dscope.matches)
      .sort((a, b) =>
        String(a.text_id ?? '').localeCompare(String(b.text_id ?? ''), undefined, {
          numeric: true,
        }),
      )
    // verificationFor `verificationIndex` uzerinden hesaplanir; bagimlilik
    // olarak indeks yeterli (o da links + testCases'ten turer).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    queryRows,
    sourceRows,
    types,
    fx.filters,
    fieldFilter,
    verificationIndex,
    filterAttrDefs,
    dscope.matches,
    wfStates.stateOf,
  ])

  // Bekleyen (soft-delete) satirlari gizle.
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
  // Alan / bileşen kapsamı istemcide uygulanıyorsa sunucu toplamı görünen satırları yansıtmaz: görünen sayı gösterilir.
  const narrowed = qb.active && Boolean(fieldFilter || componentMode)
  const pageInfo = useMemo(
    () =>
      qb.active
        ? queryPageInfo(sortedRows, narrowed ? sortedRows.length : qb.total)
        : paginate(sortedRows, vw.rowLayout.pageSize, vw.page),
    [qb.active, qb.total, narrowed, sortedRows, vw.rowLayout.pageSize, vw.page],
  )
  const shownCount = qb.active && !narrowed ? qb.total : visibleRows.length
  // Adım 11: dış durum, görünür sayfa için TEK toplu çağrı (sütun görünür değilse hiç çağrı yok).
  const extStatus = useExternalStatuses(projectId, 'requirement', pageInfo.rows, {
    visible: Boolean(vw.columnKeys?.includes('externalStatus')),
  })
  // Toplu secim O ANDA GORUNEN sayfayla sinirlidir: "tumunu sec" kutusu
  // ekranda olmayan satirlari da isaretleseydi kullanici ne sildigini
  // goremezdi (sayfa degisince secim dogal olarak sifirlanir).
  const visibleIds = useMemo(() => pageInfo.rows.map((r) => r.id), [pageInfo.rows])
  const lockedIds = useMemo(
    () => new Set(pageInfo.rows.filter((r) => r.locked).map((r) => r.id)),
    [pageInfo.rows],
  )
  const [bulkTransitionOpen, setBulkTransitionOpen] = useState(false)
  const sel = useBulkSelection(visibleIds, lockedIds)

  // Issue #123: TUM baglar TEK GECISTE indekslenir; hem "BAG" sayaci hem
  // satir genisletmedeki ust/alt bag + test listesi bu indeksten okunur —
  // satir basina ayri bir tarama (ya da istek) yapilmaz.
  const linkIndex = useMemo(
    () => buildLinkIndex({ links, requirements, testCases, glossary }),
    [links, requirements, testCases, glossary],
  )
  const linkCountFor = (id) => linkCountOf(linkIndex, id)
  const linkSummaryFor = (r) => linkSummaryOf(linkIndex, r)

  // Issue #57: satirin supheli (suspect) cikis bag sayisi — gosterge + yonlendirme.
  const suspectIndex = useMemo(() => buildSuspectIndex(links), [links])
  const suspectCountFor = (r) => suspectCountOf(suspectIndex, r.id, 'requirement')

  // --- Onay bilgisi (Issue #157) ----------------------------------------------
  const decisions = useMemo(() => decisionIndex(approvals), [approvals])
  const approvalInfoFor = (r) => {
    return {
      votes: decisions.get(`requirement:${r.id}`) || null,
      approved: r.approvalStatus === 'Approved',
    }
  }
  // Aşama 2: satırlardaki açık tartışma çipleri (toplu okunur, satır başına istek yok).
  const threadCounts = useThreadCounts(projectId, 'requirement')
  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }
  const openEdit = (r) => {
    setEditing(r)
    setFormOpen(true)
  }
  // Kullanicinin ACTIGI surum gonderilir (sonradan tazelenen listeden degil).
  // `extra`: değişiklik notu (CHANGE_NOTE_REQUIRED sonrası istenir) gibi ek alanlar.
  const saveDescription = (r, html, extra = {}) =>
    editRequirement(r.id, { description: html, expectedVersion: r.version, ...extra })

  const handleDelete = (r) => {
    setDeleteTarget({ ids: [r.id], label: `${r.text_id} — ${getDisplayLabel(r).text}` })
  }
  const handleBulkDelete = () => {
    if (sel.count === 0) return
    setDeleteTarget({ ids: sel.selectedIds, label: `${sel.count} ${t('req.records')}` })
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

  // Toplu islem dugmeleri: SECILI satirlarin hepsinde izin varsa sunulur.
  // Secimde yetkisiz tek bir kayit varsa dugme gorunmez — kismi basarisizlik
  // yerine net bir kural. Secim yokken cubuk zaten gizlidir.
  const bulkAllowed = (check) =>
    selectedRows.length > 0 ? selectedRows.every((r) => check(r)) : !componentMode && check(null)

  // `?new=1` (Yeni menüsü / komut paleti): oluşturma formunu aç.
  useCreateIntent(openCreate, {
    ready: !loading && loadedProjectId === projectId,
    allowed: canAdd,
  })

  // Yan panel: güncel kayıt (liste tazelenince sürüm/alanlar yenilenir) + gezinme.
  const panelRow = useMemo(
    () => (viewRow ? requirements.find((r) => r.id === viewRow.id) || viewRow : null),
    [viewRow, requirements],
  )
  const { index: panelIndex, step: stepPanel } = useRecordPanel({
    enabled: panelMode,
    rows: pageInfo.rows,
    viewRow,
    setViewRow,
    ready: !loading && loadedProjectId === projectId,
    userId: currentUser?.id ?? null,
    navKey,
  })

  const codePrefix = useMemo(
    () => sharedCodePrefix(requirements.map((r) => r.text_id)),
    [requirements],
  )

  if (!cfg) return null
  if (!canRead) return <NoReadAccess />

  const viewProps = {
    canWrite: Boolean(viewRow) && canEditRow(viewRow),
    showStatus: false,
    showVerification: true,
    showHistory: true,
    onSaveDescription: saveDescription,
    onOpenSource: setSourceRow,
    commentEntityType: 'requirement',
    baselineEntityType: 'requirement',
    approvalEntityType: 'requirement',
  }
  const openLinkedInPanel = (item) =>
    item.kind === 'requirement' ? setViewRow(item.node) : setLinkedRow(item.node)
  // Görev tanımı 27: maddenin işleri satır menüsünde değil, panelin "İşlemler" bölümündedir.
  const panelActions =
    panelMode && panelRow
      ? [
          canAddChildRow(panelRow) && {
            key: 'child',
            label: t('tbl2.rel.child'),
            onSelect: () => setChildParent(panelRow),
          },
          canDuplicateRow(panelRow) && {
            key: 'duplicate',
            label: t('tbl2.dup.btn'),
            onSelect: () => setDupRows([panelRow]),
          },
          canMoveRow(panelRow) && {
            key: 'move',
            label: t('tree.move'),
            disabled: Boolean(panelRow.locked),
            closedBy: 'move',
            onSelect: () => setMoveRow(panelRow),
          },
          canDeleteRow(panelRow) && {
            key: 'delete',
            label: panelRow.locked ? t('tbl.lockedAction') : t('tbl.delete'),
            danger: true,
            disabled: Boolean(panelRow.locked),
            closedBy: 'edit',
            onSelect: () => handleDelete(panelRow),
          },
        ].filter(Boolean)
      : []
  const panel =
    panelMode && panelRow ? (
      <RecordPanel
        key={panelRow.id}
        row={panelRow}
        {...viewProps}
        canWrite={canEditRow(panelRow)}
        onClose={() => setViewRow(null)}
        onPrev={panelIndex > 0 ? () => stepPanel(-1) : null}
        onNext={
          panelIndex >= 0 && panelIndex < pageInfo.rows.length - 1 ? () => stepPanel(1) : null
        }
        onCopyLink={(r) => copyItemLink(r.id)}
        verificationState={verificationFor(panelRow)?.state}
        canEdit={canEditRow(panelRow) && !panelRow.locked}
        onEdit={openEdit}
        ownerBlock={ownerBlockFor(panelRow)}
        canManageLinks={canManageAnyLinkRow(panelRow)}
        onOpenLinked={openLinkedInPanel}
        onImpact={setImpactRow}
        onWriteTest={canWriteTestRow(panelRow) ? () => setVerifyRow(panelRow) : undefined}
        itemActions={panelActions}
      />
    ) : null

  const addLabel = effectiveCfg.addLabel ?? pageAddLabel(t, effectiveCfg.key)
  // Y-6: "Konu Alanı Yönet" / "Öznitelik Yönet" artık Proje ayarları sayfasında (yeni kabukta tabloda yok).
  const v2Header = (
    <div className="gx-page-bar">
      <div className="flex min-w-0 items-center gap-2">
        {componentMode && (
          <span
            data-testid="req-component-kind"
            className="rounded bg-ui-info-bg px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ui-info"
          >
            {t('comp.kindComponent')}
          </span>
        )}
        <h1 className="truncate text-base font-bold text-ui-text">
          {titleOverride || effectiveCfg.navLabel || pageNavLabel(t, effectiveCfg.key)}
        </h1>
        {effectiveCfg.lockedType && <TypeBadge value={effectiveCfg.lockedType} />}
        <span className="shrink-0 text-[13px] text-ui-text-3">
          <FilterSummary count={shownCount} label={t('req.records')} activeCount={fx.activeCount} />
        </span>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <ChipsGuard active={qb.active}>
          <DocScopeBar scope={dscope} selectedId={viewRow?.id} projectId={projectId} />
        </ChipsGuard>
        {canAdd && (
          <Button
            variant="soft"
            onClick={openCreate}
            data-testid="add-requirement"
            data-icon-only=""
          >
            <IconPlus size={16} /> {addLabel}
          </Button>
        )}
        {/* Görev tanımı 27: ikincil işler yan yana değil, tek açılır sütunda. */}
        <ToolPanel label={t('ap.sec.actions')} testId="table-tools">
          <ViewExcelMenu
            entityType="requirement"
            rowIds={sortedRows.map((r) => r.id)}
            columnsRef={columnsRef}
            canUpdate={componentMode ? true : can('write', comp)}
            importTargetId={navKey}
          />
          {!componentMode && (canAdd || can('write', comp)) && (
            <Button onClick={() => setImportOpen(true)}>
              <IconUpload size={14} />
              {t('nav2.imp.title')}
            </Button>
          )}
          <DensityControl value={density} onChange={setDensity} />
        </ToolPanel>
      </div>
    </div>
  )
  const Title = v2 ? 'h1' : 'h2'
  const bulkBlock = (
    <>
      <BulkActionBar
        count={sel.count}
        note={
          bulkAllowed(canDeleteRow) && selectedRows.some(ownerBlockFor)
            ? t('tbl.ownerOnlyBulk')
            : null
        }
        onDelete={
          bulkAllowed(canDeleteRow) && !selectedRows.some(ownerBlockFor)
            ? handleBulkDelete
            : undefined
        }
        onLink={bulkAllowed(canLinksRow) ? () => setBulkLinkOpen(true) : undefined}
        onAssign={bulkAllowed(canEditRow) ? () => setBulkAssignOpen(true) : undefined}
        onEdit={bulkAllowed(canEditRow) ? () => setBulkEditOpen(true) : undefined}
        onTransition={bulkAllowed(canEditRow) ? () => setBulkTransitionOpen(true) : undefined}
        onDuplicate={bulkAllowed(canDuplicateRow) ? () => setDupRows(selectedRows) : undefined}
        onClear={sel.clear}
        canLink={bulkAllowed(canLinksRow)}
        canAssign={bulkAllowed(canEditRow)}
      />
    </>
  )
  const tableBlock = (
    <>
      <EntityTable
        threadCounts={threadCounts}
        workflowStateFor={wfStates.stateOf}
        externalStatusFor={extStatus.statusOf}
        rows={pageInfo.rows}
        {...(v2
          ? {
              density,
              stickyCode: true,
              traceColumns: true,
              codePrefix,
              shortenCodes: panelMode && Boolean(panelRow),
              actionsMenu: true,
              scrollY: panelMode,
              activeRowId: panelMode ? (viewRow?.id ?? null) : null,
              onRowActivate: canRead ? setViewRow : undefined,
            }
          : {})}
        columns={tableColumns}
        columnKeys={dscope.withDocColumn(
          panelMode && panelRow ? panelColumnKeys(vw.columnKeys) : vw.columnKeys,
        )}
        placementFor={dscope.placementFor}
        sortBy={vw.rowLayout.sortBy}
        sortDir={vw.rowLayout.sortDir}
        onSort={(field) => {
          vw.setRowLayout(nextSortLayout(vw.rowLayout, field))
          vw.setPage(1)
        }}
        attributeEntityType="requirement"
        linkCountFor={linkCountFor}
        expandable
        linkSummaryFor={linkSummaryFor}
        onOpenLinked={canRead ? (item) => setLinkedRow(item.node) : undefined}
        suspectCountFor={suspectCountFor}
        onOpenSuspect={onOpenSuspect}
        // Yan panel varken satırda düğme / menü yoktur: her iş panelde, tek yerdedir.
        hideActions={panelMode}
        onView={canRead && !panelMode ? setViewRow : undefined}
        onCopyLink={canRead && !panelMode ? (r) => copyItemLink(r.id) : undefined}
        onEdit={panelMode ? undefined : openEdit}
        onDelete={panelMode ? undefined : handleDelete}
        onManageLinks={panelMode ? undefined : setLinkTarget}
        onImpact={panelMode ? undefined : setImpactRow}
        onAddChild={panelMode ? undefined : setChildParent}
        canAddChildRow={canAddChildRow}
        onMove={panelMode ? undefined : setMoveRow}
        canMoveRow={canMoveRow}
        ownerBlockFor={ownerBlockFor}
        cellEdit={{
          entityType: 'requirement',
          methods: plannedMethods,
          // Adım 12 (A1): PATCH …/field (expectedVersion = satırın sürümü); yanıtla YALNIZ o satır yerinde güncellenir.
          onCommit: cell.onCommit,
          onRefreshRow: cell.onRefreshRow,
          onFillDown: ({ rows: target, preset }) => {
            setFill({ rows: target, preset })
            setBulkEditOpen(true)
          },
        }}
        visibleColumnsRef={columnsRef}
        onDuplicate={panelMode ? undefined : (r) => setDupRows([r])}
        canDuplicateRow={canDuplicateRow}
        relatedActions={
          panelMode
            ? undefined
            : (r) => [
                ...(canAddChildRow(r)
                  ? [
                      {
                        key: 'child',
                        label: t('tbl2.rel.child'),
                        onSelect: () => setChildParent(r),
                      },
                    ]
                  : []),
                ...(canWriteTestRow(r)
                  ? [{ key: 'test', label: t('tf.write'), onSelect: () => setVerifyRow(r) }]
                  : []),
              ]
        }
        canEditRow={canEditRow}
        canDeleteRow={canDeleteRow}
        canManageLinksRow={canManageAnyLinkRow}
        statusLabel={t('tbl.th.verification')}
        verificationFor={verificationFor}
        showApproval
        // Onay belge düzeyindedir (07-belge-onayi §5.2): tablo yalnız onay durumunu gösterir.
        approvalInfoFor={approvalInfoFor}
        selectable
        selectedIds={sel.selectedSet}
        onToggleRow={sel.toggleRow}
        onSelectRange={sel.selectMany}
        onToggleAll={sel.toggleAll}
        allSelected={sel.allSelected}
        someSelected={sel.someSelected}
      />
    </>
  )
  // Hızlı yeni gereksinim (3.5.7 + O-3): tablonun sonunda metni yaz, Enter ekle. Normal ekleme
  // yolu (addRequirement) kullanılır; yalnız ekleme yetkisi olunan tipler sunulur. Belgeye
  // yerleştirme yapılmaz (belgesiz gereksinim geçerlidir); ağaç üstü sonradan "Taşı" ile seçilir.
  const quickTypes = canAdd
    ? (effectiveCfg.typeOptions || []).filter((tp) =>
        can('add_requirement', componentKeyOf('requirement', tp)),
      )
    : []
  const quickAddBlock =
    quickTypes.length > 0 ? (
      <div className="px-4 py-2 sm:px-5">
        <QuickAdd
          types={quickTypes}
          scope={`table.${comp}`}
          hint={parentTypeOf(quickTypes[0]) ? t('qa.table.noParent') : null}
          errorText={(e) => errorText(e, t, t('form.saveError'))}
          onCreate={async ({ type, description }) => {
            const r = await addRequirement({
              type,
              description,
              ...(fieldFilter ? { field: fieldFilter } : {}),
            })
            return { code: r?.text_id }
          }}
        />
      </div>
    ) : null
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
    <QueryBar
      {...tq.barProps}
      note={
        qb.active && fieldFilter
          ? t('qry.fieldNote')
          : qb.active && componentMode
            ? t('qry.componentNote')
            : null
      }
    />
  )
  const modals = (
    <>
      <RequirementForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        pageConfig={effectiveCfg}
      />
      <DeriveChildDialog parent={childParent} onClose={() => setChildParent(null)} />
      <MoveParentModal
        open={Boolean(moveRow)}
        onClose={() => setMoveRow(null)}
        requirement={moveRow}
      />
      <FieldManager open={fieldMgr} onClose={() => setFieldMgr(false)} />
      <RequirementImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        initialTargetId={navKey}
      />
      <AttributeManager open={attrMgr} onClose={() => setAttrMgr(false)} />
      <LinkManager
        open={Boolean(linkTarget)}
        onClose={() => setLinkTarget(null)}
        subject={linkTarget}
        subjectKind="requirement"
      />
      <BulkLinkModal
        open={bulkLinkOpen}
        onClose={() => setBulkLinkOpen(false)}
        subjectKind="requirement"
        sources={selectedRows}
        onDone={sel.clear}
      />
      <BulkAssignModal
        open={bulkAssignOpen}
        onClose={() => setBulkAssignOpen(false)}
        rows={selectedRows}
        entity="requirement"
        onDone={(result) => {
          setAssignResult(result)
          sel.clear()
        }}
      />
      <BulkAssignResultToast result={assignResult} onClose={() => setAssignResult(null)} />
      <BulkTransitionDialog
        open={bulkTransitionOpen}
        onClose={() => setBulkTransitionOpen(false)}
        entityType="requirement"
        rows={selectedRows}
        onDone={() => sel.clear()}
      />
      <BulkFieldModal
        open={bulkEditOpen}
        onClose={() => {
          setBulkEditOpen(false)
          setFill(null)
        }}
        entityType="requirement"
        rows={fill ? fill.rows : selectedRows}
        preset={fill?.preset || null}
        onDone={() => {
          sel.clear()
          setFill(null)
        }}
      />
      <DuplicateDialog
        open={Boolean(dupRows)}
        onClose={() => setDupRows(null)}
        entityType="requirement"
        rows={dupRows || []}
        onDone={() => sel.clear()}
      />
      <VerifyingTestDialog
        open={Boolean(verifyRow)}
        onClose={() => setVerifyRow(null)}
        requirement={verifyRow}
        sourceDocument={
          dscope.documents.find((d) => d.id === dscope.placementFor(verifyRow)?.documentId) || null
        }
        // Belgeye eklenmeyen test, düzenlenip koşturulabildiği test sayfasında açılır.
        onOpenTest={(test, node) => {
          const page = componentKeyOf('testcase', test.type)
          safeNavigate?.(
            node
              ? specDocumentPath(projectId, node.documentId, { node: node.id })
              : `${projectPath(projectId, page)}?item=${encodeURIComponent(test.id)}`,
          )
        }}
      />
      <ViewModal
        open={Boolean(viewRow) && !panelMode}
        row={viewRow}
        canWrite={Boolean(viewRow) && canEditRow(viewRow)}
        ownerBlock={ownerBlockFor(viewRow)}
        showStatus={false}
        showVerification
        showHistory
        onClose={() => setViewRow(null)}
        onSaveDescription={saveDescription}
        onOpenSource={setSourceRow}
        commentEntityType="requirement"
        baselineEntityType="requirement"
        approvalEntityType="requirement"
      />
      {/* Issue #123: bag listesinden acilan HEDEF kayit — salt okunur. */}
      <ViewModal
        open={Boolean(linkedRow)}
        row={linkedRow}
        canWrite={false}
        showStatus
        onClose={() => setLinkedRow(null)}
      />
      {/* Kaynak izlenebilirligi: dokumani Metin modunda acip pasaji vurgular. */}
      <SourceDocumentModal
        requirement={sourceRow}
        projectId={projectId}
        onClose={() => setSourceRow(null)}
      />
      <ImpactDialog
        open={Boolean(impactRow)}
        onClose={() => setImpactRow(null)}
        requirement={impactRow}
      />
      <UndoToast
        open={del.isPending}
        count={del.pendingCount}
        secondsLeft={del.secondsLeft}
        onHold={del.hold}
        onUndo={del.undo}
        error={del.error}
        errorCode={del.errorCode}
        skipped={del.skipped}
        onDismiss={del.dismiss}
      />
      <DeleteChildrenModal
        prompt={del.childrenPrompt}
        onResolve={del.resolveChildren}
        onCancel={del.cancelChildren}
      />
      <ReasonModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        itemLabel={deleteTarget?.label}
      />
    </>
  )

  return (
    <div className={panelMode ? 'flex h-full min-h-0 flex-col' : 'space-y-4'}>
      {panelMode ? (
        <>
          <div className="gx-list-head space-y-2.5 px-4 pb-2 pt-3 sm:px-5">
            {v2Header}
            {queryBlock}
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[240px] flex-1" {...tq.chipsGuardProps}>
                <FilterBar
                  filters={fx.filters}
                  onSet={fx.set}
                  onSetAttr={fx.setAttr}
                  onClear={fx.clear}
                  types={effectiveCfg.lockedType ? null : types}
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
                onRename={vw.rename}
                onMakeDefault={vw.makeDefault}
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
              {quickAddBlock}
              <div className="px-4 sm:px-5">{pagerBlock}</div>
            </div>
          </SplitPane>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                {/* Issue #140: bu liste bir BILESENE (urune) aittir. Rozet, sayfa
                basligindaki adin bir gereksinim degil bilesen oldugunu
                soyler; satirlar ise gereksinimlerdir. */}
                {componentMode && (
                  <span
                    data-testid="req-component-kind"
                    className="rounded-md bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-800 dark:bg-teal-900/40 dark:text-teal-200"
                  >
                    {t('comp.kindComponent')}
                  </span>
                )}
                <Title className="text-lg font-bold text-slate-900 dark:text-white">
                  {titleOverride || effectiveCfg.navLabel || pageNavLabel(t, effectiveCfg.key)}
                </Title>
                {effectiveCfg.lockedType && <TypeBadge value={effectiveCfg.lockedType} />}
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                <FilterSummary
                  count={shownCount}
                  label={t('req.records')}
                  activeCount={fx.activeCount}
                />
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {v2 && <DensityControl value={density} onChange={setDensity} />}
              <ViewExcelMenu
                entityType="requirement"
                rowIds={sortedRows.map((r) => r.id)}
                columnsRef={columnsRef}
                canUpdate={componentMode ? true : can('write', comp)}
                importTargetId={navKey}
              />
              {canFields && (
                <button onClick={() => setFieldMgr(true)} className="btn-secondary">
                  {t('field.manage')}
                </button>
              )}
              {canFields && (
                <button onClick={() => setAttrMgr(true)} className="btn-secondary">
                  {t('attr.manage')}
                </button>
              )}
              {!componentMode && (canAdd || can('write', comp)) && (
                <button onClick={() => setImportOpen(true)} className="btn-secondary">
                  {t('nav2.imp.title')}
                </button>
              )}
              {canAdd && (
                <button onClick={openCreate} className="btn-primary">
                  <IconPlus size={18} />{' '}
                  {effectiveCfg.addLabel ?? pageAddLabel(t, effectiveCfg.key)}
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
                types={effectiveCfg.lockedType ? null : types}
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
              onRename={vw.rename}
              onMakeDefault={vw.makeDefault}
              onDelete={vw.remove}
              canShare={isProjectLead}
            />
          </div>

          {bulkBlock}
          <div ref={tq.tableRef}>{tableBlock}</div>
          {quickAddBlock}
          {pagerBlock}
        </>
      )}
      {modals}
    </div>
  )
}
