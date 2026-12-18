export const METRICS = ['requirements', 'verified', 'covered', 'tests']

export const hasCount = (value) => Number.isFinite(value) && value >= 0

export function utcDay(value) {
  if (typeof value !== 'string' || !value) return null
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return null
  const day = new Date(timestamp).toISOString().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value !== day ? null : day
}

export function inRange(day, from, to) {
  return Boolean(day && (!from || day >= from) && (!to || day <= to))
}

export function overviewHistory(data, { from, to, comparisonDay }) {
  if (!data?.availability?.history || data.scope === 'mine') {
    return { series: [], latest: null, baseline: null }
  }
  const series = (data.series ?? [])
    .filter((row) => inRange(utcDay(row.day), from, to))
    .map((row) => ({ ...row, day: utcDay(row.day) }))
    .sort((a, b) => a.day.localeCompare(b.day))
  const latest = series.at(-1) ?? null
  const prior = data.prior
  const priorDay = utcDay(prior?.day)
  let baseline = null
  if (latest && comparisonDay) {
    baseline = series.find((row) => row.day === comparisonDay && row.day < latest.day) ?? null
  } else if (latest && priorDay && priorDay < (from || latest.day)) {
    baseline = { ...prior, day: priorDay }
  }
  return { series, latest, baseline }
}

export function metricDelta(latest, baseline, metric) {
  const current = latest?.[metric]
  const previous = baseline?.[metric]
  return hasCount(current) && hasCount(previous) ? current - previous : null
}

export function metricPercent(count, total) {
  if (!hasCount(count) || !hasCount(total) || total === 0 || count > total) return null
  return (count / total) * 100
}

export function sparklinePoints(series, metric) {
  const values = series.map((row) => row[metric]).filter(hasCount)
  if (!values.length) return []
  const first = Date.parse(series[0].day)
  const span = Date.parse(series.at(-1).day) - first
  const low = Math.min(...values)
  const high = Math.max(...values)
  return series.map((row) => {
    const value = row[metric]
    if (!hasCount(value)) return null
    return {
      day: row.day,
      x: span ? 4 + ((Date.parse(row.day) - first) / span) * 112 : 60,
      y: high > low ? 32 - ((value - low) / (high - low)) * 28 : 18,
    }
  })
}

export function datesInRange(rows, key, from, to) {
  return (rows ?? [])
    .map((row) => ({ ...row, day: utcDay(row[key]) }))
    .filter((row) => inRange(row.day, from, to))
    .sort((a, b) => Date.parse(a[key]) - Date.parse(b[key]))
}

export function documentComparison(documents, approvals) {
  const roundByDocument = new Map((approvals ?? []).map((round) => [round.documentId, round]))
  const rows = [
    ['quality', (doc) => doc.qualityIssues, false],
    ['pending', (doc) => doc.pendingChanges, false],
    [
      'approval',
      (doc) => {
        const round = roundByDocument.get(doc.id)
        return metricPercent(round?.decided, round?.total)
      },
      true,
    ],
    ['coverage', (doc) => metricPercent(doc.coverageCovered, doc.coverageExpected), true],
  ]
  return rows.map(([metric, getValue, percentage]) => {
    const values = documents.map(getValue).map((value) => (hasCount(value) ? value : null))
    return {
      metric,
      values,
      percentage,
      max: percentage ? 100 : Math.max(1, ...values.filter(hasCount)),
    }
  })
}
