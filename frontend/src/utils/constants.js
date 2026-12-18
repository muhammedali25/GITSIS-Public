// ============================================================================
//  constants.js
//  Uygulama genelinde kullanilan sabit deger setleri (enum benzeri).
//  Tum dropdown / filtre / rozet bilesenleri bu tek kaynaktan beslenir.
// ============================================================================

// Kimlik ve yetki anahtarları belge adından veya düzeyinden türetilmez.
export const REQ_TYPE = { GENERIC: 'Requirement' }
export const TEST_TYPE = { GENERIC: 'Test' }
export const REQ_TYPES = [REQ_TYPE.GENERIC]
export const HIERARCHY_REQ_TYPES = REQ_TYPES
export const TEST_TYPES = [TEST_TYPE.GENERIC]

// Bunlar yalnız uç türleridir. İzin ve yön doğrudan belge bağına bağlıdır.
// İzlenebilirlik bağı tek başına ürün ağacında üst seçmez.
export const SATISFIES_PARENT_OF = { [REQ_TYPE.GENERIC]: REQ_TYPE.GENERIC }
export const SATISFIES_ALLOWED_PARENTS = { [REQ_TYPE.GENERIC]: REQ_TYPES }
export const SATISFIES_CHILD_TYPES = { [REQ_TYPE.GENERIC]: REQ_TYPES }
export const VERIFIES_TARGET_TYPES = { [TEST_TYPE.GENERIC]: REQ_TYPES }
export const ASSIGNABLE_REQ_TYPES = REQ_TYPES

// --- Gereksinim alani / disiplini (Category / Domain) -----------------------
export const CATEGORY = {
  HMI: 'Arayüz / HMI',
  SOFTWARE: 'Yazılım / Kontrol',
  HARDWARE: 'Donanım',
  DATABASE: 'Veritabanı',
  SERVER: 'Sunucu / Altyapı',
  COMMS: 'Haberleşme',
  SAFETY: 'Güvenlik / Emniyet',
  PERFORMANCE: 'Performans',
  GENERAL: 'Genel',
}
export const CATEGORIES = Object.values(CATEGORY)

// Parca No varsayilan bicimi (backend partNo.js DEFAULT_PART_NO_FORMAT).
export const DEFAULT_PART_NO_FORMAT = 'NNN.NN.NNN'

export const TYPE_SUFFIX = {
  [REQ_TYPE.GENERIC]: 'REQ',
  [TEST_TYPE.GENERIC]: 'TC',
  glossary: 'GLO',
}

// --- Oncelik ----------------------------------------------------------------
export const PRIORITY = {
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
}
export const PRIORITIES = Object.values(PRIORITY)

// --- Durum ------------------------------------------------------------------
export const STATUS = {
  DRAFT: 'Draft',
  IN_REVIEW: 'In Review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
}
export const STATUSES = Object.values(STATUS)

// --- DO-178C Tasarim Guvence Seviyeleri (DAL) -------------------------------
export const DAL = {
  A: 'DAL A',
  B: 'DAL B',
  C: 'DAL C',
  D: 'DAL D',
  E: 'DAL E',
}
export const DAL_LEVELS = Object.values(DAL)

// DAL kritiklik agirligi (A en kritik). Kapsam raporunda siralama icin.
export const DAL_WEIGHT = {
  [DAL.A]: 5,
  [DAL.B]: 4,
  [DAL.C]: 3,
  [DAL.D]: 2,
  [DAL.E]: 1,
}

// --- Izlenebilirlik bag tipleri ---------------------------------------------
//  DO-178C izlenebilirlik yonu (DEPOLAMA YONU sabittir):
//    fromId = UST seviye / dogrulanan gereksinim   (parent)
//    toId   = ALT seviye nesne (satisfier / test)  (child)
//
export const LINK_TYPE = {
  SATISFIES: 'Satisfies',
  VERIFIES: 'Verifies',
  ASSIGNED_TO: 'Assigned To',
}
export const LINK_TYPES = Object.values(LINK_TYPE)

export const COVERABLE_TYPES = REQ_TYPES
export const SATISFY_REQUIRED_TYPES = []

// --- Renk / stil eslemeleri (Tailwind sinif setleri) ------------------------
export const STATUS_STYLES = {
  [STATUS.DRAFT]:
    'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  [STATUS.IN_REVIEW]:
    'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60',
  [STATUS.APPROVED]:
    'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60',
  [STATUS.REJECTED]:
    'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/60',
}

export const PRIORITY_STYLES = {
  [PRIORITY.HIGH]:
    'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/60',
  [PRIORITY.MEDIUM]:
    'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60',
  [PRIORITY.LOW]:
    'bg-sky-100 text-sky-800 ring-sky-300 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800/60',
}

export const TYPE_STYLES = {
  [REQ_TYPE.GENERIC]:
    'bg-indigo-100 text-indigo-800 ring-indigo-300 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800/60',
  [TEST_TYPE.GENERIC]:
    'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60',
  // Sozluk terimi
  'Glossary Term':
    'bg-cyan-100 text-cyan-800 ring-cyan-300 dark:bg-cyan-950/50 dark:text-cyan-300 dark:ring-cyan-800/60',
}

export const DAL_STYLES = {
  [DAL.A]: 'bg-rose-600 text-white ring-rose-700',
  [DAL.B]: 'bg-orange-500 text-white ring-orange-600',
  [DAL.C]: 'bg-amber-500 text-white ring-amber-600',
  [DAL.D]: 'bg-emerald-500 text-white ring-emerald-600',
  [DAL.E]: 'bg-slate-400 text-white ring-slate-500',
}

export const CATEGORY_STYLES = {
  [CATEGORY.HMI]:
    'bg-pink-100 text-pink-800 ring-pink-300 dark:bg-pink-950/50 dark:text-pink-300 dark:ring-pink-800/60',
  [CATEGORY.SOFTWARE]:
    'bg-brand-100 text-brand-800 ring-brand-300 dark:bg-brand-900/40 dark:text-brand-300 dark:ring-brand-800/60',
  [CATEGORY.HARDWARE]:
    'bg-teal-100 text-teal-800 ring-teal-300 dark:bg-teal-950/50 dark:text-teal-300 dark:ring-teal-800/60',
  [CATEGORY.DATABASE]:
    'bg-indigo-100 text-indigo-800 ring-indigo-300 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800/60',
  [CATEGORY.SERVER]:
    'bg-cyan-100 text-cyan-800 ring-cyan-300 dark:bg-cyan-950/50 dark:text-cyan-300 dark:ring-cyan-800/60',
  [CATEGORY.COMMS]:
    'bg-sky-100 text-sky-800 ring-sky-300 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800/60',
  [CATEGORY.SAFETY]:
    'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/60',
  [CATEGORY.PERFORMANCE]:
    'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60',
  [CATEGORY.GENERAL]:
    'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
}

// Dashboard kirilim cubuklari icin sade kategori renkleri.
export const CATEGORY_BAR = {
  [CATEGORY.HMI]: 'bg-pink-500',
  [CATEGORY.SOFTWARE]: 'bg-brand-500',
  [CATEGORY.HARDWARE]: 'bg-teal-500',
  [CATEGORY.DATABASE]: 'bg-indigo-500',
  [CATEGORY.SERVER]: 'bg-cyan-500',
  [CATEGORY.COMMS]: 'bg-sky-500',
  [CATEGORY.SAFETY]: 'bg-rose-500',
  [CATEGORY.PERFORMANCE]: 'bg-amber-500',
  [CATEGORY.GENERAL]: 'bg-slate-400',
}

// ---------------------------------------------------------------------------
export const REQ_PAGES = {
  'req-system': {
    key: 'req-system',
    lockedType: REQ_TYPE.GENERIC,
    typeOptions: REQ_TYPES,
  },
}

export const TEST_PAGES = {
  'test-system': {
    key: 'test-system',
    lockedType: TEST_TYPE.GENERIC,
    verifiesTypes: REQ_TYPES,
  },
}

//  BASELINE MODULLERI (Issue #128)
//  DOORS'ta baseline MODUL (dokuman) seviyesinde alinir. Buradaki karsiligi
//  sol menu sayfasidir: REQ_PAGES + TEST_PAGES + Sozluk. Liste backend'deki
//  src/modules.js MODULE_KEYS ile BIREBIR AYNI SIRADA olmalidir — kapsam
//  secimi aynen bu anahtarlarla gonderilir.
// ---------------------------------------------------------------------------
export const BASELINE_MODULES = [
  ...Object.values(REQ_PAGES).map((p) => ({ key: p.key, group: 'req' })),
  ...Object.values(TEST_PAGES).map((p) => ({ key: p.key, group: 'test' })),
  { key: 'glossary', group: 'other' },
]

export const BASELINE_MODULE_KEYS = BASELINE_MODULES.map((m) => m.key)

// Oturum acan kullanici (auth katmani MVP'de yok; tek kullanici simulasyonu).
export const CURRENT_USER = 'gitsis.user'
