// ============================================================================
//  shortcuts.js — Genel klavye kısayolları (05 §4.4). Tek tuşlu kısayollar odak
//  bir metin alanındayken ya da bir iletişim kutusu açıkken ÇALIŞMAZ; Ctrl/⌘ K
//  her yerde çalışır. `g` + harf iki adımlıdır (1,5 sn içinde ikinci tuş).
// ============================================================================
import { useEffect, useRef } from 'react'
import { WORKSPACES, workspaceForShortcut } from './workspaces.js'
import { WRITING_SHORTCUT_GROUP } from '../spec/writing/writingShortcuts.js'

export const G_TIMEOUT_MS = 1500

/** Tuş başlığı (kbd): tek harf arayüz dilinde büyütülür — Türkçede 'i' -> 'İ' (noktasız 'I' değil). */
export const keyCap = (key, lang) =>
  key.length === 1 ? key.toLocaleUpperCase(lang === 'en' ? 'en' : 'tr') : key

/** Odak yazı yazılan bir öğede mi? (kısayollar yutulmamalı) */
export function isTypingTarget(el) {
  if (!el || el === document.body) return false
  const tag = el.tagName
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase()
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color'].includes(
      type,
    )
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (el.isContentEditable) return true
  // jsdom / eski ortamlarda isContentEditable yoktur: öznitelikle de bak (zengin metin editörü).
  if (el.closest?.('[contenteditable]:not([contenteditable="false"])')) return true
  const role = el.getAttribute?.('role')
  return role === 'textbox' || role === 'combobox' || role === 'searchbox'
}

/** Açık bir iletişim kutusu (modal, komut paleti) var mı? */
export function dialogIsOpen() {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))
}

/**
 * Genel kısayolları bağlar.
 * handlers: { onPalette, onHelp, onWorkspace(ws), onToggleRail }
 */
export function useShellShortcuts(enabled, handlers) {
  const h = useRef(handlers)
  h.current = handlers
  useEffect(() => {
    if (!enabled) return undefined
    let pendingG = null
    const clearG = () => {
      if (pendingG) clearTimeout(pendingG)
      pendingG = null
    }
    const onKey = (e) => {
      if (e.defaultPrevented) return
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        clearG()
        h.current.onPalette?.()
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'F1' && !e.shiftKey && h.current.onGuide && !dialogIsOpen()) {
        e.preventDefault()
        clearG()
        if (!e.repeat) h.current.onGuide()
        return
      }
      if (isTypingTarget(e.target) || dialogIsOpen()) {
        clearG()
        return
      }
      if (pendingG) {
        clearG()
        const ws = workspaceForShortcut(e.key)
        if (ws) {
          e.preventDefault()
          h.current.onWorkspace?.(ws)
        }
        return
      }
      if (e.key === 'g') {
        pendingG = setTimeout(clearG, G_TIMEOUT_MS)
      } else if (e.key === '?') {
        e.preventDefault()
        h.current.onHelp?.()
      } else if (e.key === '[') {
        e.preventDefault()
        h.current.onToggleRail?.()
      }
    }
    // Ctrl+F aramayı açar. Doküman ve ürün ağacı onu kendi arama alanına götürür; onlar önce işlesin
    // diye en dışta dinlenir. Açık pencerede tarayıcının "sayfada bul"u kalır.
    const onFind = (e) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      if (e.key !== 'f' && e.key !== 'F') return
      if (dialogIsOpen()) {
        if (e.target.closest?.('[data-testid="command-palette"]')) e.preventDefault()
        return
      }
      e.preventDefault()
      clearG()
      h.current.onPalette?.()
    }
    document.addEventListener('keydown', onKey)
    window.addEventListener('keydown', onFind)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('keydown', onFind)
      clearG()
    }
  }, [enabled])
}

// --- Sayfaya özgü gruplar (U23) -----------------------------------------------------------------
// Bir sayfa açıkken kendi grubunu kaydeder (ör. belge sayfası 'document'); "?" listesi yalnız açık
// sayfaların gruplarını gösterir.
const activePages = new Map()
const pageListeners = new Set()
const notifyPages = () => pageListeners.forEach((fn) => fn())

/** Açık sayfaların grup kimlikleri. */
export function activePageShortcuts() {
  return [...activePages.keys()]
}

/** Kayıt değişince `fn` çağrılır; dönüş aboneliği kaldırır. */
export function subscribePageShortcuts(fn) {
  pageListeners.add(fn)
  return () => pageListeners.delete(fn)
}

/** Sayfa bağlıyken `id` grubunu "?" listesine ekler. */
export function usePageShortcuts(id, enabled = true) {
  useEffect(() => {
    if (!enabled || !id) return undefined
    activePages.set(id, (activePages.get(id) || 0) + 1)
    notifyPages()
    return () => {
      const n = (activePages.get(id) || 1) - 1
      if (n > 0) activePages.set(id, n)
      else activePages.delete(id)
      notifyPages()
    }
  }, [id, enabled])
}

// Belge sayfası (pages/spec/SpecDocument.jsx): her satır o sayfanın klavye işleyicisinde vardır.
// Tek tuşlular yalnız Yaz görünümünde ve odak bir metin alanında değilken çalışır.
const DOCUMENT_GROUP = {
  id: 'document',
  titleKey: 'shell.sc.group.document',
  items: [
    { keys: ['j'], labelKey: 'spec.sc.next' },
    { keys: ['k'], labelKey: 'spec.sc.prev' },
    { keys: ['Enter'], labelKey: 'spec.sc.edit' },
    { keys: ['Tab'], labelKey: 'spec.act.indent' },
    { keys: ['Shift', 'Tab'], labelKey: 'spec.act.outdent' },
    { keys: ['Alt', '↑'], labelKey: 'spec.sc.moveUp' },
    { keys: ['Alt', '↓'], labelKey: 'spec.sc.moveDown' },
    { keys: ['Delete'], labelKey: 'spec.sc.remove' },
    { keys: ['n'], labelKey: 'spec.sc.add' },
    { keys: ['Space'], labelKey: 'spec.sc.check' },
    { keys: ['Ctrl', 'F'], labelKey: 'spec.sc.search' },
    { keys: ['Ctrl', 'H'], labelKey: 'spec.sc.replace' },
    { keys: ['Ctrl', 'Shift', 'F'], labelKey: 'spec.sc.focus' },
    { keys: ['Esc'], labelKey: 'shell.sc.closePanel' },
  ],
}

// Kayıt listesi + yan panel (components/shell/useRecordPanel.js).
const TABLE_GROUP = {
  id: 'table',
  items: [
    { keys: ['j'], labelKey: 'shell.sc.next' },
    { keys: ['k'], labelKey: 'shell.sc.prev' },
    { keys: ['Enter'], labelKey: 'shell.sc.open' },
    { keys: ['Esc'], labelKey: 'shell.sc.closePanel' },
  ],
}

// Doküman listesi (pages/spec/SpecDocuments.jsx): yan paneli yoktur, Esc bir şey yapmaz.
const DOC_LIST_GROUP = {
  id: 'docList',
  items: [
    { keys: ['j'], labelKey: 'shell.sc.next' },
    { keys: ['k'], labelKey: 'shell.sc.prev' },
    { keys: ['Enter'], labelKey: 'shell.sc.open' },
  ],
}

// Belge haritası (yalnız harita odaktayken; ayrıntı haritanın "?" listesinde).
const DOCMAP_GROUP = {
  id: 'docmap',
  titleKey: 'dmap.sc.group',
  items: [
    { keys: ['Ctrl', 'Z'], labelKey: 'dmap.sc.undo' },
    { keys: ['Ctrl', 'Y'], labelKey: 'dmap.sc.redo' },
    { keys: ['Ctrl', 'A'], labelKey: 'dmap.sc.all' },
    { keys: ['L'], labelKey: 'dmap.sc.link' },
    { keys: ['Shift', 'F10'], labelKey: 'dmap.sc.menu' },
    { keys: ['F'], labelKey: 'dmap.sc.full' },
  ],
}

// Ürün ağacı sayfası (pages/productTree): tuval odaktayken (role=tree) ve sayfa genelinde.
export const PRODUCT_TREE_GROUP = {
  id: 'productTree',
  titleKey: 'pt.sc.group',
  items: [
    { keys: ['←', '→', '↑', '↓'], labelKey: 'pt.sc.nav' },
    { keys: ['Enter'], labelKey: 'pt.sc.open' },
    { keys: ['Insert'], labelKey: 'pt.sc.add' },
    { keys: ['F2'], labelKey: 'pt.sc.rename' },
    { keys: ['Delete'], labelKey: 'pt.sc.delete' },
    { keys: ['Alt', '←', '→'], labelKey: 'pt.sc.reorder' },
    { keys: ['Alt', '↑', '↓'], labelKey: 'pt.sc.indent' },
    { keys: ['Shift', 'F10'], labelKey: 'pt.sc.menu' },
    { keys: ['Ctrl', 'F'], labelKey: 'pt.sc.search' },
    { keys: ['F'], labelKey: 'pt.sc.full' },
    { keys: ['Ctrl', 'Z'], labelKey: 'pt.sc.undo' },
    { keys: ['Ctrl', 'Y'], labelKey: 'pt.sc.redo' },
    { keys: ['Space'], labelKey: 'pt.sc.pan' },
    { keys: ['Ctrl', 'Wheel'], labelKey: 'pt.sc.zoom' },
  ],
}

// Değişiklikler paneli (components/spec/changes/ChangesPanel.jsx): yalnız odak paneldeyken.
const CHANGES_GROUP = {
  id: 'changes',
  titleKey: 'bd.sc.group',
  items: [
    { keys: ['j'], labelKey: 'bd.sc.next' },
    { keys: ['k'], labelKey: 'bd.sc.prev' },
    { keys: ['↓'], labelKey: 'bd.sc.next' },
    { keys: ['↑'], labelKey: 'bd.sc.prev' },
    { keys: ['a'], labelKey: 'bd.sc.accept' },
    { keys: ['r'], labelKey: 'bd.sc.reject' },
    { keys: ['Enter'], labelKey: 'bd.sc.open' },
  ],
}

/**
 * Yardım penceresinin içeriği: [{ id, titleKey?, items: [{ keys: ['g','s'], labelKey }] }].
 * `pages`: açık sayfaların grupları (varsayılan: kayıtlı olanlar).
 */
export function shortcutGroups({ pages = activePageShortcuts() } = {}) {
  return [
    {
      id: 'general',
      items: [
        {
          keys: ['Ctrl', 'K'],
          // Doküman ve ürün ağacında Ctrl+F kendi arama alanına gider, listede orada yazar.
          also:
            pages.includes('document') || pages.includes('productTree') ? undefined : ['Ctrl', 'F'],
          labelKey: 'shell.sc.palette',
        },
        { keys: ['?'], labelKey: 'shell.sc.help' },
        { keys: ['['], labelKey: 'shell.sc.rail' },
        { keys: ['Esc'], labelKey: 'shell.sc.close' },
      ],
    },
    // Yerinde düzenleyici kısayolları: ayrı durum şeridi yoktur, yalnız burada anlatılır.
    ...(pages.includes('document') ? [DOCUMENT_GROUP, WRITING_SHORTCUT_GROUP, CHANGES_GROUP] : []),
    ...(pages.includes('productTree') ? [PRODUCT_TREE_GROUP] : []),
    {
      id: 'go',
      items: WORKSPACES.map((w) => ({
        keys: ['g', w.shortcut],
        labelKey: w.labelKey,
        goto: true,
      })),
    },
    ...(pages.includes('table') ? [TABLE_GROUP] : []),
    ...(pages.includes('docList') ? [DOC_LIST_GROUP] : []),
    ...(pages.includes('docmap') ? [DOCMAP_GROUP] : []),
  ]
}
