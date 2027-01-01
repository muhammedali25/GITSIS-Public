export function personalSections(t) {
  return [
    [
      'appearance',
      t('account.appearance.title'),
      'tema arka plan desen açık koyu sistem renk bulanıklık köşe kırılması cam saydamlığı kenar keskinliği modern klasik eksen animasyon theme background glass',
    ],
    ['profile', t('account.nav'), 'ad kullanıcı adı profil hesap sürüm profile version'],
    [
      'accessibility',
      t('account.accessibility'),
      'dil Türkçe İngilizce hareket erişilebilirlik yazı boyutu yoğunluk okuma language motion accessibility reading font size density',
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
