// ============================================================================
//  landingPage.js — Açılış sayfası: proje HER ZAMAN belge haritasında açılır (sahip kararı,
//  10.12.2026: "Proje açılınca" seçimi kaldırıldı; V diyagramı yok). Eski tarayıcı tercihi okunmaz.
//  Yalnız "projeyi aç" eylemi bu tercihi kullanır; adres çubuğundan doğrudan bir
//  sayfaya (derin bağ) gelen kullanıcı YÖNLENDİRİLMEZ.
// ============================================================================
import { projectPath } from './routes.js'

export const LANDING_PREF = 'landing'
export const LANDING_PAGES = ['spec-documents', 'dashboard']
export const LANDING_DEFAULT = 'spec-documents'

export const normalizeLanding = (v) => (LANDING_PAGES.includes(v) ? v : LANDING_DEFAULT)

export function landingPageOf(_userId) {
  return LANDING_DEFAULT
}

/** Projeyi açarken gidilecek yol. Görünüm açıkça haritadır. */
export function landingPath(projectId, userId) {
  const page = landingPageOf(userId)
  return projectPath(projectId, page) + (page === 'spec-documents' ? '?view=diagram' : '')
}
