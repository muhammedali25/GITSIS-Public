// ============================================================================
//  reportLabels.js — Faz 1 duzeltmesi: dis aktarimlarda (XLSX / DOCX) listeli
//  degerlerin TEK etiket tablosu (TR/EN). JSON yanitlari ham anahtari korur;
//  yalniz dis aktarim hucreleri etiketlenir. Bilinmeyen anahtar oldugu gibi
//  doner (veri kaybolmaz).
// ============================================================================
import { METHOD_LABELS } from './chainCommon.js';

export const ENUM_LABELS = {
  method: METHOD_LABELS,
  // Kayitli gereksinim durumu (Requirement.status) DOGRULAMA sonucudur, onay degildir
  // (onay ekseni asagidaki `approval` grubudur). Eski 'Draft' da "bekliyor" sayilir.
  requirementStatus: {
    Draft: { tr: 'Doğrulanmayı bekliyor', en: 'Awaiting verification' },
    'In Review': { tr: 'Doğrulanmayı bekliyor', en: 'Awaiting verification' },
    Approved: { tr: 'Doğrulandı', en: 'Verified' },
    Rejected: { tr: 'Doğrulama başarısız', en: 'Verification failed' },
  },
  // Test dogrulama hukmu (TestCase.verificationStatus) + supheli bag
  testVerdict: {
    'Not Run': { tr: 'Koşulmadı', en: 'Not run' },
    Provisional: { tr: 'Ön koşum', en: 'Preliminary run' },
    Passed: { tr: 'Geçti', en: 'Passed' },
    Failed: { tr: 'Kaldı', en: 'Failed' },
    Blocked: { tr: 'Engellendi', en: 'Blocked' },
    Stale: { tr: 'Eskidi', en: 'Stale' },
    Suspect: { tr: 'Şüpheli', en: 'Suspect' },
  },
  // Onay ekseni (approvalStatus): oylamayla belirlenir; eski `status` aynasindan AYRIDIR.
  approval: {
    Pending: { tr: 'Onay bekliyor', en: 'Pending' },
    Approved: { tr: 'Onaylandı', en: 'Approved' },
    Rejected: { tr: 'Reddedildi', en: 'Rejected' },
  },
  // Gereksinim bazinda toplanmis dogrulama (verificationRows().verification)
  verification: {
    Verified: { tr: 'Doğrulandı', en: 'Verified' },
    'Partially Verified': { tr: 'Kısmen doğrulandı', en: 'Partially verified' },
    Failed: { tr: 'Başarısız', en: 'Failed' },
    'Not Verified': { tr: 'Doğrulanmadı', en: 'Not verified' },
  },
  requirementType: {
    Requirement: { tr: 'Gereksinim', en: 'Requirement' },
  },
  testType: {
    Test: { tr: 'Test', en: 'Test' },
  },
  // Uyum matrisi uyarilari (compliance warnings)
  warning: {
    COMPLIANT_WITHOUT_EVIDENCE: { tr: 'Uyumlu ama kanıt yok', en: 'Compliant without evidence' },
    REMARK_REQUIRED: { tr: 'Açıklama gerekli', en: 'Remark required' },
    NOT_ASSESSED: { tr: 'Değerlendirilmedi', en: 'Not assessed' },
    NO_SATISFYING_REQUIREMENT: { tr: 'Karşılayan gereksinim yok', en: 'No satisfying requirement' },
    SOURCE_REMOVED: { tr: 'Kaynak maddesi kaldırıldı', en: 'Source clause removed' },
  },
  // Ozet sayfasi metrik adlari
  metric: {
    requirements: { tr: 'Gereksinim sayısı', en: 'Requirements' },
    noMethod: { tr: 'Yöntemi olmayan', en: 'Without method' },
    noVerifyingItem: { tr: 'Doğrulayan maddesi olmayan', en: 'Without verifying item' },
    clauses: { tr: 'Başlangıç gereksinimleri', en: 'Starting requirements' },
    clausesWithoutSystem: { tr: 'Alt bağlantısı olmayan başlangıçlar', en: 'Starts without child requirements' },
    systemWithoutSubsystem: {
      tr: 'Başka alt bağlantısı olmayan ilk alt gereksinimler',
      en: 'Direct children without further requirements',
    },
    leavesWithoutTest: { tr: 'Testi olmayan uç gereksinim', en: 'Leaf requirements without test' },
    rows: { tr: 'Satır sayısı', en: 'Rows' },
  },
};

/** group/key -> etiket; bilinmeyen/bos anahtar oldugu gibi (bos -> ''). */
export function enumLabel(group, key, lang = 'tr') {
  if (key === null || key === undefined || key === '') return '';
  const l = ENUM_LABELS[group]?.[key];
  return l ? l[lang === 'en' ? 'en' : 'tr'] : String(key);
}

/** Bir 'Ad: N' satiri icin on ek etiketli ozet adi. */
export const prefixed = (tr, en, lang) => (lang === 'en' ? en : tr);

/**
 * Madde tipi etiketi: yerlesik tipler reportLabels'tan, ozel tipler veri modelinden
 * (`model.itemType(key)` adi); bilinmeyen anahtar oldugu gibi doner.
 */
export function itemTypeLabel(model, type, lang = 'tr') {
  if (!type) return '';
  if (ENUM_LABELS.requirementType[type]) return enumLabel('requirementType', type, lang);
  if (ENUM_LABELS.testType[type]) return enumLabel('testType', type, lang);
  const t = model?.itemType?.(type);
  return t ? (lang === 'en' ? t.nameEn : t.nameTr) || type : type;
}
