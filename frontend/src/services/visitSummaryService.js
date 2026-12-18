import { get, post } from './apiClient.js'

const projectPath = (projectId) => `/projects/${encodeURIComponent(projectId)}`

export function getProjectVisitSummary(projectId, { limit, signal } = {}) {
  return get(`${projectPath(projectId)}/since-last-visit`, { limit }, { signal })
}

export function markProjectVisited(projectId, signal) {
  return post(`${projectPath(projectId)}/mark-visited`, undefined, { signal })
}

export function getMyVisitSummaries(signal) {
  return get('/me/since-last-visit', undefined, { signal })
}
