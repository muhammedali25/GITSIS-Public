// ============================================================================
//  leadEligibility.js — Projeye yürütücü atanabilecek kişiler (saf).
//  Sunucuyla (POST /api/admin/projects/:id/lead) aynı kural: Proje Yürütücüsü (`pm`)
//  rolünü taşıyan etkin kişi. Seçici bu listeden beslenir.
// ============================================================================
import { roleKeysOf } from '../utils/roles.js'

/** users: GET /admin/users */
export const eligibleLeads = (users) =>
  (users || []).filter((u) => {
    const keys = roleKeysOf(u)
    return u.isActive && keys.includes('pm') && !keys.includes('admin')
  })

/**
 * İlk kurulum kontrol listesi — canlı veriden (saf). Hepsi tamamsa `done`.
 *  passwordChanged : yönetici parolası değişti (mustChangePassword yok)
 *  leadUserExists  : yeni proje açabilecek (rolü yalnız projesinden gelmeyen) bir yürütücü var
 *  firstProject    : en az bir proje var (projeyi Proje Yürütücüsü açar)
 *  assignLead      : yalnız yürütücüsüz proje varken listede
 *  team            : en az bir projede yürütücüden başka üye var
 */
export function setupChecklist({ currentUser, users, projects }) {
  const passwordChanged = !currentUser?.mustChangePassword
  const leadUserExists = eligibleLeads(users).some((u) => !(u.carriedRoleKeys || []).includes('pm'))
  const orphaned = (projects || []).filter((p) => p.orphaned)
  const items = [
    { key: 'password', done: passwordChanged },
    { key: 'leadUser', done: leadUserExists },
    { key: 'firstProject', done: (projects || []).length > 0 },
    ...(orphaned.length ? [{ key: 'assignLead', done: false, count: orphaned.length }] : []),
    { key: 'team', done: (projects || []).some((p) => p.memberCount > 1) },
  ]
  return { items, done: items.every((i) => i.done), orphaned }
}
