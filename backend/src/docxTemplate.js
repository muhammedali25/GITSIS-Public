import { extensionMarkers, extensionBlocks } from './tdkExtensions.js';
import { createHash } from 'node:crypto';
// ============================================================================
//  docxTemplate.js — 7a (IP-7.2): KURUM WORD SABLONU motoru (saf; DB yok).
//
//  Bir .docx / .dotx sablonu okunur, dogrulanir ve yer tutucular doldurularak
//  yeni bir .docx AKITILIR. Sablonun sayfa duzeni, ust/alt bilgileri (logo
//  gorselleri ve alanlar dahil), stilleri, numaralandirma tanimlari, kapak ve
//  on sayfalari aynen korunur: degistirilmeyen her ZIP girdisi BAYT BAYT
//  kopyalanir; yalniz su parcalar yeniden yazilir:
//    [Content_Types].xml, _rels/.rels, word/document.xml (+ rels), styles.xml
//    (eksik stiller eklenir), numbering.xml (madde imi tanimi eklenir),
//    settings.xml (attachedTemplate silinir, updateFields), header*/footer*
//    (yer tutucular, gizlilik bandi, TASLAK filigrani), docProps/custom.xml.
//
//  YER TUTUCU DILI (ayrinti: denetim/yol-haritasi/13-...md §2):
//    {{ad}} ya da {{ad anahtar=deger}}; ad: harf/rakam/nokta/alt cizgi.
//    Word bir yer tutucuyu birden cok "run"a bolse de (yazim denetimi, bicim
//    degisimi) once paragrafin metni birlestirilir, sonra eslenir; deger
//    yer tutucunun BASLADIGI run'in bicimini alir.
//    Satir ici (inline): metin degeri (belge.kod, tarih, ...) ya da alan
//    (sayfa -> PAGE, sayfa.toplam -> NUMPAGES). Ust/alt bilgide ve metin
//    kutularinda da calisir.
//    Blok: paragrafta TEK BASINA durmali (icindekiler, icerik, imzalar,
//    degisiklik_gecmisi, izlenebilirlik, dogrulama_matrisi, belge_bilgisi);
//    paragrafin tamami blok icerigiyle degistirilir. Ust/alt bilgide blok
//    desteklenmez. Bir ve yalnız bir ana gövde gerekir.
//    Bilinmeyen yer tutucu: dogrulama raporunda listelenir; ciktida oldugu
//    gibi KALIR (dosya asla bozulmaz).
//
//  GUVENLIK (kapali ag): dis iliski (TargetMode="External") yalniz kopru
//  (hyperlink) icin kabul edilir (uyari); attachedTemplate, dis gorsel, OLE,
//  alt belge, cerceve vb. dis baglanti -> yukleme REDDEDILIR. Makrolu dosya
//  (vbaProject) ve DOCTYPE/ENTITY iceren XML reddedilir. ZIP bombasi sinirlari
//  (girdi sayisi, acilmis toplam boyut) zipUtil + TEMPLATE_LIMITS ile.
// ============================================================================
import { readZipEntries } from './zipUtil.js';
import { checkWellFormed } from './xmlCheck.js';
import { xmlEscape } from './xlsxStream.js';
import { inspectTemplateParts } from './wordTemplateSafety.js';

export const TEMPLATE_LIMITS = {
  maxFileBytes: 10 * 1024 * 1024,
  maxEntries: 600,
  maxUnzippedBytes: 60 * 1024 * 1024,
  maxPlaceholders: 500,
  maxBlocks: 32,
};

const bad = (message, status = 400, code) => Object.assign(new Error(message), { status, code });

// ---------------------------------------------------------------------------
//  Yer tutucu katalogu
// ---------------------------------------------------------------------------
export const TDK_MARKERS = Object.freeze({
  ...extensionMarkers,
  tdk04: 'tdk04.muayene',
  tdk15: 'tdk15.yontem',
  tdk21: 'tdk21.izler',
  tdk22: 'tdk22.sonuclar',
});
export const PLACEHOLDERS = {
  ...extensionBlocks,
  'tdk.sozlesme': { kind: 'inline', alias: 'quality.contract', tr: 'Sözleşme adı' },
  'tdk.sozlesmeno': { kind: 'inline', alias: 'quality.contractNumber', tr: 'Sözleşme numarası' },
  'tdk.sdil': { kind: 'inline', alias: 'quality.cdrl', tr: 'SDİL numarası' },
  'tdk.yazarlar': { kind: 'block', alias: 'quality.authors', tr: 'Teknik şartnameyi hazırlayanlar' },
  'tdk.kisaltmalar': { kind: 'block', alias: 'quality.abbr', tr: 'Test raporu kısaltmaları' },
  'tdk.sapmalar': { kind: 'block', alias: 'quality.deviations', tr: 'TDK · Sapmalar ve düzeltmeler' },
  'tdk.numara': { kind: 'inline', alias: 'quality.tdk.numara', tr: 'TDK · Doküman numarası' },
  'tdk.yayin': { kind: 'inline', alias: 'quality.tdk.yayin', tr: 'TDK · Sürüm ve yayın durumu' },
  'tdk.antet': { kind: 'inline', alias: 'quality.tdk.antet', tr: 'TDK · Antet bilgisi' },
  'tdk.kaynak': { kind: 'inline', alias: 'quality.tdk.kaynak', tr: 'TDK · Doküman kodu ve rapor kaynağı' },
  'tdk.hazirlayan': { kind: 'inline', alias: 'quality.tdk.hazirlayan', tr: 'TDK · Kayıtlı hazırlayan' },
  'tdk.kontrol': { kind: 'inline', alias: 'quality.tdk.kontrol', tr: 'TDK · Kayıtlı kontrol eden' },
  'tdk.onay': { kind: 'inline', alias: 'quality.tdk.onay', tr: 'TDK · Kayıtlı onaylayan' },
  'tdk.sahip': { kind: 'inline', alias: 'quality.tdk.sahip', tr: 'TDK · Doküman sahibi' },
  'tdk.aciklama': { kind: 'inline', alias: 'quality.tdk.aciklama', tr: 'TDK · Sistem tanımı' },
  'tdk.referanslar': { kind: 'block', alias: 'quality.tdk.referanslar', tr: 'TDK · İlgili dokümanlar' },
  'tdk04.muayene': { kind: 'block', alias: 'quality.tdk04.muayene', tr: 'TDK · Muayene tablosu' },
  'tdk15.yontem': { kind: 'block', alias: 'quality.tdk15.yontem', tr: 'TDK · Vasıflandırma yöntemleri' },
  'tdk.emniyet': { kind: 'block', alias: 'quality.tdk.emniyet', tr: 'TDK · Emniyet başlığı altındaki maddeler' },
  'tdk.oncelik': { kind: 'block', alias: 'quality.tdk.oncelik', tr: 'TDK · Madde öncelikleri' },
  'tdk21.izler': { kind: 'block', alias: 'quality.tdk21.izler', tr: 'TDK · Test ve gereksinim eşleşmeleri' },
  'tdk22.sonuclar': { kind: 'block', alias: 'quality.tdk22.sonuclar', tr: 'TDK · Tekil test sonuçları' },
  'tdk.sorunlar': { kind: 'block', alias: 'quality.tdk.sorunlar', tr: 'TDK · Engelli ve başarısız testler' },
  'tdk.iyilestirme': { kind: 'block', alias: 'quality.tdk.iyilestirme', tr: 'TDK · Önerilen test işlemleri' },
  'tdk.gunluk': { kind: 'block', alias: 'quality.tdk.gunluk', tr: 'TDK · Koşum günlüğü' },
  // satir ici metin
  'belge.kod': { kind: 'inline', alias: 'doc.code', tr: 'Belge kodu (ör. SGD-01)' },
  'belge.numara': { kind: 'inline', alias: 'doc.number', tr: 'Belge numarası (atanmamışsa boş)' },
  'belge.stok_no': { kind: 'inline', alias: 'doc.stockNumber', tr: 'Sistem / ürün stok numarası' },
  'belge.baslik': { kind: 'inline', alias: 'doc.title', tr: 'Belge başlığı' },
  'belge.surum': {
    kind: 'inline',
    alias: 'doc.version',
    tr: "Belge sürüm etiketi (baseline'dan dışa aktarımda baseline'ın etiketi)",
  },
  'belge.durum': { kind: 'inline', alias: 'doc.status', tr: 'Belge durumu (Taslak / İncelemede / Onaylı / Geçersiz)' },
  'belge.tip': { kind: 'inline', alias: 'doc.type', tr: 'Doküman türü adı' },
  'belge.sahibi': { kind: 'inline', alias: 'doc.owner', tr: 'Belge sahibi (ad soyad)' },
  'belge.revize': { kind: 'inline', alias: 'doc.revision', tr: 'Kayıtlı revizyon numarası' },
  'belge.hazirlayan': { kind: 'inline', alias: 'doc.preparedBy', tr: 'Kayıtlı hazırlayan' },
  'belge.inceleyenler': { kind: 'inline', alias: 'doc.reviewers', tr: 'Yetkili gözden geçirenler' },
  'belge.kontrol': { kind: 'inline', alias: 'doc.controllers', tr: 'Yetkili kontrol edenler' },
  'belge.onay': { kind: 'inline', alias: 'doc.approvers', tr: 'Atanmış onay makamı' },
  'belge.aciklama': { kind: 'inline', alias: 'doc.description', tr: 'Belge açıklaması' },
  'proje.ad': { kind: 'inline', alias: 'project.name', tr: 'Proje adı' },
  'proje.kod': { kind: 'inline', alias: 'project.code', tr: 'Proje kod öneki' },
  tarih: { kind: 'inline', alias: 'date', tr: 'Dışa aktarım tarihi (gg.aa.yyyy)' },
  hazirlayan: { kind: 'inline', alias: 'author', tr: 'Dışa aktaran kullanıcı' },
  gizlilik: { kind: 'inline', alias: 'classification', tr: 'Gizlilik derecesinin adı (ör. "Gizli")' },
  'gizlilik.seviye': { kind: 'inline', alias: 'classification.level', tr: 'Gizlilik seviyesi (1–5)' },
  'gizlilik.bant': {
    kind: 'inline',
    alias: 'classification.banner',
    tr: 'Gizlilik bandı metni (çıktı profilindeki seviye metni; yoksa "GİZLİ")',
  },
  'baseline.ad': { kind: 'inline', alias: 'baseline.name', tr: 'Baseline adı (canlı veride boş)' },
  'baseline.etiket': { kind: 'inline', alias: 'baseline.label', tr: 'Baseline sürüm etiketi' },
  'baseline.tarih': { kind: 'inline', alias: 'baseline.date', tr: 'Baseline tarihi' },
  'icerik.sayi': { kind: 'inline', alias: 'content.count', tr: 'Belgedeki gereksinim sayısı' },
  // satir ici alan
  sayfa: { kind: 'field', alias: 'page', instr: 'PAGE', tr: 'Sayfa numarası (Word alanı)' },
  'sayfa.toplam': { kind: 'field', alias: 'pages', instr: 'NUMPAGES', tr: 'Toplam sayfa (Word alanı)' },
  // blok
  icindekiler: { kind: 'block', alias: 'toc', tr: 'Gerçek Word içindekiler alanı (seviye=1..9, vars. 3)' },
  basliklar: { kind: 'block', alias: 'list_of_headings', tr: 'Başlıklar listesi (seviye=1..9)' },
  sekiller: { kind: 'block', alias: 'list_of_figures', tr: 'Şekiller listesi (Word alanı)' },
  tablolar: { kind: 'block', alias: 'list_of_tables', tr: 'Tablolar listesi (Word alanı)' },
  icerik: { kind: 'block', alias: 'content', tr: 'Belgenin gövdesi, ana hat sırasıyla' },
  imzalar: { kind: 'block', alias: 'signatures', tr: "İmza tablosu (baseline'dan; canlı veride imza bekleniyor)" },
  degisiklik_gecmisi: {
    kind: 'block',
    alias: 'revision_history',
    tr: "Değişiklik geçmişi tablosu (belge baseline'larından)",
  },
  izlenebilirlik: {
    kind: 'block',
    alias: 'traceability',
    tr: 'İleri ve ters gereksinim izlenebilirliği (yalnız kimlikler)',
  },
  dogrulama_matrisi: {
    kind: 'block',
    alias: 'verification_matrix',
    tr: 'Doğrulama matrisi (yöntem, doğrulayan test, sonuç)',
  },
  belge_bilgisi: {
    kind: 'block',
    alias: 'document_info',
    tr: 'Belge bilgi tablosu (tarih, hazırlayan, baseline, kapsam, gizlilik)',
  },
  // Asama 6 (IP-6.7): belgede gecen sozluk terimleri
  kisaltmalar: {
    kind: 'block',
    alias: 'abbreviations',
    tr: 'Kısaltmalar tablosu (belgede geçen ve sözlükte tanımlı kısaltmalar)',
  },
  sozluk: { kind: 'block', alias: 'glossary', tr: 'Terimler sözlüğü tablosu (belgede geçen terimler ve tanımları)' },
};
const ALIAS = new Map(Object.entries(PLACEHOLDERS).map(([k, v]) => [v.alias, k]));
export const OFFICE_FIELDS = {
  PROJECT_NAME: 'proje.ad',
  PROJECT_CODE: 'proje.kod',
  DOCUMENT_TITLE: 'belge.baslik',
  DOCUMENT_NUMBER: 'belge.numara',
  DOCUMENT_VERSION: 'belge.surum',
  DOCUMENT_REVISION: 'belge.revize',
  CLASSIFICATION: 'gizlilik',
  DOCUMENT_OWNER: 'belge.sahibi',
  PREPARED_BY: 'belge.hazirlayan',
  REVIEWERS: 'belge.inceleyenler',
  CONTROLLERS: 'belge.kontrol',
  APPROVERS: 'belge.onay',
  EXPORT_DATE: 'tarih',
  REVISION_HISTORY: 'degisiklik_gecmisi',
  TABLE_OF_CONTENTS: 'icindekiler',
  LIST_OF_HEADINGS: 'basliklar',
  LIST_OF_FIGURES: 'sekiller',
  LIST_OF_TABLES: 'tablolar',
  DOCUMENT_CONTENT: 'icerik',
  TRACEABILITY_MATRIX: 'izlenebilirlik',
};
for (const [key, name] of Object.entries(OFFICE_FIELDS)) ALIAS.set(key.toLowerCase(), name);
ALIAS.set('baslik_listesi', 'basliklar');
ALIAS.set('sekil_listesi', 'sekiller');
ALIAS.set('tablo_listesi', 'tablolar');
export const placeholderNames = () => Object.keys(PLACEHOLDERS);

/** "{{ belge.kod }}" icerigini { name, args } olarak cozer (bilinmeyen ad da doner). */
export function parsePlaceholder(inner) {
  const parts = String(inner).trim().split(/\s+/);
  const raw = (parts.shift() || '').toLowerCase();
  const name = Object.hasOwn(PLACEHOLDERS, raw) ? raw : ALIAS.get(raw) || raw;
  const known = Object.hasOwn(PLACEHOLDERS, name);
  const valid =
    /^[\p{L}\d_.-]+$/u.test(raw) &&
    (!parts.length ||
      (['icindekiler', 'basliklar'].includes(name) && parts.length === 1 && /^(seviye|level)=[1-9]$/i.test(parts[0])));
  const args = {};
  for (const p of parts) {
    const m = /^([a-z_çğıöşü]+)=(.{1,40})$/i.exec(p);
    if (m && valid) args[m[1].toLowerCase()] = m[2];
  }
  return { name, raw, args, known, valid, def: known ? PLACEHOLDERS[name] : null };
}

// ---------------------------------------------------------------------------
//  XML yardimcilari
// ---------------------------------------------------------------------------
const esc = xmlEscape;
const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const decodeXml = (s) =>
  String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
const attrOf = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decodeXml(m[2] ?? m[3]) : null;
};
const PH_RE = /\{\{([^{}]{1,120}?)\}\}/g;
// En icteki paragraf (ic ice paragraf ICERMEYEN; metin kutusu paragraflari ayri eslesir).
const P_RE = /<w:p(?=[\s>/])[^>]*?(?:\/>|>(?:(?!<w:p[\s>/])[\s\S])*?<\/w:p>)/g;
const T_RE = /<w:t(?=[\s>/])([^>]*?)(?:\/>|>([^<]*)<\/w:t>)/g;
// Ic ice paragraflar (metin kutusu tasiyan paragraf): en icteki paragraflar
// islenip gecici isaretle degistirilir, boylece onlari TASIYAN dis paragraf da
// "en icteki" olarak eslesir. Dis paragraf yalniz KENDI calistirmalarinin
// metniyle gorulur (ic paragraflarin metni isarettir). Kurum sablonlarinda
// ustbilgideki yer tutucu, filigran / metin kutusu capasi olan paragrafta
// durabilir; tek gecis onu atlardi.
const NEST_MARK = '\uE0F0';
const NEST_RE = new RegExp(`${NEST_MARK}(\\d+)${NEST_MARK}`, 'g');
const MAX_NEST = 6;
function mapParagraphs(xml, fn) {
  if (String(xml).includes(NEST_MARK)) return String(xml).replace(P_RE, (p) => fn(p, 0));
  const stash = [];
  let cur = String(xml);
  for (let depth = 0; depth < MAX_NEST; depth += 1) {
    let hit = false;
    cur = cur.replace(P_RE, (p) => {
      hit = true;
      // Dis paragraf: yalniz kendi metninde yer tutucu varsa islenir.
      const out = depth === 0 || paragraphText(p).includes('{{') ? fn(p, depth) : p;
      stash.push(out);
      return `${NEST_MARK}${stash.length - 1}${NEST_MARK}`;
    });
    if (!hit) break;
  }
  let out = cur;
  for (let guard = 0; guard <= MAX_NEST && out.includes(NEST_MARK); guard += 1)
    out = out.replace(NEST_RE, (_, i) => stash[Number(i)]);
  return out;
}
/** Tum paragraflar (ic ice olanlar dahil); dis paragrafin metni yalniz kendi calistirmalaridir. */
function allParagraphs(xml) {
  const list = [];
  mapParagraphs(xml, (p) => {
    list.push(p);
    return p;
  });
  return list;
}
const MARK = '';
const BLOCK_MARK = '';
// Reserved by the package validator. Mapped content must not consume a real
// {{belge_bilgisi}} placeholder or be parsed as template text a second time.
export const PURPOSE_SLOT = `${BLOCK_MARK}purpose${BLOCK_MARK}`;

/** Paragraf metni (w:t birlesimi, cozulmus). */
export function paragraphText(pXml) {
  let s = '';
  for (const m of pXml.matchAll(T_RE)) s += decodeXml(m[2] ?? '');
  return s;
}

/**
 * Paragraftaki yer tutuculari degistirir. `replace(ph) -> string|null` (null: dokunma).
 * Deger, eslesmenin basladigi w:t'ye yazilir (o run'in bicimi korunur); eslesmenin
 * yayildigi diger w:t'lerden ilgili kisim silinir.
 */
function substituteParagraph(pXml, replace) {
  const ts = [];
  let concat = '';
  for (const m of pXml.matchAll(T_RE)) {
    const text = decodeXml(m[2] ?? '');
    ts.push({ index: m.index, length: m[0].length, attrs: m[1] || '', text, start: concat.length });
    concat += text;
  }
  if (!concat.includes('{{')) return { xml: pXml, found: [] };
  const found = [];
  const edits = []; // { ms, me, value }
  for (const m of concat.matchAll(PH_RE)) {
    const ph = parsePlaceholder(m[1]);
    found.push(ph);
    const value = replace(ph);
    if (value === null || value === undefined) continue;
    edits.push({ ms: m.index, me: m.index + m[0].length, value: String(value) });
  }
  if (!edits.length) return { xml: pXml, found };
  // Her w:t icin yeni metin
  const newText = ts.map((t) => t.text);
  for (const e of edits.reverse()) {
    let first = true;
    for (let k = 0; k < ts.length; k++) {
      const t = ts[k];
      const ts0 = t.start;
      const te0 = t.start + t.text.length;
      if (te0 <= e.ms || ts0 >= e.me) continue;
      if (t.text.length === 0) continue;
      const cur = newText[k];
      // bu w:t icindeki yerel aralik (yalniz ilk degisiklik uygulanmis olabilir: sondan basa gidiyoruz)
      const a = Math.max(e.ms, ts0) - ts0;
      const b = Math.min(e.me, te0) - ts0;
      const isFirst = first && e.ms >= ts0;
      newText[k] = cur.slice(0, a) + (isFirst ? e.value : '') + cur.slice(b);
      if (isFirst) first = false;
    }
  }
  let out = '';
  let last = 0;
  ts.forEach((t, k) => {
    out += pXml.slice(last, t.index);
    let attrs = t.attrs.replace(/\s*\/$/, '');
    if (!/xml:space=/.test(attrs)) attrs += ' xml:space="preserve"';
    out += `<w:t${attrs}>${esc(newText[k])}</w:t>`;
    last = t.index + t.length;
  });
  out += pXml.slice(last);
  return { xml: out, found };
}

/** Paragraf yalniz tek bir yer tutucudan mi olusuyor? */
function soleBlockPlaceholder(pXml) {
  const text = paragraphText(pXml).trim();
  const m = /^\{\{([^{}]{1,120}?)\}\}$/.exec(text);
  if (!m) return null;
  const ph = parsePlaceholder(m[1]);
  return ph.def?.kind === 'block' ? ph : null;
}

function fieldRuns(rPr, instr, shown) {
  const r = (inner) => `<w:r>${rPr}${inner}</w:r>`;
  return (
    r('<w:fldChar w:fldCharType="begin"/>') +
    r(`<w:instrText xml:space="preserve"> ${instr} </w:instrText>`) +
    r('<w:fldChar w:fldCharType="separate"/>') +
    r(`<w:t>${esc(shown)}</w:t>`) +
    r('<w:fldChar w:fldCharType="end"/>')
  );
}

/** w:t icine birakilan F<n> isaretlerini run'i bolup alan run'larina cevirir. */
function expandFieldMarkers(xml, fields) {
  const RUN = /<w:r(?=[\s>])[^>]*>(?:(?!<\/w:r>)[\s\S])*?<\/w:r>/g;
  return xml.replace(RUN, (run) => {
    if (!run.includes(MARK)) return run;
    const open = /^<w:r(?=[\s>])[^>]*>/.exec(run)[0];
    const rPr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run)?.[0] || '';
    let rest = run;
    let out = '';
    for (;;) {
      const at = rest.indexOf(`${MARK}F`);
      if (at < 0) break;
      const end = rest.indexOf(MARK, at + 2);
      const idx = Number(rest.slice(at + 2, end));
      const f = fields[idx];
      if (end < 0 || !f) throw bad('Şablonda geçersiz bir Word alanı var.', 422, 'PLACEHOLDER_INVALID');
      out += `${rest.slice(0, at)}</w:t></w:r>${fieldRuns(rPr, f.instr, f.shown)}`;
      rest = `${open}${rPr}<w:t xml:space="preserve">${rest.slice(end + 1)}`;
    }
    return out + rest;
  });
}

// ---------------------------------------------------------------------------
//  Paket okuma
// ---------------------------------------------------------------------------
export function readPackage(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer || []);
  if (buffer.length > TEMPLATE_LIMITS.maxFileBytes)
    throw bad(`Şablon en fazla ${TEMPLATE_LIMITS.maxFileBytes / 1024 / 1024} MB olabilir.`, 413, 'TEMPLATE_TOO_LARGE');
  let entries;
  try {
    entries = readZipEntries(buffer, {
      maxEntries: TEMPLATE_LIMITS.maxEntries,
      maxTotalBytes: TEMPLATE_LIMITS.maxUnzippedBytes,
    });
  } catch (e) {
    if (e.status === 413) throw bad('Şablon arşivi sınırları aşıyor.', 413, 'TEMPLATE_TOO_LARGE');
    throw bad('Geçerli bir Word (.docx/.dotx) dosyası seçin.', 400, 'TEMPLATE_INVALID');
  }
  if (entries.length > TEMPLATE_LIMITS.maxEntries)
    throw bad('Şablon arşivinde çok fazla girdi var.', 413, 'TEMPLATE_TOO_LARGE');
  const map = new Map();
  const seen = new Set();
  let total = 0;
  for (const e of entries) {
    const key = e.name.normalize('NFC').toLowerCase();
    if (
      !key ||
      seen.has(key) ||
      e.encrypted ||
      e.name.length > 512 ||
      /[\\:\uFFFD]|^\/|\/\/|(?:^|\/)\.{1,2}(?:\/|$)|%(?:2e|2f|5c)/i.test(key)
    )
      throw bad('Şablonda geçersiz veya yinelenen bir dosya var.', 400, 'TEMPLATE_INVALID');
    seen.add(key);
    if (e.name.endsWith('/')) continue;
    let data;
    try {
      data = e.read(Math.max(1, Math.min(e.size, TEMPLATE_LIMITS.maxUnzippedBytes - total)));
      if (/\.(?:xml|rels)$/i.test(key)) new TextDecoder('utf-8', { fatal: true }).decode(data);
    } catch {
      throw bad('Şablonun bir parçası okunamadı. Word ile yeniden kaydedin.', 400, 'TEMPLATE_INVALID');
    }
    total += data.length;
    if (total > TEMPLATE_LIMITS.maxUnzippedBytes)
      throw bad('Şablonun açılmış boyutu sınırı aşıyor.', 413, 'TEMPLATE_TOO_LARGE');
    map.set(e.name, data);
  }
  const names = [...map.keys()];
  return {
    names,
    has: (n) => map.has(n),
    get: (n) => map.get(n) || null,
    text: (n) => (map.has(n) ? map.get(n).toString('utf8') : null),
  };
}

const resolveTarget = (part, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const base = part
    .slice(0, part.lastIndexOf('/') + 1)
    .split('/')
    .filter(Boolean);
  for (const seg of target.split('/')) {
    if (seg === '..') base.pop();
    else if (seg !== '.' && seg) base.push(seg);
  }
  return base.join('/');
};
export function parseRels(xml) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<Relationship\b[^>]*\/?>/g)) {
    out.push({
      tag: m[0],
      id: attrOf(m[0], 'Id'),
      type: attrOf(m[0], 'Type') || '',
      target: attrOf(m[0], 'Target') || '',
      external: attrOf(m[0], 'TargetMode') === 'External',
    });
  }
  return out;
}
const relType = (t) => t.slice(t.lastIndexOf('/') + 1);

const HEADING_ALIASES = (n) => [`heading ${n}`, `başlık ${n}`, `baslik ${n}`];
const STYLE_ROLES = {
  title: ['title', 'konu başlığı', 'baslik'],
  subtitle: ['subtitle', 'alt başlık'],
  body: ['body text', 'gövde metni', 'govde metni'],
  label: ['gitsis label', 'label'],
  cell: ['gitsis cell', 'table cell'],
  spacer: ['gitsis spacer', 'spacer'],
  table: ['table grid', 'tablo kılavuzu', 'tablo kilavuzu'],
  caption: ['caption', 'resim yazısı', 'resim yazisi'],
  listBullet: ['list bullet', 'madde işareti', 'madde isareti'],
  listParagraph: ['list paragraph', 'liste paragrafı', 'liste paragrafi'],
  tocHeading: ['toc heading', 'tok başlığı', 'içindekiler başlığı'],
  header: ['header', 'üst bilgi', 'ust bilgi'],
  footer: ['footer', 'alt bilgi'],
};

const styleName = (name) => name.trim().normalize('NFC').toLowerCase().replaceAll('i\u0307', 'i').replaceAll('ı', 'i');

function parseStyles(xml) {
  const styles = [];
  for (const m of String(xml || '').matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)) {
    const open = /^<w:style\b[^>]*>/.exec(m[0])[0];
    const value = (tag) => attrOf(new RegExp(`<w:${tag}\\b[^>]*>`).exec(m[0])?.[0] || '', 'w:val');
    const numId = value('numId');
    styles.push({
      id: attrOf(open, 'w:styleId'),
      type: attrOf(open, 'w:type'),
      isDefault: attrOf(open, 'w:default') === '1' || attrOf(open, 'w:default') === 'true',
      name: styleName(value('name') || ''),
      aliases: (value('aliases') || '').split(',').map(styleName).filter(Boolean),
      basedOn: value('basedOn'),
      numbered: numId === null ? undefined : Number(numId) > 0,
      xml: m[0],
    });
  }
  // A derived heading can inherit its list. An explicit numId=0 cancels it.
  // Memoize the chain and stop at cycles in edited templates.
  const byId = new Map(styles.map((s) => [s.id, s]));
  for (const style of styles) {
    const path = new Set();
    let parent = style;
    while (parent && parent.numbered === undefined && !path.has(parent)) {
      path.add(parent);
      parent = parent.basedOn ? byId.get(parent.basedOn) : null;
    }
    for (const entry of path) entry.numbered = Boolean(parent?.numbered);
  }
  return styles;
}

/** Sablon stillerini rollere esler (ad yerlesik Ingilizce ad ya da Turkce takma ad). */
export function resolveStyles(stylesXml) {
  const list = parseStyles(stylesXml);
  const byName = new Map();
  for (const s of list) if (s.name && !byName.has(`${s.type}:${s.name}`)) byName.set(`${s.type}:${s.name}`, s);
  for (const s of list)
    for (const alias of s.aliases) {
      const key = `${s.type}:${alias}`;
      if (!byName.has(key)) byName.set(key, s);
    }
  const find = (type, names) => names.map((n) => byName.get(`${type}:${styleName(n)}`)).find(Boolean) || null;
  const found = {};
  const missing = [];
  for (let n = 1; n <= 9; n++) {
    const s = find('paragraph', HEADING_ALIASES(n));
    found[`heading${n}`] = s;
    if (!s) missing.push(`heading ${n}`);
  }
  for (let n = 1; n <= 9; n++) found[`toc${n}`] = find('paragraph', [`toc ${n}`]);
  for (const [role, names] of Object.entries(STYLE_ROLES)) {
    found[role] = find(role === 'table' ? 'table' : 'paragraph', names);
    if (!found[role] && ['body', 'table', 'caption', 'listBullet'].includes(role)) missing.push(names[0]);
  }
  const normal = list.find((s) => s.type === 'paragraph' && s.isDefault) || find('paragraph', ['normal']);
  return { list, found, missing, normal, ids: new Set(list.map((s) => s.id)) };
}

function pageSetupOf(docXml) {
  const xml = String(docXml);
  const sections = [...xml.matchAll(/<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g)];
  let sect = sections.at(-1)?.[0] || '';
  // Word stores each section's dimensions at its end. A landscape appendix
  // must not enlarge tables or images in the preceding portrait body.
  if (sections.length > 1) {
    for (const paragraph of xml.matchAll(P_RE)) {
      if (soleBlockPlaceholder(paragraph[0])?.name !== 'icerik') continue;
      sect = sections.find((s) => s.index > paragraph.index)?.[0] ?? sect;
      break;
    }
  }
  const pg = /<w:pgSz\b[^>]*\/>/.exec(sect)?.[0] || '';
  const mar = /<w:pgMar\b[^>]*\/>/.exec(sect)?.[0] || '';
  const num = (tag, a, d, min = 0) => {
    const raw = attrOf(tag, a);
    const v = Number(raw);
    return raw && Number.isFinite(v) && v >= min ? v : d;
  };
  const width = num(pg, 'w:w', 11906, 1);
  const height = num(pg, 'w:h', 16838, 1);
  const left = num(mar, 'w:left', 1134);
  const right = num(mar, 'w:right', 1134);
  return {
    width,
    height,
    orientation: attrOf(pg, 'w:orient') || (width > height ? 'landscape' : 'portrait'),
    margins: { top: num(mar, 'w:top', 1418), bottom: num(mar, 'w:bottom', 1418), left, right },
    contentWidth: Math.max(1, width - left - right - num(mar, 'w:gutter', 0)),
  };
}

// ---------------------------------------------------------------------------
//  Dogrulama raporu
// ---------------------------------------------------------------------------
/** Eski kayıtların yalnız yükleme zamanındaki raporuna güvenilmez. */
export async function validatedTemplate(buffer) {
  const { runExtractTask } = await import('./extractWorker.js');
  const report = await runExtractTask(
    'docx-template-analyze',
    { buffer: new Uint8Array(buffer) },
    { timeoutMs: 60_000, maxMemoryMb: 512 },
  );
  if (!report.ok)
    throw bad(report.errors[0]?.message || 'Şablon doğrulanamadı.', 422, report.errors[0]?.code || 'TEMPLATE_INVALID');
  return { ...readPackage(buffer), report };
}

/**
 * Sablonu dogrular. Hata (errors) varsa yukleme REDDEDILIR; uyarilar (warnings)
 * raporda gosterilir. Hicbir zaman istisna firlatmaz (ZIP okunamazsa errors).
 */
export function analyzeTemplate(buffer, { fileName = '' } = {}) {
  const errors = [];
  const warnings = [];
  let pkg;
  try {
    pkg = readPackage(buffer);
  } catch (e) {
    return {
      ok: false,
      errors: [{ code: e.code || 'TEMPLATE_INVALID', message: e.message }],
      warnings,
      placeholders: [],
      unknownPlaceholders: [],
    };
  }
  const report = {
    ok: true,
    errors,
    warnings,
    fileName,
    isTemplateFile: false,
    placeholders: [],
    unknownPlaceholders: [],
    parts: { headers: 0, footers: 0, images: 0, textBoxes: 0, sections: 0, footnotes: false },
    styles: { mapped: {}, missing: [] },
    numbering: { present: false, abstractNums: 0, headingAutoNumber: false },
    pageSetup: null,
    hasContentPlaceholder: false,
  };
  const ct = pkg.text('[Content_Types].xml');
  const main = pkg.text('word/document.xml');
  if (!ct || !main) {
    errors.push({
      code: 'TEMPLATE_INVALID',
      message: 'Word belgesi değil (word/document.xml ya da [Content_Types].xml yok).',
    });
    report.ok = false;
    return report;
  }
  if (/macroEnabled/i.test(ct) || pkg.names.some((n) => /vbaProject\.bin$/i.test(n)))
    errors.push({ code: 'TEMPLATE_MACRO', message: 'Makro içeren şablon (.docm/.dotm) kabul edilmez.' });
  report.isTemplateFile = /wordprocessingml\.template\.main\+xml/.test(ct);
  // XML parcalari: iyi bicimlilik + DOCTYPE yasagi
  for (const n of pkg.names) {
    if (!/\.(xml|rels)$/i.test(n)) continue;
    const s = pkg.text(n);
    if (/<!DOCTYPE|<!ENTITY/i.test(s)) {
      errors.push({ code: 'TEMPLATE_DTD', message: 'DOCTYPE/ENTITY bildirimi içeren parça reddedildi.', part: n });
      continue;
    }
    const wf = checkWellFormed(s);
    if (!wf.ok) errors.push({ code: 'TEMPLATE_MALFORMED', message: 'Şablonun XML yapısı bozuk.', part: n });
  }
  if (!errors.length) inspectTemplateParts(pkg, report, parsePlaceholder);
  if (errors.length) {
    report.ok = false;
    return report;
  }
  if (fileName && /\.dotx$/i.test(fileName) !== report.isTemplateFile)
    warnings.push({
      code: 'TEMPLATE_EXTENSION',
      message: 'Word türü ile dosya uzantısı farklı. Dosya, içeriğin gerçek türüyle saklanır.',
    });

  // Yer tutucular: govde + ust/alt bilgi + dipnot
  const docRels = parseRels(pkg.text('word/_rels/document.xml.rels'));
  const headerParts = docRels
    .filter((r) => relType(r.type) === 'header')
    .map((r) => resolveTarget('word/document.xml', r.target));
  const footerParts = docRels
    .filter((r) => relType(r.type) === 'footer')
    .map((r) => resolveTarget('word/document.xml', r.target));
  report.parts.headers = headerParts.length;
  report.parts.footers = footerParts.length;
  report.parts.images = pkg.names.filter((x) => /^word\/media\//.test(x)).length;
  report.parts.textBoxes = (main.match(/<w:txbxContent\b/g) || []).length;
  report.parts.sections = (main.match(/<w:sectPr\b/g) || []).length;
  report.parts.footnotes = pkg.has('word/footnotes.xml');
  const counts = new Map();
  let contentCount = 0;
  let placeholders = 0;
  let blocks = 0;
  const issue = (code, message, part) => {
    if (errors.length < 32) errors.push({ code, message, part });
  };
  const scan = (part, xml, where) => {
    for (const p of allParagraphs(xml)) {
      const text = paragraphText(p);
      if (!text.includes('{{') && !text.includes('}}')) continue;
      if (/\{\{|\}\}/.test(text.replace(PH_RE, '')) || /\{\{\{|\}\}\}/.test(text))
        issue('PLACEHOLDER_UNCLOSED', 'Yer tutucunun adını ve çift süslü parantezlerini düzeltin.', part);
      const sole = soleBlockPlaceholder(p);
      for (const pm of text.matchAll(PH_RE)) {
        if (++placeholders > TEMPLATE_LIMITS.maxPlaceholders) {
          issue('TEMPLATE_TOO_LARGE', 'Şablonda en fazla 500 yer tutucu kullanılabilir.', part);
          return;
        }
        const ph = parsePlaceholder(pm[1]);
        if (!ph.valid) issue('PLACEHOLDER_INVALID', 'Yer tutucunun adını veya seviye değerini düzeltin.', part);
        const key = `${ph.name}|${part}`;
        const c = counts.get(key) || {
          name: ph.name,
          args: ph.args,
          part,
          where,
          known: ph.known,
          kind: ph.def?.kind || 'unknown',
          count: 0,
        };
        c.count += 1;
        counts.set(key, c);
        if (!ph.known) continue;
        if (ph.def.kind !== 'block') continue;
        if (++blocks > TEMPLATE_LIMITS.maxBlocks)
          issue('TEMPLATE_TOO_LARGE', 'Şablonda en fazla 32 blok kullanılabilir.', part);
        if (where !== 'body') issue('BLOCK_IN_HEADER', 'Blok yer tutucuları yalnızca ana belgeye ekleyin.', part);
        else if (!sole || /<w:(?:br|drawing|pict|sectPr|object|fldChar|instrText)\b/.test(p))
          issue('BLOCK_NOT_ALONE', 'Blok yer tutucusunu ayrı ve boş bir paragrafa taşıyın.', part);
        else if (ph.name === 'icerik') {
          report.hasContentPlaceholder = true;
          if (++contentCount > 1)
            issue('DUPLICATE_CONTENT_PLACEHOLDER', 'Belgede yalnızca bir {{icerik}} alanı bırakın.', part);
        } else if (
          !contentCount &&
          (['izlenebilirlik', 'dogrulama_matrisi'].includes(ph.name) ||
            (ph.name.startsWith('tdk') &&
              !/^tdk(?:17|18|20|24|29|31)\.(?:kimlik|sistem|ozet|kararlar)$/.test(ph.name) &&
              !['tdk.referanslar', 'tdk16.kimlik', 'tdk16.sistem', 'tdk16.ozet', 'tdk16.kararlar'].includes(ph.name)))
        )
          issue('MATRIX_BEFORE_CONTENT', 'Matris alanını {{icerik}} alanından sonraya taşıyın.', part);
      }
    }
  };
  scan('word/document.xml', main, 'body');
  for (const h of headerParts) if (pkg.has(h)) scan(h, pkg.text(h), 'header');
  for (const f of footerParts) if (pkg.has(f)) scan(f, pkg.text(f), 'footer');
  for (const extra of ['word/footnotes.xml', 'word/endnotes.xml'])
    if (pkg.has(extra)) scan(extra, pkg.text(extra), 'note');
  report.placeholders = [...counts.values()];
  // Edited copies must still identify one output format. Each results table depends on the body.
  const tdkFields = report.placeholders.filter((p) => p.known && p.name.startsWith('tdk'));
  if (tdkFields.length) {
    const markers = tdkFields.filter((p) => Object.values(TDK_MARKERS).includes(p.name));
    if (markers.length !== 1 || markers[0].count !== 1)
      issue('TDK_FORMAT', 'Tek bir TDK şablonunun ana tablo alanını bir kez kullanın.', 'word/document.xml');
  }
  report.unknownPlaceholders = [...new Set(report.placeholders.filter((p) => !p.known).map((p) => p.name))];
  for (const u of report.unknownPlaceholders)
    warnings.push({
      code: 'UNKNOWN_PLACEHOLDER',
      message: `Bilinmeyen yer tutucu {{${u}}} çıktıda olduğu gibi kalır.`,
    });
  if (!report.hasContentPlaceholder)
    errors.push({
      code: 'NO_CONTENT_PLACEHOLDER',
      message: 'Belge gövdesi için ayrı bir paragrafa {{icerik}} veya {{DOCUMENT_CONTENT}} ekleyin.',
    });

  // Stiller ve numaralandirma
  const st = resolveStyles(pkg.text('word/styles.xml') || '');
  if (st.list.some((s) => !s.id || /[<>"&$]/.test(s.id)))
    errors.push({ code: 'TEMPLATE_STYLE_INVALID', message: 'Geçersiz stil kimliğini düzeltin.' });
  for (const [k, v] of Object.entries(st.found)) if (v) report.styles.mapped[k] = v.id;
  report.styles.missing = st.missing;
  if (st.missing.length)
    warnings.push({
      code: 'MISSING_STYLE',
      message: `Şablonda tanımsız stiller varsayılanla eklenecek: ${st.missing.join(', ')}.`,
    });
  const numbering = pkg.text('word/numbering.xml');
  report.numbering.present = Boolean(numbering);
  report.numbering.abstractNums = (numbering?.match(/<w:abstractNum\b/g) || []).length;
  report.numbering.headingAutoNumber = Boolean(st.found.heading1?.numbered);
  report.pageSetup = pageSetupOf(main);
  report.ok = errors.length === 0;
  return report;
}

// ---------------------------------------------------------------------------
//  Stil / numaralandirma birlestirme
// ---------------------------------------------------------------------------
const DEFAULT_STYLE_DEFS = {
  heading: (id, n) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="heading ${n}"/><w:basedOn w:val="%NORMAL%"/><w:next w:val="%NORMAL%"/><w:uiPriority w:val="9"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${n === 1 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr>` +
    `<w:rPr><w:b/><w:sz w:val="${[32, 28, 26, 24, 24, 22, 22, 22, 22][n - 1]}"/></w:rPr></w:style>`,
  toc: (id, n) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="toc ${n}"/><w:basedOn w:val="%NORMAL%"/><w:next w:val="%NORMAL%"/><w:uiPriority w:val="39"/>` +
    `<w:pPr><w:spacing w:after="40"/><w:ind w:left="${(n - 1) * 220}"/></w:pPr></w:style>`,
  body: (id) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="Body Text"/><w:basedOn w:val="%NORMAL%"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>`,
  label: (id) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="GITSIS Label"/><w:basedOn w:val="%NORMAL%"/><w:pPr><w:keepNext/><w:spacing w:before="80" w:after="40"/></w:pPr><w:rPr><w:color w:val="404040"/></w:rPr></w:style>`,
  cell: (id) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="GITSIS Cell"/><w:basedOn w:val="%NORMAL%"/><w:pPr><w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>`,
  spacer: (id) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="GITSIS Spacer"/><w:basedOn w:val="%NORMAL%"/><w:pPr><w:spacing w:after="0" w:line="120" w:lineRule="exact"/></w:pPr><w:rPr><w:sz w:val="4"/></w:rPr></w:style>`,
  caption: (id) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="caption"/><w:basedOn w:val="%NORMAL%"/><w:next w:val="%NORMAL%"/><w:qFormat/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:i/><w:sz w:val="18"/></w:rPr></w:style>`,
  tocHeading: (id) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="TOC Heading"/><w:basedOn w:val="%NORMAL%"/><w:next w:val="%NORMAL%"/><w:uiPriority w:val="39"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="160"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>`,
  table: (id) =>
    `<w:style w:type="table" w:styleId="${id}"><w:name w:val="Table Grid"/><w:uiPriority w:val="39"/><w:tblPr><w:tblBorders>` +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`)
      .join('') +
    '</w:tblBorders><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>',
};

/** Sablondan bicim bilgisi (stil kimlikleri, eklenecek stiller, kimlik tabanlari). */
export function planFormat(pkg) {
  const stylesXml = pkg.text('word/styles.xml') || '';
  const st = resolveStyles(stylesXml);
  const used = new Set(st.ids);
  const inject = [];
  if (pkg.report?.placeholders?.some((p) => p.name === TDK_MARKERS.tdk15)) {
    for (const [id, base] of [
      ['GitsisSgdClause', 'TDKBody'],
      ['GitsisSgdTitle', 'TDKCell'],
    ]) {
      if (used.has(id)) continue;
      const basedOn = st.list.some((s) => s.type === 'paragraph' && s.id === base) ? base : st.normal?.id;
      inject.push(
        `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/>` +
          (basedOn ? `<w:basedOn w:val="${xmlEscape(basedOn)}"/>` : '') +
          '</w:style>',
      );
      used.add(id);
    }
  }
  const pick = (role, preferredId, def, n) => {
    const s = st.found[role];
    if (s) return s.id;
    let id = preferredId;
    let k = 1;
    while (used.has(id)) id = `${preferredId}${++k}`;
    used.add(id);
    inject.push(def(id, n));
    return id;
  };
  const heading = [];
  for (let n = 1; n <= 9; n++) heading[n] = pick(`heading${n}`, `Heading${n}`, DEFAULT_STYLE_DEFS.heading, n);
  const toc = [];
  for (let n = 1; n <= 9; n++) toc[n] = pick(`toc${n}`, `TOC${n}`, DEFAULT_STYLE_DEFS.toc, n);
  const fmt = {
    st: {
      heading,
      toc,
      body: st.found.body ? st.found.body.id : pick('body', 'BodyText', DEFAULT_STYLE_DEFS.body),
      label: pick('label', 'GitsisLabel', DEFAULT_STYLE_DEFS.label),
      cell: pick('cell', 'GitsisCell', DEFAULT_STYLE_DEFS.cell),
      spacer: pick('spacer', 'GitsisSpacer', DEFAULT_STYLE_DEFS.spacer),
      caption: pick('caption', 'Caption', DEFAULT_STYLE_DEFS.caption),
      tocHeading: pick('tocHeading', 'TOCHeading', DEFAULT_STYLE_DEFS.tocHeading),
      table: pick('table', 'TableGrid', DEFAULT_STYLE_DEFS.table),
      tdkBody: st.list.some((s) => s.type === 'paragraph' && s.id === 'TDKBody') ? 'TDKBody' : null,
      tdkCell: st.list.some((s) => s.type === 'paragraph' && s.id === 'TDKCell') ? 'TDKCell' : null,
      listParagraph: st.found.listParagraph?.id || null,
      header: st.found.header?.id || null,
      footer: st.found.footer?.id || null,
    },
    headingAutoNumber: Boolean(st.found.heading1?.numbered),
    numberedLevels: heading.map((_, n) => Boolean(st.found[`heading${n}`]?.numbered)),
    normalId: st.normal?.id || 'Normal',
    injectStyles: inject,
  };
  // Kimlik tabanlari: sablondaki en buyuk yer imi / cizim / sdt kimliginin ustu.
  let maxBm = 0;
  let maxDocPr = 0;
  for (const n of pkg.names.filter((x) => /^word\/.*\.xml$/.test(x))) {
    const s = pkg.text(n);
    for (const m of s.matchAll(/<w:bookmarkStart\b[^>]*w:id="(\d+)"/g)) maxBm = Math.max(maxBm, Number(m[1]));
    for (const m of s.matchAll(/<wp:docPr\b[^>]*\bid="(\d+)"/g)) maxDocPr = Math.max(maxDocPr, Number(m[1]));
    for (const m of s.matchAll(/<w:id w:val="(-?\d+)"/g)) maxBm = Math.max(maxBm, Math.abs(Number(m[1])) % 1_000_000);
  }
  fmt.bookmarkBase = maxBm + 1;
  fmt.docPrBase = maxDocPr + 1;
  fmt.sdtIdBase = 700_000_000 + maxBm;
  fmt.page = pageSetupOf(pkg.text('word/document.xml'));
  fmt.contentWidth = fmt.page.contentWidth;
  const docRels = parseRels(pkg.text('word/_rels/document.xml.rels'));
  let prefix = 'G';
  for (let i = 1; docRels.some((r) => r.id?.startsWith('rId' + prefix + 'Img')); i++) prefix = 'G' + i;
  fmt.imagePrefix = 'rId' + prefix + 'Img';
  let path = 'gitsis_';
  for (let i = 1; pkg.names.some((name) => name.toLowerCase().startsWith('word/media/' + path)); i++)
    path = 'gitsis' + i + '_';
  fmt.mediaPrefix = path;
  // Madde imi numaralandirmasi: sablonda bos bir numId secilir.
  const numbering = pkg.text('word/numbering.xml') || '';
  let maxAbs = 0;
  let maxNum = 0;
  for (const m of numbering.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"/g))
    maxAbs = Math.max(maxAbs, Number(m[1]));
  for (const m of numbering.matchAll(/<w:num\b[^>]*w:numId="(\d+)"/g)) maxNum = Math.max(maxNum, Number(m[1]));
  fmt.bulletAbstractId = maxAbs + 1;
  fmt.bulletNumId = maxNum + 1;
  fmt.hasNumbering = Boolean(numbering);
  return fmt;
}

function mergeStyles(xml, fmt) {
  if (!fmt.injectStyles.length) return xml;
  const add = fmt.injectStyles.join('').replaceAll('%NORMAL%', fmt.normalId);
  if (!xml)
    return `${XML_DECL}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${add}</w:styles>`;
  return xml.replace(/<\/w:styles>\s*$/, `${add}</w:styles>`);
}

function bulletDefinition(fmt) {
  return (
    `<w:abstractNum w:abstractNumId="${fmt.bulletAbstractId}"><w:multiLevelType w:val="hybridMultilevel"/>` +
    Array.from(
      { length: 9 },
      (_, i) =>
        `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${['•', '–', '▪'][i % 3]}"/><w:lvlJc w:val="left"/>` +
        `<w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="260"/></w:pPr></w:lvl>`,
    ).join('') +
    '</w:abstractNum>'
  );
}
function mergeNumbering(xml, fmt) {
  const abs = bulletDefinition(fmt) + (fmt.orderedLists?.definitions() || '');
  const num =
    `<w:num w:numId="${fmt.bulletNumId}"><w:abstractNumId w:val="${fmt.bulletAbstractId}"/></w:num>` +
    (fmt.orderedLists?.instances() || '');
  if (!xml)
    return `${XML_DECL}<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${abs}${num}</w:numbering>`;
  // Sema sirasi: abstractNum*, num*, numIdMacAtCleanup?
  let out = xml;
  const firstNum = out.search(/<w:num\b/);
  out =
    firstNum >= 0
      ? out.slice(0, firstNum) + abs + out.slice(firstNum)
      : out.replace(/(<w:numIdMacAtCleanup\b|<\/w:numbering>)/, `${abs}$1`);
  out = out.replace(/(<w:numIdMacAtCleanup\b|<\/w:numbering>\s*$)/, `${num}$1`);
  return out;
}

const SETTINGS_AFTER_UPDATE = [
  'w:hdrShapeDefaults',
  'w:footnotePr',
  'w:endnotePr',
  'w:compat',
  'w:docVars',
  'w:rsids',
  'm:mathPr',
  'w:attachedSchema',
  'w:themeFontLang',
  'w:clrSchemeMapping',
  'w:doNotIncludeSubdocsInStats',
  'w:doNotAutoCompressPictures',
  'w:forceUpgrade',
  'w:captions',
  'w:readModeInkLockDown',
  'w:smartTagType',
  'sl:schemaLibrary',
  'w:shapeDefaults',
  'w:doNotEmbedSmartTags',
  'w:decimalSymbol',
  'w:listSeparator',
];
function fixSettings(xml) {
  if (!xml) return null;
  let out = xml
    .replace(/<w:attachedTemplate\b[^>]*\/>/g, '')
    .replace(/<w:attachedTemplate\b[^>]*>[\s\S]*?<\/w:attachedTemplate>/g, '');
  if (!/<w:updateFields\b/.test(out)) {
    let at = -1;
    for (const tag of SETTINGS_AFTER_UPDATE) {
      const i = out.search(new RegExp(`<${tag}[\\s>/]`));
      if (i >= 0 && (at < 0 || i < at)) at = i;
    }
    const ins = '<w:updateFields w:val="true"/>';
    out = at >= 0 ? out.slice(0, at) + ins + out.slice(at) : out.replace(/<\/w:settings>\s*$/, `${ins}</w:settings>`);
  }
  return out;
}

const VML_NS = 'xmlns:v="urn:schemas-microsoft-com:vml"';
const O_NS = 'xmlns:o="urn:schemas-microsoft-com:office:office"';
function ensureRootNs(xml, rootTag, decls) {
  return xml.replace(new RegExp(`<${rootTag}\\b[^>]*>`), (open) => {
    let o = open;
    for (const d of decls) {
      const prefix = d.slice(0, d.indexOf('='));
      if (!o.includes(`${prefix}=`)) o = o.replace(/>$/, ` ${d}>`).replace(/\/ >$/, '/>');
    }
    return o;
  });
}

let wmSeq = 0;
export function watermarkRun(text) {
  wmSeq += 1;
  const f = [
    'sum #0 0 10800',
    'prod #0 2 1',
    'sum 21600 0 @1',
    'sum 0 0 @2',
    'sum 21600 0 @3',
    'if @0 @3 0',
    'if @0 21600 @1',
    'if @0 0 @2',
    'if @0 @4 21600',
    'mid @5 @6',
    'mid @8 @5',
    'mid @7 @8',
    'mid @6 @7',
    'sum @6 0 @5',
  ]
    .map((e) => `<v:f eqn="${e}"/>`)
    .join('');
  return (
    '<w:r><w:rPr><w:noProof/></w:rPr><w:pict>' +
    `<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas>${f}</v:formulas>` +
    '<v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/>' +
    '<v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>' +
    `<v:shape id="GitsisWaterMark${wmSeq}" o:spid="_x0000_s${4096 + wmSeq}" type="#_x0000_t136" ` +
    'style="position:absolute;margin-left:0;margin-top:0;width:412.4pt;height:137.45pt;rotation:315;z-index:-251657216;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" ' +
    'o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity=".5"/>' +
    `<v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="${esc(text)}"/></v:shape></w:pict></w:r>`
  );
}

function bannerParagraph(text, styleId) {
  return (
    `<w:p><w:pPr>${styleId ? `<w:pStyle w:val="${styleId}"/>` : ''}<w:jc w:val="center"/></w:pPr>` +
    `<w:r><w:rPr><w:b/><w:color w:val="C00000"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`
  );
}

// ---------------------------------------------------------------------------
//  Yer tutucu doldurma (parca bazinda)
// ---------------------------------------------------------------------------
function fillPart(xml, ctx, where, blocks, fields, stats) {
  return mapParagraphs(xml, (p) => {
    if (where === 'body') {
      const sole = soleBlockPlaceholder(p);
      if (sole) {
        const pageBreak = /<w:pageBreakBefore\b[^>]*>/.exec(p)?.[0];
        if (pageBreak && !['0', 'off', 'false'].includes(attrOf(pageBreak, 'w:val'))) sole.pageBreak = true;
        blocks.push(sole);
        stats.used.add(sole.name);
        return `${BLOCK_MARK}${blocks.length - 1}${BLOCK_MARK}`;
      }
    }
    const after = [];
    const { xml: out } = substituteParagraph(p, (ph) => {
      if (!ph.known) {
        stats.unknown.add(ph.name);
        return null;
      }
      stats.used.add(ph.name);
      if (ph.def.kind === 'block') {
        if (where === 'body') after.push(ph);
        return '';
      }
      if (ph.def.kind === 'field') {
        fields.push({ instr: ph.def.instr, shown: ph.name === 'sayfa' ? '1' : '1' });
        return `${MARK}F${fields.length - 1}${MARK}`;
      }
      const v = ctx.values[ph.name];
      if (v === undefined || v === null) return '';
      stats.valueBytes += Buffer.byteLength(String(v), 'utf8');
      if (stats.valueBytes > 4 * 1024 * 1024)
        throw bad('Şablonun yinelenen metin alanları 4 MiB sınırını aşıyor.', 413, 'TEMPLATE_TOO_LARGE');
      if (/[\uE000\uE001\uE0F0]/.test(String(v)))
        throw bad('Alan değerinde desteklenmeyen bir denetim karakteri var.', 422, 'PLACEHOLDER_INVALID');
      return String(v).replace(/\s+/g, ' ');
    });
    let res = out;
    for (const ph of after) {
      blocks.push(ph);
      res += `${BLOCK_MARK}${blocks.length - 1}${BLOCK_MARK}`;
    }
    return res;
  });
}

function addBanner(xml, kind, text, styleId) {
  const para = bannerParagraph(text, styleId);
  if (kind === 'header') return xml.replace(/<w:hdr\b[^>]*>/, (open) => open + para);
  return xml.replace(/<\/w:ftr>\s*$/, () => `${para}</w:ftr>`);
}

// Edit only the outgoing header string, never the cached template or the
// archived publication. Both old .doc conversions and Word use VML WordArt.
function withoutPrintedCopyNotice(xml) {
  return xml.replace(/<w:pict\b[^>]*>[\s\S]*?<\/w:pict>/g, (pict) => {
    if (/<(?:v:imagedata|w:drawing|w:txbxContent)\b/.test(pict)) return pict;
    const text = /<v:textpath\b[^>]*\bstring="([^"]*)"/
      .exec(pict)?.[1]
      ?.replace(/&#(?:10|13|x0?[ad]);/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return text === 'BASILI HALİ KONTROLSÜZ KOPYADIR' || text === 'UNCONTROLLED WHEN PRINTED' ? '' : pict;
  });
}

function addWatermark(xml, text) {
  let out = ensureRootNs(xml, 'w:hdr', [VML_NS, O_NS]);
  const run = watermarkRun(text);
  const m = /<w:p(?=[\s>])[^>]*>/.exec(out);
  if (!m) return out.replace(/<\/w:hdr>\s*$/, () => `<w:p>${run}</w:p></w:hdr>`);
  const pStart = m.index + m[0].length;
  const rest = out.slice(pStart);
  const pPr = /^\s*<w:pPr>[\s\S]*?<\/w:pPr>/.exec(rest);
  const at = pStart + (pPr ? pPr[0].length : 0);
  return out.slice(0, at) + run + out.slice(at);
}

// ---------------------------------------------------------------------------
//  Content types / rels / custom props
// ---------------------------------------------------------------------------
const CT = {
  main: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  template: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml',
  numbering: 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
  header: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
  custom: 'application/vnd.openxmlformats-officedocument.custom-properties+xml',
  styles: 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
};
function fixContentTypes(xml, { addOverrides = [], addDefaults = [] }) {
  let out = xml.replace(CT.template, CT.main);
  for (const [ext, type] of addDefaults) {
    if (new RegExp(`<Default\\b[^>]*Extension\\s*=\\s*["']${ext}["']`, 'i').test(out)) continue;
    out = out.replace(/(<Types\b[^>]*>)/, `$1<Default Extension="${ext}" ContentType="${type}"/>`);
  }
  for (const [part, type] of addOverrides) {
    if (out.includes(`PartName="/${part}"`) || out.includes(`PartName='/${part}'`)) continue;
    out = out.replace(/<\/Types>\s*$/, `<Override PartName="/${part}" ContentType="${type}"/></Types>`);
  }
  return out;
}
function addRels(xml, rels) {
  const base =
    xml ||
    `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
  const tags = rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"/>`).join('');
  return base
    .replace(/<Relationships\b([^>]*)\/>\s*$/, '<Relationships$1></Relationships>')
    .replace(/<\/Relationships>\s*$/, () => `${tags}</Relationships>`);
}
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function customPropsXml(existing, props) {
  const FMTID = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}';
  let xml =
    existing ||
    `${XML_DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"></Properties>`;
  let pid = 1;
  for (const m of xml.matchAll(/\bpid="(\d+)"/g)) pid = Math.max(pid, Number(m[1]));
  for (const [name, value] of Object.entries(props)) {
    xml = xml.replace(new RegExp(`<property\\b[^>]*name="${name}"[\\s\\S]*?</property>`), '');
    pid += 1;
    xml = xml.replace(
      /<\/Properties>\s*$/,
      `<property fmtid="${FMTID}" pid="${pid}" name="${esc(name)}"><vt:lpwstr>${esc(value)}</vt:lpwstr></property></Properties>`,
    );
  }
  return xml;
}

// ---------------------------------------------------------------------------
//  Isleme
// ---------------------------------------------------------------------------
/**
 * Sablonu doldurup ZipStreamWriter'a yazar.
 * @param {object} pkg readPackage sonucu
 * @param {import('./zipUtil.js').ZipStreamWriter} zip
 * @param {object} ctx {
 *   fmt,                      // planFormat(pkg) (blok uretecileri de kullanir)
 *   values: {ad: metin},      // satir ici degerler
 *   blocks: {ad: async (write, ph) => void}, // blok uretecileri
 *   banner?: { text, position: 'header'|'footer'|'both'|'none' },
 *   watermark?: string|null,
 *   omitPrintedCopyNotice?: boolean,
 *   media: { list: [{rid, name, img}] },     // govdeye eklenen gorseller (uretim sirasinda dolar)
 *   customProps?: {ad: deger}, title?: string
 * }
 * @returns {Promise<{used:string[], unknown:string[]}>}
 */
export async function renderTemplate(pkg, zip, ctx) {
  const fmt = ctx.fmt;
  const stats = { used: new Set(), unknown: new Set(), valueBytes: 0 };
  const docRelsXml = pkg.text('word/_rels/document.xml.rels') || '';
  const docRels = parseRels(docRelsXml);
  const relIds = new Set(docRels.map((r) => r.id));
  const headerParts = [];
  const footerParts = [];
  for (const r of docRels) {
    const t = relType(r.type);
    if (t === 'header') headerParts.push(resolveTarget('word/document.xml', r.target));
    if (t === 'footer') footerParts.push(resolveTarget('word/document.xml', r.target));
  }
  // Sablon gizlilik bandini kendisi yerlestirmisse ({{gizlilik.bant}}) ayrica eklenmez.
  const bannerInPart = (part) =>
    allParagraphs(pkg.text(part) || '').some((par) =>
      /\{\{\s*(gizlilik\.bant|classification\.banner)\s*\}\}/i.test(paragraphText(par)),
    );
  const freshId = (base) => {
    let k = 1;
    while (relIds.has(`${base}${k}`)) k++;
    relIds.add(`${base}${k}`);
    return `${base}${k}`;
  };
  const numberingPart = docRels.find((r) => relType(r.type) === 'numbering');
  const numberingPath = numberingPart ? resolveTarget('word/document.xml', numberingPart.target) : 'word/numbering.xml';
  const newRels = [];
  if (!numberingPart) newRels.push({ id: freshId('rIdGNum'), type: `${R}/numbering`, target: 'numbering.xml' });
  const stylesRel = docRels.find((r) => relType(r.type) === 'styles');
  const stylesPath = stylesRel ? resolveTarget('word/document.xml', stylesRel.target) : 'word/styles.xml';
  if (!stylesRel && fmt.injectStyles.length)
    newRels.push({ id: freshId('rIdGSty'), type: `${R}/styles`, target: 'styles.xml' });

  // Belge: yer tutucular + bloklar
  let main = ctx.documentXml ?? pkg.text('word/document.xml');
  const blocks = [];
  const fields = [];
  main = fillPart(main, ctx, 'body', blocks, fields, stats);
  main = expandFieldMarkers(main, fields);
  // Built-in forms reset numbering after the cover and again for the body.
  // Writer otherwise prints the cached SECTIONPAGES placeholder ("–"). A
  // PAGEREF to the last page uses the same physical layout as the PAGE field.
  // Leave user templates, other section layouts and custom fields alone.
  const totals = new Map();
  const endPoint = (name, id) => `<w:bookmarkStart w:id="${id}" w:name="${name}"/><w:bookmarkEnd w:id="${id}"/>`;
  const endBody = 'GitsisLastBodyPage';
  const endFront = 'GitsisLastFrontPage';
  if (ctx.qualityPageTotals && !main.includes(endBody) && !main.includes(endFront)) {
    const parts = [...main.matchAll(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g)];
    const last = parts.at(-1);
    const front = parts.at(-2);
    const restarts = (s) => /<w:pgNumType\b[^>]*w:start="1"/.test(s);
    if (parts.length >= 3 && restarts(last[0]) && !last[0].includes('w:fmt="lowerRoman"')) {
      const targets = (s) =>
        [...s.matchAll(/<w:footerReference\b[^>]*\br:id="([^"]+)"/g)]
          .map((m) => docRels.find((r) => r.id === m[1] && relType(r.type) === 'footer'))
          .filter(Boolean)
          .map((r) => resolveTarget('word/document.xml', r.target));
      const names = parts.map((s) => targets(s[0]));
      const bind = (indices, name) => {
        for (const index of indices)
          for (const part of names[index]) {
            if (names.some((list, i) => !indices.includes(i) && list.includes(part))) continue;
            if (pkg.has(part) && /<w:instrText\b[^>]*>\s*SECTIONPAGES\b/.test(pkg.text(part))) totals.set(part, name);
          }
      };
      bind([parts.length - 1], endBody);
      // A first-page-only body footer otherwise inherits the preface total
      // on the remaining pages (TDK29). Reuse the existing body relationship.
      const bodyFooter = last[0].match(/<w:footerReference\b[^>]*\bw:type="first"[^>]*\/>/)?.[0];
      if (
        bodyFooter &&
        /<w:titlePg\b/.test(last[0]) &&
        !/<w:footerReference\b[^>]*\bw:type="default"/.test(last[0]) &&
        names.at(-1).length === 1 &&
        totals.get(names.at(-1)[0]) === endBody
      ) {
        const at = last.index + last[0].indexOf(bodyFooter);
        main = main.slice(0, at) + bodyFooter.replace('w:type="first"', 'w:type="default"') + main.slice(at);
      }
      const preface = parts.slice(1, -1);
      if (
        preface.every((p) => /<w:pgNumType\b[^>]*w:fmt="lowerRoman"/.test(p[0])) &&
        restarts(preface[0][0]) &&
        preface.slice(1).every((p) => !restarts(p[0]))
      ) {
        const at = main.indexOf('</w:p>', front.index + front[0].length);
        if (at >= 0 && at < last.index) {
          bind(
            preface.map((_, i) => i + 1),
            endFront,
          );
          if ([...totals.values()].includes(endFront))
            main = main.slice(0, at) + endPoint(endFront, 2000000000) + main.slice(at);
        }
      }
    }
  }
  let bodyPage = [...totals.values()].includes(endBody);
  if (blocks.filter((b) => b.name === 'icerik').length !== 1)
    throw bad('Şablonda tam bir gövde alanı bulunmalıdır.', 422, 'TEMPLATE_CONTENT');
  // Ust bilgi yoksa ve bant/filigran gerekiyorsa uretilmis ust bilgi eklenir.
  const wantHeaderBanner = ctx.banner && ['header', 'both'].includes(ctx.banner.position);
  const wantFooterBanner = ctx.banner && ['footer', 'both'].includes(ctx.banner.position);
  const generatedHeader = (wantHeaderBanner || ctx.watermark) && !headerParts.length ? 'word/headerG1.xml' : null;
  const generatedFooter = wantFooterBanner && !footerParts.length ? 'word/footerG1.xml' : null;
  const sectRefs = [];
  if (generatedHeader) {
    const id = freshId('rIdGHdr');
    newRels.push({ id, type: `${R}/header`, target: 'headerG1.xml' });
    sectRefs.push(`<w:headerReference w:type="default" r:id="${id}"/>`);
  }
  if (generatedFooter) {
    const id = freshId('rIdGFtr');
    newRels.push({ id, type: `${R}/footer`, target: 'footerG1.xml' });
    sectRefs.push(`<w:footerReference w:type="default" r:id="${id}"/>`);
  }
  if (sectRefs.length) {
    if (!/<w:sectPr\b/.test(main)) main = main.replace('</w:body>', '<w:sectPr/></w:body>');
    main = main.replace(/<w:sectPr\b([^>]*?)(\/?)>/g, (m, attrs, selfClose) =>
      selfClose ? `<w:sectPr${attrs}>${sectRefs.join('')}</w:sectPr>` : `<w:sectPr${attrs}>${sectRefs.join('')}`,
    );
    if (!/xmlns:r=/.test(/<w:document\b[^>]*>/.exec(main)[0]))
      main = ensureRootNs(main, 'w:document', [`xmlns:r="${R}"`]);
  }
  // Govdede kullanilan ad alanlari (cizim) kok elemanda tanimli olmali.
  main = ensureRootNs(main, 'w:document', [
    `xmlns:r="${R}"`,
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  ]);

  const overrides = [];
  if (!pkg.has(numberingPath)) overrides.push([numberingPath, CT.numbering]);
  if (!pkg.has(stylesPath) && fmt.injectStyles.length) overrides.push([stylesPath, CT.styles]);
  if (generatedHeader) overrides.push([generatedHeader, CT.header]);
  if (generatedFooter) overrides.push([generatedFooter, CT.header.replace('header', 'footer')]);
  const wantCustom = ctx.customProps && Object.keys(ctx.customProps).length;
  if (wantCustom && !pkg.has('docProps/custom.xml')) overrides.push(['docProps/custom.xml', CT.custom]);
  await zip.addFile(
    '[Content_Types].xml',
    fixContentTypes(pkg.text('[Content_Types].xml'), {
      addOverrides: overrides,
      addDefaults: [
        ['rels', 'application/vnd.openxmlformats-package.relationships+xml'],
        ['png', 'image/png'],
        ['jpg', 'image/jpeg'],
        ['jpeg', 'image/jpeg'],
        ['gif', 'image/gif'],
      ],
    }),
  );
  let rootRels =
    pkg.text('_rels/.rels') ||
    addRels(null, [{ id: 'rIdMain', type: `${R}/officeDocument`, target: 'word/document.xml' }]);
  const rootLinks = parseRels(rootRels);
  if (wantCustom && !rootLinks.some((r) => relType(r.type) === 'custom-properties')) {
    const rootIds = new Set(rootLinks.map((r) => r.id));
    let seq = 1;
    while (rootIds.has(`rIdGCustom${seq}`)) seq++;
    rootRels = addRels(rootRels, [
      { id: `rIdGCustom${seq}`, type: `${R}/custom-properties`, target: 'docProps/custom.xml' },
    ]);
  }
  await zip.addFile('_rels/.rels', rootRels);

  // word/document.xml akisi
  const segments = main.split(BLOCK_MARK);
  await zip.addEntry('word/document.xml', async (write) => {
    let buf = '';
    // Record offsets in the decoded XML, not compressed bytes. A single
    // trailing XML comment keeps the printable form and streaming intact.
    const digest = ctx.markSgdBody ? createHash('sha256') : null;
    let offset = 0,
      start = 0,
      end = 0;
    const w = async (s) => {
      if (digest) {
        digest.update(s);
        offset += s.length;
      }
      buf += s;
      if (buf.length >= 65536) {
        // Retain only a small tail for the final paragraph, including when
        // the last table or paragraph is streamed by a content producer.
        const cut = bodyPage ? buf.length - 16384 : buf.length;
        const end = /[\uD800-\uDBFF]/.test(buf[cut - 1]) ? cut - 1 : cut;
        const c = buf.slice(0, end);
        buf = buf.slice(end);
        await write(c);
      }
    };
    for (let i = 0; i < segments.length; i++) {
      if (i % 2 === 0) {
        await w(segments[i]);
        continue;
      }
      const ph = segments[i] === 'purpose' ? { name: 'purpose' } : blocks[Number(segments[i])];
      const producer = ctx.blocks[ph.name];
      if (!producer) throw bad('Şablon bloğu üretilemedi.', 422, 'TEMPLATE_INVALID');
      if (ph.name === 'icerik') start = offset;
      // The placeholder paragraph is removed. Keep its page transition even
      // when the first generated block is a table, but skip empty producers.
      if (ph.pageBreak) {
        let first = true;
        await producer(async (part) => {
          if (first && part) {
            first = false;
            await w('<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:line="1" w:lineRule="exact"/></w:pPr></w:p>');
          }
          await w(part);
        }, ph);
      } else await producer(w, ph);
      if (ph.name === 'icerik') end = offset;
      if (i === segments.length - 2 && ctx.closing) await w(ctx.closing());
    }
    if (bodyPage) {
      const end = buf.lastIndexOf('<w:sectPr');
      const at = buf.lastIndexOf('</w:p>', end);
      if (at >= 0 && end > at) buf = buf.slice(0, at) + endPoint(endBody, 2000000001) + buf.slice(at);
      else bodyPage = false;
    }
    if (buf) await write(buf);
    if (digest && start && end > start) {
      await write(`<!--gitsis-sgd-v1 ${start} ${end} ${digest.digest('hex')}-->`);
    }
  });
  // rels (gorseller artik biliniyor)
  const mediaRels = (ctx.media?.list || []).map((m) => ({
    id: m.rid.replace(/^rIdImg/, fmt.imagePrefix),
    type: `${R}/image`,
    target: `media/${fmt.mediaPrefix}${m.name}`,
  }));
  await zip.addFile('word/_rels/document.xml.rels', addRels(docRelsXml, [...newRels, ...mediaRels]));

  const written = new Set(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels']);
  const put = async (name, data) => {
    written.add(name);
    await zip.addFile(name, data);
  };
  let styles = mergeStyles(pkg.text(stylesPath), fmt);
  if (ctx.fitTdk38Index) {
    // TDK38's page-number tab is at the text edge. The extra right indent
    // clips its digits in Writer even after a full index refresh. Leave the
    // tab, hierarchy, margins and every other style intact.
    styles = styles.replace(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g, (style) =>
      /<w:name\b[^>]*\bw:val="toc [1-3]"/i.test(style)
        ? style.replace(/(<w:ind\b[^>]*\bw:right=)"1134"/g, '$1"0"')
        : style,
    );
  }
  await put(stylesPath, styles);
  await put(numberingPath, mergeNumbering(pkg.text(numberingPath), fmt));
  if (pkg.has('word/settings.xml')) await put('word/settings.xml', fixSettings(pkg.text('word/settings.xml')));
  const settingsRels = 'word/_rels/settings.xml.rels';
  if (pkg.has(settingsRels)) {
    const kept = parseRels(pkg.text(settingsRels)).filter((r) => relType(r.type) !== 'attachedTemplate' && !r.external);
    await put(
      settingsRels,
      `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${kept.map((r) => r.tag).join('')}</Relationships>`,
    );
  }
  for (const h of headerParts) {
    if (!pkg.has(h) || written.has(h)) continue;
    const f = [];
    let xml = fillPart(pkg.text(h), ctx, 'header', [], f, stats);
    if (ctx.omitPrintedCopyNotice) xml = withoutPrintedCopyNotice(xml);
    if (wantHeaderBanner && !bannerInPart(h)) xml = addBanner(xml, 'header', ctx.banner.text, fmt.st.header);
    if (ctx.watermark) xml = addWatermark(xml, ctx.watermark);
    await put(h, expandFieldMarkers(xml, f));
  }
  for (const ft of footerParts) {
    if (!pkg.has(ft) || written.has(ft)) continue;
    const f = [];
    let xml = fillPart(pkg.text(ft), ctx, 'footer', [], f, stats);
    const target = totals.get(ft);
    if (target && (target === endFront || bodyPage))
      xml = xml.replace(/(<w:instrText\b[^>]*>\s*)SECTIONPAGES\b/g, '$1PAGEREF ' + target);
    if (wantFooterBanner && !bannerInPart(ft)) xml = addBanner(xml, 'footer', ctx.banner.text, fmt.st.footer);
    await put(ft, expandFieldMarkers(xml, f));
  }
  if (generatedHeader) {
    let xml = `${XML_DECL}<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${R}" ${VML_NS} ${O_NS}><w:p/></w:hdr>`;
    if (wantHeaderBanner) xml = addBanner(xml, 'header', ctx.banner.text, fmt.st.header);
    if (ctx.watermark) xml = addWatermark(xml, ctx.watermark);
    await put(generatedHeader, xml);
  }
  if (generatedFooter) {
    let xml = `${XML_DECL}<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${R}"><w:p/></w:ftr>`;
    xml = addBanner(xml, 'footer', ctx.banner.text, fmt.st.footer);
    await put(generatedFooter, xml);
  }
  // Dipnot / son not: yalniz satir ici yer tutucular.
  for (const n of ['word/footnotes.xml', 'word/endnotes.xml']) {
    if (!pkg.has(n)) continue;
    const f = [];
    await put(n, expandFieldMarkers(fillPart(pkg.text(n), ctx, 'note', [], f, stats), f));
  }
  if (pkg.has('docProps/core.xml') && ctx.title) {
    const core = pkg.text('docProps/core.xml');
    const t = `<dc:title>${esc(ctx.title)}</dc:title>`;
    await put(
      'docProps/core.xml',
      /<dc:title\b/.test(core)
        ? core.replace(/<dc:title\b[^>]*\/>|<dc:title\b[^>]*>[\s\S]*?<\/dc:title>/, () => t)
        : core.replace(/<cp:coreProperties\b[^>]*>/, (open) => open + t),
    );
  }
  if (wantCustom) await put('docProps/custom.xml', customPropsXml(pkg.text('docProps/custom.xml'), ctx.customProps));
  // Geri kalan her parca bayt bayt kopyalanir (logo gorselleri, tema, yazi tipleri ...).
  for (const n of pkg.names) {
    if (written.has(n)) continue;
    if (/vbaProject|vbaData/i.test(n)) continue;
    await put(n, pkg.get(n));
  }
  for (const m of ctx.media?.list || []) await put(`word/media/${fmt.mediaPrefix}${m.name}`, m.img.data);
  return { used: [...stats.used], unknown: [...stats.unknown] };
}

export { XML_DECL };
