// ============================================================================
//  attributeLabels.js — Yerlesik oznitelik tanimlarinin (Priority, DAL Level)
//  gorunen etiketi. Sunucu bunlari Ingilizce etiketle tohumlar; etiket kullanici
//  tarafindan DEGISTIRILMEMISSE arayuz dilinde gosterilir. Anahtarlar ve
//  secenek DEGERLERI (High/Medium/Low) aynen kalir.
// ============================================================================
const BUILTIN = {
  priority: { seed: 'Priority', key: 'attr.builtin.priority' },
  dal_level: { seed: 'DAL Level', key: 'attr.builtin.dal_level' },
}
const PRIORITY_OPTION = { High: 1, Medium: 1, Low: 1 }

const defOf = (defs, key, entityType) =>
  defs?.find((d) => d.key === key && d.entityType === entityType) ??
  defs?.find((d) => d.key === key)

/** Özniteliğin ekrandaki adı: projede verilen ad, yoksa yerleşik ad. İkisi de yoksa anahtarı. */
export function attributeName(key, t, defs, entityType) {
  const builtin = BUILTIN[key]
  const label = defOf(defs, key, entityType)?.label
  if (label && label !== builtin?.seed) return label
  return builtin ? t(builtin.key) : key
}

/** Öznitelik değeri: tanımdaki seçeneğin adı, yoksa yerleşik ad. İkisi de yoksa ham değer. */
export function attributeValue(key, value, t, defs, entityType) {
  if (Array.isArray(value)) return value.map((v) => attributeValue(key, v, t, defs, entityType))
  const options = defOf(defs, key, entityType)?.options
  const option = Array.isArray(options) ? options.find((o) => o?.value === value) : null
  if (option?.label && option.label !== option.value) return option.label
  return key === 'priority' && PRIORITY_OPTION[value] ? t(`val.priority.${value}`) : value
}

/** Sürüm farkındaki öznitelik satırları, ad ve değerleri okunur yazılmış olarak. */
export const namedAttributeChanges = (changes, t, defs, entityType) =>
  changes.map((c) => ({
    ...c,
    label: attributeName(c.key, t, defs, entityType),
    from: attributeValue(c.key, c.from, t, defs, entityType),
    to: attributeValue(c.key, c.to, t, defs, entityType),
  }))

export function localizeBuiltinAttributes(defs, t) {
  if (!Array.isArray(defs) || defs.length === 0) return defs
  return defs.map((d) => {
    const b = BUILTIN[d?.key]
    if (!b) return d
    const label = d.label === b.seed ? t(b.key) : d.label
    const options =
      d.key === 'priority' && Array.isArray(d.options)
        ? d.options.map((o) =>
            o && o.label === o.value && PRIORITY_OPTION[o.value]
              ? { ...o, label: t(`val.priority.${o.value}`) }
              : o,
          )
        : d.options
    return label === d.label && options === d.options ? d : { ...d, label, options }
  })
}
