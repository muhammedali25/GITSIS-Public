const messages = {
  tr: {
    title: 'Madde Görünümü',
    hint: 'Gereksinimlerin ekranınızda nasıl dizileceğini seçin. Tercihiniz yalnızca bu tarayıcıda saklanır, dokümanın sürümü ve onay kapsamı değişmez.',
    compact: 'Kimlik ve Başlığı Aynı Satırda Göster',
    fields: 'Gereksinimin Sağında Gösterilecek Alanlar',
    first: 'Birinci Alan',
    second: 'İkinci Alan',
    hidden: 'Gösterme',
    swap: 'Sırayı değiştir',
    contents: 'İçindekiler',
    reset: 'Varsayılana dön',
    done: 'Kapat',
    labels: {
      priority: 'Öncelik',
      field: 'Alan',
      plannedVerificationMethod: 'Doğrulama Yöntemi',
      createdAt: 'Oluşturma Tarihi',
      updatedAt: 'Güncelleme Tarihi',
    },
  },
  en: {
    title: 'Item View',
    hint: 'Choose how requirements are laid out on your screen. Your choice is saved in this browser only. The document version and approval scope stay the same.',
    compact: 'Show ID and Title on One Line',
    fields: 'Fields on the Right of Each Requirement',
    first: 'First Field',
    second: 'Second Field',
    hidden: 'Hide',
    swap: 'Swap fields',
    contents: 'Table of Contents',
    reset: 'Restore defaults',
    done: 'Close',
    labels: {
      priority: 'Priority',
      field: 'Field',
      plannedVerificationMethod: 'Verification Method',
      createdAt: 'Created On',
      updatedAt: 'Updated On',
    },
  },
}

export const presentationText = (lang) => (lang === 'en' ? messages.en : messages.tr)

const allowed = Object.keys(messages.tr.labels)

// Browser preferences may be stale or malformed. Never resolve arbitrary record keys.
export function normalizePresentation(input) {
  const fields = Array.isArray(input?.fields) ? input.fields : []
  return {
    compact: input?.compact !== false,
    fields: [...new Set(fields.filter((field) => allowed.includes(field)))].slice(0, 2),
  }
}
