// ============================================================================
//  changeReason.js — Gözden geçirmeye gönderilmiş dokümanda değişikliğin nedenini
//  sorar. Servis katmanı (apiClient) bileşen bilmez; pencereyi <ChangeReasonHost/> açar.
// ============================================================================
let asker = null

/** Soruyu gösterecek işlev: `(options) => Promise<string|null>`. Dönen işlev kaydı kaldırır. */
export function setChangeReasonAsker(fn) {
  asker = fn
  return () => {
    if (asker === fn) asker = null
  }
}

/**
 * Yazılan nedeni döndürür. Kullanıcı vazgeçerse ya da pencere bağlı değilse null.
 * `options`: { title, itemLabel, warning, hint, placeholder, confirmLabel, initialReason }
 */
export async function askChangeReason(options = {}) {
  return (await asker?.(options)) || null
}
