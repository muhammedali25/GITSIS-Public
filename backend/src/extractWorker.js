// ============================================================================
//  extractWorker.js  —  Agir, CPU/bellek tuketen cozumlemeleri (PDF/Word metin
//  cikarma ve ReqIF ayristirma gibi) OLAY DONGUSUNDEN uzakta,
//  `node:worker_threads` icinde calistirir.
//
//  NEDEN: Eski surum zaman asimini Promise.race ile "sagliyordu"; ama senkron
//  CPU tuketen bir PDF/XML dosyasi sure siniri dolsa bile o sirada
//  sunucunun TUM isteklerini bloke ediyordu. Worker'i terminate() etmek bunu
//  gercekten durdurur.
//
//  Tek dosya, iki rol:
//    - ana thread  : `runExtractTask(task, payload, opts)` (Promise doner)
//    - worker thread: modul yuklenince workerData.task'i calistirip sonucu
//      parentPort ile geri gonderir.
//
//  Gorevler (task):
//    'pdf-text'   { buffer, limits }            -> string
//    'docx-text'  { buffer, limits }            -> string   (Word .docx: paragraflar, tablolar, numarali listeler)
//    'docx-structure' { buffer, limits }        -> { text, lineMeta }  (satir basina baslik duzeyi / tablo ipucu)
//    'pdf-pages'  { buffer, limits }            -> { pages: string[], numPages }
//    'reqif-text' { buffer }                    -> string   (ZIP/duz XML -> metin)
//    'reqif-parse'{ xml }                       -> parseReqIF sonucu
//    'reqif-parse-detailed' { xml }             -> parseReqIF(xml, { detailed: true })
//    'split-clauses' { text, lineMeta, pageStarts, rules, maxCandidates } -> splitClauses sonucu (kurallarla)
//    'docx-roundtrip' { buffer }               -> Word gidis-donus cozumlemesi (docxRoundTrip.js)
//    'docx-template-analyze' { buffer, fileName } -> Word sablonu dogrulama raporu (docxTemplate.js)
// ============================================================================
import { orderedLabel } from './orderedLists.js';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { maxCoverLines } from './importCover.js';

const limitError = (msg) => Object.assign(new Error(msg), { code: 'EXTRACT_LIMIT' });

// ---------------------------------------------------------------------------
//  ANA THREAD
// ---------------------------------------------------------------------------

// Ayni anda en fazla bu kadar worker (kalanlar kuyrukta bekler): CPU/bellek
// firtinasini onler. Testler/ortam EXTRACT_WORKERS ile degistirebilir.
export const WORKER_POOL = { maxConcurrent: Math.max(1, Number(process.env.EXTRACT_WORKERS) || 2) };

let running = 0;
const waiters = [];
async function acquire() {
  if (running < WORKER_POOL.maxConcurrent) {
    running += 1;
    return;
  }
  await new Promise((resolve) => waiters.push(resolve));
}
function release() {
  const next = waiters.shift();
  if (next)
    next(); // slot devredilir (running sayisi ayni kalir)
  else running -= 1;
}

/**
 * Bir gorevi worker thread'de calistirir.
 * @param {string} task
 * @param {object} payload
 * @param {{ timeoutMs?: number, maxMemoryMb?: number }} [opts]
 *   timeoutMs: asilirsa worker terminate edilir ve `code: 'EXTRACT_LIMIT'` hata firlatilir.
 */
export async function runExtractTask(task, payload, opts = {}) {
  if (!isMainThread) throw new Error('runExtractTask yalniz ana thread icinde cagrilabilir.');
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const maxMemoryMb = opts.maxMemoryMb ?? 1024;
  await acquire();
  try {
    return await new Promise((resolve, reject) => {
      let settled = false;
      let timer;
      let response;
      const worker = new Worker(fileURLToPath(import.meta.url), {
        workerData: { task, payload },
        resourceLimits: { maxOldGenerationSizeMb: maxMemoryMb },
        stdout: false,
        stderr: false,
      });
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      // A posted result does not mean that native callbacks have finished.
      // Keep the pool slot through normal shutdown. Only a timeout forces termination.
      timer = setTimeout(() => {
        worker.terminate().catch(() => {});
        finish(reject, limitError('İşlem zaman aşımına uğradı.'));
      }, timeoutMs);
      timer.unref?.();
      worker.once('message', (msg) => {
        response = msg;
      });
      worker.once('error', (e) => {
        const oom = e?.code === 'ERR_WORKER_OUT_OF_MEMORY';
        finish(reject, oom ? limitError('İşlem bellek sınırını aştı.') : e);
      });
      worker.once('exit', (code) => {
        const msg = response;
        if (code !== 0 || !msg) return finish(reject, new Error(`Worker beklenmedik sekilde sonlandi (kod ${code}).`));
        if (msg?.ok) return finish(resolve, msg.value);
        const e = Object.assign(new Error(msg?.error?.message || 'Worker hatasi.'), {
          code: msg?.error?.code,
          status: msg?.error?.status,
        });
        finish(reject, e);
      });
    });
  } finally {
    release();
  }
}

// ---------------------------------------------------------------------------
//  WORKER THREAD
// ---------------------------------------------------------------------------

async function pdfToText(buffer, limits) {
  const { pages } = await pdfPages(buffer, limits);
  return pages.join('\n\n');
}

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return XML_ENTITIES[e.toLowerCase()] ?? '';
  });

// Paragraf: kendiliğinden kapanan boş paragraf (<w:p/>) da ayrı paragraftır. Önceden sonraki paragrafla
// birleşiyordu; satır sayısı zengin okumadan sapıp tablo / görsel taşınamıyordu (DOCX_RICH_UNVERIFIED).
const PARA_RE = /<w:p\b[^>]*\/>|<w:p\b[\s\S]*?<\/w:p>/g;

/** xml içindeki EN DIŞ düzey <tag>…</tag> öğeleri; aynı adlı iç öğeler dengeli sayılır. */
export function topLevel(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(?=[\\s>/])|</${tag}>`, 'g');
  let depth = 0;
  let start = -1;
  for (const m of xml.matchAll(re)) {
    if (m[0][1] === '/') {
      if (depth === 0) continue;
      depth -= 1;
      if (depth === 0) out.push(xml.slice(start, m.index + m[0].length));
      continue;
    }
    if (depth === 0) start = m.index;
    const close = xml.indexOf('>', m.index);
    if (xml[close - 1] === '/') {
      // Kendiliğinden kapanan öğe (<w:tbl/>) derinlik açmaz.
      if (depth === 0) out.push(xml.slice(start, close + 1));
      continue;
    }
    depth += 1;
  }
  return out;
}

/** En dış düzey <tag> öğelerini fn(öğe) ile değiştirir; iç içe olanlar dış öğenin parçası kalır. */
function replaceTopLevel(xml, tag, fn) {
  let out = '';
  let from = 0;
  for (const el of topLevel(xml, tag)) {
    const at = xml.indexOf(el, from);
    out += xml.slice(from, at) + fn(el);
    from = at + el.length;
  }
  return out + xml.slice(from);
}

// Word (.docx) -> duz metin: paragraf = satir, tablo hucreleri sekmeyle, satirlar yeni satirla.
// Coklu duzeyli ONDALIK numarali listeler ("3.2.1") numaralariyla metne yazilir (Word bunlari metinde
// degil numbering.xml'de tutar); madde imleri numaralandirilmaz.
async function docxToText(
  buffer,
  limits,
  { withMeta = false, withRich = false, selected, withMedia = false, storedText } = {},
) {
  const { openDocxParts } = await import('./docxSafePackage.js');
  const { readSourceXml: read } = openDocxParts(buffer);
  const { visibleSourceXml } = await import('./docxSourceContent.js');
  const documentXml = read('word/document.xml', true);
  if (!documentXml) throw new Error('Geçersiz Word belgesi. Belge gövdesi bulunamadı.');
  const sourceWarnings = new Set();
  const main = visibleSourceXml(documentXml, sourceWarnings);
  const usePrevious = withRich && typeof storedText === 'string';
  const structureLimit = () => limitError('Word belgesinin yapısı güvenli işlem sınırını aşıyor.');
  // numId -> { levels: ilvl -> { fmt, text } } (numbering.xml: abstractNum + num esleme)
  const numbering = read('word/numbering.xml') || '';
  const abstracts = new Map();
  for (const m of numbering.matchAll(
    /<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g,
  )) {
    const levels = new Map();
    for (const l of m[2].matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      const pattern = /<w:lvlText\b[^>]*w:val="([^"]*)"/.exec(l[2])?.[1] || '';
      if (pattern.length > 256) throw structureLimit();
      levels.set(Number(l[1]), {
        fmt: /<w:numFmt\b[^>]*w:val="([^"]+)"/.exec(l[2])?.[1] || 'decimal',
        padded: /<w:numFmt\b[^>]*w:format="001,\s*002,\s*003,\s*\.{3}"/.test(l[2]),
        text: pattern,
        start: Number(/<w:start\b[^>]*w:val="(\d{1,9})"/.exec(l[2])?.[1] ?? 1),
      });
    }
    abstracts.set(m[1], levels);
  }
  const numMap = new Map();
  const overrides = new Map();
  for (const m of numbering.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const a = /<w:abstractNumId\b[^>]*w:val="(\d+)"/.exec(m[2])?.[1];
    if (a !== undefined) numMap.set(m[1], abstracts.get(a));
    const starts = new Map();
    for (const o of m[2].matchAll(/<w:lvlOverride\b[^>]*w:ilvl="([0-8])"[^>]*>([\s\S]*?)<\/w:lvlOverride>/g)) {
      const start = /<w:startOverride\b[^>]*w:val="(\d{1,9})"/.exec(o[2])?.[1];
      if (start !== undefined) starts.set(Number(o[1]), Number(start));
      if (/<w:lvl\b/.test(o[2])) sourceWarnings.add('DOCX_NUMBERING_PARTIAL');
    }
    if (starts.size) overrides.set(m[1], starts);
  }
  const counters = new Map(); // numId -> number[]
  const oldCounters = new Map();
  const out = [];
  // Faz 1 (IP-1.5): her cikis satiri icin yapi ipucu (baslik duzeyi / tablo).
  const meta = [];
  const legacy = [];
  let size = 0;
  const push = (line, m = null, body = line, previous = line) => {
    size += line.length + 1;
    if (size > limits.maxTextChars) throw limitError('Çıkarılan metin boyut sınırını aştı.');
    if (out.length >= 250000) throw structureLimit();
    out.push(line);
    meta.push(m);
    if (withRich)
      legacy.push({
        text: line,
        body,
        previous,
        table: Boolean(m?.table),
        tableIndex: m?.tableIndex,
        rowIndex: m?.rowIndex,
        headingLevel: m?.headingLevel,
        toc: Boolean(m?.toc),
        imageOnly: Boolean(m?.imageOnly),
      });
  };
  // 7a: stil kimligi -> stil adi (yakalama kurallarinda "bu Word stili basliktir / maddedir").
  const styleNames = new Map();
  // 2.3: stilin kendi numaralandırması ve anahat düzeyi (Türkçe Word başlık stili "Balk1" kimlikli, "heading 1"
  // adlıdır; başlık numarası paragrafta değil stilde durur).
  const styleNum = new Map();
  const styleOutline = new Map();
  const basedOn = new Map();
  for (const m of (read('word/styles.xml') || '').matchAll(
    /<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g,
  )) {
    const name = /<w:name\b[^>]*w:val="([^"]*)"/.exec(m[2])?.[1];
    const base = /<w:basedOn\b[^>]*w:val="([^"]+)"/.exec(m[2])?.[1];
    if (m[1].length > 256 || name?.length > 256 || base?.length > 256) throw structureLimit();
    if (base) basedOn.set(m[1], base);
    if (name) styleNames.set(m[1], decodeXml(name));
    const numId = /<w:numId\b[^>]*w:val="(\d+)"/.exec(m[2])?.[1];
    if (numId) styleNum.set(m[1], { numId, ilvl: Number(/<w:ilvl\b[^>]*w:val="(\d+)"/.exec(m[2])?.[1] || 0) });
    const outline = /<w:outlineLvl\b[^>]*w:val="(\d)"/.exec(m[2])?.[1];
    if (outline !== undefined) styleOutline.set(m[1], Number(outline));
  }
  const HEADING_STYLE = /^(?:heading|ba[sş]l[ıiİ]k|title)\s*([1-9])?$/i;
  // Dokuman adi stili: baslik duzeyi degismez, yalniz "bu satir dokuman adidir" ipucu tasinir.
  const TITLE_STYLES = new Set(['title', 'konubasligi', 'dokumanbasligi']);
  const titleKey = (name) =>
    String(name || '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/ı/g, 'i')
      .replace(/[^a-z]/g, '');
  const TOC_STYLE =
    /^(?:toc\s*\d*|toc heading|table of contents|i[çc]indekiler(?:\s*\d+)?(?:\s*ba[sş]l[ıi][gğ][ıi])?)$/i;
  const styleIdOf = (pXml) => /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(pXml)?.[1] || '';
  const cascade = (style, lookup) => {
    const seen = new Set();
    while (style) {
      if (seen.has(style) || seen.size >= 32) {
        sourceWarnings.add('DOCX_FORMAT_PARTIAL');
        break;
      }
      seen.add(style);
      const value = lookup(style);
      if (value !== undefined) return value;
      style = basedOn.get(style);
    }
    return undefined;
  };
  const headingLevelOf = (pXml) => {
    const style = styleIdOf(pXml);
    const outline = /<w:outlineLvl\b[^>]*w:val="(\d)"/.exec(pXml)?.[1];
    if (outline !== undefined) return Number(outline) < 9 ? Number(outline) + 1 : 0;
    return cascade(style, (id) => {
      const own = styleOutline.get(id);
      if (own !== undefined) return own < 9 ? own + 1 : 0;
      for (const s of [id, styleNames.get(id) || '']) {
        const m = HEADING_STYLE.exec(s.replace(/[_-]/g, '').trim());
        if (m) return Number(m[1] || 1);
      }
      return undefined;
    });
  };
  const isTocStyle = (pXml) => {
    const style = styleIdOf(pXml);
    return Boolean(style) && (TOC_STYLE.test(style) || TOC_STYLE.test((styleNames.get(style) || '').trim()));
  };
  const paragraphText = (xml) =>
    decodeXml(
      xml
        .replace(/<w:tab\b[^>]*\/>/g, '\t')
        .replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
        .replace(/<w:delText\b[\s\S]*?<\/w:delText>/g, '')
        // 2.3: alan kodu (TOC, PAGEREF) ve çizim / konum içeriği görünen metin değildir.
        .replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/g, '')
        .replace(/<w:drawing\b[\s\S]*?<\/w:drawing>/g, '')
        .replace(/<mc:AlternateContent\b[\s\S]*?<\/mc:AlternateContent>/g, '')
        .replace(/<w:pict\b[\s\S]*?<\/w:pict>/g, '')
        .replace(/<\/w:t>/g, '')
        .replace(/<[^>]*>/g, ''),
    );
  const numberOf = (pXml, old = false) => {
    const own = /<w:numId\b[^>]*w:val="(\d+)"/.exec(pXml)?.[1];
    // Paragrafta numaralandırma yoksa stilinki geçerlidir (numId="0" açıkça kapatır).
    const style = styleIdOf(pXml);
    const inherited = own === undefined ? (old ? styleNum.get(style) : cascade(style, (id) => styleNum.get(id))) : null;
    const num = own ?? inherited?.numId;
    if (!num || num === '0') return '';
    const ilvlOwn = /<w:ilvl\b[^>]*w:val="(\d+)"/.exec(pXml)?.[1];
    const ilvl = Number(ilvlOwn ?? inherited?.ilvl ?? 0);
    if (ilvl > 8) throw structureLimit();
    const levels = numMap.get(num);
    const def = levels?.get(ilvl);
    const target = old ? oldCounters : counters;
    const state = target.get(num) || [];
    state.length = ilvl + 1;
    for (let i = 0; i <= ilvl; i++) {
      const first = old ? 1 : (overrides.get(num)?.get(i) ?? levels?.get(i)?.start ?? 1);
      if (state[i] === undefined) state[i] = first;
      else if (i === ilvl) state[i]++;
    }
    target.set(num, state);
    const padded = !old && def?.fmt === 'custom' && def.padded && /^\[[^\]]+-%1\]$/.test(def.text);
    if (!old && def?.text) {
      const type = { upperLetter: 'A', lowerLetter: 'a', upperRoman: 'I', lowerRoman: 'i' }[def.fmt];
      if (typeof type === 'string' && state[ilvl] > 0 && state[ilvl] <= 3999 && def.text === '%' + (ilvl + 1) + '.')
        return orderedLabel({ n: state[ilvl], type });
      if (def.fmt === 'bullet' && ['•', '–', '▪'].includes(def.text)) return def.text;
    }
    if (!def || (def.fmt !== 'decimal' && !padded) || !def.text) {
      if (!old) sourceWarnings.add('DOCX_NUMBERING_PARTIAL');
      return '';
    }
    // lvlText: "%1.%2.%3" -> sayaclar
    const label = def.text.replace(/%(\d)/g, (_, n) => String(state[Number(n) - 1] ?? 1).padStart(padded ? 3 : 1, '0'));
    return label.trim();
  };
  // 2.3: tablo okuma iç içe tabloyu bilir. Önceden tablo "ilk </w:tbl>'a kadar" kesiliyordu: hücrede iç tablo
  // olunca dış tablo orada bitmiş sayılır, kalan satırlar düz paragraf olarak dağılırdı. Hücre metni zengin
  // içe almanın düz izdüşümüyle (docxRichFields.plainWordBlocks) boşluk farkı dışında aynıdır: paragraflar ve
  // iç tablo satırları boşlukla, iç tablo hücreleri " | " ile birleşir; dikey birleştirmenin devam hücresi
  // atlanır. Hücre içi sekme / satır sonu boşluk olur (fazladan sütun ya da satır üretmez).
  // Çözülmüş hücre metnini XML olarak tekrar tarama. "<T>" gibi teknik
  // ifadeler de kullanıcı metnidir. Yer tutucular yalnız iç dizilere işaret eder.
  // The plain projection and the rich reader must agree on the exact
  // paragraph. Keep labels local to this extraction, never in client hints.
  const cellLabels = new Map();
  const cellText = (tcXml, depth, hint, column, previous) => {
    if (depth > 12) throw structureLimit();
    const nested = [];
    const xml = replaceTopLevel(tcXml, 'w:tbl', (inner) => {
      const rows = topLevel(inner, 'w:tr');
      const value = rows.map((tr) => rowCells(tr, depth + 1).join(' | ')).join(' ');
      return `<w:p>\u0003${nested.push(value) - 1}</w:p>`;
    });
    const parts = [];
    const original = [];
    let paragraph = 0;
    for (const p of xml.match(PARA_RE) || []) {
      const index = p.startsWith('<w:p>\u0003') && /^(\d+)<\/w:p>$/.exec(p.slice(6));
      if (index) {
        const value = nested[Number(index[1])];
        if (value) parts.push(value);
        if (value && previous) original.push(value);
        continue;
      }
      paragraph++;
      const value = paragraphText(p).replace(/\s+/g, ' ').trim();
      const label = hint ? numberOf(p) : '';
      if (!value) continue;
      if (previous) original.push(value);
      if (label && withRich) cellLabels.set([hint.tableIndex, hint.rowIndex, column, paragraph].join(':'), label);
      parts.push(label ? label + ' ' + value : value);
    }
    if (previous) previous.push(original.join(' '));
    return parts.join(' ');
  };
  const hasImage = (xml) => /<(?:[\w.-]+:)?(?:blip\b[^>]*\s[\w.-]+:embed|imagedata\b[^>]*\s[\w.-]+:id)\s*=/.test(xml);
  // A TAD operator can accept the cached text of internal REF fields.
  // Never execute instructions, resolve targets or treat other objects as text.
  function cachedReferences(xml) {
    if (
      !xml.includes('<w:instrText') ||
      /<w:(?:drawing|object|pict|tbl|vanish|webHidden|fldSimple|del|hMerge|txbxContent|altChunk|sym|footnoteReference|endnoteReference|embeddedObject|sdt|moveFrom|headerReference|footerReference)\b|<m:oMath|<w:hyperlink\b[^>]*\br:id=/.test(
        xml,
      )
    )
      return false;
    let phase = '',
      instruction = '',
      visible = false,
      count = 0;
    for (const m of xml.matchAll(
      /<w:fldChar\b[^>]*>|<w:instrText\b[^>]*>([^<]*)<\/w:instrText>|<w:t(?:\s[^>]*)?>([^<]+)<\/w:t>|<\/w:tc>/g,
    )) {
      if (m[1] !== undefined) {
        if (phase !== 'begin') return false;
        instruction += m[1];
      } else if (m[2] !== undefined) {
        if (phase === 'separate' && m[2].trim()) visible = true;
      } else if (m[0] === '</w:tc>') {
        if (phase) return false;
      } else {
        const kind = /\bw:fldCharType="([^"]+)"/.exec(m[0])?.[1];
        if (kind === 'begin' && !phase) {
          phase = kind;
          instruction = '';
          visible = false;
        } else if (kind === 'separate' && phase === 'begin' && /^\s*REF\s+\S+/i.test(instruction)) {
          phase = kind;
        } else if (kind === 'end' && phase === 'separate' && visible) {
          phase = '';
          count++;
        } else return false;
      }
    }
    return !phase && count > 0;
  }
  const rowCells = (trXml, depth, hint, previous) => {
    const cells = [];
    const grid = [];
    const pictures = [];
    let col = 0;
    for (const tc of topLevel(trXml, 'w:tc')) {
      const props = /^<w:tc\b[^>]*>\s*(<w:tcPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:tcPr>))/.exec(tc)?.[1] || '';
      const vm = /<w:vMerge\b[^>]*>/.exec(props)?.[0];
      if (depth > 0 && vm && !/w:val="restart"/.test(vm)) continue;
      const span = Number(/<w:gridSpan\b[^>]*w:val="(\d+)"/.exec(props)?.[1] || 1);
      if (!span || span > 64 || col + span > 128) throw structureLimit();
      grid.push(col);
      if (hint && hasImage(tc)) pictures.push(cells.length + 1);
      if (hint && cells.length === 1) {
        const level = headingLevelOf(tc);
        if (level) hint.secondColumnLevel = level;
        // A TDK 15 title is a separate visible paragraph, not part of the
        // statement. Only trust the style on the first paragraph of this cell.
        if (tc.includes('GitsisSgdTitle')) {
          const first = tc.match(PARA_RE)?.[0];
          if (first && styleIdOf(first) === 'GitsisSgdTitle' && !hasImage(first)) {
            const title = paragraphText(first).replace(/\s+/g, ' ').trim();
            if (title && title.length <= 500) hint.sgdTitle = title;
          }
        }
      }
      cells.push(cellText(tc, depth, hint, cells.length + 1, previous));
      col += span;
    }
    if (hint && col !== cells.length) hint.grid = grid;
    if (hint && pictures.length) hint.tableImages = pictures;
    if (hint && !pictures.length && cachedReferences(trXml)) hint.cachedReference = true;
    return cells;
  };
  const tables = [];
  let tableCount = 0;
  const body = replaceTopLevel(main, 'w:tbl', (tbl) => {
    const index = tables.push({ tableIndex: tableCount + 1, rows: topLevel(tbl, 'w:tr') });
    tableCount += (tbl.match(/<w:tbl(?=[\s/>])/g) || []).length;
    return `<w:p>\u0001${index}</w:p>`;
  });
  let imageOrdinal = 0;
  for (const p of body.matchAll(PARA_RE)) {
    const raw = p[0];
    const marker = raw.startsWith('<w:p>\u0001') && /^(\d+)<\/w:p>$/.exec(raw.slice(6));
    if (marker) {
      const { tableIndex, rows } = tables[Number(marker[1]) - 1];
      if (!rows.length) push('', { table: true, tableIndex, rowIndex: 1 });
      rows.forEach((tr, index) => {
        const hint = { table: true, tableIndex, rowIndex: index + 1 };
        const previous = usePrevious ? [] : null;
        const cells = rowCells(tr, 0, hint, previous);
        const row = cells.join('\t');
        if (!row && cells.length === 1 && hint.tableImages) {
          hint.imageOnly = true;
          push(`[Görsel T${tableIndex}.${index + 1}]`, hint, '', '');
        } else {
          // Eski okuyucu XML'e geri yerleştirdiği "<...>" parçalarını
          // siliyordu. Yalnız eski metnin tamamı eşleşirse bu izdüşümü kullan.
          const prior = previous ? previous.join('\t') : row;
          const close = prior.lastIndexOf('>');
          const old =
            usePrevious && close >= 0
              ? prior.slice(0, close + 1).replace(/<[^>]*>/g, '') + prior.slice(close + 1)
              : prior;
          push(row, hint, row, old);
        }
      });
      continue;
    }
    const text = paragraphText(raw).trimEnd();
    const label = numberOf(raw);
    const oldLabel = usePrevious ? numberOf(raw, true) : label;
    const lvl = headingLevelOf(raw);
    const styleId = styleIdOf(raw);
    const m = {};
    // A Word cover typically ends in an otherwise empty paragraph carrying
    // section properties. Keep this hint separate from the source text.
    if (withMeta && out.length < maxCoverLines) {
      const section = /<w:sectPr\b/.test(raw) && !/<w:type\b[^>]*w:val="(?:continuous|nextColumn)"/.test(raw);
      const br = /<w:br\b[^>]*w:type="page"[^>]*\/>/.exec(raw);
      if (/<w:pageBreakBefore\b(?![^>]*w:val="(?:0|off|false)")/.test(raw)) m.pageBefore = true;
      if (section) m.pageAfter = true;
      if (br) {
        if (!paragraphText(raw.slice(0, br.index)).trim()) m.pageBefore = true;
        else if (!paragraphText(raw.slice(br.index + br[0].length)).trim()) m.pageAfter = true;
      }
    }
    // 2.3: içindekiler satırı madde değildir (ayıklayıcı atlar); başlık düzeyi de verilmez.
    if (isTocStyle(raw)) m.toc = true;
    else if (lvl) m.headingLevel = lvl;
    else if (lvl === 0) m.bodyLevel = true;
    if (m.headingLevel === 4) {
      const slot = /<w:bookmarkStart\b[^>]*\bw:name="GitsisTadH([1-7])_\d+"/.exec(raw)?.[1];
      if (slot) m.tadHeading = Number(slot);
    }
    if (label) m.wordNumber = label;
    if (/<w:(?:b|i|u|strike|vertAlign|color|sz|rFonts|jc|br|cr)\b/.test(raw)) m.wordFormat = true;
    if (styleId) {
      m.styleId = styleId;
      m.style = styleNames.get(styleId) || styleId;
      if (TITLE_STYLES.has(titleKey(styleId)) || TITLE_STYLES.has(titleKey(m.style))) m.titleStyle = true;
    }
    // A drawing on its own line needs a unique nonempty source range. This is
    // only a position hint. The rich reader still verifies the XML, relation
    // and raster bytes before any file can be attached to a candidate.
    if (!m.toc && hasImage(raw)) {
      m.wordImage = true;
      if (!text) {
        const image = { wordImage: true, imageOnly: true };
        if (m.pageBefore) image.pageBefore = true;
        if (m.pageAfter) image.pageAfter = true;
        push(`[Görsel ${++imageOrdinal}]`, image, '');
        continue;
      }
    }
    push(
      label && text ? `${label} ${text}` : text,
      Object.keys(m).length ? m : null,
      text,
      oldLabel && text ? `${oldLabel} ${text}` : text,
    );
  }
  let text = out.join('\n');
  // A draft created by an older reader still refers to the original offsets.
  // Only use that projection if the entire persisted source agrees exactly.
  if (usePrevious && text.replace(/\r\n/g, '\n') !== storedText) {
    for (const omitImages of [false, true]) {
      const lines = legacy.map((line) => (omitImages && line.imageOnly ? '' : line.previous));
      const previous = lines.join('\n');
      if (previous.replace(/\r\n/g, '\n') !== storedText) continue;
      cellLabels.clear();
      text = previous;
      lines.forEach((line, i) => {
        if (out[i] !== line && meta[i]) delete meta[i].wordNumber;
        out[i] = legacy[i].text = line;
        if (!line && legacy[i].imageOnly) {
          legacy[i].imageOnly = false;
          meta[i] = legacy[i].table ? { table: true } : null;
        }
      });
      break;
    }
  }
  if (!withMeta) return text;
  // Bir paragraf icindeki satir sonlari (<w:br/>) cikista ek satir uretir:
  // ipuclari satir satir hizalanir.
  const lineMeta = [];
  out.forEach((line, k) => {
    const parts = line.split('\n');
    if (lineMeta.length + parts.length > 250000) throw structureLimit();
    const first = Math.max(
      0,
      parts.findIndex((part) => part.trim()),
    );
    if (meta[k]?.wordImage) meta[k].wordImageLines = parts.length - first;
    if (meta[k]?.wordFormat) meta[k].wordLines = parts.length - first;
    for (let x = 0; x < parts.length; x++) {
      let hint = x === first || meta[k]?.table || meta[k]?.toc ? meta[k] : null;
      if (meta[k]?.pageAfter && parts.length > 1) {
        if (x === parts.length - 1) hint = { ...hint, pageAfter: true };
        else if (hint) hint = { ...hint, pageAfter: false };
      }
      lineMeta.push(hint);
    }
  });
  if (!withRich) return { text, lineMeta };
  // Gizli içeriği kapsayan eski aralığa yeni bir görsel bağlama. Saklı
  // metni asla geri döndürme, çağıran yalnız tam eşleşmeye güvenebilir.
  if (usePrevious && sourceWarnings.has('DOCX_HIDDEN_CONTENT') && text.replace(/\r\n/g, '\n') !== storedText) {
    return {
      text,
      lineMeta: [],
      rich: { units: [], images: [], digest: null, warnings: [...sourceWarnings, 'DOCX_RICH_UNVERIFIED'] },
    };
  }
  try {
    const { docxSourceAdjunct } = await import('./docxIngestionRich.js');
    const bytes = Buffer.from(buffer);
    let preparedPackage;
    if (/\bVisio\.Drawing\b/i.test(main) && /n[iİı]tel[iİı]k/iu.test(text)) {
      const { prepareVisioPackage } = await import('./docxVisioPreview.js');
      preparedPackage = await prepareVisioPackage(bytes);
    }
    const rich = docxSourceAdjunct(bytes, legacy, { selected, withMedia, sourceWarnings, preparedPackage, cellLabels });
    return { text, lineMeta, rich };
  } catch (error) {
    return {
      text,
      lineMeta,
      rich: {
        units: [],
        images: [],
        digest: null,
        warnings: [...sourceWarnings, error?.code === 'EXTRACT_LIMIT' ? 'DOCX_RICH_LIMIT' : 'DOCX_RICH_UNVERIFIED'],
      },
    };
  }
}

// Faz 1 (IP-1.5): PDF sayfa metinleri (sayfa numarasi turetmek icin).
async function pdfPages(buffer, limits) {
  const { readPdfPages } = await import('./pdfPageText.js');
  return readPdfPages(buffer, limits);
}

async function reqifText(buffer) {
  const { extractReqIFText } = await import('./zipUtil.js');
  return extractReqIFText(Buffer.from(buffer));
}

async function reqifParse(xml, opts) {
  const { parseReqIF } = await import('./reqifParser.js');
  return parseReqIF(xml, opts);
}

async function runTask({ task, payload }) {
  switch (task) {
    case 'pdf-text':
      return pdfToText(payload.buffer, payload.limits);
    case 'docx-text':
      return docxToText(payload.buffer, payload.limits);
    case 'docx-structure':
      return docxToText(payload.buffer, payload.limits, { withMeta: true });
    case 'pdf-pages':
      return pdfPages(payload.buffer, payload.limits);
    case 'reqif-text':
      return reqifText(payload.buffer);
    case 'reqif-parse':
      return reqifParse(payload.xml);
    // Adim 11: DOORS esleme profili icin ham oznitelikler + moduller + bag modulleri.
    case 'reqif-parse-detailed':
      return reqifParse(payload.xml, { detailed: true });
    case 'junit-parse': {
      const { parseJunitResults } = await import('./junitResultParser.js');
      return parseJunitResults(payload.buffer);
    }
    case 'split-sgd': {
      const { readSgd } = await import('./sgdImport.js');
      const result = readSgd(payload.text, payload.lineMeta, payload.maxCandidates);
      return payload.summaryOnly ? (result?.summary ?? null) : result;
    }
    case 'split-clauses': {
      // 7a: kullanici duzenli ifadeleri olay dongusunu kilitleyemesin diye bolme worker'da.
      const { splitClauses } = await import('./clauseSplitter.js');
      return splitClauses(payload.text, {
        xlsx: payload.xlsx === true,
        lineMeta: payload.lineMeta,
        pageStarts: payload.pageStarts,
        maxCandidates: payload.maxCandidates,
        rules: payload.rules,
      });
    }
    case 'docx-rich-source':
      return docxToText(payload.buffer, payload.limits, {
        withMeta: true,
        withRich: true,
        withMedia: Boolean(payload.withMedia),
        selected: payload.selected,
        storedText: payload.storedText,
      });
    case 'docx-roundtrip': {
      const { parseRoundTripDocx } = await import('./docxRoundTrip.js');
      return parseRoundTripDocx(Buffer.from(payload.buffer));
    }
    case 'docx-template-analyze': {
      const { analyzeTemplate } = await import('./docxTemplate.js');
      return analyzeTemplate(Buffer.from(payload.buffer), { fileName: payload.fileName || '' });
    }
    case 'quality-analyze': {
      // Asama 6: toplu kalite cozumlemesi (ana is parcacigini kilitlemesin).
      const { analyzeItem } = await import('./quality.js');
      return payload.inputs.map((x) => ({
        key: x.key,
        ...analyzeItem(x.item, {
          settings: payload.settings,
          glossary: payload.glossary,
          level: x.level,
          kind: x.kind,
        }),
      }));
    }
    case 'quality-candidates': {
      const { runCandidateAnalysis } = await import('./qualityCandidateAnalysis.js');
      return runCandidateAnalysis(payload);
    }
    case 'quality-duplicates': {
      const { findDuplicates } = await import('./quality.js');
      return findDuplicates(payload.items, { threshold: payload.threshold });
    }
    default:
      throw new Error(`Bilinmeyen worker gorevi: ${task}`);
  }
}

if (!isMainThread && workerData?.task) {
  runTask(workerData)
    .then((value) => parentPort.postMessage({ ok: true, value }))
    .catch((e) =>
      parentPort.postMessage({
        ok: false,
        error: { message: String(e?.message || e), code: e?.code, status: e?.status },
      }),
    );
}
