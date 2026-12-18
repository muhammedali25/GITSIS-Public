// ============================================================================
//  roles.js — Rol gorunen adi. Yerlesik roller (pm, system_engineer, developer,
//  admin) cevirili ad alir; yonetici tarafindan olusturulan ozel rollerde
//  sunucudaki ad oldugu gibi gosterilir.
// ============================================================================
const PM_ROLE_STORED_NAME = 'Proje Yöneticisi'
// Sunucunun tohumladığı varsayılan açıklama (backend/src/systemRoles.js ile birebir aynı).
const PM_ROLE_STORED_DESCRIPTION =
  'Proje lideri / yurutucusu: projeyi yonetir, uyeleri ve rollerini atar, tum kayitlari onaylar.'

/**
 * Rol açıklamasının ekran metni. PM rolünün saklanan VARSAYILAN açıklaması çevrilir
 * (saklanan değer değişmez); yöneticinin yazdığı açıklama olduğu gibi gösterilir.
 */
export function roleDescription(role, t) {
  if (role?.key === 'pm' && role.description === PM_ROLE_STORED_DESCRIPTION)
    return t('role.pm.desc')
  return role?.description || ''
}

export function roleDisplayName(roleKey, roleName, t) {
  // Sunucu yalnız saklanan adı verdiğinde: PM rolü ekranda tek adla görünür (saklanan ad değişmez).
  if (!roleKey && roleName === PM_ROLE_STORED_NAME) return t('role.pm')
  if (roleKey) {
    const key = `role.${roleKey}`
    const out = t(key)
    if (out !== key) return out
  }
  return roleName || roleKey || ''
}

/**
 * V4 (sahip kararı 5): PROJE içindeki görev adı (`duty.<anahtar>`). 'pm' rolü ekranın her
 * yerinde "Proje Yürütücüsü"dür; saklanan sistem rolü adı değişmez.
 * Çeviri yoksa sunucunun verdiği görev adı, o da yoksa genel rol adı kullanılır.
 */
export function projectDutyName(roleKey, roleName, t, dutyName) {
  if (roleKey) {
    const key = `duty.${roleKey}`
    const out = t(key)
    if (out !== key) return out
  }
  return dutyName || roleDisplayName(roleKey, roleName, t)
}
