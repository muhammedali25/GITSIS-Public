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
import { IntegrationPreview } from '../../components/integrations/IntegrationPreview.jsx'
import { Button, EmptyState, IconButton, Menu, Skeleton, Tabs } from '../../components/ui/index.js'
import LoadError from '../../components/common/LoadError.jsx'
import {
  IconDoc,
  IconFilter,
  IconMore,
  IconPlus,
  IconSearch,
} from '../../components/common/Icons.jsx'
import { readThemeColors } from '../../components/docmap/exportMap.js'
import { useProjectName } from '../../components/docmap/useProjectName.js'
import { isTypingTarget, usePageShortcuts } from '../../components/shell/shortcuts.js'
import { useUiPref } from '../../utils/uiPrefs.js'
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
import ProductItemDialog from './ProductItemDialog.jsx'
import DeleteItemDialog from './DeleteItemDialog.jsx'
import LevelNamesDialog from './LevelNamesDialog.jsx'
import LinkRequirementsDialog from './LinkRequirementsDialog.jsx'
import { exportTree } from './exportTree.js'
import '../../styles/motion-product-tree.css'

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

function PartFilter({ index, parts, active, onToggle }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const helpId = useId()
  const countId = useId()
  const product = index.roots.length === 1 && index.order.length > 1
  const visible = parts.order.length - Number(product)
  const hidden = index.order.length - parts.order.length
  const label = en ? ['Main Units', 'All Parts'] : ['Ana Birimler', 'Tüm Parçalar']
  const action = en ? (active ? 'Show' : 'Hide') : active ? 'gösterin' : 'gizleyin'
  const help = en
    ? `${action} fasteners and connectors. Counts include parts in collapsed branches.`
    : `Bağlantı elemanlarını ve konektörleri ${action}. Sayılara kapalı dallardaki parçalar dahildir.`
  return (
    <div className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      <Button
        size="sm"
        variant={active ? 'primary' : 'secondary'}
        className="min-h-8 min-w-28"
        data-testid="pt-part-filter"
        data-mode={active ? 'main' : 'all'}
        aria-describedby={`${helpId} ${countId}`}
        title={help}
        onClick={onToggle}
      >
        <IconFilter size={14} />
        {active ? label[1] : label[0]}
      </Button>
      <span id={helpId} className="sr-only">
        {help}
      </span>
      <output
        id={countId}
        data-testid="pt-part-count"
        className="whitespace-nowrap text-xs tabular-nums text-ui-text-2"
        aria-live="polite"
        aria-atomic="true"
      >
        {en ? `${visible} visible · ${hidden} hidden` : `${visible} görünür · ${hidden} gizli`}
      </output>
    </div>
  )
}

export default function ProductTreePage() {
  const { t, lang } = useLang()
  const { projectId } = useApp()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const projectName = useProjectName()
  const tree = useProductTree(projectId)
  usePageShortcuts('productTree')

  const [view, setView] = useUiPref('productTreeView', 'tree')
  const [mainOnly, setMainOnly] = useState(false)
  const [expanded, setExpanded] = useState(() => new Set())
  const [selectedId, setSelectedId] = useState(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [dialog, setDialog] = useState(null) // { kind, ...}
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState({ q: '', nonce: 0 })
  const [activeMatch, setActiveMatch] = useState(-1)
  const [focusTarget, setFocusTarget] = useState(null)
  const [full, setFull] = useState(false)
  const [cmsOpen, setCmsOpen] = useState(false)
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
    setExpanded(defaultExpanded(index, tree.items.length <= CULL_AT ? Infinity : 2))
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
    setExpanded((prev) => {
      let next = null
      for (const id of ids)
        if (id && !prev.has(id)) {
          next = next || new Set(prev)
          next.add(id)
        }
      return next || prev
    })
  }, [])
  const onToggle = useCallback((id, force) => {
    setExpanded((prev) => {
      const open = force === undefined ? !prev.has(id) : Boolean(force)
      if (open === prev.has(id)) return prev
      const next = new Set(prev)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])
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
    if (anc.some((a) => !expanded.has(a))) expand(anc)
  }, [selectedId, index, expanded, expand])

  const expandAll = () => {
    canvasApi.current?.ungroupAll?.()
    setExpanded(defaultExpanded(index, Infinity))
  }
  const collapseAll = () => setExpanded(new Set())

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
      move: (id, to) => {
        if (to?.parentId) expand([to.parentId])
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
    const layout = canvasApi.current?.layout?.()
    if (!layout) return
    try {
      await exportTree(kind, {
        layout,
        byId: tree.byId,
        levelName: tree.levelName,
        docCount: (id) => (tree.docIdsOf(id) || []).length,
        colors: readThemeColors(frameRef.current),
        project: projectName,
      })
    } catch {
      emitNotice('pt.export.failed', 'error')
    }
  }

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
    onCms:
      ready && tree.canEdit && !full
        ? (id) => {
            select(id)
            setCmsOpen(true)
          }
        : undefined,
  }
  const selectedItem = parts.byId.get(selectedId)
  const count = matchList.length

  let body
  if (tree.status === 'error') {
    body = (
      <div className="flex flex-1 items-start justify-center p-6">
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
        expanded={expanded}
        onToggle={onToggle}
        selectedId={visibleSelection}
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

  return (
    <div
      ref={frameRef}
      className={`flex flex-col overflow-hidden rounded-xl border border-ui-line bg-ui-surface ${
        full ? 'pt-full h-full' : 'h-full min-h-[320px]'
      }`}
      data-testid="pt-page"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-ui-line px-2 py-1">
        <HeadingHelp title={t('pt.nav')} help={t('pt.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('pt.nav')}</h1>
        </HeadingHelp>
        <Tabs
          variant="segment"
          idPrefix="pt-view"
          ariaLabel={t('pt.view.label')}
          tabs={[
            { key: 'tree', label: t('pt.view.tree') },
            { key: 'list', label: t('pt.view.list') },
          ]}
          value={treeView ? 'tree' : 'list'}
          onChange={(v) => setView(v)}
          testIdPrefix="pt-view"
        />
        {ready && !empty && (
          <PartFilter
            index={index}
            parts={parts}
            active={mainOnly}
            onToggle={() => {
              setMainOnly((current) => !current)
              setActiveMatch(-1)
              setFocusTarget(null)
              if (search.q) setSearch((s) => ({ ...s, nonce: s.nonce + 1 }))
            }}
          />
        )}
        <div className="relative min-w-36 max-w-56 flex-1 basis-36">
          <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ui-text-3">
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
            placeholder={t('pt.search.placeholder')}
            aria-label={t('pt.search.label')}
            data-testid="pt-search"
            className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface pl-7 pr-14 text-[13px] text-ui-text placeholder:text-ui-text-3"
          />
          {search.q && (
            <span
              className="absolute right-2 top-1/2 -translate-y-1/2 text-xs tabular-nums text-ui-text-3"
              aria-live="polite"
              data-testid="pt-search-count"
            >
              {count
                ? t('pt.search.pos', { i: Math.min(count, Math.max(0, activeMatch) + 1), n: count })
                : t('pt.search.none')}
            </span>
          )}
        </div>
        <div className="flex-1" />
        <div className="flex flex-wrap items-center gap-1">
          {tree.canEdit && (
            <>
              <IconButton
                label={t('pt.tb.undo')}
                shortcut="Ctrl+Z"
                size="sm"
                disabled={!tree.canUndo}
                onClick={() => quiet(tree.undo())}
                data-testid="pt-undo"
              >
                <Glyph d={UNDO} />
              </IconButton>
              <IconButton
                label={t('pt.tb.redo')}
                shortcut="Ctrl+Y"
                size="sm"
                disabled={!tree.canRedo}
                onClick={() => quiet(tree.redo())}
                data-testid="pt-redo"
              >
                <Glyph d={REDO} />
              </IconButton>
            </>
          )}
          <Button
            size="sm"
            variant="secondary"
            aria-pressed={drawerOpen}
            onClick={toggleDrawer}
            disabled={!ready}
            className="ml-1"
            data-testid="pt-docs-toggle"
          >
            <IconDoc size={14} />
            {t('pt.tb.documents')}
          </Button>
          {tree.canEdit && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => addChild(null)}
              disabled={!ready}
              data-testid="pt-add-root"
            >
              <IconPlus size={14} />
              {t('pt.addRoot')}
            </Button>
          )}
          {ready && tree.canEdit && !full && (
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={cmsOpen}
              title={t('cms.bom')}
              onClick={() => setCmsOpen((v) => !v)}
            >
              CMS · Beta {cmsOpen ? '▴' : '▾'}
            </Button>
          )}
          <Menu
            label={t('pt.tb.more')}
            trigger={<IconMore size={16} />}
            items={moreItems}
            buttonProps={{ 'data-testid': 'pt-more' }}
          />
        </div>
      </div>

      {ready && tree.canEdit && !full && cmsOpen && (
        <div className="max-h-[28%] shrink-0 overflow-y-auto border-b border-ui-line px-3 py-2">
          <IntegrationPreview
            title={t('cms.bom')}
            hint={t('cms.bomHint')}
            actions={[t('cms.preview'), t('cms.import')]}
            testId="cms-bom-beta"
          >
            {['projectPick', 'configuration', 'revision', 'branch', 'levels'].map((key) => (
              <select
                key={key}
                disabled
                aria-label={t('cms.' + key)}
                className="h-7 max-w-full cursor-not-allowed rounded-md border border-ui-line bg-ui-surface px-1 text-xs text-ui-text-2"
              >
                <option>{t('cms.' + key)}</option>
              </select>
            ))}
          </IntegrationPreview>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="relative min-h-0 min-w-0 flex-1">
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
            className="flex w-[22rem] max-w-[45%] shrink-0 flex-col border-l border-ui-line bg-ui-surface"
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

/** Yüklenirken: ağacın silueti (bir kök, üç çocuk). */
function TreeSkeleton({ label }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="flex h-full flex-col items-center gap-16 bg-ui-surface-2 pt-12"
      data-testid="pt-skeleton"
    >
      <Skeleton className="h-[88px] w-[224px] rounded-xl" />
      <div className="flex gap-7">
        <Skeleton className="h-[88px] w-[224px] rounded-xl" />
        <Skeleton className="h-[88px] w-[224px] rounded-xl" />
        <Skeleton className="hidden h-[88px] w-[224px] rounded-xl md:block" />
      </div>
    </div>
  )
}

/** Boş ağaç: tek satır ve tek düğme. */
function EmptyTree({ t, canEdit, onAdd }) {
  return (
    <div
      className="flex h-full items-center justify-center bg-ui-surface-2 p-6"
      data-testid="pt-empty"
    >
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
