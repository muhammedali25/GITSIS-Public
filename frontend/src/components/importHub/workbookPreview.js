// Local, read-only sample. Read the directory and only the XML parts needed
// for a visible worksheet. The original File still goes to the chosen flow.
const MiB = 1024 * 1024
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const STRICT_REL_NS = 'http://purl.oclc.org/ooxml/officeDocument/relationships'
const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const STRICT_SHEET_NS = 'http://purl.oclc.org/ooxml/spreadsheetml/main'
const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const STRICT_WORD_NS = 'http://purl.oclc.org/ooxml/wordprocessingml/main'
const sheets = [SHEET_NS, STRICT_SHEET_NS]
const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const decoder = new TextDecoder('utf-8', { fatal: true })

function check(valid) {
  if (!valid) throw new Error('Workbook preview unavailable')
}

async function bytes(file, start, size, signal) {
  check(!signal.aborted && start >= 0 && start + size <= file.size)
  const blob = file.slice(start, start + size)
  const buffer = blob.arrayBuffer
    ? await blob.arrayBuffer()
    : await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(reader.error)
        reader.readAsArrayBuffer(blob)
      })
  check(!signal.aborted && buffer.byteLength === size)
  return new Uint8Array(buffer)
}

async function directory(file, signal) {
  check(file.size >= 22 && file.size <= 20 * MiB)
  const start = Math.max(0, file.size - 65557)
  const tail = new DataView((await bytes(file, start, file.size - start, signal)).buffer)
  let end = tail.byteLength - 22
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--
  check(end >= 0 && end + 22 + tail.getUint16(end + 20, true) === tail.byteLength)
  const count = tail.getUint16(end + 10, true)
  const length = tail.getUint32(end + 12, true)
  const offset = tail.getUint32(end + 16, true)
  check(!tail.getUint32(end + 4, true) && tail.getUint16(end + 8, true) === count)
  check(count <= 2500 && length <= MiB && offset + length === start + end)
  const data = await bytes(file, offset, length, signal)
  const view = new DataView(data.buffer)
  const u16 = (at) => view.getUint16(at, true)
  const u32 = (at) => view.getUint32(at, true)
  const entries = new Map()
  let at = 0
  let total = 0
  for (let i = 0; i < count; i++) {
    check(at + 46 <= length && u32(at) === 0x02014b50 && !u16(at + 34))
    const flags = u16(at + 8)
    const method = u16(at + 10)
    const packed = u32(at + 20)
    const size = u32(at + 24)
    const len = u16(at + 28)
    const local = u32(at + 42)
    const next = at + 46 + len + u16(at + 30) + u16(at + 32)
    total += size
    check(total <= 72 * MiB && len && len <= 512 && next <= length && !(flags & 0x41))
    check(
      local + 30 + len + packed <= offset && (method === 8 || (method === 0 && packed === size)),
    )
    const name = decoder.decode(data.subarray(at + 46, at + 46 + len))
    const key = name.normalize('NFC').toLowerCase()
    check(!entries.has(key) && !/[\\:%?#]|\p{Cc}|^\/|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/u.test(name))
    entries.set(key, { name, flags, method, packed, size, local, len })
    at = next
  }
  check(at === length)
  return { entries, offset }
}

// Do not collect an unbounded inflated Response. Limit input bursts as well
// as the actual output, including when the archive lies about its size.
async function inflate(data, size, signal) {
  let offset = 0
  const source = new ReadableStream({
    pull(controller) {
      if (signal.aborted || offset >= data.length) return controller.close()
      controller.enqueue(data.subarray(offset, offset + 1024))
      offset += 1024
    },
  })
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const out = new Uint8Array(size)
  let written = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      check(!signal.aborted && written + value.length <= size)
      out.set(value, written)
      written += value.length
    }
    check(!signal.aborted && written === size)
    return out
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function xmlReader(file, { entries, offset }, signal) {
  return async (name, tag, limit = 256 * 1024) => {
    const entry = entries.get(name.toLowerCase())
    check(entry?.name === name && entry.size <= limit && entry.packed <= limit + 4096)
    const { local, len, method, flags, size, packed } = entry
    const header = await bytes(file, local, 30 + len, signal)
    const view = new DataView(header.buffer)
    check(view.getUint32(0, true) === 0x04034b50 && view.getUint16(6, true) === flags)
    check(view.getUint16(8, true) === method && view.getUint16(26, true) === len)
    check(decoder.decode(header.subarray(30)) === name)
    if (!(flags & 8))
      check(view.getUint32(18, true) === packed && view.getUint32(22, true) === size)
    const start = local + header.length + view.getUint16(28, true)
    check(start + packed <= offset)
    const data = await bytes(file, start, packed, signal)
    const xml = decoder.decode(method === 8 ? await inflate(data, size, signal) : data)
    check(!signal.aborted && !/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)|\0/i.test(xml))
    let tokens = 0
    const markup = /[<=]/g
    while (markup.test(xml)) check(++tokens <= 80000)
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    const root = doc.documentElement
    check(!doc.doctype && !doc.getElementsByTagName('parsererror').length && root.localName === tag)
    check(
      tag === 'Relationships'
        ? root.namespaceURI === PACKAGE_REL_NS
        : tag === 'document'
          ? [WORD_NS, STRICT_WORD_NS].includes(root.namespaceURI)
          : sheets.includes(root.namespaceURI),
    )
    return root
  }
}

// Inspect only a bounded sample of visible paragraph headings and table
// headers. Never resolve links, load images or retain the document body.
export async function wordOutline(file, signal) {
  const read = xmlReader(file, await directory(file, signal), signal)
  const root = await read('word/document.xml', 'document', 2 * MiB)
  const ns = root.namespaceURI
  const body = first(root, 'body')
  const headings = []
  const tables = []
  const visibleText = (node) => {
    const words = []
    for (const run of node.getElementsByTagNameNS(ns, 'r')) {
      if (
        run.getElementsByTagNameNS(ns, 'vanish').length ||
        run.getElementsByTagNameNS(ns, 'webHidden').length
      )
        continue
      for (const word of children(run, 't')) words.push(word.textContent)
    }
    return words.join('').trim().slice(0, 160)
  }
  for (const node of Array.from(body.children).slice(0, 750)) {
    if (node.namespaceURI !== ns) continue
    if (node.localName === 'p' && headings.length < 120) {
      const style = node.getElementsByTagNameNS(ns, 'pStyle')[0]?.getAttributeNS(ns, 'val') || ''
      if (
        /^(?:Heading|Ba[şs]l[ıi]k|Balk|Title|Başlık)\s*\d?$/i.test(style) ||
        node.getElementsByTagNameNS(ns, 'outlineLvl').length
      )
        headings.push(visibleText(node))
    }
    if (node.localName === 'tbl' && tables.length < 48) {
      for (const row of children(node, 'tr').slice(0, 3)) {
        tables.push(children(row, 'tc').slice(0, 32).map(visibleText))
      }
    }
  }
  return { headings, tables }
}

const children = (node, tag) =>
  Array.from(node.children).filter(
    (child) => child.namespaceURI === node.namespaceURI && child.localName === tag,
  )
const first = (node, tag) => children(node, tag)[0]
const visible = (node) => ['', 'false', '0'].includes(node.getAttribute('hidden') ?? '')

function relationships(root) {
  const byId = new Map()
  for (const rel of children(root, 'Relationship')) {
    const id = rel.getAttribute('Id')
    check(id && !byId.has(id))
    const type = rel.getAttribute('Type')
    const kind = ['worksheet', 'sharedStrings'].find(
      (key) => type === REL_NS + '/' + key || type === STRICT_REL_NS + '/' + key,
    )
    const path = rel.getAttribute('Target')
    const target = path?.startsWith('/') ? path.slice(1) : 'xl/' + path
    if (kind) {
      check((rel.getAttribute('TargetMode') ?? 'Internal') === 'Internal')
      check(
        kind === 'worksheet'
          ? /^xl\/worksheets\/[\w.-]+\.xml$/.test(target)
          : target === 'xl/sharedStrings.xml',
      )
    }
    byId.set(id, { kind, target })
  }
  return byId
}

function richText(node) {
  if (!node) return ''
  return (
    first(node, 't')?.textContent ??
    children(node, 'r')
      .map((run) => first(run, 't')?.textContent)
      .join('')
  )
}

function sampleRows(sheet, strings) {
  check(!['true', '1'].includes(first(sheet, 'sheetFormatPr')?.getAttribute('zeroHeight')))
  const excluded = new Uint8Array(16385)
  for (const group of children(sheet, 'cols')) {
    for (const col of children(group, 'col')) {
      if (visible(col) && (!col.hasAttribute('width') || Number(col.getAttribute('width')) > 0))
        continue
      const start = Number(col.getAttribute('min'))
      const end = Number(col.getAttribute('max'))
      check(start >= 1 && start <= end && end <= 16384)
      excluded.fill(1, start, end + 1)
    }
  }
  const rows = []
  const columns = new Map()
  const valuesById = new Map()
  const clip = (text) => text.trim().slice(0, 160)
  for (const row of children(first(sheet, 'sheetData'), 'row').slice(0, 200)) {
    if (!visible(row) || (row.hasAttribute('ht') && !(Number(row.getAttribute('ht')) > 0))) continue
    const cells = new Map()
    for (const cell of children(row, 'c').slice(0, 64)) {
      const label = /^([A-Z]{1,3})[1-9]\d{0,6}$/.exec(cell.getAttribute('r'))?.[1]
      if (!label) continue
      let index = 0
      for (const char of label) index = index * 26 + char.charCodeAt(0) - 64
      if (index > 16384 || excluded[index] || (columns.size === 3 && !columns.has(label))) continue
      // A three-column preview cannot verify dependencies in other cells
      // or sheets. Only retain cached arithmetic on numeric literals.
      const formula = first(cell, 'f')
      if (formula && !/^(?:SUM\()?[-+*/().,\d\s]+$/i.test(formula.textContent.trim())) continue
      const type = cell.getAttribute('t')
      const raw = first(cell, 'v')?.textContent ?? ''
      let value
      if (type === 's') {
        if (!/^\d+$/.test(raw)) continue
        const id = Number(raw)
        if (!valuesById.has(id)) valuesById.set(id, clip(richText(strings[id])))
        value = valuesById.get(id)
      } else value = clip(type === 'inlineStr' ? richText(first(cell, 'is')) : raw)
      if (!value) continue
      columns.set(label, index)
      cells.set(label, value)
      if (cells.size === 3) break
    }
    if (cells.size) rows.push(cells)
    if (rows.length === 4) break
  }
  const labels = [...columns.keys()].sort((a, b) => columns.get(a) - columns.get(b))
  const values = rows.map((row) => labels.map((label) => row.get(label) ?? ''))
  // Keep recognizable headings out of the separated example rows. Never
  // infer the number of requirements the mapping dialog will actually create.
  const heading =
    /^(id|text_id|kimlik|ister no|gereksinim no|title|başlık|description|açıklama|requirement|gereksinim)$/iu
  const header = values[0]?.filter((value) => heading.test(value)).length >= 2
  return { labels: header ? values.shift() : labels, rows: values.slice(0, 3) }
}

export async function openWorkbook(file, signal) {
  const read = xmlReader(file, await directory(file, signal), signal)
  const book = await read('xl/workbook.xml', 'workbook')
  return async () => {
    const links = relationships(await read('xl/_rels/workbook.xml.rels', 'Relationships'))
    const strings = [...links.values()].find((link) => link.kind === 'sharedStrings')
    for (const sheet of children(first(book, 'sheets'), 'sheet')) {
      if ((sheet.getAttribute('state') ?? 'visible') !== 'visible') continue
      const id = sheet.getAttributeNS(REL_NS, 'id') ?? sheet.getAttributeNS(STRICT_REL_NS, 'id')
      const link = links.get(id)
      if (link?.kind !== 'worksheet') continue
      const sheetName = sheet.getAttribute('name')
      check(sheetName && sheetName.length <= 128)
      const worksheet = await read(link.target, 'worksheet', 2 * MiB)
      const shared = strings ? children(await read(strings.target, 'sst', MiB), 'si') : []
      const count = (tag) => worksheet.getElementsByTagNameNS(worksheet.namespaceURI, tag).length
      const result = { sheetName, ...sampleRows(worksheet, shared) }
      if (
        !count('sheetProtection') &&
        !worksheet.querySelector(
          '[hidden="1"],[hidden="true"],[zeroHeight="1"],[zeroHeight="true"]',
        )
      ) {
        const structure = {
          mergedRanges: count('mergeCell'),
          drawings: count('drawing'),
          formulas: count('f'),
          hyperlinks: count('hyperlink'),
        }
        if (Object.values(structure).some(Boolean))
          result.structure = { ...structure, sample: true }
      }
      return result
    }
    return null
  }
}
