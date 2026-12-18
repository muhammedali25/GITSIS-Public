// ============================================================================
//  textProviders.js — Faz 1 (IP-1.5): metin saglayicisi takma noktasi.
//
//  Belge Kutuphanesi metni yukleme aninda metin katmanindan (documentText.js)
//  BIR KEZ cikarir. Taranmis PDF / goruntu icin metin katmani yoktur: madde
//  cikarma onerisi `ocr_required` durumunda kalir ve OCR_REQUIRED doner.
//
//  OCR ayri bir is paketidir (kapali ag: yerel motor, orn. Tesseract). Motor
//  hazir oldugunda tek yapilacak sey bir saglayici kaydetmektir:
//
//    registerOcrProvider({
//      name: 'tesseract',
//      async recognize({ buffer, ext, fileName, languages }) {
//        return { text: '...', pages: ['sayfa 1 metni', ...] };   // pages istege bagli
//      },
//    });
//
//  Yerel Tesseract saglayicisi: ocrProvider.js (initOcr ile kaydedilir). Sonuc ek
//  alanlari: pageInfo[{page,source,confidence,lowConfidence}], meanConfidence,
//  lowConfidencePages, pagesTotal, pagesOcr, engine. Saglayici `async: true`
//  isaretliyse uzun surer: ingestion.js cagrisi bir ARKA PLAN isi baslatmalidir
//  (ocrJobs.js, `POST /documents/:id/ocr`); `async` olmayan saglayicilar
//  (testler, hizli motorlar) eskisi gibi istek icinde cagrilir.
//
//  Kural: OCR metni dosyanin `extractedText` alani BOSKEN bir kez yazilir
//  (karakter araliklari kararli kalir); dolu metin asla degistirilmez.
// ============================================================================

let ocrProvider = null;

export function registerOcrProvider(provider) {
  if (provider !== null && (typeof provider?.recognize !== 'function' || !provider?.name))
    throw new Error('OCR saglayicisi { name, recognize() } olmali.');
  ocrProvider = provider;
}

export const getOcrProvider = () => ocrProvider;

/** Metin katmani yok sayilacak kadar az mi? (taranmis PDF sezgisi) */
export function needsOcr({ ext, text, numPages = 1 }) {
  if (['.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp'].includes(ext)) return true;
  if (ext !== '.pdf') return false;
  const meaningful = String(text || '').replace(/[^\p{L}]+/gu, '').length;
  return meaningful < Math.max(30, 15 * Math.max(1, numPages));
}
