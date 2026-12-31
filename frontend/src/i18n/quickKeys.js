// ============================================================================
//  quickKeys.js — Aşama 2b-1 "Hızlı kazanımlar" metinleri: Hesabım sayfası, Proje ayarları,
//  rozet grupları, değişiklik notu, hızlı yeni gereksinim, izinli hedef süzgeci açıklamaları.
//  translations.js sonunda STRINGS'e birleştirilir; TR/EN eşitliği testle korunur.
//  Terimler: "Karşılama", "Doğrulama", "Terim Kullanımı", "Gizlilik derecesi", "Baseline".
// ============================================================================
export const QUICK_STRINGS = {
  tr: {
    // --- Hesabım ----------------------------------------------------------------------------
    'account.nav': 'Hesabım',
    'account.accessibility': 'Dil ve erişilebilirlik',
    'account.shortcuts': 'Kısayollar',
    'account.title': 'Hesabım',
    'account.sub': 'Parola, e-posta, bildirimler ve oturumlar',
    'account.profile.title': 'Profil',
    'account.profile.name': 'Ad',
    'account.profile.username': 'Kullanıcı adı',
    'account.profile.role': 'Roller',
    'account.profile.clearance': 'Gizlilik derecesi',
    'account.profile.provider': 'Hesap türü',
    'account.profile.version': 'Uygulama sürümü',
    'account.provider.local': 'Yerel hesap',
    'account.provider.ldap': 'Kurumsal dizin hesabı',
    'account.pw.title': 'Parola',
    'account.pw.intro':
      'Parolanızı değiştirdiğinizde diğer cihazlardaki oturumlarınız kapanır; bu cihazdaki oturumunuz açık kalır.',
    'account.pw.directory':
      'Bu hesap kurumsal dizinden yönetilir. Parolanızı dizin yöneticiniz üzerinden değiştirin.',
    'account.pw.submit': 'Parolayı değiştir',
    'account.pw.saved': 'Parolanız değiştirildi. Diğer cihazlardaki oturumlar kapatıldı.',
    'account.email.title': 'E-posta',
    'account.email.intro':
      'Bildirim e-postaları bu adrese gider. Boş bırakırsanız e-posta gönderilmez.',
    'account.email.label': 'E-posta adresi',
    'account.email.save': 'E-postayı kaydet',
    'account.email.saved': 'E-posta adresiniz kaydedildi.',
    'account.email.mailOff':
      'Sunucuda e-posta gönderimi henüz yapılandırılmamış; adres kaydedilir ama şimdilik e-posta gitmez.',
    'account.notif.title': 'Bildirim tercihleri',
    'account.notif.intro': 'Hangi olayların uygulama içinde ve e-postayla bildirileceğini seçin.',
    'account.notif.open': 'Bildirim tercihlerini aç',
    'account.sessions.title': 'Oturumlar',
    'account.sessions.intro':
      'Bu cihazda oturumunuz açık. Kaybettiğiniz ya da paylaştığınız bir cihazdan çıkmak için tüm cihazlardaki oturumları kapatabilirsiniz.',
    'account.sessions.all': 'Tüm cihazlardan çıkış yap',
    'account.roles.title': 'Projelerdeki rollerim',
    'account.roles.empty': 'Henüz bir projeye üye değilsiniz.',
    'account.roles.project': 'Proje',
    'account.roles.role': 'Rol',
    'account.roles.open': 'Aç',

    // --- Proje ayarları (günlük tablolardan taşınan yönetici eylemleri) ---------------------
    'settings.nav': 'Proje Ayarları',
    'settings.title': 'Proje ayarları',
    'settings.sub':
      'Üyeler, onay politikası, doküman türleri, öznitelikler, menü ve tutarlılık ayarları tek yerde.',
    'settings.menu.title': 'Sol menü düzeni',
    'settings.menu.desc': 'Gruplar, özel sayfalar ve süzgeçli menü girdileri.',
    'settings.attrs.title': 'Öznitelikler',
    'settings.attrs.desc': 'Öncelik, DAL ve projeye özel alanlar.',
    'settings.fields.title': 'Konu alanları',
    'settings.fields.desc': 'Gereksinimlerin konu alanı seçenekleri.',
    'settings.docTypes.title': 'Doküman türleri',
    'settings.docTypes.desc': 'Doküman türleri ve proje profili.',
    'settings.docTypes.open': 'Doküman türlerini aç',
    'settings.none': 'Bu sayfada yetkiniz olan bir ayar yok.',

    // --- Rozet grupları (Y-5) ---------------------------------------------------------------
    'badge.group.lifecycle': 'Durum',
    'badge.group.verification': 'Doğrulama · iz',
    'badge.group.approval': 'Onay',
    'badge.group.lifecycle.hint':
      'Kaydın yaşam döngüsü durumu (projede tanımlı akış): geçişlerle değişir; onay oyu ve doğrulama sonucundan ayrıdır.',
    'badge.group.approval.hint':
      'Oy birliğiyle onay durumu: Taslak, Onaylandı, Reddedildi ve onay kilidi.',
    'badge.group.verification.hint':
      'Doğrulama sonucu ile iz işaretleri: bağlı testlerden türetilen durum, gözden geçirme gerekli, şüpheli bağlantı.',

    // --- Değişiklik notu (O-4) --------------------------------------------------------------
    'note.label': 'Değişiklik notu (isteğe bağlı)',
    'note.placeholder': 'Neyi neden değiştirdiniz? Geçmişte ve değişiklik geçmişinde görünür.',
    'note.add': 'Değişiklik notu ekle',
    'note.history': 'Not',
    'note.tooLong': 'Not en fazla {n} karakter olabilir.',

    // --- Hızlı yeni gereksinim (3.5.7 + O-3) ------------------------------------------------
    'qa.label': 'Hızlı yeni gereksinim',
    'qa.placeholder': 'Gereksinim metnini yazıp Enter’a basın',
    'qa.type': 'Tür',
    'qa.hint': 'Enter ekler ve sıradakine geçer · Esc kutuyu temizler',
    'qa.added': '{code} eklendi',
    'qa.add': 'Ekle',
    'qa.noTypes': 'Bu dokümana gereksinim ekleme yetkiniz yok.',
    'qa.table.noParent': 'Üst gereksinimi sonra “Taşı” ile seçebilirsiniz.',
    'spec.insert.addAnother': 'Ekle ve yenisini ekle',

    // --- Hedef kuralları (Y-4) --------------------------------------------------------------
    'rule.why': 'Neden bazı hedefler yok?',
    'rule.satisfiesUp':
      '{type} yalnız şu türleri karşılayabilir (üst gereksinim): {allowed}. Diğer türler bu yüzden seçilemez.',
    'rule.satisfiesDown':
      '{type} yalnız şu türlerle karşılanabilir (alt gereksinim): {allowed}. Diğer türler bu yüzden seçilemez.',
    'rule.verifies':
      '{type} yalnız şu türleri doğrulayabilir: {allowed}. Diğer türler bu yüzden seçilemez.',
    'rule.verifiedBy':
      '{type} yalnız şu test türleriyle doğrulanabilir: {allowed}. Diğer türler bu yüzden seçilemez.',
    'rule.assignedTo': 'Bir sözlük terimi tüm gereksinim türlerine atanabilir.',
    'rule.parent':
      '{type} ağaçta yalnız {parent} türündeki bir gereksinimin altına konabilir. Diğer türler bu yüzden seçilemez.',
    'rule.parentRoot': '{type} kök türdür. Üst gereksinim seçilmez.',
    'rule.otherTypes': '{n} gereksinim başka türde olduğu için listelenmiyor.',
    'rule.unavailableGroup': 'Seçilemez',
    'rule.reason.linked': 'zaten bağlı',
    'rule.reason.self': 'kendisi',
    'rule.reason.descendant': 'alt öğesi — döngü oluşur',
    'rule.reason.locked': 'onaylı ve kilitli — yalnız Proje Yürütücüsü altına ekleyebilir',
    'rule.reason.type': 'bu bağlantı için tür kuralı izin vermiyor',
    'rule.typeUnavailable': '{type} — izin verilmiyor',
  },
  en: {
    'account.nav': 'My Account',
    'account.accessibility': 'Language and accessibility',
    'account.shortcuts': 'Shortcuts',
    'account.title': 'My account',
    'account.sub': 'Password, e-mail, notifications and sessions',
    'account.profile.title': 'Profile',
    'account.profile.name': 'Name',
    'account.profile.username': 'Username',
    'account.profile.role': 'Roles',
    'account.profile.clearance': 'Clearance level',
    'account.profile.provider': 'Account type',
    'account.profile.version': 'Application version',
    'account.provider.local': 'Local account',
    'account.provider.ldap': 'Directory account',
    'account.pw.title': 'Password',
    'account.pw.intro':
      'When you change your password, sessions on other devices are signed out; this device stays signed in.',
    'account.pw.directory':
      'This account is managed by the corporate directory. Change your password through your directory administrator.',
    'account.pw.submit': 'Change password',
    'account.pw.saved': 'Your password was changed. Sessions on other devices were signed out.',
    'account.email.title': 'E-mail',
    'account.email.intro':
      'Notification e-mails are sent to this address. Leave it empty to receive no e-mail.',
    'account.email.label': 'E-mail address',
    'account.email.save': 'Save e-mail',
    'account.email.saved': 'Your e-mail address was saved.',
    'account.email.mailOff':
      'E-mail delivery is not configured on the server yet; the address is stored but no e-mail is sent for now.',
    'account.notif.title': 'Notification preferences',
    'account.notif.intro': 'Choose which events notify you in the app and by e-mail.',
    'account.notif.open': 'Open notification preferences',
    'account.sessions.title': 'Sessions',
    'account.sessions.intro':
      'You are signed in on this device. If you lost or shared a device, sign out everywhere.',
    'account.sessions.all': 'Sign out of all devices',
    'account.roles.title': 'My roles in projects',
    'account.roles.empty': 'You are not a member of any project yet.',
    'account.roles.project': 'Project',
    'account.roles.role': 'Role',
    'account.roles.open': 'Open',

    'settings.nav': 'Project Settings',
    'settings.title': 'Project settings',
    'settings.sub':
      'Members, approval policy, document types, attributes, menu and consistency settings in one place.',
    'settings.menu.title': 'Left menu layout',
    'settings.menu.desc': 'Groups, custom pages and filtered menu entries.',
    'settings.attrs.title': 'Attributes',
    'settings.attrs.desc': 'Priority, DAL and project-specific fields.',
    'settings.fields.title': 'Subject fields',
    'settings.fields.desc': 'Subject field options of requirements.',
    'settings.docTypes.title': 'Document types',
    'settings.docTypes.desc': 'Document types and the project profile.',
    'settings.docTypes.open': 'Open document types',
    'settings.none': 'There is no setting on this page that you may change.',

    'badge.group.lifecycle': 'Status',
    'badge.group.verification': 'Verification · trace',
    'badge.group.approval': 'Approval',
    'badge.group.lifecycle.hint':
      'Lifecycle state of the record (the flow defined in the project): changes through transitions; separate from the approval vote and the verification result.',
    'badge.group.approval.hint':
      'Consensus approval state: Draft, Approved, Rejected and the approval lock.',
    'badge.group.verification.hint':
      'Verification result and trace markers: state derived from linked tests, review needed, suspect link.',

    'note.label': 'Change note (optional)',
    'note.placeholder': 'What did you change and why? Shown in the history and the change log.',
    'note.add': 'Add a change note',
    'note.history': 'Note',
    'note.tooLong': 'The note can be at most {n} characters.',

    'qa.label': 'Quick new requirement',
    'qa.placeholder': 'Type the requirement text and press Enter',
    'qa.type': 'Type',
    'qa.hint': 'Enter adds and moves on to the next one · Esc clears the box',
    'qa.added': '{code} added',
    'qa.add': 'Add',
    'qa.noTypes': 'You may not add requirements to this document.',
    'qa.table.noParent': 'You can pick the parent requirement later with “Move”.',
    'spec.insert.addAnother': 'Add and add another',

    'rule.why': 'Why are some targets missing?',
    'rule.satisfiesUp':
      '{type} can only satisfy: {allowed} (parent requirement). Other types cannot be selected for this reason.',
    'rule.satisfiesDown':
      '{type} can only be satisfied by: {allowed} (child requirement). Other types cannot be selected for this reason.',
    'rule.verifies':
      '{type} can only verify: {allowed}. Other types cannot be selected for this reason.',
    'rule.verifiedBy':
      '{type} can only be verified by these test types: {allowed}. Other types cannot be selected for this reason.',
    'rule.assignedTo': 'A glossary term can be assigned to all requirement types.',
    'rule.parent':
      '{type} can only be placed under a requirement of type {parent}. Other types cannot be selected for this reason.',
    'rule.parentRoot': '{type} is a root type. No parent requirement is selected.',
    'rule.otherTypes': '{n} requirements are not listed because they are of another type.',
    'rule.unavailableGroup': 'Not selectable',
    'rule.reason.linked': 'already linked',
    'rule.reason.self': 'itself',
    'rule.reason.descendant': 'its own descendant — would create a cycle',
    'rule.reason.locked': 'approved and locked — only the project manager can add children',
    'rule.reason.type': 'the type rule does not allow this link',
    'rule.typeUnavailable': '{type} — not allowed',
  },
}
