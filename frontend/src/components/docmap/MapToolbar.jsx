// ============================================================================
//  MapToolbar.jsx — Haritanın tek küçük yüzen araç kümesi. Birincil: "Yeni belge". Simgeler:
//  geri al, yinele (sessiz; yapılacak adım yoksa kapalı), bul, süz (etkinse nokta), bağ listesi,
//  sığdır ve "…" menüsü (yakınlaştır / uzaklaştır, otomatik düzenle, dışa aktar SVG / PNG,
//  tam ekran, kısayollar). Yetkisi olmayan eylem hiç çizilmez (salt okur yalnız gezinir).
// ============================================================================
import { Button, IconButton, Menu } from '../ui/index.js'
import { IconFilter, IconMore, IconPanelRight, IconPlus, IconSearch } from '../common/Icons.jsx'

const svg = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
}
const IconFit = () => (
  <svg {...svg}>
    <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
  </svg>
)
const IconUndo = () => (
  <svg {...svg}>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 010 12h-3" />
  </svg>
)
const IconRedo = () => (
  <svg {...svg}>
    <path d="M15 14l5-5-5-5" />
    <path d="M20 9H10a6 6 0 000 12h3" />
  </svg>
)
const Sep = () => <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-ui-line" />

export default function MapToolbar({
  embedded = false,
  t,
  onNew,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onSearch,
  searchOpen = false,
  onFilter,
  filterOn = false,
  filterOpen = false,
  onLinks,
  linksOpen = false,
  onFit,
  onZoomIn,
  onZoomOut,
  onArrange,
  onDrawFrame,
  onExport,
  onExportOptions,
  onFull,
  full = false,
  onHelp,
}) {
  const items = [
    { key: 'zin', label: t('dmap.toolbar.zoomIn'), onSelect: onZoomIn, testId: 'dm-zoom-in' },
    { key: 'zout', label: t('dmap.toolbar.zoomOut'), onSelect: onZoomOut, testId: 'dm-zoom-out' },
    onDrawFrame && {
      key: 'drawFrame',
      label: t('dmap.menu.addFrame'),
      onSelect: onDrawFrame,
      testId: 'dm-draw-frame',
    },
    onArrange && {
      key: 'arr',
      label: t('dmap.toolbar.arrange'),
      onSelect: onArrange,
      testId: 'dm-arrange',
      separatorBefore: true,
    },
    {
      key: 'export-options',
      label: t('mapEx.title'),
      onSelect: onExportOptions,
      testId: 'dm-export-options',
      separatorBefore: true,
    },
    {
      key: 'svg',
      label: t('dmap.toolbar.exportSvg'),
      onSelect: () => onExport('svg'),
      testId: 'dm-export-svg',
    },
    {
      key: 'png',
      label: t('dmap.toolbar.exportPng'),
      onSelect: () => onExport('png'),
      testId: 'dm-export-png',
    },
    {
      key: 'full',
      label: t(full ? 'dmap.toolbar.fullExit' : 'dmap.toolbar.full'),
      onSelect: onFull,
      shortcut: 'F',
      testId: 'dm-full',
      separatorBefore: true,
    },
    {
      key: 'help',
      label: t('dmap.toolbar.help'),
      onSelect: onHelp,
      shortcut: '?',
      testId: 'dm-help',
    },
  ].filter(Boolean)
  return (
    <div
      role="group"
      aria-label={t('dmap.toolbar.label')}
      data-dm-overlay=""
      onPointerDown={(e) => e.stopPropagation()}
      className={
        embedded
          ? 'flex max-w-full flex-wrap items-center justify-end gap-0.5'
          : 'absolute right-3 top-3 z-20 flex items-center gap-0.5 rounded-xl border border-ui-line bg-ui-surface p-1 shadow-e2'
      }
    >
      {onNew && (
        <Button
          variant="primary"
          size={embedded ? 'sm' : 'md'}
          className="mr-1"
          onClick={onNew}
          data-testid="new-document"
        >
          <IconPlus size={14} /> {t('dmap.newDoc')}
        </Button>
      )}
      {onUndo && (
        <>
          <IconButton
            label={t('dmap.toolbar.undo')}
            shortcut="Ctrl+Z"
            onClick={onUndo}
            disabled={!canUndo}
            data-testid="dm-undo"
          >
            <IconUndo />
          </IconButton>
          <IconButton
            label={t('dmap.toolbar.redo')}
            shortcut="Ctrl+Y"
            onClick={onRedo}
            disabled={!canRedo}
            data-testid="dm-redo"
          >
            <IconRedo />
          </IconButton>
          <Sep />
        </>
      )}
      <IconButton
        label={t('dmap.toolbar.search')}
        shortcut="Ctrl+F"
        onClick={onSearch}
        aria-pressed={searchOpen}
        data-testid="dm-search-btn"
      >
        <IconSearch size={16} />
      </IconButton>
      <span className="relative inline-flex">
        <IconButton
          label={t(filterOn ? 'dmap.toolbar.filterOn' : 'dmap.toolbar.filter')}
          onClick={onFilter}
          aria-expanded={filterOpen}
          aria-haspopup="dialog"
          data-testid="dm-filter-btn"
        >
          <IconFilter size={16} />
        </IconButton>
        {filterOn && (
          <span
            aria-hidden="true"
            data-testid="dm-filter-dot"
            className="pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full bg-ui-accent ring-2 ring-ui-surface"
          />
        )}
      </span>
      <IconButton
        label={t('dmap.toolbar.links')}
        onClick={onLinks}
        aria-pressed={linksOpen}
        data-testid="dm-links-btn"
      >
        <IconPanelRight size={16} />
      </IconButton>
      <Sep />
      <IconButton label={t('dmap.toolbar.fit')} onClick={onFit} data-testid="dm-fit">
        <IconFit />
      </IconButton>
      <Menu
        label={t('dmap.toolbar.more')}
        trigger={<IconMore size={16} />}
        items={items}
        buttonProps={{ 'data-testid': 'dm-more' }}
      />
    </div>
  )
}
