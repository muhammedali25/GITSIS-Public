import { buildIndex, parentIdOf } from './treeModel.js'

// Match whole terms in both languages, including common ASCII spellings in stock lists.
const normalize = (value) =>
  String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const hardware =
  /\b(?:(?:civata|vida|somun|pul|rondela|percin|pim|segman|saplama|konnektor|konektor|soket|baglanti eleman|sabitleme eleman)(?:lar|ler|lari|leri|si|su|i|u)?|(?:bolt|screw|nut|washer|rivet|fastener|connector|socket)s?)\b/
const assembly =
  /\b(?:unit|module|assembly|board|controller|sensor|motor|pump|driver|machine|unite|unitesi|modulu?|karti?|pompa|pompasi|sistemi|sensoru|makinesi|surucusu)\b/

function isHardware(name, category) {
  const text = normalize(name)
  const match = hardware.exec(text)
  // "Motor konektörü" is a connector, "Konektör kartı" is a board.
  if (match) return !assembly.test(text.slice(match.index + match[0].length))
  return category && !assembly.test(text)
}

// A user-defined category can identify otherwise opaque part names. Never infer a
// category from a depth, a stock number, clearanceLevel or a mention in prose.
export function mainUnitIndex(index, levels) {
  const categories = levels?.map((label) => {
    const text = normalize(label)
    return text !== '' && hardware.exec(text)?.[0] === text
  })
  const keep = new Set()
  // Reverse preorder keeps the real parent chain of each retained unit, even
  // when the parent itself is a connector. A single product anchors its parts.
  if (index.roots.length === 1 && index.order.length > 1) keep.add(index.roots[0].id)
  for (let i = index.order.length - 1; i >= 0; i--) {
    const id = index.order[i]
    if (!keep.has(id)) {
      const category = categories?.[index.depth.get(id) - 1]
      if (isHardware(index.byId.get(id).name, category)) continue
      keep.add(id)
    }
    const parent = parentIdOf(index, id)
    if (parent != null) keep.add(parent)
  }
  if (keep.size === index.order.length) return index
  return buildIndex(index.order.filter((id) => keep.has(id)).map((id) => index.byId.get(id)))
}
