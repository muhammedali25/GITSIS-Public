import { upload } from './apiClient.js'

const path = (projectId, cycleId) =>
  `/projects/${encodeURIComponent(projectId)}/test-cycles/${encodeURIComponent(cycleId)}/result-import`

function reportForm(file, clearanceLevel) {
  const form = new FormData()
  form.append('file', file)
  form.append('clearanceLevel', String(clearanceLevel))
  return form
}

export function previewTestResultImport(
  projectId,
  cycleId,
  { file, clearanceLevel, signal, expectedActorId },
) {
  return upload(`${path(projectId, cycleId)}/preview`, reportForm(file, clearanceLevel), {
    signal,
    ...(expectedActorId !== undefined ? { expectedActorId } : {}),
  })
}

export function applyTestResultImport(
  projectId,
  cycleId,
  { file, clearanceLevel, previewKey, rowIndices, requestId, signal, expectedActorId },
) {
  const form = reportForm(file, clearanceLevel)
  form.append('previewKey', previewKey)
  form.append('rowIndices', JSON.stringify(rowIndices))
  form.append('requestId', requestId)
  return upload(`${path(projectId, cycleId)}/apply`, form, {
    signal,
    timeout: 130_000,
    ...(expectedActorId !== undefined ? { expectedActorId } : {}),
  })
}
