const labels = {
  tr: {
    add: 'Gereksinim Ekle',
    section: 'Bölüme Gereksinim Ekle',
    afterText: 'Metinden Sonra Gereksinim Ekle',
    saveSibling: 'Kaydet ve aynı seviyede devam et (Alt+Enter)',
  },
  en: {
    add: 'Add Requirement',
    section: 'Add Requirement to Section',
    afterText: 'Add Requirement After Text',
    saveSibling: 'Save and continue at the same level (Alt+Enter)',
  },
}

export const insertionLabels = (lang) => labels[lang] || labels.tr
