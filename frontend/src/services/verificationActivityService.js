import * as api from './apiClient.js'

const project = (id) => `/projects/${encodeURIComponent(id)}`
const catalog = (id) => `${project(id)}/verification-activity-types`
const results = (projectId, requirementId) =>
  `${project(projectId)}/requirements/${encodeURIComponent(requirementId)}/verification-activities`

export const listVerificationActivityTypes = (projectId, config) =>
  api.get(catalog(projectId), undefined, config)

export const createVerificationActivityType = (projectId, input, config) =>
  api.post(catalog(projectId), input, config)

export const updateVerificationActivityType = (projectId, key, input, config) =>
  api.patch(`${catalog(projectId)}/${encodeURIComponent(key)}`, input, config)

export const listRequirementVerificationActivities = (projectId, requirementId, page, config) =>
  api.get(results(projectId, requirementId), page, config)

export const recordRequirementVerificationActivity = (projectId, requirementId, input, config) =>
  api.post(results(projectId, requirementId), input, config)
