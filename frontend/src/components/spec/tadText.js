import { cleanEditorHtml, flatTextOf, isBlankHtml, plainOfHtml } from '../../utils/richDom.js'
import { tadSections } from './tadModel.js'

// These string columns historically contain literal text, including examples of HTML.
// Only the editor opts into markup. Keep in sync with backend/src/tadRich.js.
const marker = '<!--gitsis-tad:v1-->'
export const isTadRich = (value) => typeof value === 'string' && value.startsWith(marker)
export const isTadField = (key) => tadSections.some(([field]) => field === key)
export const hasRichDefinition = (row) =>
  isTadRich(row?.preconditions) ||
  tadSections.some(([key]) => isTadRich(row?.attributes?.[key])) ||
  (Array.isArray(row?.steps) &&
    row.steps.some((step) => isTadRich(step?.action) || isTadRich(step?.expected)))
const escapeText = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\r?\n/g, '<br>')

export function tadHtml(value) {
  return isTadRich(value)
    ? cleanEditorHtml(value.slice(marker.length))
    : escapeText(String(value ?? ''))
}

export function tadStored(html) {
  if (isBlankHtml(html)) return ''
  // Keep unformatted edits interoperable with existing text fields.
  if (!html.includes('<')) {
    const text = html.includes('&') ? plainOfHtml(html) : html
    if (!isTadRich(text.trimStart())) return text
  }
  return marker + html
}

export const tadPlain = (value) => (isTadRich(value) ? plainOfHtml(tadHtml(value)) : value)

// For summaries: a picture leaves a mark, so a field with only a picture is not shown as empty.
export const tadSummary = (value) =>
  isTadRich(value) ? plainOfHtml(tadHtml(value).replace(/<img\b[^>]*>/gi, '▧')) : value

export function appendTadNote(notes, code) {
  if (!isTadRich(notes)) {
    const next = notes ? notes + '\n' + code : code
    return isTadRich(next.trimStart()) ? tadStored(escapeText(next)) : next
  }
  return tadStored(tadHtml(notes) + '<p>' + escapeText(code) + '</p>')
}

// Match visible text across inline formatting. Never edit an href, image ID or attribute.
export function removeTadToken(notes, code, pattern) {
  if (!isTadRich(notes)) return notes.replace(pattern, (token) => (token === code ? '' : token))
  const { body } = new DOMParser().parseFromString(tadHtml(notes), 'text/html')
  const { text, segs } = flatTextOf(body)
  for (const match of [...text.matchAll(pattern)].reverse()) {
    if (match[0] !== code) continue
    for (const { node, start } of segs) {
      const from = Math.max(0, match.index - start)
      const to = Math.min(node.length, match.index + code.length - start)
      if (to > from) node.deleteData(from, to - from)
    }
  }
  for (const anchor of body.querySelectorAll('a')) {
    if (!anchor.textContent.trim() && !anchor.querySelector('img')) anchor.remove()
  }
  return tadStored(cleanEditorHtml(body.innerHTML))
}
