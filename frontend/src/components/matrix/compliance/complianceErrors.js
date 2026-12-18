// ============================================================================
//  complianceErrors.js — Uyum (Teknik İster Doğrulama) hücre düzenleyicilerinin SAF kuralları.
//  Uyum matrisi sayfası ve ileride Bağ matrisi aynı kuralları buradan kullanır:
//    * sunucu hata kodu -> hatanın gösterileceği alan (FIELD_OF_ERROR)
//    * hata -> ele alma biçimi (sürüm çakışması / alan hatası / genel)
//    * PUT /compliance/:requirementId gövdesi (expectedVersion ZORUNLU)
//    * PATCH /compliance toplu öğeleri (requirementId'ye göre TEKİLLEŞTİRİLİR, en çok 500)
//  Burada ağ yoktur; iş kuralı (kanıt / açıklama zorunluluğu) yalnız sunucudadır.
// ============================================================================

/** Sunucu hata kodunu hangi alanın altında göstereceğimiz. */
export const FIELD_OF_ERROR = Object.freeze({
  COMPLIANCE_EVIDENCE_REQUIRED: 'justification',
  REMARK_REQUIRED: 'remark',
})

/** Sunucunun toplu uyum güncellemesinde kabul ettiği en çok öğe (backend compliance.js BULK_MAX). */
export const COMPLIANCE_BULK_MAX = 500

/** Uyarı kodu -> rozet tonu. */
export const COMPLIANCE_WARN_TONE = Object.freeze({
  COMPLIANT_WITHOUT_EVIDENCE: 'err',
  REMARK_REQUIRED: 'err',
  NOT_ASSESSED: 'info',
  NO_SATISFYING_REQUIREMENT: 'warn',
  SOURCE_REMOVED: 'warn',
})
export const COMPLIANCE_WARN_CODES = Object.freeze(Object.keys(COMPLIANCE_WARN_TONE))

/** Hata kodunun bağlı olduğu alan ('justification' | 'remark') ya da null. */
export function complianceErrorField(err) {
  return (err && FIELD_OF_ERROR[err.code]) || null
}

/**
 * Kayıt hatası nasıl ele alınır:
 *   'conflict' -> VERSION_CONFLICT: satır yeniden yüklenir, kullanıcının girdiği değerler (taslak) korunur
 *   'editor'   -> alan hatası ya da düzenleyiciden gelen kayıt: düzenleyici taslak + hatayla açılır
 *   'banner'   -> diğer: sayfa üstünde genel hata
 */
export function complianceFailureKind(err, { fromEditor = false } = {}) {
  if (err?.code === 'VERSION_CONFLICT') return 'conflict'
  if (complianceErrorField(err) || fromEditor) return 'editor'
  return 'banner'
}

/**
 * PUT /compliance/:requirementId gövdesi: dört alanın tamamı + satırın sürümü (expectedVersion).
 * `patch` yalnız değişen alanları taşıyabilir; verilmeyen alan satırdaki değerde kalır.
 * `responsibleId: null` sorumluyu kaldırır; boş metin null'a çevrilir.
 */
export function complianceBody(compliance = {}, patch = {}) {
  const c = compliance || {}
  const resp = patch.responsibleId !== undefined ? patch.responsibleId : c.responsibleId
  return {
    status: patch.status ?? c.status,
    justification: patch.justification ?? c.justification ?? '',
    remark: patch.remark ?? c.remark ?? '',
    responsibleId: resp || null,
    expectedVersion: c.version ?? 0,
  }
}

/** Seçimdeki benzersiz madde kimlikleri (ilk görülme sırası korunur; zincir satırları aynı maddeyi tekrarlayabilir). */
export function uniqueRequirementIds(ids) {
  const out = []
  const seen = new Set()
  for (const id of ids || []) {
    if (id == null || id === '' || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/**
 * PATCH /compliance öğeleri. `status` / `responsibleId` ('__none' = sorumluyu kaldır) yalnız seçildiyse gider.
 * `versionOf(id)` maddenin uyum kaydı sürümünü verir (bilinmiyorsa 0).
 */
export function buildComplianceBulkItems(ids, versionOf, { status = '', responsibleId = '' } = {}) {
  return uniqueRequirementIds(ids).map((id) => {
    const it = { requirementId: id, expectedVersion: versionOf?.(id) ?? 0 }
    if (status) it.status = status
    if (responsibleId) it.responsibleId = responsibleId === '__none' ? null : responsibleId
    return it
  })
}
