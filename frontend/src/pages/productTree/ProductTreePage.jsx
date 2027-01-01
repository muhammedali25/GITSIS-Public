import Mark from '../../components/common/Mark.jsx'
import { BAR_ICONS, VIEW_ICONS } from '../../components/common/actionIcons.js'
import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  ProductTreePage.jsx — "Ürün ağacı" sayfası (Belgeler çalışma alanı). Tek çerçeve: üstte tek
//  satır araç çubuğu (görünüm Ağaç / Liste, arama, geri al / yinele, Belgeler çekmecesi, "Ürün
//  ekle" ve tek "⋯": tümünü aç / kapat, seviye adları, tam ekran, dışa aktar); altta tuval ya da
//  liste, sağda seçili kalemin paneli (çekmece ve panel aynı anda açık olmaz). Bütün veri ve
//  işlemler useProductTree'de (iyimser, geri alınır). `?item=<id>`: kalemi seçer, açar, paneli açar.
// ============================================================================
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import CmsBomImport from './CmsBomImport.jsx'
import * as cmsApi from '../../services/apiClient.js'
import {
  Button,
  EmptyState,
  IconButton,
  Menu,
  Skeleton,
  Tabs,
  ToolbarActions,
} from '../../components/ui/index.js'
import LoadError from '../../components/common/LoadError.jsx'
import { IconMore, IconPlus, IconSearch } from '../../components/common/Icons.jsx'
import { useProjectName } from '../../components/docmap/useProjectName.js'
import { isTypingTarget, usePageShortcuts } from '../../components/shell/shortcuts.js'
import { useUiPref } from '../../utils/uiPrefs.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { specDocumentPath } from '../../utils/routes.js'
import { emitNotice } from '../../utils/notify.js'
import { useProductTree } from './useProductTree.js'
import { ancestorIds, childrenOf, defaultExpanded, matchIds, parentIdOf } from './treeModel.js'
import { mainUnitIndex } from './partFilter.js'
import ProductTreeCanvas, { CULL_AT } from './ProductTreeCanvas.jsx'
import ProductTreeList from './ProductTreeList.jsx'
import ExplodedBranch from './ExplodedBranch.jsx'
import ProductTreePanel from './ProductTreePanel.jsx'
import DocumentDrawer from './DocumentDrawer.jsx'
import BranchDialog from './BranchDialog.jsx'
import { keyboardMove } from './listMoves.js'
import ProductItemDialog from './ProductItemDialog.jsx'
import DeleteItemDialog from './DeleteItemDialog.jsx'
import LevelNamesDialog from './LevelNamesDialog.jsx'
import LinkRequirementsDialog from './LinkRequirementsDialog.jsx'
import { exportTree, readLevelColors, readTreeColors } from './exportTree.js'
import '../../styles/motion-product-tree.css'
import OutcomeIcon from '../../components/ui/OutcomeIcon.jsx'

const SEARCH_DEBOUNCE_MS = 180
const quiet = (p) => Promise.resolve(p).catch(() => undefined)

// Araç çubuğu çizgi simgeleri (Icons.jsx'te karşılığı olmayanlar).
const Glyph = ({ d, size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
)
const UNDO = 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11'
const REDO = 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13'

/** Parça sayısı ve bağlantı elemanlarını gizleyen süzgecin yazıları. */
function partFilterCopy(lang, active, visible, hidden) {
  const en = lang === 'en'
  const action = en ? (active ? 'Show' : 'Hide') : active ? 'gösterin' : 'gizleyin'
  return {
    label: en ? (active ? 'All parts' : 'Main units') : active ? 'Tüm parçalar' : 'Ana birimler',
    help: en
      ? `${action} fasteners and connectors. Counts include parts in collapsed branches.`
      : `Bağlantı elemanlarını ve konektörleri ${action}. Sayılara kapalı dallardaki parçalar dahildir.`,
    count: en
      ? `${visible} ${visible === 1 ? 'part' : 'parts'}${hidden ? ` · ${hidden} hidden` : ''}`
      : `${visible} parça${hidden ? ` · ${hidden} gizli` : ''}`,
  }
}

export default function ProductTreePage({ treeReturn } = {}) {
  const { t, lang } = useLang()
  const undoScope =
    lang === 'en'
      ? 'Includes document links. Undo history clears when you leave this page.'
      : 'Doküman bağlantıları dahildir. Sayfadan ayrılınca geri alma geçmişi temizlenir.'
  const { projectId } = useApp()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const projectName = useProjectName()
  const tree = useProductTree(projectId)
  usePageShortcuts('productTree')
  const { glyphs, glass } = useThemeTraits()
  const partHelpId = useId()
  const partCountId = useId()

  const [view, setView] = useUiPref('productTreeView', 'tree')
  const [mainOnly, setMainOnly] = useState(false)
  // open: açık dallar (iki görünüm). auto: ilk açılışta sığmadığı için yalnız tuvalde kapalı duranlar.
  const [branches, setBranches] = useState(() => ({ open: new Set(), auto: new Set() }))
  const expanded = branches.open
  const treeExpanded = useMemo(
    () =>
      branches.auto.size
        ? new Set([...branches.open].filter((id) => !branches.auto.has(id)))
        : branches.open,
    [branches],
  )
  // Açılış kararı proje başına bir kez verilir; keep: kullanıcının ya da bağlantının açtığı dallar.
  const opening = useRef({ done: false, keep: new Set() })
  const [selectedId, setSelectedId] = useState(null)
  const returning = useRef(treeReturn?.selection)
  const [panelOpen, setPanelOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [dialog, setDialog] = useState(null) // { kind, ...}
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState({ q: '', nonce: 0 })
  const [activeMatch, setActiveMatch] = useState(-1)
  const [focusTarget, setFocusTarget] = useState(null)
  const [full, setFull] = useState(false)
  const [cmsOpen, setCmsOpen] = useState(false)
  // CMS'te aktarılmış ağacın daha yeni revizyonu varsa panel kapalıyken de düğmede görünsün.
  const [cmsStatus, setCmsStatus] = useState(null)
  const [cmsRetry, setCmsRetry] = useState(0)
  const cmsState = cmsStatus?.projectId === projectId ? cmsStatus.state : 'loading'
  const [cmsAlerts, setCmsAlerts] = useState(0)
  const loadCmsAlerts = useCallback(() => {
    if (!projectId) return
    cmsApi
      .get('/projects/' + encodeURIComponent(projectId) + '/cms/tree-alerts')
      .then((d) => setCmsAlerts(Array.isArray(d?.items) ? d.items.length : 0))
      .catch(() => setCmsAlerts(0))
  }, [projectId])
  useEffect(() => {
    let active = true
    setCmsAlerts(0)
    setCmsStatus(null)
    if (projectId)
      cmsApi
        .get('/projects/' + encodeURIComponent(projectId) + '/cms/status')
        .then((data) => {
          if (!active) return
          const available = data?.treeReady ?? data?.ready
          setCmsStatus({
            projectId,
            state: available ? 'ready' : data?.treeReason || 'unconfigured',
          })
          if (available) loadCmsAlerts()
        })
        .catch(() => {
          if (active) setCmsStatus({ projectId, state: 'error' })
        })
    return () => {
      active = false
    }
  }, [projectId, loadCmsAlerts, cmsRetry])
  useEffect(() => {
    setCmsOpen(false)
  }, [projectId])
  const frameRef = useRef(null)
  const searchRef = useRef(null)
  const canvasApi = useRef(null)
  const treeIntroDone = useRef(false)
  const apiFull = useRef(false)
  const [seededProject, setSeededProject] = useState(null)

  const { index } = tree
  const parts = useMemo(
    () => (mainOnly ? mainUnitIndex(index, tree.levels) : index),
    [mainOnly, index, tree.levels],
  )
  const visibleSelection = parts.byId.has(selectedId) ? selectedId : null
  const ready = tree.status === 'ready'
  const empty = ready && tree.items.length === 0
  const treeView = view !== 'list'

  // İlk açılışta açık dallar: küçük ağaçta hepsi, büyükte ilk iki seviye.
  useEffect(() => {
    if (!ready || seededProject === projectId || !tree.items.length) return
    treeIntroDone.current = false
    setMainOnly(false)
    setSeededProject(projectId)
    opening.current = { done: false, keep: new Set() }
    setBranches({
      open: defaultExpanded(index, tree.items.length <= CULL_AT ? Infinity : 2),
      auto: new Set(),
    })
  }, [ready, seededProject, projectId, index, tree.items.length])

  // Seçili kalem silindiyse seçim düşer; geçici kimlik gerçeğe dönünce seçim izler.
  useEffect(() => {
    if (!selectedId || index.byId.has(selectedId)) return
    const real = tree.resolveId?.(selectedId)
    setSelectedId(real && index.byId.has(real) ? real : null)
  }, [selectedId, index, tree])

  // Seçim kalkınca panel de kapanır (sonraki seçim paneli kendiliğinden açmasın).
  useEffect(() => {
    if (!selectedId) setPanelOpen(false)
  }, [selectedId])

  const expand = useCallback((ids) => {
    for (const id of ids) if (id) opening.current.keep.add(id)
    setBranches((prev) => {
      const missing = ids.filter((id) => id && (!prev.open.has(id) || prev.auto.has(id)))
      if (!missing.length) return prev
      const auto = new Set(prev.auto)
      for (const id of missing) auto.delete(id)
      return { open: new Set([...prev.open, ...missing]), auto }
    })
  }, [])
  const onToggle = useCallback(
    (id, force) => {
      opening.current.keep.add(id)
      setBranches((prev) => {
        const shown = prev.open.has(id) && !(treeView && prev.auto.has(id))
        const want = force === undefined ? !shown : Boolean(force)
        if (want === shown) return prev
        const open = new Set(prev.open)
        const auto = new Set(prev.auto)
        auto.delete(id)
        if (want) open.add(id)
        else open.delete(id)
        return { open, auto }
      })
    },
    [treeView],
  )
  const onAutoClose = useCallback((auto) => setBranches((prev) => ({ ...prev, auto })), [])
  // Dışarıdan (arama, panel, yol, bağ) seçilen kalemin kapalı ataları açılır; görünüm kaydırması
  // tuvalde / listede kalem çizilince yapılır.
  const revealedFor = useRef(null)
  useEffect(() => {
    if (!selectedId || revealedFor.current === selectedId) {
      revealedFor.current = selectedId
      return
    }
    revealedFor.current = selectedId
    const anc = ancestorIds(index, selectedId)
    if (anc.some((a) => !treeExpanded.has(a))) expand(anc)
  }, [selectedId, index, treeExpanded, expand])

  const setAll = (open) => {
    opening.current.done = true
    setBranches({ open, auto: new Set() })
  }
  const expandAll = () => {
    canvasApi.current?.ungroupAll?.()
    setAll(defaultExpanded(index, Infinity))
  }
  const collapseAll = () => setAll(new Set())

  // Paylaşılan ağaç: ekleme / taşıma hedef dalı açar, yeni kalemi seçer (panel, liste, pencere
  // aynı nesneyi kullanır).
  const view3 = useMemo(
    () => ({
      ...tree,
      create: async (body, opts) => {
        if (body?.parentId) expand([body.parentId, ...ancestorIds(index, body.parentId)])
        const item = await tree.create(body, opts)
        if (item?.id) {
          setMainOnly(false)
          setSelectedId(item.id)
        }
        return item
      },
      openMove: (itemId) => setDialog({ kind: 'move', itemId }),
      move: (id, to) => {
        if (to?.parentId) expand([to.parentId, ...ancestorIds(index, to.parentId)])
        return tree.move(id, to)
      },
    }),
    [tree, index, expand],
  )

  // Moves, validation and editing still use the complete tree, including hidden siblings.
  const partTree = useMemo(
    () =>
      parts === index
        ? view3
        : { ...view3, index: parts, byId: parts.byId, childrenOf: (id) => childrenOf(parts, id) },
    [view3, parts, index],
  )

  const requestFocus = useCallback(
    (id) => setFocusTarget((f) => ({ id, nonce: (f?.nonce || 0) + 1 })),
    [],
  )

  // Derin bağ `?item=<id>`: kalemi seçer, atalarını açar, paneli açar (bir kez; sonra adresten kalkar).
  const deepLinked = useRef(null)
  const wanted = params.get('item')
  useEffect(() => {
    if (!ready || !treeReturn) return
    const previous = returning.current
    returning.current = null
    // Explicit links take precedence. Only restore a still-visible item in the fresh tree.
    if (!wanted && previous && index.byId.has(previous.id)) {
      setSelectedId(previous.id)
      setPanelOpen(previous.panel)
      return
    }
    treeReturn.selection = visibleSelection ? { id: visibleSelection, panel: panelOpen } : null
  }, [ready, wanted, treeReturn, index, visibleSelection, panelOpen])
  useEffect(() => {
    if (!ready || !wanted || deepLinked.current === wanted) return
    deepLinked.current = wanted
    if (index.byId.has(wanted)) {
      if (!parts.byId.has(wanted)) setMainOnly(false)
      expand(ancestorIds(index, wanted))
      setSelectedId(wanted)
      setPanelOpen(true)
      setDrawerOpen(false)
      requestFocus(wanted)
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('item')
        return next
      },
      { replace: true },
    )
  }, [ready, wanted, index, parts, expand, setParams, requestFocus])

  // Arama (gecikmeli): eşleşenlerin ataları açılır, görünüm ilk eşleşmeye kayar.
  useEffect(() => {
    const timer = setTimeout(() => {
      const q = query.trim()
      setSearch((s) => (s.q === q ? s : { q, nonce: s.nonce + 1 }))
      setActiveMatch(-1)
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])
  const matchList = useMemo(() => (search.q ? matchIds(parts, search.q) : []), [parts, search.q])
  const matches = useMemo(() => (search.q ? new Set(matchList) : null), [search.q, matchList])
  // Enter / Shift+Enter: eşleşmeler arasında dolaşır, eşleşen kart / satıra odaklanır ve seçer.
  const goMatch = (dir) => {
    const q = query.trim()
    if (!q) return
    const fresh = q === search.q
    const list = fresh ? matchList : matchIds(parts, q)
    if (!list.length) return
    if (!fresh) setSearch((s) => ({ q, nonce: s.nonce + 1 }))
    const n = list.length
    const base = fresh ? activeMatch : -1
    const next = base < 0 ? (dir > 0 ? 0 : n - 1) : (base + dir + n) % n
    setActiveMatch(next)
    setSelectedId(list[next])
    requestFocus(list[next])
  }
  // Yalnız yeni aramada (nonce) açılır; kullanıcı sonra dalı kapatabilir.
  const openedFor = useRef(0)
  useEffect(() => {
    if (openedFor.current === search.nonce) return
    openedFor.current = search.nonce
    if (!search.q || !matchList.length) return
    const anc = new Set()
    for (const id of matchList.slice(0, 500)) for (const a of ancestorIds(index, id)) anc.add(a)
    expand([...anc])
  }, [search, matchList, index, expand])

  // --- Seçim / panel ------------------------------------------------------------------------------
  const select = useCallback((id) => setSelectedId(id || null), [])
  // Çekmece ve panel aynı anda açık olmaz: biri açılınca öbürü kapanır.
  const openPanel = useCallback((id) => {
    if (id) setSelectedId(id)
    setPanelOpen(true)
    setDrawerOpen(false)
  }, [])
  const selectFromList = useCallback(
    (id) => {
      setSelectedId(id || null)
      // Çekmece açıkken satır seçmek yalnız seçer (bağlamak için); aksi halde panel açılır.
      if (id && !drawerOpen) setPanelOpen(true)
    },
    [drawerOpen],
  )
  // Ağacın boş yerine basınca parça ayrıntısı kapanır; seçim ve çekmece yerinde kalır.
  const closePanel = useCallback(() => setPanelOpen(false), [])
  const onListBlank = (e) => {
    const at = e.target
    if (!panelOpen || !e.currentTarget.contains(at)) return
    if (
      at === e.currentTarget ||
      (at.closest('.ptp-list') && !at.closest('[role="treeitem"], button'))
    )
      closePanel()
  }
  const docHref = useCallback((docId) => specDocumentPath(projectId, docId), [projectId])
  const openDoc = useCallback(
    (docId) => navigate(specDocumentPath(projectId, docId)),
    [navigate, projectId],
  )

  const addChild = useCallback(
    (parentId) => setDialog({ kind: 'item', mode: 'create', parentId }),
    [],
  )
  const editItem = useCallback((id) => setDialog({ kind: 'item', mode: 'edit', itemId: id }), [])
  // Silinecek kalemden sonra odak ve seçim: üstü, yoksa sonraki / önceki kardeşi.
  const askDelete = useCallback(
    (id) => {
      const parent = parentIdOf(index, id)
      const sibs = childrenOf(parts, parent)
      const at = sibs.findIndex((x) => x.id === id)
      const next = parent ?? sibs[at + 1]?.id ?? sibs[at - 1]?.id ?? null
      setDialog({ kind: 'delete', itemId: id, next })
    },
    [index, parts],
  )
  const afterDelete = useCallback(
    (next) => {
      if (next) {
        setSelectedId(next)
        requestFocus(next)
      } else setSelectedId(null)
    },
    [requestFocus],
  )
  const toggleDrawer = useCallback(() => {
    setDrawerOpen((o) => {
      if (!o) setPanelOpen(false)
      return !o
    })
  }, [])
  const linkDocs = useCallback((id) => {
    if (id) setSelectedId(id)
    setDrawerOpen(true)
    setPanelOpen(false)
  }, [])
  const linkReqs = useCallback((id) => setDialog({ kind: 'reqs', itemId: id }), [])
  const closeDialog = useCallback(() => setDialog(null), [])

  // --- Tam ekran (belge haritasıyla aynı: API varsa sayfa, yoksa yalnız çerçeve) -------------
  const fullRef = useRef(full)
  fullRef.current = full
  const toggleFull = useCallback(() => {
    if (fullRef.current) {
      if (apiFull.current && document.fullscreenElement)
        document.exitFullscreen?.()?.catch?.(() => {})
      apiFull.current = false
      setFull(false)
      return
    }
    setFull(true)
    const req = document.documentElement?.requestFullscreen?.()
    if (req && typeof req.then === 'function')
      req.then(
        () => {
          apiFull.current = true
        },
        () => {
          apiFull.current = false
        },
      )
  }, [])
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && apiFull.current) {
        apiFull.current = false
        setFull(false)
      }
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  useEffect(() => {
    if (!full) return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || apiFull.current) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      toggleFull()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [full, toggleFull])
  useEffect(
    () => () => {
      if (apiFull.current && document.fullscreenElement)
        document.exitFullscreen?.()?.catch?.(() => {})
    },
    [],
  )

  // --- Sayfa kısayolları: Ctrl+F ara, F tam ekran, Ctrl+Z / Ctrl+Y geri al / yinele ---------------
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented) return
      const inFrame = frameRef.current?.contains(document.activeElement)
      const free = inFrame || document.activeElement === document.body
      if (!free || document.querySelector('[role="dialog"][aria-modal="true"]')) return
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (mod && !e.altKey && key === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      if (isTypingTarget(e.target)) return
      if (mod && !e.altKey && (key === 'z' || key === 'y')) {
        e.preventDefault()
        if (key === 'y' || e.shiftKey) quiet(tree.redo())
        else quiet(tree.undo())
        return
      }
      if (!mod && !e.altKey && key === 'f' && !e.shiftKey) {
        e.preventDefault()
        toggleFull()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [tree, toggleFull])

  const doExport = async (kind) => {
    const layout = canvasApi.current?.exportLayout?.()
    if (!layout) return
    try {
      await exportTree(kind, {
        layout,
        byId: tree.byId,
        levelName: tree.levelName,
        docCount: (id) => (tree.docIdsOf(id) || []).length,
        colors: readTreeColors(frameRef.current, glass),
        levels: readLevelColors(frameRef.current),
        project: projectName,
      })
    } catch {
      emitNotice('pt.export.failed', 'error')
    }
  }

  const canOpenCms = ready && tree.canEdit && !full
  const adjacent = (dir) =>
    visibleSelection ? keyboardMove(tree, visibleSelection, dir, partTree) : null
  // Seyrek işler menüdedir; kart seçilince başlık satırı değişmez.
  const moveItems =
    tree.canArrange && ready && visibleSelection
      ? [
          ...['up', 'down'].map((dir) => {
            const target = adjacent(dir)
            const [tr, en] = dir === 'up' ? ['Yukarı taşı', 'Move up'] : ['Aşağı taşı', 'Move down']
            return {
              key: 'move-' + dir,
              testId: 'pt-move-' + dir,
              label: lang === 'en' ? en : tr,
              disabled: !target?.valid,
              separatorBefore: dir === 'up',
              onSelect: () =>
                quiet(
                  view3.move(visibleSelection, {
                    parentId: target.parentId,
                    index: target.index,
                  }),
                ),
            }
          }),
          {
            key: 'move',
            testId: 'pt-move',
            label: lang === 'en' ? 'Move' : 'Taşı',
            onSelect: () => view3.openMove(visibleSelection),
          },
        ]
      : []
  const moreItems = [
    {
      key: 'expandAll',
      label: t('pt.tb.expandAll'),
      onSelect: expandAll,
      disabled: !ready || empty,
    },
    {
      key: 'collapseAll',
      label: t('pt.tb.collapseAll'),
      onSelect: collapseAll,
      disabled: !ready || empty,
    },
    ...moveItems,
    {
      key: 'deleted',
      testId: 'pt-deleted',
      label: lang === 'en' ? 'Deleted parts' : 'Silinen parçalar',
      onSelect: () => setDialog({ kind: 'deleted' }),
      hidden: !(tree.canArrange && ready),
      separatorBefore: true,
    },
    {
      key: 'levels',
      label: t('pt.tb.levels'),
      onSelect: () => setDialog({ kind: 'levels' }),
      hidden: !tree.canManageLevels,
      separatorBefore: true,
    },
    {
      key: 'full',
      label: full ? t('pt.tb.fullExit') : t('pt.tb.full'),
      shortcut: 'F',
      onSelect: toggleFull,
    },
    {
      key: 'png',
      label: t('pt.tb.exportPng'),
      onSelect: () => doExport('png'),
      hidden: !treeView || empty,
      separatorBefore: true,
    },
    {
      key: 'svg',
      label: t('pt.tb.exportSvg'),
      onSelect: () => doExport('svg'),
      hidden: !treeView || empty,
    },
  ]
  const partCommands = {
    onOpen: openPanel,
    onExplode: (itemId) => {
      select(itemId)
      setDialog({ kind: 'explode', itemId })
    },
    onAddChild: addChild,
    onEdit: editItem,
    onRequestDelete: askDelete,
    onRequestLinkDocs: linkDocs,
    onRequestLinkReqs: linkReqs,
    onLevels: tree.canManageLevels ? () => setDialog({ kind: 'levels' }) : undefined,
    onCms: canOpenCms
      ? (id) => {
          select(id)
          setCmsOpen(true)
        }
      : undefined,
  }
  const selectedItem = parts.byId.get(selectedId)
  const count = matchList.length
  const filterable = ready && !empty
  const partCopy = partFilterCopy(
    lang,
    mainOnly,
    parts.order.length,
    index.order.length - parts.order.length,
  )
  const filterProps = {
    'data-testid': 'pt-part-filter',
    'data-mode': mainOnly ? 'main' : 'all',
    'data-toolbar-keep': '',
    'aria-describedby': `${partHelpId} ${partCountId}`,
    'aria-description': partCopy.help,
    onClick: () => {
      setMainOnly((current) => !current)
      setActiveMatch(-1)
      setFocusTarget(null)
      if (search.q) setSearch((s) => ({ ...s, nonce: s.nonce + 1 }))
    },
  }

  let body
  if (tree.status === 'error') {
    body = (
      <div className="pt-ground flex flex-1 items-center justify-center p-6">
        <LoadError
          error={tree.error}
          onRetry={tree.reload}
          title={t('pt.loadError')}
          testId="pt-load-error"
        />
      </div>
    )
  } else if (tree.status === 'loading' || (ready && !empty && seededProject !== projectId)) {
    // Sığdır ilk ölçüyü yalnızca başlangıç dalları açıldıktan sonra alsın.
    body = <TreeSkeleton label={t('pt.loading')} />
  } else if (empty) {
    body = <EmptyTree t={t} canEdit={tree.canEdit} onAdd={() => addChild(null)} />
  } else if (!parts.order.length) {
    body = (
      <div className="grid h-full place-items-center p-4 text-sm text-ui-text-2">
        {lang === 'en' ? 'No main units to display.' : 'Gösterilecek ana birim yok.'}
      </div>
    )
  } else if (treeView) {
    body = (
      <ProductTreeCanvas
        key={projectId}
        introRef={treeIntroDone}
        tree={view3}
        partTree={partTree}
        opening={opening}
        onAutoClose={onAutoClose}
        expanded={treeExpanded}
        exportExpanded={expanded}
        onToggle={onToggle}
        selectedId={visibleSelection}
        onBlank={closePanel}
        onSelect={select}
        {...partCommands}
        matches={matches}
        matchNonce={search.nonce}
        firstMatchId={matchList[0] || null}
        docHref={docHref}
        onOpenDoc={openDoc}
        focusTarget={focusTarget}
        apiRef={canvasApi}
        label={t('pt.treeLabel')}
      />
    )
  } else {
    body = (
      <ProductTreeList
        tree={view3}
        partTree={partTree}
        selectedId={visibleSelection}
        onSelect={selectFromList}
        partCommands={partCommands}
        expandedIds={expanded}
        onToggle={onToggle}
        searchMatches={matches}
        docHref={docHref}
        onOpenDoc={openDoc}
        focusTarget={focusTarget}
      />
    )
  }

  const found = count
    ? t('pt.search.pos', { i: Math.min(count, Math.max(0, activeMatch) + 1), n: count })
    : t('pt.search.none')

  return (
    <div
      ref={frameRef}
      className={`flex flex-col overflow-hidden rounded-xl border border-ui-line bg-ui-surface ${
        full ? 'pt-full h-full' : 'h-full min-h-[320px]'
      }`}
      data-testid="pt-page"
    >
      <header className="gx-page-bar border-b border-ui-line">
        <HeadingHelp title={t('pt.nav')} help={t('pt.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('pt.nav')}</h1>
          {filterable && (
            <output
              id={partCountId}
              data-testid="pt-part-count"
              className="ml-1.5 whitespace-nowrap text-[13px] tabular-nums text-ui-text-2 max-xl:sr-only"
              aria-live="polite"
              aria-atomic="true"
            >
              {partCopy.count}
            </output>
          )}
        </HeadingHelp>
        <Tabs
          variant="segment"
          idPrefix="pt-view"
          ariaLabel={t('pt.view.label')}
          tabs={[
            { key: 'tree', label: t('pt.view.tree'), icon: VIEW_ICONS.tree },
            { key: 'list', label: t('pt.view.list'), icon: VIEW_ICONS.list },
          ]}
          value={treeView ? 'tree' : 'list'}
          onChange={(v) => setView(v)}
          testIdPrefix="pt-view"
        />
        {filterable && (
          <span id={partHelpId} className="sr-only">
            {partCopy.help}
          </span>
        )}
        <div className="pt-find gx-group relative min-w-36 max-w-64 flex-1 basis-36">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ui-text-3">
            <IconSearch size={14} />
          </span>
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault()
                e.stopPropagation()
                setQuery('')
              } else if (e.key === 'Enter') {
                e.preventDefault()
                goMatch(e.shiftKey ? -1 : 1)
              }
            }}
            data-ot-arama=""
            placeholder={t('pt.search.placeholder')}
            aria-label={t('pt.search.label')}
            data-testid="pt-search"
            className={`ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface pl-8 text-[13px] text-ui-text placeholder:text-ui-text-3 pr-3`}
            style={search.q ? { paddingRight: `calc(${found.length}ch + 1.25rem)` } : undefined}
          />
          {search.q && (
            <span
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs tabular-nums text-ui-text-3"
              aria-live="polite"
              data-testid="pt-search-count"
            >
              {found}
            </span>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <ToolbarActions
            menu={
              <Menu
                label={t('pt.tb.more')}
                trigger={<IconMore size={16} />}
                items={moreItems}
                buttonProps={{ 'data-testid': 'pt-more' }}
              />
            }
          >
            {tree.canEdit && (
              <>
                <IconButton
                  label={`${t('pt.tb.undo')} · ${undoScope}`}
                  aria-label={t('pt.tb.undo')}
                  aria-description={undoScope}
                  shortcut="Ctrl+Z"
                  disabled={!tree.canUndo}
                  onClick={() => quiet(tree.undo())}
                  data-toolbar-keep="icon"
                  data-testid="pt-undo"
                >
                  <Glyph d={UNDO} />
                </IconButton>
                <IconButton
                  label={t('pt.tb.redo')}
                  shortcut="Ctrl+Y"
                  disabled={!tree.canRedo}
                  onClick={() => quiet(tree.redo())}
                  data-toolbar-keep="icon"
                  data-testid="pt-redo"
                >
                  <Glyph d={REDO} />
                </IconButton>
                <Button
                  variant="soft"
                  onClick={() => addChild(null)}
                  disabled={!ready}
                  data-toolbar-keep=""
                  data-testid="pt-add-root"
                  data-icon-only=""
                >
                  <BAR_ICONS.addProduct size={14} />
                  {t('pt.addRoot')}
                </Button>
              </>
            )}
            {filterable &&
              (glyphs ? (
                <IconButton label={partCopy.label} className="relative" {...filterProps}>
                  <OutcomeIcon an="suzgec" state={Boolean(mainOnly)} className="ot-an--noktasiz" />
                  {mainOnly && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-ui-accent ring-2 ring-ui-surface"
                    />
                  )}
                </IconButton>
              ) : (
                <Button
                  variant={mainOnly ? 'soft' : 'secondary'}
                  className="min-w-28"
                  title={partCopy.help}
                  {...filterProps}
                >
                  <OutcomeIcon an="suzgec" state={Boolean(mainOnly)} size={14} />
                  {partCopy.label}
                </Button>
              ))}
            <Button
              variant={drawerOpen ? 'soft' : glyphs ? 'ghost' : 'secondary'}
              aria-pressed={drawerOpen}
              data-toolbar-keep=""
              onClick={toggleDrawer}
              disabled={!ready}
              data-testid="pt-docs-toggle"
              data-icon-only=""
            >
              <BAR_ICONS.panel size={14} />
              {t('pt.tb.documents')}
            </Button>
            {canOpenCms && (
              <Button
                variant="ghost"
                aria-expanded={cmsOpen}
                title={t('cms.bom')}
                onClick={() => setCmsOpen((v) => !v)}
              >
                CMS
                {cmsAlerts > 0 && (
                  <span
                    className="ml-1 rounded bg-ui-warn-bg px-1 text-xs font-semibold text-ui-warn"
                    data-testid="cms-bom-alert-badge"
                  >
                    {t('cms.bomAlertBadge', { n: cmsAlerts })}
                  </span>
                )}{' '}
                <Mark>{cmsOpen ? '▴' : '▾'}</Mark>
              </Button>
            )}
          </ToolbarActions>
        </div>
      </header>

      {canOpenCms && cmsOpen && (
        <div className="max-h-[60%] shrink-0 overflow-y-auto border-b border-ui-line px-3 py-2">
          {cmsState === 'ready' ? (
            <CmsBomImport
              key={projectId}
              projectId={projectId}
              onImported={() => {
                tree.reload?.()
                loadCmsAlerts()
              }}
              onAlertsChange={setCmsAlerts}
            />
          ) : (
            <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-ui-text">
              {cmsState === 'loading'
                ? lang === 'tr'
                  ? 'CMS bağlantısı kontrol ediliyor…'
                  : 'Checking CMS connection…'
                : cmsState === 'clearance'
                  ? lang === 'tr'
                    ? 'CMS ağacını görüntülemek için erişim düzeyiniz yetersiz.'
                    : 'Your clearance does not permit viewing this CMS tree.'
                  : cmsState === 'error'
                    ? lang === 'tr'
                      ? 'CMS bağlantı durumu alınamadı.'
                      : 'Unable to check the CMS connection.'
                    : lang === 'tr'
                      ? 'Bu kurulumda CMS hizmeti etkin değil. İT bağlantıyı açtığında buradan CMS projesini ve aktarılacak parçaları seçebilirsiniz.'
                      : 'CMS is not enabled on this installation. Once connected, choose a CMS project and the parts to import here.'}
              {cmsState !== 'loading' && (
                <Button size="sm" variant="ghost" onClick={() => setCmsRetry((n) => n + 1)}>
                  {t('cms.reloadSettings')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1" data-pt-frame="">
        <div className="relative min-h-0 min-w-0 flex-1" onClick={onListBlank}>
          {body}
          {ready && (
            <DocumentDrawer
              tree={view3}
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              selectedId={visibleSelection}
            />
          )}
        </div>
        {ready && panelOpen && selectedItem && (
          <div
            className="pt-side ui-glass-float flex w-[22rem] max-w-[45%] shrink-0 flex-col border-l border-ui-line bg-ui-surface"
            data-testid="pt-panel-dock"
          >
            <ProductTreePanel
              tree={partTree}
              selectedId={selectedId}
              onSelect={(id) => setSelectedId(id)}
              onClose={() => {
                setPanelOpen(false)
                canvasApi.current?.focus?.()
              }}
              onRequestDelete={askDelete}
              onRequestLinkDocs={linkDocs}
              onRequestLinkRequirements={linkReqs}
            />
          </div>
        )}
      </div>

      {ready && dialog?.kind === 'explode' && selectedItem?.id === dialog.itemId && (
        <ExplodedBranch
          tree={partTree}
          item={selectedItem}
          onClose={closeDialog}
          onOpen={(id) => {
            closeDialog()
            openPanel(id)
            requestFocus(id)
          }}
        />
      )}
      {tree.canArrange && ['move', 'deleted'].includes(dialog?.kind) && (
        <BranchDialog
          key={projectId}
          tree={view3}
          projectId={projectId}
          itemId={dialog.itemId}
          onClose={closeDialog}
          onDone={(id, parent) => {
            setMainOnly(false)
            setQuery('')
            if (parent) expand([parent, ...ancestorIds(index, parent)])
            canvasApi.current?.ungroupAll?.()
            setSelectedId(id)
            requestFocus(id)
            closeDialog()
          }}
        />
      )}
      {dialog?.kind === 'item' && (
        <ProductItemDialog
          tree={view3}
          open
          mode={dialog.mode}
          parentId={dialog.parentId ?? null}
          itemId={dialog.itemId ?? null}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteItemDialog
          tree={view3}
          open
          itemId={dialog.itemId}
          onClose={closeDialog}
          onDeleted={() => afterDelete(dialog.next)}
        />
      )}
      {dialog?.kind === 'levels' && <LevelNamesDialog tree={view3} open onClose={closeDialog} />}
      {dialog?.kind === 'reqs' && (
        <LinkRequirementsDialog
          open
          item={index.byId.get(dialog.itemId)}
          onClose={closeDialog}
          onSaved={() => quiet(tree.reload())}
        />
      )}
    </div>
  )
}

/** Yüklenirken: ağacın silueti, kartlarla aynı ölçü ve aralıkta. */
function TreeSkeleton({ label }) {
  const card = 'h-20 w-56 shrink-0 rounded-xl'
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="gx-wait pt-ground flex h-full flex-col items-center justify-center gap-12 overflow-hidden"
      data-testid="pt-skeleton"
    >
      <Skeleton className={card} />
      <div className="flex justify-center gap-8">
        <Skeleton className={card} />
        <Skeleton className={`${card} max-md:hidden`} />
        <Skeleton className={`${card} max-xl:hidden`} />
        <Skeleton className={`${card} max-xl:hidden`} />
      </div>
    </div>
  )
}

/** Boş ağaç: tek satır ve tek düğme. */
function EmptyTree({ t, canEdit, onAdd }) {
  return (
    <div className="pt-ground flex h-full items-center justify-center p-6" data-testid="pt-empty">
      <EmptyState
        title={canEdit ? t('pt.empty.title') : t('pt.empty.readOnly')}
        action={
          canEdit ? (
            <Button variant="primary" onClick={onAdd} data-testid="pt-empty-add">
              <IconPlus size={14} />
              {t('pt.addRoot')}
            </Button>
          ) : null
        }
      />
    </div>
  )
}
