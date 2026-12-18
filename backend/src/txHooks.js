// ============================================================================
//  txHooks.js — proje transaction'inin sonunda (commit oncesi, ayni tx) calisan
//  kancalar. Belge onayi (documentRounds.js) gecersizlenen onaylarin
//  bildirimlerini buradan yazar: DB tetikleyicisi kararlari isaretler, kanca
//  ayni transaction'da bildirimi ve denetim kaydini ekler.
// ============================================================================
const finalizers = [];

/** @param {(tx: object) => Promise<void>} fn */
export function addTxFinalizer(fn) {
  if (!finalizers.includes(fn)) finalizers.push(fn);
}

export async function finalizeProjectTx(tx) {
  for (const fn of finalizers) await fn(tx);
}
