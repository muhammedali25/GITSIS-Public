// ============================================================================
//  richDom.js — Zengin metin için saf DOM yardımcıları (Aşama 6, 14 §2).
//   1) cleanEditorHtml: düzenleyicinin ürettiği HTML'i sözleşmedeki izin listesine indirger
//      (sunucu temizleyicisi bunu DEĞİŞTİRMEZ; sunucu yine de tek güvenlik sınırıdır).
//   2) flatTextOf / mapPlainRange / wrapRanges / rangeFor: sunucunun düz metin konumlarını
//      (richText.richPlainText: paragraflar satır, tablo hücreleri " | ") DOM metin düğümlerine
//      eşler — kalite vurgusu ve sözlük vurgusu bunu kullanır.
// ============================================================================

const DROP_WITH_CONTENT = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'form',
  'noscript',
  'template',
  'head',
  'title',
  'meta',
  'link',
  'textarea',
  'select',
  'button',
  'input',
])
const SIMPLE = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'del',
  'sub',
  'sup',
  'code',
  'blockquote',
  'ul',
  'li',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'colgroup',
])
const BLOCK_TAGS = new Set([
  'p',
  'div',
  'li',
  'blockquote',
  'h3',
  'h4',
  'h5',
  'h6',
  'tr',
  'caption',
  'ul',
  'ol',
  'table',
])
const ALIGN = new Set(['left', 'right', 'center', 'justify'])
const VALIGN = new Set(['top', 'middle', 'bottom'])
const SAFE_VALUE = /^[\w\s#,.%()'"-]+$/
const LINK_SCHEME = /^(https?:|mailto:|file:)/i
const DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i
const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Only validate the envelope. The editor owns the schema and must treat labels as text.
function diagramAttribute(node, fileId, src) {
  const value = node.getAttribute('data-gitsis-diagram')
  if (!value || value.length > 65536 || !/^[A-Za-z0-9_-]+$/.test(value)) return ''
  if (fileId ? !FILE_ID.test(fileId) : !/^data:image\/png;base64,/i.test(src)) return ''
  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(base64)
    if (btoa(binary).replace(/=+$/, '') !== base64) return ''
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes))
    return ` data-gitsis-diagram="${value}"`
  } catch {
    return ''
  }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s) => esc(s).replace(/"/g, '&quot;')

// Matematik yazı tipi: "Formül" eklemesi ve Word denklemleri bu yığını taşır; yapıştırmada korunur.
export const FORMULA_FONT = "'Cambria Math', 'Times New Roman', serif"
const isFormulaFont = (ff) => /cambria math/i.test(ff || '')

function keepStyle(el, tag, o = {}) {
  const out = []
  const st = el.style
  if (!st) return ''
  const get = (p) => (st.getPropertyValue ? st.getPropertyValue(p).trim() : '')
  const align = get('text-align').toLowerCase()
  if (ALIGN.has(align) && ['p', 'div', 'h3', 'h4', 'h5', 'h6', 'th', 'td'].includes(tag))
    out.push(`text-align: ${align}`)
  const valign = get('vertical-align').toLowerCase()
  if (VALIGN.has(valign) && (tag === 'th' || tag === 'td')) out.push(`vertical-align: ${valign}`)
  const width = get('width').toLowerCase().replace(/\s+/g, '')
  if (/^\d{1,4}(px|%)$/.test(width) && ['table', 'col', 'th', 'td'].includes(tag))
    out.push(`width: ${width}`)
  if (tag === 'span' || tag === 'font' || tag === 'p' || tag === 'div') {
    // Yapıştırmada (o.paste) renk, yazı tipi ve boyut atılır; yalnız matematik yazı tipi kalır.
    const color = get('color')
    if (!o.paste && color && SAFE_VALUE.test(color)) out.push(`color: ${color}`)
    const ff = get('font-family')
    if (ff && SAFE_VALUE.test(ff) && (!o.paste || isFormulaFont(ff))) out.push(`font-family: ${ff}`)
    const fs = get('font-size')
    if (!o.paste && fs && SAFE_VALUE.test(fs)) out.push(`font-size: ${fs}`)
    const fw = get('font-weight')
    if (fw && /^(bold|normal|[1-9]00)$/.test(fw)) out.push(`font-weight: ${fw}`)
    const fi = get('font-style')
    if (fi && /^(italic|normal)$/.test(fi)) out.push(`font-style: ${fi}`)
    const td = get('text-decoration').toLowerCase()
    if (td && /^(underline|line-through)( (underline|line-through))*$/.test(td.split(' solid')[0]))
      out.push(
        `text-decoration: ${td
          .split(' ')
          .filter((x) => /^(underline|line-through)$/.test(x))
          .join(' ')}`,
      )
  }
  return out.length ? ` style="${escAttr(out.join('; '))}"` : ''
}

function intAttr(el, name, min, max) {
  const v = el.getAttribute(name)
  if (v == null || !/^\d+$/.test(v)) return null
  const n = Number(v)
  return n >= min && n <= max ? n : null
}

function serialize(node, out, o = {}) {
  if (node.nodeType === 3) {
    out.push(esc(node.nodeValue))
    return
  }
  if (node.nodeType !== 1) return
  let tag = node.tagName.toLowerCase()
  if (DROP_WITH_CONTENT.has(tag)) return
  const kids = () => {
    for (const c of node.childNodes) serialize(c, out, o)
  }
  if (tag === 'br' || tag === 'hr') {
    out.push(`<${tag}>`)
    return
  }
  if (tag === 'h1' || tag === 'h2') tag = 'h3'
  if (SIMPLE.has(tag)) {
    out.push(`<${tag}>`)
    kids()
    out.push(`</${tag}>`)
    return
  }
  switch (tag) {
    case 'p':
    case 'div':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6': {
      out.push(`<${tag}${keepStyle(node, tag, o)}>`)
      kids()
      out.push(`</${tag}>`)
      return
    }
    case 'span': {
      const st = keepStyle(node, 'span', o)
      if (!st) return kids()
      out.push(`<span${st}>`)
      kids()
      out.push('</span>')
      return
    }
    case 'font': {
      // Yapıştırılan <font> (renk / yazı tipi / boyut) yalnız metnine indirgenir.
      if (o.paste) {
        const st = keepStyle(node, 'span', o)
        if (!st) return kids()
        out.push(`<span${st}>`)
        kids()
        out.push('</span>')
        return
      }
      const attrs = []
      for (const a of ['color', 'face', 'size']) {
        const v = node.getAttribute(a)
        if (v && SAFE_VALUE.test(v)) attrs.push(` ${a}="${escAttr(v)}"`)
      }
      out.push(`<font${attrs.join('')}${keepStyle(node, 'font')}>`)
      kids()
      out.push('</font>')
      return
    }
    case 'ol': {
      const start = intAttr(node, 'start', 1, 9999)
      const type = node.getAttribute('type')
      const style = /^[aAiI]$/.test(type || '') ? ` type="${type}"` : ''
      out.push(`<ol${start && start !== 1 ? ` start="${start}"` : ''}${style}>`)
      kids()
      out.push('</ol>')
      return
    }
    case 'table': {
      const grid = node.getAttribute('data-docx-grid')
      const border =
        !o.paste && /^(?:[2-9]|[1-8]\d|9[0-6]):[A-F0-9]{6}$/.test(grid || '')
          ? ` data-docx-grid="${grid}"`
          : ''
      out.push(`<table${border}${keepStyle(node, 'table')}>`)
      kids()
      out.push('</table>')
      return
    }
    case 'col': {
      const span = intAttr(node, 'span', 1, 100)
      out.push(`<col${span && span > 1 ? ` span="${span}"` : ''}${keepStyle(node, 'col')}>`)
      return
    }
    case 'th':
    case 'td': {
      const cs = intAttr(node, 'colspan', 1, 100)
      const rs = intAttr(node, 'rowspan', 1, 2000)
      let attrs = ''
      if (cs && cs > 1) attrs += ` colspan="${cs}"`
      if (rs && rs > 1) attrs += ` rowspan="${rs}"`
      const fill = node.getAttribute('data-docx-fill')
      if (!o.paste && /^[A-F0-9]{6}$/.test(fill || '')) attrs += ` data-docx-fill="${fill}"`
      const scope = node.getAttribute('scope')
      if (tag === 'th' && ['row', 'col', 'rowgroup', 'colgroup'].includes(scope))
        attrs += ` scope="${scope}"`
      out.push(`<${tag}${attrs}${keepStyle(node, tag)}>`)
      kids()
      out.push(`</${tag}>`)
      return
    }
    case 'a': {
      const itemId = node.getAttribute('data-item-id')
      const docId = node.getAttribute('data-doc-id')
      const href = node.getAttribute('href')
      if (itemId) {
        out.push(`<a data-item-id="${escAttr(itemId)}">${esc(node.textContent || '')}</a>`)
        return
      }
      if (docId) {
        const nodeId = node.getAttribute('data-node-id')
        out.push(
          `<a data-doc-id="${escAttr(docId)}"${nodeId ? ` data-node-id="${escAttr(nodeId)}"` : ''}>${esc(node.textContent || '')}</a>`,
        )
        return
      }
      if (href && LINK_SCHEME.test(href.trim())) {
        out.push(`<a href="${escAttr(href.trim())}" rel="noopener noreferrer">`)
        kids()
        out.push('</a>')
        return
      }
      return kids()
    }
    case 'img': {
      const fileId = node.getAttribute('data-file-id')
      const src = (node.getAttribute('src') || '').trim()
      if (!fileId && !DATA_IMAGE.test(src)) return
      const diagram = diagramAttribute(node, fileId, src)
      if (
        diagram &&
        !fileId &&
        !src
          .slice(src.indexOf(',') + 1)
          .replace(/\s/g, '')
          .startsWith('iVBORw0KGgo')
      )
        return
      const alt = (node.getAttribute('alt') || '').slice(0, 300)
      const dim = (name) => {
        const v = node.getAttribute(name)
        if (!v) return ''
        if (/^\d{1,4}$/.test(v) && Number(v) <= 4096) return ` ${name}="${v}"`
        if (/^\d{1,3}%$/.test(v) && Number(v.slice(0, -1)) <= 100) return ` ${name}="${v}"`
        return ''
      }
      const source = fileId ? `data-file-id="${escAttr(fileId)}"` : `src="${escAttr(src)}"`
      const label = alt ? ` alt="${escAttr(alt)}"` : ''
      out.push(`<img ${source}${label}${dim('width')}${dim('height')}${diagram}>`)
      return
    }
    default:
      kids()
  }
}

/**
 * Düzenleyici HTML'ini sözleşmenin izin listesine indirger (idempotent). Kayıtlı biçim (renk, yazı tipi,
 * boyut) korunur. `{ paste: true }`: dışarıdan yapıştırılan HTML — renk, yazı tipi ve boyut atılır
 * (kalın / italik / alt-üst simge / tablo / liste kalır; matematik yazı tipi formül işareti olarak kalır).
 */
export function cleanEditorHtml(html, o = {}) {
  const s = String(html ?? '')
  if (!s) return ''
  const doc = new DOMParser().parseFromString(`<body>${s}</body>`, 'text/html')
  const out = []
  for (const c of doc.body.childNodes) serialize(c, out, o)
  return out.join('')
}

/** Yapıştırılan HTML: izin listesi + renk / yazı tipi / boyut temizliği. */
export const cleanPastedHtml = (html) => cleanEditorHtml(html, { paste: true })

/** Boş (yalnız boşluk / <br> / boş blok) içerik mi? */
export function isBlankHtml(html) {
  const s = String(html ?? '')
  if (!s.trim()) return true
  if (/<(img|table|hr)\b/i.test(s)) return false
  return !s
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim()
}

// --- Düz metin konum eşlemesi -----------------------------------------------------------------

/**
 * Bir kökün düz metni (bloklar satır, hücreler " | ") ve metin düğümlerinin bu metindeki başlangıçları:
 * { text, segs: [{ node, start }] }.
 */
export function flatTextOf(root) {
  let text = ''
  const segs = []
  const sep = (s) => {
    text += s
  }
  const newline = () => {
    if (text && !text.endsWith('\n')) text += '\n'
  }
  const walk = (node) => {
    if (node.nodeType === 3) {
      const v = node.nodeValue || ''
      if (!v) return
      segs.push({ node, start: text.length })
      text += v
      return
    }
    if (node.nodeType !== 1) return
    const tag = node.tagName.toLowerCase()
    if (tag === 'hr' || DROP_WITH_CONTENT.has(tag)) return
    if (tag === 'br') {
      sep('\n')
      return
    }
    if (tag === 'td' || tag === 'th') {
      const prev = node.previousElementSibling
      if (prev && (prev.tagName === 'TD' || prev.tagName === 'TH')) sep(' | ')
    }
    const block = BLOCK_TAGS.has(tag)
    if (block) newline()
    for (const c of node.childNodes) walk(c)
    if (block) newline()
  }
  walk(root)
  return { text, segs }
}

const WS = /\s/

function nonWsIndexes(s) {
  const idx = []
  for (let i = 0; i < s.length; i += 1) if (!WS.test(s[i])) idx.push(i)
  return idx
}

/**
 * Sunucu düz metnindeki [start, end) aralığını DOM düz metnindeki aralığa çevirir. Boşluk dışı
 * karakter dizisi hizalanır; tutmazsa `matched` metni DOM düz metninde aranır. Bulunamazsa null.
 */
export function mapPlainRange(flat, plain, start, end, matched) {
  const P = String(plain || '')
  const F = flat.text
  const fIdx = flat._nw || (flat._nw = nonWsIndexes(F))
  const pre = nonWsIndexes(P.slice(0, start)).length
  const len = nonWsIndexes(P.slice(start, end)).length
  const want = P.slice(start, end).replace(/\s+/g, '')
  if (len > 0 && pre + len <= fIdx.length) {
    const fs = fIdx[pre]
    const fe = fIdx[pre + len - 1] + 1
    if (F.slice(fs, fe).replace(/\s+/g, '') === want) return { fs, fe }
  }
  const needle = String(matched || P.slice(start, end) || '')
  if (!needle) return null
  // Başlangıca en yakın eşleşme (oransal konum).
  const guess = Math.round((start / Math.max(P.length, 1)) * F.length)
  let best = -1
  let from = 0
  for (;;) {
    const i = F.indexOf(needle, from)
    if (i < 0) break
    if (best < 0 || Math.abs(i - guess) < Math.abs(best - guess)) best = i
    from = i + 1
  }
  return best < 0 ? null : { fs: best, fe: best + needle.length }
}

function locate(flat, pos, atEnd) {
  const { segs } = flat
  for (let i = 0; i < segs.length; i += 1) {
    const s = segs[i]
    const len = s.node.nodeValue.length
    if (atEnd ? pos > s.start && pos <= s.start + len : pos >= s.start && pos < s.start + len)
      return { node: s.node, offset: pos - s.start }
  }
  return null
}

/** DOM aralığı (CSS Highlight API / seçim için); bulunamazsa null. */
export function rangeFor(flat, fs, fe, doc = document) {
  const a = locate(flat, fs, false)
  const b = locate(flat, fe, true)
  if (!a || !b) return null
  const r = doc.createRange()
  r.setStart(a.node, a.offset)
  r.setEnd(b.node, b.offset)
  return r
}

/**
 * Aralıkları sarmalayıcı öğelerle işaretler (örtüşenler atlanır). ranges: [{ fs, fe, data }];
 * make(data) → HTMLElement. Metin düğümleri bölünür; sonuç: sarılan öğe listesi.
 */
export function wrapRanges(flat, ranges, make, doc = document) {
  const sorted = [...ranges].sort((x, y) => x.fs - y.fs || y.fe - x.fe)
  const kept = []
  let lastEnd = -1
  for (const r of sorted) {
    if (r.fs < lastEnd || r.fe <= r.fs) continue
    kept.push(r)
    lastEnd = r.fe
  }
  const ops = []
  for (const r of kept)
    for (const s of flat.segs) {
      const len = s.node.nodeValue.length
      const a = Math.max(r.fs, s.start)
      const b = Math.min(r.fe, s.start + len)
      if (b > a) ops.push({ node: s.node, a: a - s.start, b: b - s.start, data: r.data, pos: a })
    }
  ops.sort((x, y) => y.pos - x.pos)
  const made = []
  for (const op of ops) {
    const mid = op.a > 0 ? op.node.splitText(op.a) : op.node
    if (op.b - op.a < mid.nodeValue.length) mid.splitText(op.b - op.a)
    const el = make(op.data, doc)
    mid.parentNode.insertBefore(el, mid)
    el.appendChild(mid)
    made.push(el)
  }
  return made
}

/** HTML'den (DOM düz metni) düz metin: bloklar satır, hücreler " | ". */
export function plainOfHtml(html) {
  const d = new DOMParser().parseFromString(`<body>${String(html ?? '')}</body>`, 'text/html')
  return flatTextOf(d.body).text.replace(/\n+$/, '')
}

// --- Okunabilirlik: yapıştırılan satır içi yazı rengi ------------------------------------
const NAMED_INK = { black: [0, 0, 0], white: [255, 255, 255] }

function rgbOf(value) {
  const text = String(value || '')
    .trim()
    .toLowerCase()
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(text)
  if (rgb) return rgb.slice(1, 4).map(Number)
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text)?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16))
  }
  return NAMED_INK[text] || null
}

/** sRGB göreli parlaklık (0..1). */
function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * Satır içi yazı rengi temalardan birinde okunmayacak kadar koyu ya da açıksa işaretler
 * (`data-ink`); o temada CSS tema rengini kullanır. Kendi zemini olan metne dokunulmaz.
 */
export function markInkColors(root) {
  for (const el of root.querySelectorAll('[style*="color"], font[color]')) {
    if (el.closest('[style*="background"], [bgcolor]')) continue
    const rgb = rgbOf(el.style.color || el.getAttribute('color'))
    if (!rgb) continue
    const light = luminance(rgb)
    if (light < 0.12) el.setAttribute('data-ink', 'dark')
    else if (light > 0.7) el.setAttribute('data-ink', 'light')
  }
}
