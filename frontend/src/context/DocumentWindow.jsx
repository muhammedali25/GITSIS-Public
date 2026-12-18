import { createContext, useContext } from 'react'

// One in-memory workspace per document. Standalone editors always stay active.
export const DocumentWindowContext = createContext({ paused: false })
export const useDocumentWindow = () => useContext(DocumentWindowContext)
export const DocumentShelfContext = createContext(null)
export const useDocumentShelf = () => useContext(DocumentShelfContext)
