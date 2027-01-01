// Ölçüm / dağılım / liste kaynağı adları (i18n anahtarı) ve değer biçimi.
import { RATIO_METRICS } from '../../services/metricsService.js'
import { localDay, formatNumber } from '../../utils/format.js'
import { formatPercent } from '../../utils/percent.js'

export const metricLabelKey = (k) => `s10.met.m.${k}`
export const isRatio = (k) => RATIO_METRICS.includes(k)
export const formatMetric = (k, v) =>
  isRatio(k)
    ? formatPercent(formatNumber((Number(v || 0) * 100).toFixed(1)))
    : String(Number(v ?? 0))

/** Tarih (YYYY-MM-DD) n gün önce. Sunucunun ölçüm günü gibi Türkiye gününe göredir. */
export function daysAgo(n, from = new Date()) {
  return localDay(from.getTime() - n * 86400000)
}
export const today = () => localDay()
