// ============================================================================
//  leadEligibility.js — Proje lideri olabilecek kullanıcılar (saf).
//  Sunucu (POST /api/admin/projects/:id/lead) etkin, admin olmayan her kullanıcıyı
//  kabul eder; arayüz YALNIZ liderlik yapabilecek rolleri önerir: Proje Yöneticisi
//  (`pm`) ya da `create_project` yeteneği açık roller. Seçici bu listeden beslenir.
// ============================================================================

export function roleCanLead(role) {
  if (!role) return false
  if (role.key === 'admin') return false
  return role.key === 'pm' || Boolean(role.permissions?.create_project?.enabled)
}

/** users: GET /admin/users · roles: GET /admin/system-roles */
export function eligibleLeads(users, roles) {
  const byKey = new Map((roles || []).map((r) => [r.key, r]))
  return (users || []).filter((u) => {
    if (!u.isActive || u.roleKey === 'admin') return false
    // Rol listesi gelmediyse (yüklenemedi) yalnız pm kabul edilir.
    const role = byKey.get(u.roleKey) || (u.roleKey === 'pm' ? { key: 'pm' } : null)
    return roleCanLead(role)
  })
}

/**
 * İlk kurulum kontrol listesi — canlı veriden (saf). Hepsi tamamsa `done`.
 *  passwordChanged : yönetici parolası değişti (mustChangePassword yok)
 *  leadUserExists  : proje lideri olabilecek en az bir kullanıcı var
 *  projectsHaveLead: lidersiz proje yok (hiç proje yoksa da tamam sayılır)
 */
export function setupChecklist({ currentUser, users, roles, projects }) {
  const passwordChanged = !currentUser?.mustChangePassword
  const leadUserExists = eligibleLeads(users, roles).length > 0
  const orphaned = (projects || []).filter((p) => p.orphaned)
  const projectsHaveLead = orphaned.length === 0
  const items = [
    { key: 'password', done: passwordChanged },
    { key: 'leadUser', done: leadUserExists },
    { key: 'assignLead', done: projectsHaveLead, count: orphaned.length },
  ]
  return { items, done: items.every((i) => i.done), orphaned }
}
