const messages = {
  tr: {
    title: 'Kişisel Görünüm',
    hint: 'Bu tercihler yalnızca bu tarayıcıda sizin için saklanır. Dokümanın sürümü ve onay kapsamı değişmez.',
    compact: 'Kimlik ve Başlığı Aynı Satırda Göster',
    fields: 'Gereksinimin Sağında Gösterilecek Alanlar',
    first: 'Birinci Alan',
    second: 'İkinci Alan',
    hidden: 'Gösterme',
    swap: 'Sırayı Değiştir',
    toc: 'Doküman Başında İçindekileri Göster',
    printToc: 'Baskıya İçindekiler Ekle',
    contents: 'İçindekiler',
    reset: 'Varsayılana Dön',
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
    title: 'Personal View',
    hint: 'These preferences are saved for you in this browser only. The document version and approval scope stay the same.',
    compact: 'Show ID and Title on One Line',
    fields: 'Fields on the Right of Each Requirement',
    first: 'First Field',
    second: 'Second Field',
    hidden: 'Hide',
    swap: 'Swap Fields',
    toc: 'Show Contents at the Start of the Document',
    printToc: 'Include Contents in Print',
    contents: 'Table of Contents',
    reset: 'Restore Defaults',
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
    toc: input?.toc === true,
    printToc: input?.printToc === true,
  }
}
