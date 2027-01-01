const messages = {
  tr: {
    title: 'Madde görünümü',
    hint: 'Gereksinimlerin ekranınızda nasıl dizileceğini seçin. Tercihiniz yalnızca bu tarayıcıda saklanır, dokümanın sürümü ve onay kapsamı değişmez.',
    compact: 'Kimlik ve başlığı aynı satırda göster',
    fields: 'Gereksinimin sağında gösterilecek alanlar',
    first: 'Birinci alan',
    second: 'İkinci alan',
    hidden: 'Gösterme',
    swap: 'Sırayı değiştir',
    contents: 'İçindekiler',
    reset: 'Varsayılana dön',
    done: 'Kapat',
    labels: {
      priority: 'Öncelik',
      field: 'Alan',
      plannedVerificationMethod: 'Doğrulama yöntemi',
      createdAt: 'Oluşturma tarihi',
      updatedAt: 'Güncelleme tarihi',
    },
  },
  en: {
    title: 'Item view',
    hint: 'Choose how requirements are laid out on your screen. Your choice is saved in this browser only. The document version and approval scope stay the same.',
    compact: 'Show ID and Title on One Line',
    fields: 'Fields on the Right of Each Requirement',
    first: 'First field',
    second: 'Second field',
    hidden: 'Hide',
    swap: 'Swap fields',
    contents: 'Table of contents',
    reset: 'Restore defaults',
    done: 'Close',
    labels: {
      priority: 'Priority',
      field: 'Field',
      plannedVerificationMethod: 'Verification method',
      createdAt: 'Created on',
      updatedAt: 'Updated on',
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
