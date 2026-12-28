// ============================================================================
//  anchor.js — Metin çapası (zincir / bulgu): seçimden { field, start, end, quote }
//  üretme ve bir kapsayıcıda çapayı vurgulama. Kapsayıcı öğeler `data-anchor-field="<alan>"`
//  taşır; ofsetler o öğenin textContent'ine göredir (sözleşme: alanın düz metni).
// ============================================================================

/** Düğümün, kapsayıcı içindeki textContent ofsetini bulur. */
function offsetWithin(root, node, offset) {
  const r = document.createRange()
  r.selectNodeContents(root)
  r.setEnd(node, offset)
  return r.toString().length
}

/**
 * Geçerli seçimi (varsa) bir çapaya çevirir. Seçim tek bir `data-anchor-field`
 * öğesi içinde olmalı; aksi halde null. `scope`: yalnız bu öğenin içindeki alanlar sayılır.
 * Dönüş: { field, start, end, quote } | null
 */
export function captureAnchor(scope, sel = window.getSelection?.()) {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const range = sel.getRangeAt(0)
  const startEl = (
    range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement
  )?.closest?.('[data-anchor-field]')
  const endEl = (
    range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement
  )?.closest?.('[data-anchor-field]')
  if (!startEl || startEl !== endEl) return null
  if (scope && !scope.contains(startEl)) return null
  const start = offsetWithin(startEl, range.startContainer, range.startOffset)
  const end = offsetWithin(startEl, range.endContainer, range.endOffset)
  if (end <= start || end - start > 20000) return null
  const quote = startEl.textContent.slice(start, end)
  if (!quote.trim()) return null
  return {
    field: startEl.getAttribute('data-anchor-field'),
    start,
    end,
    quote: quote.slice(0, 500),
  }
}

/** Çapanın metindeki gerçek aralığı: ofset uyuşuyorsa o, yoksa alıntının ilk geçişi. */
export function resolveAnchorRange(text, anchor) {
  if (!anchor) return null
  const { start, end, quote } = anchor
  if (text.slice(start, end) === quote) return [start, end]
  if (quote) {
    const i = text.indexOf(quote)
    if (i >= 0) return [i, i + quote.length]
  }
  return null
}

/** İmleci çapanın sonuna koyar. Çapa metinde bulunamazsa false döner. */
export function placeCaretAt(root, anchor) {
  const range = resolveAnchorRange(root.textContent, anchor)
  if (!range) return false
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let pos = 0
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.nodeValue.length
    if (range[1] <= pos + len) {
      const r = document.createRange()
      r.setStart(n, range[1] - pos)
      r.collapse(true)
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(r)
      return true
    }
    pos += len
  }
  return false
}

/** Çapaları <mark> ile sarar (DOM değişir); önceki işaretler kaldırılır. */
export function applyAnchorMarks(root, anchors, className = 'ui-anchor-mark') {
  if (!root) return
  root.querySelectorAll(`mark.${className}`).forEach((m) => {
    const p = m.parentNode
    while (m.firstChild) p.insertBefore(m.firstChild, m)
    p.removeChild(m)
    p.normalize()
  })
  for (const a of anchors || []) {
    if (a.outdated) continue
    const field = root.querySelector(`[data-anchor-field="${a.field}"]`)
    if (!field) continue
    const range = resolveAnchorRange(field.textContent, a)
    if (!range) continue
    wrapRange(field, range[0], range[1], className, a.id)
  }
}

function wrapRange(root, start, end, className, id) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let pos = 0
  const hits = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.nodeValue.length
    const s = Math.max(start, pos)
    const e = Math.min(end, pos + len)
    if (e > s) hits.push([n, s - pos, e - pos])
    pos += len
    if (pos >= end) break
  }
  for (const [n, s, e] of hits.reverse()) {
    const r = document.createRange()
    r.setStart(n, s)
    r.setEnd(n, e)
    const m = document.createElement('mark')
    m.className = className
    if (id) m.setAttribute('data-thread-id', id)
    try {
      r.surroundContents(m)
    } catch {
      /* sınırı aşan düğüm: atla */
    }
  }
}

/** HTML -> düz metin (çapa ofsetleri bu metne göre). */
export function htmlToPlainText(html) {
  if (!html) return ''
  if (typeof document === 'undefined') return String(html).replace(/<[^>]*>/g, '')
  const el = document.createElement('div')
  el.innerHTML = html
  return el.textContent || ''
}
