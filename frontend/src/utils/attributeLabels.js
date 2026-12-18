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
