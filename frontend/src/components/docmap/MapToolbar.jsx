// ============================================================================
//  MapToolbar.jsx — Haritanın tek küçük yüzen araç kümesi. Birincil: "Yeni belge". Simgeler:
//  geri al, yinele (sessiz; yapılacak adım yoksa kapalı), bul, süz (etkinse nokta), bağ listesi
//  ve "…" menüsü (çerçeve çiz, otomatik düzenle, dışa aktar, tam ekran, kısayollar).
//  Yakınlaştırma ve sığdırma MapZoom.jsx içindedir; telefonda (`zoom`) köşe kartlara kalsın diye
//  "Tümünü Göster" bu kümeye, öbürleri menüye gelir. `pageMenu`: sayfanın seyrek işleri.
//  Yetkisi olmayan eylem hiç çizilmez.
// ============================================================================
import { useThemeTraits } from '../../utils/themeTraits.js'
import { TOOL_ICONS } from '../common/actionIcons.js'
import { Button, IconButton, Menu, ToolbarActions } from '../ui/index.js'
import { IconFit, IconMinus, IconMore, IconPlus, IconQuestion } from '../common/Icons.jsx'
import { MAX_ZOOM, MIN_ZOOM } from './engine/index.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'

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
const IconUndo = () => (
  <svg {...svg} data-move="left left">
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 010 12h-3" />
  </svg>
)
const IconRedo = () => (
  <svg {...svg} data-move="right right">
    <path d="M15 14l5-5-5-5" />
    <path d="M20 9H10a6 6 0 000 12h3" />
  </svg>
)
const Sep = (props) => <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-ui-line" {...props} />

export default function MapToolbar({
  embedded = false,
  t,
  onNew,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onFilter,
  filterOn = false,
  filterOpen = false,
  onLinks,
  linksOpen = false,
  onArrange,
  onDrawFrame,
  onExportOptions,
  onFull,
  full = false,
  onHelp,
  onRestoreSteps,
  zoom = null,
  pageMenu = null,
}) {
  const { glyphs } = useThemeTraits()
  const items = [
    zoom && {
      key: 'zoomIn',
      label: t('dmap.toolbar.zoomIn'),
      icon: <IconPlus size={15} />,
      disabled: zoom.scale >= MAX_ZOOM,
      onSelect: zoom.onIn,
      testId: 'dm-zoom-in',
    },
    zoom && {
      key: 'zoomOut',
      label: t('dmap.toolbar.zoomOut'),
      icon: <IconMinus size={15} />,
      disabled: zoom.scale <= MIN_ZOOM,
      onSelect: zoom.onOut,
      testId: 'dm-zoom-out',
    },
    onDrawFrame && {
      key: 'drawFrame',
      label: t('dmap.menu.addFrame'),
      onSelect: onDrawFrame,
      separatorBefore: Boolean(zoom),
      testId: 'dm-draw-frame',
    },
    onArrange && {
      key: 'arr',
      label: t('dmap.toolbar.arrange'),
      onSelect: onArrange,
      testId: 'dm-arrange',
    },
    {
      key: 'export-options',
      label: t('mapEx.title'),
      onSelect: onExportOptions,
      testId: 'dm-export-options',
      separatorBefore: true,
    },
    {
      key: 'full',
      label: t(full ? 'dmap.toolbar.fullExit' : 'dmap.toolbar.full'),
      onSelect: onFull,
      shortcut: 'F',
      testId: 'dm-full',
    },
    onRestoreSteps && {
      key: 'restoreSteps',
      label: t('gs.restore'),
      onSelect: () => {
        if (full) onFull()
        onRestoreSteps()
      },
      testId: 'dm-restore-steps',
    },
    {
      key: 'help',
      label: t('dmap.toolbar.help'),
      icon: <IconQuestion size={15} />,
      onSelect: onHelp,
      shortcut: '?',
      testId: 'dm-help',
    },
    ...(pageMenu?.items || []),
  ].filter(Boolean)
  const filterDot = filterOn && (
    <span
      aria-hidden="true"
      data-testid="dm-filter-dot"
      className="pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full bg-ui-accent ring-2 ring-ui-surface"
    />
  )
  const filterButton = (
    <IconButton
      label={t(filterOn ? 'dmap.toolbar.filterOn' : 'dmap.toolbar.filter')}
      onClick={onFilter}
      aria-expanded={filterOpen}
      aria-haspopup="dialog"
      data-testid="dm-filter-btn"
      data-toolbar-keep="icon"
      className={glyphs ? 'relative' : ''}
    >
      <OutcomeIcon
        an="suzgec"
        state={Boolean(filterOn)}
        className={glyphs ? 'ot-an--noktasiz' : ''}
      />
      {glyphs && filterDot}
    </IconButton>
  )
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
      <ToolbarActions
        menu={
          <Menu
            label={t('dmap.toolbar.more')}
            trigger={<IconMore size={16} />}
            items={items}
            header={pageMenu?.header}
            buttonProps={{ 'data-testid': 'dm-more' }}
          />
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
              data-toolbar-keep="icon"
              data-testid="dm-undo"
            >
              <IconUndo />
            </IconButton>
            <IconButton
              label={t('dmap.toolbar.redo')}
              shortcut="Ctrl+Y"
              onClick={onRedo}
              disabled={!canRedo}
              data-toolbar-keep="icon"
              data-testid="dm-redo"
            >
              <IconRedo />
            </IconButton>
            <Sep data-toolbar-separator="" />
          </>
        )}
        {glyphs ? (
          filterButton
        ) : (
          <span className="relative inline-flex">
            {filterButton}
            {filterDot}
          </span>
        )}
        <IconButton
          label={t('dmap.toolbar.links')}
          onClick={onLinks}
          aria-pressed={linksOpen}
          data-toolbar-keep="icon"
          data-testid="dm-links-btn"
        >
          <TOOL_ICONS.mapLinks size={16} />
        </IconButton>
        {zoom && (
          <IconButton
            label={t('dmap.toolbar.fit')}
            onClick={zoom.onFit}
            data-toolbar-keep="icon"
            data-testid="dm-fit"
          >
            <IconFit size={16} />
          </IconButton>
        )}
      </ToolbarActions>
    </div>
  )
}
