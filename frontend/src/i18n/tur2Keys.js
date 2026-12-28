// ============================================================================
//  tur2Keys.js — Önyüz hata düzeltmeleri, ikinci tur (F2-*, R2/R3/R6, A2-1).
//  translations.js içine kayıtlıdır.
// ============================================================================
export const TUR2_STRINGS = {
  tr: {
    'tur2.reimp.missingRules':
      'Yeni maddeler dokümana eklendi; ancak şu madde bağlantısı kuralları eksik: {list}. Bu maddeler arasında bağlantı kurulabilmesi için Proje Yürütücüsünün kurala izin vermesi gerekir.',
    'tur2.err.TIMEOUT':
      'İstek zaman aşımına uğradı. Sunucu işlemi sürdürüyor olabilir; biraz sonra yeniden deneyin.',
    'tur2.auth.lockMinutes': 'Hesabınız kilitli; {n} dakika sonra yeniden deneyin.',
    'tur2.imp.note': 'Değişiklik notu',
    'tur2.imp.noteBlocked':
      '{n} satır değişiklik notu olmadan güncellenemez (proje politikası). Bir not yazın; önizleme yenilenince bu satırlar seçilebilir.',
    'tur2.imp.commitTimeout':
      'Sunucu yanıtı beklenirken süre doldu; içe aktarma sunucuda hâlâ sürüyor olabilir. Yeniden denemeden önce gereksinim listesini yenileyip satırların eklenip eklenmediğini denetleyin; aksi halde kodsuz satırlar iki kez oluşabilir.',
    'tur2.dmap.stepGone':
      'Yapılamadı: «{what}» adımının hedefi artık yok (silinmiş olabilir); adım geçmişten çıkarıldı.',
    'tur2.list.truncated': 'Liste {limit} satırda kesildi; sayılar eksik olabilir ({lists}).',
    'tur2.list.requirements': 'gereksinimler',
    'tur2.list.testCases': 'test senaryoları',
    'tur2.list.links': 'bağlantılar',
    'tur2.conflict.reloadHint':
      'Güncel tanımı yükleyip yeniden düzenleyebilirsiniz; kaydedilmemiş düzenlemeleriniz kaybolur.',
    'tur2.conflict.reload': 'Güncel sürümü yükle',
    'tur2.conflict.reloaded': 'Güncel sürüm yüklendi; düzenlemenizi yeniden yapıp kaydedin.',
    'tur2.conflict.draftKept':
      'Ayarlar bu arada başka biri tarafından değiştirildi. Düzenlemeleriniz korundu; güncel sürümle yeniden kaydedebilirsiniz (kaydetmek diğer değişikliğin üzerine yazar).',
    'tur2.timp.reqifPartial':
      'ReqIF kısmen içe aktarıldı ({parts}). Atlanan ve reddedilen kayıtlar aşağıda listelenmiştir.',
    'tur2.timp.partLocked': '{n} kilitli kayıt atlandı',
    'tur2.timp.partRejected': '{n} kayıt reddedildi',
    'tur2.timp.rejected': 'Reddedilen kayıtlar ({n}):',
    'tur2.timp.locked': 'Kilitli (onaylı) olduğu için atlanan kayıtlar ({n}):',
    'tur2.timp.row': 'satır {n}',
    'tur2.comp.skipped':
      '{n} gereksinimin bağlantısı değiştirilemedi; diğerleri kaydedildi. Nedenleri aşağıdadır:',
    'tur2.email.currentPassword': 'Mevcut parolanız',
    'tur2.email.pwHint':
      'E-posta adresini değiştirmek için mevcut parolanızı girin; parola sıfırlama bağlantıları bu adrese gönderilir.',
    'tur2.email.pwRequired': 'E-posta adresini değiştirmek için mevcut parolanızı girin.',
    'tur2.email.pwInvalid': 'Mevcut parola yanlış.',
    'p7.blocked.CHANGE_NOTE_REQUIRED': 'değişiklik notu gerekli',
    'p7.blocked.CHANGE_NOTE_REQUIRED.hint':
      'Proje politikası bu değişiklik için not istiyor; "Değişiklik notu" alanını doldurun.',
  },
  en: {
    'tur2.reimp.missingRules':
      'The new items were added to the document, but these item link rules are missing: {list}. The project manager must allow the rule before these items can be linked.',
    'tur2.err.TIMEOUT':
      'The request timed out. The server may still be processing it; try again shortly.',
    'tur2.auth.lockMinutes': 'Your account is locked; try again in {n} minutes.',
    'tur2.imp.note': 'Change note',
    'tur2.imp.noteBlocked':
      '{n} rows cannot be updated without a change note (project policy). Write a note; once the preview refreshes these rows can be selected.',
    'tur2.imp.commitTimeout':
      'The wait for the server timed out; the import may still be running on the server. Before retrying, refresh the requirement list and check whether the rows were added; otherwise rows without a code may be created twice.',
    'tur2.dmap.stepGone':
      'Could not be done: the target of the «{what}» step no longer exists (it may have been deleted); the step was removed from the history.',
    'tur2.list.truncated': 'The list was cut at {limit} rows; counts may be incomplete ({lists}).',
    'tur2.list.requirements': 'requirements',
    'tur2.list.testCases': 'test cases',
    'tur2.list.links': 'links',
    'tur2.conflict.reloadHint':
      'You can load the current definition and edit it again; your unsaved edits will be lost.',
    'tur2.conflict.reload': 'Load current version',
    'tur2.conflict.reloaded': 'The current version was loaded; make your edit again and save.',
    'tur2.conflict.draftKept':
      'Someone else changed the settings in the meantime. Your edits were kept; you can save again against the current version (saving overwrites the other change).',
    'tur2.timp.reqifPartial':
      'ReqIF partially imported ({parts}). Skipped and rejected records are listed below.',
    'tur2.timp.partLocked': '{n} locked records skipped',
    'tur2.timp.partRejected': '{n} records rejected',
    'tur2.timp.rejected': 'Rejected records ({n}):',
    'tur2.timp.locked': 'Records skipped because they are locked (approved) ({n}):',
    'tur2.timp.row': 'row {n}',
    'tur2.comp.skipped':
      'The link of {n} requirements could not be changed; the others were saved. Reasons:',
    'tur2.email.currentPassword': 'Your current password',
    'tur2.email.pwHint':
      'Enter your current password to change the e-mail address; password reset links are sent to this address.',
    'tur2.email.pwRequired': 'Enter your current password to change the e-mail address.',
    'tur2.email.pwInvalid': 'The current password is incorrect.',
    'p7.blocked.CHANGE_NOTE_REQUIRED': 'change note required',
    'p7.blocked.CHANGE_NOTE_REQUIRED.hint':
      'The project policy requires a note for this change; fill in the "Change note" field.',
  },
}
