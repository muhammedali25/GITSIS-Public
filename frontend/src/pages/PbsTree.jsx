// ============================================================================
//  PbsTree.jsx  —  Urun Agaci (PBS) sayfasi (Issue #9).
//
//  Gereksinim sayfalari (Kullanici/Sistem/Alt Sistem) ile AYNI tablo
//  arayuzunu kullanir — EntityTable `treeMode` ile: KOD, BASLIK/TANIM, TIP,
//  ALAN, ONCELIK, DAL, BAG, ISLEMLER sutunlari ve satir islemleri (goruntule /
//  bag yonet / etki analizi / duzenle / sil) birebir ayni. Gereksinimler
//  KENDI baslarina onaylanmaz; DURUM sutunu bu gereksinimi DOGRULAYAN
//  (Verifies) test senaryolarinin sonucundan turetilir (bkz.
//  utils/verification.js / Hierarchy.jsx).
//  Ustune iki sey ekler:
//    1) HIYERARSI: satirlar agac olarak girintilenir, alt kirilimlar
//       expand edildikce API'den lazy yuklenir (tum agac tek seferde CEKILMEZ)
//    2) BOLUM numarasi: DOORS tarzi anahat (1, 1.1, 3.3.2 ...)
//  Surukle-birak tasima, bolme (split) ve birlestirme (merge) korunur.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useProject } from '../context/ProjectContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { errorText } from '../utils/errors.js'
import { emitNotice } from '../utils/notify.js'
import { useTreeNodes, ROOT_KEY } from '../hooks/useTreeNodes.js'
import useWorkflowStates, { workflowRev } from '../hooks/useWorkflowStates.js'
import { dataRev } from '../utils/dataRev.js'
import useTableQuery from '../hooks/useTableQuery.js'
import useEditability from '../hooks/useEditability.js'
import QueryBar from '../components/query/QueryBar.jsx'
import { queryTreeContext } from '../utils/queryTreeContext.js'
import { useUndoableDelete } from '../hooks/useUndoableDelete.js'
import {
  splitRequirement,
  mergeRequirements,
  moveRequirement,
  setCodePrefix,
} from '../services/dataService.js'
import { componentKeyOf } from '../utils/permissions.js'
import { canManageItemLinks } from '../utils/linkPermissions.js'
import { documentBlock } from '../utils/cellEdit.js'
import { buildLinkCounts } from '../utils/rowIndexes.js'
import { getDisplayLabel } from '../utils/format.js'
import EntityTable from '../components/common/EntityTable.jsx'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import ViewModal from '../components/common/ViewModal.jsx'
import SourceDocumentModal from '../components/documents/SourceDocumentModal.jsx'
import UndoToast from '../components/common/UndoToast.jsx'
import DeleteChildrenModal from '../components/requirements/DeleteChildrenModal.jsx'
import ReasonModal from '../components/common/ReasonModal.jsx'
import RequirementForm from '../components/requirements/RequirementForm.jsx'
import MoveParentModal from '../components/requirements/MoveParentModal.jsx'
import DeriveChildDialog from '../components/requirements/DeriveChildDialog.jsx'
import { parentTypeOf } from '../utils/hierarchyOps.js'
import AttributeManager from '../components/requirements/AttributeManager.jsx'
import { useShell } from '../components/shell/ShellContext.jsx'
import LinkManager from '../components/traceability/LinkManager.jsx'
import useCheckedLinkPairs from '../components/traceability/useCheckedLinkPairs.js'
import ImpactDialog from '../components/impact/ImpactDialog.jsx'
import SplitModal from '../components/tree/SplitModal.jsx'
import PrefixModal from '../components/tree/PrefixModal.jsx'
import MergeModal from '../components/tree/MergeModal.jsx'
import BulkAssignModal from '../components/common/BulkAssignModal.jsx'
import BulkAssignResultToast from '../components/common/BulkAssignResultToast.jsx'
import FilterBar, { FilterSummary } from '../components/common/FilterBar.jsx'
import {
  IconLoader,
  IconLink,
  IconUnlink,
  IconPlus,
  IconEdit,
  IconList,
  IconUsers,
} from '../components/common/Icons.jsx'
import { REQ_PAGES } from '../utils/constants.js'
import { reqPageConfig } from '../utils/pageConfig.js'
import { getModel } from '../utils/dataModelStore.js'
import useDataModel from '../hooks/useDataModel.js'
import { buildVerificationIndex, verificationOf } from '../utils/verification.js'
import { useEntityFilters, matchesFilters } from '../hooks/useEntityFilters.js'
import {
  filterableAttrDefs,
  requirementStatusOptions,
  requirementStatusOf,
} from '../utils/filterOptions.js'

export default function PbsTree() {
  const { model } = useDataModel()
  const {
    projectId,
    requirements,
    testCases,
    links,
    fields,
    attributeDefs,
    personnel,
    editRequirement,
    bulkRemoveRequirements,
    restoreDeleted,
    refresh,
  } = useApp()
  const { t, lang } = useLang()
  const { can, isProjectLead } = useAuth()
  // Y-6: yeni kabukta "Öznitelik Yönet" tabloda değil Proje ayarları sayfasındadır.
  const v2 = useShell().v2
  const { activeProject, refreshProjects } = useProject()

  const tree = useTreeNodes(projectId)
  const del = useUndoableDelete(bulkRemoveRequirements, {
    restoreFn: (ids, opts) => restoreDeleted('requirement', ids, opts),
  })
  const pendingSet = useMemo(() => new Set(del.pendingIds), [del.pendingIds])

  const fx = useEntityFilters('pbs-tree')
  // 5b: yaşam döngüsü durumu rozeti — tek toplu çağrı (proje geneli); satır başına istek YOK.
  // Sunucu okunabilir etkin durum verdiyse yerleşik ve özel akışlar aynı gösterilir.
  const wfStates = useWorkflowStates('requirement', { rev: workflowRev(requirements) })
  const pbsColumns = ['type', 'field', 'workflowState', 'status', 'links']
  const qry = useTableQuery({
    entity: 'requirement',
    navKey: 'pbs-tree',
    fx,
    // Koşum kaydı sürümü artırmaz: sorgu satırı veri imzasıyla yeniden okur.
    rev: dataRev(requirements),
  })
  const [queryCollapsed, setQueryCollapsed] = useState(() => new Set())
  useEffect(() => setQueryCollapsed(new Set()), [fx.filters.query])
  const [viewRow, setViewRow] = useState(null)
  // Kaynak dokumani acilacak gereksinim (ViewModal "Kaynak" satirindan).
  const [sourceRow, setSourceRow] = useState(null)
  const [editing, setEditing] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  // UI-27: "Alt gereksinim ekle" (ust dugum) ve "Tasi" baglam eylemleri.
  const [childParent, setChildParent] = useState(null)
  const [moveRow, setMoveRow] = useState(null)
  const [linkTarget, setLinkTarget] = useState(null)
  const [impactRow, setImpactRow] = useState(null)
  const [splitNode, setSplitNode] = useState(null)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [selected, setSelected] = useState(() => new Map()) // id -> row
  // Issue #120: secili dugumlere toplu atama + islem sonucu ozeti.
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false)
  const [assignResult, setAssignResult] = useState(null)
  const [dragNode, setDragNode] = useState(null)
  const [prefixOpen, setPrefixOpen] = useState(false)
  const [attrMgrOpen, setAttrMgrOpen] = useState(false)
  // Silme oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [deleteTarget, setDeleteTarget] = useState(null)

  // --- Izin cozumleyiciler (gereksinim tipine gore bilesen anahtari) --------
  const compOf = (r) => componentKeyOf('requirement', r.type)
  const canEditRow = (r) => can('write', compOf(r))
  const canDeleteRow = (r) => can('delete', compOf(r))
  const canManageAnyLinkRow = (r) =>
    canManageItemLinks({ model: getModel(), can, row: r, isProjectLead })
  // Sunucu: bolme = write + add_requirement; birlestirme = delete + write (tum tipler icin).
  const canAddChildRow = (r) =>
    (!r.locked || isProjectLead) &&
    can('manage_documents') &&
    can('link_satisfies', 'req-system') &&
    model.primaryChildTypes(r.type).includes(model.authoringType('requirement', can))
  const canMoveRow = (r) => Boolean(parentTypeOf(r.type)) && canEditRow(r)
  const canSplitRow = (r) => can('write', compOf(r)) && can('add_requirement', compOf(r))
  const canMergeRows = (rows) =>
    rows.every((r) => can('delete', compOf(r)) && can('write', compOf(r)))
  const canReadAny = REQ_PAGES ? Object.keys(REQ_PAGES).some((k) => can('read', k)) : false
  // Ekleme yetkisi: gereksinim bilesenlerinden HERHANGI birine ekleyebiliyorsa.
  const canAddAny = Object.keys(REQ_PAGES || {}).some((k) => can('add_requirement', k))
  // Oznitelik yonetimi Hierarchy sayfalariyla AYNI izne bagli.
  const canFields = can('manage_fields')

  // PBS sayfasinda tip SABIT DEGIL: kullanici formda hangi seviyede gereksinim
  // olusturacagini secer (Kullanici/Sistem/Yazilim/Donanim).
  const PBS_FORM_CONFIG = {
    key: 'pbs-tree',
    navLabel: t('page.pbsTree.title'),
    lockedType: null,
    typeOptions: model.reqTypes(),
    addLabel: t('pbs.addRequirement'),
  }

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }

  // Kod onegi degistir; istege bagli olarak mevcut kayitlari da tasi.
  const handlePrefixSubmit = async (codePrefix, migrateExisting) => {
    await setCodePrefix(projectId, codePrefix, migrateExisting)
    await refreshProjects()
    // Agac ve duz listeler yeni kodlarla yeniden cekilsin.
    await afterMutation([ROOT_KEY, ...tree.flatRows.filter((r) => r._expanded).map((r) => r.id)])
  }

  // --- Tablo yardimcilari (Hierarchy ile ayni sozlesme) --------------------
  const linkCounts = useMemo(() => buildLinkCounts(links), [links])
  const linkCountFor = (id) => linkCounts.get(id) || 0
  // Gereksinimler KENDI baslarina onaylanmaz (bkz. Hierarchy.jsx) — Durum
  // sutunu bu gereksinimi DOGRULAYAN (Verifies) test senaryolarinin
  // SONUCUNDAN turetilir (Issue #105, bkz. utils/verification.js).
  const verificationIndex = useMemo(
    () => buildVerificationIndex(links, testCases, requirements),
    [links, testCases, requirements],
  )
  const verificationFor = (r) => verificationOf(verificationIndex, r.id)
  // Kullanicinin ACTIGI surum gonderilir (sonradan tazelenen listeden degil).
  // `extra`: değişiklik notu (CHANGE_NOTE_REQUIRED sonrası istenir) gibi ek alanlar.
  const saveDescription = (r, html, extra = {}) =>
    editRequirement(r.id, { description: html, expectedVersion: r.version, ...extra })

  // --- Gorunur satirlar ----------------------------------------------------
  //  Agac LAZY yuklenir: mount'ta yalnizca kok dugumler gelir, alt kirilimlar
  //  expand edildikce cekilir (bkz. useTreeNodes). Bu yuzden tree.flatRows'u
  //  filtrelemek YANLIS sonuc verir — acilmamis alt agaclardaki eslesmeler
  //  ve elenen bir ust dugumun cocuklari oksuz satir olarak asili kalirdi.
  //
  //  Cozum: filtre AKTIFKEN agac modundan cikilir ve sonuclar AppContext'teki
  //  duz `requirements` listesinden (proje genelinde EKSIKSIZ, bkz. AppContext
  //  refresh) uretilir. Yeni bir backend ucu gerekmez. Filtre temizlenince
  //  agac — acilmis dugumleri, girintisi ve bolum numaralariyle — geri gelir.
  //  Zaten filtrelenmis bir sonuc kumesinde girinti/bolum numarasi (1.3 gibi)
  //  kardesleri gizlendigi icin yaniltici olurdu.
  const filtersActive = !qry.qb.active && fx.activeCount > 0
  const queryTree = useMemo(
    () =>
      queryTreeContext(
        qry.qb.rows,
        requirements.filter((r) => can('read', componentKeyOf('requirement', r.type))),
        {
          excluded: pendingSet,
          collapsed: queryCollapsed,
        },
      ),
    [qry.qb.rows, requirements, pendingSet, queryCollapsed, can],
  )
  const filterAttrDefs = useMemo(
    () => filterableAttrDefs(attributeDefs, 'requirement'),
    [attributeDefs],
  )
  const statusOptions = useMemo(() => requirementStatusOptions(t), [t])

  const rows = useMemo(() => {
    if (qry.qb.active) return queryTree.rows
    if (!filtersActive) return tree.flatRows.filter((r) => !pendingSet.has(r.id))
    const statusOf = (r) => requirementStatusOf(r, verificationFor)
    return requirements
      .filter((r) => !pendingSet.has(r.id))
      .filter((r) => matchesFilters(r, fx.filters, statusOf, filterAttrDefs))
      .sort((a, b) => a.text_id.localeCompare(b.text_id, undefined, { numeric: true }))
    // verificationFor `verificationIndex` uzerinden hesaplanir; bagimlilik
    // olarak indeks yeterli (o da links + testCases'ten turer).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    qry.qb.active,
    queryTree,
    filtersActive,
    tree.flatRows,
    requirements,
    fx.filters,
    pendingSet,
    verificationIndex,
    filterAttrDefs,
  ])

  // Başkasının dokümanındaki maddede Düzenle ve Sil kapalıdır, nedeni yazar. Görünen satırlar tek
  // istekte sorulur; satır başına istek yoktur.
  const asked = useEditability({
    projectId,
    entity: 'requirement',
    rows,
    enabled: rows.some((r) => canEditRow(r) || canDeleteRow(r)),
  })
  const ownerBlockFor = (r) => {
    const block = documentBlock(asked.itemOf(r.id), t)
    return block.edit ? { reason: block.edit, managed: Boolean(block.move) } : null
  }

  // Gereksinimler baska bir yerden degistiginde (form kaydi, onay oylamasi,
  // toplu islem...) agac satirlari bayat kalmasin: AppContext'teki listenin
  // "imzasi" degisince yuklenmis dugumleri yeniden cek.
  //   imza = kayit sayisi + en son guncelleme zamani
  // Boylece ekleme / silme / alan-deger degisikliklerinin hepsi yakalanir.
  const reqSignature = useMemo(() => {
    const list = requirements || []
    let newest = ''
    for (const r of list) if (r.updatedAt > newest) newest = r.updatedAt
    return `${list.length}|${newest}`
  }, [requirements])
  const lastSignature = useRef(null)
  useEffect(() => {
    // Ilk render'da agac zaten yukleniyor; yalnizca SONRAKI degisimlerde tazele.
    if (lastSignature.current === null) {
      lastSignature.current = reqSignature
      return
    }
    if (lastSignature.current === reqSignature) return
    lastSignature.current = reqSignature
    tree.refreshLoaded()
  }, [reqSignature, tree])

  // --- Mutasyon sonrasi tazeleme ------------------------------------------
  const afterMutation = async (keys) => {
    await tree.refreshKeys(keys)
    await refresh() // duz listeler + Dashboard sayilari
  }

  const handleDelete = (r) =>
    setDeleteTarget({ id: r.id, label: `${r.text_id} — ${getDisplayLabel(r).text}` })
  const confirmDelete = async (reason) => {
    await del.schedule([deleteTarget.id], reason)
    setDeleteTarget(null)
  }

  // --- Bolme / birlestirme -------------------------------------------------
  const selectedList = useMemo(() => [...selected.values()], [selected])
  const mergeBlockReason = (() => {
    if (selectedList.length < 2) return 'few'
    const first = selectedList[0]
    // Duz sonuc modunda satirlar agactan degil duz listeden gelir ve _parentKey
    // tasimaz; hepsi undefined oldugu icin kardes kontrolu sessizce gecerdi.
    if (!first._parentKey || !selectedList.every((s) => s._parentKey === first._parentKey))
      return 'notSiblings'
    if (!selectedList.every((s) => s.type === first.type)) return 'notSameType'
    return null
  })()

  const handleSplit = async (newTitles) => {
    const result = await splitRequirement(projectId, splitNode.id, newTitles)
    await afterMutation([tree.findParentKey(splitNode.id) || ROOT_KEY])
    if (Array.isArray(result?.created))
      emitNotice('toast.raw', 'success', {
        text:
          lang === 'en'
            ? `New items created · ${result.created.length}`
            : `Oluşturulan yeni madde · ${result.created.length}`,
      })
  }

  const handleMerge = async (ids, reason) => {
    const parentKeys = [...new Set(selectedList.map((s) => s._parentKey))]
    const survivor = await mergeRequirements(projectId, ids, reason)
    setSelected(new Map())
    await afterMutation([...parentKeys, survivor?.id])
    if (survivor?.text_id)
      emitNotice('toast.raw', 'success', {
        text:
          lang === 'en'
            ? `Retained · ${survivor.text_id} · Moved to trash · ${ids.length - 1}`
            : `Korunan madde · ${survivor.text_id} · Çöp kutusuna taşınan · ${ids.length - 1}`,
      })
    return survivor
  }

  // --- Surukle-birak ile tasima (agac hiyerarsisi korunur) -----------------
  // Taşıma penceresindeki gibi yalnız bırakılan satırın üst olduğu bağlara izin ver.
  const { current: dropCheck } = useCheckedLinkPairs({
    open: Boolean(dragNode),
    projectId,
    subjectId: dragNode?.id,
    rows,
    links: dragNode ? links : [],
    model,
  })
  const dropParents = useMemo(() => {
    const ids = new Set()
    for (const pair of dropCheck?.pairs || []) {
      if (pair.sourceId !== dragNode?.id) continue
      const parentAllowed = pair.allowed?.some(
        (link) =>
          link.type === 'Satisfies' && link.fromId === pair.targetId && link.toId === pair.sourceId,
      )
      if (parentAllowed) ids.add(pair.targetId)
    }
    return ids
  }, [dropCheck, dragNode])
  const canDropOn = (node, target) => {
    if (!node || !canEditRow(node) || node.locked) return false
    if (!target) return model.canBeRoot(node.type)
    return (
      dropParents.has(target.id) &&
      model.primaryParentTypes(node.type, { active: false }).includes(target.type)
    )
  }

  const handleDrop = async (target) => {
    const node = dragNode
    setDragNode(null)
    if (!node || !canDropOn(node, target)) return
    const sourceKey = tree.findParentKey(node.id)
    const targetKey = target ? target.id : ROOT_KEY
    if (sourceKey === targetKey) return
    try {
      await moveRequirement(projectId, node.id, target ? target.id : null)
      await afterMutation([sourceKey, targetKey])
      tree.setError(null)
    } catch (err) {
      tree.setError(errorText(err, t, t('tree.error')))
    }
  }

  const toggleSelect = (row) =>
    setSelected((prev) => {
      const next = new Map(prev)
      if (next.has(row.id)) next.delete(row.id)
      else next.set(row.id, row)
      return next
    })

  return (
    <div className="space-y-2">
      <div className="gx-page-bar">
        <HeadingHelp title={t('page.pbsTree.title')} help={t('page.pbsTree.sub')}>
          <h2 className="text-base font-bold text-ui-text">{t('page.pbsTree.title')}</h2>
        </HeadingHelp>
        <span className="text-[13px] text-ui-text-3">
          <FilterSummary
            count={rows.length}
            label={t('req.records')}
            activeCount={fx.activeCount}
          />
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canFields && !v2 && (
            <button
              onClick={() => setAttrMgrOpen(true)}
              className="btn-secondary"
              data-testid="pbs-attr-btn"
              title={t('attr.manage')}
            >
              <IconList size={16} /> {t('attr.manage')}
            </button>
          )}
          {isProjectLead && (
            <button
              onClick={() => setPrefixOpen(true)}
              className="btn-secondary"
              data-testid="pbs-prefix-btn"
              title={t('prefix.title')}
            >
              <IconEdit size={16} /> {t('prefix.button')}
            </button>
          )}
          {canAddAny && (
            <button
              onClick={openCreate}
              className="btn-primary"
              data-testid="pbs-add-btn"
              data-icon-only=""
            >
              <IconPlus size={18} /> {t('pbs.addRequirement')}
            </button>
          )}
        </div>
      </div>

      <QueryBar {...qry.barProps} />
      {qry.qb.active && (
        <p data-testid="pbs-query-context" className="text-xs text-ui-text-3">
          {t('qry.treeContext', { matches: queryTree.matches, context: queryTree.context })}
        </p>
      )}
      <div {...qry.chipsGuardProps}>
        <FilterBar
          filters={fx.filters}
          onSet={fx.set}
          onSetAttr={fx.setAttr}
          onClear={fx.clear}
          types={PBS_FORM_CONFIG.typeOptions}
          fields={fields}
          statusOptions={statusOptions}
          assignees={personnel}
          attrDefs={filterAttrDefs}
          activeCount={fx.activeCount}
        />
      </div>

      {filtersActive && (
        <div
          data-testid="pbs-flat-notice"
          className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800 dark:bg-brand-900/30 dark:text-brand-200"
        >
          {t('filt.treeFlat')}
        </div>
      )}

      {dragNode && !dropParents.size && (
        <div
          role="status"
          className="pointer-events-none fixed bottom-4 left-4 z-50 rounded bg-ui-surface px-3 py-2 text-sm text-ui-text shadow"
        >
          {t(
            !dropCheck
              ? 'app.loading'
              : dropCheck.error
                ? 'linkadd.checkFailed'
                : 'linkadd.noTarget',
          )}
        </div>
      )}
      {tree.error && (
        <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
          {tree.error}
        </div>
      )}

      {/* Secim seridi: bolme/birlestirme */}
      {selectedList.length > 0 && (
        <div
          data-testid="tree-selection-bar"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm dark:border-brand-800 dark:bg-brand-900/30"
        >
          <span className="font-semibold text-brand-800 dark:text-brand-200">
            {t('tree.selected', { n: selectedList.length })}
          </span>
          {canMergeRows(selectedList) && (
            <button
              onClick={() => setMergeOpen(true)}
              disabled={Boolean(mergeBlockReason)}
              data-testid="tree-merge-btn"
              className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconLink size={14} /> {t('tree.merge')}
            </button>
          )}
          {canEditRow(selectedList[0]) && (
            <button
              onClick={() => setBulkAssignOpen(true)}
              data-testid="bulk-assign-btn"
              className="flex items-center gap-1.5 rounded-lg border border-brand-300 px-3 py-1.5 text-xs font-semibold text-brand-700 dark:border-brand-700 dark:text-brand-300"
            >
              <IconUsers size={14} /> {t('bulk.assignBtn')}
            </button>
          )}
          {selectedList.length === 1 && canSplitRow(selectedList[0]) && !selectedList[0].locked && (
            <button
              onClick={() => setSplitNode(selectedList[0])}
              className="flex items-center gap-1.5 rounded-lg border border-brand-300 px-3 py-1.5 text-xs font-semibold text-brand-700 dark:border-brand-700 dark:text-brand-300"
            >
              <IconUnlink size={14} /> {t('tree.split')}
            </button>
          )}
          {mergeBlockReason && mergeBlockReason !== 'few' && canMergeRows(selectedList) && (
            <span className="text-xs text-slate-600 dark:text-slate-300">
              {t(mergeBlockReason === 'notSiblings' ? 'merge.notSiblings' : 'merge.notSameType')}
            </span>
          )}
          <button
            onClick={() => setSelected(new Map())}
            className="ml-auto text-xs font-semibold text-slate-500 hover:underline dark:text-slate-400"
          >
            {t('tree.clearSelection')}
          </button>
        </div>
      )}

      <div ref={qry.tableRef}>
        {tree.rootLoading && !tree.rootLoaded && !qry.qb.active ? (
          <div className="card flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <IconLoader size={16} className="animate-spin" />
            {t('app.loading')}
          </div>
        ) : (
          <EntityTable
            rows={rows}
            // ATANAN KISI sutunu yoktur: atama coklu oldugu icin satiri
            // sisirirdi; atananlar goz (Read) ikonuyla acilan ViewModal'da
            // sirayla gorunur.
            columns={pbsColumns}
            workflowStateFor={wfStates.stateOf}
            // Modular oznitelikler (Priority / DAL Level / proje ozel alanlar)
            // gereksinim sayfalariyla AYNI sekilde dinamik sutun olarak gelir.
            attributeEntityType="requirement"
            linkCountFor={linkCountFor}
            // Tabloda yalnizca BASLIK gorunur; TANIM (description) satirda
            // gosterilmez — goz ikonuyla acilan ViewModal'da okunur.
            showDescription={false}
            onView={canReadAny ? setViewRow : undefined}
            onEdit={(r) => {
              setEditing(r)
              setFormOpen(true)
            }}
            onDelete={handleDelete}
            onManageLinks={setLinkTarget}
            onImpact={setImpactRow}
            onAddChild={setChildParent}
            canAddChildRow={canAddChildRow}
            onMove={setMoveRow}
            canMoveRow={canMoveRow}
            canEditRow={canEditRow}
            canDeleteRow={canDeleteRow}
            ownerBlockFor={ownerBlockFor}
            canManageLinksRow={canManageAnyLinkRow}
            statusLabel={t('tbl.th.verification')}
            verificationFor={verificationFor}
            selectable
            selectedIds={new Set(selected.keys())}
            onToggleRow={(id) => {
              const row = rows.find((r) => r.id === id)
              if (row) toggleSelect(row)
            }}
            onToggleAll={() => setSelected(new Map())}
            allSelected={false}
            someSelected={selectedList.length > 0}
            treeMode={!filtersActive}
            onToggleExpand={
              qry.qb.active
                ? (row) =>
                    setQueryCollapsed((current) => {
                      const next = new Set(current)
                      if (next.has(row.id)) next.delete(row.id)
                      else next.add(row.id)
                      return next
                    })
                : tree.toggle
            }
            onRowDragStart={(r) => setDragNode(r)}
            onRowDragEnd={() => setDragNode(null)}
            onRowDrop={handleDrop}
            rowDraggable={(r) => canEditRow(r) && can('link_satisfies', compOf(r)) && !r.locked}
            rowDropAllowed={(r) => canDropOn(dragNode, r)}
          />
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

      <RequirementForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        pageConfig={
          editing ? reqPageConfig(componentKeyOf('requirement', editing.type)) : PBS_FORM_CONFIG
        }
      />
      <DeriveChildDialog
        parent={childParent}
        onClose={() => setChildParent(null)}
        onDone={() => afterMutation([ROOT_KEY, childParent.id])}
      />
      <MoveParentModal
        open={Boolean(moveRow)}
        onClose={() => setMoveRow(null)}
        requirement={moveRow}
        onMoved={() =>
          afterMutation([ROOT_KEY, ...tree.flatRows.filter((r) => r._expanded).map((r) => r.id)])
        }
      />
      <LinkManager
        open={Boolean(linkTarget)}
        onClose={() => setLinkTarget(null)}
        subject={linkTarget}
        subjectKind="requirement"
      />
      <ViewModal
        open={Boolean(viewRow)}
        row={viewRow}
        canWrite={viewRow ? canEditRow(viewRow) : false}
        showStatus={false}
        showVerification
        onClose={() => setViewRow(null)}
        onSaveDescription={saveDescription}
        onOpenSource={setSourceRow}
        commentEntityType="requirement"
        baselineEntityType="requirement"
        approvalEntityType="requirement"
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
      <SplitModal
        open={Boolean(splitNode)}
        node={splitNode}
        onClose={() => setSplitNode(null)}
        onSubmit={handleSplit}
      />
      <MergeModal
        open={mergeOpen}
        nodes={selectedList}
        onClose={() => setMergeOpen(false)}
        onSubmit={handleMerge}
      />
      <BulkAssignModal
        open={bulkAssignOpen}
        onClose={() => setBulkAssignOpen(false)}
        rows={selectedList}
        entity="requirement"
        onDone={(result) => {
          setAssignResult(result)
          setSelected(new Map())
        }}
      />
      <BulkAssignResultToast result={assignResult} onClose={() => setAssignResult(null)} />
      <AttributeManager open={attrMgrOpen} onClose={() => setAttrMgrOpen(false)} />
      <PrefixModal
        open={prefixOpen}
        currentPrefix={activeProject?.codePrefix || ''}
        sampleTextId={rows[0]?.text_id || null}
        onClose={() => setPrefixOpen(false)}
        onSubmit={handlePrefixSubmit}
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
    </div>
  )
}
