// ============================================================================
//  vModelKeys.js — Eski V diyagramı (görev tanımı 26, dilim V1) metinleri; V diyagramı belge
//  haritasıyla değişti (görünüm sekmesi, üst belge alanı burada kalır). "Proje açılınca" tercihi kalktı. Belge / belge tipi ADLARI burada YOKTUR: onlar sunucudan gelir.
//  Dil: sistem mühendisinin kelimeleri (belge, gereksinim, test, üst belge, alt sistem).
//  Yalnız kullanılan anahtarlar kalır (görünüm sekmesi etiketleri ve üst belge alanı).
// ============================================================================
export const V_MODEL_STRINGS = {
  tr: {
    'vdg.view.label': 'Görünüm',
    'vdg.view.diagram': 'Doküman haritası',
    'vdg.view.list': 'Liste',

    'vdg.parent.label': 'Üst doküman',
    'vdg.parent.help':
      'Gereksinimin türetildiği veya testin doğruladığı dokümanı seçin. Bağ, doküman haritasında görünür.',
    'vdg.parent.none': '(yok)',
  },
  en: {
    'vdg.view.label': 'View',
    'vdg.view.diagram': 'Document map',
    'vdg.view.list': 'List',

    'vdg.parent.label': 'Upper document',
    'vdg.parent.help':
      'For a requirement document, the document it is derived from; for a test document, the requirement document it verifies. It appears as a link between the two documents on the document map.',
    'vdg.parent.none': '(none)',
  },
}
