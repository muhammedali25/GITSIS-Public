import { get } from '../../services/apiClient.js'
import { makeModel, REQ_COMPONENTS, TEST_COMPONENTS } from '../../utils/dataModel.js'
import { QUERY_MAX_LENGTH, quoteValue } from '../../utils/queryLang.js'
import { projectPath } from '../../utils/routes.js'
import { resultLink } from '../../utils/searchUtils.js'

// Keep each menu entry inside the table query's IN-list and text limits.
const MAX_CODES = 100
const codeQuery = (codes) => `code IN (${codes.join(', ')})`

function codeBatches(codes) {
  const batches = []
  let batch = []
  let length = codeQuery([]).length
  for (const code of codes) {
    const literal = quoteValue(code)
    const extra = literal.length + (batch.length ? 2 : 0)
    if (batch.length && (batch.length === MAX_CODES || length + extra > QUERY_MAX_LENGTH)) {
      batches.push(batch)
      batch = []
      length = codeQuery([]).length
    }
    batch.push(literal)
    length += literal.length + (batch.length > 1 ? 2 : 0)
  }
  if (batch.length) batches.push(batch)
  return batches
}

export function searchTableTargets(items, projectId, allProjects) {
  const groups = new Map()
  for (const result of items) {
    if (result.type !== 'requirement' && result.type !== 'testcase') continue
    if (!result.code || !result.projectId || (!allProjects && result.projectId !== projectId))
      continue
    const key = JSON.stringify([result.projectId, result.type, result.subtype])
    if (!groups.has(key)) groups.set(key, { result, codes: new Set() })
    groups.get(key).codes.add(result.code)
  }
  return [...groups].flatMap(([key, { result, codes }]) => {
    const batches = codeBatches(codes)
    return batches.map((batch, index) => ({
      key: `${key}:${index}`,
      result,
      query: codeQuery(batch),
      count: batch.length,
      part: batches.length > 1 ? `${index + 1}/${batches.length}` : '',
    }))
  })
}

export function searchTablePath(projectId, page, query) {
  // The table uses its server-side query mode to show the exact records already matched by search.
  return `${projectPath(projectId, page)}?${new URLSearchParams({ query })}`
}

export async function tablePageFor(result, activeProjectId, request) {
  const pages = result.type === 'requirement' ? REQ_COMPONENTS : TEST_COMPONENTS
  let page
  if (result.projectId === activeProjectId) {
    page = resultLink(result)?.page
  } else {
    // Resolve the other project's type mapping without switching the active model.
    const data = await get(
      `/projects/${encodeURIComponent(result.projectId)}/data-model`,
      {},
      request,
    )
    page = makeModel(data).componentOf(result.subtype)
  }
  return pages.includes(page) ? page : null
}
