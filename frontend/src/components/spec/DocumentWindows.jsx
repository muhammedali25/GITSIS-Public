import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DocumentWindowContext, DocumentShelfContext } from '../../context/DocumentWindow.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { hasDocumentChanges, registerDirty } from '../../utils/unsavedChanges.js'
import { ConfirmModal } from '../common/ConfirmModal.jsx'
import CollectionsPendingGate from '../shell/CollectionsPendingGate.jsx'
import SpecDocument from '../../pages/spec/SpecDocument.jsx'
import '../../styles/document-windows.css'
import useMapTransition from './useMapTransition.js'

const draftSelector = '[data-unsaved-draft="true"]'
const noNavigate = () => {}
// Motion changes the outer surface. The editor still observes its live session,
// authorization, data and location contexts independently of this boundary.
const WindowEditor = memo(SpecDocument)

function restoreScroll(host, offsets) {
  for (const [element, top, left] of offsets) {
    if (!host.contains(element)) continue
    element.scrollTop = top
    element.scrollLeft = left
  }
}

// Reuse the paused, inert editor at its original size. No image copy, file,
// new editor session, document fetch or preview text in browser storage.
function pausedView(host, size, offsets) {
  if (
    !host?.isConnected ||
    !host.hidden ||
    host.dataset.windowFlight ||
    !size.width ||
    !size.height
  )
    return
  return {
    ...size,
    // Keep the preview border and paused editor in one stacking context.
    layer: host.parentElement,
    display(rect) {
      if (!host.hidden || !host.isConnected || host.dataset.windowFlight) return
      const scale = Math.min(rect.width / size.width, rect.height / size.height)
      const token = String(performance.now())
      host.dataset.windowPeek = token
      const vars = {
        '--peek-width': size.width + 'px',
        '--peek-height': size.height + 'px',
        '--peek-x': rect.left + 'px',
        '--peek-y': rect.top + 'px',
        '--peek-scale': scale,
        '--doc-canvas-x': -size.left + 'px',
        '--doc-canvas-y': -size.top + 'px',
      }
      for (const [key, value] of Object.entries(vars)) host.style.setProperty(key, value)
      restoreScroll(host, offsets)
      return () => {
        if (host.dataset.windowPeek !== token) return
        delete host.dataset.windowPeek
        for (const key of Object.keys(vars)) host.style.removeProperty(key)
      }
    },
  }
}

// Keep the actual editor mounted. React state, selection, history and both scroll
// panes belong to this slot and never get copied into the URL or browser storage.
const DocumentSlot = memo(function DocumentSlot({
  id,
  search,
  paused,
  activeRef,
  direction,
  style,
  onNavigate,
  onPark,
  onDismiss,
  updateDirty,
  pending,
}) {
  const hostRef = useRef(null)
  const { t } = useLang()
  const previouslyPaused = useRef(false)
  const lastFocus = useRef(null)
  const caret = useRef(null)
  const offsets = useRef([])
  const minimize = useCallback(
    (doc) => {
      const host = hostRef.current
      if (!host || host.hidden || doc.id !== id) return
      const selected = host.ownerDocument.getSelection()
      const field = lastFocus.current
      caret.current = null
      if (
        selected?.rangeCount &&
        field?.isContentEditable &&
        field.contains(selected.anchorNode) &&
        field.contains(selected.focusNode)
      ) {
        caret.current = { range: selected.getRangeAt(0).cloneRange() }
      } else if (field && field.selectionStart != null) {
        caret.current = {
          start: field.selectionStart,
          end: field.selectionEnd,
          direction: field.selectionDirection,
        }
      }
      const panes = host.querySelectorAll(
        '[data-window-scroll], [role="grid"], .overflow-auto, .overflow-y-auto, .overflow-x-auto, textarea, input, [contenteditable]',
      )
      offsets.current = []
      for (const pane of panes) {
        const { scrollTop, scrollLeft } = pane
        if (scrollTop || scrollLeft) offsets.current.push([pane, scrollTop, scrollLeft])
      }
      const { left, top } = host.getBoundingClientRect()
      const size = { width: host.offsetWidth, height: host.offsetHeight, left, top }
      onPark({
        id,
        search,
        code: doc.code || doc.documentNumber,
        preview: () => pausedView(hostRef.current, size, offsets.current),
        title: doc.title,
        dirty: Boolean(host.querySelector(draftSelector)) || hasDocumentChanges(hostRef),
      })
    },
    [id, search, onPark],
  )
  const close = useCallback(
    (doc) => {
      const host = hostRef.current
      if (!host || host.hidden) return
      onDismiss({
        id,
        title: doc.title,
        code: doc.code,
        dirty: Boolean(host.querySelector(draftSelector)) || hasDocumentChanges(hostRef),
      })
    },
    [id, onDismiss],
  )

  useLayoutEffect(() => {
    const host = hostRef.current
    let afterLayout
    if (!paused && previouslyPaused.current) {
      const focus = lastFocus.current
      // useMapTransition focuses the window once it lands. Focusing the same
      // host while the preview is changing size forces an extra editor layout.
      // Restore an actual field immediately so typing and selection still work.
      const restoreTarget = focus && focus !== host && host.contains(focus)
      if (
        restoreTarget &&
        direction === 'in' &&
        !caret.current &&
        typeof ResizeObserver === 'function'
      ) {
        // Selection-only rows do not need an immediate caret. Wait until the
        // preview is back to full size before focusing the selected row.
        const doc = host.ownerDocument
        const previous = doc.activeElement
        afterLayout = new ResizeObserver(() => {
          afterLayout.disconnect()
          if (host.hidden || !host.isConnected || !host.contains(focus)) return
          if (doc.activeElement === previous || doc.activeElement === doc.body)
            focus.focus({ preventScroll: true })
        })
        afterLayout.observe(host)
      } else if (restoreTarget) {
        focus.focus({ preventScroll: true })
        const saved = caret.current
        if (saved?.range && focus.contains(saved.range.commonAncestorContainer)) {
          const selected = host.ownerDocument.getSelection()
          selected?.removeAllRanges()
          selected?.addRange(saved.range)
        } else if (saved?.start != null && focus.selectionStart != null) {
          focus.setSelectionRange(saved.start, saved.end, saved.direction)
        }
      } else if (direction !== 'in') host.focus({ preventScroll: true })
      restoreScroll(host, offsets.current)
      offsets.current = []
      caret.current = null
    }
    if (paused && !previouslyPaused.current && direction === 'out') {
      restoreScroll(host, offsets.current)
    }
    previouslyPaused.current = paused
    return () => afterLayout?.disconnect()
  }, [paused, direction])

  useLayoutEffect(() => {
    if (paused) return
    activeRef.current = hostRef.current
    return () => {
      activeRef.current = null
    }
  }, [activeRef, paused])

  // Several inline comment boxes only expose data-unsaved-draft. Cover these as
  // well as forms using useUnsavedGuard, including when the browser tab closes.
  useLayoutEffect(() => {
    const host = hostRef.current
    let release
    let dirty = false
    const warn = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    const sync = () => {
      const next = Boolean(host.querySelector(draftSelector))
      if (next === dirty) return
      dirty = next
      if (dirty) {
        release = registerDirty(hostRef)
        window.addEventListener('beforeunload', warn)
      } else {
        release?.()
        release = null
        window.removeEventListener('beforeunload', warn)
      }
      if (host.hidden) updateDirty(id, dirty || hasDocumentChanges(hostRef))
    }
    const containsDraft = (node) =>
      node.nodeType === 1 && (node.matches(draftSelector) || node.querySelector(draftSelector))
    const observer = new MutationObserver((records) => {
      if (
        records.some(
          (record) =>
            record.type === 'attributes' ||
            [...record.addedNodes, ...record.removedNodes].some(containsDraft),
        )
      )
        sync()
    })
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-unsaved-draft'],
    })
    sync()
    return () => {
      observer.disconnect()
      release?.()
      window.removeEventListener('beforeunload', warn)
    }
  }, [id, updateDirty])

  const navigate = paused ? noNavigate : onNavigate
  const session = useMemo(
    () => ({ hostRef, paused, search, minimize, close, onNavigate: navigate }),
    [paused, search, minimize, close, navigate],
  )
  return (
    <div
      ref={hostRef}
      hidden={paused}
      inert={paused ? '' : undefined}
      tabIndex={-1}
      className="gx-doc-window"
      data-window-flight={direction}
      style={style}
      onFocusCapture={(event) => {
        if (
          event.currentTarget.contains(event.target) &&
          !event.target.closest('[data-window-action]')
        )
          lastFocus.current = event.target
      }}
    >
      <DocumentWindowContext.Provider value={session}>
        <CollectionsPendingGate pending={!paused && pending} label={t('app.loading')}>
          <WindowEditor onNavigate={navigate} />
        </CollectionsPendingGate>
      </DocumentWindowContext.Provider>
    </div>
  )
})

// The parent keys this component by project, user and read access. Nothing from
// one permission scope is retained on a switch to another.
export default function DocumentWindows({
  active,
  MapPage,
  mapActive,
  search,
  pending,
  onNavigate,
  setPage,
  children,
}) {
  const [parked, setParked] = useState([])
  const [closing, setClosing] = useState(null)
  const minimizing = useRef(null)
  const { t, lang } = useLang()
  const params = new URLSearchParams(search)
  const id = active ? params.get('doc') || '' : null
  const { mapRef, activeRef, backdrop, outgoing, enter, leave } = useMapTransition(id, mapActive)
  const returning = active && parked.find((entry) => entry.id === id)
  const reopen = returning && [...params.keys()].every((key) => key === 'doc')
  const currentSearch = reopen ? returning.search : search.replace(/^\?/, '')
  const current = active ? { id, search: currentSearch } : null
  const minimized = useMemo(
    () => (id === null ? parked : parked.filter((entry) => entry.id !== id)),
    [parked, id],
  )
  const slots = current ? [current, ...minimized] : [...minimized]
  // A close has no shelf entry. Keep the same inert slot only until it lands.
  if (outgoing && !outgoing.dock && !slots.some((doc) => doc.id === outgoing.id)) {
    slots.push(outgoing)
  }
  // Shelf order changes on every restore. Moving even a keyed slot in the DOM
  // can reload an embedded Office frame. Only insert/remove slots, never move
  // the surviving editors relative to one another.
  slots.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  useLayoutEffect(() => {
    // The router can defer the map navigation. While the outgoing document
    // is still active, its new shelf entry is not a request to restore it.
    if (minimizing.current === id && id !== null) return
    minimizing.current = null
    if (!returning) return
    if (reopen && currentSearch !== search.replace(/^\?/, '')) {
      setPage('spec-document', currentSearch, { replace: true })
      return
    }
    setParked((list) => list.filter((entry) => entry.id !== id))
  }, [id, returning, currentSearch, reopen, search, setPage])

  const showMap = useCallback(() => {
    setPage('spec-documents', 'view=diagram', { replace: true })
  }, [setPage])
  const park = useCallback(
    (next) => {
      leave(next.id, next.search, true)
      minimizing.current = next.id
      setParked((list) => [next, ...list.filter((other) => other.id !== next.id)])
      showMap()
    },
    [leave, showMap],
  )
  const updateDirty = useCallback((key, dirty) => {
    setParked((list) => {
      const index = list.findIndex((entry) => entry.id === key)
      if (index === -1 || list[index].dirty === dirty) return list
      const next = list.slice()
      next[index] = { ...list[index], dirty }
      return next
    })
  }, [])
  const discard = useCallback(
    (entry) => {
      setClosing(null)
      setParked((list) => list.filter((doc) => doc.id !== entry.id))
      if (entry.id === id) {
        leave(id, currentSearch, false)
        showMap()
      }
    },
    [id, currentSearch, leave, showMap],
  )
  const dismiss = useCallback(
    (entry) => {
      if (entry.dirty) setClosing(entry)
      else discard(entry)
    },
    [discard],
  )
  // The flight ending must not invalidate DocumentMap through its shelf context.
  const shelf = useMemo(() => {
    return {
      entries: minimized,
      onRestore(key) {
        const entry = minimized.find((doc) => doc.id === key)
        if (!entry) return
        enter(key, true, minimized)
        setPage('spec-document', entry.search)
      },
      onClose(key) {
        const entry = minimized.find((doc) => doc.id === key)
        if (entry) dismiss(entry)
      },
    }
  }, [minimized, enter, setPage, dismiss])
  const backdropShelf = useMemo(
    () =>
      backdrop && {
        entries: backdrop.entries,
        backdrop: true,
        onRestore: noNavigate,
        onClose: noNavigate,
      },
    [backdrop],
  )
  const navigateFromMap = useCallback(
    (page, query, ...args) => {
      if (page === 'spec-document') {
        enter(new URLSearchParams(query).get('doc'), false, minimized)
      }
      return onNavigate(page, query, ...args)
    },
    [enter, minimized, onNavigate],
  )
  const navigate = backdrop ? noNavigate : navigateFromMap
  const showMapPage = Boolean(MapPage && (mapActive || backdrop))
  const mapPage = useMemo(
    () => (showMapPage ? <MapPage onNavigate={navigate} /> : null),
    [MapPage, showMapPage, navigate],
  )
  return (
    <DocumentShelfContext.Provider value={backdropShelf || shelf}>
      {children}
      {mapPage && (
        <div
          ref={mapRef}
          className="gx-window-map"
          inert={backdrop || outgoing ? '' : undefined}
          data-window-backdrop={backdrop ? '' : undefined}
          data-window-landing={outgoing?.dock ? outgoing.id : undefined}
          style={backdrop?.style}
        >
          {mapPage}
        </div>
      )}
      {slots.map((entry) => (
        <DocumentSlot
          key={entry.id}
          id={entry.id}
          search={entry.search}
          paused={entry.id !== id}
          activeRef={activeRef}
          direction={
            entry.id === outgoing?.id ? 'out' : entry.id === backdrop?.id ? 'in' : undefined
          }
          style={entry.id === outgoing?.id ? outgoing.style : undefined}
          pending={entry.id === id && pending}
          onNavigate={entry.id === id ? onNavigate : noNavigate}
          onPark={entry.id === id ? park : noNavigate}
          onDismiss={entry.id === id ? dismiss : noNavigate}
          updateDirty={updateDirty}
        />
      ))}
      {closing && (
        <ConfirmModal
          open
          title={lang === 'en' ? 'Close Document?' : 'Doküman Kapatılsın Mı?'}
          message={
            lang === 'en'
              ? 'Closing this document will discard its unsaved changes and comment drafts.'
              : 'Bu dokümanı kapatırsanız kaydetmediğiniz değişiklikler ve göndermediğiniz yorumlar silinecek.'
          }
          confirmLabel={lang === 'en' ? 'Discard And Close' : 'Kaydetmeden Kapat'}
          cancelLabel={t('unsaved.keep')}
          onClose={() => setClosing(null)}
          onConfirm={() => discard(closing)}
        >
          <p className="break-words text-sm font-semibold text-ui-text">
            {closing.code} · {closing.title}
          </p>
        </ConfirmModal>
      )}
    </DocumentShelfContext.Provider>
  )
}
