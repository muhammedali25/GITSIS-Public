import { createContext, useContext, useMemo, useState } from 'react'

// One in-memory workspace per document. Standalone editors always stay active.
export const DocumentWindowContext = createContext({ paused: false })
export const useDocumentWindow = () => useContext(DocumentWindowContext)
export const DocumentShelfContext = createContext(null)
export const useDocumentShelf = () => useContext(DocumentShelfContext)

// The review panel is keyed by row. Keep unsent comments in its owning window
// so remounting a panel neither drops a draft nor gives it to a different row.
const CommentDrafts = createContext(null)

export function WindowCommentDrafts({ children }) {
  const [drafts, setDrafts] = useState(() => new Map())
  const store = useMemo(() => ({ drafts, setDrafts }), [drafts])
  return (
    <CommentDrafts.Provider value={store}>
      {drafts.size > 0 && <span hidden data-unsaved-draft="true" data-window-draft="" />}
      {children}
    </CommentDrafts.Provider>
  )
}

export function useCommentDraft(key, initial) {
  const store = useContext(CommentDrafts)
  const [local, setLocal] = useState(initial)
  if (!store || !key) return [local ?? initial, setLocal]
  const value = store.drafts.get(key)
  const update = (next) => {
    store.setDrafts((previous) => {
      // A completed send must not clear a newer draft made after navigation.
      if (next == null && previous.get(key) !== value) return previous
      const copy = new Map(previous)
      if (next == null) copy.delete(key)
      else copy.set(key, next)
      return copy
    })
  }
  return [value ?? initial, update]
}
