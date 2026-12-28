// Ice alma on izleme raporu icin saf yardimcilar (kolon kaderi aciklamasi, varsayilan satir secimi).

/** Varsayilan satir secimi: hatasiz, baslik olmayan ve mevcut kayitla ayni metin OLMAYAN satirlar. */
export function defaultSelection(rows) {
  return new Set(
    (rows || [])
      .filter((r) => r.status !== 'error' && r.status !== 'heading' && !r.duplicateOf)
      .map((r) => r.number),
  )
}

const selectable = (r) => r.status !== 'error' && r.status !== 'heading'

/**
 * Seçim menüsünün işleri: `all` hepsi, `new` yalnız yeni kayıtlar (aynı metin projede olsa da),
 * `updates` yalnız güncellemeler. Hatalı ve başlık satırları hiçbir seçime girmez.
 */
export function pickRows(rows, kind) {
  return new Set(
    (rows || [])
      .filter((r) => selectable(r) && (kind === 'all' || kind === r.status))
      .map((r) => r.number),
  )
}

const EXTERNAL_LABEL = 'Harici No'
const isTextField = (d) => !d.dataType || d.dataType === 'text'

/**
 * Dosyadaki eski kodların saklanacağı alan: { target, definition?, label } ya da null (alan yok ve
 * açılamıyor). Önce "Harici No": aynı liste yeniden alınınca satırlar bu alandan bulunur. Alan başka
 * sütuna eşlenmişse ya da metin türünde değilse "Eski Kod" kullanılır.
 */
export function oldCodeField(mapping, defs, { canCreate, column, oldLabel }) {
  const used = new Set((mapping || []).filter((m) => m.column !== column).map((m) => m.target))
  const usedLabels = new Set(
    (mapping || [])
      .filter((m) => m.column !== column && m.target === 'new')
      .map((m) =>
        String(m.definition?.label || '')
          .trim()
          .toLocaleLowerCase('tr'),
      ),
  )
  const pick = (saved, label) => {
    if (saved)
      return isTextField(saved) && !used.has(`attribute:${saved.key}`)
        ? { target: `attribute:${saved.key}`, label: saved.label }
        : null
    return canCreate && !usedLabels.has(label.toLocaleLowerCase('tr'))
      ? { target: 'new', definition: { label, dataType: 'text' }, label }
      : null
  }
  const list = defs || []
  return (
    pick(
      list.find((d) => d.key === 'external_id') || list.find((d) => d.label === EXTERNAL_LABEL),
      EXTERNAL_LABEL,
    ) ||
    pick(
      list.find((d) => d.label === oldLabel),
      oldLabel,
    )
  )
}

/** Aynı metin projede bulunduğu için önerilen seçimin dışında kalan satırlar. */
export const duplicateRows = (rows) => (rows || []).filter((r) => selectable(r) && r.duplicateOf)

const CORE_LABEL = {
  code: 'imp.target.code',
  title: 'imp.target.title',
  description: 'imp.target.description',
  field: 'imp.target.field',
  type: 'imp.target.type',
  parent: 'imp.target.parent',
}

/**
 * Bir kolonun KADERINI kullaniciya soyler: cekirdek alan / mevcut oznitelik / yeni oznitelik / atlanacak.
 * @returns {{ kind:string, text:string, warn:boolean }}
 */
export function describeColumn(item, info, defs, t) {
  const target = item.target
  if (target === 'ignore') {
    if (info.reason === 'no-permission')
      return { kind: 'ignore', warn: true, text: t('imp.fate.noPermission') }
    if (!info.filled) return { kind: 'empty', warn: false, text: t('imp.fate.empty') }
    return { kind: 'ignore', warn: true, text: t('imp.fate.ignore') }
  }
  if (CORE_LABEL[target])
    return { kind: 'core', warn: false, text: t('imp.fate.core', { field: t(CORE_LABEL[target]) }) }
  if (target === 'new') {
    const def = item.definition || {}
    return {
      kind: 'new',
      warn: false,
      text: t('imp.fate.new', {
        label: def.label || '',
        type: t(`attr.dataType.${def.dataType || 'text'}`),
      }),
    }
  }
  const def = (defs || []).find((d) => `attribute:${d.key}` === target)
  return {
    kind: 'existing',
    warn: false,
    text: t('imp.fate.existing', { label: def?.label || info.label || target.slice(10) }),
  }
}

/** Kolon kaderlerinin sayisal ozeti + atlanan (veri iceren) kolon adlari. */
export function summarizeColumns(mappings) {
  const out = {
    core: 0,
    attributes: 0,
    created: 0,
    ignored: 0,
    empty: 0,
    noPermission: 0,
    ignoredNames: [],
  }
  for (const m of mappings) {
    if (m.target === 'ignore') {
      if (!m.filled) out.empty++
      else {
        out.ignored++
        out.ignoredNames.push(m.header)
        if (m.reason === 'no-permission') out.noPermission++
      }
    } else if (m.target.startsWith('attribute:')) {
      out.attributes++
      if (m.definition) out.created++
    } else out.core++
  }
  return out
}
