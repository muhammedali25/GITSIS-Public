// ============================================================================
//  belgeOnayiLegacyKeys.js — belge onayı: eski gözden geçirmeler listesi ve onay kuralı kartı (bo.legacy.*, bo.policy.*).
//  belgeOnayiKeys.js içinde birleştirilir; TR/EN anahtar ve yer tutucu eşitliği sınanır.
// ============================================================================
export const BO_LEGACY_STRINGS = {
  tr: {
    // Çıktılar › Eski gözden geçirmeler (salt okunur; 07-belge-onayi 2.3)
    'bo.legacy.title': 'Eski gözden geçirmeler',
    'bo.legacy.hint':
      'Doküman onayından önceki gözden geçirme kayıtları. Salt okunurdur; yeni gözden geçirme doküman onayıyla yapılır.',
    'bo.legacy.status.open': 'Açık',
    'bo.legacy.status.in_disposition': 'Karara bağlanıyor',
    'bo.legacy.status.closed': 'Kapandı',
    'bo.legacy.status.cancelled': 'İptal edildi',
    'bo.legacy.verdicts': 'Karar {n}/{m}',
    'bo.legacy.findings': 'Bulgu {n} (açık {open})',
    'bo.legacy.download': 'Kaydı indir',
    'bo.legacy.downloadOf': '{code} kaydını indir',
    'bo.legacy.downloadHint': 'Kapanmış gözden geçirmenin değişmez kaydı (Word)',
    // Proje ayarları › Onay politikası: belge düzeyinde onay metinleri
    'bo.policy.desc':
      'Bu projedeki doküman onaylarının uyması gereken kurallar. Değişiklikler denetim kaydına yazılır.',
    'bo.policy.fourEyesHint': 'Doküman sahibi kendi dokümanını onaylayamaz.',
    'bo.policy.signatureHint': 'Her onay kararı parola ile imzalanır.',
    'bo.policy.minApproversHint': 'Dokümanın onaylayan listesinde en az {n} kişi olmalı.',
  },
  en: {
    'bo.legacy.title': 'Earlier reviews',
    'bo.legacy.hint':
      'Review records from before document approval. Read-only; new reviews happen through document approval.',
    'bo.legacy.status.open': 'Open',
    'bo.legacy.status.in_disposition': 'In disposition',
    'bo.legacy.status.closed': 'Closed',
    'bo.legacy.status.cancelled': 'Cancelled',
    'bo.legacy.verdicts': 'Verdicts {n}/{m}',
    'bo.legacy.findings': 'Findings {n} ({open} open)',
    'bo.legacy.download': 'Download record',
    'bo.legacy.downloadOf': 'Download the record of {code}',
    'bo.legacy.downloadHint': 'Immutable record of the closed review (Word)',
    'bo.policy.desc':
      'Rules that document approvals in this project must follow. Changes are written to the audit log.',
    'bo.policy.fourEyesHint': 'The document owner cannot approve their own document.',
    'bo.policy.signatureHint': 'Every approval decision is signed with a password.',
    'bo.policy.minApproversHint': "The document's approver list must have at least {n} approvers.",
  },
}
