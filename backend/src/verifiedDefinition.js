// ============================================================================
//  verifiedDefinition.js — 50 madde (37): "dogrulanmis gereksinim"in TEK tanimi.
//
//  Bir gereksinim kendi basina "dogrulandi" isaretlenmez. Dogrulama, onu DOGRULAYAN
//  kayitlardan turetilir; kural cascade.js (recomputeStatusesBulk) icinde TEK yerde
//  uygulanir ve sonucu Requirement.status alanina yazilir:
//    - dogrulama sayilan bag tipleriyle (veri modeli: countsAsVerification) bagli,
//      silinmemis test maddelerinin EN SON gecerli kosum hukmu (testRuns.js) esas alinir;
//    - hepsi 'Passed' ve hicbir bag SUPHELI degil       -> 'Approved'  (= Dogrulandi)
//    - en az biri 'Failed'                              -> 'Rejected'  (= Dogrulama basarisiz)
//    - bagli test yok ya da sonuc bekleniyor / supheli  -> 'In Review' (= Dogrulanmadi)
//    - planlanan yontemi A / I / D / C iceren gereksinimde dogrulama faaliyetleri de
//      hesaba katilir (verificationActivityPolicy.js plannedActivityStatuses).
//  Dogrulama matrisi (chainReports.js verificationRows: 'Verified' = tum dogrulayanlar
//  'Passed', supheli sayilmaz) ve Test Kapsami Raporu (frontend utils/verification.js
//  buildVerificationIndex: VERIFIED) ayni kurali canli hesaplar; olcumler, proje karti
//  yuzdesi ve bu tanimi kullanan her sayac kaskadin yazdigi alani okur:
//    verified  <=>  Requirement.status = VERIFIED_STATUS ('Approved')
//  Onay (approvalStatus) bir TANIM onayidir, dogrulama DEGILDIR; karistirilmaz.
//  Belge haritasindaki "verifies" kapsamasi (documentLinkCoverage.js) bir BAG kapsamasidir
//  (dogrulayan madde var mi), dogrulama sonucunu olcmez; bu tanimin yerine gecmez.
// ============================================================================

/** Kaskadin "dogrulandi" icin yazdigi gereksinim durumu. */
export const VERIFIED_STATUS = 'Approved';

/** SQL kosulu (tablo takma adi verilebilir). Sabit metin: kullanici girdisi icermez. */
export const verifiedSql = (alias = '') => `${alias ? `${alias}.` : ''}status = '${VERIFIED_STATUS}'`;

/** Bellekteki gereksinim satiri dogrulanmis mi? */
export const isVerifiedRequirement = (r) => r?.status === VERIFIED_STATUS;
