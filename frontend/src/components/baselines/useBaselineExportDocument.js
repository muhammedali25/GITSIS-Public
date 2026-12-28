import { useEffect, useState } from 'react'
import { getSpecDocument } from '../../services/specDocumentsService.js'

// A deep link can point beyond the list limit. Resolve the live owner once
// for the list and the comparison, never from a snapshot.
export function useBaselineExportDocument({
  projectId,
  docId,
  doc,
  currentUserId,
  lookupDocument,
  onError,
}) {
  const [found, setFound] = useState(null)
  useEffect(() => {
    if (!lookupDocument || !projectId || !docId) return
    let live = true
    getSpecDocument(projectId, docId)
      .then(({ document }) => {
        if (live && document?.id === docId) setFound({ projectId, currentUserId, document })
      })
      .catch((error) => {
        if (live) onError?.(error)
      })
    return () => {
      live = false
    }
  }, [lookupDocument, projectId, docId, currentUserId, onError])
  const candidate =
    lookupDocument && found?.projectId === projectId && found?.currentUserId === currentUserId
      ? found?.document
      : doc
  return candidate?.id === docId ? candidate : null
}
