export const isCount = (value) => Number.isSafeInteger(value) && value >= 0

function documentTarget(documents, matches, panel) {
  const affected = documents.filter((doc) => doc.id && matches(doc))
  if (affected.length === 1) {
    return ['spec-document', `doc=${encodeURIComponent(affected[0].id)}&${panel}=1`]
  }
  return ['spec-documents', 'view=list']
}

export function priorityIssues(counts, documents, scope) {
  const parentMatrix =
    scope === 'mine' ? 'preset=rgim&scope=mine&gap=noParent' : 'preset=rgim&gap=noParent'
  // Triage order is stable. Counts measure different units and should not be compared.
  return [
    { key: 'suspectLinks', count: counts.suspectLinks, target: ['suspect', ''] },
    {
      key: 'pendingChanges',
      count: counts.pendingChanges,
      target: documentTarget(documents, (doc) => doc.pendingChanges > 0, 'changes'),
    },
    { key: 'uncovered', count: counts.noParent, target: ['link-matrix', parentMatrix] },
    {
      key: 'review',
      count: counts.inReview,
      target: documentTarget(documents, (doc) => doc.status === 'inReview', 'approval'),
    },
  ]
}
