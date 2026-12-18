import { get, post } from './apiClient.js'

const aiPath = (projectId) => `/projects/${encodeURIComponent(projectId)}/ai`
const healthOptions = (signal, expectedActorId) => ({ signal, expectedActorId, timeout: 10_000 })
const completionOptions = (signal, expectedActorId) => ({
  signal,
  expectedActorId,
  timeout: 270_000,
})

export const getQuestionAvailability = (projectId, entity, signal, expectedActorId) =>
  get(`${aiPath(projectId)}/ask/availability`, { entity }, healthOptions(signal, expectedActorId))

export const askQuestion = (projectId, body, signal, expectedActorId) =>
  post(`${aiPath(projectId)}/ask`, body, completionOptions(signal, expectedActorId))

export const getTestDraftAvailability = (projectId, requirementId, signal, expectedActorId) =>
  get(
    `${aiPath(projectId)}/test-draft/availability`,
    { requirementId },
    healthOptions(signal, expectedActorId),
  )

export const suggestTestDraft = (projectId, { requirementId, lang }, signal, expectedActorId) =>
  post(
    `${aiPath(projectId)}/assist`,
    { task: 'test_draft', entityType: 'requirement', id: requirementId, lang },
    completionOptions(signal, expectedActorId),
  )
