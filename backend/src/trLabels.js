// Bildirim ve e-posta metinlerinde sabit değerlerin Türkçe karşılığı (sözcükler arayüzle aynı).
// Yalnız görünen metin içindir: denetim kaydı alanları ve API değerleri ham kalır.
export const SEVERITY_TR = { blocking: 'engelleyici', major: 'önemli', minor: 'küçük' };

export const FIELD_TR = {
  title: 'Başlık',
  description: 'Metin',
  body: 'Metin',
  heading: 'Başlık',
  clauseNo: 'Madde numarası',
  kind: 'Tür',
  preconditions: 'Ön koşullar',
  verificationMethod: 'Doğrulama yöntemi',
  plannedVerificationMethod: 'Planlanan doğrulama yöntemi',
  steps: 'Adımlar',
  field: 'Konu alanı',
  componentId: 'Bileşen',
  relatedDocuments: 'İlgili dokümanlar',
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

/** Gözden geçirme olayları. Denetim iletisinde ham işlem adı yerine görünür. */
export const REVIEW_EVENT_TR = {
  review: 'Gözden geçirmeye gönderildi',
  participants: 'Katılımcılar güncellendi',
  comment: 'Yorum eklendi',
  editComment: 'Yorum düzenlendi',
  finish: 'Görüş tamamlandı',
  recheck: 'Değişiklikler yeniden kontrol edildi',
  resolve: 'Yorum çözüldü',
  reopen: 'Yorum yeniden açıldı',
  shareChanges: 'Değişiklikler katılımcılarla paylaşıldı',
  extend: 'Süre uzatıldı',
  requestTime: 'İki günlük ek süre istendi',
  acceptTime: 'Ek süre kabul edildi',
  declineTime: 'Ek süre reddedildi',
  reportFix: 'Düzeltme kontrol bekliyor',
  rejectFix: 'Düzeltme yetersiz bulundu',
  delegateCheck: 'Yorum kontrolü devredildi',
  control: 'Kontrole gönderildi',
  return: 'Düzeltme istendi',
  resubmit: 'Düzeltilip yeniden gönderildi',
  withdraw: 'Gözden geçirme veya onay geri çekildi',
  submit: 'Onaya gönderildi',
  approve: 'Onaylandı',
  publish: 'Yayımlandı',
  revise: 'Yeni sürüm taslağı açıldı',
};

/** Dış QDMS akışının olayları. Denetim kaydındaki `action` alanı ham kalır. */
export const QDMS_EVENT_TR = {
  QUEUED: 'QDMS işlemi sıraya alındı',
  CONFIRMED: 'QDMS işlemi doğrulandı',
  PARTICIPANTS: 'Katılımcılar kaydedildi',
  COMMENT: 'Yorum eklendi',
  PREPARATION_FAILED: 'QDMS hazırlığı tamamlanamadı',
  RECOVERY_STARTED: 'QDMS işlemi yeniden deneniyor',
  RECOVERY_UNCONFIRMED: 'QDMS işlemi henüz doğrulanamadı',
};

export const CR_DECISION_TR = { approved: 'onaylandı', rejected: 'reddedildi', deferred: 'ertelendi' };
