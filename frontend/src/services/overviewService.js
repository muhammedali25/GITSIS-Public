import { get } from './apiClient.js'

export function getOverview(
  projectId,
  { from, to, scope = 'project', signal, expectedActorId } = {},
) {
  return get(
    `/projects/${encodeURIComponent(projectId)}/overview`,
    { from, to, scope },
    { signal, expectedActorId },
  )
}
