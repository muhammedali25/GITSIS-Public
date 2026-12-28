// ============================================================================
//  roles.js — Rolün ekrandaki adı, açıklaması ve grubu. Hazır rollerin adı ve
//  açıklaması çevrilir. Yönetici adı ya da açıklamayı değiştirdiyse çevirinin
//  yerine onun yazdığı görünür; yöneticinin açtığı rollerde de sunucudaki ad.
// ============================================================================

// Sunucunun saklanan varsayılan adları (backend/src/systemRoles.js ile aynı). Listedeki ilk ad
// bugünküdür, sonrakiler eski kayıtlarda bulunabilen adlardır.
export const ROLE_DEFAULT_NAMES = {
  pm: ['Proje Yöneticisi', 'Proje Yürütücüsü', 'Proje Yoneticisi'],
  project_technical_lead: ['Proje Teknik Yürütücüsü'],
  system_engineer: ['System Engineer', 'Sistem Mühendisi'],
  configuration_manager: ['Konfigürasyon Sorumlusu'],
  quality_assurance_lead: ['Kalite Güvence Sorumlusu'],
  system_test_lead: ['Sistem Test Sorumlusu'],
  design_test_lead: ['Tasarım Test Sorumlusu'],
  hardware_designer: ['Donanım Tasarımcısı'],
  embedded_software_designer: ['Gömülü Yazılım Tasarımcısı'],
  desktop_software_designer: ['Masaüstü Yazılım Tasarımcısı'],
  rf_designer: ['RF Tasarımcısı'],
  digital_designer: ['Sayısal Tasarımcısı'],
  mechanical_designer: ['Mekanik Tasarımcısı'],
  algorithm_designer: ['Algoritma Tasarımcısı'],
  platform_integration_lead: ['Platform Entegrasyon Sorumlusu'],
  eld_lead: ['ELD Sorumlusu'],
  reader: ['Okuyucu'],
  systems_team_lead: ['Sistem Tasarım Takım Lideri'],
  simulation_team_lead: ['Simülasyon Takım Lideri'],
  hardware_team_lead: ['Donanım Tasarım Takım Lideri'],
  embedded_software_team_lead: ['Gömülü Yazılım Takım Lideri'],
  ui_software_team_lead: ['Kullanıcı Arayüz Yazılım Takım Lideri'],
  mechanical_team_lead: ['Mekanik Tasarım Takım Lideri'],
  digital_team_lead: ['Sayısal Tasarım Takım Lideri'],
  algorithm_team_lead: ['Algoritma Takım Lideri'],
  platform_integration_team_lead: ['Platform Entegrasyon Takım Lideri'],
  system_test_team_lead: ['Sistem Test Takım Lideri'],
  design_test_team_lead: ['Tasarım Test Takım Lideri'],
  quality_team_lead: ['Kalite Yönetimi Takım Lideri'],
  production_team_lead: ['Üretim Takım Lideri'],
  systems_engineering_manager: ['Sistem Mühendisliği Müdürü'],
  program_manager: ['Program Yönetim Müdürü'],
  portfolio_manager: ['Proje Portföy Müdürü'],
  rf_design_manager: ['RF Tasarım Müdürü'],
  engineering_director: ['Mühendislik Direktörü'],
  program_director: ['Program Yönetimi Direktörü'],
  system_test_director: ['Sistem ve Test Mühendisliği Direktörü'],
  production_logistics_director: ['Üretim ve Lojistik Destek Direktörü'],
  yonetici: ['Yönetici'],
  admin: ['Admin'],
  developer: ['Developer', 'Geliştirici'],
  designer: ['Tasarım Sorumlusu'],
  test_engineer: ['Test Sorumlusu'],
}
const KEY_BY_DEFAULT_NAME = new Map(
  Object.entries(ROLE_DEFAULT_NAMES).flatMap(([key, names]) => names.map((name) => [name, key])),
)

// `isDefaultDescription` vermeyen yanıtlarda bilinen eski hazır açıklamalar.
const STORED_DESCRIPTIONS = {
  pm: [
    'Projeyi yönetir, üyeleri ve rollerini atar, bütün kayıtları onaylar.',
    'Proje lideri / yurutucusu: projeyi yonetir, uyeleri ve rollerini atar, tum kayitlari onaylar.',
  ],
  admin: [
    'Kullanıcı, rol ve dizin ayarlarını yönetir. Proje verisine erişemez.',
    'Sistem yoneticisi (konsol): kullanici, rol ve dizin ayarlari; proje verisine erisemez.',
  ],
  yonetici: [
    'Yönetici: üyesi olmasa da TÜM projeleri görür ve düzenler. Proje açamaz, proje lideri sayılmaz; üye olduğu projede o projedeki rolü geçerlidir.',
  ],
}

const translated = (t, key) => {
  const out = t(key)
  return out === key ? '' : out
}

/** Rol açıklamasının ekran metni: hazır metin çevrilir, elle yazılan olduğu gibi gösterilir. */
export function roleDescription(role, t) {
  const stored = role?.description || ''
  const isDefault =
    role?.isDefaultDescription ??
    (Object.hasOwn(STORED_DESCRIPTIONS, role?.key ?? '') &&
      STORED_DESCRIPTIONS[role.key].includes(stored))
  return (isDefault && translated(t, `role.${role.key}.desc`)) || stored
}

/**
 * Rolün ekran adı. Sunucudaki ad hazır adsa (ya da hiç verilmediyse) çevirisi, yönetici
 * değiştirdiyse onun verdiği ad. Yalnız ad bilindiğinde hazır ad anahtarından tanınır.
 */
export function roleDisplayName(roleKey, roleName, t) {
  const key = roleKey || KEY_BY_DEFAULT_NAME.get(roleName) || ''
  const own = roleName && roleName !== key && KEY_BY_DEFAULT_NAME.get(roleName) !== key
  if (own) return roleName
  return (key && translated(t, `role.${key}`)) || roleName || key
}

/** Kişinin taşıdığı rollerin anahtarları, birincil rol önce. Eski yanıtta yalnız `roleKey` vardır. */
export function roleKeysOf(user) {
  const primary = user?.roleKey ? [user.roleKey] : []
  return Array.isArray(user?.roleKeys)
    ? [...new Set([...primary.filter((k) => user.roleKeys.includes(k)), ...user.roleKeys])]
    : primary
}

const GROUP_KEYS = ['project', 'team', 'manager', 'director', 'system', 'other', 'legacy']
const groupOf = (role) =>
  role.legacy ? 'legacy' : GROUP_KEYS.includes(role.group) ? role.group : 'other'

/** Rolleri başlıklarına ayırır, sunucunun sırasını korur. Boş başlık dönmez. */
export function groupRoles(roles) {
  return GROUP_KEYS.map((key) => ({ key, roles: roles.filter((r) => groupOf(r) === key) })).filter(
    (g) => g.roles.length,
  )
}

/**
 * Eski rol (`legacy`) yalnız kullanılıyorsa ya da o ayarda seçiliyse seçenek olarak görünür.
 * `inUse` alanı olmayan eski yanıtta hiçbir rol gizlenmez.
 */
export const selectableRoles = (roles, selected = []) =>
  (roles || []).filter((r) => !r.legacy || r.inUse !== false || selected.includes(r.key))

/**
 * `to` izinlerinde olup `from` izinlerinde olmayanların anahtarları. Kapsamlı izinde (gereksinim,
 * test) yeni açılan kapsam da artıştır; kapsamı boş izin hiçbir şey açmaz.
 */
export function addedPermissions(from, to) {
  const scopes = (p) => {
    const on = p === true || Boolean(p?.enabled)
    if (!on) return []
    return Array.isArray(p.components) ? p.components : ['*']
  }
  return Object.keys(to || {}).filter((key) => {
    const before = scopes(from?.[key])
    return !before.includes('*') && scopes(to[key]).some((c) => !before.includes(c))
  })
}

// Rol uçlarının ret kodları. Metin `err.<kod>` anahtarındadır.
const ROLE_ERROR_CODES = [
  'ROLE_NOT_HELD',
  'ROLE_USED_IN_PROJECTS',
  'ROLE_CLOSE_CONFIRM',
  'ROLE_GRANT_REQUIRED',
  'ADMIN_ROLE_EXCLUSIVE',
  'LEGACY_ROLE',
]
export const roleErrorText = (err, t) =>
  ROLE_ERROR_CODES.includes(err?.code) ? t(`err.${err.code}`) : err?.message || ''
