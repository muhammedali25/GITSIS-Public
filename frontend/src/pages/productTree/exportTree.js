// ============================================================================
//  exportTree.js — Ürün ağacını (o an açık dallarla) SVG / PNG olarak dışa aktarır. Tuvaldeki
//  yerleşimin aynısı: bağlar, kartlar (seviye rengi, stok no, ad, seviye adı, sayaçlar).
//  Renkler o anki temadan okunur (belge haritası dışa aktarma yardımcıları).
// ============================================================================
import {
  clip,
  esc,
  FONT,
  readThemeColors,
  saveBlob,
  svgToPng,
} from '../../components/docmap/exportMap.js'
import { slugify } from '../../components/docmap/mapTools.js'
import { CARD_H, NODE_W, edgePath } from './treeLayout.js'

const LEVEL_PALETTE = ['blue', 'violet', 'green', 'amber', 'rose', 'slate']
const PAD = 32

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
 * @returns {{svg:string, width:number, height:number}}
 */
export function buildTreeSvg({ layout, byId, levelName, docCount, colors }) {
  const c = colors || readThemeColors(null)
  const b = layout.bounds || { x: 0, y: 0, w: 1, h: 1 }
  const width = Math.ceil(b.w + PAD * 2)
  const height = Math.ceil(b.h + PAD * 2)
  const ox = PAD - b.x
  const oy = PAD - b.y
  const parts = []
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${esc(FONT)}">`,
    `<defs><clipPath id="pt-card-clip"><rect width="${NODE_W}" height="${CARD_H}" rx="12"/></clipPath></defs>`,
    `<rect width="100%" height="100%" fill="${c.bg}"/>`,
    `<g transform="translate(${ox} ${oy})">`,
  )
  for (const e of layout.edges) {
    const p = layout.nodes.get(e.from)
    const ch = layout.nodes.get(e.to)
    if (!p || !ch) continue
    parts.push(
      `<path d="${edgePath(p, ch)}" fill="none" stroke="${c.text3}" stroke-opacity="0.6" stroke-width="1.5"/>`,
    )
  }
  for (const id of layout.order) {
    const n = layout.nodes.get(id)
    const it = byId.get(id)
    if (!n || !it) continue
    const pal = c.palette?.[LEVEL_PALETTE[(n.depth - 1) % LEVEL_PALETTE.length]] || {}
    const col = pal.col || c.text3
    const tint = pal.tint || c.surface
    const ink = pal.ink || c.text
    const lvl = clip(levelName(n.depth), 120, 12)
    const lvlW = Math.min(124, 14 + lvl.length * 6.6)
    parts.push(
      `<g transform="translate(${n.x} ${n.y})">`,
      `<rect width="${NODE_W}" height="${CARD_H}" rx="12" fill="${c.surface}" stroke="${c.line}"/>`,
      `<rect width="${NODE_W}" height="3" fill="${col}" clip-path="url(#pt-card-clip)"/>`,
      `<rect x="10" y="10" width="${lvlW.toFixed(1)}" height="20" rx="10" fill="${tint}"/>`,
      `<text x="18" y="24" font-size="12" font-weight="600" fill="${ink}">${esc(lvl)}</text>`,
      `<text x="${NODE_W - 12}" y="24" font-size="12" text-anchor="end" fill="${c.text3}">${docCount(id)} · ${Number(it.requirementCount) || 0}</text>`,
      `<text x="10" y="48" font-size="12" font-family="ui-monospace, monospace" fill="${c.text3}">${esc(clip(it.partNo || '', 200, 12))}</text>`,
      `<text x="10" y="68" font-size="13" font-weight="600" fill="${c.text}">${esc(clip(it.name || '', 200, 13))}</text>`,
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
