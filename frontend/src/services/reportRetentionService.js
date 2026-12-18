import { get, put } from './apiClient.js'

const path = '/admin/report-retention'
export const getReportRetention = (config) => get(path, ...(config ? [undefined, config] : []))
export const saveReportRetention = (policy, config) =>
  put(path, policy, ...(config ? [config] : []))
