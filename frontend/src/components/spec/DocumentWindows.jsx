import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DocumentWindowContext, DocumentShelfContext } from '../../context/DocumentWindow.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { hasDocumentChanges, registerDirty } from '../../utils/unsavedChanges.js'
import { ConfirmModal } from '../common/ConfirmModal.jsx'
import CollectionsPendingGate from '../shell/CollectionsPendingGate.jsx'
import SpecDocument from '../../pages/spec/SpecDocument.jsx'
import '../../styles/document-windows.css'

const draftSelector = '[data-unsaved-draft="true"]'
const noNavigate = () => {}

// Keep the actual editor mounted. React state, selection, history and both scroll
// panes belong to this slot and never get copied into the URL or browser storage.
function DocumentSlot({ entry, paused, onNavigate, onPark, onDismiss, updateDirty, pending }) {
  const hostRef = useRef(null)
  const { t } = useLang()
  const [resume, setResume] = useState(false)
  const previouslyPaused = useRef(false)
  const lastFocus = useRef(null)
  const caret = useRef(null)
  const offsets = useRef([])
  const { id, search } = entry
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
      offsets.current = [
        ...host.querySelectorAll(
          '[data-window-scroll], [role="grid"], .overflow-auto, .overflow-y-auto, .overflow-x-auto',
        ),
      ]
        .filter((el) => el.scrollTop || el.scrollLeft)
        .map((el) => [el, el.scrollTop, el.scrollLeft])
      onPark({
        id,
        search,
        code: doc.code || doc.documentNumber,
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
    if (!paused && previouslyPaused.current) {
      setResume(true)
      for (const [el, top, left] of offsets.current) {
        if (host.contains(el)) {
          el.scrollTop = top
          el.scrollLeft = left
        }
      }
      offsets.current = []
      const focus = lastFocus.current
      if (focus && host.contains(focus)) {
        focus.focus({ preventScroll: true })
        const saved = caret.current
        if (saved?.range && focus.contains(saved.range.commonAncestorContainer)) {
          const selected = host.ownerDocument.getSelection()
          selected?.removeAllRanges()
          selected?.addRange(saved.range)
        } else if (saved?.start != null && focus.selectionStart != null) {
          focus.setSelectionRange(saved.start, saved.end, saved.direction)
        }
      } else host.focus({ preventScroll: true })
      caret.current = null
    }
    if (paused) setResume(false)
    previouslyPaused.current = paused
  }, [paused])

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

  const session = useMemo(
    () => ({ hostRef, paused, search, minimize, close }),
    [paused, search, minimize, close],
  )
  return (
    <div
      ref={hostRef}
      hidden={paused}
      inert={paused ? '' : undefined}
      tabIndex={-1}
      className="gx-doc-window"
      data-restored={resume || undefined}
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
          <SpecDocument onNavigate={paused ? noNavigate : onNavigate} />
        </CollectionsPendingGate>
      </DocumentWindowContext.Provider>
    </div>
  )
}

// The parent keys this component by project, user and read access. Nothing from
// one permission scope is retained on a switch to another.
export default function DocumentWindows({
  active,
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
  const returning = active && parked.find((entry) => entry.id === id)
  const reopen = returning && [...params.keys()].every((key) => key === 'doc')
  const currentSearch = reopen ? returning.search : search.replace(/^\?/, '')
  const current = active ? { id, search: currentSearch } : null
  const minimized = parked.filter((entry) => entry.id !== id)
  const slots = current ? [current, ...minimized] : minimized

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
      minimizing.current = next.id
      setParked((list) => [next, ...list.filter((other) => other.id !== next.id)])
      showMap()
    },
    [showMap],
  )
  const updateDirty = useCallback((key, dirty) => {
    setParked((list) => list.map((entry) => (entry.id === key ? { ...entry, dirty } : entry)))
  }, [])
  const discard = useCallback(
    (entry) => {
      setClosing(null)
      setParked((list) => list.filter((doc) => doc.id !== entry.id))
      if (entry.id === id) showMap()
    },
    [id, showMap],
  )
  const dismiss = useCallback(
    (entry) => {
      if (entry.dirty) setClosing(entry)
      else discard(entry)
    },
    [discard],
  )
  const shelf = {
    entries: minimized,
    onRestore(key) {
      const entry = minimized.find((doc) => doc.id === key)
      if (entry) setPage('spec-document', entry.search)
    },
    onClose(key) {
      const entry = minimized.find((doc) => doc.id === key)
      if (entry) dismiss(entry)
    },
  }
  return (
    <DocumentShelfContext.Provider value={shelf}>
      {children}
      {slots.map((entry) => (
        <DocumentSlot
          key={entry.id}
          entry={entry}
          paused={entry.id !== id}
          pending={pending}
          onNavigate={onNavigate}
          onPark={park}
          onDismiss={dismiss}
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
