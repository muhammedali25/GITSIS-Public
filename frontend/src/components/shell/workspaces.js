// ============================================================================
//  workspaces.js — Kabuğun gezinme modeli (görev tanımı 26 §13 madde 2–4): sol menüde ÜÇ yer
//  (Belgeler · İşlerim · Çıktılar) + araçlar. Saf fonksiyonlar (React yok) — eşleme testle korunur.
//
//  İLKE: URL şeması DEĞİŞMEZ (/p/:projectId/:page?item=). Çalışma alanı URL'de YOKTUR; sayfa
//  anahtarından türetilir. Menüden kalkan sayfaların adresleri çalışmaya devam eder; her sayfa
//  anahtarı yine TEK bir alana eşlenir (konum izi için). Uzman modüllerin sayfaları yalnız modül
//  açıkken (`features[<modül>] === true`, bkz. utils/expertModules.js) "Uzman ekranlar" altında
//  görünür; hiç açık modül yoksa o satır da yoktur.
// ============================================================================
import { COMPONENT_PAGE_KEY, buildComponentNavTree } from '../../utils/componentNav.js'
import { REQ_PAGES, TEST_PAGES } from '../../utils/constants.js'
import { chainPagesOf, chainWorkspaceOf } from './chainRegistry.js'

export const REQ_PAGE_KEYS = Object.keys(REQ_PAGES)
export const TEST_PAGE_KEYS = Object.keys(TEST_PAGES)

// Sol menünün üç yeri. g + harf: B(elgeler), İ(şlerim), Ç(ıktılar) — `c` ve `ç` ikisi de Çıktılar.
export const WORKSPACES = [
  { id: 'docs', labelKey: 'sn.ws.docs', icon: 'doc', shortcut: 'b', home: 'spec-documents' },
  { id: 'work', labelKey: 'sn.ws.work', icon: 'review', shortcut: 'i', home: 'review' },
  { id: 'outputs', labelKey: 'sn.ws.outputs', icon: 'download', shortcut: 'c', home: 'outputs' },
]

// Menüde kendi satırı koşullu olan alanlar: `expert` yalnız en az bir uzman modül sayfası açıkken
// rayda görünür; `overview` araçlar bölümündeki "Genel Bakış" girişinin alanıdır.
export const EXTRA_WORKSPACES = [
  { id: 'expert', labelKey: 'sn.ws.expert', icon: 'matrix', home: null },
  { id: 'overview', labelKey: 'nav.dashboard', icon: 'dashboard', home: 'dashboard' },
]

// Sol menü bu genişlikte menü düğmesiyle açılan çekmecedir (kabuk ve menü aynı sınırı kullanır).
export const RAIL_DRAWER = '(max-width: 1023.98px)'

export const UTILITY_PAGES = [
  { key: 'dashboard', labelKey: 'nav.dashboard', icon: 'dashboard' },
  // Rayda gösterilmez: aramanın tek görünür yeri üst çubuktaki kutudur (komut paleti bu sayfayı açar).
  { key: 'search', labelKey: 'nav2.search.nav', icon: 'search', rail: false },
  { key: 'audit', labelKey: 'nav.audit', icon: 'history' },
  { key: 'trash', labelKey: 'nav.trash', icon: 'trash' },
  { key: 'glossary', labelKey: 'nav.glossary', icon: 'list' },
  // Yalnız ayar yetkisi olanlara görünür (ShellRail `showSettings`).
  { key: 'project-settings', labelKey: 'settings.nav', icon: 'settings', needsSettings: true },
]

// Menüden kalkan, yalnız "tablolar" uzman modülü açıkken görünen eski ekranlar.
export const LEGACY_TRACE_PAGES = [
  'traceability',
  'requirement-map',
  'traceability-export',
  'coverage',
  'document-view',
]
// Uzman "productTree" modülü yalnız gereksinim hiyerarşisini (eski PBS ağacı) açar. Ürün ağacının
// kendisi (product-tree) Belgeler alanındaki zincir sayfasıdır; eski 'components' adresi oraya gider.
export const PRODUCT_TREE_PAGES = ['pbs-tree']

/** Sayfa anahtarı (çözülmüş temel tip) -> çalışma alanı kimliği ('utility' = araçlar). */
export const WORKSPACE_OF_PAGE = {
  // Belgeler
  'spec-documents': 'docs',
  'v-model-guide': 'docs',
  'spec-document': 'docs',
  documents: 'outputs', // yapay zekâ ile belge analizi (İçe aktar merkezinden; "ai" modülü)
  'traceability-import': 'outputs', // ReqIF / Excel izlenebilirlik içe aktarımı (İçe aktar merkezinden)
  // İşlerim
  review: 'work',
  'my-work': 'work', // "Bana atananlar" İşlerim sayfasının bölümüdür; adres aynı sayfayı açar
  suspect: 'work', // menüde yok: İşlerim'deki düğmeden
  // Çıktılar
  outputs: 'outputs',
  snapshots: 'outputs',
  'document-library': 'outputs',
  // Genel Bakış (araçlar bölümünden)
  dashboard: 'overview',
  // Uzman ekranlar (modül kapalıyken menüde yok; adres çalışır)
  'req-system': 'expert',
  [COMPONENT_PAGE_KEY]: 'expert',
  'test-system': 'expert',
  'pbs-tree': 'expert',
  traceability: 'expert',
  'requirement-map': 'expert',
  'traceability-export': 'expert',
  coverage: 'expert',
  'document-view': 'expert',
  // Araçlar
  glossary: 'utility',
  audit: 'utility',
  trash: 'utility',
}

// Zincir sayfaları (chainPages.js) WORKSPACE_OF_PAGE'e değil kayıt defterine bakar.
export const workspaceOfPage = (pageKey) =>
  WORKSPACE_OF_PAGE[pageKey] || chainWorkspaceOf(pageKey) || null
export const workspaceById = (id) =>
  [...WORKSPACES, ...EXTRA_WORKSPACES].find((w) => w.id === id) || null

// Sabit (menüden bağımsız) sayfaların alt gezinme etiketleri.
const FIXED_LABEL_KEY = {
  'spec-documents': 'spec.nav.documents',
  'document-library': 'sn.nav.files',
  review: 'sn.nav.work',
  outputs: 'sn.nav.outputs',
  snapshots: 'nav.snapshots',
  dashboard: 'nav.dashboard',
  'pbs-tree': 'nav.pbsTree',
  traceability: 'nav.traceability',
  'requirement-map': 'nav.requirementMap',
  'traceability-export': 'nav.traceabilityExport',
  coverage: 'nav.coverage',
  'document-view': 'spec.nav.legacyTree',
}
const MENU_LABEL_KEY = {
  'req-system': 'nav.reqSystem',
  'test-system': 'nav.testSystem',
}

/** Menü (NavManager) girdisinin gösterilen adı: özel ad > taban ad. */
export function navItemLabel(item, t) {
  const base = item.label || t(MENU_LABEL_KEY[item.pageKey] || item.pageKey)
  return base
}

const allNavItems = (nav) => [
  ...(nav?.groups || []).flatMap((g) => g.items || []),
  ...(nav?.ungrouped || []),
]

/**
 * Çalışma alanı -> alt gezinme girdileri.
 *  - Dokümanlar: Doküman Haritası, Word şablonları, Bağlantı merkezi ve Bağlantı Tablosu. "engineering"
 *    açıksa haritanın hemen ardında Ürün ağacı ve Arayüz yönetimi de durur.
 *  - İşlerim: İşlerim · Değişiklik talepleri (bildirimler İşlerim sayfasının sağındadır).
 *  - Çıktılar: Çıktılar · Baseline'lar · Şablonlar.
 *  - Panolar / Ölçümler / Raporlar modülü açıksa Çıktılar altında yer alır.
 *  - Uzman ekranlar: yalnız açık modüllerin sayfaları. "tables" açıkken gereksinim / test tabloları
 *    PROJENİN menüsünden (NavManager: özel adlar, alan / tip süzgeçleri, sıra) gelir; bileşen
 *    girdileri (req-component:<id>) `componentEntries` olarak ayrı verilir.
 *  `features`: { <modül>: boolean } (utils/expertModules.js `expertModuleMap`).
 *  `can(izin, sayfaAnahtarı)` okuma iznine göre süzer (sunucu zaten 403 döner).
 */
export function buildWorkspaceNav({ nav, components, requirements, can, t, features = {} }) {
  const on = (key) => features?.[key] === true
  const items = allNavItems(nav)
  const canSee = (it) =>
    REQ_PAGES[it.pageKey] || TEST_PAGES[it.pageKey] ? can('read', it.pageKey) : true
  const fromMenu = (keys) =>
    items
      .filter((i) => keys.includes(i.pageKey) && canSee(i))
      .map((i) => ({
        id: i.id || i.pageKey,
        pageKey: i.pageKey,
        label: navItemLabel(i, t),
        custom: Boolean(i.id) && Boolean(i.label || i.fieldFilter),
      }))
  // Menüsü hiç yüklenmemişse (varsayılan düzen) sabit varsayılanlar.
  const fallback = (keys) =>
    keys
      .filter((k) => can('read', k))
      .map((k) => ({ id: k, pageKey: k, label: t(MENU_LABEL_KEY[k]), custom: false }))
  const menuOrDefault = (keys) => {
    const m = fromMenu(keys)
    return m.length || nav?.groups?.length || nav?.ungrouped?.length ? m : fallback(keys)
  }
  const fixed = (keys) =>
    keys.map((k) => ({ id: k, pageKey: k, label: t(FIXED_LABEL_KEY[k]), custom: false }))
  const chain = (ws) =>
    chainPagesOf(ws, can, features)
      .filter((e) => !e.hidden)
      .map((e) => ({
        id: e.key,
        pageKey: e.key,
        label: t(e.navLabelKey || e.labelKey),
        custom: false,
        chain: true,
        ...(e.navAfter ? { navAfter: e.navAfter } : {}),
      }))
  // Zincir girdisi `navAfter` ile başka bir girdinin hemen arkasına yerleşir (ör. Ürün ağacı,
  // Doküman haritasının yanında); diğerleri sona eklenir. Hedefi bulunmayan girdi de sondadır.
  const merge = (head, tail) => {
    const out = [...head, ...tail.filter((c) => !c.navAfter)]
    for (const c of tail.filter((e) => e.navAfter)) {
      const at = out.findIndex((x) => x.pageKey === c.navAfter)
      out.splice(at >= 0 ? at + 1 : out.length, 0, c)
    }
    return out
  }

  const tables = on('tables')
  const expert = [
    ...(tables ? [...menuOrDefault(REQ_PAGE_KEYS), ...menuOrDefault(TEST_PAGE_KEYS)] : []),
    ...(on('productTree') ? fixed(PRODUCT_TREE_PAGES) : []),
    ...(tables ? fixed(LEGACY_TRACE_PAGES) : []),
    ...chain('expert'),
  ]
  const componentEntries =
    tables && components?.length
      ? buildComponentNavTree(components, requirements || [], { can })
      : []

  return {
    docs: merge(fixed(['spec-documents']), chain('docs')),
    work: [...fixed(['review']), ...chain('work')],
    outputs: merge(fixed(['outputs', 'snapshots', 'document-library']), chain('outputs')),
    overview: fixed(['dashboard']),
    expert,
    componentEntries,
  }
}

/**
 * Rayda görünen çalışma alanları: üç yer her zaman; "Uzman ekranlar" yalnız içinde girdi varken
 * (ev sayfası ilk girdidir).
 */
export function visibleWorkspaces(navByWorkspace) {
  const main = WORKSPACES.filter((w) => (navByWorkspace[w.id] || []).length > 0).map((w) => ({
    ...w,
    home: navByWorkspace[w.id][0].id,
  }))
  const expert = navByWorkspace.expert || []
  if (expert.length) main.push({ ...workspaceById('expert'), home: expert[0].id })
  return main
}

/** Sayfanın sol menüdeki yeri: { group: alanın i18n anahtarı, page: satırın adı, id }. Menüde yoksa null. */
export function navPlaceOf(pageKey, navByWorkspace) {
  for (const ws of visibleWorkspaces(navByWorkspace)) {
    const item = navByWorkspace[ws.id].find((i) => i.pageKey === pageKey)
    if (item) return { group: ws.labelKey, page: item.label, id: item.id }
  }
  return null
}

/** `g` + harf kısayolu -> çalışma alanı. Türkçe İ / ı ve Ç / ç de kabul edilir. */
export function workspaceForShortcut(key) {
  const k = String(key || '')
    .replace('İ', 'i')
    .replace('ı', 'i')
    .replace(/[çÇ]/, 'c')
    .toLowerCase()
  return WORKSPACES.find((w) => w.shortcut === k) || null
}
