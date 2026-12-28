import * as api from './apiClient.js'

const coverPath = (projectId, documentId) =>
  `/projects/${encodeURIComponent(projectId)}/spec-documents/${encodeURIComponent(documentId)}/word-cover`

export const getWordCover = (projectId, documentId, config) =>
  api.get(coverPath(projectId, documentId), undefined, config)

export function saveWordCover(projectId, documentId, expectedRevision, wordCover, config) {
  const path = coverPath(projectId, documentId)
  const body = { expectedRevision, wordCover }
  return config ? api.patch(path, body, config) : api.patch(path, body)
}

// Creation choices and the download allowlist share one catalog. A live document's
// compatible formats still come from the server (e.g. test plans can include tests).
export const TDK_BY_CONTENT = {
  requirement: ['tdk04', 'tdk15', 'tdk17', 'tdk19'],
  test: ['tdk21', 'tdk22'],
  structured: ['tdk14a', 'tdk14b', 'tdk16', 'tdk18', 'tdk20', 'tdk24', 'tdk29', 'tdk31', 'tdk38'],
}
export const TDK_FORMATS = Object.values(TDK_BY_CONTENT).flat().sort()

export function coverFormats(view) {
  if (!Array.isArray(view?.formats)) return []
  return [...new Set(view.formats.filter((key) => TDK_FORMATS.includes(key)))]
}

// A compatible format is not a selection. Only a saved cover can choose a TDK export.
// A document and its cover may have been fetched at different times.
export function resolveCover(view, documentPurpose) {
  const saved = view?.wordCover
  if (!Array.isArray(view?.formats) || typeof saved?.format !== 'string') return null
  const purposeKey = view.purposeKey || documentPurpose
  const formats = coverFormats(view)
  if (!purposeKey) return { ...view, formats }
  if (
    (documentPurpose && documentPurpose !== purposeKey) ||
    saved.format !== purposeKey ||
    !formats.includes(purposeKey) ||
    !['tr', 'en'].includes(saved.language)
  )
    return null
  return { ...view, purposeKey, formats: [purposeKey] }
}

function validDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
}

export function hasReportPeriod(details) {
  const { periodStart, periodEnd } = details || {}
  return validDate(periodStart) && validDate(periodEnd) && periodStart <= periodEnd
}

export function numberingKind(view, purpose) {
  if (!view) return null
  if (Object.hasOwn(view, 'numberingKind')) {
    return ['requirement', 'test'].includes(view.numberingKind) ? view.numberingKind : null
  }
  const groups = view.numberingGroups
  if (!Array.isArray(groups?.system) || !Array.isArray(groups?.component)) return null
  const formats = coverFormats(view)
  // Only the two test plans can also be offered with numbered test items.
  if (
    formats.some(
      (key) => TDK_BY_CONTENT.structured.includes(key) && key !== 'tdk14a' && key !== 'tdk14b',
    )
  )
    return null
  if (formats.some((key) => TDK_BY_CONTENT.requirement.includes(key))) return 'requirement'
  if (formats.some((key) => TDK_BY_CONTENT.test.includes(key))) return 'test'
  // An empty document can have an authoring purpose before its first item exists.
  return ['requirement', 'test'].includes(purpose) ? purpose : null
}

/**
 * Yeni gereksinimde seçilebilen TDK 28 grupları: `{ groups, defaultCode }`, seçilecek bir şey yoksa null.
 * Kapak okunamazsa da null döner, numarayı sunucu varsayılan gruptan verir.
 */
export async function tdk28Groups(projectId, doc) {
  const purpose = doc?.type?.authoringPurpose
  if (!projectId || !doc?.id || doc.nativeWord || (purpose === 'text' && doc.officeAvailable))
    return null
  try {
    const view = await getWordCover(projectId, doc.id)
    const policy = view?.wordCover?.numbering
    if (policy?.mode !== 'tdk28' || numberingKind(view, purpose) !== 'requirement') return null
    const groups = view.numberingGroups?.[policy.level]
    return groups?.length > 1 ? { groups, defaultCode: policy.group } : null
  } catch {
    return null
  }
}

export function coverFields(view, format) {
  const fields = view?.fieldsByFormat?.[format]
  const list = Array.isArray(fields) ? fields : []
  if (format !== 'tdk38') return list
  // Keep a missing/invalid period repairable even if field metadata is incomplete.
  const dates = [
    { key: 'periodStart', tr: 'Dönem başlangıcı', en: 'Period start', type: 'date' },
    { key: 'periodEnd', tr: 'Dönem bitişi', en: 'Period end', type: 'date' },
  ]
  return [...dates.filter((date) => !list.some((f) => f.key === date.key)), ...list]
}

export function defaultGroup(groups = []) {
  return groups.find(({ code }) => code === '0200')?.code || groups[0]?.code || '0200'
}

export function coverDraft(view, kind) {
  const form = { ...view.wordCover }
  if (kind) {
    const saved = form.numbering
    const level = saved?.level === 'component' ? 'component' : 'system'
    form.numbering = {
      mode: saved?.mode === 'tdk28' ? 'tdk28' : 'existing',
      level,
      componentCode: level === 'component' ? saved?.componentCode || '' : '',
      group: kind === 'test' ? '' : saved?.group || defaultGroup(view.numberingGroups?.[level]),
    }
  } else delete form.numbering
  if (view.fieldsByFormat || view.formats?.includes('tdk38')) {
    const details = form.details || {}
    form.details = Object.fromEntries(
      coverFields(view, form.format)
        .filter(({ key }) => typeof details[key] === 'string')
        .map(({ key }) => [key, details[key]]),
    )
  } else delete form.details
  return form
}
