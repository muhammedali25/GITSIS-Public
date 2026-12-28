// ============================================================================
//  reqifParser.js  —  ReqIF (OMG "Requirements Interchange Format") VE onceli
//  RIF (HIS "Requirements Interchange Format" 1.2) ayristirici.
//
//  IKI FARKLI SEMA, IKI FARKLI SOZDIZIMI:
//   - ReqIF (standart): IDENTIFIER/LONG-NAME birer XML ATTRIBUTE'tur
//     (<SPEC-OBJECT IDENTIFIER="..." LONG-NAME="...">), kok <REQ-IF>
//     <CORE-CONTENT><REQ-IF-CONTENT>, tipler SPEC-OBJECT-TYPE/
//     ATTRIBUTE-DEFINITION-STRING/XHTML altinda.
//   - IBM DOORS classic'in urettigi RIF 1.2 ".xml" exportu: IDENTIFIER/
//     LONG-NAME birer CHILD ELEMENT'tir (<SPEC-OBJECT><IDENTIFIER>...
//     </IDENTIFIER>...), kok <RIF><CORE-CONTENT><RIF-CONTENT>, tipler
//     SPEC-TYPE/ATTRIBUTE-DEFINITION-SIMPLE (String/Integer/Date birlesik)/
//     ATTRIBUTE-DEFINITION-COMPLEX (rich text) altinda, deger konteynerleri
//     ATTRIBUTE-VALUE-SIMPLE/ATTRIBUTE-VALUE-EMBEDDED-DOCUMENT (icerik
//     THE-VALUE yerine XHTML-CONTENT'te).
//
//  Bu dosya HER IKI sozdizimini de tek bir gecirimli (generic) mantikla
//  cozer: IDENTIFIER/LONG-NAME hem @_IDENTIFIER hem IDENTIFIER child'indan
//  okunur (getId/getLongName); DEFINITION/TYPE referanslari sabit anahtar
//  yerine "-REF" ile biten HERHANGI bir alt anahtardan okunur (anyRef);
//  deger konteynerleri sabit bir listeye guvenmez, VALUES altindaki TUM
//  "ATTRIBUTE-VALUE-*" anahtarlari tarar. Boylece hangi araç/sema
//  varyasyonu gelirse gelsin (DOORS classic, DOORS NG, Polarion, Jama,
//  Cameo, ...) ayni kod calisir.
//
//  Girdi: .reqif/.reqifz(cikartilmis)/.xml icerigi (string). ZIP acma islemi
//  zipUtil.js'de; bu dosya SADECE XML->model donusumunu yapar (saf, DB'siz).
//
//  Baslik/aciklama tespiti best-practice sirasi:
//   1) Once STANDART rezerve ReqIF adlari (ReqIF.Name, ReqIF.Text,
//      ReqIF.ChapterName, ReqIF.ForeignID).
//   2) Sonra arac-ozel bulanik (fuzzy) anahtar kelime eslestirmesi (orn.
//      DOORS'ta "Object Heading" / "Object Text" / "Object Number").
//   3) Baslik hala bossa (DOORS'ta cogu satir-ici madde Object Heading
//      tasimaz) aciklamanin ilk ~80 karakteri baslik olarak kullanilir.
//  ENUMERATION degerleri DATATYPES'teki SPECIFIED-VALUES (dolayli, ReqIF)
//  VEYA oznitelik tanimin kendi icindeki SPECIFIED-VALUES (dogrudan, bazi
//  RIF ciktilari) ile cozulur. Baslik/aciklama disinda kalan HER oznitelik
//  kaybolmadan customAttributes torbasina (slug anahtarla) yazilir.
//  DOORS'un "silindi ama export'ta tombstone olarak kaldi" isaretledigi
//  nesneler (TOOL-EXTENSIONS/.../DELETIONS/DELETED-OBJECTS) ice aktarima
//  dahil edilmez.
// ============================================================================
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { randomUUID } from 'node:crypto';
import { FONT_PX } from './reqifExporter.js';
import { tadFromHtml, tadTextKeys } from './tadRich.js';

// Performans icin bilinen coklu-tekrar eden etiketler — DOGRULUK bu listeye
// BAGLI DEGIL: asArray() asagida her erisimde tek/coklu farkini kendisi
// normalize eder, bu yuzden burada unutulan bir etiket artik sessizce veri
// kaybina yol acmaz.
const ARRAY_TAGS = new Set([
  'SPEC-OBJECT',
  'SPEC-RELATION',
  'SPEC-OBJECT-TYPE',
  'SPEC-TYPE',
  'SPEC-RELATION-TYPE',
  'ATTRIBUTE-DEFINITION-STRING',
  'ATTRIBUTE-DEFINITION-XHTML',
  'ATTRIBUTE-DEFINITION-ENUMERATION',
  'ATTRIBUTE-DEFINITION-INTEGER',
  'ATTRIBUTE-DEFINITION-REAL',
  'ATTRIBUTE-DEFINITION-DATE',
  'ATTRIBUTE-DEFINITION-BOOLEAN',
  'ATTRIBUTE-DEFINITION-SIMPLE',
  'ATTRIBUTE-DEFINITION-COMPLEX',
  'ATTRIBUTE-VALUE-STRING',
  'ATTRIBUTE-VALUE-XHTML',
  'ATTRIBUTE-VALUE-ENUMERATION',
  'ATTRIBUTE-VALUE-INTEGER',
  'ATTRIBUTE-VALUE-REAL',
  'ATTRIBUTE-VALUE-DATE',
  'ATTRIBUTE-VALUE-BOOLEAN',
  'ATTRIBUTE-VALUE-SIMPLE',
  'ATTRIBUTE-VALUE-EMBEDDED-DOCUMENT',
  'DATATYPE-DEFINITION-ENUMERATION',
  'ENUM-VALUE',
  'ENUM-VALUE-REF',
  'RIF-TOOL-EXTENSION',
]);

// fast-xml-parser tek-esli bir etiketi (isArray'de listelenmemisse) duz
// nesne olarak doner; coklu-esli oldugunda dizi olur. Bu fark, isArray
// listesinde unutulan HERHANGI bir etiketi sessiz veri kaybina cevirir.
// asArray() bu farki her erisim noktasinda ortadan kaldirir.
function asArray(x) {
  if (x == null || x === '') return [];
  return Array.isArray(x) ? x : [x];
}

const limit = (message) => Object.assign(new Error(message), { code: 'EXTRACT_LIMIT', status: 413 });

// Aynı alanın hem ReqIF hem RIF biçiminde veya birden fazla kez gelmesi belirsizdir.
function singleValue(node, key) {
  const attr = node['@_' + key];
  const child = node[key];
  if (Array.isArray(child) || (attr != null && child != null)) throw new Error('Yinelenen ReqIF alanı.');
  return attr ?? child;
}

// IDENTIFIER hem XML ATTRIBUTE (@_IDENTIFIER, ReqIF) hem CHILD ELEMENT
// (IDENTIFIER, DOORS RIF) olarak gelebilir.
function getId(node) {
  if (!node || typeof node !== 'object') return null;
  const v = singleValue(node, 'IDENTIFIER');
  const id = typeof v === 'object' ? v?.['#text'] : v;
  if (id != null && (typeof id !== 'string' || id.length > 512 || id.trim() !== id))
    throw new Error('Geçersiz ReqIF kimliği.');
  return id;
}
function getLongName(node) {
  if (!node || typeof node !== 'object') return null;
  const v = singleValue(node, 'LONG-NAME');
  const name = typeof v === 'object' ? v?.['#text'] : v;
  if (name != null && (typeof name !== 'string' || name.length > 4096)) throw new Error('Geçersiz ReqIF alan adı.');
  return name;
}

// DEFINITION/TYPE/SOURCE/TARGET içindeki tek referansı çöz. Birden çok uç belirsizdir.
function anyRef(wrapper) {
  if (!wrapper || typeof wrapper !== 'object') return null;
  if (Array.isArray(wrapper)) throw new Error('Birden fazla referans grubu var.');
  let ref = null;
  for (const [k, v] of Object.entries(wrapper)) {
    if (!k.endsWith('-REF')) continue;
    if (ref !== null || (Array.isArray(v) && v.length !== 1)) throw new Error('Birden fazla referans var.');
    const first = Array.isArray(v) ? v[0] : v;
    ref = typeof first === 'object' ? (first?.['#text'] ?? first?.['@_IDENTIFIER'] ?? null) : first;
    if (typeof ref !== 'string' || ref.length > 512) throw new Error('Geçersiz referans.');
  }
  return ref;
}

// --- Sira KORUYAN ayristirma (IMX-02) ---------------------------------------
// fast-xml-parser'in varsayilan (preserveOrder'siz) modu "metin <b>kalin</b> metin" gibi
// KARISIK icerigin sirasini koruyamaz ("Basinc <b>5 bar</b> ve sicaklik" ->
// "<b>5 bar</b>Basinc ve sicaklik"). Belge preserveOrder:true ile ayristirilir, ardindan
// eski (siralamasiz) nesne sekline CEVRILIR; boylece geri kalan kod degismeden calisir.
// Eleman-icerikli her dugum, ham sirali cocuklarini GIZLI (numaralanamaz) `__ordered`
// ozelligiyle tasir ve XHTML serilestirmesi yalnizca bunu kullanir.
const ORDERED = Symbol('ordered');
const textOf = (item) => item['#text'];
const tagOf = (item) => Object.keys(item).find((k) => k !== ':@');

function convertOrdered(children, attrs, depth = 0) {
  if (depth > 160) throw limit('XML iç içe geçme sınırı aşıldı.');
  const obj = Object.create(null);
  for (const [k, v] of Object.entries(attrs || {})) obj[k] = v;
  const texts = [];
  let hasElement = false;
  for (const item of children) {
    if (item && Object.prototype.hasOwnProperty.call(item, '#text')) {
      texts.push(String(textOf(item)));
      continue;
    }
    const tag = tagOf(item);
    if (tag === undefined || !Array.isArray(item[tag])) continue;
    hasElement = true;
    const value = convertOrdered(item[tag], item[':@'], depth + 1);
    if (ARRAY_TAGS.has(tag)) {
      if (!Array.isArray(obj[tag])) obj[tag] = [];
      obj[tag].push(value);
    } else if (!Object.prototype.hasOwnProperty.call(obj, tag)) {
      obj[tag] = value;
    } else if (Array.isArray(obj[tag]) && obj[tag][ORDERED_ARRAY]) {
      obj[tag].push(value);
    } else {
      const arr = [obj[tag], value];
      Object.defineProperty(arr, ORDERED_ARRAY, { value: true, enumerable: false });
      obj[tag] = arr;
    }
  }
  const text = texts.join('').trim();
  if (!hasElement) {
    if (Object.keys(obj).length === 0) return text; // yaprak: duz (kirpilmis) metin
    if (text !== '') obj['#text'] = text;
    return obj;
  }
  if (text !== '') obj['#text'] = text;
  Object.defineProperty(obj, ORDERED, { value: children, enumerable: false });
  return obj;
}
const ORDERED_ARRAY = Symbol('orderedArray');

function orderedToLegacy(items) {
  const root = Object.create(null);
  for (const item of items) {
    const tag = tagOf(item);
    // Kok duzeyindeki metin (BOM/bosluk) ve '?xml' bildirimi atlanir.
    if (tag === undefined || tag === '#text' || tag.startsWith('?') || !Array.isArray(item[tag])) continue;
    if (Object.keys(root).length) throw new Error('Birden fazla XML kökü var.');
    root[tag] = convertOrdered(item[tag], item[':@']);
  }
  return root;
}

const escHtmlText = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escHtmlAttr = (t) => escHtmlText(t).replace(/"/g, '&quot;');
const XHTML_ALLOWED = new Set([
  'p',
  'b',
  'i',
  'u',
  'strong',
  'em',
  'span',
  'div',
  'br',
  'ul',
  'ol',
  'li',
  'font',
  'img',
  'a',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'code',
  'pre',
  'hr',
  'sub',
  'sup',
  // Asama 6: tablolar yapisiyla korunur (sanitize.js beyaz listesi suzer).
  'table',
  'caption',
  'colgroup',
  'col',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  's',
  'strike',
]);
const XHTML_VOID = new Set(['br', 'hr', 'img', 'col']);
// Tablo hucre / satir sonlarina satir sonu: duz metne indirgendiginde hucreler birlesmez.
const XHTML_CELL_END = new Set(['td', 'th', 'tr', 'caption']);

/** Sirali XHTML cocuklarini HTML dizgesine cevirir (metin kacislanir, bosluk HTML gibi daraltilir).
 *  `keep`: 'pre' boşluğu korur, 'own' ayrıca hücre sonuna satır eklemez (GİTSİS dosyası). */
function serializeOrdered(items, keep = '') {
  let out = '';
  items.forEach((item, idx) => {
    if (Object.prototype.hasOwnProperty.call(item, '#text')) {
      let t = String(textOf(item));
      if (!keep) {
        if (t.trim() === '') {
          // Etiketler arasi bosluk yalnizca ic ice satir-ici ogeleri ayirir; kenarlarda atilir.
          if (idx > 0 && idx < items.length - 1) out += ' ';
          return;
        }
        t = t.replace(/[ \t\r\n\f]+/g, ' ');
        if (idx === 0) t = t.trimStart();
        if (idx === items.length - 1) t = t.trimEnd();
      }
      out += escHtmlText(t);
      return;
    }
    const tag = tagOf(item);
    if (tag === undefined) return;
    const kids = item[tag] || [];
    if (!XHTML_ALLOWED.has(tag) && !(keep === 'own' && tag === 'del')) {
      // Bilinmeyen/izinsiz sargi (table, a, object...): icerigi korunur, sargi atilir.
      const inner = serializeOrdered(kids, keep);
      if (tag === 'tr') out += inner + '<br />';
      else if (tag === 'td' || tag === 'th') out += inner + ' ';
      else if (tag !== 'object' && tag !== 'script' && tag !== 'style') out += inner;
      return;
    }
    const attrs = Object.entries(item[':@'] || {})
      .map(([k, v]) => `${k.slice(2)}="${escHtmlAttr(v)}"`)
      .join(' ');
    const attrStr = attrs ? ` ${attrs}` : '';
    if (XHTML_VOID.has(tag)) out += `<${tag}${attrStr} />`;
    else out += `<${tag}${attrStr}>${serializeOrdered(kids, keep || (tag === 'pre' ? 'pre' : ''))}</${tag}>`;
    if (XHTML_CELL_END.has(tag) && keep !== 'own') out += '\n';
  });
  return out;
}

// --- GİTSİS'in kendi dosyası: reqifExporter.js standardTags'in tersi ---------
const OWN_REF = /^gitsis-(?:item-([0-9a-f-]{36})|doc-([0-9a-f-]{36})(?: gitsis-node-([0-9a-f-]{36}))?)$/;
const OWN_FONT = new RegExp(
  `^(?:color:([^;]+);?)?(?:font-family:([^;]+);?)?(?:font-size:(${FONT_PX.join('|')})px;?)?([\\s\\S]*)$`,
);
const OWN_LIST = { 'upper-alpha': 'A', 'lower-alpha': 'a', 'upper-roman': 'I', 'lower-roman': 'i' };

// Tanınmayan yazım olduğu gibi kalır. Sonuç güvenilir sayılmaz, içe alma onu yine temizler.
function ownMarkup(items) {
  for (const item of items) {
    const tag = tagOf(item);
    const kids = item[tag];
    if (tag === '#text' || !Array.isArray(kids)) continue;
    ownMarkup(kids);
    const { '@_class': cls = '', '@_style': style = '', ...attrs } = item[':@'] || {};
    const put = (name, values, children = kids) => {
      delete item[tag];
      item[name] = children;
      item[':@'] = Object.fromEntries(Object.entries(values).filter(([, v]) => v));
    };
    if (tag === 'object') {
      const src = attrs['@_data'] || '';
      const id = /^files\/([0-9a-f-]{36})\.(?:png|jpg)$/.exec(src)?.[1];
      if (!id && !/^data:image\//.test(src)) continue;
      const param = kids.find((k) => k.param && k[':@']?.['@_name'] === 'gitsis-diagram');
      const values = {
        ...(id ? { '@_data-file-id': id } : { '@_src': src }),
        '@_data-reqif-file': /^gitsis-file-([0-9a-f-]{36})$/.exec(cls)?.[1],
        '@_alt': kids.map((k) => k['#text'] ?? '').join(''),
        '@_width': attrs['@_width'],
        '@_height': attrs['@_height'],
        '@_data-gitsis-diagram': param?.[':@']['@_value'],
        '@_style': style,
      };
      put('img', values, []);
    } else if (tag === 'span') {
      const ref = OWN_REF.exec(cls);
      const own = /^gitsis-(u|s|strike|del|font)$/.exec(cls)?.[1];
      if (ref)
        put('a', { '@_data-item-id': ref[1], '@_data-doc-id': ref[2], '@_data-node-id': ref[3], '@_style': style });
      else if (own === 'font') {
        const [, color, face, px, rest] = OWN_FONT.exec(style);
        const size = px && FONT_PX.indexOf(Number(px)) + 1;
        put('font', { '@_color': color, '@_face': face, '@_size': size, '@_style': rest });
      } else if (own) put(own, { '@_style': style.replace(/^text-decoration:[a-z-]+;?/, '') });
    } else if (tag === 'ol') {
      const type = OWN_LIST[/(?:^|;)list-style-type:([a-z-]+)/.exec(style)?.[1]];
      put('ol', { '@_start': /^gitsis-start-(\d{1,4})$/.exec(cls)?.[1], '@_type': type, '@_style': style });
    } else if (tag === 'table') {
      const grid = /^gitsis-grid-(\d{1,2})-([A-F0-9]{6})$/.exec(cls);
      put('table', { '@_data-docx-grid': grid && `${grid[1]}:${grid[2]}`, '@_style': style });
    } else if (tag === 'td' || tag === 'th') {
      const fill = /(?:^|;)background-color:#([A-F0-9]{6})(?=;|$)/.exec(style)?.[1];
      put(tag, {
        '@_colspan': attrs['@_colspan'],
        '@_rowspan': attrs['@_rowspan'],
        '@_data-docx-fill': fill,
        '@_scope': attrs['@_scope'],
        '@_style': style,
      });
    }
  }
}

// Kök div yalnız taşıyıcıdır. "gitsis-text" düz metindir, br satır sonuna döner.
function ownHtml(items) {
  const parts = items.filter((x) => tagOf(x) !== '#text' || String(textOf(x)).trim());
  const kids = parts.length === 1 ? parts[0].div : null;
  const attrs = parts[0]?.[':@'] || {};
  if (kids && attrs['@_class'] === 'gitsis-text' && kids.every((k) => ['#text', 'br'].includes(tagOf(k))))
    return kids.map((k) => (k.br ? '\n' : escHtmlText(textOf(k)))).join('');
  return serializeOrdered(kids && !Object.keys(attrs).length ? kids : items, 'own');
}

/**
 * XHTML/rich-text nesnesini (fast-xml-parser ciktisi) tekrar HTML string'e
 * cevirir. Beyaz listedeki etiketler korunur; digerleri (script, style,
 * ad-alani onekleri removeNSPrefix ile zaten temizlenmis olur) yok sayilir,
 * icerikleri yine de serialize edilir.
 */
function serializeXHTML(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (typeof node === 'object' && node[ORDERED]) return serializeOrdered(node[ORDERED]);
  if (Array.isArray(node)) {
    return node.map(serializeXHTML).filter(Boolean).join('');
  }
  if (typeof node === 'object') {
    const allowedTags = new Set([
      'p',
      'b',
      'i',
      'u',
      'strong',
      'em',
      'span',
      'div',
      'br',
      'ul',
      'ol',
      'li',
      'font',
      'img',
      'a',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'blockquote',
      'code',
      'pre',
      'hr',
      'sub',
      'sup',
    ]);
    let html = '';
    for (const [key, val] of Object.entries(node)) {
      if (key.startsWith('@_')) continue;
      // fast-xml-parser (preserveOrder OLMADAN) metin+eleman KARISIK icerikte
      // (orn. "<p>metin <b>kalin</b> metin</p>") text/eleman SIRASINI
      // KORUYAMAZ — TUM kardes metin parcalari tek bir '#text' anahtarinda
      // birlesir. Once bu ONCEDEN KABUL EDILEN sira kaybi yasanir; ama BURADA
      // '#text' erken don(return) ile es gecilirSE, ayni dugumun KARDES
      // elemanlari (orn. yukaridaki 'kalin') TAMAMEN kaybolurdu — bu sira
      // kaybindan CoK daha kotu bir VERI kaybidir. Bu yuzden '#text' de
      // (varsa) DIGER kardesler gibi cikita eklenir; sadece GORECELI sirasi
      // (genelde ilk metin parcasinin konumu) korunur, TUM icerik korunur.
      if (key === '#text') {
        html += String(val);
        continue;
      }
      if (allowedTags.has(key)) {
        const attrs = Object.entries(node)
          .filter(([k]) => k.startsWith('@_'))
          .map(([k, v]) => `${k.slice(2)}="${v}"`)
          .join(' ');
        const attrStr = attrs ? ` ${attrs}` : '';
        const selfClosing = ['br', 'hr', 'img'].includes(key);
        if (selfClosing) {
          html += `<${key}${attrStr} />`;
        } else {
          const inner = serializeXHTML(val);
          html += `<${key}${attrStr}>${inner}</${key}>`;
        }
      } else {
        html += serializeXHTML(val);
      }
    }
    return html;
  }
  return '';
}

// Etiketleri sokup icerik kalip kalmadigina bakar — "<div></div>",
// "<div><br /></div>" gibi ICERIKSIZ zengin-metin sargilarini (bos DOORS
// Object Text alanlarinda cok sik gorulur) tespit etmek icindir. Yalnizca
// BOS/dolgu tespiti icin kullanilir, degeri DEGISTIRMEZ — bu yuzden metin
// icinde nadiren gecen ham "<" karakteri bile en kotu ihtimalle sadece bu
// kontrolu yanlis yonlendirir, saklanan veriyi bozmaz.
function isBlankHtml(html) {
  if (/<(?:img|table)\b/i.test(html)) return false;
  return !stripTags(html, '')
    .replace(/&nbsp;|&#160;/gi, '')
    .trim();
}

// Dogrusal (O(n)) etiket sokucu — `<[^>]*>` regex'i kapanmayan "<" dizilerinde
// karesel sure harcar (IMX-07). Yalnizca "<" + harf / "/" / "!" / "?" ile
// baslayan VE kapanan ">" bulunan parcalar etiket sayilir; "A & B < C > D"
// gibi duz metin bozulmaz.
function stripTags(input, replacement) {
  const s = String(input || '');
  let out = '';
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) break;
    const next = s[lt + 1];
    if (next !== undefined && /[A-Za-z/!?]/.test(next)) {
      const gt = s.indexOf('>', lt + 1);
      if (gt !== -1) {
        out += s.slice(i, lt) + replacement;
        i = gt + 1;
        continue;
      }
      // Kalan metinde hiç kapanış yok. Her '<' için tekrar sona kadar tarama.
      break;
    }
    out += s.slice(i, lt + 1);
    i = lt + 1;
  }
  return out + s.slice(i);
}

// --- Reserved ReqIF isimleri (standart — arac-bagimsiz) --------------------
const RESERVED_TITLE = new Set(['reqif.chaptername', 'reqif.name']);
const RESERVED_DESC = new Set(['reqif.text']);
const RESERVED_FOREIGN_ID = new Set(['reqif.foreignid']);

// --- Arac-ozel (DOORS ve benzeri) bulanik eslestirme anahtar kelimeleri ----
const FUZZY_TITLE = ['heading', 'title', 'name', 'header', 'chapter', 'summary', 'short text', 'object short'];
const FUZZY_DESC = ['text', 'desc', 'body', 'content', 'statement', 'rationale', 'detail'];
const FUZZY_FOREIGN_ID = [
  'absolute number',
  'object number',
  'object identifier',
  'legacy id',
  'doors id',
  'foreign id',
];
const FUZZY_TYPE_FIELD = ['type', 'level', 'category', 'kategori', 'seviye', 'requirement type'];

// Turkce harfler ASCII'ye cevrilir ("Öncelik Gerekçesi" -> "oncelik_gerekcesi"); eskiden
// ASCII disi karakterler silinip anahtar bozuluyordu ("ncelik_gerek_esi", IMX-08).
const TR_MAP = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
function asciiFold(label) {
  return String(label || '')
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (c) => TR_MAP[c])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function slugify(label) {
  return asciiFold(label)
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

// Kelime-farkindali eslestirme: "name" yalnizca BIR KELIME ise ("Author Name") ve "username"
// gibi kelimelerin icinde gecince eslesmez; tek kelimelik anahtar bir kelimenin ONEKI olabilir
// ("desc" -> "description"). Bosluklu ifadeler ("short text") metin icinde aranir.
function wordsOf(haystack) {
  return asciiFold(haystack)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}
function matchesAny(haystack, needles) {
  const lower = asciiFold(haystack);
  const words = wordsOf(lower);
  return needles.some((n) =>
    n.includes(' ') ? lower.includes(n) : words.some((w) => w === n || (n.length >= 4 && w.startsWith(n))),
  );
}
// Baslik/aciklama OLMAYAN meta alanlari (yazar, olusturan, dosya adi...): bulanik baslik/aciklama sayilmaz.
const NOT_CONTENT_WORDS = new Set([
  'author',
  'creator',
  'created',
  'modified',
  'changed',
  'owner',
  'editor',
  'user',
  'username',
  'file',
  'last',
  'by',
  'date',
  'time',
  'yazar',
  'olusturan',
  'dosya',
  'tarih',
]);
const isMetaField = (haystack) => wordsOf(haystack).some((w) => NOT_CONTENT_WORDS.has(w));

function detectTypeHint(value) {
  const v = String(value || '').toLowerCase();
  if (!v) return null;
  if (/hardware|donan[ıi]m/.test(v)) return 'hardware';
  if (/software|yaz[ıi]l[ıi]m/.test(v)) return 'software';
  // "system" alt dizesi "subsystem"/"sub-system" icinde de gecer; once onlari elemek gerekir.
  if (/sub[\s-]?system|alt\s*sistem/.test(v)) return null;
  if (/system|sistem/.test(v)) return 'system';
  if (/user|kullan[ıi]c[ıi]/.test(v)) return 'user';
  return null;
}

export function parseReqIF(xmlContent, { detailed = false } = {}) {
  // XXE/"billion laughs" korumasi: ic varlik (ENTITY) tanimi iceren belgeler
  // reddedilir. Standart 5 varlik ve sayisal karakter referanslari calismaya devam eder.
  if (typeof xmlContent !== 'string') throw new Error('ReqIF XML metni bekleniyor.');
  if (Buffer.byteLength(xmlContent) > 32 * 1024 * 1024) throw limit('ReqIF XML boyut sınırı aşıldı.');
  if (
    xmlContent.includes('\uFFFD') ||
    xmlContent.includes('\0') ||
    /^\uFEFF?\s*<\?xml\b[^?]*\bencoding\s*=\s*["'](?!utf-?8["'])/i.test(xmlContent)
  )
    throw new Error('ReqIF dosyasını UTF-8 olarak kaydedin.');
  if (/<!\s*(?:ENTITY|DOCTYPE)\b/i.test(xmlContent)) {
    throw Object.assign(
      new Error('DOCTYPE/ENTITY tanımları desteklenmiyor. Dosyayı bu tanımlar olmadan dışa aktarın.'),
      { code: 'REQIF_XML_DECLARATION', status: 400 },
    );
  }
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
    // Sira korunur (IMX-02); metinler donusturucude kirpilir (karisik icerikteki bosluk korunur).
    preserveOrder: true,
    trimValues: false,
    parseTagValue: false,
    // Bazi araclar koku ad-alani ONEKIYLE yazar (orn. <reqif:REQ-IF
    // xmlns:reqif="...">, <rif-xhtml:div>) — bu, prefix'i atip sade etiket
    // adina indirger ki asagidaki sabit yol aramasi hem onek'siz (yaygin)
    // hem onekli ciktilarda calissin.
    removeNSPrefix: true,
    // Toplam bütçe, büyük belgelerde standart varlıklar için de sonlu tutulur.
    processEntities: {
      enabled: true,
      maxTotalExpansions: 8 * 1024 * 1024,
      maxExpandedLength: 32 * 1024 * 1024,
    },
    // Sayisal karakter referanslari (&#10; &#xA;) cozulsun: exporter satir sonu/sekmeyi
    // bu bicimde yazar (XML ozellik normalizasyonu ham \n'yi bosluga cevirir, IMX-04).
    htmlEntities: true,
  });

  let parsed;
  try {
    // IMX-09: yarida kesilmis/iyi-bicimsiz XML sessizce "basarili" sayilmaz.
    const valid = XMLValidator.validate(String(xmlContent));
    if (valid !== true) {
      const err = valid.err || {};
      throw new Error('XML biçimi geçersiz (satır ' + err.line + ', sütun ' + err.col + ').');
    }
    parsed = orderedToLegacy(parser.parse(xmlContent));
  } catch (e) {
    if (e.code === 'EXTRACT_LIMIT') throw e;
    throw new Error(`XML ayrıştırılamadı: ${e.message}`, { cause: e });
  }

  // Kok: ReqIF <REQ-IF><CORE-CONTENT><REQ-IF-CONTENT>, ya da DOORS classic
  // RIF 1.2 <RIF><CORE-CONTENT><RIF-CONTENT> (ikisi de CORE-CONTENT
  // sargili — RIF'in "sargisiz" oldugu varsayimi yanlisti, gercek DOORS
  // exportlari da ReqIF ile ayni iskeleti kullanir, sadece RIF-CONTENT
  // adiyla). Nadiren sargisiz bir RIF varyanti icin dogrudan <RIF> de
  // son care olarak denenir.
  const rifRoot = parsed?.['REQ-IF'] || parsed?.['RIF'];
  if (Array.isArray(rifRoot?.['CORE-CONTENT'])) throw new Error('Yinelenen ReqIF içerik bölümü.');
  const coreContent =
    parsed?.['REQ-IF']?.['CORE-CONTENT']?.['REQ-IF-CONTENT'] ||
    parsed?.['RIF']?.['CORE-CONTENT']?.['RIF-CONTENT'] ||
    parsed?.['RIF'];
  if (Array.isArray(coreContent)) throw new Error('Yinelenen ReqIF içerik bölümü.');
  if (!coreContent) {
    const rootKeys = Object.keys(parsed || {}).filter((k) => !k.startsWith('?'));
    const rootHint = rootKeys.length > 0 ? ` (dosyanın kök etiketi: "${rootKeys[0]}")` : '';
    throw new Error(`Geçersiz ReqIF/RIF biçimi: REQ-IF-CONTENT/RIF-CONTENT bulunamadı${rootHint}.`);
  }

  // Baslik bilgisi: dosyayi kimin urettigini soyler (REQ-IF-HEADER/RIF-HEADER
  // altindaki SOURCE-TOOL-ID/REQ-IF-TOOL-ID). Gitsis'in KENDI reqifExporter.js
  // ciktisi bu alana daima "Gitsis" yazar — cagiran taraf (traceability.js)
  // bunu, SADECE Gitsis'in kendi export->DOORS->reimport dongusune ozgu ek
  // esleme mantiklarini (SPEC-OBJECT-TYPE adindan Requirement/TestCase tipi
  // cikarma gibi) GENEL DOORS/ReqIF dosyalarina sizdirmamak icin kullanir.
  const headerNode = rifRoot?.['THE-HEADER']?.['REQ-IF-HEADER'] || rifRoot?.['THE-HEADER']?.['RIF-HEADER'] || null;
  function headerVal(key) {
    const v = headerNode?.[key];
    if (v == null) return null;
    const t = typeof v === 'object' ? v?.['#text'] : v;
    return t != null ? String(t) : null;
  }
  const sourceToolId = headerVal('SOURCE-TOOL-ID') || headerVal('REQ-IF-TOOL-ID') || null;

  // 0. DOORS "silindi ama export'ta tombstone olarak kaldi" nesneleri —
  // bunlar SPEC-OBJECTS icinde fiziksel olarak hala goruluyor ama artik
  // DOORS modulunde yok. TOOL-EXTENSIONS'in sarmalayici etiket adi arac/
  // format'a gore degisir (RIF-TOOL-EXTENSION for .xml exports, farkli bir
  // ad gercek .reqif exportlarinda kullanilabilir) — bu yuzden sabit bir ad
  // yerine TOOL-EXTENSIONS altini herhangi bir derinlikte "DELETED-OBJECTS"
  // anahtari icin ozyinelemeli (recursive) tarar.
  const deletedIds = new Set();
  (function findDeletedObjectRefs(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) findDeletedObjectRefs(item);
      return;
    }
    for (const [key, val] of Object.entries(node)) {
      if (key.startsWith('@_') || key === '#text') continue;
      if (key === 'DELETED-OBJECTS') {
        for (const group of asArray(val)) {
          for (const ref of asArray(group?.['SPEC-OBJECT-REF'])) {
            const id = typeof ref === 'object' ? ref?.['#text'] : ref;
            if (!id || id.length > 512) throw new Error('Geçersiz silinmiş nesne kimliği.');
            deletedIds.add(id);
          }
        }
        continue;
      }
      findDeletedObjectRefs(val);
    }
  })(rifRoot?.['TOOL-EXTENSIONS']);

  // 1. DATATYPES: ENUMERATION deger haritalari (enumValueId -> okunabilir metin)
  const warnings = [];
  const media = new Map();
  const warn = (code, identifier, message) => {
    if (warnings.length >= 50000) throw limit('ReqIF uyarı sınırı aşıldı.');
    warnings.push({ code, identifier, message });
  };
  function define(map, id, value) {
    if (map.has(id)) throw new Error('Yinelenen ReqIF tanım kimliği.');
    map.set(id, value);
  }
  const enumDatatypeMap = new Map(); // datatypeId -> Map(enumValueId -> longName)
  for (const dt of asArray(coreContent?.['DATATYPES']?.['DATATYPE-DEFINITION-ENUMERATION'])) {
    const id = getId(dt);
    if (!id) continue;
    const values = new Map();
    for (const ev of asArray(dt?.['SPECIFIED-VALUES']?.['ENUM-VALUE'])) {
      const evId = getId(ev);
      const evName = getLongName(ev) || evId;
      if (evId) define(values, evId, evName);
    }
    define(enumDatatypeMap, id, values);
  }

  // 2. SPEC-TYPES: oznitelik tanimlarini haritalandir (id -> { name, datatypeId }).
  // Kapsayici etiket ReqIF'te SPEC-OBJECT-TYPE, DOORS RIF'te SPEC-TYPE'tir;
  // ikisi de taranir. Alt oznitelik-tanimi etiketleri de araca gore degisir
  // (STRING/XHTML/... vs SIMPLE/COMPLEX/...) — bu yuzden "ATTRIBUTE-
  // DEFINITION-" ile baslayan HER alt anahtar generic islenir.
  const attrDefMap = new Map();
  const specTypeContainers = [
    ...asArray(coreContent?.['SPEC-TYPES']?.['SPEC-OBJECT-TYPE']),
    ...asArray(coreContent?.['SPEC-TYPES']?.['SPEC-TYPE']),
  ];
  // SPEC-OBJECT-TYPE/SPEC-TYPE'in KENDI adini (id -> LONG-NAME) da ayrica
  // haritalar — Gitsis'in kendi exportlarinda bu ad TAM OLARAK bir Gitsis
  // gereksinim/test tipi (orn. "System Requirement", "Acceptance Test")
  // oldugundan, geri-donen (round-trip) dosyalarda her SPEC-OBJECT'in HANGI
  // Gitsis varligina eslenecegini (bkz. asagida objectTypeName) belirlemek
  // icin kullanilir. Genel DOORS/ReqIF dosyalarinda bu bilgi yalnizca
  // sourceToolId === 'Gitsis' oldugunda anlamli kabul edilir (traceability.js).
  const specTypeNameMap = new Map();
  for (const type of specTypeContainers) {
    const tid = getId(type);
    if (tid) define(specTypeNameMap, tid, getLongName(type) || tid);
  }
  for (const type of specTypeContainers) {
    const attrs = type?.['SPEC-ATTRIBUTES'];
    if (!attrs || typeof attrs !== 'object') continue;
    for (const [tagName, raw] of Object.entries(attrs)) {
      if (!tagName.startsWith('ATTRIBUTE-DEFINITION-')) continue;
      for (const def of asArray(raw)) {
        const id = getId(def);
        if (!id) continue;
        const name = getLongName(def) || id;
        const datatypeId = anyRef(def?.['TYPE']);
        // Bazi ciktilarda (RIF varyantlari) ENUMERATION tanimi ayri bir
        // DATATYPES kaydina REF ile degil, SPECIFIED-VALUES'i DOGRUDAN
        // kendi icinde tasir — boyle bir durumda degerleri oznitelik
        // tanimin KENDI id'si altinda da kaydederiz.
        const inlineSpecified = def?.['SPECIFIED-VALUES']?.['ENUM-VALUE'];
        if (inlineSpecified) {
          const values = new Map();
          for (const ev of asArray(inlineSpecified)) {
            const evId = getId(ev);
            const evName = getLongName(ev) || evId;
            if (evId) define(values, evId, evName);
          }
          define(enumDatatypeMap, id, values);
        }
        define(attrDefMap, id, { name, datatypeId });
      }
    }
  }

  // 3. SPEC-RELATION-TYPE: iliski tipi adlarini haritalandir (id -> longName)
  const relationTypeMap = new Map();
  for (const rt of asArray(coreContent?.['SPEC-TYPES']?.['SPEC-RELATION-TYPE'])) {
    const id = getId(rt);
    if (id) define(relationTypeMap, id, getLongName(rt) || id);
  }

  // --- Bir SPEC-OBJECT'in VALUES altindaki TUM "ATTRIBUTE-VALUE-*"
  //     konteynerlerini generic tarar (hangi alt-tip olursa olsun).
  const oleTotal = { count: 0 };
  let resolvedChars = 0;
  function charge(value) {
    resolvedChars += value.length;
    if (resolvedChars > 64 * 1024 * 1024) throw limit('ReqIF çözümlenen alan sınırı aşıldı.');
  }
  function resolveFields(valuesNode, objectId) {
    const fields = []; // [{ defName, defId, value }]
    if (!valuesNode || typeof valuesNode !== 'object') return fields;

    if (Array.isArray(valuesNode)) throw new Error('Bir nesnede birden fazla VALUES grubu var.');
    let fieldCount = 0;
    for (const [tagName, raw] of Object.entries(valuesNode)) {
      if (!tagName.startsWith('ATTRIBUTE-VALUE-')) continue;

      for (const val of asArray(raw)) {
        if (++fieldCount > 1000) throw limit('Bir nesnede çok fazla öznitelik var.');
        const defId = anyRef(val?.['DEFINITION']);
        const def = attrDefMap.get(defId);
        const name = def?.name || defId || '';
        charge(name);
        if (!def) warn('UNKNOWN_DEFINITION', objectId, 'Öznitelik tanımı bulunamadı. Kaynak alanları denetleyin.');

        if (tagName === 'ATTRIBUTE-VALUE-ENUMERATION') {
          if (Array.isArray(val?.['VALUES'])) throw new Error('Yinelenen seçenek grubu.');
          const enumMap =
            (def?.datatypeId && enumDatatypeMap.get(def.datatypeId)) || enumDatatypeMap.get(defId) || null;
          const resolved = asArray(val?.['VALUES']?.['ENUM-VALUE-REF'])
            .map((r) => {
              const refId = typeof r === 'object' ? r?.['#text'] : r;
              const label = enumMap?.get(refId);
              if (!label) warn('UNRESOLVED_ENUM', objectId, 'Seçenek adı bulunamadı. Ham kimlik kullanıldı.');
              charge(label || refId || '');
              return label || refId;
            })
            .filter(Boolean);
          if (resolved.length > 0)
            fields.push({ defName: name, defId, value: resolved.join(', '), choices: resolved, kind: 'ENUMERATION' });
          else warn('MISSING_VALUE', objectId, 'Seçenek değeri okunamadı.');
          continue;
        }

        // Diger tum deger tipleri: icerik ya @_THE-VALUE/THE-VALUE
        // (ReqIF STRING/XHTML/INTEGER/..., DOORS RIF SIMPLE) ya da
        // XHTML-CONTENT (DOORS RIF EMBEDDED-DOCUMENT, zengin metin) altinda.
        const rawValue = singleValue(val, 'THE-VALUE');
        const xhtml = val['XHTML-CONTENT'];
        if (Array.isArray(xhtml) || (rawValue != null && xhtml != null)) throw new Error('Yinelenen ReqIF değeri.');
        const raw2 = rawValue ?? xhtml;
        if (raw2 == null) {
          warn('MISSING_VALUE', objectId, 'Öznitelik değeri okunamadı.');
          continue;
        }
        const own = sourceToolId === 'Gitsis' && tagName === 'ATTRIBUTE-VALUE-XHTML' && raw2[ORDERED];
        if (own) ownMarkup(own);
        const ole = typeof raw2 === 'object' ? prepareMedia(raw2, detailed ? media : null) : 0;
        const value = own ? ownHtml(own) : typeof raw2 === 'object' ? serializeXHTML(raw2) : String(raw2).trim();
        charge(value);
        if (ole) oleTotal.count += ole;
        // "<div></div>", "<div><br /></div>" gibi ICERIKSIZ zengin-metin
        // sargilari (bos DOORS Object Text alanlarinda cok yaygin) alan
        // olarak KAYDEDILMEZ — aksi halde bu ham etiketler baslik/aciklamaya
        // rastgele "artifact" olarak sizar.
        if (value && !isBlankHtml(value)) {
          const testField = own && tadTextKeys.includes(/^gitsis\.attr\.(\w+)$/i.exec(name)?.[1]);
          fields.push({
            defName: name,
            defId,
            value: testField ? tadFromHtml(value) : value,
            kind: tagName.slice('ATTRIBUTE-VALUE-'.length),
          });
        }
      }
    }

    return fields;
  }

  function classifyFields(fields) {
    let title = '';
    let description = '';
    let foreignId = null;
    let typeHint = null;
    const customAttributes = {};
    const hasForeignId = fields.some((f) => RESERVED_FOREIGN_ID.has(f.defName.toLowerCase()));

    for (const { defName, value, choices } of fields) {
      const lower = defName.toLowerCase();
      // Gitsis'in KENDI export oznitelikleri (Gitsis.TextId, Gitsis.Attr.*...) ada gore
      // bulanik eslestirilmez ("TextId" icindeki "text" aciklamaya karismasin).
      if (lower.startsWith('gitsis.')) {
        const gKey = /^gitsis\.attr\.[a-z0-9_]{1,64}$/i.test(defName)
          ? 'gitsis_attr_' + defName.slice(12)
          : slugify(defName);
        if (Object.hasOwn(customAttributes, gKey)) throw new Error('Bir GİTSİS alanı iki kez tanımlanmış.');
        if (gKey) customAttributes[gKey] = value;
        continue;
      }
      const isReservedTitle = RESERVED_TITLE.has(lower);
      const isReservedDesc = RESERVED_DESC.has(lower);
      const isReservedForeignId = RESERVED_FOREIGN_ID.has(lower);
      const meta = isMetaField(lower);
      const isFuzzyTitle = !meta && !isReservedDesc && matchesAny(lower, FUZZY_TITLE);
      const isFuzzyDesc = !meta && matchesAny(lower, FUZZY_DESC);
      const isFuzzyForeignId = matchesAny(lower, FUZZY_FOREIGN_ID);
      const isTypeField = matchesAny(lower, FUZZY_TYPE_FIELD);

      if (isTypeField && !typeHint) {
        typeHint = detectTypeHint(value);
      }

      if (!title && (isReservedTitle || (isFuzzyTitle && !isReservedDesc))) {
        title = value;
        continue;
      }
      if (isReservedDesc || (isFuzzyDesc && !isReservedTitle && !isFuzzyTitle)) {
        description = description ? `${description}\n${value}` : value;
        continue;
      }
      if (isReservedForeignId || (!hasForeignId && isFuzzyForeignId)) {
        if (foreignId && foreignId !== value) throw new Error('Çelişen ReqIF dış kimlikleri.');
        foreignId = value;
        continue;
      }
      // Kalan her oznitelik kaybolmadan saklanir (Bilgi Kaybi Yok ilkesi). Slug cakismasi
      // ("Risk-1" / "Risk 1") ikincisini ezmez: sonek eklenir (IMX-08).
      const key = slugify(defName) || 'reqif_attribute';
      if (key) {
        let unique = key;
        for (let n = 2; Object.prototype.hasOwnProperty.call(customAttributes, unique); n++) unique = `${key}_${n}`;
        customAttributes[unique] = choices?.length > 1 ? choices : value;
      }
    }

    return { title, description, foreignId, typeHint, customAttributes };
  }

  // 4. SPEC-OBJECTS (Gereksinimler) Çözümleme — DOORS'un "tombstone" olarak
  // isaretledigi (deletedIds) nesneler burada ELENMEZ, `isDeleted: true`
  // ile ISARETLENIR. Cagiran taraf (traceability.js) bunlari Gitsis'in
  // KENDI silme akisiyla ayni sekilde ele alir: numarasini emekliye ayirir
  // (bir daha asla kullanilmaz) ama GORUNUR bir kayit olusturmaz — tipki
  // projede gercekten silinmis bir gereksinim gibi.
  for (const tag of [
    'SPEC-OBJECTS',
    'SPEC-RELATIONS',
    'SPEC-TYPES',
    'DATATYPES',
    'SPECIFICATIONS',
    'SPEC-RELATION-GROUPS',
  ])
    if (Array.isArray(coreContent[tag])) throw new Error('Yinelenen ReqIF bölümü.');
  const objects = asArray(coreContent?.['SPEC-OBJECTS']?.['SPEC-OBJECT']);
  if (objects.length > 50000 || asArray(coreContent?.['SPEC-RELATIONS']?.['SPEC-RELATION']).length > 50000)
    throw limit('ReqIF nesne veya bağ sınırı aşıldı.');
  const rawObjects = objects.filter((obj) => {
    if (getId(obj)) return true;
    warn('MISSING_IDENTIFIER', null, 'Kimliği olmayan nesne atlandı.');
    return false;
  });
  const requirements = rawObjects.map((obj) => {
    const reqId = getId(obj);
    oleTotal.count = 0;
    const fields = resolveFields(obj?.['VALUES'], reqId);
    const oleCount = oleTotal.count;
    if (oleCount) warn('OLE_REMOVED', reqId, 'Gömülü OLE nesnesi aktarılamadı.');
    const { title: rawTitle, description, foreignId, typeHint, customAttributes } = classifyFields(fields);
    const cleanDesc = description.trim();
    const objectTypeRef = anyRef(obj?.['TYPE']);
    const objectTypeName = (objectTypeRef && specTypeNameMap.get(objectTypeRef)) || null;
    if (objectTypeName) charge(objectTypeName);

    // Baslik ARTIK ZORUNLU DEGIL (Requirement.title @default("")) — kaynakta
    // gercek bir baslik alani (ReqIF.Name, Object Heading, ...) yoksa BURADA
    // UYDURULMAZ (eskiden aciklamadan bir ozet ya da "Req-xxxxx" turetilirdi).
    // Boyle bir nesne, Gitsis'te de elle olusturulmus baslik'siz bir
    // gereksinim gibi davranir: UI, baslik yerine aciklamayi gosterir (bkz.
    // frontend/src/utils/format.js getDisplayLabel). Baslik HER ZAMAN duz
    // metin olmalidir — kaynak nesnede baslik olarak eslesen alan (nadiren)
    // XHTML/zengin-metin tipinde olsa bile ham HTML etiketleri temizlenir.
    const title = stripTags(rawTitle, ' ').replace(/\s+/g, ' ').trim();

    return {
      externalId: reqId,
      title,
      description: cleanDesc,
      foreignId,
      typeHint, // 'user' | 'system' | 'software' | 'hardware' | null
      objectTypeName, // SPEC-OBJECT-TYPE LONG-NAME'i (yalnizca Gitsis kaynakli dosyalarda anlamli) | null
      customAttributes,
      isDeleted: deletedIds.has(reqId),
      // Adim 11: ayrintili kipte ham oznitelik degerleri (ad -> deger) ve atilan OLE sayisi.
      ...(detailed
        ? {
            fields: fields.map((f) => ({
              name: f.defName,
              value: f.value,
              kind: f.kind || null,
              ...(f.choices ? { choices: f.choices } : {}),
            })),
            oleCount,
          }
        : {}),
    };
  });

  // 5. SPEC-RELATIONS Çözümleme
  const relationIds = new Set();
  const relations = asArray(coreContent?.['SPEC-RELATIONS']?.['SPEC-RELATION'])
    .map((rel) => {
      const sourceExternalId = anyRef(rel?.['SOURCE']);
      const targetExternalId = anyRef(rel?.['TARGET']);
      const typeRefId = anyRef(rel?.['TYPE']);
      const id = getId(rel);
      if (id && relationIds.has(id)) throw new Error('Yinelenen bağ kimliği.');
      if (id) relationIds.add(id);
      if (!sourceExternalId || !targetExternalId) warn('INVALID_RELATION', id, 'Ucu eksik bağ atlandı.');
      const typeLongName = (typeRefId ? relationTypeMap.get(typeRefId) : getLongName(rel)) || '';
      charge(typeLongName);
      const typeName = typeLongName.toLowerCase();
      if (typeRefId && !typeLongName) warn('UNKNOWN_DEFINITION', id, 'Bağ tipi tanımı bulunamadı.');

      let linkTypeHint = 'satisfies'; // varsayilan: DOORS/ReqIF gereksinim-gereksinim iliskileri cogunlukla Satisfies/derive/trace anlamindadir
      // "unverified"/"non-verifying" Verifies SAYILMAZ: kelime basi (IMX-08).
      if (/(^|[^a-z])verif|dogrula|doğrula/.test(typeName)) linkTypeHint = 'verifies';
      else if (/assign/.test(typeName)) linkTypeHint = 'assigned_to';

      return {
        relationId: getId(rel),
        sourceExternalId,
        targetExternalId,
        typeName,
        linkTypeHint,
        ...(detailed ? { typeLongName } : {}),
      };
    })
    .filter((r) => r.sourceExternalId && r.targetExternalId);

  // IMX-20: sessiz veri kaybi yerine bildirim — cagiran (traceability.js) kullaniciya gosterebilir.
  const seen = new Set();
  const dup = new Set();
  for (const r of requirements) (seen.has(r.externalId) ? dup : seen).add(r.externalId);
  for (const id of dup) {
    warn('DUPLICATE_IDENTIFIER', id, `Dosyada yinelenen IDENTIFIER: ${id}`);
  }
  for (const r of requirements) {
    if (!r.isDeleted && !r.title && !r.description) {
      warn('EMPTY_OBJECT', r.externalId, `Başlığı ve açıklaması boş nesne: ${r.externalId}`);
    }
  }
  for (const rel of relations) {
    for (const end of [rel.sourceExternalId, rel.targetExternalId]) {
      if (!seen.has(end)) {
        warn('DANGLING_RELATION', rel.relationId, `İlişki dosyada bulunmayan nesneye bağlı: ${end}`);
      }
    }
  }

  if (!detailed) return { requirements, relations, sourceToolId, warnings };
  return {
    requirements,
    relations,
    sourceToolId,
    warnings,
    ...(media.size ? { media: [...media] } : {}),
    ...detailedStructure(coreContent, specTypeNameMap, headerVal),
  };
}

// --- Adim 11: ayrintili kip yardimcilari (DOORS esleme profili) -------------------
/** XHTML dugumundeki ust duzey <object> (OLE) sayisi (ic ice yedek gorseller tek sayilir). */
function prepareMedia(node, media) {
  let n = 0;
  const walk = (items) => {
    for (const item of items || []) {
      const tag = tagOf(item);
      if (!tag || tag === '#text' || !Array.isArray(item[tag])) continue;
      const attrs = item[':@'] || {};
      const src = tag === 'object' ? attrs['@_data'] : attrs['@_src'];
      if (
        media &&
        ((tag === 'img' && !attrs['@_data-file-id'] && !/^data:/i.test(src || '')) ||
          (tag === 'object' &&
            (/\.(png|jpe?g)$/i.test(src || '') || /^image\/(png|jpeg)$/i.test(attrs['@_type'] || ''))))
      ) {
        if (media.size >= 2048) throw limit('Görsel sayısı sınırı aşıldı.');
        const token = randomUUID();
        media.set(token, src);
        delete item[tag];
        item.img = [];
        item[':@'] = { '@_data-reqif-image': token };
        for (const k of ['@_alt', '@_width', '@_height']) if (attrs[k]) item[':@'][k] = attrs[k];
        continue;
      }
      if (tag === 'object') {
        n += 1;
        continue;
      }
      walk(item[tag]);
    }
  };
  if (node && node[ORDERED]) walk(node[ORDERED]);
  else if (Array.isArray(node)) for (const x of node) if (x && x[ORDERED]) walk(x[ORDERED]);
  return n;
}

/** SPECIFICATIONS (modul + hiyerarsi) ve RELATION-GROUP'lar (bag modulleri). */
function detailedStructure(coreContent, specTypeNameMap, headerVal) {
  const groupTypeMap = new Map();
  for (const t of asArray(coreContent?.['SPEC-TYPES']?.['RELATION-GROUP-TYPE'])) {
    const id = getId(t);
    if (id) groupTypeMap.set(id, getLongName(t) || id);
  }
  const specTypeOf = (node) => {
    const ref = anyRef(node?.['TYPE']);
    return (ref && (specTypeNameMap.get(ref) || ref)) || null;
  };
  const walk = (childrenNode, depth) => {
    if (Array.isArray(childrenNode)) throw new Error('Modül hiyerarşisi yinelenmiş.');
    if (depth > 64 && childrenNode) throw limit('Modül hiyerarşisi çok derin.');
    const out = [];
    for (const h of asArray(childrenNode?.['SPEC-HIERARCHY'])) {
      const objectId = anyRef(h?.['OBJECT']);
      out.push({
        hierarchyId: getId(h),
        objectId,
        isTableInternal: String(h?.['@_IS-TABLE-INTERNAL'] ?? '') === 'true',
        children: walk(h?.['CHILDREN'], depth + 1),
      });
    }
    return out;
  };
  const specifications = asArray(coreContent?.['SPECIFICATIONS']?.['SPECIFICATION'])
    .filter((sp) => {
      if (!getId(sp)) throw new Error('Modül kimliği eksik.');
      return true;
    })
    .map((sp) => ({
      id: getId(sp),
      name: getLongName(sp) || getId(sp),
      typeName: specTypeOf(sp),
      children: walk(sp?.['CHILDREN'], 0),
    }));
  const relationGroups = asArray(coreContent?.['SPEC-RELATION-GROUPS']?.['RELATION-GROUP'])
    .filter((g) => {
      if (!getId(g)) throw new Error('Bağ grubu kimliği eksik.');
      return true;
    })
    .map((g) => ({
      id: getId(g),
      name: getLongName(g) || getId(g),
      typeName: groupTypeMap.get(anyRef(g?.['TYPE'])) || null,
      sourceSpecificationId: anyRef(g?.['SOURCE-SPECIFICATION']),
      targetSpecificationId: anyRef(g?.['TARGET-SPECIFICATION']),
      relationIds: asArray(g?.['SPEC-RELATIONS']?.['SPEC-RELATION-REF'])
        .map((r) => (typeof r === 'object' ? r?.['#text'] : r))
        .filter(Boolean),
    }));
  return {
    specifications,
    relationGroups,
    header: {
      title: headerVal('TITLE'),
      reqifToolId: headerVal('REQ-IF-TOOL-ID'),
      sourceToolId: headerVal('SOURCE-TOOL-ID'),
    },
  };
}
