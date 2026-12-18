// Bildirim ve e-posta metinlerinde sabit değerlerin Türkçe karşılığı (sözcükler arayüzle aynı).
// Yalnız görünen metin içindir: denetim kaydı alanları ve API değerleri ham kalır.
export const SEVERITY_TR = { blocking: 'engelleyici', major: 'önemli', minor: 'küçük' };

export const FIELD_TR = {
  title: 'Başlık',
  description: 'Metin',
  body: 'Metin',
  heading: 'Başlık',
  clauseNo: 'Madde no',
  kind: 'Tür',
  preconditions: 'Ön koşullar',
  verificationMethod: 'Doğrulama yöntemi',
  plannedVerificationMethod: 'Planlanan doğrulama yöntemi',
  steps: 'Adımlar',
  field: 'Konu alanı',
  componentId: 'Bileşen',
  relatedDocuments: 'İlgili belgeler',
  attributes: 'Öznitelikler',
};

/** Alan anahtarı -> görünen ad ('attributes.x' -> 'Öznitelik: x'); bilinmeyen aynen. */
export function fieldTr(f) {
  const key = String(f);
  if (key.startsWith('attributes.')) return `Öznitelik: ${key.slice('attributes.'.length)}`;
  return Object.hasOwn(FIELD_TR, key) ? FIELD_TR[key] : key;
}

export const DEFECT_STATUS_TR = {
  open: 'Açık',
  in_progress: 'Üzerinde çalışılıyor',
  resolved: 'Çözüldü',
  verified: 'Doğrulandı',
  closed: 'Kapatıldı',
  rejected: 'Reddedildi',
};

export const CR_DECISION_TR = { approved: 'onaylandı', rejected: 'reddedildi', deferred: 'ertelendi' };
