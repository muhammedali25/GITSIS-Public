import { localDay } from '../../utils/format.js'
import { getUiLang } from '../../utils/uiLang.js'

/** Günü sayılarla yazar: 27.12.2026, İngilizcede 27/12/2026. */
export const shortDay = (day) =>
  day
    ? String(day)
        .slice(0, 10)
        .split('-')
        .reverse()
        .join(getUiLang() === 'en' ? '/' : '.')
    : '—'

export const METRICS = ['requirements', 'verified', 'covered', 'tests']

export const hasCount = (value) => Number.isFinite(value) && value >= 0

function utcDay(value) {
  if (typeof value !== 'string' || !value) return null
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : null
}

/**
 * Son tarihin takvim günü, sunucudaki overview.js ile aynı kural. Saati seçilmiş son tarih Türkiye
 * gününe yazılır. Yalnız gün girilmişse (23:59:59Z) o gün kalır, çevrilirse ertesi güne kayardı.
 */
export function dueDay(value) {
  const day = utcDay(value)
  return day && !/T23:59:59(\.\d+)?Z$/.test(value) ? localDay(value) : day
}

/** Gün metni doğrulanıp aynen döner, zaman damgası Türkiye gününe çevrilir. */
export function dayKey(value) {
  const day = utcDay(value)
  if (!day) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value === day ? day : null
  return localDay(value)
}

export function inRange(day, from, to) {
  return Boolean(day && (!from || day >= from) && (!to || day <= to))
}

export function overviewHistory(data, { from, to, comparisonDay }) {
  if (!data?.availability?.history || data.scope === 'mine') {
    return { series: [], latest: null, baseline: null }
  }
  const series = (data.series ?? [])
    .filter((row) => inRange(dayKey(row.day), from, to))
    .map((row) => ({ ...row, day: dayKey(row.day) }))
    .sort((a, b) => a.day.localeCompare(b.day))
  const latest = series.at(-1) ?? null
  const prior = data.prior
  const priorDay = dayKey(prior?.day)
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

export function datesInRange(rows, key, from, to, dayOf = dayKey) {
  return (rows ?? [])
    .map((row) => ({ ...row, day: dayOf(row[key]) }))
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
        // Görüş yanıtları onay değildir.
        if (['review', 'control'].includes(round?.stage)) return null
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
