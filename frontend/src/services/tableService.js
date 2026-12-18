// ============================================================================
//  tableService.js — Aşama 2b-2 (toplu ve tablo işleri). Sözleşme:
//  denetim/yol-haritasi/06-asama1-api-sozlesmesi.md, "2b-2 (ek)" bölümü.
//    toplu alan değiştirme (önizleme + uygulama), çoğaltma, doğrulayan test,
//    görünümü Excel'e aktarma, Excel'den güncelleme (önizleme + uygulama).
// ============================================================================
import * as api from './apiClient.js'

const base = (pid) => `/projects/${pid}`

/** Toplu alan değiştirme. dryRun: true ise sunucu hiçbir şey yazmaz (önizleme). */
export const bulkUpdate = (pid, body) => api.post(`${base(pid)}/bulk/update`, body)

/** Çoğaltma: { entityType, ids, options, dryRun }. */
export const duplicateItems = (pid, body) => api.post(`${base(pid)}/items/duplicate`, body)

/** Gereksinimden doğrulayan test (test + bağ + isteğe bağlı belge düğümü, tek işlem). */
export const createVerifyingTest = (pid, requirementId, body) =>
  api.post(`${base(pid)}/requirements/${encodeURIComponent(requirementId)}/verifying-test`, body)

/** Belgede yeni test maddesi (POST .../nodes { kind: 'testItem', testCase }). */
export const createTestNode = (pid, docId, body) =>
  api.post(`${base(pid)}/spec-documents/${encodeURIComponent(docId)}/nodes`, {
    kind: 'testItem',
    ...body,
  })

/** Görünümü Excel'e aktarır: { blob, filename }. */
export async function exportViewXlsx(pid, body) {
  try {
    const res = await api.http.post(`${base(pid)}/export/view`, body, {
      responseType: 'blob',
      timeout: 120000,
    })
    return {
      blob: res.data,
      filename: api.filenameFromDisposition(res.headers?.['content-disposition']) || 'gorunum.xlsx',
    }
  } catch (err) {
    // Blob olarak gelen hata gövdesini JSON'a çevirip standart hataya yükselt.
    const data = err?.response?.data
    if (data instanceof Blob) {
      try {
        err.response.data = JSON.parse(await data.text())
      } catch {
        /* ham bırak */
      }
    }
    throw api.toError(err)
  }
}

const form = (file, fields = {}) => {
  const fd = new FormData()
  fd.append('file', file)
  for (const [k, v] of Object.entries(fields)) if (v != null) fd.append(k, v)
  return fd
}
/** Excel'den güncelle — önizleme (hiçbir şey yazılmaz). */
export const previewViewUpdate = (pid, file) =>
  api.upload(`${base(pid)}/import/view-update/preview`, form(file), { timeout: 120000 })
/** Excel'den güncelle — seçilen satırları uygular. */
export const applyViewUpdate = (pid, file, selectedRows, changeNote) =>
  api.upload(
    `${base(pid)}/import/view-update/apply`,
    form(file, { selectedRows: JSON.stringify(selectedRows), changeNote: changeNote || null }),
    { timeout: 120000 },
  )
