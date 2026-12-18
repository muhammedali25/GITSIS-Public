import { get } from './apiClient.js'

export const resolveCodes = (projectId, codes, { signal, expectedActorId } = {}) =>
  get(
    `/projects/${encodeURIComponent(projectId)}/resolve-codes`,
    { codes: [...new Set(codes)].join(',') },
    signal || expectedActorId != null ? { signal, expectedActorId } : undefined,
  )
