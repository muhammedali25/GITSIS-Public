import { stripHtml } from '../../../utils/format.js'
import { ancestorsOf, indexById } from '../documentModel.js'

export const notApplicable = (language) =>
  language === 'en' ? 'Not applicable.' : 'Uygulanabilir değil.'
export const noneToReport = (language) => (language === 'en' ? 'None.' : 'Yoktur.')

function hasContent(node) {
  if (node.kind === 'requirement')
    return Boolean(node.requirementId && !node.requirement?.deletedAt)
  if (node.kind === 'testItem') return Boolean(node.testCaseId && !node.testCase?.deletedAt)
  if (node.kind !== 'text' && node.kind !== 'clause') return false
  const html = node.body || ''
  return (
    /<img\b/i.test(html) ||
    Boolean(
      stripHtml(html)
        .replace(/&#(?:160|xA0);|[\u200B-\u200D\uFEFF]/gi, '')
        .trim(),
    )
  )
}

// Use the full saved tree, independent of folding, search and the rendered page.
// A renamed heading keeps its binding. A matching title cannot restore a lost binding.
export function purposeSections(doc, nodes, lang) {
  if (!doc?.purposeKey || !doc.purposeGuide?.length) return []
  const byId = indexById(nodes)
  const filled = new Set()
  for (const entry of doc.purposeGuide) {
    if (!entry.nodeId || byId.get(entry.nodeId)?.kind !== 'heading') continue
    if (entry.hasDetail || (Number.isInteger(entry.autoCount) && entry.autoCount > 0))
      filled.add(entry.nodeId)
  }
  for (const node of nodes) {
    if (!filled.has(node.id) && !hasContent(node)) continue
    for (const id of ancestorsOf(byId, node.id)) filled.add(id)
  }
  return doc.purposeGuide.map((entry) => {
    const node = entry.nodeId && byId.get(entry.nodeId)
    const available = node?.kind === 'heading'
    const automatic =
      Number.isInteger(entry.autoCount) && entry.autoCount >= 0 ? entry.autoCount : null
    return {
      key: entry.key,
      nodeId: available ? node.id : null,
      title:
        (available && node.heading?.trim()) ||
        entry[doc.purposeLanguage] ||
        entry[lang] ||
        entry.tr,
      number: available ? node.number : null,
      help: lang === 'en' ? entry.helpEn || entry.helpTr : entry.helpTr || entry.helpEn,
      status: !available ? 'unavailable' : filled.has(entry.nodeId) ? 'complete' : 'missing',
      action: entry.action,
      auto: entry.auto,
      automatic: available ? automatic : null,
    }
  })
}

export function referenceDocuments(map, documentId) {
  const related = new Set()
  for (const { fromDocumentId, toDocumentId } of map.links || []) {
    if (fromDocumentId === documentId) related.add(toDocumentId)
    if (toDocumentId === documentId) related.add(fromDocumentId)
  }
  return (map.documents || []).filter((d) => d.id !== documentId && related.has(d.id))
}

export function requirementReference(row) {
  const anchor = document.createElement('a')
  anchor.dataset.itemId = row.id
  anchor.textContent = row.text_id
  return `<p>${anchor.outerHTML}</p>`
}

export function productTreeBody(lines) {
  return lines
    .map((line) => {
      const paragraph = document.createElement('p')
      paragraph.textContent = line
      return paragraph.outerHTML
    })
    .join('')
}
