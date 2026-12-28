import { plainOfHtml } from '../../utils/richDom.js'

export const abbreviationKey = (term) =>
  term.trim().normalize('NFC').replaceAll('.', '').toLocaleUpperCase('tr')

export const validExpansion = (term, value) =>
  !!value &&
  !/^(?:[-–—]+|\{\{[^{}]+\}\})$/u.test(value) &&
  abbreviationKey(value) !== abbreviationKey(term)

// The draft never leaves the editor. Only look up literal short forms locally.
// The normal server matcher also resolves phrases and inflections after a save.
const plain = (text) =>
  plainOfHtml(text.replace(/<a\b[^>]*\sdata-(?:item|doc|node)-id=[^>]*>[\s\S]*?<\/a>/gi, ' '))

export function draftDictionary(rows, projectId) {
  const result = new Map()
  for (const row of rows || []) {
    if (row.deletedAt || row.projectId !== projectId) continue
    const term = row.term.trim().normalize('NFC')
    const suffix = /^(.+?)\s*\(([^()]+)\)$/u.exec(term)
    const prefix = /^(\p{Lu}[\p{Lu}0-9&/-]{1,7})\s*[-–—:]\s*(.+)$/u.exec(term)
    const abbreviation = suffix?.[2] ?? prefix?.[1] ?? term
    if (!/^\p{Lu}[\p{Lu}0-9+._&/-]{1,31}$/u.test(abbreviation)) continue
    const raw = row.definition || ''
    const expansion = (suffix?.[1] ?? prefix?.[2] ?? (/[<&]/.test(raw) ? plain(raw) : raw))
      .normalize('NFC')
      .replace(/\s+/gu, ' ')
      .trim()
    if (!validExpansion(abbreviation, expansion)) continue
    const key = abbreviationKey(abbreviation)
    if (!result.has(key)) result.set(key, { abbreviation, expansion })
    else if (result.get(key)?.expansion !== expansion) result.set(key, null)
  }
  return result
}

export function draftMatches(dictionary, { title, heading, description, body }) {
  const matches = new Map()
  const text = [title, heading, plain(description || body || '')]
    .filter(Boolean)
    .join('\n')
    .normalize('NFC')
  const pattern =
    /(?<![\p{L}\p{N}_-])(?:\p{Lu}\.){2,10}|(?<![\p{L}\p{N}_-])\p{Lu}[\p{Lu}0-9+._&/-]{1,32}(?![\p{L}\p{N}_-])/gu
  for (const [word] of text.matchAll(pattern)) {
    const key = abbreviationKey(word)
    const match = dictionary.get(key)
    if (match) matches.set(key, match)
  }
  return matches
}
