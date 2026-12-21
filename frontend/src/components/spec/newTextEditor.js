// Only a successful creation in this tab can request an initial editing session.
// The request must never survive reload or become part of a shared URL.
let pending

export function requestNewTextEditor(projectId, documentId) {
  pending = { projectId, documentId, expires: Date.now() + 60000 }
}

export function takeNewTextEditor(projectId, documentId) {
  if (!pending || pending.projectId !== projectId || pending.documentId !== documentId) return false
  const { expires } = pending
  pending = undefined
  return Date.now() < expires
}
