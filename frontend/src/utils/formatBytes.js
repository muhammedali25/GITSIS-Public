export function formatBytes(size, lang) {
  if (!Number.isFinite(size)) return '—'
  const format = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 })
  if (size >= 1024 ** 3) return `${format.format(size / 1024 ** 3)} GB`
  if (size >= 1024 ** 2) return `${format.format(size / 1024 ** 2)} MB`
  if (size >= 1024) return `${format.format(size / 1024)} KB`
  return `${format.format(size)} B`
}
