import { ancestorsOf, indexById } from './documentModel.js'

export const tadSections = [
  ['tad_refs', 'Adreslenen Gereksinimler', 'Addressed Requirements'],
  ['preconditions', 'Önkoşullar', 'Preconditions'],
  ['test_inputs', 'Test Girdileri', 'Test Inputs'],
  ['tad_expected', 'Beklenen Test Sonuçları', 'Expected Test Results'],
  ['evaluation_criteria', 'Test Sonuçlarını Değerlendirme Kriteri', 'Evaluation Criteria'],
  ['tad_procedure', 'Test Prosedürü', 'Test Procedure'],
  ['assumptions_constraints', 'Varsayım ve Kısıtlar', 'Assumptions and Constraints'],
]

export function tadHeadingTitle(attributes, index, lang) {
  const override = attributes?.['tad_heading_' + (index + 1)]
  return (
    (typeof override === 'string' && override.trim()) || tadSections[index][lang === 'en' ? 2 : 1]
  )
}

// Directory anchors address parts of a test, never independent database records.
export const tadAnchor = (id, key) => id + '/tad/' + key

export function tadDirectory(nodes, lang, readable) {
  const cases = new Map()
  const targets = new Map()
  const rows = []
  for (const node of nodes) {
    if (node.kind === 'heading') rows.push(node)
    if (node.kind !== 'testItem' || !node.tadNumber || !node.testCase || !readable(node)) continue
    const { id, depth, tadNumber, testCase } = node
    const heading = testCase.title || (lang === 'en' ? 'Untitled test' : 'Başlıksız test')
    const item = { kind: 'heading', id, depth, number: tadNumber, heading }
    const children = tadSections.map(([key], i) => ({
      kind: 'heading',
      id: tadAnchor(id, key),
      depth: depth + 1,
      key,
      number: tadNumber + '.' + (i + 1),
      heading: tadHeadingTitle(testCase.attributes, i, lang),
    }))
    cases.set(id, { item, children })
    for (const target of [item, ...children]) targets.set(target.id, id)
    rows.push(item, ...children)
  }
  return { rows, cases, targets }
}

// Resolve the actual section from the template. A heading named "4" elsewhere is not a target.
export function tadOutline(doc, byId) {
  if (doc?.purposeKey !== 'tdk21') return null
  const guideId = (key) => doc.purposeGuide?.find((s) => s.key === key)?.nodeId
  const original = byId.get(guideId('durumlar'))
  const definitionsId = guideId('tanimlar') || original?.parentNodeId
  const caseIds = new Set()
  for (const node of byId.values()) {
    if (!definitionsId || node.kind !== 'heading' || node.parentNodeId !== definitionsId) continue
    if (node.id === original?.id || node.attributes?.tadCategory?.role === 'cases')
      caseIds.add(node.id)
  }
  return {
    grouped: true,
    definitionsId,
    defaultId: caseIds.size === 1 ? [...caseIds][0] : undefined,
    caseIds,
  }
}

// null means outside Test Definitions. undefined means that a category must be chosen there.
export function tadCaseParent(outline, byId, nodeId) {
  if (!outline) return
  if (!outline.definitionsId || !nodeId) return null
  if (nodeId === outline.definitionsId) return outline.defaultId
  for (const id of [nodeId, ...ancestorsOf(byId, nodeId)]) {
    if (outline.caseIds.has(id)) return id
  }
  return null
}

// Only legacy data without an outline number needs the original single-group prefix.
function caseNumber(parent, position, sectionNumber) {
  return (parent?.number || sectionNumber || '4.1') + '.' + position
}

// Within a section, headings and test cases occupy the same outline level.
// Unparented legacy tests use the fallback group, not the chapter counter.
const numberedSibling = (node, parent) =>
  node.kind === 'testItem' || (parent != null && node.kind === 'heading')

export function numberTadCases(nodes) {
  const headings = new Map()
  const counts = new Map()
  return nodes.map((node) => {
    const parent = node.parentNodeId ?? null
    const section = headings.get(parent)
    const position = (counts.get(parent) || 0) + 1
    if (numberedSibling(node, parent)) counts.set(parent, position)
    if (node.kind === 'heading') {
      const number = section?.number ? section.number + '.' + position : node.number
      const heading = number === node.number ? node : { ...node, number, sectionNumber: number }
      headings.set(node.id, heading)
      return heading
    }
    const row =
      section?.number && node.sectionNumber !== section.number
        ? { ...node, sectionNumber: section.number }
        : node
    if (node.kind !== 'testItem') return row
    const tadNumber = caseNumber(section, position, row.sectionNumber)
    return row.tadNumber === tadNumber ? row : { ...row, tadNumber }
  })
}

export function nextTadNumber(nodes, placement, byId = indexById(nodes)) {
  if (!placement) return
  const anchor = byId.get(placement.beforeNodeId || placement.afterNodeId)
  const parent = placement.parentNodeId ?? anchor?.parentNodeId ?? null
  let n = 1
  for (const node of nodes) {
    if (placement.position === 'first') break
    if ((node.parentNodeId ?? null) !== parent) continue
    if (placement.beforeNodeId && node.id === placement.beforeNodeId) break
    if (numberedSibling(node, parent)) n++
    if (placement.afterNodeId && node.id === placement.afterNodeId) break
  }
  return caseNumber(byId.get(parent), n, anchor?.sectionNumber)
}
