// Tables and small controls use the material of their parent. Only visible
// top-level surfaces receive an individual filter; offscreen ones release it.
// The expanding rail & brand use one continuous CSS backdrop.
import { panelMapSize } from './glassLens.js'
const frame = [
  '.gp-settings-layout .gp-rail, .gx-topbar > .gx-bar-actions, .gx-subnav, .gx-group',
  '.gx-projects > header > div, .gx-admin-tools, .gx-doc-table-tools, .gx-doc-summary',
  '.gx-document-tools, .gx-document-identity, .gx-review-actions, .gx-map-actions',
  '.gx-map-navigation, .gx-map-zoom:not(.gx-map-navigation *), .ap-archive-banner',
  '.gx-document-dock > :is([data-dock-slot], button.bg-ui-surface), .gx-editor-bar [data-testid=doc-mode-switch]',
].join(', ')
const pane =
  ':is(.card,.gx-panel-section):not(.mx-table-card,.dm-card,.sticky,.absolute,.gx-map-page *,.gx-page-notes *)'
// Map surfaces are not generic cards. Their common size lets them use the same
// optical map while each element samples its own backdrop.
const mapSurface = [
  '.dm-canvas :is(.dm-node > .dm-card, .dm-deck-face, .dm-note)',
  '.pt-canvas .pt-node:not([data-ghost]) .pt-card',
].join(', ')
const overlay = [
  '[role=menu], [role=dialog].card, .ui-glass-float, .gx-palette-bar, .gx-palette-body, .gx-toast',
  '.gp-dialog, .gx-help-sheet, .gx-shelf-list, .gx-split-side, .pt-side, .dm-sheet, .dm-impact',
  '.dm-pop, .ep-selection-tools, .diagram-inline-tools, .gx-office-info, .vmg-dialog',
  ':is(.absolute,.fixed):is(.bg-ui-surface,.bg-white):is(.shadow-e2,.shadow-e3,.shadow-lg,.shadow-xl,.shadow-2xl):not(button,.gx-map-mini,.gx-map-zoom,[role=alert])',
  // The search dialog only positions its two independent glass surfaces.
  ':is([role=listbox],[role=dialog]):is(.bg-ui-surface,.bg-white):not(.gx-palette)',
].join(', ')
const priority = '[data-glass-preview], ' + overlay
const selector =
  mapSurface +
  ', ' +
  '[data-settings-glass], ' +
  frame +
  ', ' +
  priority +
  ', :is(#main-content,.gx-login,.gx-projects,.gx-admin) :is(' +
  pane +
  ')'
// Keep the pixel budget while giving visible toolbars precedence over small cards.
const maxSurfaces = 12

export function watchPanelGlass(optics) {
  if (!optics.supported || !('IntersectionObserver' in window) || !('ResizeObserver' in window))
    return
  const candidates = new Set()
  const visible = new Set()
  const mounted = new Map()
  const shared = new Map()
  let pending = 0
  let recovery = 0
  let atLimit = false
  let lastScroll = 0
  let stopped = false
  function onScroll() {
    lastScroll = performance.now()
  }

  function remove(el) {
    const old = mounted.get(el)
    if (old?.key) {
      const entry = shared.get(old.key)
      if (--entry.users === 0) {
        entry.filter.remove()
        shared.delete(old.key)
      }
    } else old?.filter.remove()
    mounted.delete(el)
    el.removeAttribute('data-panel-lens')
    el.style.removeProperty('--panel-lens')
  }

  function layout() {
    pending = 0
    if (recovery) cancelAnimationFrame(recovery)
    recovery = 0
    // Retain the current set during a scroll. Rebuilding large map textures
    // while a panel is merely passing through the viewport stalls painting.
    if (lastScroll && performance.now() - lastScroll < 105) {
      schedule()
      return
    }
    const targets = new Map()
    const budget = Math.min(2520000, Math.max(1580000, window.innerWidth * window.innerHeight))
    const textures = new Set()
    let pixels = 0
    let slots = 0
    atLimit = false
    // An open settings view takes precedence over the workspace behind it.
    const rank = (el) => {
      if (el.hasAttribute('data-glass-preview')) return 4
      if (el.matches(overlay)) return 3
      if (el.matches(frame) || el.closest('.gp-dialog, .gp-account')) return 2
      if (el.matches(mapSurface)) return 1.5
      return Number(el.matches(pane))
    }
    const near = Array.from(visible).sort((a, b) => rank(b) - rank(a))
    for (const el of near) {
      if (
        !el.isConnected ||
        el.closest('[hidden]') ||
        (el.matches('.gx-split-side, .pt-side') && el.querySelector('.fixed')) ||
        (!el.matches(priority) &&
          (el.classList.contains('fixed') ||
            el.closest('.card.fixed') ||
            el.querySelector('.fixed, .ProseMirror, .dt-scroll, [data-virtualized]') ||
            el.parentElement?.closest(pane + ', ' + overlay)))
      )
        continue
      const width = el.offsetWidth
      const height = el.offsetHeight
      if (width < 32 || height < 24 || height > Math.max(2400, 2 * window.innerHeight)) continue
      const { w, h } = panelMapSize(width, height)
      const area = 2 * w * h
      const cost = w * h <= 12000 ? 0.5 : 1
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 16
      const key = el.matches(mapSurface) ? [width, height, radius].join('/') : null
      if (!key || !textures.has(key)) {
        if (slots + cost > maxSurfaces || area + pixels > budget) {
          atLimit = true
          continue
        }
        if (key) textures.add(key)
        slots += cost
        pixels += area
      }
      targets.set(el, { width, height, radius, key })
    }
    for (const [el, old] of mounted) {
      const next = targets.get(el)
      if (
        !next ||
        next.width !== old.width ||
        next.height !== old.height ||
        next.radius !== old.radius ||
        next.key !== old.key
      )
        remove(el)
    }
    for (const [el, size] of targets) {
      if (mounted.has(el)) continue
      const cached = size.key && shared.get(size.key)
      const filter =
        cached?.filter ||
        optics.panel(
          size.width,
          size.height,
          size.radius,
          el.matches(overlay) ? 'overlay' : el.matches(frame) ? 'rail' : 'content',
        )
      if (!filter) continue
      if (cached) cached.users++
      else if (size.key) shared.set(size.key, { filter, users: 1 })
      el.style.setProperty('--panel-lens', 'url(#' + filter.id + ')')
      el.setAttribute(
        'data-panel-lens',
        size.key ? 'map' : el.matches(overlay) ? 'overlay' : 'content',
      )
      mounted.set(el, { ...size, filter })
    }
  }
  function schedule() {
    if (pending || recovery || stopped) return
    pending = window.setTimeout(layout, 90)
  }
  const boxes = new ResizeObserver(schedule)
  const visibility = new IntersectionObserver((entries) => {
    let entering = false
    for (const item of entries) {
      const el = item.target
      if (item.isIntersecting && candidates.has(el)) {
        entering ||= !visible.has(el)
        visible.add(el)
      } else visible.delete(el)
    }
    // A newly visible page shouldn't display a second, delayed border.
    // Keep the debounce for resizing and scrolling existing surfaces.
    if (entering && (!lastScroll || performance.now() - lastScroll >= 105)) {
      clearTimeout(pending)
      layout()
    } else schedule()
  })
  function add(el) {
    // Loading placeholders are replaced, never promoted to live cards.
    if (
      candidates.has(el) ||
      el.closest(
        '.gx-leaving, [role="status"][aria-busy="true"], .ProseMirror, .dt-scroll, [data-virtualized]',
      )
    )
      return
    candidates.add(el)
    boxes.observe(el)
    visibility.observe(el)
  }
  function drop(el) {
    candidates.delete(el)
    visible.delete(el)
    boxes.unobserve(el)
    visibility.unobserve(el)
    if (mounted.has(el)) {
      remove(el)
      // A portal can displace a card without resizing it. If another lens
      // was waiting, reclaim the freed budget once before the next paint.
      if (atLimit && !recovery) {
        clearTimeout(pending)
        pending = 0
        recovery = requestAnimationFrame(layout)
      }
    }
  }
  const tree = new MutationObserver((records) => {
    if (stopped) return
    // Ignore animated SVG paths, text updates and virtual grid cells.
    let removed = false
    for (const record of records) {
      if (
        !(record.target instanceof HTMLElement) ||
        record.target.closest('.dt-scroll, [data-chart-body], .ProseMirror, [data-virtualized]')
      )
        continue
      if (record.removedNodes.length && !removed)
        removed = Array.from(record.removedNodes).some((node) => node instanceof HTMLElement)
      for (const el of record.addedNodes) {
        if (!(el instanceof HTMLElement)) continue
        if (el.matches(selector)) add(el)
        if (el.childElementCount) el.querySelectorAll(selector).forEach(add)
      }
    }
    if (removed) for (const el of candidates) if (!el.isConnected) drop(el)
  })
  // Radix portals are siblings of the app root. Filter additions before
  // observing sizes so an icon, canvas or tooltip cannot create a lens.
  const root = document.body
  if (root) {
    root.querySelectorAll(selector).forEach(add)
    tree.observe(root, { subtree: true, childList: true })
    root.addEventListener('scroll', onScroll, true)
  }
  return () => {
    stopped = true
    root?.removeEventListener('scroll', onScroll, true)
    clearTimeout(pending)
    cancelAnimationFrame(recovery)
    visibility.disconnect()
    boxes.disconnect()
    tree.disconnect()
    for (const el of mounted.keys()) remove(el)
    visible.clear()
    candidates.clear()
  }
}
