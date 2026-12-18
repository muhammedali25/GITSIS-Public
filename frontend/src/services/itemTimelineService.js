// API contract 19 §5: visible events, visible counts, and one global redacted total.
import { get } from './apiClient.js'

export function getItemTimeline(projectId, entityType, entityId, { types, cursor, signal } = {}) {
  return get(
    `/projects/${encodeURIComponent(projectId)}/items/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/timeline`,
    {
      ...(types?.length && { types: types.join(',') }),
      ...(cursor && { cursor }),
    },
    { signal },
  )
}
