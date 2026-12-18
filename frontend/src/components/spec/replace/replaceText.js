// ============================================================================
//  replaceText.js — Belge içi "bul ve değiştir"in SAF kısmı. Eşleşme belge aramasıyla aynıdır
//  (Türkçe küçük harfe katlanmış, büyük/küçük harf duyarsız; documentModel.searchNodes).
//  Zengin metinde (HTML) yalnız METİN DÜĞÜMLERİ değişir: etiketler, öznitelikler, tablolar, görseller
//  korunur; iç atıf çipleri ve düzenlenemez parçalar ([contenteditable=false], a[data-item-id],
//  a[data-doc-id], img) atlanır. Birden çok metin düğümüne bölünmüş (ör. "ab<b>c</b>") geçişler
//  değiştirilmez — biçimi bozmamak için bilinçli sınır.
// ============================================================================

/** Tek karakterin katlanmış hâli (uzunluğu korunur: İ -> i, I -> ı). */
function foldChar(c) {
  const f = c.toLocaleLowerCase('tr')
  return f.length === c.length ? f : c.toLowerCase().length === c.length ? c.toLowerCase() : c
}
export const foldText = (s) => Array.from(String(s || ''), foldChar).join('')

/** `text` içindeki örtüşmeyen geçişler: [{ start, end }] (kod birimi konumları). */
export function findAll(text, query) {
  const q = foldText(String(query || ''))
  const out = []
  if (!q.trim()) return out
  const hay = foldText(text)
  // foldChar uzunluğu korur: konumlar özgün metinle birebir.
  for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length))
    out.push({ start: i, end: i + q.length })
  return out
}

/** Düz metinde değiştir. @returns {{ text, count }} */
export function replacePlain(text, query, replacement) {
  const s = String(text ?? '')
  const hits = findAll(s, query)
  if (!hits.length) return { text: s, count: 0 }
  let out = ''
  let at = 0
  for (const h of hits) {
    out += s.slice(at, h.start) + replacement
    at = h.end
  }
  return { text: out + s.slice(at), count: hits.length }
}

const SKIP_SELECTOR = '[contenteditable="false"],a[data-item-id],a[data-doc-id],script,style'

/** Zengin metinde (HTML) yalnız metin düğümlerinde değiştir. @returns {{ html, count }} */
export function replaceInHtml(html, query, replacement) {
  const src = String(html ?? '')
  if (!src || !String(query || '').trim() || typeof DOMParser === 'undefined')
    return { html: src, count: 0 }
  const doc = new DOMParser().parseFromString(`<body>${src}</body>`, 'text/html')
  const body = doc.body
  const walker = doc.createTreeWalker(body, 4 /* SHOW_TEXT */)
  const nodes = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n)
  let count = 0
  for (const n of nodes) {
    if (n.parentElement?.closest?.(SKIP_SELECTOR)) continue
    const r = replacePlain(n.nodeValue, query, replacement)
    if (r.count) {
      n.nodeValue = r.text
      count += r.count
    }
  }
  return count ? { html: body.innerHTML, count } : { html: src, count: 0 }
}

/**
 * Düğümün değiştirilebilir metin alanları: [{ field, value, rich }]. Alan adları kayıt gövdesindeki
 * adlardır (writingModel.diffOfValues ile aynı): heading | body | title | description.
 */
export function replaceableFields(node) {
  if (!node) return []
  if (node.kind === 'heading') return [{ field: 'heading', value: node.heading || '', rich: false }]
  if (node.kind === 'text' || node.kind === 'clause')
    return [{ field: 'body', value: node.body || '', rich: true }]
  const row =
    node.kind === 'requirement' ? node.requirement : node.kind === 'testItem' ? node.testCase : null
  if (!row) return []
  return [
    { field: 'title', value: row.title || '', rich: false },
    { field: 'description', value: row.description || '', rich: true },
  ]
}

/**
 * Bir düğümdeki değişiklik planı. @returns {{ fields: object, count: number }} — `fields` yalnız
 * değişen alanları taşır (kayıt gövdesine aynen girer).
 */
export function planReplace(node, query, replacement) {
  const fields = {}
  let count = 0
  for (const f of replaceableFields(node)) {
    const r = f.rich
      ? replaceInHtml(f.value, query, replacement)
      : replacePlain(f.value, query, replacement)
    const next = f.rich ? r.html : r.text
    if (r.count && next !== f.value) {
      // Boş başlık / boş ad kaydedilmez (sunucu da reddeder): plan dışı kalır.
      if ((f.field === 'heading' || f.field === 'title') && !next.trim()) continue
      fields[f.field] = f.field === 'heading' || f.field === 'title' ? next.trim() : next
      count += r.count
    }
  }
  return { fields, count }
}
