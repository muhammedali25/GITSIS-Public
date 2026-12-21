import { useEffect, useMemo, useState } from 'react'
import { getDocumentMap } from '../../services/documentMapService.js'
import { getItemPlacement } from '../../services/reviewService.js'
import { getItemStates } from '../../services/workflowService.js'

// Görüntülenen onay durumu yalnız metinleri kilitleyebilir. Madde eklerken
// belgenin kayıtlı durumunu, içerik hakkını ve iş akışını dikkate al.
export function canReceiveItem(doc, blockedDocs) {
  return (
    doc.status !== 'approved' &&
    !doc.approvalCompletedAt &&
    doc.rights?.canEditContent !== false &&
    !blockedDocs?.has(doc.id)
  )
}

// Pencere veya proje değiştiğinde önceki konum ve bağlar kullanılamaz.
export default function useDirectDocumentLinks({
  open,
  projectId,
  sourceId,
  requirementId,
  actorId,
}) {
  const request = useMemo(
    () =>
      open && projectId && (sourceId || requirementId)
        ? { projectId, sourceId, requirementId, actorId }
        : null,
    [open, projectId, sourceId, requirementId, actorId],
  )
  const [state, setState] = useState(null)
  useEffect(() => {
    if (!request) return
    let live = true
    const load = async () => {
      const { projectId, sourceId, requirementId } = request
      const id =
        sourceId || (await getItemPlacement(projectId, 'requirement', requirementId))?.documentId
      if (!live) return
      if (!id) {
        setState({ request, links: [] })
        return
      }
      const [map, states] = await Promise.all([
        getDocumentMap(projectId),
        // Durum servisi yoksa yazma denetimi yine sunucuda yapılır.
        getItemStates(projectId, 'document').catch(() => null),
      ])
      const blockedDocs = new Set(
        (states?.data || []).filter((s) => s.editBlocked).map((s) => s.id),
      )
      if (live) setState({ request, sourceId: id, links: map.links, blockedDocs })
    }
    load().catch(() => {
      if (live) setState({ request, error: true, links: [] })
    })
    return () => {
      live = false
    }
  }, [request])
  return request && state?.request === request ? state : { loading: Boolean(request), links: [] }
}
