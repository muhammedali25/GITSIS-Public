import { getEditability } from '../../services/writingService.js'
import { localBlock, saveReplaced } from '../spec/replace/useDocReplace.jsx'
import { replaceableFields } from '../spec/replace/replaceText.js'
import { inApprovalProcess } from '../spec/writing/autosave.js'
import { entityOfNode, versionOfNode } from '../spec/writing/writingModel.js'
import { noteRequiredBy } from '../spec/writing/useNotePolicy.js'

const marks = { bold: ['strong', 'strong,b'], italic: ['em', 'em,i'], underline: ['u', 'u'] }
const protectedContent = [
  'table',
  'a',
  'code',
  'pre',
  'script',
  'style',
  'svg',
  'math',
  'figure',
  'figcaption',
  '[contenteditable="false"]',
  '[data-file-id]',
  '[data-doc-id]',
  '[data-node-id]',
  '[data-item-id]',
  '[data-gitsis-diagram]',
  '[style*="Cambria Math" i]',
].join(',')

// Work on the stored HTML, never the decorated screen (which may contain
// temporary highlights or blob URLs). Only wrap ordinary text leaves.
export function formatBody(html, mark) {
  if (!html || !Object.hasOwn(marks, mark)) return html
  const [tag, existing] = marks[mark]
  const template = document.createElement('template')
  template.innerHTML = html
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
  const leaves = []
  while (walker.nextNode()) {
    const text = walker.currentNode
    if (!text.data.trim() || text.parentElement?.closest(protectedContent + ',' + existing))
      continue
    leaves.push(text)
  }
  if (!leaves.length) return html
  for (const text of leaves) {
    const wrapper = document.createElement(tag)
    text.replaceWith(wrapper)
    wrapper.append(text)
  }
  return template.innerHTML
}

export function mayFormat(node, env) {
  if (!['text', 'clause', 'requirement'].includes(node?.kind)) return false
  if (env.blocked || localBlock(node, env) || inApprovalProcess(node, env)) return false
  if (node.kind === 'requirement') {
    const row = env.reqOf?.(node.requirementId) ?? node.requirement
    if (!row || row.approvalStatus === 'Approved' || row.version !== versionOfNode(node))
      return false
  }
  return Number.isInteger(versionOfNode(node)) && Boolean(entityOfNode(node)?.id)
}

export const richField = (node) => replaceableFields(node).find((field) => field.rich)

// Use the same batch availability check and lock/version/note save as Replace All.
// A missing check, stale selection or pending approval must never become a write.
export async function formatSelection(selected, mark, note, current) {
  const env = current()
  const groups = new Map()
  const result = { saved: 0, skipped: selected.length, failed: 0, note: 0 }
  if (!env || env.blocked || (noteRequiredBy(env.notePolicy, env.doc) && note.length < 3))
    return result
  for (const node of selected) {
    if (!mayFormat(node, env)) continue
    const field = richField(node)
    if (!field) continue
    const html = formatBody(field.value, mark)
    if (html === field.value) continue
    const { entity, id } = entityOfNode(node)
    if (!groups.has(entity)) groups.set(entity, new Map())
    groups.get(entity).set(id, { node, field, html })
  }
  for (const [entity, entries] of groups) {
    if (!current() || current().blocked) break
    const available = await getEditability(env.projectId, entity, [...entries.keys()])
    for (const [id, { node, field, html }] of entries) {
      const latest = current()
      if (
        !latest ||
        latest.blocked ||
        latest.docId !== env.docId ||
        latest.projectId !== env.projectId
      )
        return result
      const live = latest.byId.get(node.id)
      const check = available.get(id)
      if (
        !check?.editable ||
        check.needsChangeRequest ||
        check.reasons?.length ||
        (check.version != null && check.version !== versionOfNode(node)) ||
        !mayFormat(live, latest) ||
        live.kind !== node.kind ||
        entityOfNode(live).id !== id ||
        versionOfNode(live) !== versionOfNode(node) ||
        richField(live)?.value !== field.value ||
        (noteRequiredBy(latest.notePolicy, latest.doc) && note.length < 3)
      )
        continue
      const status = await saveReplaced(latest, live, { [field.field]: html }, note)
      result.skipped--
      if (status === 'ok') result.saved++
      else if (status === 'note') result.note++
      else result.failed++
    }
  }
  return result
}
