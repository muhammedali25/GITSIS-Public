// ============================================================================
//  itemUpdaters.js — Faz 2 (IP-2.4): ogelerin NORMAL guncelleme yollarinin
//  kaydi. Degisiklik onerisi kabul edildiginde ayri bir yazma yolu YOKTUR:
//  oneri, PUT /requirements/:id, PUT /testcases/:id ve PATCH .../nodes/:id ile
//  AYNI fonksiyondan gecer (dogrulama, kilitler, surum, gecmis, oy sifirlama
//  APPROVAL_RESET, supheli isaretleme, duzenleme kilidi denetimi, denetim).
//
//  Sozlesme:
//    updater(req, pid, id, body, { tx?, proposalId?, proposalLabel? })
//      -> { row, changed:boolean, contentChanged:boolean, post: () => Promise<void> }
//  `tx` verilirse guncelleme cagiranin transaction'inda (proje kilidi altinda)
//  yapilir ve cagiran, transaction bittikten SONRA `post()`u cagirir (kaskad).
//  `tx` verilmezse fonksiyon kendi proje transaction'ini acar ve post'u calistirir.
// ============================================================================
const registry = new Map();

export function registerItemUpdater(entityType, fn) {
  registry.set(entityType, fn);
}

export function itemUpdater(entityType) {
  const fn = registry.get(entityType);
  if (!fn) throw new Error(`Guncelleme yolu kayitli degil: ${entityType}`);
  return fn;
}
