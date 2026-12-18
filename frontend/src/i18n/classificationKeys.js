// ============================================================================
//  classificationKeys.js — Gizlilik derecesi değişikliğinde zorunlu gerekçe.
//  translations.js sonunda STRINGS'e birleştirilir; TR/EN eşitliği korunur.
// ============================================================================
export const CLASSIFICATION_STRINGS = {
  tr: {
    'classify.reason.title': 'Gizlilik derecesi değişikliği gerekçesi',
    'classify.reason.hint':
      'Değişiklik denetim kaydına yazılır. Gerekçenizi en az 3 harf veya rakamla belirtin.',
    'classify.reason.confirm': 'Sınıfı değiştir',
    'classify.reason.field': 'Gizlilik derecesi değişikliği gerekçesi',
    'classify.reason.placeholder':
      'Örn. İçerik, gizlilik kurallarına göre yeniden değerlendirildi.',
  },
  en: {
    'classify.reason.title': 'Reason for classification change',
    'classify.reason.hint':
      'A classification change is written to the audit log. Briefly state why you are changing it (at least 3 letters or digits).',
    'classify.reason.confirm': 'Change classification',
    'classify.reason.field': 'Reason for classification change',
    'classify.reason.placeholder': 'E.g. Content was re-assessed against the classification rule.',
  },
}
