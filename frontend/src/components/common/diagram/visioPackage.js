// Read only the Visio drawing parts. No extraction, resource fetching or HTML rendering.
const MiB = 1024 * 1024
const MAX_FILE = 20 * MiB
const MAX_ENTRIES = 2048
const MAX_XML = 6 * MiB
const MAX_TOTAL_XML = 24 * MiB
const MAX_PARTS = 256
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const HTML = 'http://www.w3.org/1999/xhtml'

function invalid() {
  throw new Error('visioInvalid')
}
function limit() {
  throw new Error('visioLimit')
}
function unsupported() {
  throw new Error('visioUnsupported')
}

// Both openVisio and deferred page reads have the same public error vocabulary.
async function guarded(read) {
  try {
    return await read()
  } catch (error) {
    if (error?.message === 'visioLimit') limit()
    if (error?.message === 'visioUnsupported') unsupported()
    invalid()
  }
}

async function readFile(file) {
  if (!/\.vsdx$/i.test(file?.name || '') || !Number.isSafeInteger(file?.size) || file.size < 22)
    invalid()
  if (file.size > MAX_FILE) limit()
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer()
  if (typeof FileReader === 'undefined') unsupported()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reader.onabort = () => reject(new Error('visioInvalid'))
    reader.readAsArrayBuffer(file)
  })
}

// OPC part names are case-insensitive. Reject traversal, schemes, escaped separators
// and aliases before comparing names, including those of unused ZIP members.
function partName(path) {
  if (!path || path.length > 1024 || /%2f|%5c/i.test(path)) invalid()
  const name = decodeURIComponent(path)
  if (/[\\:?#%]/.test(name) || /\p{Cc}/u.test(name)) invalid()
  if (name.split('/').some((segment) => !segment || segment === '.' || segment === '..')) invalid()
  return name.toLowerCase()
}

function zipDirectory(buffer, decoder) {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const u16 = (at) => view.getUint16(at, true)
  const u32 = (at) => view.getUint32(at, true)
  const first = Math.max(0, bytes.length - 65557)
  let end = bytes.length - 22
  while (end >= first) {
    if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break
    end--
  }
  if (end < first) invalid()
  const count = u16(end + 10)
  if (count > MAX_ENTRIES) limit()
  if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== count) invalid()
  const directory = u32(end + 16)
  if (directory + u32(end + 12) !== end) invalid()
  const entries = new Map()
  let total = 0
  let at = directory
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || u32(at) !== 0x02014b50 || u16(at + 34)) invalid()
    const flags = u16(at + 8)
    const method = u16(at + 10)
    const packed = u32(at + 20)
    const size = u32(at + 24)
    const length = u16(at + 28)
    const local = u32(at + 42)
    const next = at + 46 + length + u16(at + 30) + u16(at + 32)
    total += size
    if (total > 128 * MiB || length > 1024) limit()
    if (next > end || local + 30 > directory || u32(local) !== 0x04034b50) invalid()
    if (u16(local + 6) !== flags || u16(local + 8) !== method || u16(local + 26) !== length)
      invalid()
    // With a data descriptor (bit 3), the local header may contain zero sizes.
    if (!(flags & 8) && (u32(local + 18) !== packed || u32(local + 22) !== size)) invalid()
    const start = local + 30 + length + u16(local + 28)
    if (start + packed > directory) invalid()
    const raw = bytes.subarray(at + 46, at + 46 + length)
    if (!raw.every((byte, j) => byte === bytes[local + 30 + j])) invalid()
    const path = decoder.decode(raw)
    const name = partName(path.replace(/\/$/, ''))
    if (entries.has(name)) invalid()
    entries.set(name, {
      flags,
      method,
      size,
      local,
      start,
      end: start + packed,
      directory: path.endsWith('/'),
    })
    at = next
  }
  if (at !== end) invalid()
  let previous = 0
  for (const entry of [...entries.values()].sort((a, b) => a.local - b.local)) {
    if (entry.local < previous) invalid()
    previous = entry.end
  }
  return entries
}

async function unpack(buffer, entry) {
  const { flags, method, size, start, end } = entry
  if (flags & 0x41) unsupported()
  const data = new Uint8Array(buffer, start, end - start)
  if (method === 0) {
    if (data.length !== size) invalid()
    return data
  }
  if (method !== 8 || typeof ReadableStream === 'undefined') unsupported()
  let inflater
  try {
    inflater = new DecompressionStream('deflate-raw')
  } catch {
    unsupported()
  }
  // Small input chunks bound the output burst from a single transform. Do not
  // buffer a Response: even a tiny claimed size can conceal a large stream.
  let offset = 0
  const source = new ReadableStream({
    pull(controller) {
      if (offset === data.length) return controller.close()
      const chunk = data.subarray(offset, offset + 4096)
      offset += chunk.length
      controller.enqueue(chunk)
    },
  })
  const reader = source.pipeThrough(inflater).getReader()
  const output = new Uint8Array(size)
  let written = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (written + value.byteLength > size) limit()
      output.set(value, written)
      written += value.byteLength
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  if (written !== size) invalid()
  return output
}

// Bound recursion for consumers traversing nested Visio groups.
function validateTree(element, depth = 0) {
  if (depth > 128) limit()
  if (element.localName === 'parsererror' || element.namespaceURI === HTML) invalid()
  for (let child = element.firstElementChild; child; child = child.nextElementSibling)
    validateTree(child, depth + 1)
}

function xmlReader(buffer, entries, decoder) {
  let budget = MAX_TOTAL_XML
  let markupBudget = 700000
  const parser = new DOMParser()
  return async (name, root) => {
    const entry = entries.get(name)
    if (!entry || entry.directory) invalid()
    if (entry.size > MAX_XML || entry.size > budget) limit()
    budget -= entry.size
    const xml = decoder.decode(await unpack(buffer, entry))
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml) || xml.includes('\0')) invalid()
    // Bound both element and attribute allocation before constructing the DOM.
    let tokens = 0
    const markup = /[<=]/g
    while (markup.test(xml)) {
      if (++tokens > 250000 || --markupBudget < 0) limit()
    }
    const doc = parser.parseFromString(xml, 'application/xml')
    if (doc.doctype || doc.documentElement?.localName !== root) invalid()
    validateTree(doc.documentElement)
    return doc
  }
}

function children(parent, tag) {
  return Array.from(parent.children).filter((child) => child.localName === tag)
}

function relationId(item) {
  // Visio places the relationship on a direct child, not on the PageSheet
  // or the shape data (which may contain unrelated resource references).
  const refs = children(item, 'Rel')
  if (refs.length > 1) invalid()
  const ref = refs[0] || item
  return ref.getAttributeNS(REL_NS, 'id') || ref.getAttribute('r:id')
}

async function parts(read, entries, kind) {
  const folder = 'visio/' + kind.toLowerCase() + 's/'
  const indexName = kind.toLowerCase() + 's.xml'
  if (kind === 'Master' && !entries.has(folder + indexName)) return []
  const index = await read(folder + indexName, kind + 's')
  const items = children(index.documentElement, kind)
  if (items.length > MAX_PARTS) limit()
  if (!items.length) return []
  const rels = await read(folder + '_rels/' + indexName + '.rels', 'Relationships')
  const links = new Map()
  for (const rel of children(rels.documentElement, 'Relationship')) {
    if (links.size >= MAX_ENTRIES) limit()
    const id = rel.getAttribute('Id')
    if (!id || links.has(id)) invalid()
    links.set(id, rel)
  }
  const result = []
  const seen = new Set()
  for (const item of items) {
    const rel = links.get(relationId(item))
    if (!rel) invalid()
    if (rel.getAttribute('TargetMode')?.trim().toLowerCase() === 'external') continue
    const target = rel.getAttribute('Target')
    if (!target) invalid()
    const path = partName(target.startsWith('/') ? target.slice(1) : folder + target)
    if (
      !path.startsWith(folder) ||
      !path.endsWith('.xml') ||
      seen.has(path) ||
      !entries.has(path) ||
      path === folder + indexName
    )
      invalid()
    seen.add(path)
    result.push({ item, path })
  }
  return result
}

export async function openVisio(file) {
  return guarded(async () => {
    const buffer = await readFile(file)
    if (buffer.byteLength !== file.size) invalid()
    if (typeof DOMParser === 'undefined' || typeof TextDecoder === 'undefined') unsupported()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const entries = zipDirectory(buffer, decoder)
    const read = xmlReader(buffer, entries, decoder)
    const pageParts = await parts(read, entries, 'Page')
    if (!pageParts.length) invalid()
    const pages = pageParts.map(({ item, path }, index) => {
      let pending
      return {
        name: item.getAttribute('Name') || item.getAttribute('NameU') || String(index + 1),
        background: Boolean(item.getAttribute('BackPage')?.trim()),
        load: async () => (pending ??= guarded(() => read(path, 'PageContents'))),
      }
    })
    const masters = new Map()
    for (const { item, path } of await parts(read, entries, 'Master')) {
      const id = item.getAttribute('ID')
      if (!id || masters.has(id)) invalid()
      const document = await read(path, 'MasterContents')
      const name = item.getAttribute('NameU')?.trim() || item.getAttribute('Name')?.trim()
      if (name) document.documentElement.setAttribute('NameU', name)
      masters.set(id, document)
    }
    return { pages, masters }
  })
}
