// 2b-2: sunucunun "atlandı" nedenlerini (skipReasonOf, backend/src/bulkEdit.js) okunur metne çevirir.
// Kodlar makine-okurdur; metin arayüz dilindedir. Bilinmeyen kod sunucu iletisine düşer.
const KEYS = {
  APPROVAL_LOCKED: 'tbl2.reason.APPROVAL_LOCKED',
  ITEM_LOCKED: 'tbl2.reason.ITEM_LOCKED',
  PERMISSION_DENIED: 'tbl2.reason.PERMISSION_DENIED',
  VERSION_CONFLICT: 'tbl2.reason.VERSION_CONFLICT',
  NOT_FOUND: 'tbl2.reason.NOT_FOUND',
  CLEARANCE_DOWNGRADE: 'tbl2.reason.CLEARANCE_DOWNGRADE',
  INVALID_FOR_TYPE: 'tbl2.reason.INVALID_FOR_TYPE',
  INVALID_VALUE: 'tbl2.reason.INVALID_VALUE',
  LOCKED_PARENT: 'tbl2.reason.LOCKED_PARENT',
  PARENT_REQUIRED: 'tbl2.reason.PARENT_REQUIRED',
  ERROR: 'tbl2.reason.ERROR',
  // 13 §14.1: toplu yollarda Değişiklik Talebi kapısı.
  CHANGE_REQUEST_REQUIRED: 'p7.reason.CHANGE_REQUEST_REQUIRED',
  CHANGE_REQUEST_SCOPE: 'p7.reason.CHANGE_REQUEST_SCOPE',
  CHANGE_REQUEST_NOT_IMPLEMENTABLE: 'p7.reason.CHANGE_REQUEST_NOT_IMPLEMENTABLE',
  CHANGE_REQUEST_NOT_FOUND: 'p7.reason.CHANGE_REQUEST_NOT_FOUND',
  WORKFLOW_LOCKED: 'p7.reason.WORKFLOW_LOCKED',
  // Aşama 6 (14 §11.3): alt ağaçla çoğaltma satır nedenleri.
  HIDDEN_DESCENDANTS: 'p6.reason.HIDDEN_DESCENDANTS',
  SUBTREE_TOO_LARGE: 'p6.reason.SUBTREE_TOO_LARGE',
  SUBTREE_TOO_DEEP: 'p6.reason.SUBTREE_TOO_DEEP',
  IN_SELECTED_SUBTREE: 'p6.reason.IN_SELECTED_SUBTREE',
}

/** Bir sonuç satırı { code, message, holder } için okunur neden. */
export function skipReasonText(r, t) {
  const key = KEYS[r?.code]
  if (!key) return r?.message || t('tbl2.reason.ERROR')
  if (r.code === 'ITEM_LOCKED') return t(key, { name: r.holder?.name || '?' })
  if (r.code === 'INVALID_VALUE' && r.message) return `${t(key)} ${r.message}`
  return t(key)
}

/** Hata nesnesinden (apiClient.toError) hücre/satır düzenleme nedeni. */
export function errorReason(err) {
  return { code: err?.code || null, message: err?.message || '', holder: err?.data?.holder || null }
}
