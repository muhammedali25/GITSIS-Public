import { cleanEditorHtml } from '../../../utils/richDom.js'
import { uploadRichImage } from '../../rich/richImageUpload.js'
import { DIAGRAM_ATTR } from './diagramModel.js'
import { diagramBounds, diagramPng } from './diagramCanvas.js'
import { insertedDiagram } from './diagramTransfer.js'

export function markDiagrams(root, title) {
  for (const image of root.querySelectorAll('img[' + DIAGRAM_ATTR + ']')) {
    image.tabIndex = 0
    image.setAttribute('role', 'button')
    image.setAttribute('aria-haspopup', 'dialog')
    image.setAttribute('aria-label', image.alt ? title + ' · ' + image.alt : title)
    image.title = title
  }
}

// A missing endpoint on a previous server has no application code. A hidden
// or removed item is also a 404, but carries NOT_FOUND. Never retry through
// the less specific library endpoint or strip the diagram source.
function uploadFailure(error, target) {
  const { status, code } = error ?? {}
  if (status === 404) return target && !code ? 'serviceMissing' : 'targetMissing'
  if (status === 401) return 'sessionExpired'
  if (status === 423 || ['APPROVAL_LOCKED', 'WORKFLOW_LOCKED', 'EDIT_LOCKED'].includes(code))
    return 'locked'
  if (status === 403) return 'forbidden'
  if (status === 413) return 'tooLarge'
  if (status === 415) return 'unsupportedImage'
  if (!status && ['ERR_NETWORK', 'ETIMEDOUT', 'ECONNABORTED'].includes(code)) return 'offline'
  return 'uploadFailed'
}

// Keep the editable source on the item. Only the preview goes into the file library.
// Always create a new file, including for edits.
// Check both the sanitizer contract and the live destination before mutating the editor.
export async function saveDiagramImage(session, model, source, alt, active) {
  const { root, original, range, projectId, documentId, itemClearance, snapshot } = session
  const current = () =>
    active() &&
    root.isConnected &&
    !root.closest('[inert], fieldset:disabled') &&
    root.contains(range.startContainer) &&
    (!original || root.contains(original)) &&
    cleanEditorHtml(root.innerHTML) === snapshot
  if (!current()) return 'stale'
  const image = document.createElement('img')
  image.setAttribute(DIAGRAM_ATTR, source)
  image.alt = alt
  const display = Number(original?.getAttribute('width')) || diagramBounds(model).width
  image.setAttribute('width', String(Math.max(48, Math.min(1600, Math.round(display)))))
  // This placeholder lives only on the detached probe, never in the document.
  image.setAttribute('data-file-id', '00000000-0000-4000-8000-000000000000')
  if (!cleanEditorHtml(image.outerHTML).includes(DIAGRAM_ATTR + '="' + source + '"'))
    return 'blocked'
  let file
  try {
    file = await diagramPng(model)
  } catch {
    return 'previewFailed'
  }
  if (!current()) return 'stale'
  let fileId
  try {
    fileId = await uploadRichImage(projectId, file, {
      documentId,
      itemClearance,
      diagramTarget: session.target,
    })
  } catch (error) {
    return current() ? uploadFailure(error, session.target) : 'stale'
  }
  if (!current()) return 'stale'
  image.setAttribute('data-file-id', fileId)
  const expected = cleanEditorHtml(image.outerHTML)
  if (!expected.includes(DIAGRAM_ATTR + '="' + source + '"')) return 'blocked'

  if (original) original.replaceWith(image)
  else range.insertNode(image)
  if (!cleanEditorHtml(root.innerHTML).includes(expected)) {
    if (original) image.replaceWith(original)
    else image.remove()
    return 'blocked'
  }
  range.setStartAfter(image)
  range.collapse(true)
  insertedDiagram(model, image)
  return null
}
