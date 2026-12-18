// Ölçüm / dağılım / liste kaynağı adları (i18n anahtarı) ve değer biçimi.
import { RATIO_METRICS } from '../../services/metricsService.js'
import { formatPercent } from '../../utils/percent.js'

export const metricLabelKey = (k) => `s10.met.m.${k}`
export const isRatio = (k) => RATIO_METRICS.includes(k)
export const formatMetric = (k, v) =>
  isRatio(k) ? formatPercent((Number(v || 0) * 100).toFixed(1)) : String(Number(v ?? 0))

/** Tarih (YYYY-MM-DD) n gün önce — yerel saat farkı sorun olmasın diye UTC. */
export function daysAgo(n, from = new Date()) {
  return new Date(from.getTime() - n * 86400000).toISOString().slice(0, 10)
}
export const today = () => new Date().toISOString().slice(0, 10)
