import { componentKeyOf } from '../../../utils/permissions.js'
import { fold } from '../fuzzy.js'

const CODE = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,119}$/u
const CODE_MARKER = /[\p{N}._-]/u
const SUFFIX = /['’](?:y?[ıiuüae])$/iu

/** Parse an explicit verb without interpreting free text or a record-search prefix as an action. */
export function parseCommandIntent(query) {
  const raw = String(query ?? '')
    .normalize('NFC')
    .trim()
  if (!raw || raw.startsWith('#') || /[\p{Cc}\p{Cf}]/u.test(raw)) return null
  const forced = raw.startsWith('>')
  const words = (forced ? raw.slice(1) : raw).trim().split(/\s+/)
  const folded = words.map(fold)

  const code = (value, turkish = false) => {
    const token = turkish ? value.replace(SUFFIX, '') : value
    return CODE.test(token) && (forced || CODE_MARKER.test(token)) ? token : null
  }
  if (words.length === 2 && folded[0] === 'open') {
    const operand = code(words[1])
    return operand ? { kind: 'open', codes: [operand] } : null
  }
  if (words.length === 2 && folded[1] === 'ac') {
    const operand = code(words[0], true)
    return operand ? { kind: 'open', codes: [operand] } : null
  }
  if (words.length === 4 && folded[0] === 'link' && folded[2] === 'to') {
    const source = code(words[1])
    const target = code(words[3])
    return source && target ? { kind: 'link', codes: [source, target] } : null
  }
  if (words.length === 3 && folded[2] === 'bagla') {
    const source = code(words[0], true)
    const target = code(words[1], true)
    return source && target ? { kind: 'link', codes: [source, target] } : null
  }
  return null
}

const RECORD_TYPES = new Set([
  'requirement',
  'testcase',
  'glossary',
  'document',
  'defect',
  'changeRequest',
])
const LINK_TYPES = new Set(['requirement', 'testcase', 'glossary'])

export const isLinkOperand = (row) => LINK_TYPES.has(row.entityType)
export const commandRecordKey = (row) => `${row.entityType}:${row.id}`

export function groupResolvedCodes(codes, response) {
  const byQuery = new Map(codes.map((query) => [query, new Map()]))
  for (const row of response?.items || []) {
    const matches = byQuery.get(row.query)
    if (!matches || !row.id || !RECORD_TYPES.has(row.entityType)) continue
    matches.set(commandRecordKey(row), row)
  }
  return codes.map((query) => ({
    query,
    candidates: [...byQuery.get(query).values()].sort(
      (a, b) =>
        a.entityType.localeCompare(b.entityType) ||
        String(a.title || '').localeCompare(b.title || ''),
    ),
  }))
}

export function commandRecordLocation(row) {
  const id = encodeURIComponent(row.id)
  switch (row.entityType) {
    case 'requirement':
    case 'testcase':
      return { page: componentKeyOf(row.entityType, row.type), search: `item=${id}` }
    case 'glossary':
      // The glossary list has an existing exact-code query, including for deep links.
      return {
        page: 'glossary',
        search: `query=${encodeURIComponent(`code = ${JSON.stringify(row.code)}`)}`,
      }
    case 'document':
      return { page: 'spec-document', search: `doc=${id}` }
    case 'defect':
      return { page: 'defects', search: `defect=${id}` }
    case 'changeRequest':
      return { page: 'change-requests', search: `cr=${id}` }
    default:
      return null
  }
}
