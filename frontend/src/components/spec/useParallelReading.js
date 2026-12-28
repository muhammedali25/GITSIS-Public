import { useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { nativeDocumentFormat } from '../../utils/documentView.js'

export function isReadableDocument(doc) {
  return Boolean(doc?.id && !doc.cloudUrl && !nativeDocumentFormat(doc))
}

// Only ids from the current readable list can be opened. Shelf entries determine
// order, never access. Reading does not restore, reorder or close any editor.
export function useParallelReading(projectId, documents, shelf) {
  const { t } = useLang()
  const [choice, setPair] = useState(null)
  const pair = choice || shelf?.resumeParallel
  const reading = useMemo(() => {
    if (!projectId || shelf?.backdrop) return null
    const available = documents.filter(isReadableDocument)
    if (available.length < 2) return null
    const byId = new Map(available.map((doc) => [doc.id, doc]))
    const parked = (shelf?.entries || []).filter(({ id }) => byId.has(id))
    const label = t('spec.s.workSideBySide')
    function action(id, preferredPeer) {
      if (!byId.has(id)) return null
      const second =
        (preferredPeer !== id && byId.has(preferredPeer) && preferredPeer) ||
        parked.find((entry) => entry.id !== id)?.id ||
        (available.length === 2 ? available.find((doc) => doc.id !== id).id : '')
      return {
        key: 'parallel',
        label,
        testId: 'doc-parallel',
        onSelect: () => setPair({ projectId, first: id, second }),
      }
    }
    return { action, shelfAction: action(parked[0]?.id), available, byId, label }
  }, [projectId, documents, shelf, t])

  const viewer =
    pair && pair.projectId === projectId && reading?.byId.has(pair.first)
      ? {
          projectId,
          documents: reading.available,
          dirtyIds: new Set((shelf?.entries || []).filter((d) => d.dirty).map((d) => d.id)),
          initial: pair,
          title: reading.label,
          onEdit: shelf?.editParallel,
          onClose: () => {
            setPair(null)
            shelf?.clearParallel?.()
          },
        }
      : null
  return { reading, viewer }
}
