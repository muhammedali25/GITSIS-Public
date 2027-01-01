import {
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  DocumentWindowContext,
  DocumentShelfContext,
  WindowCommentDrafts,
} from '../../context/DocumentWindow.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { emitNotice } from '../../utils/notify.js'
import {
  documentCloser,
  hasDocumentChanges,
  holdDrafts,
  markDiscarded,
  registerDirty,
  watchDirty,
} from '../../utils/unsavedChanges.js'
import { ConfirmModal } from '../common/ConfirmModal.jsx'
import CollectionsPendingGate from '../shell/CollectionsPendingGate.jsx'
import SpecDocument from '../../pages/spec/SpecDocument.jsx'
import '../../styles/document-windows.css'
import useMapTransition from './useMapTransition.js'

const draftSelector = '[data-unsaved-draft="true"]'
const noNavigate = () => {}

// What closing this window would lose. The free-document editor keeps its
// changes on the server, so its warning must not say that they are deleted.
function closingState(hostRef, { officeClosed = false } = {}) {
  const note = Boolean(hostRef.current?.querySelector(draftSelector))
  const office = !officeClosed && hasDocumentChanges(hostRef, { office: true })
  const form = hasDocumentChanges(hostRef, { office: false, formsOnly: true })
  let kind = 'other'
  if (!form && office) kind = note ? 'officeNote' : 'office'
  else if (!form && (officeClosed || documentCloser(hostRef))) kind = 'note'
  return { dirty: note || office || form, kind }
}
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
  sessionRef,
  activeRef,
  direction,
  style,
  onNavigate,
  onPark,
  parallelEdit,
  onDismiss,
  updateDirty,
  pending,
}) {
  const hostRef = useRef(null)
  const { t } = useLang()
  const previouslyPaused = useRef(false)
  const pausedSearch = useRef(null)
  const lastFocus = useRef(null)
  const caret = useRef(null)
  const offsets = useRef([])
  const rememberCaret = useCallback(() => {
    const host = hostRef.current
    if (!host || host.hidden) return
    const selected = host.ownerDocument.getSelection()
    const field = lastFocus.current
    if (
      selected?.rangeCount &&
      field?.isContentEditable &&
      field.contains(selected.anchorNode) &&
      field.contains(selected.focusNode)
    ) {
      const range = selected.getRangeAt(0).cloneRange()
      // A Range is always ordered. Remember which end held the caret as well.
      const backward =
        !range.collapsed &&
        range.startContainer === selected.focusNode &&
        range.startOffset === selected.focusOffset
      caret.current = { range, backward }
    } else if (field && field.selectionStart != null) {
      caret.current = {
        start: field.selectionStart,
        end: field.selectionEnd,
        direction: field.selectionDirection,
      }
    }
  }, [])
  const rememberPosition = useCallback(() => {
    const host = hostRef.current
    if (!host || host.hidden) return
    rememberCaret()
    const panes = host.querySelectorAll(
      '[data-window-scroll], [role="grid"], .overflow-auto, .overflow-y-auto, .overflow-x-auto, textarea, input, [contenteditable]',
    )
    offsets.current = []
    for (const pane of panes) {
      const { scrollTop, scrollLeft } = pane
      if (scrollTop || scrollLeft) offsets.current.push([pane, scrollTop, scrollLeft])
    }
  }, [rememberCaret])
  const dirty = useCallback(() => closingState(hostRef).dirty, [])
  // Never expose shelf entries. React clears the handle on a scope change.
  useImperativeHandle(
    sessionRef,
    () => ({
      search,
      paused,
      rememberPosition,
      dirty,
      hostRef,
      keepsDraftsAt(target) {
        const params = new URLSearchParams(target)
        if (params.get('doc') !== id) return false
        // Gizli pencereye madde seçmeden dönüş taslağı olduğu gibi açar.
        if (hostRef.current?.hidden && [...params.keys()].every((key) => key === 'doc')) return true
        return (
          Boolean(params.get('item') || params.get('node')) &&
          !hostRef.current?.querySelector(draftSelector + ':not([data-window-draft])') &&
          !hasDocumentChanges(hostRef, { formsOnly: true })
        )
      },
    }),
    [id, search, paused, rememberPosition, dirty],
  )
  const minimize = useCallback(
    (doc, resumePair = false) => {
      const host = hostRef.current
      if (!host || host.hidden || doc.id !== id) return
      if (resumePair && dirty()) {
        const { kind } = closingState(hostRef)
        emitNotice(
          kind === 'note' ? 'spec.office.window.noteFirst' : 'spec.office.window.saveFirst',
          'info',
        )
        return
      }
      rememberPosition()
      const { left, top } = host.getBoundingClientRect()
      const size = { width: host.offsetWidth, height: host.offsetHeight, left, top }
      onPark(
        {
          id,
          search,
          code: doc.code || doc.documentNumber,
          preview: () => pausedView(hostRef.current, size, offsets.current),
          title: doc.title,
          ...closingState(hostRef),
        },
        resumePair,
      )
    },
    [id, search, onPark, rememberPosition, dirty],
  )
  const close = useCallback(
    (doc) => {
      const host = hostRef.current
      if (!host || host.hidden) return
      const entry = { id, title: doc.title, code: doc.code }
      // The free-document editor asks its own question and finishes before the window goes.
      const closeEditor = documentCloser(hostRef)
      if (closeEditor)
        closeEditor(() => onDismiss({ ...entry, ...closingState(hostRef, { officeClosed: true }) }))
      else onDismiss({ ...entry, ...closingState(hostRef) })
    },
    [id, onDismiss],
  )

  useLayoutEffect(() => {
    const host = hostRef.current
    let afterLayout
    if (paused) pausedSearch.current = search
    if (!paused && previouslyPaused.current) {
      // An explicit deep link owns the target. Restoring the previous field
      // or scroll offset here would move focus back to the old row.
      if (pausedSearch.current !== search) {
        lastFocus.current = null
        offsets.current = []
        caret.current = null
      }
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
          if (saved.backward && selected?.setBaseAndExtent) {
            const { startContainer, startOffset, endContainer, endOffset } = saved.range
            selected.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset)
          } else {
            selected?.removeAllRanges()
            selected?.addRange(saved.range)
          }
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
  }, [paused, direction, search])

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
        release = registerDirty(hostRef, { observed: true })
        window.addEventListener('beforeunload', warn)
      } else {
        release?.()
        release = null
        window.removeEventListener('beforeunload', warn)
      }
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
    const unwatch = watchDirty((changed) => {
      if (changed === hostRef && host.hidden) updateDirty(id, closingState(hostRef))
    })
    return () => {
      unwatch()
      observer.disconnect()
      release?.()
      window.removeEventListener('beforeunload', warn)
    }
  }, [id, updateDirty])

  const navigate = paused ? noNavigate : onNavigate
  const session = useMemo(
    () => ({ hostRef, paused, search, minimize, close, onNavigate: navigate, parallelEdit }),
    [paused, search, minimize, close, navigate, parallelEdit],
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
      onBlurCapture={(event) => {
        // The rail can take the browser selection before its click handler.
        const to = event.relatedTarget
        if (!paused && !(to?.nodeType && event.currentTarget.contains(to))) rememberCaret()
      }}
      onFocusCapture={(event) => {
        if (
          event.currentTarget.contains(event.target) &&
          !event.target.closest('[data-window-action]')
        ) {
          if (lastFocus.current !== event.target) caret.current = null
          lastFocus.current = event.target
        }
      }}
    >
      <DocumentWindowContext.Provider value={session}>
        <CollectionsPendingGate pending={!paused && pending} label={t('app.loading')}>
          <WindowCommentDrafts>
            <WindowEditor onNavigate={navigate} />
          </WindowCommentDrafts>
        </CollectionsPendingGate>
      </DocumentWindowContext.Provider>
    </div>
  )
})

// The parent keys this component by project, user and read access. Nothing from
// one permission scope is retained on a switch to another.
const shelfPrefix = 'gitsis_documentShelf:v3:'
// Raftaki doküman son kullanımından sonra yedi gün durur; uygulama kapansa da silinmez.
const shelfLife = 7 * 24 * 60 * 60 * 1000
const coldEntry = (id, search) => ({
  id,
  cold: true,
  awaitingList: true,
  search: search || new URLSearchParams({ doc: id }).toString(),
})

function moveShelfEntry(list, a, b, group, getKey) {
  // Visible neighbours can have pinned or unresolved entries between them in storage.
  // Rotate only this group's slots, keeping the current entry objects (including drafts).
  const items = list.filter((item) => group.has(getKey(item)))
  const first = items.findIndex((item) => getKey(item) === a)
  const second = items.findIndex((item) => getKey(item) === b)
  if (first < 0 || second < 0) return list
  const [moved] = items.splice(first, 1)
  items.splice(second, 0, moved)
  let slot = 0
  return list.map((item) => (group.has(getKey(item)) ? items[slot++] : item))
}

// Yalnız kimlikler saklanır; adlar her açılışta kullanıcının görebildiği listeden gelir.
function readShelf(scope) {
  try {
    const data = JSON.parse(localStorage.getItem(shelfPrefix + scope))
    if (!Array.isArray(data?.ids)) return
    const since = Date.now() - shelfLife
    const seen = data.seen || {}
    // Uygulama kapanırken açık kalan doküman da rafa döner.
    const ids = [...new Set([data.open, ...data.ids])].filter(
      (key) => typeof key === 'string' && key && seen[key] > since,
    )
    const pins = Array.isArray(data.pins) ? data.pins.filter((key) => ids.includes(key)) : []
    return { ids, pins, seen }
  } catch {
    return undefined
  }
}

export default function DocumentWindows({
  shelfScope,
  active,
  suspend = false,
  sessionRef: outerSession,
  MapPage,
  hasCreateMenu = false,
  mapActive,
  search,
  pending,
  onNavigate,
  setPage,
  children,
}) {
  const [parked, setParked] = useState([])
  const [pins, setPins] = useState([])
  const [closing, setClosing] = useState(null)
  const asking = Boolean(closing)
  useLayoutEffect(() => (asking ? holdDrafts() : undefined), [asking])
  // This hand-off belongs to the current read scope only. It never enters shelf storage.
  const [parallel, setParallel] = useState(null)
  const minimizing = useRef(null)
  // Kapatılan ya da rafa yeri belli konan doküman: haritaya dönüşte yeniden rafa eklenmez.
  const settled = useRef(null)
  const seen = useRef({})
  const ownSession = useRef(null)
  const sessionRef = outerSession || ownSession
  const { t } = useLang()
  const params = new URLSearchParams(search)
  const id = active ? params.get('doc') || '' : null
  const [readyScope, setReadyScope] = useState(null)
  useLayoutEffect(() => {
    // Editors can be opened and closed before deferred project collections arrive.
    if (!shelfScope || readyScope === shelfScope || (pending && !active && !mapActive)) return
    const saved = readShelf(shelfScope)
    setReadyScope(shelfScope)
    if (!saved) return
    seen.current = { ...saved.seen, ...seen.current }
    setPins((list) => [...new Set([...list, ...saved.pins])])
    setParked((list) => [
      ...list,
      ...saved.ids
        .filter(
          (key) => key !== id && key !== settled.current && !list.some((entry) => entry.id === key),
        )
        .map((key) => coldEntry(key)),
    ])
  }, [shelfScope, readyScope, active, mapActive, pending, id])
  // Raf bütün sekmelerde ortaktır: birinde küçültülen öbüründe görünür, kapatılan kalkar.
  // Canlı düzenleyici başka sekme yüzünden kapanmaz.
  useLayoutEffect(() => {
    if (!shelfScope || readyScope !== shelfScope) return
    const sync = (event) => {
      if (event.storageArea !== localStorage || event.key !== shelfPrefix + shelfScope) return
      let ids = []
      try {
        ids = JSON.parse(event.newValue)?.ids || []
      } catch {
        return
      }
      setParked((list) => {
        const kept = list.filter((entry) => !entry.cold || ids.includes(entry.id))
        const added = ids.filter((key) => key !== id && !list.some((entry) => entry.id === key))
        if (!added.length && kept.length === list.length) return list
        return [...added.map((key) => coldEntry(key)), ...kept]
      })
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [shelfScope, readyScope, id])
  const resolveShelf = useCallback(
    (documents) => {
      const visible = new Map(documents.map((doc) => [doc.id, doc]))
      setParked((entries) =>
        entries.flatMap((entry) => {
          if (!entry.awaitingList) return [entry]
          const doc = visible.get(entry.id)
          // A live draft stays reachable even when its document has left the list.
          if (!doc)
            return entry.cold
              ? []
              : [{ ...entry, awaitingList: false, title: t('shell.shelf.openDocument') }]
          return [
            {
              ...entry,
              awaitingList: false,
              code: doc.code || doc.documentNumber,
              title: doc.title,
            },
          ]
        }),
      )
    },
    [t],
  )
  const awaitingList = parked.some((entry) => entry.awaitingList)
  const { mapRef, activeRef, backdrop, outgoing, enter, leave } = useMapTransition(id, mapActive)
  const returning = active && parked.find((entry) => entry.id === id)
  const reopen = returning && [...params.keys()].every((key) => key === 'doc')
  const currentSearch = reopen ? returning.search : search.replace(/^\?/, '')
  const current = active ? { id, search: currentSearch } : null
  const [lastOpen, setLastOpen] = useState(null)
  useLayoutEffect(() => {
    if (active && id) {
      if (!lastOpen) settled.current = null
      return setLastOpen((doc) =>
        doc?.id === id && doc.search === currentSearch && !doc.left
          ? doc
          : { id, search: currentSearch },
      )
    }
    if (suspend) return setLastOpen((doc) => (doc && !doc.left ? { ...doc, left: true } : doc))
    // Dokümanı yalnız kapatma düğmesi kapatır. Haritaya başka yoldan dönülünce rafa geçer;
    // başka sayfadan dönüldüyse düzenleyici olduğu gibi durur.
    if (mapActive && lastOpen && lastOpen.id !== settled.current) {
      const { id: key, search: view } = lastOpen
      const host = lastOpen.left && sessionRef.current?.hostRef
      const entry = host
        ? { id: key, search: view, awaitingList: true, ...closingState(host) }
        : coldEntry(key, view)
      setParked((list) => (list.some((doc) => doc.id === key) ? list : [entry, ...list]))
    }
    setLastOpen(null)
  }, [active, id, currentSearch, suspend, mapActive, lastOpen, sessionRef])
  const minimized = useMemo(() => {
    const entries = parked.filter((entry) => !entry.awaitingList && entry.id !== id)
    if (!pins.length) return entries
    const index = new Map(entries.map((entry) => [entry.id, entry]))
    const first = []
    for (const key of pins) {
      if (index.has(key)) first.push({ ...index.get(key), pinned: true })
      index.delete(key)
    }
    return [...first, ...index.values()]
  }, [parked, id, pins])
  // A shelf entry waiting for its label is not listed yet but keeps its editor.
  const slots = parked.filter((entry) => !entry.cold && entry.id !== id)
  if (current) slots.unshift(current)
  const suspended =
    !current &&
    lastOpen &&
    (suspend || (mapActive && lastOpen.left)) &&
    !slots.some((doc) => doc.id === lastOpen.id)
  if (suspended) slots.push(lastOpen)
  const session = current || (suspended ? lastOpen : null)
  const openId = session?.id ?? null
  useLayoutEffect(() => {
    if (!shelfScope || readyScope !== shelfScope || (pending && !active && !mapActive)) return
    // Save only window identities. The current list supplies all labels after login.
    const ids = parked.map((entry) => entry.id).filter((key) => key !== openId)
    const keep = new Set([...ids, openId])
    const key = shelfPrefix + shelfScope
    const now = Date.now()
    const used = {}
    for (const doc of keep) if (doc) used[doc] = (doc !== openId && seen.current[doc]) || now
    seen.current = used
    try {
      if (!ids.length && !openId) localStorage.removeItem(key)
      else
        localStorage.setItem(
          key,
          JSON.stringify({
            ids,
            open: openId,
            pins: pins.filter((pin) => keep.has(pin)),
            seen: used,
          }),
        )
    } catch {
      // Storage may be disabled.
    }
  }, [readyScope, shelfScope, pending, active, mapActive, openId, parked, pins])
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

  const returnView = useRef('diagram')
  const rememberView = useCallback((view) => {
    returnView.current = view === 'list' ? 'list' : 'diagram'
  }, [])
  const showMap = useCallback(() => {
    // A history step of its own, so Back returns to the document.
    setPage('spec-documents', 'view=' + returnView.current)
  }, [setPage])
  const park = useCallback(
    (next, resumePair) => {
      const back = Boolean(resumePair && parallel?.docId === next.id)
      const dock = !back || parallel.index >= 0
      setParallel(back ? { ...parallel, returning: true } : null)
      leave(next.id, next.search, dock)
      minimizing.current = next.id
      settled.current = next.id
      if (dock)
        setParked((list) => {
          const result = list.filter((other) => other.id !== next.id)
          result.splice(back ? parallel.index : 0, 0, next)
          return result
        })
      showMap()
    },
    [leave, showMap, parallel],
  )
  const updateDirty = useCallback((key, { dirty, kind }) => {
    setParked((list) => {
      const index = list.findIndex((entry) => entry.id === key)
      if (index === -1 || (list[index].dirty === dirty && list[index].kind === kind)) return list
      const next = list.slice()
      next[index] = { ...list[index], dirty, kind }
      return next
    })
  }, [])
  const discard = useCallback(
    (entry) => {
      setClosing(null)
      setParked((list) => list.filter((doc) => doc.id !== entry.id))
      setPins((list) => list.filter((key) => key !== entry.id))
      if (entry.id === id) {
        settled.current = id
        setParallel(null)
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
  const lastPairEdit = useRef(null)
  useLayoutEffect(() => {
    if (pending) return
    if (!parallel) {
      lastPairEdit.current = null
      return
    }
    if (id === parallel.docId && !parallel.returning) lastPairEdit.current = parallel
    if (
      (id && (id !== parallel.docId || (parallel.returning && !minimizing.current))) ||
      (mapActive && lastPairEdit.current === parallel) ||
      (!mapActive && !active && !suspend)
    )
      setParallel(null)
  }, [id, active, mapActive, suspend, pending, parallel])
  // The flight ending must not invalidate DocumentMap through its shelf context.
  const shelf = useMemo(() => {
    return {
      entries: minimized,
      resumeParallel: parallel?.returning ? parallel.viewer : null,
      clearParallel() {
        setParallel(null)
      },
      editParallel(docId, nodeId, viewer) {
        if (!mapActive || !nodeId || !docId || ![viewer.first, viewer.second].includes(docId))
          return
        const index = parked.findIndex((entry) => entry.id === docId)
        if (index !== -1 && parked[index].dirty) return
        setParallel({ docId, nodeId, index, viewer })
        setPage(
          'spec-document',
          new URLSearchParams({ doc: docId, node: nodeId, view: 'doc' }).toString(),
        )
      },
      resolveShelf: awaitingList ? resolveShelf : undefined,
      onPin(key) {
        if (!minimized.some((doc) => doc.id === key)) return
        setPins((list) => (list.includes(key) ? list.filter((id) => id !== key) : [key, ...list]))
      },
      onMove(key, direction) {
        if (!Number.isInteger(direction) || !direction) return
        const index = minimized.findIndex((doc) => doc.id === key)
        const neighbour = minimized[index + direction]
        if (index < 0 || !neighbour || !!neighbour.pinned !== !!minimized[index].pinned) return
        // Reorder the existing shelf only. Never move the editor slots or touch their drafts.
        const group = new Set(
          minimized.filter((doc) => !!doc.pinned === !!neighbour.pinned).map((doc) => doc.id),
        )
        if (neighbour.pinned) {
          setPins((list) => moveShelfEntry(list, key, neighbour.id, group, (pin) => pin))
        } else {
          setParked((list) => moveShelfEntry(list, key, neighbour.id, group, (doc) => doc.id))
        }
      },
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
  }, [minimized, enter, setPage, dismiss, awaitingList, resolveShelf, parallel, mapActive, parked])
  const backdropShelf = useMemo(
    () =>
      backdrop && {
        entries: backdrop.entries,
        backdrop: true,
        onMove: noNavigate,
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
    () =>
      showMapPage ? (
        <MapPage
          hasCreateMenu={hasCreateMenu}
          onNavigate={navigate}
          onViewChange={mapActive ? rememberView : undefined}
        />
      ) : null,
    [MapPage, hasCreateMenu, showMapPage, navigate, mapActive, rememberView],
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
          sessionRef={entry === session ? sessionRef : undefined}
          paused={entry.id !== id}
          activeRef={activeRef}
          direction={
            entry.id === outgoing?.id ? 'out' : entry.id === backdrop?.id ? 'in' : undefined
          }
          style={entry.id === outgoing?.id ? outgoing.style : undefined}
          pending={entry.id === id && pending}
          onNavigate={entry.id === id ? onNavigate : noNavigate}
          onPark={entry.id === id ? park : noNavigate}
          parallelEdit={
            entry.id === id && parallel?.docId === id && !parallel.returning ? parallel : null
          }
          onDismiss={entry.id === id ? dismiss : noNavigate}
          updateDirty={updateDirty}
        />
      ))}
      {closing && (
        <ConfirmModal
          open
          title={t('spec.office.window.ask')}
          message={t('spec.office.window.' + (closing.kind || 'other'))}
          confirmLabel={t(
            closing.kind === 'note'
              ? 'spec.office.window.closeAnyway'
              : 'spec.office.window.closeUnsaved',
          )}
          cancelLabel={t('unsaved.keep')}
          onClose={() => setClosing(null)}
          onConfirm={() => {
            markDiscarded()
            discard(closing)
          }}
        >
          <p className="break-words text-sm font-semibold text-ui-text">
            {closing.code} · {closing.title}
          </p>
        </ConfirmModal>
      )}
    </DocumentShelfContext.Provider>
  )
}
