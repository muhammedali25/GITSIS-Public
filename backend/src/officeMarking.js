import { xmlEscape } from './xlsxStream.js';
import { decodeXml, paragraphText, parseRels } from './docxTemplate.js';
import { MARKS, OLD_MARKS, markText } from './markLabels.js';
import { createZip, readZipEntries } from './zipUtil.js';

// Tasnif işareti yalnız PDF üretilecek bellekteki kopyaya basılır. Saklanan özgün dosya değişmez.
// Basılan işaret yeniden okunarak denetlenir. Bir bölümde, sayfada ya da PDF yaprağında yoksa
// çıktı verilmez. Metin editörünün filigran alanına güvenilmez.
export function markingFailed(lang = 'tr') {
  return Object.assign(
    new Error(
      lang === 'en'
        ? 'No PDF was produced because the classification marking could not be printed.'
        : 'Tasnif işareti basılamadığı için PDF verilmedi.',
    ),
    { status: 409, code: 'MARKING_FAILED' },
  );
}

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const squash = (s) => String(s).normalize('NFC').replace(/\s+/g, '');

// ---------------------------------------------------------------------------
//  DOCX
// ---------------------------------------------------------------------------
const KINDS = [
  { kind: 'header', root: 'hdr', part: 'word/gitsis-mark-header.xml' },
  { kind: 'footer', root: 'ftr', part: 'word/gitsis-mark-footer.xml' },
];
const SECT_RE = /<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g;
const P_RE = /<w:p(?=[\s>])[^>]*>(?:(?!<w:p[\s>/])[\s\S])*?<\/w:p>/g;
const REF_RE = /<w:(header|footer)Reference\b[^>]*>/g;
const attr = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1] ?? null;
const isOn = (xml, name) => {
  const tag = new RegExp(`<w:${name}\\b[^>]*>`).exec(xml)?.[0];
  return Boolean(tag) && !['0', 'false', 'off'].includes(attr(tag, 'w:val'));
};
const markParagraph = (mark) =>
  '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="C00000"/><w:sz w:val="20"/></w:rPr>' +
  `<w:t xml:space="preserve">${xmlEscape(mark)}</w:t></w:r></w:p>`;

// Sahibinin yazdığı aynı metin gizli, beyaz ya da minik olabilir. Yalnız kendi yazdığımız
// biçimdeki paragraf işaret sayılır. Benzeri varsa yenisi yine eklenir. `own`: dosyayı
// sunucu üretti, üst bilgideki işaret aynı metinle yeterlidir.
const COLORS = new Set(['C00000', '000000', 'FF0000', 'auto']);
function hasMark(xml, mark, own) {
  const want = squash(mark);
  return (xml.match(P_RE) ?? []).some((p) => {
    if (squash(paragraphText(p)) !== want || /<w:(?:vanish|webHidden|framePr|del)\b/.test(p)) return false;
    if (own) return true;
    const colors = [...p.matchAll(/<w:color\b[^>]*>/g)].map((m) => attr(m[0], 'w:val'));
    const sizes = [...p.matchAll(/<w:sz\b[^>]*>/g)].map((m) => Number(attr(m[0], 'w:val')));
    return colors.length > 0 && colors.every((c) => COLORS.has(c)) && sizes.every((n) => n >= 14);
  });
}

function addMark(xml, root, mark, own) {
  if (hasMark(xml, mark, own)) return xml;
  const open = new RegExp(`<w:${root}\\b[^>]*?(/?)>`).exec(xml);
  if (!open) return xml;
  const p = markParagraph(mark);
  if (open[1]) return xml.replace(open[0], () => `${open[0].slice(0, -2)}>${p}</w:${root}>`);
  return root === 'hdr' ? xml.replace(open[0], () => open[0] + p) : xml.replace(/<\/w:ftr>\s*$/, () => `${p}</w:ftr>`);
}

const relTarget = (target) => (target.startsWith('/') ? target.slice(1) : `word/${target.replace(/^\.\//, '')}`);

// Her bölümde basılacak her üst ve alt bilgi türünün hangi parçadan geldiği.
// Referansı olmayan tür önceki bölümden devralınır. Hiç yoksa (null) o sayfa işaretsiz basılır.
function sectionParts(doc, rels, evenOdd) {
  const byId = new Map(rels.map((r) => [r.id, relTarget(r.target)]));
  const inherited = {};
  return [...doc.matchAll(SECT_RE)].map(([xml]) => {
    for (const [tag, kind] of xml.matchAll(REF_RE)) {
      const id = /\s[\w.-]+:id\s*=\s*["']([^"']*)["']/.exec(tag)?.[1];
      inherited[`${kind}:${attr(tag, 'w:type') ?? 'default'}`] = byId.get(id) ?? null;
    }
    const types = ['default', ...(isOn(xml, 'titlePg') ? ['first'] : []), ...(evenOdd ? ['even'] : [])];
    return KINDS.flatMap(({ kind }) =>
      types.map((type) => ({ kind, type, part: inherited[`${kind}:${type}`] ?? null })),
    );
  });
}

function readParts(bytes) {
  const parts = new Map();
  for (const entry of readZipEntries(bytes, { maxEntries: 4096 })) parts.set(entry.name, entry.read());
  return parts;
}
const text = (parts, name) => parts.get(name)?.toString('utf8') ?? '';
const RELS = 'word/_rels/document.xml.rels';

function docxMarked(parts, mark, own) {
  const sections = sectionParts(
    text(parts, 'word/document.xml'),
    parseRels(text(parts, RELS)),
    isOn(text(parts, 'word/settings.xml'), 'evenAndOddHeaders'),
  );
  return sections.length > 0 && sections.flat().every(({ part }) => part && hasMark(text(parts, part), mark, own));
}

// Metin birkaç parçaya bölünmüş, öncesinde sekme ya da metin kutusu olabilir. Bu yüzden üst ve alt bilginin
// bütün yazısında aranır. Yenisi eskisinin başladığı parçaya yazılır, biçimi kalır.
const TEXT_RE = /(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g;
function replaceText(xml, old, next) {
  const from = [...xml.matchAll(TEXT_RE)]
    .map((m) => decodeXml(m[2]))
    .join('')
    .indexOf(old);
  if (from < 0) return xml;
  const to = from + old.length;
  let at = 0;
  const done = xml.replace(TEXT_RE, (_, open, body, close) => {
    const value = decodeXml(body);
    const start = at;
    at += value.length;
    if (at <= from || start >= to) return open + body + close;
    const kept = value.slice(0, Math.max(0, from - start)) + (start <= from ? next : '') + value.slice(to - start);
    return open + xmlEscape(kept) + close;
  });
  return replaceText(done, old, next);
}

// Eski biçimli damgayı üst ve alt bilgide bugünküyle değiştirir. Değişen parça yoksa false.
function renewMarks(parts) {
  let changed = false;
  for (const [name, data] of parts) {
    if (!/^word\/[^/]*\.xml$/.test(name) || !/<w:(?:hdr|ftr)\b/.test(data.subarray(0, 4096).toString('utf8'))) continue;
    const xml = data.toString('utf8');
    const next = OLD_MARKS.reduce((out, { old, text }) => replaceText(out, old, text), xml);
    if (next === xml) continue;
    parts.set(name, Buffer.from(next));
    changed = true;
  }
  return changed;
}

/** Editöre giden kopyada eski damga bugünkü biçimdedir. Saklanan dosya, sahibi kaydedince değişir. */
export function withCurrentMarks(bytes) {
  try {
    const parts = readParts(bytes);
    return renewMarks(parts) ? createZip([...parts].map(([name, data]) => ({ name, data }))) : bytes;
  } catch {
    return bytes;
  }
}

function stampDocx(parts, mark, own) {
  renewMarks(parts);
  // Kabul edilmiş bölüm geçmişindeki iç sectPr basılan bölüm değildir.
  let doc = text(parts, 'word/document.xml').replace(/<w:sectPrChange\b[\s\S]*?<\/w:sectPrChange>/g, '');
  if (!/<w:sectPr\b[^>]*?(?:\/>|>(?:(?!<\/w:sectPr>)[\s\S])*<\/w:sectPr>)\s*<\/w:body>/.test(doc))
    doc = doc.replace(/<\/w:body>/, () => '<w:sectPr/></w:body>');
  let rels = text(parts, RELS) || `${XML_DECL}<Relationships xmlns="${REL_NS}"></Relationships>`;
  const evenOdd = isOn(text(parts, 'word/settings.xml'), 'evenAndOddHeaders');
  const sections = sectionParts(doc, parseRels(rels), evenOdd);
  const added = new Set();
  const have = new Set();
  let index = -1;
  doc = doc.replace(SECT_RE, (xml) => {
    index += 1;
    const missing = sections[index].filter(({ kind, type, part }) => {
      const key = `${kind}:${type}`;
      if (part || have.has(key)) return false;
      have.add(key);
      return true;
    });
    if (!missing.length) return xml;
    const refs = missing
      .map(({ kind, type }) => {
        added.add(kind);
        return `<w:${kind}Reference xmlns:r="${R_NS}" w:type="${type}" r:id="gitsisMark_${kind}"/>`;
      })
      .join('');
    // Kopuk referans (parçası olmayan) aynı türde ikinci kez kalmasın.
    const clean = missing.reduce(
      (s, { kind, type }) =>
        s.replace(REF_RE, (tag, k) => (k === kind && (attr(tag, 'w:type') ?? 'default') === type ? '' : tag)),
      xml,
    );
    const open = /^<w:sectPr\b[^>]*?(\/?)>/.exec(clean);
    return open[1] ? `${open[0].slice(0, -2)}>${refs}</w:sectPr>` : open[0] + refs + clean.slice(open[0].length);
  });
  let types = text(parts, '[Content_Types].xml');
  for (const { kind, root, part } of KINDS) {
    if (!added.has(kind)) continue;
    parts.set(part, Buffer.from(`${XML_DECL}<w:${root} xmlns:w="${W_NS}">${markParagraph(mark)}</w:${root}>`));
    rels = rels.replace(
      /<\/Relationships>\s*$/,
      () => `<Relationship Id="gitsisMark_${kind}" Type="${R_NS}/${kind}" Target="${part.slice(5)}"/></Relationships>`,
    );
    types = types.replace(
      /<\/Types>\s*$/,
      () =>
        `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/></Types>`,
    );
  }
  for (const { kind, part } of sections.flat()) {
    if (!part || !parts.has(part)) continue;
    const { root } = KINDS.find((k) => k.kind === kind);
    parts.set(part, Buffer.from(addMark(text(parts, part), root, mark, own)));
  }
  parts.set('word/document.xml', Buffer.from(doc));
  parts.set(RELS, Buffer.from(rels));
  parts.set('[Content_Types].xml', Buffer.from(types));
}

// ---------------------------------------------------------------------------
//  XLSX
// ---------------------------------------------------------------------------
const HF_FIELDS = ['oddHeader', 'oddFooter', 'evenHeader', 'evenFooter', 'firstHeader', 'firstFooter'];
// headerFooter'dan sonra gelen üst düzey öğeler (ECMA-376 sırası, çalışma ve grafik sayfası).
const AFTER_HF = new Set(
  (
    'rowBreaks colBreaks customProperties cellWatches ignoredErrors smartTags drawing legacyDrawing legacyDrawingHF ' +
    'drawingHF picture oleObjects controls webPublishItems tableParts extLst'
  ).split(' '),
);
const isSheet = (name) => /^xl\/(?:worksheets|chartsheets)\/[^/]+\.xml$/i.test(name);

// Kök öğenin doğrudan çocukları. customSheetViews içindeki headerFooter ve hücrelerdeki extLst sayılmaz.
function topLevel(xml) {
  const children = [];
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let depth = 0;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const [tag, close, name, rest] = m;
    if (close) {
      depth -= 1;
      if (depth === 1) children.at(-1).end = m.index + tag.length;
      if (depth === 0) return { children, end: m.index };
      continue;
    }
    const empty = rest.endsWith('/');
    if (depth === 1) children.push({ name, start: m.index, end: m.index + tag.length, tag });
    if (empty) continue;
    depth += 1;
    // Hücre verisi büyüktür ve üst düzey öğe taşımaz.
    if (depth === 2 && name === 'sheetData') {
      const at = xml.indexOf('</sheetData>', re.lastIndex);
      if (at < 0) return null;
      re.lastIndex = at;
    }
  }
  return null;
}

const xmlDecode = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

// '&L', '&C', '&R' bölümleri. '&&' düz bir işarettir. Kodsuz başlangıç ortadadır.
function sectionsOf(value) {
  const out = { L: '', C: '', R: '' };
  let at = 'C';
  for (const [token] of value.matchAll(/&&|&[LCR]|&?[^&]*/g)) {
    if (/^&[LCR]$/.test(token)) at = token[1];
    else out[at] += token;
  }
  return out;
}

const markValue = (mark) => `&B${mark.replace(/[\r\n]+/g, ' ').replaceAll('&', '&&')}&B`;
function withMark(value, mark) {
  const s = sectionsOf(value);
  const own = markValue(mark);
  if (s.C.startsWith(own)) return value;
  const full = `${s.L ? `&L${s.L}` : ''}&C${own}${s.C ? `\n${s.C}` : ''}${s.R ? `&R${s.R}` : ''}`;
  // Excel sınırı 255 karakterdir. Sığmıyorsa işaret kalır, eski metin bu kopyada düşer.
  return full.length <= 255 ? full : `&C${own}`;
}

function headerFooterValues(xml) {
  const node = topLevel(xml)?.children.find((c) => c.name === 'headerFooter');
  if (!node) return null;
  const body = xml.slice(node.start, node.end);
  return new Map(
    HF_FIELDS.map((f) => [f, xmlDecode(new RegExp(`<${f}\\b[^>]*>([\\s\\S]*?)</${f}>`).exec(body)?.[1] ?? '')]),
  );
}

function stampSheet(xml, mark, lang) {
  const top = topLevel(xml);
  if (!top) throw markingFailed(lang);
  const values = headerFooterValues(xml);
  const old = top.children.find((c) => c.name === 'headerFooter');
  const open = old ? old.tag.replace(/\/?>$/, '>') : '<headerFooter>';
  const node =
    open +
    HF_FIELDS.map((f) => `<${f}>${xmlEscape(withMark(values?.get(f) ?? '', mark))}</${f}>`).join('') +
    '</headerFooter>';
  if (old) return xml.slice(0, old.start) + node + xml.slice(old.end);
  const at = top.children.find((c) => AFTER_HF.has(c.name) || c.name.endsWith(':AlternateContent'))?.start ?? top.end;
  return xml.slice(0, at) + node + xml.slice(at);
}

function xlsxMarked(parts, mark) {
  const sheets = [...parts.keys()].filter(isSheet);
  return (
    sheets.length > 0 &&
    sheets.every((name) => {
      const values = headerFooterValues(text(parts, name));
      return values && HF_FIELDS.every((f) => sectionsOf(values.get(f)).C.startsWith(markValue(mark)));
    })
  );
}

/**
 * Bellekteki DOCX ya da XLSX kopyasına tasnif işareti basar ve sonucu yeniden okuyup doğrular.
 * DOCX'te her bölümün basılan her üst ve alt bilgisi, XLSX'te her sayfanın tek, çift ve ilk
 * sayfa alanları işaretlenir.
 * @returns {Buffer} yeni bayt dizisi; basılamıyorsa 409 MARKING_FAILED
 */
export function stampOffice(bytes, fileType, mark, { lang = 'tr', own = false } = {}) {
  if (!mark?.trim() || !['docx', 'xlsx'].includes(fileType)) throw markingFailed(lang);
  const marked = fileType === 'docx' ? docxMarked : xlsxMarked;
  let out;
  try {
    const parts = readParts(bytes);
    if (fileType === 'docx') stampDocx(parts, mark, own);
    else
      for (const name of [...parts.keys()].filter(isSheet))
        parts.set(name, Buffer.from(stampSheet(text(parts, name), mark, lang)));
    out = createZip([...parts].map(([name, data]) => ({ name, data })));
    if (marked(readParts(out), mark, own)) return out;
  } catch (e) {
    if (e?.status === 413) throw e;
  }
  throw markingFailed(lang);
}

/** Dönüştürülen PDF'in her yaprağında işaret okunabilmelidir. Biri bile eksikse dosya verilmez. */
export async function assertPdfMarked(pdf, mark, lang = 'tr') {
  const [{ runExtractTask }, { EXTRACT_LIMITS }] = await Promise.all([
    import('./extractWorker.js'),
    import('./documentText.js'),
  ]);
  const { maxTextChars, maxPdfPages, timeoutMs, maxMemoryMb } = EXTRACT_LIMITS;
  let pages;
  try {
    ({ pages } = await runExtractTask(
      'pdf-pages',
      { buffer: new Uint8Array(pdf), limits: { maxTextChars, maxPdfPages } },
      { timeoutMs, maxMemoryMb },
    ));
  } catch {
    throw markingFailed(lang);
  }
  const want = squash(mark);
  // "GİZLİ" arayan denetim "ÇOK GİZLİ" yazısıyla yetinmez.
  const longer = Object.values(MARKS)
    .flatMap((t) => t.marks.map((_, i) => squash(markText(t, i + 1))))
    .filter((m) => m !== want && m.includes(want));
  const shows = (page) => longer.reduce((s, m) => s.replaceAll(m, '|'), squash(page)).includes(want);
  if (!pages?.length || !pages.every(shows)) throw markingFailed(lang);
}
