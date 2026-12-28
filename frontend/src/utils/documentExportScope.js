import { canExportStructured } from './documentOwnership.js'

// Project reports have their own permissions. For a document selection, require
// the current record for every id, never a row from a previous filter or snapshot.
export function canExportDocumentScope(projectId, documentIds, documents, auth) {
  if (!documentIds?.length) return true
  return documentIds.every((id) => {
    const doc = documents.find((d) => d.id === id)
    return Boolean(doc && canExportStructured(doc, projectId, auth))
  })
}

// The matrix export can cover more documents than the first page of rows.
// Use the same parent relation as the matrix, never the links in a visible row.
export function canExportMatrixScope(projectId, scope, documents, auth, complete) {
  const pair = scope?.fromDocumentId || scope?.toDocumentId
  const ids = pair ? [scope.fromDocumentId, scope.toDocumentId] : scope?.documentIds
  if (!ids?.length) return true
  if (pair || scope.pair || !scope.includeDescendants) {
    return canExportDocumentScope(projectId, ids, documents, auth)
  }
  if (!complete) return false
  const children = new Map()
  const byId = new Map()
  for (const doc of documents) {
    if (byId.has(doc.id)) continue
    byId.set(doc.id, doc)
    const parent = doc.parentDocumentId
    if (!parent) continue
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(doc.id)
  }
  const selected = new Set(ids)
  for (const id of selected) {
    const doc = byId.get(id)
    if (!doc || !canExportStructured(doc, projectId, auth)) return false
    for (const child of children.get(id) || []) selected.add(child)
  }
  return true
}
