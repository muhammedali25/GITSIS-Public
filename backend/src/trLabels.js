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

// Değişiklik talebi formu (Word). Sözcükler arayüzdeki `cr.*` metinleriyle aynıdır; saklanan kod değişmez.
export const CR_TR = {
  status: {
    draft: 'Taslak',
    submitted: 'Gönderildi',
    in_analysis: 'Analizde',
    approved: 'Onaylandı',
    rejected: 'Reddedildi',
    deferred: 'Ertelendi',
    in_implementation: 'Uygulamada',
    implemented: 'Uygulandı',
    verified: 'Doğrulandı',
    closed: 'Kapandı',
  },
  priority: { low: 'Düşük', medium: 'Orta', high: 'Yüksek', critical: 'Kritik' },
  category: {
    requirement: 'Gereksinim',
    test: 'Test',
    document: 'Doküman',
    design: 'Tasarım',
    process: 'Süreç',
    other: 'Diğer',
  },
  origin: {
    customer: 'Müşteri',
    internal: 'İç',
    review_finding: 'Gözden geçirme',
    test_failure: 'Başarısız test',
    other: 'Diğer',
  },
  impact: {
    nodes: 'Etkilenen öğe',
    up: 'Yukarı',
    down: 'Aşağı',
    side: 'Yanal',
    requirements: 'Gereksinim',
    tests: 'Test',
    customerClauses: 'Müşteri maddesi',
    documents: 'Doküman',
    baselines: 'Baseline',
    signedBaselines: 'İmzalı baseline',
    openCampaigns: 'Açık gözden geçirme',
    openProposals: 'Açık öneri',
    openFindings: 'Açık bulgu',
    approvalsToReset: 'Sıfırlanacak onay',
    approvedAffected: 'Etkilenen onaylı kayıt',
    testsToRerun: 'Yeniden koşulacak test',
    textReferences: 'Metin içi atıf',
    hazards: 'Tehlike',
    complianceToReassess: 'Yeniden değerlendirilecek uygunluk',
    owners: 'Sorumlu kişi',
    redacted: 'Yetki dışı öğe',
  },
  target: { pending: 'Bekliyor', implemented: 'Uygulandı', waived: 'Muaf' },
  item: { requirement: 'Gereksinim', testcase: 'Test', documentNode: 'Doküman maddesi', document: 'Doküman' },
  event: {
    create: 'Oluşturuldu',
    edit: 'Düzenlendi',
    delete: 'Silindi',
    impact_analysis: 'Etki analizi kaydedildi',
    target_removed: 'Hedef çıkarıldı',
    targets_added: 'Kapsama eklendi',
    target_updated: 'Hedef güncellendi',
    SCOPE_EXTENDED: 'Kapsam genişletildi',
    ITEM_CHANGED: 'Öğe değiştirildi',
    decide: 'Karar verildi',
    submit: 'Gönderildi',
    return: 'Geri gönderildi',
    start_analysis: 'Analize alındı',
    reject: 'Reddedildi',
    reopen_analysis: 'Analiz yeniden açıldı',
    start_implementation: 'Uygulama başladı',
    mark_implemented: 'Uygulandı',
    reopen_implementation: 'Uygulama yeniden açıldı',
    verify: 'Doğrulandı',
    close: 'Kapatıldı',
  },
};
/** Bilinmeyen kod olduğu gibi döner. */
export const crTr = (kind, value) => (Object.hasOwn(CR_TR[kind], value ?? '') ? CR_TR[kind][value] : (value ?? ''));

export const CR_DECISION_TR = { approved: 'onaylandı', rejected: 'reddedildi', deferred: 'ertelendi' };
