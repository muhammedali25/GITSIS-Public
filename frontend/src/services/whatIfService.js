import * as api from './apiClient.js'

const collection = (pid) => `/projects/${encodeURIComponent(pid)}/what-if`
const item = (pid, id) => `${collection(pid)}/${encodeURIComponent(id)}`
const scoped = (signal, expectedActorId) =>
  expectedActorId == null ? { signal } : { signal, expectedActorId }

export const listScenarios = (pid, cursor, signal) =>
  api.get(collection(pid), { limit: 25, cursor: cursor || undefined }, { signal })
export const getScenario = (pid, id, signal) => api.get(item(pid, id), undefined, { signal })
export const createScenario = (pid, body, signal, actor) =>
  api.post(collection(pid), body, scoped(signal, actor))
export const saveScenarioPlan = (pid, id, expectedVersion, operations, signal, actor) =>
  api.put(`${item(pid, id)}/operations`, { expectedVersion, operations }, scoped(signal, actor))
export const discardScenario = (pid, id, expectedVersion, reason, signal, actor) =>
  api.post(`${item(pid, id)}/discard`, { expectedVersion, reason }, scoped(signal, actor))
export const searchScenarioTargets = (pid, entity, q, cursor, signal, actor, purpose) =>
  api.get(
    `${collection(pid)}-targets`,
    { entity, q, limit: 25, cursor: cursor || undefined, ...(purpose && { purpose }) },
    scoped(signal, actor),
  )

export const getScenarioTargetField = (pid, entity, targetId, field, signal) =>
  api.get(
    `${collection(pid)}-targets/${encodeURIComponent(entity)}/${encodeURIComponent(targetId)}`,
    { field },
    { signal },
  )

export const getScenarioTargetMetadata = (pid, entity, targetId, signal, actor) =>
  api.get(
    `${collection(pid)}-targets/${encodeURIComponent(entity)}/${encodeURIComponent(targetId)}`,
    undefined,
    scoped(signal, actor),
  )

const analysis = (pid, scenarioId, analysisId) =>
  `${item(pid, scenarioId)}/analyses/${encodeURIComponent(analysisId)}`

export const analyseScenario = (pid, scenarioId, expectedVersion, signal, actor) =>
  api.post(`${item(pid, scenarioId)}/analyse`, { expectedVersion }, scoped(signal, actor))

export const getScenarioAnalysis = (pid, scenarioId, analysisId, signal) =>
  api.get(analysis(pid, scenarioId, analysisId), undefined, { signal })

export const compareScenarioAnalyses = (pid, from, to, signal) =>
  api.get(
    `${analysis(pid, from.scenarioId, from.analysisId)}/diff`,
    { otherScenarioId: to.scenarioId, otherAnalysisId: to.analysisId },
    { signal },
  )

export const getScenarioEffortModel = (pid, signal) =>
  api.get(`${collection(pid)}-effort-model`, undefined, { signal })

export const saveScenarioEffortModel = (pid, body, signal, actor) =>
  api.put(`${collection(pid)}-effort-model`, body, scoped(signal, actor))

export const getScenarioConversionOptions = (pid, scenarioId, analysisId, signal, actor) =>
  api.get(`${item(pid, scenarioId)}/conversion-options`, { analysisId }, scoped(signal, actor))

export const convertScenario = (pid, scenarioId, body, signal, actor) =>
  api.post(`${item(pid, scenarioId)}/convert`, body, scoped(signal, actor))
