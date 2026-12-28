import { localDay } from '../../../utils/format.js'

export const STATUS_KEYS = {
  draft: 'spec.status.draft',
  inReview: 'ov50.relations.inReview',
  completed: 'spec.status.approved',
  obsolete: 'spec.status.obsolete',
}

function statusOf(doc, scoped) {
  if (scoped) return Object.hasOwn(STATUS_KEYS, doc.status) ? doc.status : 'unknown'
  if (doc.approval?.state === 'completed') return 'completed'
  if (doc.approval?.state === 'open') return 'inReview'
  return { draft: 'draft', in_review: 'inReview', obsolete: 'obsolete' }[doc.status] || 'unknown'
}

export function previewModel(map, data, personal) {
  // The project map is capped before the personal overview is filtered. A matching
  // overview owns membership even when a row has no saved layout or map metrics.
  const source = data ?? (personal ? null : map)
  const positions = new Map((map?.documents || []).map((d) => [d.id, d]))
  const products = Array.isArray(data?.products) ? data.products : null
  const byProduct = new Map(products?.map((p) => [p.id, p.name]))
  const productJoinsKnown = Boolean(
    products?.length && products.every((p) => Array.isArray(p.documentIds)),
  )
  const byDocument = new Map()
  for (const p of products || []) {
    for (const id of p.documentIds || []) {
      if (!byDocument.has(id)) byDocument.set(id, new Set())
      byDocument.get(id).add(p.id)
    }
  }
  const documents = (source?.documents || []).map((doc) => {
    const position = positions.get(doc.id)
    const ids = new Set([...(doc.componentIds || []), ...(byDocument.get(doc.id) || [])])
    const productNames =
      data &&
      products &&
      (Array.isArray(doc.componentIds) || productJoinsKnown) &&
      (ids.size || !data.availability?.truncated)
        ? [...ids].map((id) => byProduct.get(id) || null)
        : null
    return {
      ...doc,
      x: position?.x ?? null,
      y: position?.y ?? null,
      status: statusOf(doc, Boolean(data)),
      owner: doc.ownerName || null,
      productNames,
      pending: doc.pendingChanges ?? null,
      createdAt: doc.createdAt ?? position?.createdAt ?? null,
    }
  })
  const ids = new Set(documents.map((d) => d.id))
  const mapLinks = new Map((map?.links || []).map((l) => [l.id, l]))
  const sourceLinks = (source?.links || []).filter(
    (l) => ids.has(l.fromDocumentId) && ids.has(l.toDocumentId),
  )
  const links = sourceLinks.map((l) => {
    const metric = mapLinks.get(l.id)
    if (
      !metric ||
      metric.fromDocumentId !== l.fromDocumentId ||
      metric.toDocumentId !== l.toDocumentId ||
      metric.kind !== l.kind
    )
      return l
    return {
      ...l,
      suspect: l.suspect ?? metric.suspect,
      createdAt: l.createdAt ?? metric.createdAt,
    }
  })
  const linked = new Set(links.flatMap((l) => [l.fromDocumentId, l.toDocumentId]))
  const orphans = new Set(
    documents
      .filter(
        (d) =>
          !linked.has(d.id) &&
          (d.orphan === true ||
            (!Object.hasOwn(d, 'orphan') &&
              Array.isArray(source?.links) &&
              !data?.availability?.truncated)),
      )
      .map((d) => d.id),
  )
  return { documents, links, orphans, sourceLinks }
}

export function creationTimeline(documents, links, from, to) {
  const dates = new Set()
  const docTimes = new Map()
  const linkTimes = new Map()
  let partial = false
  const timeOf = (value) => (typeof value === 'string' ? Date.parse(value) : NaN)
  function add(time) {
    const day = localDay(time)
    if ((!from || day >= from) && (!to || day <= to)) dates.add(time)
  }
  for (const doc of documents) {
    const time = timeOf(doc.createdAt)
    if (!Number.isFinite(time)) {
      partial = true
      continue
    }
    docTimes.set(doc.id, time)
    add(time)
  }
  for (const link of links) {
    const time = timeOf(link.createdAt)
    if (
      !Number.isFinite(time) ||
      !docTimes.has(link.fromDocumentId) ||
      !docTimes.has(link.toDocumentId) ||
      time < Math.max(docTimes.get(link.fromDocumentId), docTimes.get(link.toDocumentId))
    ) {
      partial = true
      continue
    }
    linkTimes.set(link.id, time)
    add(time)
  }
  return { steps: [...dates].sort((a, b) => a - b), docTimes, linkTimes, partial }
}

// Compare consecutive successful reads, independently of filters, selection, and response order.
export function signatures({ documents, sourceLinks }) {
  const incident = new Map(documents.map((d) => [d.id, []]))
  for (const l of sourceLinks) {
    const value = JSON.stringify([
      l.id,
      l.fromDocumentId,
      l.toDocumentId,
      l.kind,
      l.customName,
      l.suspect,
      l.createdAt,
      l.updatedAt,
    ])
    incident.get(l.fromDocumentId).push(value)
    incident.get(l.toDocumentId).push(value)
  }
  return new Map(
    documents.map((d) => [
      d.id,
      JSON.stringify([
        d.title,
        d.code,
        d.status,
        d.ownerId,
        d.owner,
        d.productNames?.slice().sort(),
        d.pending,
        d.qualityIssues,
        d.coverageExpected,
        d.coverageCovered,
        d.suspectLinks,
        d.orphan,
        d.componentIds?.slice().sort(),
        d.updatedAt,
        d.createdAt,
        incident.get(d.id).sort(),
      ]),
    ]),
  )
}
