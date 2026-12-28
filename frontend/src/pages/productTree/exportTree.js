// ============================================================================
//  exportTree.js — Ürün ağacını (o an açık dallarla) SVG / PNG olarak dışa aktarır. Tuvaldeki
//  yerleşimin aynısı: bağlar, kartlar (seviye adı ve rengi, ad, stok no, sayılar; sıfır yazılmaz).
//  Renkler o anki temadan okunur (belge haritası dışa aktarma yardımcıları).
// ============================================================================
import {
  clip,
  esc,
  FONT,
  readThemeColors,
  saveBlob,
  svgToPng,
  wrap,
} from '../../components/docmap/exportMap.js'
import { slugify } from '../../components/docmap/mapTools.js'
import { CARD_H, CARD_PAD, NODE_W, edgePath, nameWidth } from './treeLayout.js'

const LEVELS = ['blue', 'violet', 'green', 'amber', 'rose', 'slate']
const PAD = 32
const ICON_LINK =
  'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5'
const ICON_DOC =
  'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zM14 3v5h5M9 13h6M9 17h4'

const light = (rgb) => (rgb?.match(/\d+/g) || []).reduce((sum, n) => sum + Number(n), 0)

/**
 * Dışa aktarma renkleri. Camlı temada kart zeminden açıktır; hazır zemin karttan açık gelirse
 * sayfanın zemini alınır.
 */
export function readTreeColors(el, glass) {
  const c = readThemeColors(el)
  if (!glass || !el || light(c.bg) <= light(c.surface)) return c
  const rgb = getComputedStyle(el).getPropertyValue('--ui-bg').match(/\d+/g)
  return rgb?.length === 3 ? { ...c, bg: `rgb(${rgb.join(',')})` } : c
}

/** Tuvaldeki seviye renkleri (--pt-*); tema değişince dışa aktarılan görsel de değişir. */
export function readLevelColors(el) {
  if (!el || typeof getComputedStyle !== 'function') return null
  const cs = getComputedStyle(el)
  const get = (name) => {
    const rgb = cs.getPropertyValue(name).match(/\d+/g)
    return rgb?.length === 3 ? `rgb(${rgb.join(',')})` : undefined
  }
  return LEVELS.map((_, i) => ({
    col: get(`--pt-c-${i + 1}`),
    tint: get(`--pt-t-${i + 1}`),
    ink: get(`--pt-i-${i + 1}`),
  }))
}

/** `<proje>-urun-agaci-<yyyy-mm-dd>` */
export function treeFileName(project, date = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}-${p2(date.getMonth() + 1)}-${p2(date.getDate())}`
  return `${slugify(project)}-urun-agaci-${day}`
}

/**
 * @param {object} o
 * @param {object} o.layout layoutTree sonucu
 * @param {Map} o.byId kalemler
 * @param {(depth:number)=>string} o.levelName
 * @param {(id:string)=>number} o.docCount
 * @param {object} [o.colors] readThemeColors()
 * @param {Array<object>} [o.levels] readLevelColors()
 * @returns {{svg:string, width:number, height:number}}
 */
export function buildTreeSvg({ layout, byId, levelName, docCount, colors, levels }) {
  const c = colors || readThemeColors(null)
  const b = layout.bounds || { x: 0, y: 0, w: 1, h: 1 }
  const width = Math.ceil(b.w + PAD * 2)
  const height = Math.ceil(b.h + PAD * 2)
  const ox = PAD - b.x
  const oy = PAD - b.y
  const cardW = layout.nodes.get(layout.order[0])?.w ?? NODE_W
  const cardH = layout.cardH ?? CARD_H
  const inner = cardW - 2 * CARD_PAD
  // Sayı sağ iç boşluğa dayanır, simgesi solundadır.
  const count = (icon, n, y) => {
    if (!n) return ''
    const right = cardW - CARD_PAD
    const x = right - String(n).length * 6.7 - 16
    return (
      `<path transform="translate(${x.toFixed(1)} ${y - 10}) scale(0.5)" d="${icon}" fill="none" stroke="${c.text3}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<text x="${right}" y="${y}" font-size="12" text-anchor="end" fill="${c.text3}">${n}</text>`
    )
  }
  const parts = []
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${esc(FONT)}">`,
    `<defs><clipPath id="pt-card-clip"><rect width="${cardW}" height="${cardH}" rx="12"/></clipPath></defs>`,
    `<rect width="100%" height="100%" fill="${c.bg}"/>`,
    `<g transform="translate(${ox} ${oy})">`,
  )
  // Saydamlık gruptadır: üst üste binen gövde parçaları koyulaşmaz.
  parts.push(`<g fill="none" stroke="${c.text3}" stroke-width="1.5" opacity="0.6">`)
  for (const e of layout.edges) {
    const p = layout.nodes.get(e.from)
    const ch = layout.nodes.get(e.to)
    if (p && ch) parts.push(`<path d="${edgePath(p, ch)}"/>`)
  }
  parts.push('</g>')
  for (const id of layout.order) {
    const n = layout.nodes.get(id)
    const it = byId.get(id)
    if (!n || !it) continue
    const at = (n.depth - 1) % LEVELS.length
    const pal = c.palette?.[LEVELS[at]] || {}
    const col = levels?.[at]?.col || pal.col || c.text3
    const tint = levels?.[at]?.tint || pal.tint || c.surface
    const ink = levels?.[at]?.ink || pal.ink || c.text
    const lvl = clip(levelName(n.depth), inner - 60, 12)
    const lvlW = Math.min(inner - 40, 16 + nameWidth(lvl) * 0.92)
    const name = wrap(it.name || '', inner, 13, layout.lines || 1)
    parts.push(
      `<g transform="translate(${n.x} ${n.y})">`,
      `<rect width="${cardW}" height="${cardH}" rx="12" fill="${c.surface}" stroke="${c.line}"/>`,
      `<rect width="${cardW}" height="3" fill="${col}" clip-path="url(#pt-card-clip)"/>`,
      `<rect x="${CARD_PAD}" y="${CARD_PAD}" width="${lvlW.toFixed(1)}" height="20" rx="10" fill="${tint}"/>`,
      `<text x="${(CARD_PAD + lvlW / 2).toFixed(1)}" y="${CARD_PAD + 14}" font-size="12" font-weight="600" text-anchor="middle" fill="${ink}">${esc(lvl)}</text>`,
      count(ICON_LINK, Number(it.requirementCount) || 0, CARD_PAD + 14),
      ...name.map(
        (line, i) =>
          `<text x="${CARD_PAD}" y="${CARD_PAD + 42 + i * 18}" font-size="13" font-weight="600" fill="${c.text}">${esc(line)}</text>`,
      ),
      it.partNo
        ? `<text x="${CARD_PAD}" y="${cardH - CARD_PAD - 6}" font-size="12" font-family="ui-monospace, monospace" fill="${c.text3}">${esc(clip(it.partNo, inner - 44, 12))}</text>`
        : '',
      count(ICON_DOC, docCount(id), cardH - CARD_PAD - 6),
      `</g>`,
    )
  }
  parts.push('</g></svg>')
  return { svg: parts.join(''), width, height }
}

const SIDE_CANDIDATES = [32767, 16384, 8192, 4096]
const AREA_CAP = 67108864 // 8192 x 8192: tarayıcıların ortak güvenli alanı
const FALLBACK = { maxSide: 16384, maxArea: AREA_CAP }
let probed = null

/** Bir kenar uzunluğunda (n x 1) tuval gerçekten çizilebiliyor mu? */
function sideWorks(n) {
  try {
    const c = document.createElement('canvas')
    c.width = n
    c.height = 1
    const ctx = c.getContext('2d')
    if (!ctx) return false
    ctx.fillStyle = '#000'
    ctx.fillRect(n - 1, 0, 1, 1)
    return ctx.getImageData(n - 1, 0, 1, 1).data[3] === 255
  } catch {
    return false
  }
}

/** Tarayıcının en büyük tuval kenarı / alanı (bir kez yoklanır; yoklanamazsa güvenli varsayılan). */
export function canvasLimits() {
  if (probed) return probed
  let maxSide = 0
  for (const n of SIDE_CANDIDATES) {
    if (sideWorks(n)) {
      maxSide = n
      break
    }
  }
  probed = maxSide ? { maxSide, maxArea: AREA_CAP } : FALLBACK
  return probed
}

/**
 * PNG ölçeği: en çok 2x; çıktı tarayıcının tuval kenar ve alan sınırını aşmayacak biçimde küçülür.
 * Çok geniş ağaçta ölçek sabit bir tabana değil, sınıra göre düşer.
 */
export function pngScale(width, height, limits = FALLBACK) {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const bySide = limits.maxSide / Math.max(w, h)
  const byArea = Math.sqrt(limits.maxArea / (w * h))
  // A fixed minimum would exceed the canvas limit again for very wide forests.
  return Math.min(2, bySide, byArea)
}

export async function exportTree(kind, opts) {
  const { svg, width, height } = buildTreeSvg(opts)
  const name = treeFileName(opts.project)
  if (kind === 'svg') {
    saveBlob(`${name}.svg`, new Blob([svg], { type: 'image/svg+xml' }))
    return
  }
  // Çok geniş ağaçta tuval sınırı: ölçek tarayıcının en büyük tuval boyutundan türetilir.
  const blob = await svgToPng(svg, width, height, pngScale(width, height, canvasLimits()))
  saveBlob(`${name}.png`, blob)
}
