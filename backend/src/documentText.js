// ============================================================================
//  documentText.js  —  Belgeden DUZ METIN cikarma (tek kaynak).
//
//  NEDEN: Kullanici dokuman goruntuleyicide metni fareyle secip gereksinim
//  olusturabiliyor. Secim, bu modulun urettigi metnin KARAKTER ARALIGI olarak
//  (sourceStart / sourceEnd) gereksinime yazilir. Bu yuzden metin YUKLEME
//  ANINDA bir kez cikarilir ve bir daha degistirilmez: sonradan yeniden
//  cikarilirsa (ornegin kutuphane surumu degisirse) eski gereksinimlerin
//  karakter araliklari kayar ve yanlis pasaji gosterir.
//
//  Bicimler:
//    .pdf  -> unpdf (pdf.js tabanli, yerel; CDN/ag gerektirmez)
//    .docx -> zipUtil + word/document.xml (paragraf/tablo/numarali liste)
//    .txt/.md -> duz metin
//    .csv  -> sekmeyle ayrik satirlar (Faz 1; csvToText)
//    .xlsx -> ExcelJS; hucreler sekme, satirlar yeni satir ile birlestirilir
//    .xls  -> DESTEKLENMIYOR (ExcelJS eski ikili bicimi okuyamaz)
// ============================================================================
import { runExtractTask } from './extractWorker.js';
import { runXlsxTask } from './xlsxProcess.js';

// PDF ve Word worker thread'de, XLSX ise ayri surecte islenir. Butce asiminda
// dosya saklanir ve metin durumu 'failed' olur. XLSX kuyrugu doluysa 'pending' kalir.
export const EXTRACT_LIMITS = {
  timeoutMs: 15_000,
  maxTextChars: 5_000_000,
  maxPdfPages: 2000,
  // PDF ve Word worker heap tavani (MiB).
  maxMemoryMb: 1024,
};
const limitError = (msg) => Object.assign(new Error(msg), { code: 'EXTRACT_LIMIT' });

/**
 * Belgeden metin cikarir.
 * @param {Buffer} buffer  dosya icerigi
 * @param {string} ext     '.pdf' | '.xlsx' | '.xls'
 * @returns {Promise<{ text: string|null, status: 'ready'|'unsupported'|'failed' }>}
 */
/**
 * CSV -> sekmeyle ayrik satirlar (Faz 1). Ayirac ilk satirdan secilir (; , sekme),
 * tirnakli alanlar ("a;b", "" kacisi, alan icinde satir sonu) desteklenir. Alan
 * icindeki satir sonu / sekme bosluga cevrilir: bir kayit = bir metin satiri.
 */
export function csvToText(raw) {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = text.split('\n', 1)[0] || '';
  const count = (ch) => first.split(ch).length - 1;
  const sep = [';', ',', '\t'].sort((a, b) => count(b) - count(a))[0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
      continue;
    }
    if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((v) => v.replace(/[\t\n]+/g, ' ').trim()).join('\t')).join('\n');
}

export async function extractDocumentText(buffer, ext) {
  // Goruntu taramalari (.png/.jpg/.tif): metin katmani YOKTUR; bos metin + 'ready'.
  // Metin yalniz OCR (ocrJobs.js) ile, bos alana bir kez yazilir.
  if (['.png', '.jpg', '.jpeg', '.tif', '.tiff'].includes(ext)) return { text: '', status: 'ready' };
  if (ext === '.txt' || ext === '.md' || ext === '.csv') {
    // Duz metin: UTF-8 (BOM'suz); gecersizse Turkce Windows kodlamasi (windows-1254).
    let raw;
    try {
      raw = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      raw = new TextDecoder('windows-1254').decode(buffer);
    }
    const text = ext === '.csv' ? csvToText(raw) : raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (text.length > EXTRACT_LIMITS.maxTextChars) return { text: null, status: 'failed' };
    return { text, status: 'ready' };
  }
  if (ext !== '.pdf' && ext !== '.xlsx' && ext !== '.docx') {
    // Eski ikili .xls: metin cikarilamaz, kullanici dosyayi indirebilir.
    return { text: null, status: 'unsupported' };
  }
  try {
    const { timeoutMs, maxTextChars, maxPdfPages, maxMemoryMb } = EXTRACT_LIMITS;
    const raw =
      ext === '.xlsx'
        ? await runXlsxTask('text', buffer, { timeoutMs, maxTextChars })
        : await runExtractTask(
            ext === '.pdf' ? 'pdf-text' : 'docx-text',
            { buffer: new Uint8Array(buffer), limits: { maxTextChars, maxPdfPages } },
            { timeoutMs, maxMemoryMb },
          );
    // Windows satir sonlarini normalize et: istemcide gosterilen metinle
    // karakter araliklari birebir ortusmeli.
    const text = String(raw).replace(/\r\n/g, '\n');
    if (text.length > EXTRACT_LIMITS.maxTextChars) throw limitError('Cikarilan metin boyut sinirini asti.');
    return { text, status: 'ready' };
  } catch (e) {
    if (ext === '.xlsx' && e?.code === 'XLSX_BUSY') return { text: null, status: 'pending' };
    if (ext === '.docx' && e?.code === 'EXTRACT_LIMIT') return { text: null, status: 'failed', code: 'EXTRACT_LIMIT' };
    if (ext === '.pdf') {
      const code = ['PDF_PASSWORD_REQUIRED', 'PDF_PAGE_LIMIT', 'EXTRACT_LIMIT'].includes(e?.code)
        ? e.code
        : 'PDF_INVALID';
      return { text: null, status: 'failed', code };
    }
    console.error('[documentText] cikarilamadi:', e?.message || e);
    return { text: null, status: 'failed' };
  }
}
