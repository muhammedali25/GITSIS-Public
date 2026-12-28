// ============================================================================
//  expertModules.js — "Uzman modüller" (görev tanımı 26 §13 madde 3): proje başına açılıp kapanan
//  arayüz bölümlerinin TEK kaynağı. Mühendislik ekranları açık, diğerleri KAPALI gelir.
//  Kapalı modül menüde, alt gezinmede, komut paletinde, "Yeni" menüsünde, proje ayarları sekmelerinde,
//  belge araç çubuğunda ve Genel Bakış'ta görünmez. Sayfanın adresi çalışmaya devam eder;
//  yetki / gizlilik sınırı sunucudadır — burası yalnız GÖRÜNÜRLÜKTÜR.
//
//  Saklama: kullanıcının kendi seçimi kullanıcı + proje başına tarayıcıda (`utils/uiPrefs.js`, anahtar
//  `expertModules:<projeId>`) tutulur. L12 / D19: ekip (proje) varsayılanı sunucudadır
//  (Project.expertModules; PATCH /api/projects/:pid/expert-modules, yalnız Proje Yürütücüsü).
//
//  Geçerli değer: kullanıcının kendi seçimi varsa o; yoksa ekip varsayılanı; o da yoksa yerleşik
//  varsayılan (`ALWAYS_DEFAULT_MODULES` her projede, `PROFILE_DEFAULT_MODULES` profiline göre açık). Kullanıcı
//  seçiminde yalnız ekip varsayılanından SAPMA saklanır; ekip varsayılanında da yalnız profil
//  varsayılanından sapma ({ <modül>: true | false }). Bu yalnız görünürlüktür; sunucudaki tehlike modülü
//  anahtarı (Project.hazardsEnabled) elle açılır.
//
//  Kapsam (scope): uygulama kabuğu (`App.jsx`) oturum açan kullanıcıyı, etkin projeyi ve profilini bildirir.
//  Kapsam yokken (yalıtılmış bileşen; kabuk kurulmamış) hiçbir şey gizlenmez: `isModuleOn` true döner.
// ============================================================================
import { readPref, writePref } from './uiPrefs.js'

/**
 * Modül tanımları. `pages`: modül açıkken menüye gelen sayfa anahtarları (yalnız belge amaçlı; gezinme
 * `workspaces.js` ve sayfa kayıt defterindeki `feature` alanından kurulur). `settingsTabs`: modül açıkken
 * görünen proje ayarı sekmeleri. Adlar ve açıklamalar: i18n `sn.mod.<key>.name|desc`.
 */
export const EXPERT_MODULES = [
  { key: 'engineering', pages: ['product-tree', 'interface-management'], settingsTabs: [] },
  {
    key: 'tables',
    pages: [
      'req-system',
      'test-system',
      'traceability',
      'requirement-map',
      'traceability-export',
      'coverage',
      'document-view',
    ],
    settingsTabs: ['menu'],
  },
  // Ürün ağacı (product-tree) Mühendislik ekranları modülündedir; bu modül yalnız gereksinim
  // hiyerarşisini (eski PBS ağacı) açar.
  { key: 'productTree', pages: ['pbs-tree'], settingsTabs: ['consistency'] },
  { key: 'testPlans', pages: ['test-plans', 'defects'], settingsTabs: [] },
  { key: 'impact', pages: ['impact'], settingsTabs: [] },
  { key: 'hazards', pages: ['hazards'], settingsTabs: ['hazards'] },
  { key: 'auditPackage', pages: ['audit-packages'], settingsTabs: ['audit-objectives'] },
  { key: 'whatIf', pages: ['what-if'], settingsTabs: [] },
  { key: 'metrics', pages: ['dashboards', 'metrics', 'scheduled-reports'], settingsTabs: [] },
  { key: 'openproject', pages: [], settingsTabs: ['integrations'] },
  { key: 'lifecycle', pages: [], settingsTabs: ['lifecycle'] },
  { key: 'dataModel', pages: [], settingsTabs: ['datamodel', 'attrs', 'fields'] },
  { key: 'consistency', pages: [], settingsTabs: ['quality'] },
  { key: 'captureRules', pages: [], settingsTabs: [] },
  { key: 'query', pages: [], settingsTabs: [] },
  { key: 'ai', pages: [], settingsTabs: [] },
]

export const EXPERT_MODULE_KEYS = EXPERT_MODULES.map((m) => m.key)

/** Proje ayarı sekmesi -> onu açan modül (yoksa sekme her zaman görünür). */
export const MODULE_OF_SETTINGS_TAB = Object.fromEntries(
  EXPERT_MODULES.flatMap((m) => m.settingsTabs.map((tab) => [tab, m.key])),
)

/** Her projede açık gelen modüller. Mühendislik dışı ekipler kapatabilir. */
export const ALWAYS_DEFAULT_MODULES = Object.freeze(['engineering'])

/** Proje profiline göre ayrıca açık gelen modüller (kullanıcı kapatabilir). */
export const PROFILE_DEFAULT_MODULES = Object.freeze({
  do178c: Object.freeze(['testPlans', 'impact', 'hazards', 'auditPackage']),
})

export const profileDefaultModules = (profile) =>
  (Object.hasOwn(PROFILE_DEFAULT_MODULES, profile ?? '') && PROFILE_DEFAULT_MODULES[profile]) || []

export const defaultModuleOn = (profile, key) =>
  ALWAYS_DEFAULT_MODULES.includes(key) || profileDefaultModules(profile).includes(key)

const prefName = (projectId) => `expertModules:${projectId || 'none'}`
const listeners = new Set()
let scope = null // { userId, projectId, profile, projectModules } | null
let version = 0

const emit = () => {
  version += 1
  for (const fn of listeners) fn()
}
// Tercih yazıldığında (bu sekmede, hangi bileşenden olursa olsun) okuyanlar yenilenir.
if (typeof window !== 'undefined')
  window.addEventListener('gitsis:ui-pref', (e) => {
    if (String(e.detail?.name || '').startsWith('expertModules:')) emit()
  })

/**
 * Kabuk bildirir: oturum açan kullanıcı + etkin proje (ve profili). `null` = kapsam yok (hiçbir şey gizlenmez).
 * `silent`: çizim sırasında çağrılır, aboneleri uyarmaz (çocuklar zaten aynı çizimde okur).
 * `notify`: değer aynı olsa da aboneleri uyarır (sessiz atamadan sonra, işleme tamamlanınca).
 */
export function setExpertScope(next, { silent = false, notify = false } = {}) {
  const a = scope
  const b = next
    ? {
        userId: next.userId ?? null,
        projectId: next.projectId ?? null,
        profile: next.profile ?? null,
        projectModules: cleanModules(next.projectModules),
      }
    : null
  const same =
    a === b ||
    (a &&
      b &&
      a.userId === b.userId &&
      a.projectId === b.projectId &&
      a.profile === b.profile &&
      JSON.stringify(a.projectModules) === JSON.stringify(b.projectModules))
  if (!same) scope = b
  if ((!same && !silent) || notify) emit()
}
export const getExpertScope = () => scope
export const expertVersion = () => version

export function subscribeExpertModules(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** { <modül>: boolean } süzgeci: bilinmeyen anahtar ve boolean olmayan değer atılır. */
function cleanModules(v) {
  const out = {}
  if (v && typeof v === 'object' && !Array.isArray(v))
    for (const key of EXPERT_MODULE_KEYS) if (typeof v[key] === 'boolean') out[key] = v[key]
  return out
}

/** Saklanan seçimler: { <modül>: true | false } (yalnız varsayılandan sapanlar tutulur). */
export function readExpertModules(userId, projectId) {
  return cleanModules(readPref(userId, prefName(projectId), {}))
}

// Profil ve ekip varsayılanı yalnız kapsamdaki (etkin) projeye uygulanır: başka projeninki bilinmez,
// orada her projede açık gelenler geçerlidir.
const scopedDefault = (projectId, key) =>
  projectId === scope.projectId
    ? (scope.projectModules?.[key] ?? defaultModuleOn(scope.profile, key))
    : ALWAYS_DEFAULT_MODULES.includes(key)

/** Ekip (proje) varsayılanı: sunucudaki proje ayarı, yoksa profil varsayılanı. Kapsam yoksa false. */
export function teamDefaultOn(projectId, key) {
  if (!scope) return false
  return scopedDefault(projectId || scope.projectId, key)
}

/** Kullanıcının bu modülde kendi seçimi var mı (ekip varsayılanından sapıyor mu)? */
export function hasOwnModuleChoice(projectId, key) {
  if (!scope) return false
  return typeof readExpertModules(scope.userId, projectId || scope.projectId)[key] === 'boolean'
}

/**
 * PATCH /expert-modules gövdesi için yeni proje değeri: `key` modülünün ekip varsayılanı `on` olur.
 * Yalnız profil varsayılanından sapmalar tutulur; sapma kalmazsa null.
 */
export function nextProjectModules(current, profile, key, on) {
  const next = { ...cleanModules(current) }
  if (Boolean(on) === defaultModuleOn(profile, key)) delete next[key]
  else next[key] = Boolean(on)
  return Object.keys(next).length ? next : null
}

/** Ekip varsayılanı değişince kapsamı hemen günceller (sunucu yanıtı; proje listesi sonra tazelenir). */
export function setScopedProjectModules(projectId, projectModules) {
  if (!scope || projectId !== scope.projectId) return
  setExpertScope({ ...scope, projectModules }, { notify: true })
}

/** Kullanıcının bu modüldeki kendi seçimini siler (ekip varsayılanına döner). */
export function clearModuleChoice(projectId, key) {
  if (!scope) return
  const pid = projectId || scope.projectId
  const next = { ...readExpertModules(scope.userId, pid) }
  if (!(key in next)) return
  delete next[key]
  writePref(scope.userId, prefName(pid), next)
  if (typeof window === 'undefined') emit()
}

/**
 * Modül bu projede açık mı? Kapsam yokken (kabuk kurulmamış) her modül açıktır; kapsam varken kullanıcının
 * saklanan seçimi, seçim yoksa proje profilinin varsayılanı geçerlidir (çoğu modül için KAPALI).
 */
export function isModuleOn(projectId, key) {
  if (!scope) return true
  const pid = projectId || scope.projectId
  return readExpertModules(scope.userId, pid)[key] ?? scopedDefault(pid, key)
}

/** Etkin projedeki tüm modüllerin durumu: { <modül>: boolean }. */
export function expertModuleMap(projectId) {
  const out = {}
  for (const key of EXPERT_MODULE_KEYS) out[key] = isModuleOn(projectId, key)
  return out
}

/** Modülü açar / kapatır (kullanıcı + proje başına). Kapsam yoksa yazmaz. */
export function setModuleOn(projectId, key, on) {
  if (!scope || !EXPERT_MODULE_KEYS.includes(key)) return
  const pid = projectId || scope.projectId
  const next = { ...readExpertModules(scope.userId, pid) }
  if (Boolean(on) === scopedDefault(pid, key)) delete next[key]
  else next[key] = Boolean(on)
  writePref(scope.userId, prefName(pid), next)
  if (typeof window === 'undefined') emit()
}
