import { buildSegments } from '../../documents/DocumentTextView.jsx'
import { SOURCE_CHUNK_LENGTH } from '../../../services/sourceComparisonService.js'

export const sourceChunkOffset = (start = 0) =>
  Math.floor(start / SOURCE_CHUNK_LENGTH) * SOURCE_CHUNK_LENGTH

function itemRange(node) {
  const { sourceStart: start, sourceEnd: end } = node || {}
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start
    ? { start, end }
    : null
}

export function sourceItems(nodes, sourceDocumentId) {
  const items = []
  for (const node of nodes) {
    if (node.kind === 'testItem' || node.testCaseId) continue
    const requirement = node.requirement
    if (node.kind === 'requirement') {
      if (!requirement) continue
      items.push({
        id: node.id,
        nodeId: node.id,
        entityType: 'requirement',
        entityId: requirement.id,
        code: requirement.text_id,
        title: requirement.title,
        range: requirement.sourceDocumentId === sourceDocumentId ? itemRange(requirement) : null,
      })
    } else {
      const range = itemRange(node)
      if (!range) continue
      items.push({
        id: node.id,
        nodeId: node.id,
        entityType: 'documentNode',
        entityId: node.id,
        code: node.clauseNo || node.number,
        title: node.heading,
        range,
      })
    }
  }
  return items
}

function matchedItem(segment, index, documentId) {
  if (segment.documentId !== documentId) {
    if (segment.entityType !== 'requirement' || index.requirementIds.has(segment.id)) return null
    return {
      id: `shared:${segment.id}`,
      entityType: 'requirement',
      entityId: segment.id,
      code: segment.code,
      title: segment.title,
      range: { start: segment.start, end: segment.end },
    }
  }
  const item = index.byId.get(segment.nodeId)
  return item?.range &&
    item.entityType === segment.entityType &&
    item.entityId === segment.id &&
    item.range.start === segment.start &&
    item.range.end === segment.end
    ? item
    : null
}

export function rangeMatches(segments, index, documentId) {
  const byId = new Map()
  for (const segment of segments) {
    const item = matchedItem(segment, index, documentId)
    if (item) byId.set(item.id, { item, overlap: segment.overlap ?? 0 })
  }
  return [...byId.values()]
    .sort(
      (a, b) =>
        Number(b.item.entityType === 'requirement') - Number(a.item.entityType === 'requirement') ||
        Number(Boolean(b.item.nodeId)) - Number(Boolean(a.item.nodeId)) ||
        b.overlap - a.overlap,
    )
    .map(({ item }) => item)
}

export function sourcePieces(chunk, index, selectedItemId, selectedRange) {
  if (!chunk?.text) return []
  const { text, offset, documentId } = chunk
  const itemMarks = new Map()
  const pagesAt = new Map()
  const ranges = []

  function addRange(start, end, label) {
    const from = Math.max(0, start)
    const to = Math.min(text.length, end)
    if (from < to) ranges.push({ start: from, end: to, label })
  }

  for (const segment of chunk.segments) {
    const item = matchedItem(segment, index, documentId)
    if (!item) continue
    const label = `item:${item.id}`
    itemMarks.set(label, item)
    addRange(segment.chunkStart, segment.chunkEnd, label)
  }
  for (const page of chunk.pages) {
    if (page.end <= offset || page.start >= offset + text.length) continue
    const start = Math.max(0, page.start - offset)
    pagesAt.set(start, [...(pagesAt.get(start) || []), page.page])
    addRange(start, page.end - offset, 'page')
  }
  if (selectedRange) addRange(selectedRange.start - offset, selectedRange.end - offset, 'selected')

  return buildSegments(text, ranges).map((piece) => {
    const matching = piece.marks.map((mark) => itemMarks.get(mark)).filter(Boolean)
    return {
      start: piece.start + offset,
      end: piece.end + offset,
      text: piece.text,
      pages: pagesAt.get(piece.start) || [],
      linked: matching.some((item) => item.entityType === 'requirement'),
      active:
        piece.marks.includes('selected') || matching.some((item) => item.id === selectedItemId),
    }
  })
}
