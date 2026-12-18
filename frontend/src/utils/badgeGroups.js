// ============================================================================
//  badgeGroups.js — Durum rozetlerinin GRUPLARI (Y-5). Üç yüzeyde (tablo, şartname bloğu,
//  yan panel) aynı iki grup ve aynı sıra kullanılır:
//    1) lifecycle    : Yaşam döngüsü — onay durumu (Taslak / Onaylandı / Reddedildi) + onay kilidi
//    2) verification : Doğrulama · iz — doğrulama sonucu + gözden geçirme / şüpheli işaretleri
//  Böylece "Taslak" (onay) ile "Doğrulandı" (testlerden türeyen sonuç) yan yana karışmaz.
//  5b: gerçek yaşam döngüsü (etkin durum) `lifecycle` grubundadır; onay (oy) + kilit `approval`
//  grubuna ayrılır. Yaşam döngüsü yüklenemezse onay durumu eskisi gibi yaşam döngüsü yerine geçer.
// ============================================================================
export const BADGE_GROUPS = ['lifecycle', 'approval', 'verification']

/** Depolanan onay durumu -> yaşam döngüsü rozet değeri (badgeVocab `lifecycle` ailesi). */
export const APPROVAL_TO_LIFECYCLE = {
  Approved: 'Approved',
  Rejected: 'Rejected',
  Pending: 'Draft',
}

export const lifecycleOf = (row) => APPROVAL_TO_LIFECYCLE[row?.approvalStatus] || 'Draft'

/** Tablo sütunu -> rozet grubu (başlıkta etiket, hücrede data-badge-group). */
export const BADGE_GROUP_OF_COLUMN = {
  approvalStatus: 'approval',
  status: 'verification',
}
