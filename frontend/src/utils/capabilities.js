// ============================================================================
//  capabilities.js — SISTEM yetenekleri (proje bagimsiz). Proje ici yetki
//  (proje yoneticisi mi, hangi izinler) AuthContext'te aktif projenin
//  /access cevabindan gelir; buradaki yetenekler kullaniciya aittir:
//    capabilities.createProject  — yeni proje acabilir
//    capabilities.admin          — yonetim konsoluna girer
//    capabilities.projectDeletions — silinen projelerin gerekcelerini okur
//  Eski oturumlarda `capabilities` yoktur; o durumda eski kurala dusulur.
// ============================================================================

import { hasPermission } from './permissions.js'

/** Yonetim konsolu yetkisi (sistem yoneticisi). */
export function isSystemAdmin(user) {
  if (!user) return false
  if (typeof user.capabilities?.admin === 'boolean') return user.capabilities.admin
  return user.roleKey === 'admin'
}

/** Yeni proje acabilir mi? Yetenek yoksa eski `manage_projects` izni sorulur. */
export function canCreateProjects(user) {
  if (!user) return false
  if (typeof user.capabilities?.createProject === 'boolean') return user.capabilities.createProject
  return hasPermission(user.permissions, 'manage_projects')
}

/**
 * Silinen projelerin gerekce gecmisi (GET /api/project-deletions): sunucu, yoneticinin verdigi
 * Proje Yurutucusu rolunu arar. Yalniz projeden gelen rol ve `create_project` yetenegi bunu
 * saglamaz. Dugme tam olarak sunucunun kabul ettigi kosulda gosterilir.
 */
export function canViewProjectDeletions(user) {
  if (!user) return false
  if (typeof user.capabilities?.projectDeletions === 'boolean')
    return user.capabilities.projectDeletions
  return user.roleKey === 'pm'
}
