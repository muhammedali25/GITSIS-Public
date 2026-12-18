// ============================================================================
//  formula.js — "Formül" eklemesi (paketsiz, HTML temizleyicilerinden sağ çıkan biçim).
//  Kullanıcı formülü düz satır olarak yazar: `^` üst simge, `_` alt simge (birden çok karakter için
//  `{…}`), `<=` `>=` `!=` `+-` `->` `*` simgeye çevrilir. Sonuç matematik yazı tipinde, italik bir
//  <span> içinde metin + <sub>/<sup> olur: sunucu temizleyicisi (span style font-family / font-style,
//  sub, sup) ve dışa aktarımlar (italik + alt/üst simge) bunu korur.
//  Yapamadıkları: kesir çizgisi, kök altı, matris, çok satırlı denklem; eklendikten sonra formül
//  kaynağı saklanmaz (metin olarak düzenlenir).
// ============================================================================
import { FORMULA_FONT } from '../../utils/richDom.js'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const REPLACE = [
  ['<=', '≤'],
  ['>=', '≥'],
  ['!=', '≠'],
  ['+-', '±'],
  ['->', '→'],
  ['*', '·'],
]

function symbols(s) {
  let out = s
  for (const [a, b] of REPLACE) out = out.split(a).join(b)
  return out
}

/** `x^2`, `V_{out}`, `a_i^{n+1}` -> güvenli HTML parçası (metin kaçışlı). */
export function formulaInnerHtml(src) {
  const s = String(src ?? '')
  let html = ''
  let text = ''
  const flush = () => {
    if (text) html += esc(symbols(text))
    text = ''
  }
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i]
    if ((c === '^' || c === '_') && i + 1 < s.length) {
      let arg
      if (s[i + 1] === '{') {
        const end = s.indexOf('}', i + 2)
        if (end === -1) {
          text += c
          continue
        }
        arg = s.slice(i + 2, end)
        i = end
      } else {
        arg = s[i + 1]
        i += 1
      }
      flush()
      const tag = c === '^' ? 'sup' : 'sub'
      html += `<${tag}>${esc(symbols(arg))}</${tag}>`
      continue
    }
    text += c
  }
  flush()
  return html
}

/** Eklenecek tam parça: matematik yazı tipinde italik span. Boş girişte ''. */
export function formulaHtml(src) {
  const inner = formulaInnerHtml(String(src ?? '').trim())
  if (!inner) return ''
  return `<span style="font-family: ${esc(FORMULA_FONT).replace(/"/g, '&quot;')}; font-style: italic">${inner}</span>`
}

/** Simge seçicideki sık kullanılan mühendislik simgeleri. */
// Satır satır: işlem / karşılaştırma, birim ve sayı, Yunan harfleri, analiz, ok ve mantık.
export const SYMBOLS = [...'±×÷·≈≠≤≥°µΩ‰²³½∞αβγδεθλπστφωΔΣ√∫→←↔⇒∈∀∂≡']
