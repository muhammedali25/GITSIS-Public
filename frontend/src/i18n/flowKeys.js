// ============================================================================
//  flowKeys.js — Tur 3 / P8 küçük akışlar: matris süzgeci etiketleri.
//  translations.js içine kayıtlıdır; `flowText(lang, key)` aynı tabloyu okur.
// ============================================================================
export const FLOW_STRINGS = {
  tr: {
    'flow.chip.allRows': 'Tüm satırlar',
  },
  en: {
    'flow.chip.allRows': 'All rows',
  },
}

export const flowText = (lang, key) => (FLOW_STRINGS[lang] || FLOW_STRINGS.tr)[key] || key
