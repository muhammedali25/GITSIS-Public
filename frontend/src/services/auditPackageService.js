import * as api from './apiClient.js'

const enc = encodeURIComponent
const packages = (projectId) => `/projects/${enc(projectId)}/audit-packages`
const packagePath = (projectId, packageId) => `${packages(projectId)}/${enc(packageId)}`
const objectives = (projectId) => `/projects/${enc(projectId)}/audit-objectives`
const objectivePath = (projectId, key) => `${objectives(projectId)}/${enc(key)}`

export const listAuditPackages = (projectId, params, signal) =>
  api.get(packages(projectId), params, { signal })
export const getAuditPackage = (projectId, packageId, signal) =>
  api.get(packagePath(projectId, packageId), undefined, { signal })
export const preflightAuditPackage = (projectId, body, signal) =>
  api.post(`${packages(projectId)}/preflight`, body, { signal })
export const createAuditPackage = (projectId, body) => api.post(packages(projectId), body)
export const downloadAuditPackage = (projectId, packageId, fallbackName) =>
  api.downloadFile(`${packagePath(projectId, packageId)}/download`, { fallbackName })
export const verifyAuditPackage = (projectId, packageId) =>
  api.get(`${packagePath(projectId, packageId)}/verify`, undefined, { timeout: 120000 })

export const getAuditObjectives = (projectId, signal) =>
  api.get(objectives(projectId), undefined, { signal })
export const seedAuditObjectives = (projectId, body) =>
  api.post(`${objectives(projectId)}/seed`, body)
export const updateAuditLevels = (projectId, body) =>
  api.put(`${objectives(projectId)}/levels`, body)
export const createAuditObjective = (projectId, body) => api.post(objectives(projectId), body)
export const updateAuditObjective = (projectId, key, body) =>
  api.patch(objectivePath(projectId, key), body)
export const deleteAuditObjective = (projectId, key, reason) =>
  api.del(objectivePath(projectId, key), { reason })
export const listAuditAssessments = (projectId, key, signal) =>
  api.get(`${objectivePath(projectId, key)}/assessments`, undefined, { signal })
export const addAuditAssessment = (projectId, key, body, packageId) =>
  api.post(
    packageId
      ? `${packagePath(projectId, packageId)}/objectives/${enc(key)}/assessment`
      : `${objectivePath(projectId, key)}/assessment`,
    body,
  )
