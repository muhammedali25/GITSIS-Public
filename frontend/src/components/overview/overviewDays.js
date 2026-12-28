import { localDay } from '../../utils/format.js'
import { creationTimeline } from '../dashboard/map-preview/previewModel.js'
import { dayKey, inRange, overviewHistory } from './overviewCharts.js'

// Use the map's timestamp checks, including both endpoints. These are creation
// events for records still visible today, never an inferred historical inventory.
export function overviewDays(data) {
  const { from, to } = data.range || {}
  const docs = data.documents || []
  const links = data.links || []
  const times = creationTimeline(docs, links, from, to)
  const days = new Map()
  const asOf = dayKey(data.asOf)
  const dayFor = (day) => {
    if (!inRange(day, from, to) || (asOf && day > asOf)) return null
    if (!days.has(day)) days.set(day, { day, documents: [], links: [], activity: [] })
    return days.get(day)
  }
  const byId = new Map(docs.map((doc) => [doc.id, doc]))
  const dateOf = (time) => (Number.isFinite(time) ? localDay(time) : null)
  for (const doc of docs) dayFor(dateOf(times.docTimes.get(doc.id)))?.documents.push(doc)
  for (const link of links) dayFor(dateOf(times.linkTimes.get(link.id)))?.links.push(link)
  for (const event of data.activity || []) {
    if (event.action !== 'DOCUMENT_CREATE' && byId.has(event.documentId))
      dayFor(dayKey(event.timestamp))?.activity.push(event)
  }
  // A measurement belongs only to its own day, even across a gap in the series.
  if (data.scope === 'project' && data.availability?.aggregates !== false) {
    const { series } = overviewHistory(data, { from, to })
    for (let i = 0; i < series.length; i++) {
      const row = dayFor(series[i].day)
      if (!row) continue
      row.snapshot = series[i]
      row.previous = series[i - 1]
    }
  }
  return {
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    byId,
    partial:
      times.partial ||
      !Array.isArray(data.links) ||
      !Array.isArray(data.documents) ||
      Boolean(data.availability?.truncated) ||
      data.availability?.aggregates === false,
  }
}
