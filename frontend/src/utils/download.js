// ============================================================================
//  download.js — Blob'u tarayıcıya "indir" olarak verir.
// ============================================================================

/** Blob'u verilen dosya adıyla indirir (görünmez <a download>). */
export function saveBlob(blob, filename) {
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => window.URL.revokeObjectURL(url), 10000)
}
