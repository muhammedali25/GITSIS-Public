// ============================================================================
//  leftoverKeys.js — Aşama 3 arayüz kalanları ve yeni ekranların tutarlılık süpürmesi.
//  translations.js sonunda STRINGS'e birleştirilir; TR/EN eşitliği testle korunur
//  (i18n/__tests__/leftoverKeys.test.js). Terimler sahip kararlarına uyar: "Etki analizi",
//  "Değişiklik Talebi", "Baseline", "Gözden geçirme".
// ============================================================================
export const LEFTOVER_STRINGS = {
  tr: {
    // Arama sonucu / komut paleti: Etki analizi eylemi
    'sr.impact': 'Etki analizi',
    // Bulgudan ve başarısız koşumdan Değişiklik Talebi açma
    'cr.raiseFromFinding': 'Değişiklik talebi aç',
    'cr.raiseFromRun': 'Değişiklik talebi aç',
    // Toplu işlemde talep seçici
    'ct.field.bulkList': 'Uygulanabilir talepler',
    'ct.field.extendAll':
      'Talebin kapsamında olmayan maddeleri talebin kapsamına ekle (yalnız talep sorumlusu / yönetici).',
  },
  en: {
    'sr.impact': 'Impact analysis',
    'cr.raiseFromFinding': 'Raise change request',
    'cr.raiseFromRun': 'Raise change request',
    'ct.field.bulkList': 'Implementable requests',
    'ct.field.extendAll':
      'Add items outside the request scope to the request scope (request owner / manager only).',
  },
}
