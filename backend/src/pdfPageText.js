import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { getResolvedPDFJS } from 'unpdf';

// unpdf'nin Node varsayımlarını koru. Yerel font ve CMap verileri isteğe bağlıdır.
function localPdfResources() {
  try {
    const resolve = createRequire(import.meta.resolve('unpdf')).resolve;
    const base = dirname(resolve('pdfjs-dist/package.json'));
    return { standardFontDataUrl: `${base}/standard_fonts/`, cMapUrl: `${base}/cmaps/`, cMapPacked: true };
  } catch {
    return {};
  }
}

function pdfError(code, message, status = 422) {
  return Object.assign(new Error(message), { code, status });
}

// PDF.js sırasını ve bildirdiği satır sonlarını koru. Sütun veya tablo tahmini yapma.
async function readPage(page, remaining) {
  const reader = page.streamTextContent().getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const item of value.items) {
        if (typeof item.str !== 'string') continue;
        const str = item.str.replace(/\r\n?/g, '\n');
        const part = str + (item.hasEOL ? '\n' : '');
        if (!part) continue;
        size += part.length;
        if (size > remaining) throw pdfError('EXTRACT_LIMIT', 'PDF metni karakter sınırını aşıyor.', 413);
        parts.push(part);
      }
    }
    return parts.join('');
  } catch (error) {
    // Akış sınırda kesilirse üreticiyi uyar. Yükleme görevi ayrıca kapatılır.
    reader.cancel(error).catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
    page.cleanup();
  }
}

export async function readPdfPages(buffer, { maxPdfPages, maxTextChars }) {
  let loadingTask;
  let failed = false;
  try {
    // getDocumentProxy yalnızca açılmış belgeyi döndürür. Parola veya biçim
    // hatasında da kapatabilmek için görevi promise sonuçlanmadan önce al.
    const { getDocument } = await getResolvedPDFJS();
    loadingTask = getDocument({
      data: new Uint8Array(buffer),
      ...localPdfResources(),
      useSystemFonts: true,
      disableFontFace: true,
      useWorkerFetch: false,
      stopAtErrors: true,
      isEvalSupported: false,
    });
    const pdf = await loadingTask.promise;
    const numPages = pdf.numPages;
    if (numPages > maxPdfPages) throw pdfError('PDF_PAGE_LIMIT', 'PDF sayfa sınırını aşıyor.', 413);
    const pages = [];
    const pageStarts = [];
    const pagesWithoutText = [];
    const pageSizes = [];
    let cursor = 0;
    for (let n = 1; n <= numPages; n++) {
      if (n > 1) cursor += 2;
      if (cursor > maxTextChars) throw pdfError('EXTRACT_LIMIT', 'PDF metni karakter sınırını aşıyor.', 413);
      pageStarts.push(cursor);
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      pageSizes.push({ width: viewport.width, height: viewport.height });
      const text = await readPage(page, maxTextChars - cursor);
      pages.push(text);
      if (!text.trim()) pagesWithoutText.push(n);
      cursor += text.length;
    }
    return { pages, numPages, pageStarts, pagesWithoutText, pageSizes };
  } catch (e) {
    failed = true;
    if (e?.name === 'PasswordException') throw pdfError('PDF_PASSWORD_REQUIRED', 'PDF parola korumalı.');
    if (e?.code === 'EXTRACT_LIMIT' || e?.code === 'PDF_PAGE_LIMIT') throw e;
    throw pdfError('PDF_INVALID', 'PDF sayfaları okunamadı. Kaynak dosyayı kontrol edin.');
  } finally {
    // Kapatma hatası asıl parola, dosya veya sınır hatasını örtmemeli.
    await loadingTask?.destroy().catch(() => {
      if (!failed) throw pdfError('PDF_INVALID', 'PDF okuma işlemi tamamlanamadı.');
    });
  }
}
