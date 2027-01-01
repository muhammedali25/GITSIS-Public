import { flyTo, point, cancelFlight } from '../../utils/buttonMotion.js'
import { PEEK_IN, PEEK_OUT } from './useEdgeRail.js'
import useWindowDismiss, { eventInside } from '../../hooks/useWindowDismiss.js'
// ============================================================================
//  ShellRail.jsx — Dokümanlar, İşlerim, Aktarım Ve Kayıtlar ve altta araçlar
//  (Genel Bakış, Ara, Değişiklik geçmişi, Çöp kutusu, Sözlük, Proje ayarları). Bir uzman modül
//  açıksa dördüncü satır "Uzman ekranlar" gelir. 224 px; daraltılınca 56 px (yalnız simge + ipucu).
//  Modern temada bölümler doğrudan görünür. Yalnız telefon boyutunda çekmece kullanılır.
// ============================================================================
import { useThemeTraits } from '../../utils/themeTraits.js'
import { APP_VERSION } from '../../utils/appVersion.js'
import { useCallback, Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { IconPin } from '../common/glyphs.jsx'
import { useUiPref } from '../../utils/uiPrefs.js'
import RailTrack from './RailTrack.jsx'
import { useRailMotion } from './shellMotion.js'
import WorkBadge, { groupBadge } from './WorkBadge.jsx'
import useMediaQuery from '../ui/useMediaQuery.js'
import { IconComponent, IconFlask, IconSearch } from '../common/Icons.jsx'
import { RAIL_ICONS, SECTION_ICONS, RailChevron } from './navigationIcons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { PAGE_ICONS, TOOL_ICONS } from '../common/actionIcons.js'
import { keyCap } from './shortcuts.js'
import { MODERN_RAIL_DRAWER, RAIL_DRAWER, UTILITY_PAGES } from './workspaces.js'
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
      data-shortcut={hint || undefined}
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

function RailSection({ label, children }) {
  return (
    <div className="gx-rail-section" role="group" aria-label={label}>
      <div className="gx-rail-caption" aria-hidden="true">
        {label}
      </div>
      <div className="gx-rail-rows">{children}</div>
    </div>
  )
}

// Measure the height with captions even when displaying separators. This keeps the
// choice stable at the boundary and avoids changing the row under a hovering mouse.
function useRailFit(scroll, enabled, groups, currentPage, pins, lastDocument) {
  useLayoutEffect(() => {
    const viewport = scroll.current
    if (!enabled || !viewport) return
    const rows = Array.from(viewport.querySelectorAll('.gx-rail-rows'))
    const fit = () => {
      const nav = viewport.querySelector('.gx-rail-sections')
      if (!nav || !rows.length) return
      const css = getComputedStyle(nav)
      const full =
        rows.reduce((sum, row) => sum + row.offsetHeight, 0) +
        rows.length * parseFloat(css.getPropertyValue('--rail-heading-height')) +
        (rows.length - 1) * parseFloat(css.rowGap) +
        parseFloat(css.paddingTop) +
        parseFloat(css.paddingBottom)
      viewport.toggleAttribute('data-tight', full > viewport.clientHeight)
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(fit)
    observer.observe(viewport)
    rows.forEach((row) => observer.observe(row))
    return () => observer.disconnect()
  }, [scroll, enabled, groups, pins, lastDocument])
  useLayoutEffect(() => {
    const viewport = scroll.current
    if (!enabled || !viewport) return
    const active = viewport.querySelector('[aria-current="page"]')
    if (!active) return
    const row = active.getBoundingClientRect()
    const area = viewport.getBoundingClientRect()
    if (row.top < area.top) viewport.scrollTop += row.top - area.top
    else if (row.bottom > area.bottom) viewport.scrollTop += row.bottom - area.bottom
  }, [scroll, enabled, currentPage])
}

// A transient expansion must not update the saved pin or resize the workspace.
export function useRailPeek(enabled, temporary, rail, activePage) {
  const [touchOpen, setTouchOpen] = useState(false)
  const [peeking, setPeeking] = useState(false)
  const pending = useRef()
  const cancel = useCallback(() => clearTimeout(pending.current), [])
  const close = useCallback(() => {
    cancel()
    setPeeking(false)
    setTouchOpen(false)
  }, [cancel])
  useEffect(() => {
    close()
  }, [temporary, close])
  useEffect(() => {
    // A page change dismisses a tapped preview. A mouse preview follows the pointer.
    setTouchOpen(false)
  }, [activePage])
  useEffect(() => {
    if (!touchOpen) return
    const outside = (event) => {
      if (!eventInside(event, rail.current) && !event.target.closest?.('.gx-brand-project')) close()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [touchOpen, rail, close])
  useEffect(() => {
    if (!enabled) close()
    return cancel
  }, [enabled, close, cancel])
  useWindowDismiss(enabled, close)
  const handlers = enabled
    ? {
        onPointerEnter(event) {
          if (event.pointerType !== 'mouse' || event.buttons) return
          cancel()
          pending.current = setTimeout(() => setPeeking(true), PEEK_IN)
        },
        onPointerLeave() {
          cancel()
          pending.current = setTimeout(() => {
            if (
              !rail.current
                ?.closest('.gx-shell')
                ?.querySelector('.gx-brand-project:focus-visible, .gx-rail :focus-visible')
            )
              setPeeking(false)
          }, PEEK_OUT)
        },
        onFocus(event) {
          if (event.target.matches(':focus-visible')) {
            cancel()
            setPeeking(true)
          }
        },
        onBlur(event) {
          if (
            !event.relatedTarget?.closest?.('.gx-brand-project, .gx-rail') &&
            !event.currentTarget.matches(':hover')
          )
            close()
        },
      }
    : {}
  function togglePreview() {
    cancel()
    setPeeking(false)
    setTouchOpen((value) => !value)
  }
  return { peeking: enabled && (peeking || touchOpen), handlers, close, touchOpen, togglePreview }
}

export default function ShellRail({
  preview,
  edgeMode = false,
  railRef,
  workspaces,
  projectId,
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
  temporary = false,
  toggleRef,
  onGoWorkspace,
  onNavigate,
  open = false,
  onClose,
  badges = {},
  showSettings = false,
}) {
  const { t, lang } = useLang()
  // Çekmece kapanırken masaüstünün dar yerleşimine geçip ikinci kez katlanmasın.
  const { glass } = useThemeTraits()
  const mobile = useMediaQuery(glass ? MODERN_RAIL_DRAWER : RAIL_DRAWER) && !edgeMode
  const compact = collapsed && !mobile
  const localRail = useRef(null)
  const rail = railRef || localRail
  const scroll = useRef(null)
  const [storedPins, savePins] = useUiPref('navigationPins:' + projectId, [])
  const pinFrame = useRef(0)
  useLayoutEffect(() => {
    const owner = rail.current
    return () => {
      cancelAnimationFrame(pinFrame.current)
      cancelFlight(owner)
    }
  }, [rail, projectId])
  const pins = Array.isArray(storedPins) ? storedPins : []
  useRailFit(scroll, glass, workspaces, activePage, storedPins, lastDocument)
  const { peeking, handlers, close, touchOpen, togglePreview } = preview || {
    peeking: false,
    handlers: {},
    close: onClose,
    touchOpen: false,
    togglePreview: onToggle,
  }
  const isCollapsed = compact && !peeking
  const toggle = temporary ? togglePreview : onToggle
  const expanded = temporary ? touchOpen : !compact
  const toggleLabel = t(expanded ? 'shell.rail.collapse' : 'shell.rail.expand')
  const lostWindow = useRef(false)
  useWindowDismiss(mobile && open, () => {
    lostWindow.current = true
    onClose?.()
  })
  const backdrop = useRef(null)
  const tools = UTILITY_PAGES.filter((u) => u.rail !== false && (!u.needsSettings || showSettings))
  const footerSettings = tools.find((u) => u.key === 'project-settings')
  const secondary = tools.filter((u) => u.key !== 'dashboard' && u !== footerSettings)
  const activeTool = secondary.some((u) => u.key === activePage)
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
    lostWindow.current = false
    const panel = rail.current
    const trigger = document.querySelector('[aria-controls="app-sidebar"]')
    const first = panel.querySelector('nav .gx-rail-button')
    first?.focus({ preventScroll: true })
    if (first && first.getBoundingClientRect().top < panel.getBoundingClientRect().top)
      scroll.current.scrollTop = 0
    return () => {
      if (
        !lostWindow.current &&
        (panel.contains(document.activeElement) || document.activeElement === document.body)
      )
        trigger?.focus({ preventScroll: true })
    }
  }, [mobile, open, rail])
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
          separated={!glass && w.id === 'expert'}
          active={activeWorkspace === w.id}
          onClick={() => onGoWorkspace(w)}
        />
      )
    const selected = activeWorkspace === w.id && activeChild(pages, activePage)
    const expanded = glass || (!isCollapsed && openGroup === common.testId)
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
    const entries = pages.map((item) => (
      <Fragment key={item.id}>
        <RailItem
          nested={!glass}
          collapsed={glass && isCollapsed}
          actions={glass && item.id === w.home ? actions : null}
          shortcut={glass && item.id === w.home ? w.shortcut : null}
          fullName={glass && item.label?.length > 22 ? item.label : undefined}
          testId={(w.id === 'work' ? 'rail-child-' : 'subnav-') + item.id}
          badge={expanded ? groupBadge([item], badges, item.id === 'review' ? extra : []) : null}
          icon={SECTION_ICONS[item.pageKey] || PAGE_ICONS[item.pageKey] || IconComponent}
          label={item.label}
          active={item === selected}
          onClick={() =>
            item.target ? onNavigate(item.target.page, item.target.search) : onNavigate(item.id)
          }
        />
        {item.id === 'spec-documents' && lastDocument && (
          <RailButton
            nested={!glass}
            collapsed={glass && isCollapsed}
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
    ))
    if (glass) return entries
    return (
      <RailGroup
        key={w.id}
        {...common}
        activeKey={activeWorkspace === w.id ? activePage : null}
        onExpandRail={toggle}
        actions={actions}
        openGroup={openGroup}
        setGroup={setGroup}
        badge={expanded ? null : groupBadge(pages, badges, extra)}
        onOpen={w.id === 'work' ? () => onGoWorkspace(w) : undefined}
        onHome={activePage === w.home || activePage === 'my-work'}
      >
        {entries}
      </RailGroup>
    )
  }
  const openTool = (u) =>
    u === footerSettings ? onNavigate('account', 'section=appearance') : onNavigate(u.key)
  const tool = (u) => (
    <RailItem
      key={u.key}
      nested={!glass && u !== footerSettings && u.key !== 'dashboard'}
      icon={u.icon}
      label={u === footerSettings ? t('shell.rail.settings') : t(u.labelKey)}
      active={activePage === u.key || (u === footerSettings && activePage === 'account')}
      collapsed={isCollapsed && (glass || u === footerSettings || u.key === 'dashboard')}
      testId={`rail-${u.key}`}
      onClick={() => openTool(u)}
      actions={railActions(
        () => openTool(u),
        u.needsSettings
          ? [
              {
                key: 'project',
                label: t('settings.nav'),
                onSelect: () => onNavigate('project-settings'),
              },
              ...settingActions,
            ]
          : [],
      )}
    />
  )
  // Reuse the already permission-filtered entries, including their targeted routes.
  // Only page keys, never document names or contents, are stored per user/project.
  const modernNavigation = () => {
    const entries = new Map()
    const names = new Map()
    for (const w of workspaces) {
      const pages = groups[w.id]
      if (!pages?.length) {
        entries.set(w.id, workspaceItem(w))
        names.set(w.id, t(w.labelKey))
        continue
      }
      const children = workspaceItem(w)
      pages.forEach((item, index) => {
        entries.set(item.id, children[index])
        names.set(item.id, item.label)
      })
    }
    for (const u of tools) {
      if (u !== footerSettings && u.key !== 'glossary') {
        entries.set(u.key, tool(u))
        names.set(u.key, t(u.labelKey))
      }
    }
    const restore = (id, origin, pinned) => {
      const node =
        rail.current &&
        Array.from(rail.current.querySelectorAll('[data-rail-page]')).find(
          (el) => el.dataset.railPage === id,
        )
      const target = node?.querySelector('.gx-pin-page')
      target?.focus()
      if (target && target.getAttribute('aria-pressed') === String(!pinned))
        flyTo(origin, target, target.querySelector('svg'), pinned, null, rail.current)
    }
    function section(label, ids) {
      const rows = []
      for (const id of ids) {
        const entry = entries.get(id)
        if (!entry) continue
        entries.delete(id)
        const pinned = pins.includes(id)
        const name = names.get(id)
        const hint = en
          ? pinned
            ? 'Unpin'
            : 'Pin to favorites'
          : pinned
            ? 'Favorilerden çıkar'
            : 'Favorilere sabitle'
        rows.push(
          <div className="gx-pin-row" key={id} data-rail-page={id}>
            {entry}
            {!isCollapsed && (
              <button
                type="button"
                className="gx-pin-page ui-focus"
                aria-label={name + ' · ' + hint}
                title={hint}
                aria-pressed={pinned}
                onClick={(event) => {
                  cancelAnimationFrame(pinFrame.current)
                  cancelFlight(rail.current)
                  const origin = point(event.currentTarget)
                  savePins(pinned ? pins.filter((k) => k !== id) : [...pins, id])
                  pinFrame.current = requestAnimationFrame(() => restore(id, origin, pinned))
                }}
              >
                <IconPin size={14} />
              </button>
            )}
          </div>,
        )
      }
      return rows.length ? (
        <RailSection key={label} label={label}>
          {rows}
        </RailSection>
      ) : null
    }
    const docs = documentPages
      .map((item) => item.id)
      .filter((id) => !['link-matrix', 'link-workbench'].includes(id))
    const transfers = (groups.outputs || [])
      .map((item) => item.id)
      .filter((id) => !['snapshots', 'spec-baselines', 'document-library'].includes(id))
    return (
      <>
        {section(en ? 'Favorites' : 'Favoriler', pins)}
        {section(t('shell.rail.general'), ['review', 'dashboard'])}
        {section(t('sn.ws.docs'), [
          'spec-documents',
          'product-tree',
          'document-library',
          'document-compatibility',
          ...docs,
        ])}
        {section(en ? 'Traceability' : 'İzlenebilirlik', ['link-workbench', 'link-matrix'])}
        {section(en ? 'Processes' : 'Süreçler', [
          ...(groups.work || []).map((item) => item.id),
          'snapshots',
          'spec-baselines',
        ])}
        {section(en ? 'Transfer' : 'Aktarım', ['import', 'outputs', ...transfers])}
        {section(en ? 'Records' : 'Kayıtlar', ['audit', 'trash'])}
        {section(t('shell.utilities'), [...entries.keys()])}
      </>
    )
  }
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
      <div className="gx-rail-slot contents" data-compact={compact || undefined}>
        <aside
          {...handlers}
          ref={rail}
          id="app-sidebar"
          data-testid="shell-rail"
          inert={(mobile && !open) || (edgeMode && !peeking) ? '' : undefined}
          onKeyDown={(event) => {
            if (peeking && event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              close()
              return
            }
            if (mobile && open && event.key === 'Escape' && rail.current.contains(event.target)) {
              event.preventDefault()
              event.stopPropagation()
              onClose?.()
            }
          }}
          data-open={open ? 'true' : 'false'}
          data-nav-preview={peeking || undefined}
          data-collapsed={isCollapsed ? 'true' : 'false'}
          className={`gx-rail fixed inset-y-0 left-0 top-12 z-40 flex shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-ui-line bg-ui-surface lg:static lg:z-auto lg:translate-x-0 ${
            isCollapsed ? 'w-56 lg:w-14' : 'w-56'
          } ${open ? 'translate-x-0' : '-translate-x-full'}`}
        >
          <div
            ref={scroll}
            className="gx-rail-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
          >
            <RailTrack>
              {glass ? (
                <nav aria-label={t('shell.rail')} className="gx-rail-sections">
                  {modernNavigation()}
                </nav>
              ) : (
                <>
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
                        onExpandRail={toggle}
                      >
                        {secondary.map(tool)}
                      </RailGroup>
                    )}
                  </div>
                </>
              )}
            </RailTrack>
          </div>
          {footerSettings && <div className="gx-rail-settings">{tool(footerSettings)}</div>}
          {!mobile && (
            <div className="gx-rail-footer">
              {!isCollapsed && (
                <span className="truncate tabular-nums" dir="ltr">
                  GİTSİS
                  {import.meta.env.VITE_GITSIS_DEMO === 'true' && (en ? ' · Demo' : ' · Deneme')}
                  {APP_VERSION !== '—' && ' · v' + APP_VERSION}
                </span>
              )}
              <button
                ref={toggleRef}
                type="button"
                onClick={toggle}
                aria-label={toggleLabel}
                aria-expanded={expanded}
                data-tip={glass ? toggleLabel : undefined}
                data-tip-side={glass ? 'right' : undefined}
                title={glass ? undefined : toggleLabel + '  ([)'}
                aria-keyshortcuts="["
                data-testid="rail-toggle"
                className="gx-rail-toggle ui-focus"
              >
                <svg
                  data-oa6="rail"
                  data-icon-action={expanded ? 'fold' : 'unfold'}
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <path d="M9 3v18" />
                  <path
                    data-oa6-part={expanded ? 'left' : 'right'}
                    d={expanded ? 'm16 9-3 3 3 3' : 'm14 9 3 3-3 3'}
                  />
                </svg>
              </button>
            </div>
          )}
        </aside>
      </div>
    </>
  )
}
