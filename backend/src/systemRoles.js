// ============================================================================
//  systemRoles.js  —  Issue #101: Sistem-geneli sabit roller + varsayilanlar.
//  User.role (serbest metin) icin SISTEM seviyesinde tanimli cekirdek roller.
//  `permissions` semasi: frontend/utils/permissions.js (12 kademeli izin).
//  isSystem=true olanlar silinemez (yalnizca pasiflestirilebilir).
// ============================================================================
import { PM_ROLE } from './constants.js';

const ALL_COMPONENTS = ['req-user', 'req-system', 'req-subsystem', 'test-acceptance', 'test-system', 'test-subsystem'];
export const TEST_COMPONENTS = ['test-acceptance', 'test-system', 'test-subsystem'];

// Toggle izinler (bilesen kapsami yok).
const T = (enabled) => ({ enabled });

// Bilesen-kapsamli izinler.
const C = (components) => ({ enabled: true, components });

// --- Varsayilan izin kumeleri ------------------------------------------------
//  PM: her sey acik. System Engineer: teknik matrisin tamami. Developer:
//  yalnizca okuma/yazma (silme/onay/yonetim yok). Admin: konsol-only hesap
//  (roleKey='admin' gecisi), proje ekranlarina girmez.
const ALL_PERMS = {
  read: C(ALL_COMPONENTS),
  write: C(ALL_COMPONENTS),
  add_requirement: C(['req-user', 'req-system', 'req-subsystem']),
  add_test: C(['test-acceptance', 'test-system', 'test-subsystem']),
  delete: C(ALL_COMPONENTS),
  link_satisfies: C(['req-system', 'req-subsystem']),
  link_verifies: C(['test-acceptance', 'test-system', 'test-subsystem']),
  link_assigned: C(['req-user', 'req-system', 'req-subsystem']),
  manage_roles: T(true),
  manage_projects: T(true),
  manage_fields: T(true),
  approve: C(ALL_COMPONENTS),
  // Faz 3: test kosumu kaydetme (dogrulama ekseni) ayri izindir.
  execute_test: C(TEST_COMPONENTS),
  // Faz 0 (Karar 4): SISTEM seviyesi yetenek — yeni proje acabilir. Proje
  // icinde anlami yoktur; yalniz User.roleKey (sistem rolu) uzerinden okunur.
  create_project: T(true),
  // Faz 1 (belge zinciri): belge kabi/tip/dugum yapisi, musteri belgesi madde
  // cikarma (ice alma), uyum matrisi duzenleme. Bilesensiz (toggle) izinler.
  manage_documents: T(true),
  ingest_document: T(true),
  edit_compliance: T(true),
  // Faz 2 (gozden gecirme): kampanya acma/yonetme ve kampanyaya katilma.
  manage_reviews: T(true),
  review: T(true),
  // 1b: projenin veri modeli (madde tipleri, bag tipleri, kurallar). Bilesensiz.
  manage_data_model: T(true),
  // Faz 3: degisiklik talebi analizi, karari, dogrulama ve kapanisi; "anlami
  // degistirmeyen duzeltme" isareti. Bilesensiz.
  manage_change_requests: T(true),
  // Adim 10 (IP-9.7): tehlike / risk kaydi, degerlendirme, onlem bagi. Bilesensiz.
  // Kalinti risk KABULU ayrica risk sinifinin `acceptanceRoles` proje rollerine bagli.
  manage_hazards: T(true),
  // V4 (sahip karari 5): belge Baseline'i alma ve imzaci atama. Bilesensiz. Proje lideri
  // her zaman yapabilir; bu anahtar Konfigurasyon Sorumlusu gibi lider OLMAYAN gorevlere
  // ayni yetkiyi verir. Baseline silme / belgeyi Baseline'dan geri yukleme lidere ozeldir.
  manage_baselines: T(true),
};

// Admin konsol-only hesaptir: proje acamaz (acsaydi kendi erisemeyecegi bir
// projenin lideri olurdu).
const ADMIN_PERMS = { ...ALL_PERMS, create_project: T(false) };

// 2.3: Yönetici — kurum geneli gözetim: üyesi olmadığı projeleri de görür ve DÜZENLER (kullanıcı
// kararı 07.12.2026). İzinler Proje Yöneticisi ile aynıdır; yalnız proje açamaz. Proje lideri
// sayılmaz: üye yönetimi, Baseline silme gibi lidere özel işler yine projenin liderindedir.
const OVERSIGHT_PERMS = { ...ALL_PERMS, create_project: T(false) };
// İlk (aynı gün) sürümün salt okunur açıklaması; bu açıklamayı taşıyan satır yeni izinlere geçirilir.
const OVERSIGHT_READONLY_DESCRIPTION =
  'Yönetici: üyesi olmasa da TÜM projeleri görür (salt okunur). Üye olduğu projede o projedeki rolü geçerlidir.';

const SE_PERMS = {
  read: C(ALL_COMPONENTS),
  write: C(ALL_COMPONENTS),
  add_requirement: C(['req-user', 'req-system', 'req-subsystem']),
  add_test: C(['test-acceptance', 'test-system', 'test-subsystem']),
  delete: C(ALL_COMPONENTS),
  link_satisfies: C(['req-system', 'req-subsystem']),
  link_verifies: C(['test-acceptance', 'test-system', 'test-subsystem']),
  link_assigned: C(['req-user', 'req-system', 'req-subsystem']),
  manage_roles: T(false),
  manage_projects: T(false),
  manage_fields: T(false),
  approve: C(ALL_COMPONENTS),
  execute_test: C(TEST_COMPONENTS),
  create_project: T(false),
  manage_documents: T(true),
  ingest_document: T(true),
  edit_compliance: T(true),
  manage_reviews: T(true),
  review: T(true),
};

const DEV_PERMS = {
  read: C(ALL_COMPONENTS),
  write: C(ALL_COMPONENTS),
  add_requirement: T(false),
  add_test: T(false),
  delete: T(false),
  link_satisfies: T(false),
  link_verifies: T(false),
  link_assigned: T(false),
  manage_roles: T(false),
  manage_projects: T(false),
  manage_fields: T(false),
  approve: T(false),
  // Gecis kurali ile tutarli: test bilesenlerinde write -> execute_test.
  execute_test: C(TEST_COMPONENTS),
  create_project: T(false),
  manage_documents: T(false),
  ingest_document: T(false),
  edit_compliance: T(false),
  manage_reviews: T(false),
  review: T(true),
};

// --- Faz 0: urun sahibinin dort gozden gecirme rolunden eksik iki sablon -----
//  (proje yurutucusu = pm, sistem muhendisi = system_engineer zaten vardi.)
//  Tasarim sorumlusu: alt sistem (yazilim/donanim) gereksinimlerinin sahibi;
//  sistem gereksinimlerini duzenleyebilir, tum kayitlari onaylayabilir.
const DESIGNER_PERMS = {
  read: C(ALL_COMPONENTS),
  write: C(['req-system', 'req-subsystem']),
  add_requirement: C(['req-subsystem']),
  add_test: T(false),
  delete: C(['req-subsystem']),
  link_satisfies: C(['req-subsystem']),
  link_verifies: T(false),
  link_assigned: C(['req-system', 'req-subsystem']),
  manage_roles: T(false),
  manage_projects: T(false),
  manage_fields: T(false),
  approve: C(ALL_COMPONENTS),
  execute_test: T(false),
  create_project: T(false),
  manage_documents: T(true),
  ingest_document: T(false),
  edit_compliance: T(false),
  manage_reviews: T(true),
  review: T(true),
};
//  Test sorumlusu: test tanimlari, Verifies baglari ve kosum kaydi; tum
//  kayitlari onaylayabilir (gozden gecirme rolu), gereksinim metnine yazamaz.
const TESTER_PERMS = {
  read: C(ALL_COMPONENTS),
  write: C(TEST_COMPONENTS),
  add_requirement: T(false),
  add_test: C(TEST_COMPONENTS),
  delete: C(TEST_COMPONENTS),
  link_satisfies: T(false),
  link_verifies: C(TEST_COMPONENTS),
  link_assigned: T(false),
  manage_roles: T(false),
  manage_projects: T(false),
  manage_fields: T(false),
  approve: C(ALL_COMPONENTS),
  execute_test: C(TEST_COMPONENTS),
  create_project: T(false),
  manage_documents: T(true),
  ingest_document: T(false),
  edit_compliance: T(false),
  manage_reviews: T(true),
  review: T(true),
  manage_data_model: T(false),
};

// --- V4 (sahip karari 5): gorevli listesi = varsayilan proje gorevleri -------------
//  On dort gorev; ilki ('pm') proje lideridir ve mevcut satirdir, on ucu yeni sablon.
//  Izin kumeleri mevcut sablonlardan turetilir (tam liste: her anahtar acikca yazilir,
//  acilistaki turetme gocleri bu satirlara dokunmaz).
const NO_PERMS = Object.fromEntries(Object.keys(ALL_PERMS).map((k) => [k, T(false)]));
const dutyPerms = (base, extra = {}) => ({ ...NO_PERMS, ...base, ...extra });

//  Proje Teknik Yurutucusu = sistem muhendisi + Baseline + degisiklik talebi yonetimi.
const TECH_LEAD_PERMS = dutyPerms(SE_PERMS, {
  manage_hazards: T(true),
  manage_change_requests: T(true),
  manage_baselines: T(true),
});
//  Konfigurasyon Sorumlusu: icerik yazmaz; belge yapisi / tipleri, Baseline, degisiklik talebi.
const CONFIG_MANAGER_PERMS = dutyPerms({
  read: C(ALL_COMPONENTS),
  manage_documents: T(true),
  manage_baselines: T(true),
  manage_change_requests: T(true),
  review: T(true),
});
//  Kalite Guvence Sorumlusu: okur, gozden gecirmeyi yonetir / katilir, onaylar; icerik yazmaz.
const QA_PERMS = dutyPerms({
  read: C(ALL_COMPONENTS),
  approve: C(ALL_COMPONENTS),
  manage_reviews: T(true),
  review: T(true),
});
//  Test sorumlulari = test sorumlusu sablonu.
const TEST_LEAD_PERMS = dutyPerms(TESTER_PERMS);
//  Tasarimcilar = tasarim sorumlusu sablonu (tehlike kaydi: gereksinim ekleyebilen rol kurali).
const DESIGN_PERMS = dutyPerms(DESIGNER_PERMS, { manage_hazards: T(true) });
//  Entegrasyon / ELD: tasarimci + test kosumu kaydi.
const INTEGRATION_PERMS = dutyPerms(DESIGNER_PERMS, { manage_hazards: T(true), execute_test: C(TEST_COMPONENTS) });

const duty = (key, name, description, permissions) => ({
  key,
  name,
  description,
  permissions,
  isSystem: true,
  templateOnly: true,
});
const DUTY_ROLE_DEFAULTS = [
  duty(
    'project_technical_lead',
    'Proje Teknik Yürütücüsü',
    'Gereksinimleri ve testleri yazar, bağlar ve onaylar. Doküman Baseline’ı alır, değişiklik taleplerini yönetir.',
    TECH_LEAD_PERMS,
  ),
  duty(
    'configuration_manager',
    'Konfigürasyon Sorumlusu',
    'Doküman yapısını ve tiplerini, Baseline’ı ve değişiklik taleplerini yönetir. Madde içeriğine yazmaz.',
    CONFIG_MANAGER_PERMS,
  ),
  duty(
    'quality_assurance_lead',
    'Kalite Güvence Sorumlusu',
    'Bütün kayıtları okur, gözden geçirmeyi yönetir ve onaylar. Madde içeriğine yazmaz.',
    QA_PERMS,
  ),
  duty(
    'system_test_lead',
    'Sistem Test Sorumlusu',
    'Sistem seviyesi test tanımlarını, doğrulama bağlarını ve koşum kayıtlarını yönetir. Gözden geçirir ve onaylar.',
    TEST_LEAD_PERMS,
  ),
  duty(
    'design_test_lead',
    'Tasarım Test Sorumlusu',
    'Tasarım (alt sistem) testlerini, doğrulama bağlarını ve koşum kayıtlarını yönetir. Gözden geçirir ve onaylar.',
    TEST_LEAD_PERMS,
  ),
  duty(
    'hardware_designer',
    'Donanım Tasarımcısı',
    'Donanım alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    DESIGN_PERMS,
  ),
  duty(
    'embedded_software_designer',
    'Gömülü Yazılım Tasarımcısı',
    'Gömülü yazılım alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    DESIGN_PERMS,
  ),
  duty(
    'desktop_software_designer',
    'Masaüstü Yazılım Tasarımcısı',
    'Masaüstü yazılım alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    DESIGN_PERMS,
  ),
  duty(
    'rf_designer',
    'RF Tasarımcısı',
    'RF alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    DESIGN_PERMS,
  ),
  duty(
    'digital_designer',
    'Sayısal Tasarımcısı',
    'Sayısal tasarım alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    DESIGN_PERMS,
  ),
  duty(
    'mechanical_designer',
    'Mekanik Tasarımcısı',
    'Mekanik alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    DESIGN_PERMS,
  ),
  duty(
    'platform_integration_lead',
    'Platform Entegrasyon Sorumlusu',
    'Platform entegrasyonundan sorumludur. Alt sistem gereksinimlerini yazar ve test koşumu kaydeder.',
    INTEGRATION_PERMS,
  ),
  duty(
    'eld_lead',
    'ELD Sorumlusu',
    'Entegre lojistik destekten sorumludur. Alt sistem gereksinimlerini yazar ve test koşumu kaydeder.',
    INTEGRATION_PERMS,
  ),
];

// --- Tek rol modeli: Algoritma tasarimcisi, Okuyucu ve organizasyon rolleri ----------
//  Izinler dutyPerms ile TAM yazilir: acilistaki izin tamamlamasi bu satirlara yetki eklemez.
//  Izleyen: eklendigi projeyi okur, yorum yazar, kendisine gelen onayi verir (uyeliksiz erisimi yoktur).
const OVERSEER_PERMS = dutyPerms({ read: C(ALL_COMPONENTS), approve: C(ALL_COMPONENTS), review: T(true) });
const READER_PERMS = dutyPerms({ read: C(ALL_COMPONENTS) });
const OVERSEER_DESCRIPTION = 'Eklendiği projeyi okur, yorum yazar ve kendisine gelen onayı verir. İçeriği değiştirmez.';
const overseer = ([key, name]) => duty(key, name, OVERSEER_DESCRIPTION, OVERSEER_PERMS);
const TEAM_LEAD_DEFAULTS = [
  ['systems_team_lead', 'Sistem Tasarım Takım Lideri'],
  ['simulation_team_lead', 'Simülasyon Takım Lideri'],
  ['hardware_team_lead', 'Donanım Tasarım Takım Lideri'],
  ['embedded_software_team_lead', 'Gömülü Yazılım Takım Lideri'],
  ['ui_software_team_lead', 'Kullanıcı Arayüz Yazılım Takım Lideri'],
  ['mechanical_team_lead', 'Mekanik Tasarım Takım Lideri'],
  ['digital_team_lead', 'Sayısal Tasarım Takım Lideri'],
  ['algorithm_team_lead', 'Algoritma Takım Lideri'],
  ['platform_integration_team_lead', 'Platform Entegrasyon Takım Lideri'],
  ['system_test_team_lead', 'Sistem Test Takım Lideri'],
  ['design_test_team_lead', 'Tasarım Test Takım Lideri'],
  ['quality_team_lead', 'Kalite Yönetimi Takım Lideri'],
  ['production_team_lead', 'Üretim Takım Lideri'],
].map(overseer);
const MANAGER_DEFAULTS = [
  ['systems_engineering_manager', 'Sistem Mühendisliği Müdürü'],
  ['program_manager', 'Program Yönetim Müdürü'],
  ['portfolio_manager', 'Proje Portföy Müdürü'],
  ['rf_design_manager', 'RF Tasarım Müdürü'],
].map(overseer);
const DIRECTOR_DEFAULTS = [
  ['engineering_director', 'Mühendislik Direktörü'],
  ['program_director', 'Program Yönetimi Direktörü'],
  ['system_test_director', 'Sistem ve Test Mühendisliği Direktörü'],
  ['production_logistics_director', 'Üretim ve Lojistik Destek Direktörü'],
].map(overseer);
const ADDED_ROLE_DEFAULTS = [
  duty(
    'algorithm_designer',
    'Algoritma Tasarımcısı',
    'Algoritma alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    DESIGN_PERMS,
  ),
  duty('reader', 'Okuyucu', 'Dokümanları okur. İçeriği değiştirmez, onay vermez.', READER_PERMS),
  ...TEAM_LEAD_DEFAULTS,
  ...MANAGER_DEFAULTS,
  ...DIRECTOR_DEFAULTS,
];

const ROLE_GROUPS = Object.freeze({
  project: [
    'pm',
    'project_technical_lead',
    'system_engineer',
    'configuration_manager',
    'quality_assurance_lead',
    'system_test_lead',
    'design_test_lead',
    'hardware_designer',
    'embedded_software_designer',
    'desktop_software_designer',
    'rf_designer',
    'digital_designer',
    'mechanical_designer',
    'algorithm_designer',
    'platform_integration_lead',
    'eld_lead',
    'reader',
  ],
  team: TEAM_LEAD_DEFAULTS.map((d) => d.key),
  manager: MANAGER_DEFAULTS.map((d) => d.key),
  director: DIRECTOR_DEFAULTS.map((d) => d.key),
  system: ['yonetici', 'admin'],
});
/** Rol listesinin sirasi (GET /api/roles, yonetim listesi, birincil rol secimi). */
export const ROLE_ORDER = Object.freeze(Object.values(ROLE_GROUPS).flat());
/** Eski roller: tasiyanda calisir, tasimayan kisiye verilmez. */
export const LEGACY_ROLE_KEYS = Object.freeze(['developer', 'designer', 'test_engineer']);
const GROUP_OF = new Map(Object.entries(ROLE_GROUPS).flatMap(([group, keys]) => keys.map((key) => [key, group])));

/** 'project' | 'team' | 'manager' | 'director' | 'system'; eski ve ozel rolde null. */
export const roleGroupOf = (role) => (role?.isSystem ? (GROUP_OF.get(role.key) ?? null) : null);
export const isLegacyRole = (role) => Boolean(role?.isSystem) && LEGACY_ROLE_KEYS.includes(role.key);
const orderOf = (key) => (ROLE_ORDER.includes(key) ? ROLE_ORDER.indexOf(key) : ROLE_ORDER.length);
/** Anahtar sirasi: ROLE_ORDER, sonra anahtar. */
export const compareRoleKeys = (a, b) => orderOf(a) - orderOf(b) || (a < b ? -1 : a > b ? 1 : 0);
/** Satir sirasi: hazir roller, yoneticinin actiklari (ada gore), en sonda eski roller. */
export function sortRoles(rows) {
  const rank = (r) => (isLegacyRole(r) ? 2 : roleGroupOf(r) ? 0 : 1);
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) || (rank(a) === 1 ? a.name.localeCompare(b.name, 'tr') : 0) || compareRoleKeys(a.key, b.key),
  );
}

/** Proje gorevi olarak GOSTERILEN ad (rol satirinin adi degismez: 'pm' sistem rolu olarak "Proje Yöneticisi"dir). */
export const PROJECT_DUTY_NAMES = Object.freeze({ pm: 'Proje Yürütücüsü' });
/** Gorevli listesi, sahip kararindaki sirayla (rol secicide once bunlar gelir). */
export const PROJECT_DUTY_KEYS = Object.freeze(['pm', ...DUTY_ROLE_DEFAULTS.map((d) => d.key)]);

// --- Sabit cekirdek roller ---------------------------------------------------
//  key: benzersiz, User.roleKey ile eslesir. name: display adi (eski serbest
//  metin degerleriyle uyumlu: 'Proje Yoneticisi' PM_ROLE ile ayni).
export const SYSTEM_ROLE_DEFAULTS = [
  {
    key: 'pm',
    name: 'Proje Yöneticisi',
    description: 'Projeyi yönetir, üyeleri ve rollerini atar, bütün kayıtları onaylar.',
    permissions: ALL_PERMS,
    isSystem: true,
  },
  {
    key: 'system_engineer',
    name: 'System Engineer',
    description: 'Gereksinimleri ve testleri yazar, bağlar ve onaylar.',
    permissions: SE_PERMS,
    isSystem: true,
  },
  {
    key: 'developer',
    name: 'Developer',
    description: 'Kayıtları okur ve düzenler. Ekleme, silme, bağlama ve onay yetkisi yoktur.',
    permissions: DEV_PERMS,
    isSystem: true,
  },
  {
    key: 'admin',
    name: 'Admin',
    description: 'Kullanıcı, rol ve dizin ayarlarını yönetir. Proje verisine erişemez.',
    permissions: ADMIN_PERMS,
    isSystem: true,
  },
  {
    key: 'yonetici',
    name: 'Yönetici',
    description:
      'Yönetici: üyesi olmasa da TÜM projeleri görür ve düzenler. Proje açamaz, proje lideri sayılmaz; üye olduğu projede o projedeki rolü geçerlidir.',
    permissions: OVERSIGHT_PERMS,
    isSystem: true,
  },
  // Faz 0: yalniz YOKSA olusturulur (templateOnly). Ayni anahtarla admin'in
  // olusturdugu/ozellestirdigi bir rol varsa HIC dokunulmaz.
  {
    key: 'designer',
    name: 'Tasarım Sorumlusu',
    description: 'Alt sistem (yazılım, donanım) gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    permissions: DESIGNER_PERMS,
    isSystem: true,
    templateOnly: true,
  },
  {
    key: 'test_engineer',
    name: 'Test Sorumlusu',
    description: 'Test tanımlarını, doğrulama bağlarını ve koşum kayıtlarını yönetir. Gözden geçirir ve onaylar.',
    permissions: TESTER_PERMS,
    isSystem: true,
    templateOnly: true,
  },
  ...DUTY_ROLE_DEFAULTS,
  ...ADDED_ROLE_DEFAULTS,
];

/** 3.6.1 ve öncesinin hazır açıklamaları (aynen). Kayıtta duran metin bunlardan biriyse yenisiyle değiştirilir. */
export const OLD_DESCRIPTIONS = Object.freeze({
  pm: 'Proje lideri / yurutucusu: projeyi yonetir, uyeleri ve rollerini atar, tum kayitlari onaylar.',
  system_engineer: 'Sistem muhendisi: gereksinim ve testleri yazar, baglar ve onaylar.',
  developer: 'Gelistirici: kayitlari okur ve duzenler; ekleme, silme, bag ve onay yetkisi yok.',
  admin: 'Sistem yoneticisi (konsol): kullanici, rol ve dizin ayarlari; proje verisine erisemez.',
  designer: 'Tasarim sorumlusu: alt sistem (yazilim/donanim) gereksinimlerinin sahibi; gozden gecirir ve onaylar.',
  test_engineer: 'Test sorumlusu: test tanimlari, Verifies baglari ve kosum kaydi; gozden gecirir ve onaylar.',
  project_technical_lead:
    "Sistem muhendisi: gereksinim ve testleri yazar, baglar, onaylar; belge Baseline'i alir, degisiklik taleplerini yonetir.",
  configuration_manager: 'Belge yapisi ve tipleri, Baseline ve degisiklik talepleri; madde icerigine yazmaz.',
  quality_assurance_lead: 'Tum kayitlari okur, gozden gecirmeyi yonetir ve onaylar; madde icerigine yazmaz.',
  system_test_lead: 'Sistem seviyesi test tanimlari, dogrulama baglari ve kosum kaydi; gozden gecirir ve onaylar.',
  design_test_lead: 'Tasarim (alt sistem) testleri, dogrulama baglari ve kosum kaydi; gozden gecirir ve onaylar.',
  hardware_designer: 'Donanim alt sistem gereksinimlerinin sahibi; gozden gecirir ve onaylar.',
  embedded_software_designer: 'Gomulu yazilim alt sistem gereksinimlerinin sahibi; gozden gecirir ve onaylar.',
  desktop_software_designer: 'Masaustu yazilim alt sistem gereksinimlerinin sahibi; gozden gecirir ve onaylar.',
  rf_designer: 'RF alt sistem gereksinimlerinin sahibi; gozden gecirir ve onaylar.',
  digital_designer: 'Sayisal tasarim alt sistem gereksinimlerinin sahibi; gozden gecirir ve onaylar.',
  mechanical_designer: 'Mekanik alt sistem gereksinimlerinin sahibi; gozden gecirir ve onaylar.',
  platform_integration_lead: 'Platform entegrasyonu: alt sistem gereksinimlerini yazar ve test kosumu kaydeder.',
  eld_lead: 'Entegre lojistik destek: alt sistem gereksinimlerini yazar ve test kosumu kaydeder.',
});

const DEFAULT_NAMES = new Map(SYSTEM_ROLE_DEFAULTS.map((d) => [d.key, d.name]));
const DEFAULT_DESCRIPTIONS = new Map(SYSTEM_ROLE_DEFAULTS.map((d) => [d.key, d.description]));
/** Saklanan ad hazir ad mi (yonetici degistirmedi mi)? */
export const isDefaultRoleName = (role) => Boolean(role?.isSystem) && role.name === DEFAULT_NAMES.get(role.key);
/** Saklanan aciklama hazir metin mi (bugunku ya da eski)? Ekran ancak o zaman cevirisini gosterir. */
export function isDefaultRoleDescription(role) {
  if (!role?.isSystem || !role.description) return false;
  return role.description === DEFAULT_DESCRIPTIONS.get(role.key) || role.description === OLD_DESCRIPTIONS[role.key];
}

/** Proje lideri rolunun anahtari (proje icinde 'pm' rolu = proje lideri). */
export const PROJECT_LEAD_ROLE = 'pm';
/** 2.3: bütün projeleri (üyeliksiz) gören ve düzenleyen sistem rolü. */
export const OVERSIGHT_ROLE = 'yonetici';
/** Proje rolu olarak ATANAMAYAN anahtarlar (admin konsol-only). */
export const NON_PROJECT_ROLE_KEYS = new Set(['admin']);

// AUTH-26: her acilista aktif tutulan roller.
const ESSENTIAL_ROLE_KEYS = new Set(['pm', 'admin']);

// --- AUTH-27 (Asama 5): izin matrisi dogrulamasi -----------------------------
//  Sistem rolu olusturma/guncellemede `permissions` yalniz bilinen anahtarlari
//  ve { enabled: boolean, components?: [bilinen bilesen] } bicimini kabul eder.
//  Bilesen listesi tekillestirilir; boyut sinirli. Hata -> 400.
export const PERMISSION_KEYS = Object.freeze(Object.keys(ALL_PERMS));
export const PERMISSION_COMPONENTS = Object.freeze([...ALL_COMPONENTS]);
const PERMISSIONS_MAX_BYTES = 16 * 1024;
export function normalizePermissions(input) {
  const fail = (msg) => {
    throw Object.assign(new Error(msg), { status: 400, code: 'INVALID_FIELD' });
  };
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('permissions bir nesne olmalıdır.');
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > PERMISSIONS_MAX_BYTES)
    fail('permissions boyut sınırını aşıyor.');
  const out = {};
  for (const [key, value] of Object.entries(input)) {
    if (!PERMISSION_KEYS.includes(key)) fail(`Bilinmeyen izin anahtarı: ${String(key).slice(0, 40)}`);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      fail(`"${key}" izni { enabled } biçiminde bir nesne olmalıdır.`);
    if (typeof value.enabled !== 'boolean') fail(`"${key}.enabled" true veya false olmalıdır.`);
    const entry = { enabled: value.enabled };
    if (value.components !== undefined) {
      if (!Array.isArray(value.components)) fail(`"${key}.components" bir dizi olmalıdır.`);
      for (const c of value.components) {
        if (!PERMISSION_COMPONENTS.includes(c)) fail(`"${key}" için bilinmeyen bileşen: ${String(c).slice(0, 40)}`);
      }
      entry.components = [...new Set(value.components)];
    }
    out[key] = entry;
  }
  return out;
}

// --- Faz 3: execute_test gecisi (idempotent) --------------------------------
//  `execute_test` anahtari OLMAYAN her rol (sistem + ozel) icin: rolun `write`
//  izninin kapsadigi TEST bilesenleri execute_test olarak yazilir (write yoksa
//  { enabled:false }). Anahtar zaten varsa (admin kapatmis olsa bile) DOKUNULMAZ.
export function executeTestFromWrite(perms) {
  const w = perms?.write;
  const comps =
    w?.enabled && Array.isArray(w.components) ? TEST_COMPONENTS.filter((c) => w.components.includes(c)) : [];
  return comps.length ? { enabled: true, components: comps } : { enabled: false, components: [] };
}

export async function migrateExecuteTestPermission(prisma) {
  const roles = await prisma.systemRole.findMany({ select: { key: true, permissions: true } });
  let changed = 0;
  for (const r of roles) {
    const perms =
      r.permissions && typeof r.permissions === 'object' && !Array.isArray(r.permissions) ? r.permissions : {};
    if (Object.prototype.hasOwnProperty.call(perms, 'execute_test')) continue;
    await prisma.systemRole.update({
      where: { key: r.key },
      data: { permissions: { ...perms, execute_test: executeTestFromWrite(perms) } },
    });
    changed += 1;
  }
  if (changed) console.log(`[system-roles] execute_test izni ${changed} role eklendi (write'tan turetildi).`);
  return changed;
}

// --- Idempotent seed ---------------------------------------------------------
//  Her startup'ta cagrilabilir: eksik sistem rollerini ekler, var olanlarin
//  sadece permissions/isSystem durumunu guvenceye alir (isActive'e dokunmaz
//  — admin kapatmis olabilir).
export async function ensureSystemRoles(prisma) {
  for (const def of SYSTEM_ROLE_DEFAULTS) {
    const existing = await prisma.systemRole.findUnique({ where: { key: def.key } });
    if (!existing) {
      await prisma.systemRole.create({
        data: {
          key: def.key,
          name: def.name,
          description: def.description || '',
          permissions: def.permissions,
          isSystem: def.isSystem,
          isActive: true,
        },
      });
      console.log(`[system-roles] ${def.key} olusturuldu`);
      continue;
    }
    // Hazır açıklama hiç değiştirilmemişse düzeltilmiş metne geçer; admin'in yazdığı metin eşleşmez ve korunur.
    if (existing.description && existing.description === OLD_DESCRIPTIONS[def.key]) {
      await prisma.systemRole.update({ where: { key: def.key }, data: { description: def.description } });
      existing.description = def.description;
    }
    // Faz 0: sonradan eklenen sablonlar (designer/test_engineer) mevcutsa —
    // ayni anahtarla admin'in actigi ozel bir rol olabilir — HIC dokunulmaz.
    if (def.templateOnly) continue;
    // 2.3: salt okunur ilk sürümle kurulmuş Yönetici satırı düzenleme izinlerine geçirilir
    // (açıklaması değiştirilmişse admin özelleştirmiştir; dokunulmaz).
    if (def.key === 'yonetici' && existing.description === OVERSIGHT_READONLY_DESCRIPTION) {
      await prisma.systemRole.update({
        where: { key: def.key },
        data: { permissions: def.permissions, description: def.description },
      });
      continue;
    }
    // Aciklama yalniz BOSSA doldurulur (admin'in yazdigi metin korunur).
    if (!existing.description && def.description) {
      await prisma.systemRole.update({ where: { key: def.key }, data: { description: def.description } });
    }
    if (existing.isSystem !== def.isSystem || (!existing.isActive && ESSENTIAL_ROLE_KEYS.has(def.key))) {
      // AUTH-26 (Asama 5): admin'in BILINCLI pasiflestirdigi sistem rolu
      // yeniden baslatmada sessizce aktiflesmez. Yalniz PM (PM tespiti) ve admin
      // (kurtarma yolu) zorunlu olarak aktif tutulur.
      await prisma.systemRole.update({
        where: { key: def.key },
        data: { isSystem: def.isSystem, ...(ESSENTIAL_ROLE_KEYS.has(def.key) ? { isActive: true } : {}) },
      });
    }
  }
  await migrateExecuteTestPermission(prisma);
  await migrateCreateProjectPermission(prisma);
  await migrateDocumentPermissions(prisma);
  await migrateReviewPermissions(prisma);
  await migrateDataModelPermission(prisma);
  await migrateChangeRequestPermission(prisma);
  await migrateHazardPermission(prisma);
  await migrateBaselinePermission(prisma);
}

// --- V4: Baseline izni (idempotent) -----------------------------------------------
//  Anahtari OLMAYAN her role (sistem + ozel) yazilir: manage_projects acik olan roller
//  (proje lideri seviyesi) icin true, digerleri false -> mevcut rollerin davranisi
//  degismez (Baseline'i bugune kadar yalniz proje lideri aliyordu). Anahtar varsa DOKUNULMAZ.
export const BASELINE_PERMISSION_KEY = 'manage_baselines';
export const baselinePermissionFrom = (perms) => ({ enabled: Boolean(perms?.manage_projects?.enabled) });
export async function migrateBaselinePermission(prisma) {
  const roles = await prisma.systemRole.findMany({ select: { key: true, permissions: true } });
  let changed = 0;
  for (const r of roles) {
    const perms =
      r.permissions && typeof r.permissions === 'object' && !Array.isArray(r.permissions) ? r.permissions : {};
    if (Object.prototype.hasOwnProperty.call(perms, BASELINE_PERMISSION_KEY)) continue;
    await prisma.systemRole.update({
      where: { key: r.key },
      data: { permissions: { ...perms, [BASELINE_PERMISSION_KEY]: baselinePermissionFrom(perms) } },
    });
    changed += 1;
  }
  if (changed) console.log(`[system-roles] manage_baselines izni ${changed} role eklendi.`);
  return changed;
}

// --- Adim 10 (IP-9.7): tehlike izni (idempotent) ---------------------------------
//  Anahtari OLMAYAN her role (sistem + ozel) yazilir: proje lideri seviyesi
//  (manage_projects) ya da gereksinim ekleyebilen roller (add_requirement; sistem
//  muhendisi, tasarim sorumlusu) icin true, digerleri false. Anahtar varsa (admin
//  kapatmis olsa bile) DOKUNULMAZ.
export const HAZARD_PERMISSION_KEY = 'manage_hazards';
export const hazardPermissionFrom = (perms) => ({
  enabled: Boolean(perms?.manage_projects?.enabled || perms?.add_requirement?.enabled),
});
export async function migrateHazardPermission(prisma) {
  const roles = await prisma.systemRole.findMany({ select: { key: true, permissions: true } });
  let changed = 0;
  for (const r of roles) {
    const perms =
      r.permissions && typeof r.permissions === 'object' && !Array.isArray(r.permissions) ? r.permissions : {};
    if (Object.prototype.hasOwnProperty.call(perms, HAZARD_PERMISSION_KEY)) continue;
    await prisma.systemRole.update({
      where: { key: r.key },
      data: { permissions: { ...perms, [HAZARD_PERMISSION_KEY]: hazardPermissionFrom(perms) } },
    });
    changed += 1;
  }
  if (changed) console.log(`[system-roles] manage_hazards izni ${changed} role eklendi.`);
  return changed;
}

// --- Faz 3: degisiklik talebi izni (idempotent) ---------------------------------
//  Anahtari OLMAYAN her role (sistem + ozel) yazilir: manage_projects acik olan
//  roller (proje lideri seviyesi) icin true, digerleri false. Anahtar varsa
//  (admin kapatmis olsa bile) DOKUNULMAZ.
export const CHANGE_REQUEST_PERMISSION_KEY = 'manage_change_requests';
export const changeRequestPermissionFrom = (perms) => ({ enabled: Boolean(perms?.manage_projects?.enabled) });
export async function migrateChangeRequestPermission(prisma) {
  const roles = await prisma.systemRole.findMany({ select: { key: true, permissions: true } });
  let changed = 0;
  for (const r of roles) {
    const perms =
      r.permissions && typeof r.permissions === 'object' && !Array.isArray(r.permissions) ? r.permissions : {};
    if (Object.prototype.hasOwnProperty.call(perms, CHANGE_REQUEST_PERMISSION_KEY)) continue;
    await prisma.systemRole.update({
      where: { key: r.key },
      data: { permissions: { ...perms, [CHANGE_REQUEST_PERMISSION_KEY]: changeRequestPermissionFrom(perms) } },
    });
    changed += 1;
  }
  if (changed) console.log(`[system-roles] manage_change_requests izni ${changed} role eklendi.`);
  return changed;
}

// --- 1b: veri modeli izni (idempotent) ------------------------------------------
//  Anahtari OLMAYAN her role (sistem + ozel) yazilir: manage_projects acik olan
//  roller (proje lideri seviyesi) icin true, digerleri false. Anahtar varsa
//  (admin kapatmis olsa bile) DOKUNULMAZ.
export const DATA_MODEL_PERMISSION_KEY = 'manage_data_model';
export const dataModelPermissionFrom = (perms) => ({ enabled: Boolean(perms?.manage_projects?.enabled) });
export async function migrateDataModelPermission(prisma) {
  const roles = await prisma.systemRole.findMany({ select: { key: true, permissions: true } });
  let changed = 0;
  for (const r of roles) {
    const perms =
      r.permissions && typeof r.permissions === 'object' && !Array.isArray(r.permissions) ? r.permissions : {};
    if (Object.prototype.hasOwnProperty.call(perms, DATA_MODEL_PERMISSION_KEY)) continue;
    await prisma.systemRole.update({
      where: { key: r.key },
      data: { permissions: { ...perms, [DATA_MODEL_PERMISSION_KEY]: dataModelPermissionFrom(perms) } },
    });
    changed += 1;
  }
  if (changed) console.log(`[system-roles] manage_data_model izni ${changed} role eklendi.`);
  return changed;
}

// --- Faz 2: gozden gecirme izinleri (idempotent) ------------------------------
//  Anahtari OLMAYAN her role (sistem + ozel) mevcut izinlerinden turetilerek
//  yazilir; anahtar varsa (admin kapatmis olsa bile) DOKUNULMAZ:
//    manage_reviews : manage_documents acik (belgeyi yoneten gozden gecirmeyi de acar)
//    review         : read acik (adi verilen gozden geciren olarak katilabilir)
export const REVIEW_PERMISSION_KEYS = ['manage_reviews', 'review'];
export function reviewPermissionsFrom(perms) {
  const on = (k) => Boolean(perms?.[k]?.enabled);
  return { manage_reviews: { enabled: on('manage_documents') }, review: { enabled: on('read') } };
}
export async function migrateReviewPermissions(prisma) {
  const roles = await prisma.systemRole.findMany({ select: { key: true, permissions: true } });
  let changed = 0;
  for (const r of roles) {
    const perms =
      r.permissions && typeof r.permissions === 'object' && !Array.isArray(r.permissions) ? r.permissions : {};
    const derived = reviewPermissionsFrom(perms);
    const add = Object.fromEntries(
      REVIEW_PERMISSION_KEYS.filter((k) => !Object.prototype.hasOwnProperty.call(perms, k)).map((k) => [k, derived[k]]),
    );
    if (!Object.keys(add).length) continue;
    await prisma.systemRole.update({ where: { key: r.key }, data: { permissions: { ...perms, ...add } } });
    changed += 1;
  }
  if (changed) console.log(`[system-roles] gozden gecirme izinleri ${changed} role eklendi.`);
  return changed;
}

// --- Faz 1: belge zinciri izinleri (idempotent) ------------------------------
//  Anahtari OLMAYAN her role (sistem + ozel) mevcut izinlerinden turetilerek
//  yazilir; anahtar varsa (admin kapatmis olsa bile) DOKUNULMAZ:
//    manage_documents : add_requirement YA DA add_test acik
//    ingest_document  : add_requirement 'req-user' bilesenini kapsiyor
//    edit_compliance  : add_requirement 'req-user' bilesenini kapsiyor
export const DOCUMENT_PERMISSION_KEYS = ['manage_documents', 'ingest_document', 'edit_compliance'];
export function documentPermissionsFrom(perms) {
  const on = (k) => Boolean(perms?.[k]?.enabled);
  const covers = (k, c) => on(k) && Array.isArray(perms[k].components) && perms[k].components.includes(c);
  return {
    manage_documents: { enabled: on('add_requirement') || on('add_test') },
    ingest_document: { enabled: covers('add_requirement', 'req-user') },
    edit_compliance: { enabled: covers('add_requirement', 'req-user') },
  };
}
export async function migrateDocumentPermissions(prisma) {
  const roles = await prisma.systemRole.findMany({ select: { key: true, permissions: true } });
  let changed = 0;
  for (const r of roles) {
    const perms =
      r.permissions && typeof r.permissions === 'object' && !Array.isArray(r.permissions) ? r.permissions : {};
    const derived = documentPermissionsFrom(perms);
    const add = Object.fromEntries(
      DOCUMENT_PERMISSION_KEYS.filter((k) => !Object.prototype.hasOwnProperty.call(perms, k)).map((k) => [
        k,
        derived[k],
      ]),
    );
    if (!Object.keys(add).length) continue;
    await prisma.systemRole.update({ where: { key: r.key }, data: { permissions: { ...perms, ...add } } });
    changed += 1;
  }
  if (changed) console.log(`[system-roles] belge zinciri izinleri ${changed} role eklendi.`);
  return changed;
}

// --- Faz 0: create_project gecisi (idempotent) -------------------------------
//  Anahtari OLMAYAN her role yazilir: yalniz 'pm' true (bugune kadar proje
//  yalniz roleKey='pm' ile acilabiliyordu -> davranis aynen korunur). Anahtar
//  varsa (admin degistirmis olsa bile) DOKUNULMAZ.
export async function migrateCreateProjectPermission(prisma) {
  const roles = await prisma.systemRole.findMany({ select: { key: true, permissions: true } });
  let changed = 0;
  for (const r of roles) {
    const perms =
      r.permissions && typeof r.permissions === 'object' && !Array.isArray(r.permissions) ? r.permissions : {};
    if (Object.prototype.hasOwnProperty.call(perms, 'create_project')) continue;
    await prisma.systemRole.update({
      where: { key: r.key },
      data: { permissions: { ...perms, create_project: { enabled: r.key === PROJECT_LEAD_ROLE } } },
    });
    changed += 1;
  }
  if (changed) console.log(`[system-roles] create_project izni ${changed} role eklendi.`);
  return changed;
}

// --- Tek kanonik rol cozumu (Issue #101, A karari) ---------------------------
//  Oncelik sirasi:
//    1) user.roleKey -> aktif SystemRole varsa: o rol (yetki de buradan gelir).
//    2) Aksi halde: en dusuk yetkili varsayilan (developer).
//  Asama 0: serbest metin `role` (display) ASLA yetki vermez — eski
//  `role === 'Proje Yöneticisi'` fallback'i kaldirildi. roleKey'i bos eski
//  kayitlar acilista loglanir (warnLegacyRoleRecords); otomatik yetki VERILMEZ,
//  admin konsolundan roleKey atanmalidir.

export async function resolveUserRole(prisma, user) {
  if (user?.roleKey) {
    const sr = await prisma.systemRole.findUnique({ where: { key: String(user.roleKey) } });
    if (sr && sr.isActive) {
      return { key: sr.key, name: sr.name, permissions: sr.permissions || {}, system: sr.isSystem };
    }
  }
  return { key: 'developer', name: 'Developer', permissions: {}, system: false };
}

/** PM tespiti icin tek kanonik kontrol: YALNIZ roleKey==='pm'. */
export function isPMRole(user) {
  return user?.roleKey === 'pm';
}

/** Admin tespiti icin tek kanonik kontrol (Issue #101: Admin bir ROL'dur). */
export function isAdminRole(user) {
  return user?.roleKey === 'admin';
}

// Yetkili sistem rollerinin (pm/admin) display adlari serbest metin `role`
// olarak YAZILAMAZ: yetki gibi gorunen ama yetki vermeyen yaniltici kayitlar
// olusmasin. Karsilastirma buyuk/kucuk harf ve bosluk duyarsizdir.
const RESERVED_ROLE_NAMES = new Set(
  [
    PM_ROLE,
    'Proje Yoneticisi',
    ...SYSTEM_ROLE_DEFAULTS.filter((d) => ['pm', 'admin', 'yonetici'].includes(d.key)).map((d) => d.name),
  ].map((n) => n.trim().toLocaleLowerCase('tr')),
);

export function isReservedRoleName(name) {
  if (typeof name !== 'string') return false;
  return RESERVED_ROLE_NAMES.has(name.trim().toLocaleLowerCase('tr'));
}

/**
 * roleKey'i bos olup serbest metin role'u yetkili bir rol adi tasiyan eski
 * kayitlari LOGLAR (yetki vermez, veriyi degistirmez).
 * @returns {Promise<number>} bulunan kayit sayisi
 */
export async function warnLegacyRoleRecords(prisma) {
  const rows = await prisma.user.findMany({
    where: { roleKey: null },
    select: { username: true, role: true },
  });
  const legacy = rows.filter((u) => isReservedRoleName(u.role));
  if (legacy.length > 0) {
    console.warn(
      `[system-roles] UYARI: ${legacy.length} kullanicinin roleKey'i bos ama role metni yetkili rol adi ` +
        `(${legacy.map((u) => u.username).join(', ')}). Bu hesaplar PM/Admin yetkisi ALMAZ; ` +
        'gerekiyorsa admin konsolundan roleKey atayin.',
    );
  }
  return legacy.length;
}
