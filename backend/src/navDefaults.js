// ============================================================================
//  navDefaults.js — Sol menu (sidebar) yerlesik varsayilan duzeni.
//
//  KRITIK KURAL: `pageKey` degerleri SABITTIR. Kullanici yalnizca GRUP
//  olusturur/siler ve mevcut sayfalari gruplar arasinda tasir; yeni bir sayfa
//  veya gereksinim/test TIPI yaratamaz. Sebep: her pageKey ayni zamanda
//  12 kademeli izin matrisinde bir bilesen anahtari (permissions.js) ve
//  backend componentKeyOf()/cascade.js eslemesinde kullanilir.
//
//  Frontend karsiligi: REQ_PAGES / TEST_PAGES anahtarlari
//  (frontend/src/utils/constants.js) ile BIREBIR ayni olmalidir.
//
//  ISTISNA DEGIL, TAMAMLAYICI (Issue #140): sol menude bilesen basina beliren
//  "<Bilesen adi> Gereksinimleri" girdileri buraya ya da NavItem tablosuna
//  YAZILMAZ; bilesen agacindan (Component + Requirement.componentId) canli
//  TURETILIR ve tek bir sanal sayfanin (`req-component:<componentId>`)
//  gorunumudur. Yani yeni pageKey uretilmez, izin matrisi degismez; listelenen
//  her kaydin yetkisi KENDI sayfa anahtari (req-user/req-system/req-subsystem)
//  uzerinden sorulur. Bkz. frontend/src/utils/componentNav.js.
// ============================================================================
import { currentModel } from './dataModel.js';

export const NAV_PAGE_KEYS = [
  'req-system',
  'test-system',
  'glossary',
];

// Birden fazla gereksinim TIPINI birlikte gosteren pageKey'ler icin gecerli
// Tip filtresi degerleri (Alan/fieldFilter'a benzer, ama disiplin degil
// REQ_TYPE bazli). Yalnizca 'req-subsystem' Software+Hardware'i birlikte
// gosterir; digerlerinde tek tip sabit oldugu icin filtreye gerek yoktur.
// Frontend karsiligi: REQ_PAGES[key].typeOptions (frontend/src/utils/constants.js).
export const PAGE_TYPE_OPTIONS = {};

// 1b: ozel tipler de bilesenlerinin sayfasinda tip filtresi olabilir (orn.
// "Alt Sistem Gereksinimi" -> req-subsystem). Yerlesik modelde PAGE_TYPE_OPTIONS ile ayni.
export const isValidTypeFilter = (pageKey, typeFilter, model = currentModel()) => {
  if (!typeFilter) return true;
  const options = PAGE_TYPE_OPTIONS[pageKey];
  if (options?.includes(typeFilter)) return true;
  if (!pageKey?.startsWith('req-')) return false;
  const types = model.typesOfComponent(pageKey, 'requirement');
  return types.length > 1 && types.includes(typeFilter) && !model.itemType(typeFilter)?.isSystem;
};

// Varsayilan gruplar. `nameKey` frontend i18n anahtaridir: gruplar heniz
// DB'ye materialize edilmediyse etiket i18n'den gelir; materialize edildikten
// sonra kullanicinin verdigi duz `name` kullanilir.
//  NOT: Ust menudeki PBS agaci (butun hiyerarsi, baglantilariyla) "Baglanti
//  Agaci" adindadir (frontend i18n `nav.pbsTree`).
//  Sayfa tipleri NAV_PAGE_KEYS'te sabit kalir; gereksinim VERILERI etkilenmez.
export const DEFAULT_GROUPS = [
  {
    nameKey: 'nav.groupRequirements',
    name: 'Gereksinimler',
    order: 0,
    pageKeys: ['req-system'],
  },
  {
    nameKey: 'nav.groupTests',
    name: 'Testler',
    order: 1,
    pageKeys: ['test-system'],
  },
];

// Hicbir gruba ait olmayan (en ust seviyede duran) sayfalar.
export const DEFAULT_UNGROUPED = ['glossary'];

export const isValidPageKey = (key) => NAV_PAGE_KEYS.includes(key);

/** Yerlesik varsayilan duzeni API yanit formatinda dondurur (DB'ye yazmadan). */
export function builtInLayout() {
  return {
    groups: DEFAULT_GROUPS.map((g, gi) => ({
      id: null, // heniz DB'de yok
      name: g.name,
      nameKey: g.nameKey,
      order: g.order ?? gi,
      items: g.pageKeys.map((pageKey, i) => ({ pageKey, order: i })),
    })),
    ungrouped: DEFAULT_UNGROUPED.map((pageKey, i) => ({ pageKey, order: i })),
    materialized: false,
  };
}
