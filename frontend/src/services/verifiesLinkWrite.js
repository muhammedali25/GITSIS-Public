import { put } from './apiClient.js'

// One key per user action. HTTP retries reuse the same body and key.
const newRequestId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')

export function saveVerification(
  projectId,
  testCaseId,
  changes,
  test,
  requestId = newRequestId(),
  ...config
) {
  const body = { requestId, testCaseId, changes, ...(test === undefined ? {} : { test }) }
  return put(`/projects/${projectId}/links/verifies`, body, ...config)
}
