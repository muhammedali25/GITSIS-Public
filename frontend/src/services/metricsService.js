// ============================================================================
//  metricsService.js — Adım 10 (Aşama 8): ölçümler, pano, zamanlanmış rapor. Sözleşme 16 §7–§9.
//  Tüm çağrılar apiClient üzerindedir.
// ============================================================================
import * as api from './apiClient.js'

const enc = encodeURIComponent
const base = (pid) => `/projects/${pid}`

export const METRIC_KEYS = [
  'requirements',
  'approved',
  'verified',
  'changed',
  'suspectLinks',
  'tbdOpen',
  'openFindings',
  'openChangeRequests',
  'tests',
  'testsPassed',
  'testsFailed',
  'testsBlocked',
  'testsProvisional',
  'testsNotRun',
  'testsStale',
  'openDefects',
]
export const DERIVED_METRICS = ['volatility', 'approvedRatio', 'verifiedRatio']
export const RATIO_METRICS = ['volatility', 'approvedRatio', 'verifiedRatio']
export const DISTRIBUTIONS = ['testVerdicts', 'approval', 'compliance', 'verification']
export const LIST_SOURCES = ['openDefects', 'suspectLinks', 'recentChanges', 'openChangeRequests']
export const WIDGET_TYPES = ['counter', 'distribution', 'trend', 'list', 'myWork', 'note']
export const MAX_WIDGETS = 40

// --- Ölçümler (§7) ----------------------------------------------------------------------------
export const getCurrentMetrics = (pid, documentId) =>
  api.get(`${base(pid)}/metrics/current`, documentId ? { documentId } : undefined)
/** params: { from?, to?, documentId? } (YYYY-MM-DD) */
export const getMetricsTrend = (pid, params) => api.get(`${base(pid)}/metrics/trend`, params)
export const getVolatility = (pid, params) => api.get(`${base(pid)}/metrics/volatility`, params)
export const takeSnapshot = (pid) => api.post(`${base(pid)}/metrics/snapshot`, {})
export const backfillMetrics = (pid, days) => api.post(`${base(pid)}/metrics/backfill`, { days })

// --- Pano (§8) ---------------------------------------------------------------------------------
export const listDashboards = (pid) => api.get(`${base(pid)}/dashboards`)
/** body: { name, scope?: 'user' | 'project', widgets, isDefault? } */
export const createDashboard = (pid, body) => api.post(`${base(pid)}/dashboards`, body)
/** body: { name?, widgets?, isDefault?, expectedVersion? } */
export const updateDashboard = (pid, id, body) =>
  api.put(`${base(pid)}/dashboards/${enc(id)}`, body)
export const deleteDashboard = (pid, id) => api.del(`${base(pid)}/dashboards/${enc(id)}`)
export const getDashboardData = (pid, id) => api.get(`${base(pid)}/dashboards/${enc(id)}/data`)

// --- Zamanlanmış rapor (§9) --------------------------------------------------------------------
export const REPORT_KINDS = ['metrics_xlsx', 'defects_xlsx', 'cycle_progress_xlsx']
export const listScheduledReports = (pid) => api.get(`${base(pid)}/scheduled-reports`)
/** body: { name, kind, frequency?, weekday?, hour?, params?, recipients } */
export const createScheduledReport = (pid, body) => api.post(`${base(pid)}/scheduled-reports`, body)
export const updateScheduledReport = (pid, id, body) =>
  api.patch(`${base(pid)}/scheduled-reports/${enc(id)}`, body)
export const deleteScheduledReport = (pid, id, reason) =>
  api.del(`${base(pid)}/scheduled-reports/${enc(id)}`, { reason })
export const runScheduledReport = (pid, id) =>
  api.post(`${base(pid)}/scheduled-reports/${enc(id)}/run`, {})
export const listGeneratedReports = (pid) => api.get(`${base(pid)}/reports/generated`)
export const downloadGeneratedReport = (pid, id) =>
  api.downloadFile(`${base(pid)}/reports/generated/${enc(id)}`, { fallbackName: 'rapor.xlsx' })
