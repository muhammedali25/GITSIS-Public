// Bildirim e-postası değişimi (ikinci tur A2-1): yerel hesapta kayıtlı adresten farklı bir adres
// kaydedilirken sunucu mevcut parolayı ister (PUT /api/me/notification-preferences { currentPassword }).
// Parola sıfırlama bağlantıları bu adrese gittiği için çalınmış bir oturum adresi parolasız değiştiremez.

/** Dizin (LDAP) hesabında parola sorulmaz; sağlayıcı bilinmiyorsa yerel sayılır (sunucu karar verir). */
export const isLocalAccount = (user) => !user?.authProvider || user.authProvider === 'local'

/** Adres kayıtlı olandan farklıysa (boşaltmak da değişikliktir). */
export const emailChanged = (email, saved) =>
  String(email || '').trim() !== String(saved || '').trim()

/** Sunucu hatası -> ileti: bilinen kodlar çevrilir, diğerlerinde sunucunun iletisi gösterilir. */
export function emailSaveError(err, t) {
  if (err?.code === 'INVALID_EMAIL') return t('review.prefs.invalidEmail')
  if (err?.code === 'CURRENT_PASSWORD_REQUIRED') return t('tur2.email.pwRequired')
  if (err?.code === 'CURRENT_PASSWORD_INVALID') return t('tur2.email.pwInvalid')
  return err?.message || t('form.saveError')
}
