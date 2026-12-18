import { get, post } from './apiClient.js'

const enc = encodeURIComponent
const base = (projectId) => `/projects/${enc(projectId)}/quality/consistency`

export const listQualityCandidates = (projectId, query, config = {}) =>
  get(`${base(projectId)}/findings`, query, config)

export const startQualityCandidateScan = (projectId, documentId, config = {}) =>
  post(
    `${base(projectId)}/jobs`,
    documentId ? { scope: 'document', documentId } : { scope: 'project' },
    config,
  )

export const getQualityCandidateScan = (projectId, jobId, config = {}) =>
  get(`${base(projectId)}/jobs/${enc(jobId)}`, undefined, config)

export const decideQualityCandidate = (
  projectId,
  candidateId,
  { documentId, waived, reason, signal, expectedActorId },
) =>
  post(
    `${base(projectId)}/findings/${enc(candidateId)}/${waived ? 'waive' : 'restore'}${documentId ? `?documentId=${enc(documentId)}` : ''}`,
    { reason },
    { signal, expectedActorId },
  )

export const getQualityCandidateRequirement = (projectId, itemId, config = {}) =>
  get(`/projects/${enc(projectId)}/requirements/${enc(itemId)}`, undefined, config)
