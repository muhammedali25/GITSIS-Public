const present = (value) => typeof value === 'string' && value.length > 0

function location(page, params, extra) {
  const search = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) {
    if (present(value)) search.set(name, value)
  }
  return { page, search: search.toString(), ...extra }
}

/** Translate the readiness route descriptor to the query keys used by the application. */
export function readinessDestination(goTo) {
  const params = goTo?.params || {}
  // Eski kampanya ve bulgu bağlantıları, ilgili kaydı Çıktılar'da salt okunur açar.
  if (goTo?.page === 'review' && present(params.campaignId)) {
    return location('outputs', { c: params.campaignId, finding: params.findingId })
  }
  if (goTo?.page === 'suspect' && present(params.item)) {
    return location('suspect', { item: params.item })
  }
  if (goTo?.page !== 'spec-document' || !present(params.documentId)) return null

  const { documentId, nodeId, item, baselineId } = params
  if (present(baselineId)) {
    return location('spec-baselines', { doc: documentId, baselineId }, { documentId })
  }
  return location('spec-document', { doc: documentId, node: nodeId, item }, { documentId, nodeId })
}
