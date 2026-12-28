const labels = {
  tr: {
    add: 'Gereksinim ekle',
    section: 'Bölüme gereksinim ekle',
    afterText: 'Metinden sonra gereksinim ekle',
    saveSibling: 'Kaydet ve aynı seviyede devam et (Alt+Enter)',
  },
  en: {
    add: 'Add requirement',
    section: 'Add requirement to section',
    afterText: 'Add requirement after text',
    saveSibling: 'Save and continue at the same level (Alt+Enter)',
  },
}

export const insertionLabels = (lang) => labels[lang] || labels.tr
