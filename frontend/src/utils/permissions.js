// ============================================================================
//  permissions.js  —  RBAC (Rol Bazli Erisim Kontrolu) tek kaynak.
//  21 izin (13 kademeli + 3 belge zinciri + 2 gözden geçirme + veri modeli + değişiklik talebi) + 6 hiyerarsi bileseni. Rol.permissions su sekilde saklanir:
//    { read: { enabled, components: [...] }, ..., manage_roles: { enabled } }
//  Etiket/aciklama metinleri i18n anahtaridir (labelKey/descKey -> t()); burada
//  sabit dil metni TUTULMAZ.
//  Bileson anahtarlari frontend REQ_PAGES / TEST_PAGES sayfa anahtarlariyla ayni.
// ============================================================================

import { getModel } from './dataModelStore.js'

export const REQ_COMPONENTS = [{ key: 'req-system', labelKey: 'perm.comp.req-system' }]
export const TEST_COMPONENTS = [{ key: 'test-system', labelKey: 'perm.comp.test-system' }]
export const ALL_COMPONENTS = [...REQ_COMPONENTS, ...TEST_COMPONENTS]
export const ALL_COMPONENT_KEYS = ALL_COMPONENTS.map((c) => c.key)
export const REQ_COMPONENT_KEYS = REQ_COMPONENTS.map((c) => c.key)
export const TEST_COMPONENT_KEYS = TEST_COMPONENTS.map((c) => c.key)

// Sunucunun tanıdığı bütün kapsamlar (backend/src/systemRoles.js). Ekranda yalnız ikisi görünür, ama
// yeni açılan izin eski kayıt türlerini de kapsamalıdır.
const REQ_ALL = ['req-user', 'req-system', 'req-subsystem']
const TEST_ALL = ['test-acceptance', 'test-system', 'test-subsystem']
export const SCOPE_ALL_KEYS = {
  all: [...REQ_ALL, ...TEST_ALL],
  req: REQ_ALL,
  test: TEST_ALL,
  satisfies: ['req-system', 'req-subsystem'],
}

export const SATISFIES_COMPONENTS = REQ_COMPONENTS

// --- 13 kademeli izin -------------------------------------------------------
//  scope: 'all' | 'req' | 'test' | 'toggle'  (alt-panelde secilecek bilesenler)
export const PERMISSION_DEFS = [
  {
    key: 'read',
    num: 1,
    labelKey: 'perm.read.label',
    descKey: 'perm.read.desc',
    scope: 'all',
  },
  {
    key: 'write',
    num: 2,
    labelKey: 'perm.write.label',
    descKey: 'perm.write.desc',
    scope: 'all',
  },
  {
    key: 'add_requirement',
    num: 3,
    labelKey: 'perm.add_requirement.label',
    descKey: 'perm.add_requirement.desc',
    scope: 'req',
  },
  {
    key: 'add_test',
    num: 4,
    labelKey: 'perm.add_test.label',
    descKey: 'perm.add_test.desc',
    scope: 'test',
  },
  {
    key: 'delete',
    num: 5,
    labelKey: 'perm.delete.label',
    descKey: 'perm.delete.desc',
    scope: 'all',
  },
  {
    key: 'link_satisfies',
    num: 6,
    labelKey: 'perm.link_satisfies.label',
    descKey: 'perm.link_satisfies.desc',
    scope: 'satisfies',
  },
  {
    key: 'link_verifies',
    num: 7,
    labelKey: 'perm.link_verifies.label',
    descKey: 'perm.link_verifies.desc',
    scope: 'test',
  },
  {
    key: 'link_assigned',
    num: 8,
    labelKey: 'perm.link_assigned.label',
    descKey: 'perm.link_assigned.desc',
    scope: 'req',
  },
  {
    key: 'manage_roles',
    num: 9,
    labelKey: 'perm.manage_roles.label',
    descKey: 'perm.manage_roles.desc',
    scope: 'toggle',
    // Üyeleri yalnız Proje Yürütücüsü yönetir. Bu izin rolde açılıp kapanınca bir şey değişmez.
    hidden: true,
  },
  {
    key: 'manage_projects',
    num: 10,
    labelKey: 'perm.manage_projects.label',
    descKey: 'perm.manage_projects.desc',
    scope: 'toggle',
  },
  {
    key: 'manage_fields',
    num: 11,
    labelKey: 'perm.manage_fields.label',
    descKey: 'perm.manage_fields.desc',
    scope: 'toggle',
  },
  {
    key: 'approve',
    num: 12,
    // Issue #157: gereksinimler icin de konsensus onay/red; gereksinimin KENDI
    // durumu yine dogrulayan testten turetilir (ayri eksen: onay/kilit).
    labelKey: 'perm.approve.label',
    descKey: 'perm.approve.desc',
    scope: 'all',
  },
  {
    key: 'execute_test',
    num: 13,
    labelKey: 'perm.execute_test.label',
    descKey: 'perm.execute_test.desc',
    scope: 'test',
  },
  // --- Belge zinciri (Aşama 1): bileşensiz { enabled } izinleri (06 §0.1). Rol editörü bu
  //     anahtarları göndermezse sunucu rol güncellemesinde onları düşürür ve kapalı sayar.
  {
    key: 'manage_documents',
    num: 14,
    labelKey: 'perm.manage_documents.label',
    descKey: 'perm.manage_documents.desc',
    scope: 'toggle',
  },
  {
    key: 'ingest_document',
    num: 15,
    labelKey: 'perm.ingest_document.label',
    descKey: 'perm.ingest_document.desc',
    scope: 'toggle',
  },
  {
    key: 'edit_compliance',
    num: 16,
    labelKey: 'perm.edit_compliance.label',
    descKey: 'perm.edit_compliance.desc',
    scope: 'toggle',
  },
  // --- Gözden geçirme (Aşama 2, 07 §0.1): bileşensiz { enabled } izinleri. Rol editörü bunları
  //     göndermezse sunucu rol güncellemesinde düşürür ve kapalı sayar. 07-belge-onayi 2.3: gözden
  //     geçirme arayüzü kalktı; rol editöründe GİZLİDİR (`hidden`) ama değeri kayıtta aynen gönderilir.
  {
    key: 'manage_reviews',
    num: 17,
    labelKey: 'perm.manage_reviews.label',
    descKey: 'perm.manage_reviews.desc',
    scope: 'toggle',
    hidden: true,
  },
  {
    key: 'review',
    num: 18,
    labelKey: 'perm.review.label',
    descKey: 'perm.review.desc',
    scope: 'toggle',
    hidden: true,
  },
  // --- Veri modeli (1b, 10 §0.1): bileşensiz { enabled } izni. Rol editörü göndermezse sunucu rol
  //     güncellemesinde anahtarı düşürür ve kapalı sayar.
  {
    key: 'manage_data_model',
    num: 19,
    labelKey: 'perm.manage_data_model.label',
    descKey: 'perm.manage_data_model.desc',
    scope: 'toggle',
  },
  // --- Değişiklik talebi (Aşama 3, 12 §0.1): bileşensiz { enabled } izni. Rol editörü göndermezse
  //     sunucu rol güncellemesinde anahtarı düşürür ve kapalı sayar.
  {
    key: 'manage_change_requests',
    num: 20,
    labelKey: 'perm.manage_change_requests.label',
    descKey: 'perm.manage_change_requests.desc',
    scope: 'toggle',
  },
  // --- Tehlike / risk (Adım 10, 17 §0): bileşensiz { enabled } izni. Rol editörü göndermezse sunucu rol
  //     güncellemesinde anahtarı düşürür ve kapalı sayar.
  {
    key: 'manage_hazards',
    num: 21,
    labelKey: 'perm.manage_hazards.label',
    descKey: 'perm.manage_hazards.desc',
    scope: 'toggle',
  },
  // --- Baseline (V4, sahip kararı 5): bileşensiz { enabled } izni. Belge Baseline'ı alma ve imzacı
  //     atama; proje lideri her zaman yapabilir. Rol editörü göndermezse sunucu anahtarı düşürür.
  {
    key: 'manage_baselines',
    num: 22,
    labelKey: 'perm.manage_baselines.label',
    descKey: 'perm.manage_baselines.desc',
    scope: 'toggle',
  },
]

/** Rol editöründe görünen izinler (gizli olanlar kayıtta yine aynen gönderilir). */
export const VISIBLE_PERMISSION_DEFS = PERMISSION_DEFS.filter((d) => !d.hidden)

export function scopeComponents(scope) {
  if (scope === 'req') return REQ_COMPONENTS
  if (scope === 'satisfies') return SATISFIES_COMPONENTS
  if (scope === 'test') return TEST_COMPONENTS
  if (scope === 'all') return ALL_COMPONENTS
  return []
}

// --- Bos izin seti (yeni rol) ----------------------------------------------
export function emptyPermissions() {
  const out = {}
  for (const def of PERMISSION_DEFS) {
    out[def.key] = def.scope === 'toggle' ? { enabled: false } : { enabled: false, components: [] }
  }
  return out
}

// --- Bir gereksinim/test tipini izin bilesen anahtarina esle ----------------
//  kind: 'requirement' | 'test'
export function componentKeyOf(kind, type) {
  const item = getModel().itemType(type)
  const expected = kind === 'requirement' ? 'requirement' : 'test'
  // null, bileşensiz izin anlamına gelir. Tanınmayan kayda bu yolla izin verme.
  return item?.kind === expected && item.permissionComponent
    ? item.permissionComponent
    : 'unknown-item-type'
}

/** Seçili kayıtların ortak izin bileşeni. Türleri farklıysa ya da bilinmiyorsa null. */
export function commonComponentOf(kind, rows) {
  const keys = new Set((rows || []).map((row) => componentKeyOf(kind, row.type)))
  const [key] = keys
  return keys.size === 1 && key !== 'unknown-item-type' ? key : null
}

// --- Izin kontrolu ----------------------------------------------------------
//  permissions: rol izin objesi (PM icin null gelirse cagiran taraf bypass eder)
//  componentKey: null => toggle izinleri; aksi halde bilesen icermeli.
export function hasPermission(permissions, permKey, componentKey = null) {
  const p = permissions?.[permKey]
  if (!p || !p.enabled) return false
  if (componentKey == null) return true
  return Array.isArray(p.components) && p.components.includes(componentKey)
}
