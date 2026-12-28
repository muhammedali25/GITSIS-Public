import chromeStyles from './officeChrome.css?inline'
import { officeIconStyles } from './officeIcons.js'
import { suppressBrowserMenu } from '../ui/actionContext.js'

// Only the same-origin editor frame receives these variables. Never set
// document formatting, cell colours or fonts on the saved content.
const groups = {
  bg: ['canvas-background', 'background-loader', 'canvas-ruler-margins-background'],
  surface: [
    'background-normal',
    'background-pane',
    'background-toolbar-additional',
    'background-toolbar-tab',
    'background-fill-input',
    'canvas-content-background',
  ],
  'surface-2': [
    'background-pane-additional',
    'background-toolbar',
    'toolbar-header-document',
    'background-statusbar',
    'canvas-ruler-background',
    'background-notification-popover',
    'background-contrast-popover',
    'background-menu',
    'background-dialog',
    'background-toolbar-header',
    'background-fill-input-readonly',
    'background-fill-input-disabled',
    'background-fill-button',
  ],
  'surface-3': [
    'highlight-dropdown-item-hover',
    'highlight-menu-item-hover',
    'highlight-button-hover',
    'highlight-fill-button-hover',
    'highlight-header-button-hover',
    'highlight-header-input-hover',
    'highlight-category-button-hover',
  ],
  line: [
    'border-toolbar',
    'border-toolbar-z-clear',
    'border-contrast-popover',
    'border-sidemenu',
    'border-divider',
    'border-editor-sdk',
    'border-fill-input',
    'border-fill-input-readonly',
    'border-fill-input-disabled',
    'border-regular-control',
    'canvas-page-border',
    'canvas-ruler-border',
    'canvas-scroll-thumb-border',
  ],
  field: [
    'canvas-scroll-thumb',
    'canvas-high-contrast-disabled',
    'canvas-ruler-handle-border-disabled',
  ],
  text: [
    'text-normal',
    'text-fill-input',
    'text-toolbar-header',
    'icon-toolbar-header',
    'text-toolbar-header-on-background-document',
    'icon-normal',
    'canvas-high-contrast',
  ],
  'text-2': [
    'text-menu',
    'text-secondary',
    'text-fill-input-readonly',
    'canvas-ruler-mark',
    'canvas-ruler-handle-border',
  ],
  'text-3': [
    'text-tertiary',
    'text-fill-input-disabled',
    'canvas-scroll-arrow',
    'canvas-scroll-thumb-hover',
    'canvas-scroll-thumb-border-hover',
  ],
  focus: ['border-control-focus', 'border-fill-input-focused', 'border-header-input-focused'],
  accent: [
    'background-primary-dialog-button',
    'background-accent-button',
    'text-link',
    'text-link-active',
    'border-toolbar-active-panel-top',
    'border-toolbar-active-tab',
    'border-preview-select',
    'border-preview-hover',
    'border-button-pressed-focus',
    'highlight-toolbar-tab-underline-document',
    'highlight-header-tab-underline-document',
    'canvas-scroll-thumb-pressed',
    'canvas-scroll-thumb-border-pressed',
    'canvas-scroll-arrow-pressed',
    'icon-blue-primary',
  ],
  'accent-2': [
    'highlight-primary-dialog-button-hover',
    'highlight-primary-dialog-button-pressed',
    'text-link-hover',
    'text-link-visited',
  ],
  'accent-fg': ['text-inverse'],
  'accent-soft': [
    'highlight-button-pressed',
    'highlight-button-pressed-hover',
    'highlight-header-button-pressed',
    'highlight-header-input-pressed',
    'highlight-fill-button-pressed',
    'highlight-category-button-pressed',
  ],
  'accent-soft-fg': ['text-normal-pressed', 'icon-normal-pressed', 'canvas-scroll-arrow-hover'],
  ok: ['icon-success'],
  err: ['icon-red'],
  warn: ['icon-warning'],
}

export function officeDocument(frame) {
  try {
    const doc = frame?.contentDocument
    if (
      doc?.location.origin === window.location.origin &&
      doc.location.pathname.startsWith('/euro-office/')
    )
      return doc
  } catch {
    // The frame may be navigating or have been removed.
  }
  return null
}

function palette(doc, spreadsheet) {
  const source = getComputedStyle(document.documentElement)
  const colours = {}
  function write(key, value) {
    for (const node of [doc.documentElement, doc.body]) node?.style.setProperty('--' + key, value)
  }
  for (const [name, targets] of Object.entries(groups)) {
    const raw = source.getPropertyValue('--ui-' + name).trim()
    if (!/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/.test(raw)) continue
    const channels = raw.split(/\s+/).map(Number)
    if (channels.some((n) => n > 255)) continue
    colours[name] = channels
    const value = 'rgb(' + channels.join(', ') + ')'
    write('gitsis-' + name, value)
    for (const key of targets) {
      // Keep the native grid, selection, charts and colour swatches intact.
      if (spreadsheet && (key.startsWith('canvas-') || key.endsWith('-document'))) continue
      write(key, value)
    }
  }
  // Rem tabanlı yarıçap belirteci yoksa (öbür temalar) editörün bugünkü ölçüsü kalır.
  const radius = (name, fallback) => {
    const rem = /^([\d.]+)rem$/.exec(source.getPropertyValue('--ui-r-' + name).trim())
    return rem ? rem[1] * 16 + 'px' : fallback
  }
  const font = getComputedStyle(document.body).fontFamily
  if (font) write('font-family-base-custom', font)
  for (const key of [
    'button-base',
    'button-normal',
    'button-toolbar',
    'form-control',
    'dataview-item',
  ])
    write('border-radius-' + key, radius('md', '6px'))
  write('border-radius-dropdown-menu', radius('lg', '9px'))
  write('border-radius-window', radius('2xl', '12px'))
  return colours
}

// DocumentServer 9.3.9 hardcodes grey in its *screen* getters, even after
// asc_setSkin. Scope the two overrides to this editor instance and lifetime.
// The native dark renderer handles text, caret, shapes and selection itself.
function tintPaper(api, colours) {
  if (!api || !colours.surface || !colours.line || !Object.isExtensible(api)) return
  const [R, G, B] = colours.surface
  const edge = 'rgb(' + colours.line.join(', ') + ')'
  const undo = []
  function wrap(name, colour) {
    const original = api[name]
    if (typeof original !== 'function') return
    const own = Object.getOwnPropertyDescriptor(api, name)
    if (own && !own.configurable) return
    const paint = function (...args) {
      return this.isDarkMode ? colour() : original.apply(this, args)
    }
    Object.defineProperty(api, name, { configurable: true, writable: true, value: paint })
    undo.push(() => {
      if (api[name] !== paint) return
      if (own) Object.defineProperty(api, name, own)
      else delete api[name]
    })
  }
  wrap('getPageBackgroundColor', () => ({ R, G, B }))
  wrap('getPageStrokeColor', () => edge)
  return () => undo.forEach((restore) => restore())
}

export function applyOfficePalette(frame, { spreadsheet = false } = {}) {
  const doc = officeDocument(frame)
  if (!doc) return
  spreadsheet ||= doc.location.pathname.includes('/spreadsheeteditor/')
  const dark = document.documentElement.classList.contains('dark')
  const themes = doc.defaultView?.Common?.UI?.Themes
  const api = themes?.api
  let restore
  try {
    // When switching themes, also change the native icon set and contrast.
    if (themes?.isDarkTheme && themes.isDarkTheme() !== dark)
      themes.setTheme?.(dark ? 'theme-dark' : 'theme-light')
    const colours = palette(doc, spreadsheet)
    if (spreadsheet) return
    if (dark) restore = tintPaper(api, colours)
    if (themes?.getThemeColors) api?.asc_setSkin?.(themes.getThemeColors())
    // Last flag prevents persisting the paper mode as a user preference.
    if (themes?.setContentTheme) themes.setContentTheme(dark ? 'dark' : 'light', true, false)
    else api?.asc_setContentDarkMode?.(dark)
    api?.updateDarkMode?.()
  } catch {
    // A different SDK version must never block opening, saving or closing.
    palette(doc, spreadsheet)
  }
  return restore
}

/** Ctrl+P in the editor frame. The editor's own printout has no marking and leaves no record. */
export const isPrintKey = (event) =>
  (event.ctrlKey || event.metaKey) &&
  !event.altKey &&
  (event.code === 'KeyP' || event.key?.toLowerCase() === 'p')

/** Ctrl+S. Only the letter counts, because its key sits elsewhere on a Turkish F keyboard. */
export const isSaveKey = (event) =>
  (event.ctrlKey || event.metaKey) &&
  !event.altKey &&
  !event.shiftKey &&
  event.key?.toLowerCase() === 's'

function captureKeys(view, { onPrint, onSave }) {
  const key = (event) => {
    const run = isPrintKey(event) ? onPrint : isSaveKey(event) ? onSave : null
    if (!run) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) run()
  }
  view.addEventListener('keydown', key, true)
  return () => view.removeEventListener('keydown', key, true)
}

export function bindOfficeTheme(
  frame,
  { loading = false, spreadsheet = false, onPrint, onSave } = {},
) {
  const doc = officeDocument(frame)
  if (!doc) return
  spreadsheet ||= doc.location.pathname.includes('/spreadsheeteditor/')
  doc.body?.classList.add('gitsis-office')
  // Context-menu events in the embedded editor never bubble to the app window.
  const releaseMenu = doc.defaultView && suppressBrowserMenu(doc.defaultView)
  const releaseKeys = doc.defaultView && captureKeys(doc.defaultView, { onPrint, onSave })
  // The injected styles and icons target the text editor's toolbar and style gallery.
  const sheet = !spreadsheet && doc.createElement?.('style')
  if (sheet) {
    sheet.textContent = chromeStyles + '\n' + officeIconStyles
    doc.head?.appendChild(sheet)
  }
  // The editor calls a copy it sent to the server "saved". GİTSİS shows the real state below it.
  const status = doc.createElement?.('style')
  if (status) {
    status.textContent = '.statusbar #label-action { display: none !important }'
    doc.body?.appendChild?.(status)
  }
  let restore
  let pending = false
  let closed = false
  const apply = () => {
    if (closed || officeDocument(frame) !== doc) return
    if (!doc.body?.classList.contains('gitsis-office')) doc.body?.classList.add('gitsis-office')
    // Do not touch the renderer until the editor announces a ready document.
    if (loading) {
      palette(doc, spreadsheet)
      return
    }
    restore?.()
    restore = applyOfficePalette(frame, { spreadsheet })
  }
  const schedule = () => {
    if (pending || closed) return
    pending = true
    queueMicrotask(() => {
      apply()
      pending = false
    })
  }
  apply()
  const observer = new MutationObserver(schedule)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style', 'data-palette'],
  })
  // A delayed SDK skin reload can replace the toolbar after onDocumentReady.
  if (doc.body) observer.observe(doc.body, { attributes: true, attributeFilter: ['class'] })
  return () => {
    closed = true
    releaseMenu?.()
    releaseKeys?.()
    observer.disconnect()
    if (sheet) sheet.remove()
    status?.remove?.()
    doc.body?.classList.remove('gitsis-office')
    restore?.()
  }
}
