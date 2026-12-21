import { officeDocument } from './officePalette.js'

// Only the ready workbook in this document window, never another minimized
// window or the text editor. An empty source marks a locally modified draft.
export function sheetEditor(panel, source) {
  const host = panel?.parentElement?.querySelector(
    '.eow[data-office-format="xlsx"] .eow-frame[data-sheet-source]',
  )
  if (!host || host.matches('[hidden],[inert],[aria-hidden="true"],[aria-busy="true"]'))
    throw new Error('notReady')
  if (!source || host.dataset.sheetSource !== source) throw new Error('stale')
  const frame = host.querySelector('iframe')
  const doc = officeDocument(frame)
  const win = doc?.defaultView
  const api = win?.Common?.UI?.Themes?.api || win?.Asc?.editor
  if (!api?.asc_getActiveWorksheetIndex || !api.asc_getWorksheetName || !api.asc_findCell)
    throw new Error('notReady')
  return { frame, doc, api }
}

function validCell(cell) {
  const parts = typeof cell === 'string' && /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(cell)
  return parts && (parts[1].length < 3 || parts[1] <= 'XFD') && +parts[2] <= 1048576
}

export function activeCell({ api, doc }) {
  const index = api.asc_getActiveWorksheetIndex()
  const sheet = api.asc_getWorksheetName(index)
  // Request just the active cell in A1 notation, even for a range selection.
  const address = api.asc_getActiveRangeStr
    ? api.asc_getActiveRangeStr(undefined, true, true)
    : doc.defaultView.AscBuilder?.Cell?.Api?.GetActiveSheet()
        ?.GetActiveCell()
        ?.GetAddress(false, false)
  const cell = address?.replaceAll('$', '')
  if (!sheet || !validCell(cell) || api.asc_isWorksheetHidden?.(index)) throw new Error('select')
  return { sheet, cell }
}

export function locateCell(editor, anchor) {
  const { api, frame } = editor
  if (!anchor.current) throw new Error('stale')
  if (!validCell(anchor.cell) || !anchor.sheet || api.asc_getCellEditMode?.())
    throw new Error('missing')
  const index = api.asc_getActiveWorksheetIndex()
  if (api.asc_getWorksheetName(index) !== anchor.sheet) {
    // Never pass a user-supplied worksheet name to the address parser, or
    // let a sheet switch unhide a tab. Match a visible tab by exact name.
    const count = api.asc_getWorksheetsCount()
    let target = 0
    while (target < count && api.asc_getWorksheetName(target) !== anchor.sheet) target++
    if (target === count || api.asc_isWorksheetHidden(target)) throw new Error('missing')
    api.asc_showWorksheet(target)
    if (api.asc_getActiveWorksheetIndex() !== target) throw new Error('missing')
  }
  api.asc_findCell(anchor.cell)
  const selected = activeCell(editor)
  if (selected.sheet !== anchor.sheet || selected.cell !== anchor.cell) throw new Error('missing')
  frame.focus()
}

// The SDK computes viewport coordinates including frozen panes and zoom.
// Do not infer a cell from row counts, text, or a fixed grid size.
export function cellBounds({ api, doc, frame }) {
  const canvas = doc.getElementById('ws-canvas')
  const rect = api.asc_getActiveCellCoord?.()
  if (!canvas || !rect) return null
  const x = rect.asc_getX?.()
  const y = rect.asc_getY?.()
  const width = rect.asc_getWidth?.() ?? rect.asc_getW?.()
  const height = rect.asc_getHeight?.() ?? rect.asc_getH?.()
  if (![x, y, width, height].every(Number.isFinite) || !width || height <= 0) return null
  const grid = canvas.getBoundingClientRect()
  const box = frame.getBoundingClientRect()
  const left = Math.min(x, x + width)
  if (left < 0 || y < 0 || left >= grid.width || y >= grid.height) return null
  return {
    left: box.left + grid.left + left,
    top: box.top + grid.top + y,
    width: Math.min(Math.abs(width), grid.width - left),
    height: Math.min(height, grid.height - y),
  }
}
