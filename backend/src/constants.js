// Madde türü verinin yapısını belirtir. Hiyerarşiyi doküman haritası belirler.
export const REQ_TYPE = Object.freeze({ GENERIC: 'Requirement' });
export const TEST_TYPE = Object.freeze({ GENERIC: 'Test' });
export const REQ_TYPES = Object.freeze(Object.values(REQ_TYPE));
export const TEST_TYPES = Object.freeze(Object.values(TEST_TYPE));

// --- Bilesen agaci derinligi (Issue #135) -------------------------------------
//  PBS agacinin dugumleri ayni zamanda URUN kirilimidir (bkz. "Bilesenler"
//  sayfasi, #129). Parca No tutarlilik raporu bu siniri asan dallari MAX_DEPTH
//  ihlali olarak bildirir — tree.js MAX_DEPTH ile ayni koruma mantigi.
export const MAX_COMPONENT_DEPTH = 20;

// --- Roller -------------------------------------------------------------------
//  PM rolunun DISPLAY adi (SystemRole 'pm' adi ile ayni). Asama 0: yetki
//  tespiti YALNIZ User.roleKey ile yapilir; bu sabit yetki VERMEZ, yalnizca
//  serbest metin `role` alanina yazilmasi yasak (rezerve) adlardan biridir
//  (bkz. systemRoles.js isReservedRoleName).
export const PM_ROLE = 'Proje Yöneticisi';

export const PRIORITY = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
export const STATUS = {
  DRAFT: 'Draft',
  IN_REVIEW: 'In Review',
  APPROVED: 'Approved', // Passed
  REJECTED: 'Rejected', // Failed
};
// --- K7 (TRC-07/08/22, DOM-01): iki ayri eksen ------------------------------
//  INCELEME/ONAY ekseni : approvalStatus ('Pending' | 'Approved') + locked —
//                         test TANIMININ (adimlar, beklenen sonuclar) onayi.
//  DOGRULAMA ekseni     : TestCase.verificationStatus — en son GECERLI
//                         kosumdan (TestRun) turetilir; oy ASLA hukum uretmez.
//  TestCase.status eski alandir; verificationStatus'un aynasidir
//  (LEGACY_TEST_STATUS_OF). Requirement.status zaten dogrulama eksenidir
//  (bagli testlerin hukmunden turetilir, bkz. cascade.js).
export const VERIFICATION_METHOD = {
  INSPECTION: 'Inspection',
  ANALYSIS: 'Analysis',
  DEMONSTRATION: 'Demonstration',
  TEST: 'Test',
};
export const VERIFICATION_METHODS = Object.values(VERIFICATION_METHOD);
export const RUN_RESULT = { PASSED: 'Passed', FAILED: 'Failed', BLOCKED: 'Blocked' };
export const RUN_RESULTS = Object.values(RUN_RESULT);
// Adim bazli sonuc: kosum sonucuna ek olarak 'Not Run' (adim atlandi).
export const STEP_RESULTS = [...RUN_RESULTS, 'Not Run'];
export const VERIFICATION_STATUS = {
  PROVISIONAL: 'Provisional',
  NOT_RUN: 'Not Run',
  PASSED: 'Passed',
  FAILED: 'Failed',
  BLOCKED: 'Blocked',
  STALE: 'Stale',
};
export const VERIFICATION_STATUSES = Object.values(VERIFICATION_STATUS);
/** Dogrulama hukmu -> eski TestCase.status degeri. */
export const LEGACY_TEST_STATUS_OF = (verdict) =>
  verdict === 'Passed' ? 'Approved' : verdict === 'Failed' ? 'Rejected' : 'In Review';

export const DAL = { A: 'DAL A', B: 'DAL B', C: 'DAL C', D: 'DAL D', E: 'DAL E' };

// --- Clearance (ABAC, Issue #102) ---------------------------------------------
//  DORT sinif: 1-Tasnif Dışı · 2-Hizmete Özel · 3-Gizli · 4-Çok Gizli. 5 yalniz eski kayit / yonetici
//  hesaplari icin kalan ust seviyedir ("Çok Gizli" gosterilir, arayuzde secilmez). (savunma projelerinde
//  1-5 standarttir). Backend yalnizca sinir dogrulamasi yapar; etiketler
//  frontend i18n'de tutulur.
export const MIN_CLEARANCE_LEVEL = 1;
export const MAX_CLEARANCE_LEVEL = 5;

/** clearanceLevel icin gecerli aralik: 1..5 tam sayi. */
export function isValidClearanceLevel(value) {
  return Number.isInteger(value) && value >= MIN_CLEARANCE_LEVEL && value <= MAX_CLEARANCE_LEVEL;
}

export const LINK_TYPE = {
  SATISFIES: 'Satisfies',
  VERIFIES: 'Verifies',
  ASSIGNED_TO: 'Assigned To',
};

/** Gecerli (saklanan) bag tipi degerleri. Bilinmeyen tip -> 400 (Y-11). */
export const LINK_TYPES = Object.freeze(Object.values(LINK_TYPE));

// Faz 0 (Y-7): GORUNEN bag adlari. Saklanan deger (LINK_TYPE) kimlik/denetim
// geregi DEGISMEZ — ozellikle sozluk bagi 'Assigned To' olarak saklanmaya ve
// ReqIF/Excel'e oyle yazilmaya devam eder; arayuz bu etiketi gosterir.
// Frontend GET /api/taxonomy ile okur.
export const LINK_TYPE_LABELS = Object.freeze({
  [LINK_TYPE.SATISFIES]: { tr: 'Karşılar', en: 'Satisfies' },
  [LINK_TYPE.VERIFIES]: { tr: 'Doğrular', en: 'Verifies' },
  [LINK_TYPE.ASSIGNED_TO]: { tr: 'Terim Kullanımı', en: 'Uses Term' },
});

// Mevcut kimlikler korunur. Yeni kodlar madde türünden bağımsız birer sıra taşır.
export const DEFAULT_CODE_PREFIX = 'PROJ';
export const TYPE_SUFFIX = { [REQ_TYPE.GENERIC]: 'REQ', [TEST_TYPE.GENERIC]: 'TC', glossary: 'GLO' };
export const prefixFor = (codePrefix, type) => (codePrefix || DEFAULT_CODE_PREFIX) + '-' + (TYPE_SUFFIX[type] || 'GEN');
export const SATISFIES_PARENT_OF = { [REQ_TYPE.GENERIC]: REQ_TYPE.GENERIC };
export const SATISFIES_ALLOWED_PARENTS = { [REQ_TYPE.GENERIC]: REQ_TYPES };
export const VERIFIES_TARGET_TYPES = { [TEST_TYPE.GENERIC]: REQ_TYPES };
export const ASSIGNABLE_REQ_TYPES = REQ_TYPES;
export const COVERABLE_TYPES = REQ_TYPES;

export function componentKeyOf(entityType) {
  if (entityType === 'requirement') return 'req-system';
  if (entityType === 'glossary') return 'glossary';
  return 'test-system';
}
