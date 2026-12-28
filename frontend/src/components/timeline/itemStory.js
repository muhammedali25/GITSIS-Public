import { getDocumentHistory } from '../../services/documentHistoryService.js'
import { getItemTimeline } from '../../services/itemTimelineService.js'

const nodeAction = (action) => typeof action === 'string' && action.startsWith('NODE_')
const unavailable = () => Object.assign(new Error('Invalid item history scope'), { status: 403 })

async function documentPage(projectId, documentId, itemId, kind, after, signal) {
  const params = { itemId, limit: 25 }
  if (after) params.after = after
  if (kind === 'thread') params.category = 'comment'
  // Pass the complete query through the API client's request configuration.
  // Never fall back to loading an unfiltered document on an older server.
  const page = await getDocumentHistory(projectId, documentId, params, { signal, params })
  if (page.itemId != null && page.itemId !== itemId) throw unavailable()
  const events = []
  for (const row of page.items) {
    if (row.redacted) continue
    if (row.documentId !== documentId || (row.itemId != null && row.itemId !== itemId))
      throw unavailable()
    const type = row.category === 'comment' ? 'thread' : nodeAction(row.action) ? 'structure' : null
    // Versions and their comparison controls remain owned by the item timeline.
    if (!row.id || !type || (kind && type !== kind)) continue
    events.push({
      historyId: row.id,
      kind: type,
      at: row.at,
      action: row.action,
      actor: row.actor,
      summary: row.summary,
      reason: row.reason,
      name: row.name,
      changes: row.changes,
      move: row.move,
      removed: row.removed,
      reply: Boolean(row.parentCommentId),
    })
  }
  return { events, nextAfter: page.nextAfter }
}

// Separate cursors: a page can exhaust one source long before the other.
// Do not request an exhausted stream again or feed its cursor to the other API.
export async function loadStoryPage(
  { projectId, documentId, entityType, entityId },
  { kind, cursor },
  signal,
  kinds,
  allKinds = true,
) {
  if (!documentId || (kind && kind !== 'thread' && kind !== 'structure')) {
    return getItemTimeline(projectId, entityType, entityId, {
      types: kind ? [kind] : allKinds ? undefined : kinds,
      cursor,
      signal,
    })
  }
  const [item, history] = await Promise.all([
    kind === 'thread' || (cursor && !cursor.item)
      ? null
      : getItemTimeline(projectId, entityType, entityId, {
          types: kind ? [kind] : kinds.filter((type) => type !== 'thread'),
          cursor: cursor?.item,
          signal,
        }),
    cursor && !cursor.after
      ? null
      : documentPage(projectId, documentId, entityId, kind, cursor?.after, signal),
  ])
  if (item?.item && (item.item.id !== entityId || item.item.entityType !== entityType))
    throw unavailable()
  // Bu dokümandaki yapı olayları doküman geçmişinden gelir. Maddenin başka bir dokümandan çıkarılması
  // yalnız madde ucunda vardır, o satır kalır.
  const covered = (row) =>
    row.kind === 'structure' &&
    nodeAction(row.action) &&
    (!row.documentId || row.documentId === documentId)
  const events = (item?.events ?? []).filter((row) => row.kind !== 'thread' && !covered(row))
  const next = { item: item?.nextCursor, after: history?.nextAfter }
  return {
    counts: item?.counts,
    redacted: item?.redacted,
    events: [...events, ...(history?.events ?? [])],
    nextCursor: next.item || next.after ? next : null,
  }
}

export function mergeStoryEvents(events) {
  const seen = new Set()
  return events
    .filter((event) => {
      if (!event.historyId) return true
      if (seen.has(event.historyId)) return false
      seen.add(event.historyId)
      return true
    })
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))
}

// The item endpoint's totals include superseded node events. Only show exact
// combined counts once all pages have arrived. Never count hidden rows.
export function storySnapshot(previous, events, nextCursor, counts, redacted) {
  const merged = { ...(previous?.counts ?? counts) }
  for (const kind of ['thread', 'structure']) {
    const pending = nextCursor?.after || (kind === 'structure' && nextCursor?.item)
    merged[kind] = pending ? null : events.filter((event) => event.kind === kind).length
  }
  return {
    counts: merged,
    total: nextCursor ? null : events.length,
    redacted: previous?.redacted ?? redacted,
  }
}
