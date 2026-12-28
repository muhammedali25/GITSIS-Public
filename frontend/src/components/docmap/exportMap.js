// ============================================================================
//  exportMap.js — Haritayı dışa aktarma (madde 4). `buildMapSvg` bütün haritanın (görünen alan
//  değil) bağımsız bir SVG'sini kurar: bloklar SVG dikdörtgen + metin, bağlar, kapsam hapları,
//  çerçeveler ve notlar; renkler o anki temadan satır içi (CSS değişkeni yok, foreignObject yok —
//  tuvale çizilip PNG'ye dönüşebilsin). `svgToPng` 2x ölçekle canvas üzerinden PNG üretir.
// ============================================================================
import { approvalBadgeOf } from './approvalBadge.js'
import { documentVersion, stageOf, stageText } from '../spec/docStage.js'
import { NODE_H, NODE_W } from './engine/index.js'
import { LABEL_H, linkLabel, mapCaption, MARK_ROOM, strokeWidthFor } from './mapMath.js'

import { DASH, docName, relationLabel } from '../../utils/documentRelations.js'

const PAD = 32
export const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const PALETTE = ['blue', 'green', 'amber', 'rose', 'violet', 'slate']

/** XML için kaçış. */
export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Yaklaşık genişliğe göre kısaltma (SVG'de metin ölçümü yok). */
export function clip(s, px, size = 13) {
  const str = String(s ?? '')
  const max = Math.max(1, Math.floor(px / (size * 0.56)))
  return str.length > max
    ? `${str.slice(0, Math.max(1, max - 1)).replace(/[\ud800-\udbff]$/, '')}…`
    : str
}

/** Metni satırlara böler (yaklaşık karakter genişliğiyle), en çok `lines` satır. */
export function wrap(s, px, size = 13, lines = 6) {
  const max = Math.max(4, Math.floor(px / (size * 0.56)))
  const out = []
  for (const para of String(s ?? '').split('\n')) {
    let cur = ''
    for (const w of para.split(/\s+/)) {
      if (!w) continue
      const next = cur ? `${cur} ${w}` : w
      if (next.length > max && cur) {
        out.push(cur)
        cur = w
      } else cur = next
    }
    out.push(cur)
  }
  if (out.length > lines) {
    const kept = out.slice(0, lines)
    kept[lines - 1] = clip(`${kept[lines - 1]}…`, px, size)
    return kept
  }
  return out
}

const triplet = (v) => {
  const m = String(v || '')
    .trim()
    .match(/^(\d+)[ ,]+(\d+)[ ,]+(\d+)/)
  return m ? `rgb(${m[1]},${m[2]},${m[3]})` : null
}

// Açık tema yedeği: index.css `:root` değerleriyle aynı (exportMap testi denetler); `bg` tuval zemini
// (--ui-surface-2), çünkü readThemeColors da onu okur.
const LIGHT = {
  bg: 'rgb(248,248,245)',
  surface: 'rgb(255,255,253)',
  line: 'rgb(220,223,222)',
  text: 'rgb(29,33,39)',
  text2: 'rgb(55,62,72)',
  text3: 'rgb(84,92,102)',
  accent: 'rgb(36,89,184)',
  accentSoft: 'rgb(232,240,255)',
  accentSoftFg: 'rgb(27,64,132)',
  verifies: 'rgb(13,110,100)',
  warn: 'rgb(119,71,0)',
}

/** O anki temanın renkleri (CSS değişkenlerinden); okunamazsa açık tema varsayılanları. */
export function readThemeColors(el) {
  const cs = el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null
  const get = (name, fb) => (cs && triplet(cs.getPropertyValue(name))) || fb
  const c = {
    // Tema ekran zeminini renklendirse de indirilen görsel sade kalır (--ui-out-*).
    bg: get('--ui-out-bg', get('--ui-surface-2', LIGHT.bg)),
    surface: get('--ui-out-surface', get('--ui-surface', LIGHT.surface)),
    line: get('--ui-out-line', get('--ui-line', LIGHT.line)),
    text: get('--ui-text', LIGHT.text),
    text2: get('--ui-text-2', LIGHT.text2),
    text3: get('--ui-text-3', LIGHT.text3),
    accent: get('--ui-accent', LIGHT.accent),
    accentSoft: get('--ui-accent-soft', LIGHT.accentSoft),
    accentSoftFg: get('--ui-accent-soft-fg', LIGHT.accentSoftFg),
    verifies: get('--lvl-tad', LIGHT.verifies),
    warn: get('--ui-warn', LIGHT.warn),
    palette: {},
  }
  for (const p of PALETTE)
    c.palette[p] = {
      col: get(`--dm-col-${p}`, c.text3),
      tint: get(`--dm-tint-${p}`, c.surface),
      ink: get(`--dm-ink-${p}`, c.text),
    }
  return c
}

/** Bütün öğelerin kapsayan kutusu (bloklar + notlar + bağ orta noktaları). */
function extent(positions, annotations, edges) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const add = (x, y, w, h) => {
    if (![x, y, w, h].every(Number.isFinite)) throw new Error('mapEx.invalid')
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x + w)
    y1 = Math.max(y1, y + h)
  }
  for (const p of positions.values()) add(p.x, p.y, NODE_W, NODE_H)
  for (const a of annotations || []) add(a.x, a.y, a.w, a.h)
  for (const { ep, spot } of edges || []) {
    // The entire cubic lies inside the hull of its endpoints and controls.
    for (const point of [ep.c1, ep.c2]) if (point) add(point.x, point.y, 0, 0)
    const at = spot || ep.mid
    add(at.x - 90, at.y - 20, 180, 40)
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * @param {object} o
 * @param {Array} o.documents
 * @param {Map} o.positions id -> {x,y}
 * @param {Array<{link, ep, spot}>} o.edges edgePath sonuçları; `spot` etiketin ekrandaki yeri
 * @param {Array} o.annotations
 * @param {object} o.colors readThemeColors()
 * @param {(key:string, params?:object)=>string} o.t
 * @param {string} o.lang
 * @returns {{svg:string, width:number, height:number}}
 */
export function buildMapSvg({
  documents,
  positions,
  edges,
  annotations = [],
  colors,
  t,
  lang,
  print = false,
  caption = [],
}) {
  const c = colors || readThemeColors(null)
  const box = extent(positions, annotations, edges)
  const width = Math.ceil(Math.max(box.w, ...caption.map((line) => line.length * 8)) + PAD * 2)
  const height = Math.ceil(box.h + PAD * 2 + caption.length * 20)
  const scale = print ? Math.min(1, 1200 / width, 900 / height) : 1
  const ox = PAD - box.x
  const oy = PAD - box.y
  const pal = (key) => (key && c.palette?.[key]) || null
  const kindColor = { satisfies: c.accent, verifies: c.verifies, references: c.text3 }
  const out = []
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}" font-family="${esc(FONT)}">`,
  )
  out.push(`<rect width="100%" height="100%" fill="${c.bg}"/>`)
  out.push(`<g transform="translate(${ox} ${oy})">`)

  // Çerçeveler (en altta).
  for (const a of annotations.filter((x) => x.kind === 'frame')) {
    const p = pal(a.color)
    const stroke = p ? p.col : c.text3
    const fill = p ? p.tint : c.surface
    const label = a.text || t('dmap.frame.default')
    out.push(
      `<g data-kind="frame"><rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" rx="16" fill="${fill}" fill-opacity="0.35" stroke="${stroke}" stroke-width="1.5"/>` +
        `<title>${esc(label)}</title>` +
        `<rect x="${a.x + 8}" y="${a.y + 8}" width="${Math.min(a.w - 16, 16 + label.length * 7)}" height="22" rx="6" fill="${fill}"/>` +
        `<text x="${a.x + 16}" y="${a.y + 23}" font-size="12" font-weight="600" fill="${p ? p.ink : c.text}">${esc(clip(label, a.w - 32, 12))}</text></g>`,
    )
  }

  // Bağlar.
  const byId = new Map(documents.map((d) => [d.id, d]))
  for (const { link, ep, spot } of edges) {
    const label = relationLabel(t, link)
    const from = docName(byId.get(link.fromDocumentId))
    const to = docName(byId.get(link.toDocumentId))
    const description = [from, label, to].join(' → ') + (link.note ? ' · ' + link.note : '')
    const col = kindColor[link.kind] || c.text3
    const w = strokeWidthFor(link.coverage)
    const dash = DASH[link.kind] ? ` stroke-dasharray="${DASH[link.kind]}"` : ''
    const deg = (ep.angle * 180) / Math.PI
    const tip = { x: ep.to.x + Math.cos(ep.angle) * 3, y: ep.to.y + Math.sin(ep.angle) * 3 }
    out.push(
      `<g data-kind="${esc(link.kind)}" data-source="${esc(link.fromDocumentId)}" data-target="${esc(link.toDocumentId)}"><title>${esc(description)}</title><path d="${esc(ep.d)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"${dash}/>` +
        `<path d="M 0 0 L -11 -6 L -8 0 L -11 6 Z" transform="translate(${tip.x} ${tip.y}) rotate(${deg})" fill="${col}"/>`,
    )
    // Etiket ekrandaki yerinde ve ekrandaki yazıyla durur; şüpheli noktası yazının önündedir.
    const shown = linkLabel(link, label, lang)
    const text = (spot?.short ? shown.percent : shown.text) + (link.missingRuleWarning ? ' ⚠' : '')
    const mark = Number(link.suspect) > 0 ? MARK_ROOM : 0
    const pw = 14 + text.length * 7.5 + mark
    const at = spot || ep.mid
    out.push(
      `<rect x="${at.x - pw / 2}" y="${at.y - LABEL_H / 2}" width="${pw}" height="${LABEL_H}" rx="${LABEL_H / 2}" fill="${c.surface}" stroke="${col}" stroke-opacity="0.55"/>` +
        `<text x="${at.x + mark / 2}" y="${at.y + 4.5}" text-anchor="middle" font-size="12" font-weight="600" fill="${c.text}">${esc(text)}</text>`,
    )
    if (mark) out.push(`<circle cx="${at.x - pw / 2 + 14}" cy="${at.y}" r="4" fill="${c.warn}"/>`)
    out.push('</g>')
  }

  // Bloklar.
  for (const d of documents) {
    const p = positions.get(d.id)
    if (!p) continue
    const col = pal(d.color)
    const short = clip(d.code || d.shortCode || '', NODE_W * 0.55, 12)
    const chipW = 14 + short.length * 7.5
    out.push(
      `<g data-doc="${esc(d.id)}"><title>${esc([d.code, d.shortCode, d.title, documentVersion(d)].filter(Boolean).join(' · '))}</title><rect x="${p.x}" y="${p.y}" width="${NODE_W}" height="${NODE_H}" rx="12" fill="${c.surface}" stroke="${c.line}"/>`,
    )
    if (col)
      out.push(
        `<rect x="${p.x}" y="${p.y + 1}" width="4" height="${NODE_H - 2}" rx="2" fill="${col.col}"/>`,
      )
    out.push(
      `<rect x="${p.x + 12}" y="${p.y + 9}" width="${chipW}" height="20" rx="4" fill="${col ? col.tint : c.accentSoft}"/>` +
        `<text x="${p.x + 19}" y="${p.y + 23}" font-size="12" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="${col ? col.ink : c.accentSoftFg}">${esc(short)}</text>`,
    )
    const edition = documentVersion(d)
    if (edition)
      out.push(
        `<text x="${p.x + NODE_W - 12}" y="${p.y + 23}" text-anchor="end" font-size="12" fill="${c.text3}">${esc(clip(edition, NODE_W - chipW - 36, 12))}</text>`,
      )
    out.push(
      wrap(d.title, NODE_W - 24, 13, 2)
        .map(
          (line, i) =>
            `<text x="${p.x + 12}" y="${p.y + 44 + i * 17}" font-size="13" font-weight="600" fill="${c.text}">${esc(clip(line, NODE_W - 24))}</text>`,
        )
        .join(''),
    )
    const status = stageText(stageOf(d), t)
    const { label } = mapCaption(d, t)
    // Onay rozeti dışa aktarımda kişiye özel değildir ("Sizi bekliyor" yerine "Onayda a/n").
    const approval =
      !d.milestone && approvalBadgeOf(d.approval && { ...d.approval, waitingForMe: false }, t)
    // Rozet metni sağa yaslanır; durum satırı ona yer bırakacak kadar kısaltılır.
    const room = approval ? Math.ceil(approval.text.length * 7) + 8 : 0
    if (approval)
      out.push(
        `<text x="${p.x + NODE_W - 12}" y="${p.y + 98}" text-anchor="end" font-size="12" font-weight="600" fill="${c.text2}">${esc(approval.text)}</text>`,
      )
    out.push(
      `<text x="${p.x + 12}" y="${p.y + 81}" font-size="13" fill="${c.text2}">${esc(clip(label, NODE_W - 24))}</text>` +
        `<text x="${p.x + 12}" y="${p.y + 98}" font-size="13" fill="${c.text3}">${esc(clip(status, NODE_W - 24 - room))}</text></g>`,
    )
  }

  // Notlar (blokların üstünde).
  for (const a of annotations.filter((x) => x.kind === 'note')) {
    const p = pal(a.color)
    const lines = wrap(a.text || '', a.w - 20, 13, Math.max(1, Math.floor((a.h - 16) / 18)))
    out.push(
      `<g data-kind="note"><title>${esc(a.text)}</title><rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" rx="10" fill="${p ? p.tint : c.surface}" stroke="${p ? p.col : c.line}" stroke-opacity="0.55"/>` +
        lines
          .map(
            (ln, i) =>
              `<text x="${a.x + 10}" y="${a.y + 22 + i * 18}" font-size="13" fill="${c.text}">${esc(clip(ln, a.w - 20))}</text>`,
          )
          .join('') +
        '</g>',
    )
  }
  out.push('</g>')
  caption.forEach((line, i) => {
    out.push(
      `<text x="${PAD}" y="${height - PAD - (caption.length - 1 - i) * 20}" font-size="13" fill="${c.text2}">${esc(line)}</text>`,
    )
  })
  out.push('</svg>')
  const svg = out.join('')
  if (/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(svg))
    throw new Error('mapEx.invalid')
  return { svg, width, height }
}

/** SVG metni -> PNG Blob (canvas, `scale` kat). */
export function svgToPng(svg, width, height, scale = 2) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(width * scale)
        canvas.height = Math.ceil(height * scale)
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('canvas')
        ctx.scale(scale, scale)
        ctx.drawImage(img, 0, 0, width, height)
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png')
      } catch (err) {
        reject(err)
      }
    }
    img.onerror = () => reject(new Error('svg'))
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

/** Blob'u dosya olarak indirir. */
export function saveBlob(name, blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
