import { officeDocument } from './officePalette.js'

// Word draws the page on a canvas. Only ask the ready document in this specific
// pane for its selection. There is no access to the clipboard or to DOCX editing.
function word(frame) {
  const win = officeDocument(frame)?.defaultView
  const api = win?.Common?.UI?.Themes?.api || win?.Asc?.editor || win?.editor
  const builder = win?.AscBuilder?.Word?.Api || win?.AscBuilder?.Api || win?.Api
  return { api, builder }
}

const options = { Numbering: false }
const clean = (value) =>
  typeof value === 'string'
    ? value.replace(/\r\n?/g, '\n').replace(/[^\t\n\u0020-\uffff]/g, '')
    : ''

export function selectionText(frame) {
  const { api, builder } = word(frame)
  if (api?.asc_GetSelectedText) return clean(api.asc_GetSelectedText(false, options))
  if (!builder?.GetDocument) throw new Error('officeNotReady')
  return clean(builder.GetDocument().GetRangeBySelect()?.GetText(options))
}

export function officeAnchor(frame, source) {
  const raw = selectionText(frame)
  if (!raw.trim()) throw new Error('officeSelectHint')
  if (raw.length > 1000) throw new Error('officeLong')
  if (!source) throw new Error('officeNotReady')
  const anchor = { quote: raw, source }
  // Positions are hints only. A selection in tables or spanning paragraphs
  // may not have a portable character offset, so keep the original quote.
  try {
    const range = word(frame).builder.GetDocument().GetRangeBySelect()
    const start = range.GetStartPos(),
      end = range.GetEndPos()
    if (
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end > start &&
      end <= 100000000 &&
      end - start <= 8192 &&
      clean(range.GetText(options)) === raw
    ) {
      Object.assign(anchor, { start, end })
    }
  } catch {
    /* Quoted text can still be located by a unique literal match. */
  }
  return anchor
}

export function findOfficeText(frame, anchor) {
  const { api, builder } = word(frame)
  const doc = builder?.GetDocument?.()
  if (!doc) return 'officeNotReady'
  const literal = anchor.quote
  const matches = (r) => r && clean(r.GetText(options)) === literal
  let match
  if (anchor.current && Number.isInteger(anchor.start) && Number.isInteger(anchor.end)) {
    try {
      const candidate = doc.GetRange(anchor.start, anchor.end)
      if (matches(candidate)) match = candidate
    } catch {
      /* Outdated positions are never used without checking the quote. */
    }
  }
  if (!match) {
    const found = doc.Search(literal.trim(), true) || []
    if (found.length > 1) return 'officeSeveral'
    if (!found.length || clean(found[0].GetText(options)).trim() !== literal.trim())
      return 'officeMissing'
    match = found[0]
  }
  const page = match.GetStartPage?.()
  if (Number.isInteger(page) && page >= 0) {
    if (doc.GoToPage) doc.GoToPage(page)
    else api?.goToPage?.(page)
  }
  if (match.Select() === false) return 'officeMissing'
  frame.focus()
  return null
}

// Follow frame replacement on retry and clean up all document handlers on
// navigation, minimizing the document or loss of comment permission.
export function watchWordSelection(root, onPosition, attach) {
  let current, detach
  function sync() {
    const frame = root.querySelector('.eow-frame[data-office-source] iframe')
    const doc = officeDocument(frame)
    if (doc === current) return
    detach?.()
    current = doc
    if (!doc) return
    let timer
    const clear = () => {
      clearTimeout(timer)
      onPosition(null)
    }
    const selected = (e) => {
      clear()
      timer = setTimeout(() => {
        if (officeDocument(frame) !== doc) return
        try {
          if (!selectionText(frame).trim()) return
          const box = frame.getBoundingClientRect()
          const parent = root.getBoundingClientRect()
          const x = box.left - parent.left + (e.clientX ?? box.width / 2)
          const y = box.top - parent.top + (e.clientY ?? 16)
          onPosition({
            left: Math.max(6, Math.min(x + 8, box.right - parent.left - 188)),
            top: Math.max(6, Math.min(y + 14, box.bottom - parent.top - 46)),
          })
        } catch {
          clear()
        }
      }, 35)
    }
    const key = (e) => {
      if (e.ctrlKey && e.altKey && e.code === 'KeyM') {
        e.preventDefault()
        e.stopPropagation()
        attach()
      } else clear()
    }
    const keyUp = (e) => {
      if (e.key === 'Shift') selected(e)
    }
    const handlers = {
      pointerdown: clear,
      pointerup: selected,
      keydown: key,
      keyup: keyUp,
      wheel: clear,
      scroll: clear,
    }
    for (const [name, fn] of Object.entries(handlers)) doc.addEventListener(name, fn, true)
    detach = () => {
      clear()
      for (const [name, fn] of Object.entries(handlers)) doc.removeEventListener(name, fn, true)
    }
  }
  const observer = new MutationObserver(sync)
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-office-source'],
  })
  sync()
  return () => {
    observer.disconnect()
    detach?.()
  }
}
