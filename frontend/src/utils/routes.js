// ============================================================================
//  routes.js — URL şeması yardımcıları.
//    /                          proje seçimi
//    /p/:projectId/:page        çalışma alanı (page = sayfa anahtarı / nav id'si /
//                               req-component:<id>)
//    ?item=<kayıt id>           gereksinim/test ayrıntı modalını açar
// ============================================================================
import { emitNotice } from './notify.js'

export const DEFAULT_PAGE = 'dashboard'

// Menüden bağımsız, sabit sayfa anahtarları (App.jsx sayfa yönlendirmesiyle aynı).
export const FIXED_PAGES = [
  'dashboard',
  'pbs-tree',
  'my-work',
  'traceability',
  'requirement-map',
  'traceability-export',
  'traceability-import',
  'coverage',
  'documents',
  'document-library',
  'document-view',
  'spec-documents',
  'v-model-guide',
  'spec-document',
  'audit',
  'trash',
  'snapshots',
  'suspect',
  'review',
  'outputs',
]

const seg = (s) => encodeURIComponent(s).replace(/%3A/gi, ':')

export const projectsPath = () => '/'

export function projectPath(projectId, page = DEFAULT_PAGE) {
  return `/p/${seg(projectId)}/${seg(page || DEFAULT_PAGE)}`
}

/** Şartname belgesi bağlantısı: /p/:id/spec-document?doc=&node=&item= */
export function specDocumentPath(projectId, docId, { node = null, item = null } = {}) {
  const q = new URLSearchParams()
  q.set('doc', docId)
  if (node) q.set('node', node)
  if (item) q.set('item', item)
  return `${projectPath(projectId, 'spec-document')}?${q.toString()}`
}

/** Adres çubuğundaki belge sayfasının belge kimliği (başka sayfada null). */
export function openDocumentId(loc = window.location) {
  if (
    typeof window !== 'undefined' &&
    loc === window.location &&
    window.history.state?.gitsisDisplay === loc.pathname + loc.search + loc.hash &&
    window.history.state.gitsisPath
  )
    loc = new URL(window.history.state.gitsisPath, loc.origin)
  return /\/spec-document\/?$/.test(loc.pathname)
    ? new URLSearchParams(loc.search).get('doc')
    : null
}

/** Aynı sayfa yoluna `?item=` ekleyen mutlak bağlantı (panoya kopyalanır). */
export function itemUrl(itemId, loc = window.location) {
  return `${loc.origin}${loc.pathname}?item=${encodeURIComponent(itemId)}`
}

/** Kayıt bağlantısını panoya kopyalar ve sonucu toast olarak bildirir. */
export async function copyItemLink(itemId) {
  let ok = false
  try {
    await navigator.clipboard.writeText(itemUrl(itemId))
    ok = true
  } catch {
    /* pano erisimi yok */
  }
  emitNotice(ok ? 'toast.linkCopied' : 'toast.linkCopyFailed', ok ? 'success' : 'error')
  return ok
}

/**
 * AI Asistan niyetlerindeki hedef -> gercek sayfa anahtari. Asistan
 * "requirements" der; bu bir sayfa anahtari DEGILDIR (bos ana alan/dashboard'a
 * dusuyordu): ilk gereksinim hiyerarsi sayfasina yonlendirilir.
 */
export function assistantTargetPage(target) {
  return target === 'requirements' ? 'req-system' : target
}
