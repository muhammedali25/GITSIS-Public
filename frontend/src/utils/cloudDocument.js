// Links can also come from saved map data. Validate at the point of use.
export function cloudAddress(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!/^https:\/\/[^/?#\\]/i.test(raw) || /[\s\\\p{Cc}]/u.test(raw) || raw.length > 4096)
    return null
  try {
    const url = new URL(raw)
    if (
      url.protocol !== 'https:' ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.href.length > 4096
    )
      return null
    return url
  } catch {
    return null
  }
}

export function openCloudDocument(value) {
  const url = cloudAddress(value)
  if (!url) return false
  window.open(url.href, '_blank', 'noopener,noreferrer')
  return true
}
