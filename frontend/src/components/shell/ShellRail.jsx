// ============================================================================
//  ShellRail.jsx — Sol ray: ÜÇ yer (Belgeler · İşlerim · Çıktılar) + altta küçük araçlar
//  (Genel Bakış, Ara, Değişiklik geçmişi, Çöp kutusu, Sözlük, Proje ayarları). Bir uzman modül
//  açıksa dördüncü satır "Uzman ekranlar" gelir. 224 px; daraltılınca 56 px (yalnız simge + ipucu).
//  Dar ekranda (lg altı) menü düğmesiyle açılan çekmece olur.
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import {
  IconChevron,
  IconComponent,
  IconDashboard,
  IconDoc,
  IconDownload,
  IconHistory,
  IconLayers,
  IconList,
  IconMatrix,
  IconReview,
  IconTrash,
  IconFlask,
  IconSettings,
  IconSearch,
} from '../common/Icons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { PAGE_ICONS } from '../common/actionIcons.js'
import { keyCap } from './shortcuts.js'
import { UTILITY_PAGES } from './workspaces.js'

const ICONS = {
  dashboard: IconDashboard,
  doc: IconDoc,
  download: IconDownload,
  list: IconList,
  matrix: IconMatrix,
  review: IconReview,
  flask: IconFlask,
  layers: IconLayers,
  history: IconHistory,
  trash: IconTrash,
  settings: IconSettings,
  search: IconSearch,
}

// Bekleyen iş rozeti: sayı değişince kısa bir "pop" (gx-pop; hareket azaltılmışsa kapalı). İlk
// görünüşte oynamaz. Veri kaynağı ShellV2'nin mevcut useWorkCounts değeridir (ek yoklama yok).
function PendingBadge({ count, title }) {
  const prev = useRef(count)
  const [pops, setPops] = useState(0)
  useEffect(() => {
    if (prev.current !== count) {
      prev.current = count
      setPops((n) => n + 1)
    }
  }, [count])
  return (
    <span
      key={pops}
      title={title}
      data-testid="rail-pending-badge"
      className={`rounded-full bg-ui-warn-bg px-1.5 text-xs font-bold tabular-nums text-ui-warn ${pops ? 'gx-pop' : ''}`}
    >
      {count}
    </span>
  )
}

function RailItem(props) {
  if (!props.separated) return <RailButton {...props} />
  return (
    <div className="mt-1.5 border-t border-ui-line pt-1.5">
      <RailButton {...props} />
    </div>
  )
}

function RailButton({
  icon,
  label,
  active,
  collapsed,
  onClick,
  shortcut,
  testId,
  badge,
  expanded,
  controls,
  nested = false,
  index = 0,
}) {
  const Icon = typeof icon === 'string' ? ICONS[icon] : icon
  const { t, lang } = useLang()
  const hintId = useId()
  const hint = shortcut ? t('overviewLite.sequence', { key: keyCap(shortcut, lang) }) : ''
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active && !expanded ? 'page' : undefined}
      aria-expanded={expanded}
      aria-controls={controls}
      data-nested={nested || undefined}
      style={{ '--rail-order': Math.min(index, 6) }}
      aria-label={collapsed ? label : undefined}
      aria-describedby={hint ? hintId : undefined}
      title={hint ? `${label} · ${hint}` : collapsed ? label : undefined}
      data-testid={testId}
      className={`gx-rail-button ui-focus group relative flex w-full items-center rounded-md text-left text-[13px] font-semibold transition-colors ${
        active
          ? 'bg-ui-accent-soft text-ui-accent-soft-fg'
          : 'text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text'
      }`}
    >
      <span
        aria-hidden="true"
        className="gx-rail-marker absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-ui-accent"
      />
      {Icon && (
        <span className="gx-rail-icon flex shrink-0" aria-hidden="true">
          <Icon size={nested ? 15 : 18} />
        </span>
      )}
      <span className="gx-rail-copy" aria-hidden={collapsed || undefined}>
        <span className="min-w-0 flex-1">{label}</span>
        {badge}
        {expanded !== undefined && (
          <IconChevron size={15} className="gx-rail-chevron shrink-0" aria-hidden="true" />
        )}
      </span>
      {hint && (
        <span id={hintId} hidden>
          {hint}
        </span>
      )}
    </button>
  )
}

// Keep children mounted through the closing transition. Hidden links must not
// remain reachable by keyboard or assistive technology during the animation.
function RailGroup({ activeKey, collapsed, onExpandRail, children, ...props }) {
  const id = useId()
  const [open, setOpen] = useState(Boolean(activeKey))
  const expanded = open && !collapsed
  useEffect(() => {
    if (activeKey) setOpen(true)
  }, [activeKey])
  const group = useRef(null)
  return (
    <div
      ref={group}
      onKeyDown={(event) => {
        if (!expanded || event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        group.current?.querySelector('button')?.focus()
      }}
    >
      <RailButton
        {...props}
        collapsed={collapsed}
        active={Boolean(activeKey)}
        controls={id}
        expanded={expanded}
        onClick={() => {
          if (collapsed) onExpandRail()
          setOpen(!expanded)
        }}
      />
      <div
        id={id}
        className="gx-rail-list"
        data-open={expanded}
        aria-hidden={!expanded}
        inert={expanded ? undefined : ''}
      >
        <div className="min-h-0 min-w-0 overflow-hidden">
          <div className="gx-rail-children">{children}</div>
        </div>
      </div>
    </div>
  )
}

const docParent = {
  'spec-document': 'spec-documents',
  'v-model-guide': 'spec-documents',
  documents: 'import',
  ingestion: 'import',
  'traceability-import': 'import',
  'pbs-tree': 'product-tree',
}

function activeDocument(pages, page) {
  if (!page) return undefined
  const key = docParent[page] || page
  // A map entry can use a different menu key from its product tree route.
  return (
    pages.find((item) => item.id === key) ??
    pages.find((item) =>
      [item.target?.page, item.pageKey, item.id].some(
        (route) => route === page || route === key || docParent[route] === key,
      ),
    )
  )
}

export default function ShellRail({
  workspaces,
  documentPages = [],
  activeWorkspace,
  activePage,
  collapsed,
  onToggle,
  onGoWorkspace,
  onNavigate,
  open = false,
  onClose,
  reviewBadge = 0,
  showSettings = false,
}) {
  const { t } = useLang()
  const narrow = open // çekmece açıkken her zaman geniş görünüm
  const isCollapsed = collapsed && !narrow
  const tools = UTILITY_PAGES.filter((u) => u.rail !== false && (!u.needsSettings || showSettings))
  const secondary = tools.filter((u) => u.key !== 'dashboard')
  const activeDoc = activeWorkspace === 'docs' && activeDocument(documentPages, activePage)
  const tool = (u, index) => (
    <RailItem
      key={u.key}
      index={index}
      nested={u.key !== 'dashboard'}
      icon={u.icon}
      label={t(u.labelKey)}
      active={activePage === u.key}
      collapsed={isCollapsed}
      testId={`rail-${u.key}`}
      onClick={() => onNavigate(u.key)}
    />
  )
  return (
    <>
      {open && (
        <div
          className="gx-rail-backdrop fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          data-testid="sidebar-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        id="app-sidebar"
        data-testid="shell-rail"
        data-open={open ? 'true' : 'false'}
        data-collapsed={isCollapsed ? 'true' : 'false'}
        className={`gx-rail fixed inset-y-0 left-0 top-12 z-40 flex shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-ui-line bg-ui-surface lg:static lg:z-auto lg:translate-x-0 ${
          isCollapsed ? 'w-56 lg:w-14' : 'w-56'
        } ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex shrink-0 items-center justify-end px-2 pt-2">
          <button
            type="button"
            onClick={onToggle}
            aria-label={isCollapsed ? t('shell.rail.expand') : t('shell.rail.collapse')}
            aria-pressed={isCollapsed}
            title={`${isCollapsed ? t('shell.rail.expand') : t('shell.rail.collapse')} ([)`}
            data-testid="rail-toggle"
            className="gx-rail-toggle ui-focus hidden h-9 w-9 shrink-0 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text lg:flex"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="4" width="20" height="16" rx="3" />
              <g className="gx-rail-toggle-pane">
                <path
                  d="M5 4H10V20H5Q2 20 2 17V7Q2 4 5 4Z"
                  stroke="none"
                  fill="currentColor"
                  opacity=".24"
                />
                <path d="M10 4v16" />
              </g>
              <path className="gx-rail-toggle-arrow" d="m17 9-3 3 3 3" />
            </svg>
          </button>
        </div>
        <nav aria-label={t('shell.rail')} className="grow shrink-0 space-y-0.5 p-2">
          {workspaces.map((w, index) =>
            w.id === 'docs' && documentPages.length ? (
              <RailGroup
                key={w.id}
                index={index}
                testId="rail-docs"
                icon={w.icon}
                label={t(w.labelKey)}
                shortcut={w.shortcut}
                activeKey={activeWorkspace === w.id ? activePage : null}
                collapsed={isCollapsed}
                onExpandRail={onToggle}
              >
                {documentPages.map((item, index) => (
                  <RailButton
                    key={item.id}
                    nested
                    index={index}
                    testId={'subnav-' + item.id}
                    icon={PAGE_ICONS[item.pageKey] || IconComponent}
                    label={item.label}
                    active={item === activeDoc}
                    onClick={() =>
                      item.target
                        ? onNavigate(item.target.page, item.target.search)
                        : onNavigate(item.id)
                    }
                  />
                ))}
              </RailGroup>
            ) : (
              <RailItem
                key={w.id}
                index={index}
                // "Uzman ekranlar" üç yerden ayrı durur (yalnız bir uzman modül açıkken vardır).
                separated={w.id === 'expert'}
                icon={w.icon}
                label={t(w.labelKey)}
                shortcut={w.shortcut}
                active={activeWorkspace === w.id}
                collapsed={isCollapsed}
                testId={`rail-${w.id}`}
                onClick={() => onGoWorkspace(w)}
                badge={
                  w.id === 'work' && reviewBadge > 0 ? (
                    <PendingBadge
                      count={reviewBadge}
                      title={t('ovv.rail.pending', { n: reviewBadge })}
                    />
                  ) : null
                }
              />
            ),
          )}
        </nav>
        <div className="shrink-0 space-y-0.5 border-t border-ui-line p-2">
          {tools.filter((u) => u.key === 'dashboard').map(tool)}
          {secondary.length > 0 && (
            <RailGroup
              testId="rail-tools"
              index={1}
              icon="layers"
              label={t('shell.utilities')}
              activeKey={secondary.some((u) => u.key === activePage) ? activePage : null}
              collapsed={isCollapsed}
              onExpandRail={onToggle}
            >
              {secondary.map(tool)}
            </RailGroup>
          )}
        </div>
      </aside>
    </>
  )
}
