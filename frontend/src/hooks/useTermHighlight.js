// ============================================================================
//  useTermHighlight — sorgudaki serbest metin terimlerini (`highlight.terms`, sözleşme 19 §3.1) tabloda vurgular.
//  CSS Custom Highlight API (`CSS.highlights`) kullanılır: DOM'a eleman eklenmez, tablo bileşenleri değişmez, pencereli
//  (sanal) listede yeniden çizilen satırlar MutationObserver ile yeniden vurgulanır. API yoksa (eski tarayıcı, jsdom)
//  sessizce hiçbir şey yapılmaz — terimler sorgu satırının altında ayrıca listelenir (renge bağımlı değil).
//  Eşleşme Türkçe katlamayla (uzunluk koruyan `fold`) yapılır; i/ı/İ/I fark etmez.
// ============================================================================
import { useEffect } from 'react'
import { fold } from '../utils/queryLang.js'

export const HIGHLIGHT_NAME = 'query-term'

/** Düz metinde terimlerin [başlangıç, bitiş) aralıkları (katlanmış eşleşme, çakışanlar birleştirilir). */
export function matchRanges(text, terms) {
  const hay = fold(text)
  const out = []
  for (const term of terms || []) {
    const needle = fold(term)
    if (!needle) continue
    let i = hay.indexOf(needle)
    while (i >= 0) {
      out.push([i, i + needle.length])
      i = hay.indexOf(needle, i + needle.length)
    }
  }
  out.sort((a, b) => a[0] - b[0])
  const merged = []
  for (const r of out) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([...r])
  }
  return merged
}

export function supportsHighlights() {
  return typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined'
}

// `::highlight()` kuralı yalnız terim vurgulanırken sayfada durur (paylaşılan css dosyasına dokunmadan):
// kural durdukça tarayıcı sayfadaki her öğenin biçimini bir kez daha hesaplar.
function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById('query-term-style')) return
  const el = document.createElement('style')
  el.id = 'query-term-style'
  el.textContent = `::highlight(${HIGHLIGHT_NAME}) { background-color: rgb(var(--ui-warn-bg)); color: rgb(var(--ui-warn)); text-decoration: underline; }`
  document.head.appendChild(el)
}

function clear() {
  CSS.highlights.delete(HIGHLIGHT_NAME)
  document.getElementById('query-term-style')?.remove()
}

function paint(root, terms) {
  if (!supportsHighlights()) return
  const ranges = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    const parent = node.parentElement
    if (parent && !parent.closest('script,style,[data-no-highlight]') && node.nodeValue.trim()) {
      for (const [a, b] of matchRanges(node.nodeValue, terms)) {
        const r = document.createRange()
        r.setStart(node, a)
        r.setEnd(node, b)
        ranges.push(r)
      }
    }
    node = walker.nextNode()
  }
  CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges))
}

/** `getRoot()` her çağrıda tablo sarmalayıcısını verir (ref.current). terms boşsa vurgu temizlenir. */
export default function useTermHighlight(getRoot, terms, deps = []) {
  const key = (terms || []).join('\u0001')
  useEffect(() => {
    if (!supportsHighlights()) return undefined
    const root = getRoot?.()
    if (!root || !key) {
      clear()
      return undefined
    }
    ensureStyle()
    const list = key.split('\u0001')
    let raf = 0
    const schedule = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => paint(root, list))
    }
    schedule()
    const mo = new MutationObserver(schedule)
    mo.observe(root, { childList: true, subtree: true, characterData: true })
    return () => {
      cancelAnimationFrame(raf)
      mo.disconnect()
      clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ...deps])
}
