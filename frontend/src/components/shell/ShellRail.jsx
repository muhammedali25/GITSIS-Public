// ============================================================================
//  ShellRail.jsx — Dokümanlar, İşlerim, Aktarım Ve Kayıtlar ve altta araçlar
//  (Genel Bakış, Ara, Değişiklik geçmişi, Çöp kutusu, Sözlük, Proje ayarları). Bir uzman modül
//  açıksa dördüncü satır "Uzman ekranlar" gelir. 224 px; daraltılınca 56 px (yalnız simge + ipucu).
//  Dar ekranda (lg altı) menü düğmesiyle açılan çekmece olur.
// ============================================================================
import { playIcon } from '../../utils/iconMotion.js'
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import RailTrack from './RailTrack.jsx'
import { useRailMotion } from './shellMotion.js'
import WorkBadge, { groupBadge } from './WorkBadge.jsx'
import useMediaQuery from '../ui/useMediaQuery.js'
import { IconComponent, IconFlask, IconSearch } from '../common/Icons.jsx'
import { RAIL_ICONS, SECTION_ICONS, RailChevron } from './navigationIcons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { PAGE_ICONS, TOOL_ICONS } from '../common/actionIcons.js'
import { keyCap } from './shortcuts.js'
import { RAIL_DRAWER, UTILITY_PAGES } from './workspaces.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'

const ICONS = {
  ...RAIL_ICONS,
  flask: IconFlask,
  search: IconSearch,
}

function RailItem(props) {
  const { lang } = useLang()
  const { actions, ...button } = props
  const content = actions ? (
    <div {...actionTarget} className="gx-rail-action">
      <RailButton {...button} hasMenu />
      <ContextActions
        label={props.label + (lang === 'en' ? ' · Actions' : ' · İşlemler')}
        header={props.label}
        items={actions}
        trigger={<></>}
        testId={props.testId + '-actions'}
      />
    </div>
  ) : (
    <RailButton {...button} />
  )
  if (!props.separated) return content
  return <div className="mt-1.5 border-t border-ui-line pt-1.5">{content}</div>
}

const play = ({ currentTarget }) => playIcon(currentTarget)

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
  hasMenu = false,
  fullName,
}) {
  const Icon = typeof icon === 'string' ? ICONS[icon] : icon
  const { t, lang } = useLang()
  const hintId = useId()
  const hint = shortcut ? t('overviewLite.sequence', { key: keyCap(shortcut, lang) }) : ''
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={play}
      onFocus={play}
      aria-current={active && !expanded ? 'page' : undefined}
      aria-expanded={expanded}
      aria-controls={controls}
      data-rail-active={active || undefined}
      data-nested={nested || undefined}
      data-glyph={typeof icon === 'string' ? icon : testId}
      data-context-delegate={hasMenu ? '' : undefined}
      aria-keyshortcuts={hasMenu ? 'Shift+F10 ContextMenu' : undefined}
      aria-label={collapsed ? [label, badge?.title].filter(Boolean).join(' · ') : undefined}
      aria-describedby={hint ? hintId : undefined}
      title={
        fullName || hint || badge || collapsed
          ? [fullName || label, badge?.title, hint].filter(Boolean).join(' · ')
          : undefined
      }
      data-testid={testId}
      className={`gx-rail-button ui-focus group relative flex w-full items-center rounded-md text-left text-[13px] font-semibold transition-colors ${
        active
          ? 'text-ui-accent-soft-fg'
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
      {badge && collapsed && <WorkBadge value={badge} parent corner />}
      <span className="gx-rail-copy" aria-hidden={collapsed || undefined}>
        <span className="min-w-0 flex-1">{label}</span>
        {badge && !collapsed && <WorkBadge value={badge} parent={!nested} />}
        {expanded !== undefined && <RailChevron size={15} className="gx-rail-chevron shrink-0" />}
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
function RailGroup({
  activeKey,
  collapsed,
  onExpandRail,
  children,
  openGroup,
  setGroup,
  onOpen,
  onHome = false,
  ...props
}) {
  const id = useId()
  const expanded = openGroup === props.testId && !collapsed
  const group = useRef(null)
  const list = useRef(null)
  useLayoutEffect(() => {
    // Klavye kısayoluyla daraltılan panelde odak gizli bir alt satırda kalmasın.
    if (!expanded && list.current.contains(document.activeElement))
      group.current.querySelector('button')?.focus({ preventScroll: true })
  }, [expanded])
  return (
    <div
      ref={group}
      onKeyDown={(event) => {
        if (!expanded || event.key !== 'Escape' || !group.current.contains(event.target)) return
        event.preventDefault()
        event.stopPropagation()
        setGroup(null)
        group.current.querySelector('button')?.focus({ preventScroll: true })
      }}
    >
      <RailItem
        {...props}
        collapsed={collapsed}
        active={Boolean(activeKey)}
        controls={id}
        expanded={expanded}
        onClick={() => {
          // Grubun başka bir sayfası açıkken ilk tıklama kapatmaz, grubun ana sayfasına götürür.
          if (onOpen && expanded && !onHome) return onOpen()
          if (onOpen && !expanded) onOpen()
          // Simge doğrudan sayfasını açıyorsa menü dar kalır.
          if (collapsed && onOpen) return
          if (collapsed) onExpandRail()
          setGroup(expanded ? null : props.testId)
        }}
      />
      <div
        ref={list}
        id={id}
        className="gx-rail-list"
        data-open={expanded}
        aria-hidden={!expanded}
        inert={expanded ? undefined : ''}
      >
        <div className="min-h-0 min-w-0 overflow-clip">
          <div className="gx-rail-children">{children}</div>
        </div>
      </div>
    </div>
  )
}

const parentPage = {
  'spec-document': 'spec-documents',
  'v-model-guide': 'spec-documents',
  documents: 'import',
  ingestion: 'import',
  reimport: 'import',
  'capture-rules': 'import',
  'doors-import': 'import',
  roundtrip: 'import',
  'traceability-import': 'import',
  'pbs-tree': 'product-tree',
  'my-work': 'review',
  suspect: 'review',
  notifications: 'review',
  'spec-baselines': 'snapshots',
}

function activeChild(pages, page) {
  if (!page) return undefined
  const key = parentPage[page] || page
  // A map entry can use a different menu key from its product tree route.
  return (
    pages.find((item) => item.id === key) ??
    pages.find((item) =>
      [item.target?.page, item.pageKey, item.id].some(
        (route) => route === page || route === key || parentPage[route] === key,
      ),
    )
  )
}

export default function ShellRail({
  workspaces,
  workspacePages = {},
  settings = [],
  onPalette,
  onShortcuts,
  documentPages = [],
  lastDocument = null,
  activeWorkspace,
  activePage,
  collapsed,
  onToggle,
  onGoWorkspace,
  onNavigate,
  open = false,
  onClose,
  badges = {},
  showSettings = false,
}) {
  const { t, lang } = useLang()
  const mobile = useMediaQuery(RAIL_DRAWER)
  // Çekmece kapanırken masaüstünün dar yerleşimine geçip ikinci kez katlanmasın.
  const isCollapsed = collapsed && !mobile
  const rail = useRef(null)
  const backdrop = useRef(null)
  const activeTool = UTILITY_PAGES.some((u) => u.key !== 'dashboard' && u.key === activePage)
  const currentGroup = activeTool ? 'rail-tools' : 'rail-' + activeWorkspace
  const [openGroup, setGroup] = useState(() =>
    isCollapsed || (mobile && !open) ? null : currentGroup,
  )
  useRailMotion(rail, backdrop, mobile, open, isCollapsed, openGroup)
  // A collapse clears the accordion. Expanding with its header keeps it closed,
  // while selecting a group icon explicitly opens only the requested group.
  const lastPage = useRef(activePage)
  useLayoutEffect(() => {
    const pageChanged = lastPage.current !== activePage
    lastPage.current = activePage
    if (isCollapsed || (mobile && !open)) setGroup(null)
    else if (pageChanged) setGroup(currentGroup)
  }, [activePage, currentGroup, isCollapsed, mobile, open])
  // Masaüstüne geçildiğinde önceki çekmece, daraltma tercihini veya daha
  // sonra tekrar dar ekrana dönüldüğünde menünün kapalı oluşunu engellemesin.
  useEffect(() => {
    if (open && !mobile) onClose?.()
  }, [mobile, open, onClose])
  useLayoutEffect(() => {
    if (!mobile || !open) return
    const panel = rail.current
    const trigger = document.querySelector('[aria-controls="app-sidebar"]')
    const first = panel.querySelector('nav .gx-rail-button')
    first?.focus({ preventScroll: true })
    if (first && first.getBoundingClientRect().top < panel.getBoundingClientRect().top)
      panel.scrollTop = 0
    return () => {
      if (panel.contains(document.activeElement) || document.activeElement === document.body)
        trigger?.focus({ preventScroll: true })
    }
  }, [mobile, open])
  const tools = UTILITY_PAGES.filter((u) => u.rail !== false && (!u.needsSettings || showSettings))
  const secondary = tools.filter((u) => u.key !== 'dashboard')
  const en = lang === 'en'
  const settingNames = {
    modules: en ? 'Open expert modules' : 'Uzman modülleri aç',
    quality: en ? 'View quality rules' : 'Kalite kurallarını görüntüle',
    members: en ? 'Manage members' : 'Üyeleri yönet',
    doctypes: en ? 'Open document types' : 'Doküman türlerini aç',
    approval: en ? 'Open approval settings' : 'Onay ayarlarını aç',
    fields: en ? 'Manage fields' : 'Alanları yönet',
    datamodel: en ? 'View data model' : 'Veri modelini görüntüle',
  }
  const railActions = (openPage, pages = []) => [
    { key: 'open', label: en ? 'Open page' : 'Sayfayı aç', onSelect: openPage },
    ...pages,
    onPalette && {
      key: 'palette',
      separatorBefore: true,
      label: en ? 'Open command palette' : 'Komut paletini aç',
      onSelect: onPalette,
    },
    onShortcuts && {
      key: 'shortcuts',
      label: en ? 'Show keyboard shortcuts' : 'Klavye kısayollarını göster',
      onSelect: onShortcuts,
    },
  ]
  const settingActions = Object.entries(settingNames)
    .filter(([key]) => settings.some((tab) => tab.key === key && !tab.disabled))
    .map(([key, label]) => ({
      key,
      label,
      onSelect: () => onNavigate('project-settings', 'tab=' + key),
    }))
  const groups = { docs: documentPages, work: workspacePages.work, outputs: workspacePages.outputs }
  const workspaceItem = (w) => {
    const pages = groups[w.id]
    const common = {
      icon: w.icon,
      label: t(w.labelKey),
      shortcut: w.shortcut,
      testId: 'rail-' + w.id,
      collapsed: isCollapsed,
    }
    if (!pages?.length)
      return (
        <RailItem
          key={w.id}
          {...common}
          separated={w.id === 'expert'}
          active={activeWorkspace === w.id}
          onClick={() => onGoWorkspace(w)}
        />
      )
    const selected = activeWorkspace === w.id && activeChild(pages, activePage)
    const expanded = !isCollapsed && openGroup === common.testId
    // Bildirimlerin kendi satırı yok; sayısı İşlerim satırında durur.
    const extra = w.id === 'work' ? ['notifications'] : []
    const actions =
      w.id !== 'docs' &&
      railActions(
        () => onGoWorkspace(w),
        pages
          .filter((item) => item.id !== w.home)
          .map((item) => ({
            key: item.id,
            label: item.label,
            onSelect: () => onNavigate(item.id),
          })),
      )
    return (
      <RailGroup
        key={w.id}
        {...common}
        activeKey={activeWorkspace === w.id ? activePage : null}
        onExpandRail={onToggle}
        actions={actions}
        openGroup={openGroup}
        setGroup={setGroup}
        badge={expanded ? null : groupBadge(pages, badges, extra)}
        onOpen={w.id === 'work' ? () => onGoWorkspace(w) : undefined}
        onHome={activePage === w.home || activePage === 'my-work'}
      >
        {pages.map((item) => (
          <Fragment key={item.id}>
            <RailButton
              nested
              testId={(w.id === 'work' ? 'rail-child-' : 'subnav-') + item.id}
              badge={
                expanded ? groupBadge([item], badges, item.id === 'review' ? extra : []) : null
              }
              icon={SECTION_ICONS[item.pageKey] || PAGE_ICONS[item.pageKey] || IconComponent}
              label={item.label}
              active={item === selected}
              onClick={() =>
                item.target ? onNavigate(item.target.page, item.target.search) : onNavigate(item.id)
              }
            />
            {item.id === 'spec-documents' && lastDocument && (
              <RailButton
                nested
                testId="rail-last-document"
                icon={TOOL_ICONS.lastDocument}
                label={t('shell.rail.lastDocument', { code: lastDocument.code })}
                fullName={lastDocument.title}
                onClick={() =>
                  onNavigate('spec-document', 'doc=' + encodeURIComponent(lastDocument.id))
                }
              />
            )}
          </Fragment>
        ))}
      </RailGroup>
    )
  }
  const tool = (u) => (
    <RailItem
      key={u.key}
      nested={u.key !== 'dashboard'}
      icon={u.icon}
      label={t(u.labelKey)}
      active={activePage === u.key}
      collapsed={isCollapsed && u.key === 'dashboard'}
      testId={`rail-${u.key}`}
      onClick={() => onNavigate(u.key)}
      actions={railActions(() => onNavigate(u.key), u.needsSettings ? settingActions : [])}
    />
  )
  return (
    <>
      <div
        ref={backdrop}
        className="gx-rail-backdrop fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
        data-open={open}
        data-testid={open ? 'sidebar-backdrop' : undefined}
        onClick={open ? onClose : undefined}
        aria-hidden="true"
      />
      <aside
        ref={rail}
        id="app-sidebar"
        data-testid="shell-rail"
        inert={mobile && !open ? '' : undefined}
        onKeyDown={(event) => {
          if (mobile && open && event.key === 'Escape' && rail.current.contains(event.target)) {
            event.preventDefault()
            event.stopPropagation()
            onClose?.()
          }
        }}
        data-open={open ? 'true' : 'false'}
        data-collapsed={isCollapsed ? 'true' : 'false'}
        className={`gx-rail fixed inset-y-0 left-0 top-12 z-40 flex shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-ui-line bg-ui-surface lg:static lg:z-auto lg:translate-x-0 ${
          isCollapsed ? 'w-56 lg:w-14' : 'w-56'
        } ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <RailTrack>
          <div className="gx-rail-heading hidden shrink-0 lg:block">
            <button
              type="button"
              onClick={onToggle}
              aria-label={isCollapsed ? t('shell.rail.expand') : t('shell.rail.collapse')}
              aria-pressed={isCollapsed}
              title={`${isCollapsed ? t('shell.rail.expand') : t('shell.rail.collapse')} ([)`}
              data-testid="rail-toggle"
              className="gx-rail-toggle ui-focus"
            >
              <span aria-hidden="true">{en ? 'WORKSPACE' : 'ÇALIŞMA ALANI'}</span>
              <svg
                data-move="- - left"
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
                <path className="gx-rail-toggle-pane" d="M9 4v16" />
                <path className="gx-rail-toggle-arrow" d="m17 9-3 3 3 3" />
              </svg>
            </button>
          </div>
          <nav aria-label={t('shell.rail')} className="grow shrink-0 space-y-0.5 p-2">
            {workspaces.map(workspaceItem)}
          </nav>
          <div className="shrink-0 space-y-0.5 border-t border-ui-line p-2">
            {tools.filter((u) => u.key === 'dashboard').map(tool)}
            {secondary.length > 0 && (
              <RailGroup
                testId="rail-tools"
                openGroup={openGroup}
                setGroup={setGroup}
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
        </RailTrack>
      </aside>
    </>
  )
}
