// ============================================================================
//  cellKeys.js — Adım 12 (A1) tabloda hücrede doğrudan düzenleme (cell.*): düzenlenemezlik nedenleri (ipucu),
//  kayıt hataları (sürüm çakışması, değişiklik notu, talep, kilitler), açıklama küçük düzenleyicisi, "aşağı doldur".
//  Her satır [anahtar, TR, EN]; eşitlik ve yer tutucu uyumu i18n/__tests__/cellKeys.test.js ile garantidir.
//  Mevcut `tbl2.cell.*` anahtarları (kaydedildi, onaylı, izin yok, çok atananlı) korunur.
// ============================================================================
const ROWS = [
  // Düzenlenemezlik nedenleri (POST …/editability reasons[]) — hücre ipucu
  [
    'cell.reason.NOT_FOUND',
    'Kayıt bulunamadı ya da erişiminiz yok.',
    'The record was not found or you have no access.',
  ],
  [
    'cell.reason.PERMISSION_DENIED',
    'Bu türde kayıtları düzenleme yetkiniz yok.',
    'You may not edit records of this type.',
  ],
  [
    'cell.reason.APPROVAL_LOCKED',
    'Onaylandı ve kilitli; düzenlemek için önce Proje Yürütücüsü kilidi açmalı.',
    'Approved and locked; the project manager must unlock it before it can be edited.',
  ],
  ['cell.reason.ITEM_LOCKED', 'Şu anda "{name}" düzenliyor.', '"{name}" is editing it right now.'],
  [
    'cell.reason.WORKFLOW_LOCKED',
    '"{state}" yaşam döngüsü durumunda içerik düzenlenemez.',
    'Content cannot be edited in the "{state}" lifecycle state.',
  ],
  [
    'cell.reason.WORKFLOW_STATE_ROLE',
    '"{state}" durumunda yalnız şu roller düzenleyebilir: {roles}.',
    'In the "{state}" state only these roles may edit: {roles}.',
  ],
  [
    'cell.reason.CHANGE_REQUEST_REQUIRED',
    'İmzalı bir doküman Baseline’ında; düzenleme onaylı bir değişiklik talebi gerektirir.',
    'It is in a signed document Baseline; editing needs an approved change request.',
  ],
  [
    'cell.reason.ownerOnly',
    'Bu madde bir dokümanda. Bu işlemi yalnız doküman sahibi yapar.',
    'This item is in a document. Only the document owner can do this.',
  ],
  [
    'cell.reason.documentLocked',
    'Bu maddenin dokümanı onayda ya da onaylı. Madde şimdi değiştirilemez.',
    'The document of this item is in approval or approved. The item cannot be changed now.',
  ],
  // Kayıt hataları (hücrede, yazılan değer korunur)
  [
    'cell.fail.conflict',
    'Kayıt siz düzenlerken değişti; satır yenilendi. Yazdığınız değer korundu, yeniden deneyebilirsiniz.',
    'The record changed while you were editing; the row was refreshed. Your value was kept, you can try again.',
  ],
  [
    'cell.fail.note',
    'Bu değişiklik için değişiklik notu zorunlu; aşağıya yazıp kaydedin.',
    'A change note is required for this change; type it below and save.',
  ],
  [
    'cell.fail.cr',
    'Bu kayıt için onaylı bir değişiklik talebi gerekli; aşağıdan talep seçin.',
    'An approved change request is required for this record; pick one below.',
  ],
  [
    'cell.fail.requiredFields',
    'Bu yaşam döngüsü durumunda zorunlu alanlar boş bırakılamaz.',
    'Required fields cannot be left empty in this lifecycle state.',
  ],
  [
    'cell.fail.notEditable',
    'Bu alan hücreden düzenlenemez.',
    'This field cannot be edited from the cell.',
  ],
  ['cell.fail.generic', 'Kaydedilemedi.', 'It could not be saved.'],
  ['cell.invalidNumber', 'Geçersiz sayı.', 'Invalid number.'],
  ['cell.fail.retry', 'Yeniden dene', 'Try again'],
  ['cell.fail.saveWith', 'Kaydet', 'Save'],
  ['cell.fail.dismiss', 'Vazgeç', 'Cancel'],
  // Açıklama (zengin metin) küçük düzenleyicisi
  ['cell.desc.open', 'Metni düzenle', 'Edit the text'],
  ['cell.desc.short', 'Metin', 'Text'],
  ['cell.desc.title', 'Metin', 'Text'],
  ['cell.desc.hint', 'Ctrl+Enter kaydeder, Esc vazgeçer', 'Ctrl+Enter saves, Esc discards'],
  ['cell.desc.cancel', 'Vazgeç', 'Cancel'],
  ['cell.desc.save', 'Kaydet', 'Save'],
  // Aşağı doldur
  ['cell.fill.label', '{n} satıra doldur', 'Fill {n} rows'],
  [
    'cell.fill.title',
    'Bu hücrenin değerini seçili {n} satıra uygula (toplu düzenleme)',
    'Apply this cell’s value to the {n} selected rows (bulk edit)',
  ],
  [
    'cell.fill.noSelection',
    'Aşağı doldurmak için önce satırları seçin.',
    'Select rows first to fill down.',
  ],
  ['cell.fill.unsupported', 'Bu alan toplu doldurulamaz.', 'This field cannot be filled in bulk.'],
]

export const CELL_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([k, tr]) => [k, tr])),
  en: Object.fromEntries(ROWS.map(([k, , en]) => [k, en])),
}
