// ============================================================================
//  reviewCompletionKeys.js — "Gözden geçirmenin tamamlanması" (yol haritası Bölüm 11, adım 1):
//  taslak düzenleme, açık kampanyaya madde ekleme /
//  çıkarma, bulgu düzenleme, toplu karar ve toplu uygulama, hatırlatma, değişenler görünümü.
//  reviewKeys.js sonunda REVIEW_STRINGS'e birleştirilir; TR/EN eşitliği testle korunur.
// ============================================================================
export const REVIEW_COMPLETION_STRINGS = {
  tr: {
    // --- Yönetim (açık kampanya) ------------------------------------------------------------
    'review.manage.title': 'Kampanyayı yönet',
    'review.manage.reason': 'Gerekçe',
    'review.manage.add.open': 'Madde ekle',
    'review.manage.add.title': 'Kapsama madde ekle',
    'review.manage.add.help':
      'Eklenen madde, eklendiği andaki sürümüyle donar; gözden geçirenlere bildirim gider ve kayıtta "sonradan eklendi" olarak görünür.',
    'review.manage.add.reasonHelp':
      'Denetim kaydına ve gözden geçirme kaydına yazılır (en az 3 harf).',
    'review.manage.add.submit': '{n} maddeyi ekle',
    'review.manage.due.open': 'Son tarihi değiştir',
    'review.manage.due.title': 'Son tarihi değiştir',
    'review.manage.due.reasonHelp':
      'Açık kampanyada son tarih değişikliği gerekçe ister; gözden geçirenlere bildirilir.',
    'review.manage.due.submit': 'Son tarihi kaydet',
    'review.manage.due.done': 'Son tarih güncellendi; gözden geçirenlere bildirildi.',
    'review.manage.addReviewer.open': 'Gözden geçiren ekle',
    'review.manage.addReviewer.title': 'Gözden geçiren ekle',
    'review.manage.addReviewer.submit': 'Ekle',
    'review.manage.replace.open': 'Değiştir',
    'review.manage.replace.title': 'Gözden geçireni değiştir',
    'review.manage.replace.help':
      'Mevcut gözden geçiren gerekçeyle muaf tutulur; yenisi aynı rolde eklenir ve davet edilir.',
    'review.manage.replace.submit': 'Değiştir',
    'review.manage.reviewer': 'Gözden geçiren',
    'review.manage.reviewer.pick': 'Üye seçin',
    'review.manage.reviewer.done': 'Gözden geçiren güncellendi.',
    'review.draft.noReviewers': 'Henüz gözden geçiren yok; Düzenle ile ekleyin.',
    'review.act.edit': 'Düzenle',
    'review.campaign.edited': 'Kampanya güncellendi.',
    'review.wizard.editTitle': 'Taslak kampanyayı düzenle',
    'review.wizard.saveEdit': 'Kaydet',
    'review.wizard.saveOpen': 'Kaydet ve aç',
    // --- Maddeler: kapsamdan çıkarma ---------------------------------------------------------------
    'review.item.removed': 'Kapsamdan çıkarıldı',
    'review.item.added': 'Sonradan eklendi',
    'review.items.remove': 'Kapsamdan çıkar ({n})',
    'review.items.removeTitle': 'Maddeleri kapsamdan çıkar',
    'review.items.removeCount': '{n} madde',
    'review.items.removeHint':
      'Madde silinmez: "kapsamdan çıkarıldı" olarak kalır, geçmişi ve gerekçesi gözden geçirme kaydında listelenir. Açık engelleyici/önemli bulgusu olan madde çıkarılamaz.',
    'review.items.removeConfirm': 'Kapsamdan çıkar',
    'review.record.scopeSummary':
      '{added} madde sonradan eklendi, {removed} madde kapsamdan çıkarıldı (gerekçeleri ve zamanları aşağıda).',
    // --- Değişenler ----------------------------------------------------------------------------------
    'review.tab.changes': 'Değişenler ({n})',
    'review.changes.empty': 'Gözden geçirme başladığından beri değişen madde yok.',
    'review.changes.intro':
      'Gözden geçirme başladığından beri {n} madde değişti; farklar kırmızı çizgiyle gösterilir.',
    'review.changes.more': 'Daha fazla göster',
    // --- Hatırlatma -------------------------------------------------------------------------------------
    'review.remind.one': 'Hatırlat',
    'review.remind.all': 'Kararsızlara hatırlat',
    'review.remind.sent':
      '{n} kişiye hatırlatma gönderildi; {skipped} kişi atlandı (karar vermiş, muaf ya da yakın zamanda hatırlatılmış).',
    'review.remind.sentOne': '{name} için hatırlatma gönderildi.',
    'review.err.REMINDER_TOO_SOON':
      'Bu kişiye kısa süre önce hatırlatma gönderildi; yaklaşık {n} dk sonra yeniden deneyin.',
    'review.err.NOTHING_TO_ADD': 'Eklenecek yeni madde yok; hepsi zaten kapsamda.',
    'review.err.NOTHING_TO_REMOVE': 'Seçilen madde zaten kapsam dışında.',
    'review.err.ITEM_HAS_OPEN_FINDINGS':
      'Açık engelleyici/önemli bulgusu olan madde kapsamdan çıkarılamaz; önce bulguları karara bağlayın.',
    'review.err.BULK_PARTIAL_UNSUPPORTED':
      'Kısmi kabul toplu yapılamaz; bulguları tek tek karara bağlayın.',
    'review.mode.allReviewed': 'İncelenmemiş madde kalmadı.',
    'review.mode.nextElsewhere': 'Sıradaki incelenmemiş madde bu dokümanda değil: {label}',
    'review.mode.nextSwitching':
      'Sıradaki incelenmemiş madde başka dokümanda ({doc}); oraya geçiliyor: {label}',
    // --- Toplu karar / toplu uygulama --------------------------------------------------------------------
    'review.bulk.selected': '{n} bulgu seçili',
    'review.bulk.selectAll': 'Açık olanların tümü',
    'review.bulk.selectMinor': 'Küçük yorumlar',
    'review.bulk.clear': 'Seçimi temizle',
    'review.bulk.pick': '{code} bulgusunu seç',
    'review.bulk.dispose': 'Seçilenleri karara bağla',
    'review.bulk.apply.open': 'Önerileri uygula',
    'review.bulk.preview': 'Önizle',
    'review.bulk.disp.title': 'Toplu karara bağlama',
    'review.bulk.disp.sub': '{n} bulgu, tek gerekçeyle',
    'review.bulk.disp.noPartial':
      'Kısmi kabul toplu yapılamaz. Her bulgu kendi işleminde işlenir; biri düşerse diğerleri etkilenmez.',
    'review.bulk.disp.apply': 'Uygula ({n})',
    'review.bulk.apply.title': 'Kabul edilebilir önerileri uygula',
    'review.bulk.apply.none': 'Uygulanabilir açık değişiklik önerisi yok.',
    'review.bulk.apply.signature':
      'Elektronik imza politikası açık: uygulamadan önce parolanız istenir.',
    'review.bulk.apply.run': 'Uygula ({n})',
    'review.bulk.status.would_apply': 'Uygulanır',
    'review.bulk.status.applied': 'Uygulandı',
    'review.bulk.status.locked': 'Onay kilidi',
    'review.bulk.status.edit_locked': 'Düzenleniyor',
    'review.bulk.status.not_allowed': 'Yetki yok',
    'review.bulk.status.invalid_state': 'Durum uygun değil',
    'review.bulk.status.proposal_closed': 'Öneri kapalı',
    'review.bulk.status.conflict': 'Sürüm çakışması',
    'review.bulk.status.not_found': 'Bulunamadı',
    'review.bulk.status.error': 'Hata',
    // --- Bulgu düzenleme / zincir --------------------------------------------------------------------------
    'review.finding.edit': 'Düzenle',
    'review.finding.edited': 'Bulgu güncellendi.',
    'review.finding.edit.save': 'Değişikliği kaydet',
    'review.finding.editedBadge': 'düzenlendi ({n})',
    'review.finding.editHint':
      'Karara bağlanana kadar düzenlenebilir; eski değerler olay geçmişinde kalır. Önem "engelleyici"ye yükselirse madde sahibi ve moderatör bilgilendirilir.',
    'review.finding.dropAnchor': 'Metin çapasını kaldır',
    'review.finding.anchorChanged': 'çapa değişti',
    'review.finding.field.text': 'Metin',
    'review.finding.field.severity': 'Önem',
    'review.finding.field.type': 'Tür',
    'review.finding.field.anchorField': 'Çapa',
    'review.finding.field.anchorStart': 'Çapa',
    'review.finding.field.anchorEnd': 'Çapa',
    'review.finding.field.anchorQuote': 'Çapa',
    'review.finding.field.anchorVersion': 'Çapa',
    'review.finding.thread.none': 'Bağlantı yok',
    // --- Bildirim ----------------------------------------------------------------------------------------------
    'review.notif.due': 'Son tarih: {at}',
  },
  en: {
    'review.manage.title': 'Manage campaign',
    'review.manage.reason': 'Reason',
    'review.manage.add.open': 'Add items',
    'review.manage.add.title': 'Add items to the scope',
    'review.manage.add.help':
      'An added item is frozen at the version it has when added; reviewers are notified and the record shows it as "added later".',
    'review.manage.add.reasonHelp':
      'Written to the audit log and the review record (at least 3 letters).',
    'review.manage.add.submit': 'Add {n} items',
    'review.manage.due.open': 'Change due date',
    'review.manage.due.title': 'Change the due date',
    'review.manage.due.reasonHelp':
      'Changing the due date of an open campaign needs a reason; reviewers are notified.',
    'review.manage.due.submit': 'Save due date',
    'review.manage.due.done': 'The due date was updated and reviewers were notified.',
    'review.manage.addReviewer.open': 'Add reviewer',
    'review.manage.addReviewer.title': 'Add a reviewer',
    'review.manage.addReviewer.submit': 'Add',
    'review.manage.replace.open': 'Replace',
    'review.manage.replace.title': 'Replace the reviewer',
    'review.manage.replace.help':
      'The current reviewer is waived with a reason; the new one is added in the same role and invited.',
    'review.manage.replace.submit': 'Replace',
    'review.manage.reviewer': 'Reviewer',
    'review.manage.reviewer.pick': 'Pick a member',
    'review.manage.reviewer.done': 'The reviewer was updated.',
    'review.draft.noReviewers': 'No reviewers yet; add some with Edit.',
    'review.act.edit': 'Edit',
    'review.campaign.edited': 'The campaign was updated.',
    'review.wizard.editTitle': 'Edit draft campaign',
    'review.wizard.saveEdit': 'Save',
    'review.wizard.saveOpen': 'Save and open',
    'review.item.removed': 'Removed from scope',
    'review.item.added': 'Added later',
    'review.items.remove': 'Remove from scope ({n})',
    'review.items.removeTitle': 'Remove items from the scope',
    'review.items.removeCount': '{n} items',
    'review.items.removeHint':
      'Nothing is deleted: the item stays as "removed from scope" and its history and reason are listed in the review record. An item with an open blocking/major finding cannot be removed.',
    'review.items.removeConfirm': 'Remove from scope',
    'review.record.scopeSummary':
      '{added} items added later, {removed} items removed from scope (reasons and times below).',
    'review.tab.changes': 'Changes ({n})',
    'review.changes.empty': 'No item has changed since the review started.',
    'review.changes.intro':
      '{n} items changed since the review started; differences are shown as a redline.',
    'review.changes.more': 'Show more',
    'review.remind.one': 'Remind',
    'review.remind.all': 'Remind pending reviewers',
    'review.remind.sent':
      'Reminder sent to {n} people; {skipped} skipped (verdict given, waived or reminded recently).',
    'review.remind.sentOne': 'Reminder sent to {name}.',
    'review.err.REMINDER_TOO_SOON':
      'This person was reminded a moment ago; try again in about {n} min.',
    'review.err.NOTHING_TO_ADD': 'There is nothing new to add; all items are already in scope.',
    'review.err.NOTHING_TO_REMOVE': 'The selected item is already out of scope.',
    'review.err.ITEM_HAS_OPEN_FINDINGS':
      'An item with an open blocking/major finding cannot be removed from the scope; disposition the findings first.',
    'review.err.BULK_PARTIAL_UNSUPPORTED':
      'Partial acceptance cannot be done in bulk; disposition those findings one by one.',
    'review.mode.allReviewed': 'No unreviewed item is left.',
    'review.mode.nextElsewhere': 'The next unreviewed item is not in this document: {label}',
    'review.mode.nextSwitching':
      'The next unreviewed item is in another document ({doc}); switching there: {label}',
    'review.bulk.selected': '{n} findings selected',
    'review.bulk.selectAll': 'All open ones',
    'review.bulk.selectMinor': 'Minor comments',
    'review.bulk.clear': 'Clear selection',
    'review.bulk.pick': 'Select finding {code}',
    'review.bulk.dispose': 'Disposition selected',
    'review.bulk.apply.open': 'Apply proposals',
    'review.bulk.preview': 'Preview',
    'review.bulk.disp.title': 'Bulk disposition',
    'review.bulk.disp.sub': '{n} findings with one rationale',
    'review.bulk.disp.noPartial':
      'Partial acceptance cannot be done in bulk. Each finding is processed in its own transaction; one failing does not affect the others.',
    'review.bulk.disp.apply': 'Apply ({n})',
    'review.bulk.apply.title': 'Apply applicable proposals',
    'review.bulk.apply.none': 'There is no applicable open change proposal.',
    'review.bulk.apply.signature':
      'The e-signature policy is on: your password is asked before applying.',
    'review.bulk.apply.run': 'Apply ({n})',
    'review.bulk.status.would_apply': 'Would apply',
    'review.bulk.status.applied': 'Applied',
    'review.bulk.status.locked': 'Approval lock',
    'review.bulk.status.edit_locked': 'Being edited',
    'review.bulk.status.not_allowed': 'Not allowed',
    'review.bulk.status.invalid_state': 'Wrong state',
    'review.bulk.status.proposal_closed': 'Proposal closed',
    'review.bulk.status.conflict': 'Version conflict',
    'review.bulk.status.not_found': 'Not found',
    'review.bulk.status.error': 'Error',
    'review.finding.edit': 'Edit',
    'review.finding.edited': 'The finding was updated.',
    'review.finding.edit.save': 'Save changes',
    'review.finding.editedBadge': 'edited ({n})',
    'review.finding.editHint':
      'Editable until dispositioned; old values stay in the event history. If the severity rises to "blocking", the item owner and the moderator are notified.',
    'review.finding.dropAnchor': 'Remove the text anchor',
    'review.finding.anchorChanged': 'anchor changed',
    'review.finding.field.text': 'Text',
    'review.finding.field.severity': 'Severity',
    'review.finding.field.type': 'Type',
    'review.finding.field.anchorField': 'Anchor',
    'review.finding.field.anchorStart': 'Anchor',
    'review.finding.field.anchorEnd': 'Anchor',
    'review.finding.field.anchorQuote': 'Anchor',
    'review.finding.field.anchorVersion': 'Anchor',
    'review.finding.thread.none': 'No link',
    'review.notif.due': 'Due: {at}',
  },
}
