import { get, post } from './apiClient.js'

const path = (pid) => `/projects/${encodeURIComponent(pid)}/import-undo`
const options = { timeout: 140000 }

export const listImportUndo = (pid, offset, signal) => get(path(pid), { offset }, { signal })
export const previewImportUndo = (pid, id) =>
  post(`${path(pid)}/${encodeURIComponent(id)}/preview`, {}, options)
export const applyImportUndo = (pid, { id, token, expires }, reason) =>
  post(`${path(pid)}/${encodeURIComponent(id)}/apply`, { token, expires, reason }, options)
