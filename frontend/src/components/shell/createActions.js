// ============================================================================
//  createActions.js — "Yeni" menüsü ve komut paletinin ortak oluşturma eylemleri.
//  Yalnız KULLANICININ İZNİ OLAN eylemler döner (can: AuthContext). Her eylem
//  ilgili sayfaya `?new=1` ile gider; sayfa formu açar (hooks/useCreateIntent).
//  V3: gereksinim ve test belgelerin içinde yazılır; tablo sayfalarına giden "yeni gereksinim / test"
//  eylemleri yalnız "tables" uzman modülü açıkken sunulur (`features`; verilmezse hepsi açık sayılır).
// ============================================================================
import { flowAllowed } from '../importHub/importFlows.js'

export function buildCreateActions({ can, t, features = null, isProjectLead = false }) {
  const out = []
  const tables = !features || features.tables === true
  const reqs = [['req-system', 'shell.new.reqSystem']]
  for (const [page, key] of reqs)
    if (tables && can('read', page) && can('add_requirement', page))
      out.push({ id: `new:${page}`, label: t(key), page, search: 'new=1', group: 'requirement' })
  const tests = [['test-system', 'shell.new.testSystem']]
  for (const [page, key] of tests)
    if (tables && can('read', page) && can('add_test', page))
      out.push({ id: `new:${page}`, label: t(key), page, search: 'new=1', group: 'test' })
  // Belge zinciri: yeni şartname/plan belgesi (belge kabı) — manage_documents izni.
  if (can('manage_documents'))
    out.push({
      id: 'new:spec-document',
      label: t('shell.new.specDocument'),
      page: 'spec-documents',
      search: 'new=1',
      group: 'document',
    })
  // Aşama 3: yeni değişiklik talebi — herhangi bir bileşende yazma izni olan açabilir.
  if (can('write') || can('manage_documents') || can('manage_change_requests'))
    out.push({
      id: 'new:change-request',
      label: t('cr.new'),
      page: 'change-requests',
      search: 'new=1',
      group: 'change',
    })
  // Viewing capture rules or taking a Word copy out is not an import action.
  if (
    can('manage_documents') ||
    ['customerDoc', 'requirementSheet', 'traceability', 'doors'].some((flow) =>
      flowAllowed(flow, can, { isProjectLead }),
    )
  )
    out.push({
      id: 'new:import',
      label: t('nav2.imp.new'),
      page: 'import',
      search: '',
      group: 'import',
    })
  if (can('write'))
    out.push({
      id: 'new:document',
      label: t('shell.new.document'),
      page: 'document-library',
      search: '',
      group: 'document',
    })
  return out
}
