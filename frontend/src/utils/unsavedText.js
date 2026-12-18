// ============================================================================
//  unsavedText.js — Oturum kilidinin "Kaydedilmemiş metni kopyala" düğmesi için sayfadaki yazılı
//  metni toplar. Kirli form kaydı (unsavedChanges.js) yalnız sayaç tutar; düzenleyiciler metni
//  dışarı vermez. Bu yüzden katmanın arkasındaki sayfada yazılabilir alanlar okunur: textarea,
//  metin girişleri ve contenteditable bölgeler (iç içe olanlarda yalnız dıştaki). Parola, gizli,
//  arama, salt okunur ve devre dışı alanlar alınmaz; boş ve yinelenen değerler atlanır. Katman
//  açılmadan önce odaktaki alan (son yazılan yer) en başa konur.
//  Saf DOM okuması; yazma yok.
// ============================================================================

const TEXT_INPUTS = new Set(['', 'text', 'email', 'url', 'tel', 'number'])
const EDITABLE = '[contenteditable]:not([contenteditable="false"])'
const FIELDS = `textarea, input, ${EDITABLE}`

const isEditableRegion = (el) => el?.matches?.(EDITABLE)

function usable(el, exclude) {
  if (exclude && exclude.contains(el)) return false
  if (el.closest?.('[data-unsaved-ignore]')) return false
  if (isEditableRegion(el)) return !el.parentElement?.closest(EDITABLE)
  if (el.disabled || el.readOnly) return false
  if (el.tagName === 'TEXTAREA') return true
  return TEXT_INPUTS.has(String(el.getAttribute('type') || '').toLowerCase())
}

function valueOf(el) {
  if (isEditableRegion(el)) return String(el.innerText ?? el.textContent ?? '')
  return String(el.value ?? '')
}

function labelOf(el) {
  const aria = el.getAttribute('aria-label')
  if (aria) return aria.trim()
  const by = el.getAttribute('aria-labelledby')
  if (by) {
    const txt = by
      .split(/\s+/)
      .map((id) => el.ownerDocument.getElementById(id)?.textContent || '')
      .join(' ')
      .trim()
    if (txt) return txt
  }
  const lab = el.labels?.[0]?.textContent?.trim()
  if (lab) return lab
  return (el.getAttribute('placeholder') || '').trim()
}

/**
 * Sayfadaki kaydedilmemiş olabilecek metin parçaları.
 * @param {ParentNode} root      aranacak kök (genelde document)
 * @param {object}    [opts]
 * @param {Element}   [opts.exclude]  atlanacak alt ağaç (kilit katmanının kendisi)
 * @param {Element}   [opts.first]    öne alınacak alan (katmandan önce odaktaki)
 * @returns {{ label: string, text: string }[]}
 */
export function collectUnsavedText(root, { exclude = null, first = null } = {}) {
  if (!root?.querySelectorAll) return []
  const els = [...root.querySelectorAll(FIELDS)].filter((el) => usable(el, exclude))
  // Odaktaki alan bir contenteditable'ın içindeyse dıştaki bölge öne alınır.
  const lead = first && (first.closest?.(EDITABLE) ? outermost(first) : first)
  if (lead && els.includes(lead)) els.splice(0, 0, ...els.splice(els.indexOf(lead), 1))
  const seen = new Set()
  const out = []
  for (const el of els) {
    const text = valueOf(el).trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push({ label: labelOf(el), text })
  }
  return out
}

function outermost(el) {
  let cur = el.closest(EDITABLE)
  let up = cur?.parentElement?.closest(EDITABLE)
  while (up) {
    cur = up
    up = cur.parentElement?.closest(EDITABLE)
  }
  return cur
}

/** Parçaları panoya yazılacak tek metne çevirir (etiket varsa üstte, parçalar boş satırla ayrılır). */
export function formatUnsavedText(parts) {
  return (parts || []).map((p) => (p.label ? `${p.label}\n${p.text}` : p.text)).join('\n\n')
}

/**
 * Metni panoya yazar: Clipboard API, olmazsa geçici textarea + execCommand('copy').
 * @returns {Promise<boolean>}
 */
export async function copyToClipboard(
  text,
  host = typeof document !== 'undefined' ? document.body : null,
) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Yedek yola düşülür.
  }
  if (!host || typeof document === 'undefined' || typeof document.execCommand !== 'function')
    return false
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.setAttribute('data-unsaved-ignore', '')
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  host.appendChild(ta)
  try {
    ta.select()
    return document.execCommand('copy') === true
  } catch {
    return false
  } finally {
    ta.remove()
  }
}
