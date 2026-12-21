import {
  MAX_EDGE_LABEL,
  MAX_EDGES,
  MAX_NODE_LABEL,
  MAX_NODES,
  encodeDiagram,
  reverseEdge,
  validDiagram,
} from './diagramModel.js'
import { attach, bounds, fitPage, geometryType, nodeType } from './visioGeometry.js'

const children = (parent, name) =>
  Array.from(parent?.children ?? []).filter((child) => child.localName === name)
const child = (parent, name) => children(parent, name)[0]
const active = (el) => el.getAttribute('Del') !== '1'

// The archive reader bounds bytes. Also bound DOM traversal across the page
// and the distinct masters actually referenced, including nested groups.
function documentReader() {
  let remaining = 80000
  function visit(el, depth) {
    if (--remaining < 0 || depth > 48) throw new Error('visioLimit')
    for (let c = el.firstChild; c; c = c.nextSibling) visit(c, depth + 1)
  }
  return (doc, rootName) => {
    const root = doc?.documentElement
    if (doc?.doctype || root?.localName !== rootName) throw new Error('visioInvalid')
    visit(root, 0)
    return root
  }
}

function cellsOf(el) {
  const cells = new Map()
  for (const c of children(el, 'Cell')) {
    const value = c.getAttribute('V')
    if (value && value.length <= 128 && value !== 'Inh' && value !== 'Themed')
      cells.set(c.getAttribute('N'), value)
  }
  return cells
}

function shapeData(el) {
  const sections = children(el, 'Section').filter(active)
  const geometry = sections.filter((s) => s.getAttribute('N') === 'Geometry')
  const rows = children(geometry[0], 'Row').filter(active)
  const text = child(el, 'Text')
  const group = el.getAttribute('Type') === 'Group' || !!child(el, 'Shapes')
  const parts = group ? Array.from(el.getElementsByTagNameNS('*', 'Shape')) : []
  // A group has only one editable outline. Retain child captions in reading
  // order and resolve connections to its subshapes against that outline.
  const captions = [text, ...parts.filter(active).map((part) => child(part, 'Text'))]
    .filter(Boolean)
    .map((t) => t.textContent.replace(/\n$/, ''))
    .filter(Boolean)
  return {
    cells: cellsOf(el),
    names: [el.getAttribute('NameU'), el.getAttribute('Name')],
    text: captions.length || text ? captions.join('\n') : undefined,
    geometry: geometryType(rows),
    complex: geometry.length > 1,
    routed:
      rows.length > 2 || rows.some((r) => /Arc|Bezier|Spline|NURBS/.test(r.getAttribute('T'))),
    foreign: el.getAttribute('Type') === 'Foreign' || !!child(el, 'ForeignData'),
    oneD: el.getAttribute('OneD') === '1',
    group,
    parts,
  }
}

function readShape(el, master) {
  const own = shapeData(el)
  // Inherited LocPin values are cached in master units. Keep their relative
  // position when an instance overrides just the width or height.
  for (const [pin, dimension] of [
    ['LocPinX', 'Width'],
    ['LocPinY', 'Height'],
  ]) {
    if (!master || own.cells.has(pin) || !own.cells.has(dimension)) continue
    const size = Number(master.cells.get(dimension))
    const offset = Number(master.cells.get(pin))
    if (size > 0 && Number.isFinite(offset)) {
      own.cells.set(pin, String((offset / size) * Number(own.cells.get(dimension))))
    }
  }
  const cell = (key) => own.cells.get(key) ?? master?.cells.get(key)
  const num = (key) => {
    const raw = cell(key)
    if (!raw?.trim()) return
    const value = Number(raw)
    if (Number.isFinite(value) && Math.abs(value) <= 1e9) return value
  }
  const names = [own.names[0], ...(master?.names ?? []), own.names[1]].filter(Boolean).map((s) =>
    s
      .slice(0, 256)
      .toLowerCase()
      .replace(/i\u0307/g, 'i')
      .replace(/[-_]+/g, ' '),
  )
  return {
    cell,
    num,
    names,
    text: own.text ?? master?.text ?? '',
    geometry: own.geometry ?? master?.geometry,
    routed: own.routed || master?.routed,
    foreign: own.foreign || master?.foreign,
    oneD:
      own.oneD ||
      master?.oneD ||
      num('OneD') === 1 ||
      cell('BeginX') != null ||
      cell('EndX') != null,
    parts: own.parts,
    approximate:
      own.group ||
      master?.group ||
      own.complex ||
      master?.complex ||
      (el.hasAttribute('Master') && !master) ||
      !!num('Angle') ||
      !!num('FlipX') ||
      !!num('FlipY'),
  }
}

function label(text, limit, warnings) {
  let value = ''
  for (const c of text) {
    if (value.length + c.length > limit) break
    if (c === '<') value += '‹'
    else if (c === '>') value += '›'
    else if ((c !== '\n' && c.charCodeAt(0) < 32) || /[\uD800-\uDFFF]/u.test(c)) value += ' '
    else value += c
  }
  if (value !== text) warnings.labels++
  return value
}

// Visio stores either a palette index or an RGB value. Keep the dominant
// hue and let the editor supply its own light/dark contrast.
function color(value) {
  if (!value) return
  if (!/^#[0-9a-f]{6}$/i.test(value)) {
    return ['slate', undefined, 'red', 'green', 'blue', 'amber', 'pink', 'teal'][Number(value)]
  }
  const [r, g, b] = value
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16))
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d < 12) return max > 245 ? undefined : 'slate'
  const sector = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d
  const hue = (sector * 60 + 360) % 360
  if (hue < 15 || hue >= 345) return 'red'
  if (hue < 40) return 'orange'
  if (hue < 75) return 'amber'
  if (hue < 160) return 'green'
  if (hue < 195) return 'teal'
  if (hue < 255) return 'blue'
  return hue < 295 ? 'violet' : 'pink'
}

function connections(root) {
  const links = new Map()
  for (const c of children(child(root, 'Connects'), 'Connect')) {
    const source = c.getAttribute('FromSheet')
    const target = c.getAttribute('ToSheet')
    const cell = c.getAttribute('FromCell')
    if (!source || !target) throw new Error('visioInvalid')
    const link = links.get(source) ?? {}
    links.set(source, link)
    if (!/^(Begin|End)[XY]$/.test(cell)) continue
    const side = cell.startsWith('Begin') ? 'from' : 'to'
    if (link[side] && link[side] !== target) link.ambiguous = true
    link[side] = target
  }
  return links
}

function connector({ id, shape, link, dynamic }, targets) {
  const from = targets.get(link?.from)
  const to = targets.get(link?.to)
  if (!from || !to || from === to || link.ambiguous) return
  const { num, cell } = shape
  const begin = num('BeginArrow') > 0
  const end = (num('EndArrow') ?? (dynamic && !begin ? 1 : 0)) > 0
  const style = num('ShapeRouteStyle')
  const edge = {
    id,
    from: from.node.id,
    to: to.node.id,
    label: '',
    route: style === 2 || (!style && !dynamic && shape.oneD) ? 'straight' : 'elbow',
    end: begin && end ? 'both' : begin || end ? 'end' : 'none',
  }
  if (num('LinePattern') > 1) edge.dashed = true
  const weight = num('LineWeight')
  if (weight > 0) edge.weight = Math.max(1, Math.min(4, Math.round(weight * 96)))
  const ink = color(cell('LineColor'))
  if (ink) edge.color = ink
  attach(edge, 'from', from, num('BeginX'), num('BeginY'))
  attach(edge, 'to', to, num('EndX'), num('EndY'))
  return begin && !end ? reverseEdge(edge) : edge
}

export function convertVisioPage(page, masters = new Map()) {
  const read = documentReader()
  const root = read(page, 'PageContents')
  if (!(masters instanceof Map)) throw new Error('visioInvalid')
  const warnings = { approximated: 0, skipped: 0, labels: 0, layout: 0 }
  const links = connections(root)
  const templates = new Map()
  const items = []
  const wires = []
  const targets = new Map()
  const ids = new Set()
  const shapes = children(child(root, 'Shapes'), 'Shape')
  if (shapes.length > MAX_NODES + MAX_EDGES) throw new Error('visioLimit')
  for (const [i, el] of shapes.entries()) {
    const sheet = el.getAttribute('ID')
    if (!sheet || ids.has(sheet)) throw new Error('visioInvalid')
    ids.add(sheet)
    const id = i + 1
    const link = links.get(sheet)
    links.delete(sheet)
    if (!active(el) || ['Guide', 'Foreign', 'Ink'].includes(el.getAttribute('Type'))) {
      warnings.skipped++
      continue
    }
    const key = el.getAttribute('Master')
    if (key && masters.has(key) && !templates.has(key)) {
      const doc = read(masters.get(key), 'MasterContents')
      const templatesInMaster = children(child(doc, 'Shapes'), 'Shape').filter(active)
      const data = shapeData(templatesInMaster[0] ?? doc)
      if (templatesInMaster.length > 1) data.complex = true
      data.names.unshift(doc.getAttribute('NameU'))
      templates.set(key, data)
    }
    const shape = readShape(el, templates.get(key))
    if (shape.foreign) {
      warnings.skipped++
      continue
    }
    const dynamic = shape.names.some((n) =>
      /dynamic connector|right angle connector|dinamik bağlayıcı/.test(n),
    )
    if (link?.from || link?.to || dynamic || shape.oneD) {
      if (wires.length >= MAX_EDGES) throw new Error('visioLimit')
      wires.push({ id, shape, link, dynamic })
      continue
    }
    if (link) warnings.skipped++
    const box = bounds(shape)
    if (!box) {
      warnings.skipped++
      continue
    }
    if (items.length >= MAX_NODES) throw new Error('visioLimit')
    const type = nodeType(shape)
    if (!type || shape.approximate) warnings.approximated++
    const node = { id, type: type ?? 'box', label: label(shape.text, MAX_NODE_LABEL, warnings) }
    // A Visio line never implies a fill. Preserve a deliberate white fill separately.
    const raw = shape.cell('FillForegnd')
    const fill =
      shape.num('FillPattern') === 0 || shape.num('FillForegndTrans') === 1
        ? undefined
        : /^(?:#ffffff|1)$/i.test(raw)
          ? 'white'
          : color(raw)
    const stroke = color(shape.cell('LineColor'))
    if (type !== 'text' && fill) node.color = fill
    if (type !== 'text' && stroke && stroke !== fill) node.strokeColor = stroke
    const item = { box, node }
    items.push(item)
    targets.set(sheet, item)
    for (const part of shape.parts) {
      const alias = part.getAttribute('ID')
      if (!alias || ids.has(alias)) throw new Error('visioInvalid')
      ids.add(alias)
      targets.set(alias, item)
    }
  }
  if (!items.length) throw new Error('visioEmpty')
  warnings.skipped += links.size
  const nodes = fitPage(items, warnings)
  const edges = []
  for (const wire of wires) {
    const edge = connector(wire, targets)
    if (!edge || edges.some((e) => e.from === edge.from && e.to === edge.to)) {
      warnings.skipped++
      continue
    }
    const { shape } = wire
    if (shape.approximate || shape.routed || shape.num('ConLineRouteExt') === 2)
      warnings.approximated++
    edge.label = label(shape.text, MAX_EDGE_LABEL, warnings)
    edges.push(edge)
  }
  const model = { v: 2, layout: 'flow', nodes, edges }
  if (!validDiagram(model)) throw new Error('visioInvalid')
  if (!encodeDiagram(model)) throw new Error('visioLimit')
  return { model, warnings }
}
