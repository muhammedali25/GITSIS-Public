export function personalSections(t) {
  return [
    [
      'appearance',
      t('account.appearance.title'),
      'tema arka plan desen açık koyu sistem renk bulanıklık köşe kırılması cam saydamlığı kenar keskinliği modern klasik eksen animasyon yazı boyutu yoğunluk okuma theme background glass font size density',
    ],
    ['profile', t('account.nav'), 'ad kullanıcı adı profil hesap sürüm profile version'],
    [
      'accessibility',
      t('account.accessibility'),
      'dil Türkçe İngilizce hareket erişilebilirlik language motion accessibility',
    ],
    ['shortcuts', t('account.shortcuts'), 'klavye tuş kısayol keyboard shortcuts'],
  ]
}

export function accountDetails(t) {
  return [
    ['email', t('account.email.title'), 'e posta bildirimler mail'],
    ['notifications', t('account.notif.title'), 'bildirim tercihi alerts'],
    ['password', t('account.pw.title'), 'parola şifre'],
    ['sessions', t('account.sessions.title'), 'oturum çıkış logout'],
    ['roles', t('account.roles.title'), 'roller proje projects'],
  ]
}
