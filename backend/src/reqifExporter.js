// ============================================================================
//  reqifExporter.js  —  Gitsis gereksinim/test verisini standart OMG ReqIF
//  1.0 XML'ine cevirir (DOORS Next'in yerlisi, DOORS classic'in "ReqIF
//  Exchange" eklentisiyle içe aktarabildiği format). GİTSİS alanları ayrı
//  tanımlarla taşınır. Belge revizyonu ve onay geçmişi bu çıktıya dahil değildir.
//
//   - Kimlik: her SPEC-OBJECT'in IDENTIFIER'i, nesne DAHA ONCE DOORS'tan ice
//     aktarildiysa ORIJINAL DOORS kimligini (attributes.reqifExternalId)
//     korur (DOORS'un "var olan nesneyi guncelle" eslestirmesi buna gore
//     calisir); Gitsis'te DOGRUDAN olusturulmus nesnelerde kararli bir
//     "GITSIS-REQ-<id>" degeri kullanilir. HER durumda, DOORS IDENTIFIER'i
//     degistirse/atsa bile kaybolmayacak bir IKINCI kararli capa olarak,
//     rezerve "ReqIF.ForeignID" alanina HER ZAMAN "GITSIS-REQ-<id>" yazilir
//     (reqifParser.js bunu zaten `foreignId` olarak okur; traceability.js'in
//     ice aktarma tarafinda IDENTIFIER eslesmesi kacirilsa bile ForeignID
//     uzerinden ayni kayda geri baglanir).
//   - Tip: her SPEC-OBJECT-TYPE'in LONG-NAME'i Gitsis'in KENDI tip adiyla
//     (orn. "System Requirement", "Acceptance Test") BIREBIR ayni yazilir;
//     REQ-IF-HEADER/SOURCE-TOOL-ID "Gitsis" olarak isaretlenir. Bu ikisi
//     birlikte, geri donen dosyada traceability.js'in her SPEC-OBJECT'i
//     DOGRU Gitsis varligina (Requirement/TestCase, dogru tip) otomatik
//     yonlendirmesini saglar (bkz. traceability.js resolveTarget) — bu
//     otomatik yonlendirme SADECE sourceToolId "Gitsis" ise devreye girer,
//     genel DOORS dosyalarinin yorumlanmasini ETKILEMEZ.
//   - İçerik: başlık ReqIF.Name düz metindir. Açıklama ReqIF.Text standart XHTML
//     yazılır, böylece kalın, liste, tablo ve görsel DOORS'ta da biçimiyle görünür.
//     Test alanları (Gitsis.Attr.<anahtar>) yalnız biçimli değer varsa XHTML olur.
//     Testin önkoşulları ve adımları Gitsis.Test.* alanlarında bilgi olarak çıkar,
//     geri alımda okunmaz. Diğer alanlar ayrı STRING öznitelikleridir.
//     XHTML'de karşılığı olmayan GİTSİS bilgisi (iç atıf, tablo çizgisi, şema
//     kaynağı) class ve param değerlerinde taşınır, reqifParser.js geri okur.
//   - Baglar: SATISFIES/VERIFIES TraceabilityLink'leri SPEC-RELATION olarak,
//     yalnizca HER IKI ucu da bu export'ta yer alan nesneler arasinda yazilir
//     (kapsam disi bir ucu olan bag, DOORS tarafinda "asili referans" olurdu).
// ============================================================================
import { REQ_TYPE, TEST_TYPE, LINK_TYPE } from './constants.js';
import { cleanRichText } from './sanitize.js';
import { tadHtml, tadTextKeys } from './tadRich.js';
import { checkWellFormed } from './xmlCheck.js';

const REQ_TYPES_ORDER = [REQ_TYPE.GENERIC];
const TEST_TYPES_ORDER = [TEST_TYPE.GENERIC];

// XML 1.0'da GECERSIZ kontrol karakterleri (\x09,\x0A,\x0D haric). Tek bir tane
// bile dosyayi iyi-bicimsiz yapar (IMX-04) — yazilmadan once ayiklanir.
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g;
const stripInvalid = (s) => String(s ?? '').replace(INVALID_XML_CHARS, '');

function escXmlAttr(s) {
  // Satir sonu/sekme sayisal varlik olarak yazilir: XML ozellik-degeri
  // normalizasyonu ham \n'yi bosluga cevirirdi (IMX-04).
  return stripInvalid(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r/g, '&#13;')
    .replace(/\n/g, '&#10;')
    .replace(/\t/g, '&#9;');
}
function escXmlText(s) {
  return stripInvalid(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const xhtmlError = (message, code) => Object.assign(new Error(message), { status: 400, code });
const imageError = () => xhtmlError('Görsel paketlenemedi.', 'REQIF_MEDIA_INVALID');

export const FONT_PX = [10, 13, 16, 18, 24, 32, 48];
const LIST_STYLE = { A: 'upper-alpha', a: 'lower-alpha', I: 'upper-roman', i: 'lower-roman' };
const LINE_STYLE = { u: 'underline', s: 'line-through', strike: 'line-through', del: 'line-through' };

// Temizlenmiş HTML'de ReqIF'in XHTML alt kümesine girmeyen etiket ve öznitelikleri çevirir.
// Buradaki class, style ve param yazımını reqifParser.js ownMarkup geri okur.
function standardTags(html, imagePaths) {
  const open = [];
  return html.replace(/<(\/?)([a-z][a-z0-9]*)([^<>]*)>/g, (_, end, tag, rest) => {
    if (end) return `</${open.pop()}>`;
    const { style, ...a } = Object.fromEntries(Array.from(rest.matchAll(/([a-z-]+)="([^"]*)"/g), (m) => [m[1], m[2]]));
    let name = tag;
    let kept = {};
    let content = '';
    const css = [];
    const cls = [];
    if (tag === 'img') {
      const id = a['data-file-id'];
      const data = !id ? a.src : imagePaths ? imagePaths.get(id) : `files/${id}.png`;
      if (!data) throw imageError();
      const type = /^data:image\/([a-z]+)|\.([a-z]+)$/i.exec(data);
      const ext = (type?.[1] || type?.[2] || '').toLowerCase();
      name = 'object';
      kept = { data, type: `image/${ext === 'jpg' ? 'jpeg' : ext}`, width: a.width, height: a.height };
      const diagram = a['data-gitsis-diagram'];
      content = (diagram ? `<param name="gitsis-diagram" value="${diagram}"/>` : '') + (a.alt || '');
      if (id && data.startsWith('data:')) cls.push(`gitsis-file-${id}`);
    } else if (tag === 'a' && !a.href) {
      name = 'span';
      for (const kind of ['item', 'doc', 'node']) {
        const id = a[`data-${kind}-id`];
        if (id) cls.push(`gitsis-${kind}-${id}`);
      }
    } else if (tag === 'a') {
      kept = { href: a.href };
    } else if (LINE_STYLE[tag]) {
      name = 'span';
      cls.push(`gitsis-${tag}`);
      css.push(`text-decoration:${LINE_STYLE[tag]}`);
    } else if (tag === 'font') {
      name = 'span';
      cls.push('gitsis-font');
      if (a.color) css.push(`color:${a.color}`);
      if (a.face) css.push(`font-family:${a.face}`);
      if (a.size) {
        const size = Number(a.size) + (/^[+-]/.test(a.size) ? 3 : 0);
        css.push(`font-size:${FONT_PX[Math.min(7, Math.max(1, size)) - 1]}px`);
      }
    } else if (tag === 'ol') {
      if (a.type) css.push(`list-style-type:${LIST_STYLE[a.type]}`);
      if (a.start) cls.push(`gitsis-start-${a.start}`);
    } else if (tag === 'table') {
      if (a['data-docx-grid']) cls.push(`gitsis-grid-${a['data-docx-grid'].replace(':', '-')}`);
    } else {
      const { 'data-docx-fill': fill, ...cell } = a;
      if (fill) css.push(`background-color:#${fill}`);
      kept = cell;
    }
    if (style) css.push(style);
    const attrs = Object.entries({ ...kept, class: cls.join(' '), style: css.join(';') })
      .map(([k, v]) => (v ? ` ${k}="${v}"` : ''))
      .join('');
    if (name === 'object') return `<object${attrs}>${content}</object>`;
    if (/^(?:br|hr|col)$/.test(tag)) return `<${tag}${attrs}/>`;
    open.push(name);
    return `<${name}${attrs}>`;
  });
}

// XHTML'in iç içe kuralı tarayıcıdan katıdır: listede yalnız madde, alıntıda yalnız blok, paragrafta
// ve yazı biçiminde yalnız satır içi öğe olur. Buna uymayan eski veya yapıştırılmış metin, görünümü
// değişmeden düzeltilir. Yoksa şema denetleyen araç dosyanın tamamını reddeder.
const BLOCK = /^(?:p|div|h[3-6]|ul|ol|table|hr|blockquote)$/;
const PART = /^(?:li|caption|colgroup|col|thead|tbody|tfoot|tr|t[dh])$/;
const INLINE = /^(?:b|i|strong|em|span|sub|sup|code|a)$/;
const TABLE_ORDER = ['caption', 'colgroup', 'col', 'thead', 'tfoot'];
const hasBlock = (kids) => kids.some((k) => BLOCK.test(k.tag));
const isBlank = (n) => !n.tag && /^[ \t\n]*$/.test(n.text);

// Bloğu saran yazı biçimi bloğun içine iner: <b><p>x</p></b> → <p><b>x</b></p>
function spread(tag, rest, kids) {
  const out = [];
  let run = null;
  for (const kid of kids) {
    if (BLOCK.test(kid.tag) || PART.test(kid.tag)) {
      run = null;
      out.push({ ...kid, kids: spread(tag, rest, kid.kids) });
    } else if (run) run.kids.push(kid);
    else if (isBlank(kid)) out.push(kid);
    else out.push((run = { tag, rest, kids: [kid] }));
  }
  return out;
}

// Açıkta kalan içerik listede önceki maddeye, alıntıda bir paragrafa girer.
function gather(list, kids) {
  const out = [];
  let box = null;
  let loose = false;
  for (const kid of kids) {
    const fits = list ? kid.tag === 'li' : BLOCK.test(kid.tag);
    if (fits) {
      box = list ? kid : null;
      loose = false;
    }
    if (fits || (!loose && isBlank(kid))) {
      out.push(kid);
      continue;
    }
    if (!box) out.push((box = { tag: list ? 'li' : 'p', rest: '', kids: [] }));
    box.kids.push(kid);
    loose = true;
  }
  return out;
}

function settle({ tag, rest, kids }) {
  const list = tag === 'ul' || tag === 'ol';
  if (!list) for (const kid of kids) if (kid.tag === 'li') kid.tag = 'div';
  if (INLINE.test(tag) && hasBlock(kids)) return spread(tag, rest, kids);
  if (/^(?:p|h[3-6])$/.test(tag) && hasBlock(kids)) return [{ tag: 'div', rest, kids }];
  if (list || tag === 'blockquote') {
    const fixed = gather(list, kids);
    return fixed.some((k) => k.tag) ? [{ tag, rest, kids: fixed }] : [];
  }
  if (tag !== 'table' || !kids.some((k) => k.tag === 'tfoot')) return [{ tag, rest, kids }];
  const rank = (k) => TABLE_ORDER.indexOf(k.tag) + 1 || TABLE_ORDER.length + 1;
  return [{ tag, rest, kids: kids.filter((k) => !isBlank(k)).sort((a, b) => rank(a) - rank(b)) }];
}

function validNesting(html) {
  const open = [{ kids: [] }];
  for (const [text, end, tag, rest] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)([^<>]*)>|[^<]+/g)) {
    if (end) {
      const nodes = settle(open.pop());
      open.at(-1).kids.push(...nodes);
    } else if (tag && !rest.endsWith('/')) open.push({ tag, rest, kids: [] });
    else open.at(-1).kids.push({ tag, text, kids: [] });
  }
  const write = (n) => n.text ?? `<${n.tag}${n.rest}>${n.kids.map(write).join('')}</${n.tag}>`;
  return settle(open[0])[0].kids.map(write).join('');
}

/**
 * Temizlenmiş HTML → iyi biçimli xhtml:div. Başarısız dönüşümü reddet.
 * `strict` ReqIF'in XHTML alt kümesine uyar ve düz metnin satır sonlarını korur (genel ReqIF
 * çıktısı). Klasik DOORS profili onu kullanmaz, çıktısı değişmez.
 */
export function toXhtml(html, imagePaths, { strict = false } = {}) {
  let x = stripInvalid(cleanRichText(html || ''));
  let root = '<xhtml:div>';
  if (strict) {
    x = x.replace(/\r\n?/g, '\n');
    if (x.includes('<')) x = validNesting(standardTags(x, imagePaths));
    if (!x.includes('<') && x.includes('\n')) {
      x = x.replace(/\n/g, '<br/>');
      root = '<xhtml:div class="gitsis-text">';
    }
  } else {
    if (imagePaths) {
      x = x.replace(/<img\b[^<>]*>/gi, (tag) =>
        tag.replace(/data-file-id="([0-9a-f-]{36})"/gi, (_, id) => {
          const name = imagePaths.get(id.toLowerCase());
          if (!name) throw imageError();
          return `src="${escXmlAttr(name)}"`;
        }),
      );
    }
    if ((String(html || '').match(/<img\b/gi) || []).length !== (x.match(/<img\b/gi) || []).length) throw imageError();
  }
  x = x.replace(/&nbsp;/g, '&#160;').replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;');
  x = x.replace(/<(br|hr|img|col)(\s[^>]*?)?\s*\/?>/gi, (_m, t, a = '') => `<${t}${a || ''}/>`);
  x = x.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?=[\s/>])/g, '<$1xhtml:$2');
  const wrapped = `${root}${x}</xhtml:div>`;
  if (checkWellFormed(`<r xmlns:xhtml="http://www.w3.org/1999/xhtml">${wrapped}</r>`).ok) return wrapped;
  throw xhtmlError('Zengin metin XHTML olarak yazılamadı. Kaynak biçimini denetleyin.', 'INVALID_FORMAT');
}

/** Test alanı: biçimli değer HTML'inden, düz değer satır sonlarıyla. */
export function fieldXhtml(value, imagePaths) {
  const html = tadHtml(value);
  if (html !== null) return toXhtml(html, imagePaths, { strict: true });
  return `<xhtml:div>${escXmlText(attrValueString(value ?? '')).replace(/\r\n?|\n/g, '<xhtml:br/>')}</xhtml:div>`;
}

function stepsXhtml(steps, imagePaths, english) {
  const label = english ? 'Expected result: ' : 'Beklenen sonuç: ';
  const items = steps.map((step) => {
    const action = fieldXhtml(step?.action, imagePaths);
    if (!step?.expected) return `<xhtml:li>${action}</xhtml:li>`;
    const expected = fieldXhtml(step.expected, imagePaths).replace(/^<xhtml:div[^>]*>/, (tag) => tag + label);
    return `<xhtml:li>${action}${expected}</xhtml:li>`;
  });
  return `<xhtml:div><xhtml:ol>${items.join('')}</xhtml:ol></xhtml:div>`;
}

const attrDef = (id, longName, lastChange, kind = 'STRING') => `
        <ATTRIBUTE-DEFINITION-${kind} IDENTIFIER="${id}" LAST-CHANGE="${lastChange}" LONG-NAME="${longName}">
          <TYPE><DATATYPE-DEFINITION-${kind}-REF>DT-${kind}</DATATYPE-DEFINITION-${kind}-REF></TYPE>
        </ATTRIBUTE-DEFINITION-${kind}>`;

const stringValue = (defId, value) => `
        <ATTRIBUTE-VALUE-STRING THE-VALUE="${escXmlAttr(value)}">
          <DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${defId}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION>
        </ATTRIBUTE-VALUE-STRING>`;

const xhtmlValue = (defId, xhtml) => `
        <ATTRIBUTE-VALUE-XHTML>
          <DEFINITION><ATTRIBUTE-DEFINITION-XHTML-REF>${defId}</ATTRIBUTE-DEFINITION-XHTML-REF></DEFINITION>
          <THE-VALUE>${xhtml}</THE-VALUE>
        </ATTRIBUTE-VALUE-XHTML>`;

function slug(label) {
  return String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Bir satirin (Requirement/TestCase) attributes JSONB torbasindaki, ozel
 * takip alanlari (reqifExternalId/reqifForeignId) DISINDAKI anahtarlarini
 * toplar — bunlar Gitsis.Attr.<anahtar> olarak export edilir. */
function collectAttrKeys(rows) {
  const keys = new Set();
  for (const r of rows) {
    for (const k of Object.keys(r.attributes || {})) {
      if (k === 'reqifExternalId' || k === 'reqifForeignId') continue;
      keys.add(k);
    }
  }
  return [...keys].sort();
}

// Round-trip alanlari (Gitsis -> Gitsis): text_id, Parca No, gizlilik, durum, ust dugum.
const GITSIS_FIXED_ATTRS = [
  ['textId', 'Gitsis.TextId'],
  ['partNo', 'Gitsis.PartNo'],
  ['clearance', 'Gitsis.Clearance'],
  ['status', 'Gitsis.Status'],
  ['parentId', 'Gitsis.ParentId'],
  ['sourceForeignId', 'Gitsis.SourceForeignId'],
];
// Adim 10 (5b kalani): yasam dongusu kullanan projede ogenin ETKIN durum anahtari
// (satirda `workflowStateKey`). Kullanmayan projede eklenmez (cikti bugunku gibi).
const WORKFLOW_STATE_ATTR = ['workflowState', 'Gitsis.WorkflowState'];

// Yalnız test tiplerinde. Salt bilgidir, geri alımda adım tablosu kurulmaz.
const TEST_XHTML_ATTRS = [
  ['preconditions', 'Gitsis.Test.Preconditions'],
  ['steps', 'Gitsis.Test.Steps'],
];

/** `rich`: bu tipte XHTML yazılacak öznitelik anahtarları. */
function buildSpecObjectType(typeName, attrKeys, lastChange, { fixedAttrs, rich = new Set(), isTest = false }) {
  const ts = slug(typeName);
  const testAttrs = isTest ? TEST_XHTML_ATTRS : [];
  const ids = {
    type: `TYPE-${ts}`,
    name: `AD-${ts}-NAME`,
    text: `AD-${ts}-TEXT`,
    foreignId: `AD-${ts}-FOREIGNID`,
    field: `AD-${ts}-FIELD`,
    author: `AD-${ts}-AUTHOR`,
    textId: `AD-${ts}-TEXTID`,
    partNo: `AD-${ts}-PARTNO`,
    clearance: `AD-${ts}-CLEARANCE`,
    status: `AD-${ts}-STATUS`,
    parentId: `AD-${ts}-PARENTID`,
    sourceForeignId: `AD-${ts}-SOURCEFOREIGNID`,
    workflowState: `AD-${ts}-WORKFLOWSTATE`,
    ...Object.fromEntries(testAttrs.map(([key]) => [key, `AD-${ts}-${key.toUpperCase()}`])),
    attr: Object.fromEntries(attrKeys.map((k, i) => [k, `AD-${ts}-ATTR-${i + 1}-${slug(k)}`])),
  };
  const defs = [
    attrDef(ids.name, 'ReqIF.Name', lastChange),
    attrDef(ids.text, 'ReqIF.Text', lastChange, 'XHTML'),
    attrDef(ids.foreignId, 'ReqIF.ForeignID', lastChange),
    attrDef(ids.field, 'Gitsis.Field', lastChange),
    attrDef(ids.author, 'Gitsis.Author', lastChange),
    ...fixedAttrs.map(([key, longName]) => attrDef(ids[key], longName, lastChange)),
    ...testAttrs.map(([key, longName]) => attrDef(ids[key], longName, lastChange, 'XHTML')),
    ...attrKeys.map((k) =>
      attrDef(ids.attr[k], `Gitsis.Attr.${escXmlAttr(k)}`, lastChange, rich.has(k) ? 'XHTML' : 'STRING'),
    ),
  ];

  const xml = `
    <SPEC-OBJECT-TYPE IDENTIFIER="${ids.type}" LAST-CHANGE="${lastChange}" LONG-NAME="${escXmlAttr(typeName)}">
      <SPEC-ATTRIBUTES>${defs.join('')}
      </SPEC-ATTRIBUTES>
    </SPEC-OBJECT-TYPE>`;

  return { ids, rich, xml };
}

// LAST-CHANGE (xs:dateTime): kaydin son degisim zamani; yoksa export zamani.
function lastChangeOf(row, fallback = new Date()) {
  const d = row.updatedAt || row.createdAt;
  const t = d ? new Date(d) : null;
  return (t && !Number.isNaN(t.getTime()) ? t : fallback).toISOString();
}

function buildSpecObject(row, { ids, rich }, idOf, parentIdentifier, fallbackTime, options) {
  const { fixedAttrs, imagePaths, english } = options;
  const identifier = row.attributes?.reqifExternalId || idOf(row);
  const foreignId = idOf(row);
  const attrs = row.attributes || {};

  let valuesXml =
    stringValue(ids.name, row.title || '') +
    xhtmlValue(ids.text, toXhtml(row.description, imagePaths, { strict: true })) +
    stringValue(ids.foreignId, foreignId);
  if (row.field) valuesXml += stringValue(ids.field, row.field);
  if (row.author) valuesXml += stringValue(ids.author, row.author);
  const fixed = {
    textId: row.text_id,
    partNo: row.partNo,
    clearance: row.clearanceLevel,
    status: row.status,
    parentId: parentIdentifier,
    sourceForeignId: attrs.reqifForeignId && attrs.reqifForeignId !== foreignId ? attrs.reqifForeignId : null,
    workflowState: row.workflowStateKey,
  };
  for (const [key] of fixedAttrs) {
    const v = fixed[key];
    if (v == null || v === '') continue;
    valuesXml += stringValue(ids[key], String(v));
  }
  if (ids.preconditions && row.preconditions)
    valuesXml += xhtmlValue(ids.preconditions, fieldXhtml(row.preconditions, imagePaths));
  if (ids.steps && Array.isArray(row.steps) && row.steps.length)
    valuesXml += xhtmlValue(ids.steps, stepsXhtml(row.steps, imagePaths, english));
  for (const [k, defId] of Object.entries(ids.attr)) {
    const v = attrs[k];
    if (v == null || v === '') continue;
    valuesXml += rich.has(k) ? xhtmlValue(defId, fieldXhtml(v, imagePaths)) : stringValue(defId, attrValueString(v));
  }

  return `
    <SPEC-OBJECT IDENTIFIER="${escXmlAttr(identifier)}" LAST-CHANGE="${lastChangeOf(row, fallbackTime)}" LONG-NAME="${escXmlAttr(row.title || row.text_id)}">
      <VALUES>${valuesXml}
      </VALUES>
      <TYPE><SPEC-OBJECT-TYPE-REF>${ids.type}</SPEC-OBJECT-TYPE-REF></TYPE>
    </SPEC-OBJECT>`;
}

// Bir attribute degerini STRING olarak yazar: dizi/nesne (coklu secim vb.) JSON olarak
// yazilir ("a,b" belirsizdir), geri kalani String().
function attrValueString(v) {
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

// Tek bir SPEC-OBJECT dizesi uretmek icin kullanilan satir basina toplu yazim boyutu.
const BATCH = 200;

/** Bilinen siradaki tipler + (bozuk/ozel) bilinmeyen tipler: bilinmeyen tip ihracati cokertmez (DOM-06). */
function presentTypes(order, rows) {
  const present = new Set(rows.map((r) => r.type));
  const known = order.filter((t) => present.has(t));
  const extra = [...present].filter((t) => t != null && !order.includes(t)).sort();
  return [...known, ...extra];
}

function* hierarchyChunks(rows, identifierOf, lc) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const childrenOf = new Map();
  const roots = [];
  for (const r of rows) {
    const parentInSameLayer = r.parentId && r.parentId !== r.id && byId.has(r.parentId) ? r.parentId : null;
    if (parentInSameLayer) {
      if (!childrenOf.has(parentInSameLayer)) childrenOf.set(parentInSameLayer, []);
      childrenOf.get(parentInSameLayer).push(r);
    } else {
      roots.push(r);
    }
  }
  // Dongusel parentId: koklerden ulasilamayan dugumler hiyerarsiden SESSIZCE dusmesin —
  // dongu bir yerden kirilip kok olarak yazilir.
  const reached = new Set();
  const mark = (r) => {
    const todo = [r];
    while (todo.length) {
      const cur = todo.pop();
      if (reached.has(cur.id)) continue;
      reached.add(cur.id);
      for (const k of childrenOf.get(cur.id) || []) todo.push(k);
    }
  };
  for (const r of roots) mark(r);
  for (const r of rows) {
    if (reached.has(r.id)) continue;
    roots.push(r);
    mark(r);
  }
  const emitted = new Set();
  // Yinelemesiz (acik yigin): cok derin agaclar (IMX-05 artigi) yigin tasmasi yapmaz.
  function node(root) {
    const open = (r) => {
      emitted.add(r.id);
      return `
      <SPEC-HIERARCHY IDENTIFIER="GITSIS-NODE-${escXmlAttr(r.id)}" LAST-CHANGE="${lc}">
        <OBJECT><SPEC-OBJECT-REF>${escXmlAttr(identifierOf(r))}</SPEC-OBJECT-REF></OBJECT>`;
    };
    const out = [open(root)];
    const stack = [{ kids: (childrenOf.get(root.id) || []).slice(), i: 0, opened: false }];
    while (stack.length) {
      const f = stack[stack.length - 1];
      while (f.i < f.kids.length && emitted.has(f.kids[f.i].id)) f.i++;
      if (f.i < f.kids.length) {
        if (!f.opened) {
          out.push('\n        <CHILDREN>');
          f.opened = true;
        }
        const k = f.kids[f.i++];
        out.push(open(k));
        stack.push({ kids: (childrenOf.get(k.id) || []).slice(), i: 0, opened: false });
      } else {
        if (f.opened) out.push('\n        </CHILDREN>');
        out.push('\n      </SPEC-HIERARCHY>');
        stack.pop();
      }
    }
    return out.join('');
  }
  for (const r of roots) {
    if (!emitted.has(r.id)) yield node(r);
  }
}

/**
 * ReqIF 1.0 XML belgesini PARCA PARCA (string) uretir. `buildReqIF` bu parcalarin
 * birlestirilmis halidir; cikti BAYT BAYT aynidir. Tek devasa dizge yerine kucuk
 * parcalar akitilarak (HTTP yanit / ZIP girisi) bellek ve olay dongusu tavani
 * kalkar (PERF-08/09).
 * @param {{ projectName?: string, requirements?: object[], testCases?: object[], links?: object[] }} args
 * @param {{ now?: Date, imagePaths?: Map<string, string>, english?: boolean }} [opts] `now` sabit
 *   zaman (test), `imagePaths` kitaplık görselinin dosyadaki yolu (yoksa files/<kimlik>.png),
 *   `english` adımlardaki "Beklenen sonuç" yazısının dili
 */
export function* reqifChunks({ projectName, requirements = [], testCases = [], links = [] }, opts = {}) {
  const fixedAttrs = opts.withWorkflowState ? [...GITSIS_FIXED_ATTRS, WORKFLOW_STATE_ATTR] : GITSIS_FIXED_ATTRS;
  const nowDate = opts.now instanceof Date ? opts.now : new Date();
  const now = nowDate.toISOString();
  const lc = now; // sabit-yapi ogeleri (tip/iliski tipi/spesifikasyon) icin LAST-CHANGE
  const headerId = `GITSIS-EXPORT-${nowDate.getTime()}`;

  const reqIdOf = (r) => `GITSIS-REQ-${r.id}`;
  const testIdOf = (t) => `GITSIS-TEST-${t.id}`;

  // Bu export'ta FIILEN kullanilan tipler (yalnizca dolu olanlar icin
  // SPEC-OBJECT-TYPE uretilir — bos bir katman gereksiz karmasiklik katar).
  const presentReqTypes = presentTypes(REQ_TYPES_ORDER, requirements);
  const presentTestTypes = presentTypes(TEST_TYPES_ORDER, testCases);
  const types = [...presentReqTypes, ...presentTestTypes];
  const conflict = () =>
    Object.assign(new Error('ReqIF kimlikleri çakışıyor. Kaynak eşlemelerini denetleyin.'), {
      status: 409,
      code: 'REQIF_IDENTITY_CONFLICT',
    });
  if (new Set(types.map(slug)).size !== types.length) throw conflict();

  const reqAttrKeys = collectAttrKeys(requirements);
  const testAttrKeys = collectAttrKeys(testCases);

  const typeDefs = new Map(); // typeName -> { ids, xml }
  for (const t of presentReqTypes) typeDefs.set(t, buildSpecObjectType(t, reqAttrKeys, lc, { fixedAttrs }));
  for (const t of presentTestTypes) {
    const rows = testCases.filter((r) => r.type === t);
    const rich = new Set(tadTextKeys.filter((k) => rows.some((r) => tadHtml(r.attributes?.[k]) !== null)));
    typeDefs.set(t, buildSpecObjectType(t, testAttrKeys, lc, { fixedAttrs, rich, isTest: true }));
  }

  const reqIdentifier = new Map(requirements.map((r) => [r.id, r.attributes?.reqifExternalId || reqIdOf(r)]));
  const testIdentifier = new Map(testCases.map((t) => [t.id, t.attributes?.reqifExternalId || testIdOf(t)]));
  let claimIdentifier;
  if (opts.strictIdentifiers) {
    if (reqIdentifier.size !== requirements.length || testIdentifier.size !== testCases.length) throw conflict();
    const ids = new Set();
    const claim = (id) => {
      // XML'e yazarken değişecek bir kimlik, başka bir nesnenin kimliğine dönüşebilir.
      if (
        typeof id !== 'string' ||
        !id ||
        id.length > 512 ||
        id.trim() !== id ||
        stripInvalid(id) !== id ||
        ids.has(id)
      )
        throw conflict();
      ids.add(id);
    };
    for (const id of [headerId, 'ST-GITSIS', 'DT-STRING', 'DT-XHTML', ...types.map((t) => `SPEC-${slug(t)}`)])
      claim(id);
    for (const {
      ids: { attr, ...fixed },
    } of typeDefs.values()) {
      for (const id of [...Object.values(fixed), ...Object.values(attr)]) claim(id);
    }
    for (const [id, external] of [...reqIdentifier, ...testIdentifier]) {
      claim(external);
      claim(`GITSIS-NODE-${id}`);
    }
    for (const link of links) claim(`GITSIS-LINK-${link.id}`);
    claimIdentifier = claim;
  }

  // MAX-LENGTH beyani gercek en uzun degeri karsilamali (IMX-04: 32000 < 40000).
  let maxLength = 32000;
  for (const r of [...requirements, ...testCases]) {
    maxLength = Math.max(maxLength, String(r.title || '').length);
    const { rich } = typeDefs.get(r.type);
    for (const [k, v] of Object.entries(r.attributes || {}))
      if (!rich.has(k)) maxLength = Math.max(maxLength, attrValueString(v).length);
  }

  // --- SPEC-RELATIONS: sadece HER IKI ucu da bu export'ta bulunan bag ------
  // Iliski satiri, KULLANILAN iliski tipleri SPEC-TYPES'ta (SPEC-RELATIONS'tan ONCE) yazildigi
  // icin once hafif bir gecisle cozulur, XML dizgisi sonra uretilir.
  const resolvedLinks = [];
  const relTypeUsed = new Map();
  for (const l of links) {
    let sourceId, targetId, typeName, typeRef;
    if (l.type === LINK_TYPE.SATISFIES) {
      sourceId = reqIdentifier.get(l.fromId);
      targetId = reqIdentifier.get(l.toId);
      typeName = 'Satisfies';
      typeRef = 'TYPE-SATISFIES';
    } else if (l.type === LINK_TYPE.VERIFIES) {
      sourceId = reqIdentifier.get(l.fromId);
      targetId = testIdentifier.get(l.toId);
      typeName = 'Verifies';
      typeRef = 'TYPE-VERIFIES';
    } else if (l.type !== LINK_TYPE.ASSIGNED_TO) {
      // 1b: projenin ozel bag tipi (refines, allocated-to ...): anahtariyla yazilir;
      // Gitsis'e geri alinirken ayni anahtarli bag tipine eslenir.
      sourceId = reqIdentifier.get(l.fromId) || testIdentifier.get(l.fromId);
      targetId = reqIdentifier.get(l.toId) || testIdentifier.get(l.toId);
      typeName = l.type;
      typeRef = `TYPE-REL-${slug(l.type)}`;
    } else {
      continue; // Assigned To (Glossary) bu export kapsaminda degil.
    }
    if (!sourceId || !targetId) continue; // bir ucu bu export'ta yok — asili referans birakma.
    if (relTypeUsed.has(typeRef) && relTypeUsed.get(typeRef) !== typeName) throw conflict();
    if (!relTypeUsed.has(typeRef)) claimIdentifier?.(typeRef);
    relTypeUsed.set(typeRef, typeName);
    resolvedLinks.push({ id: l.id, sourceId, targetId, typeRef });
  }
  const relationXml = (l) => `
    <SPEC-RELATION IDENTIFIER="GITSIS-LINK-${escXmlAttr(l.id)}" LAST-CHANGE="${lc}">
      <TYPE><SPEC-RELATION-TYPE-REF>${l.typeRef}</SPEC-RELATION-TYPE-REF></TYPE>
      <SOURCE><SPEC-OBJECT-REF>${escXmlAttr(l.sourceId)}</SPEC-OBJECT-REF></SOURCE>
      <TARGET><SPEC-OBJECT-REF>${escXmlAttr(l.targetId)}</SPEC-OBJECT-REF></TARGET>
    </SPEC-RELATION>`;

  const relationTypesXml = [...relTypeUsed]
    .map(([ref, name]) => {
      return `
    <SPEC-RELATION-TYPE IDENTIFIER="${ref}" LAST-CHANGE="${lc}" LONG-NAME="${escXmlAttr(name)}"/>`;
    })
    .join('');

  const specObjectTypesXml = [...typeDefs.values()].map((d) => d.xml).join('');

  // --- Ust bilgi + tipler ---------------------------------------------------
  yield `<?xml version="1.0" encoding="UTF-8"?>
<REQ-IF xmlns="http://www.omg.org/spec/ReqIF/20110401/reqif.xsd" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <THE-HEADER>
    <REQ-IF-HEADER IDENTIFIER="${headerId}">
      <COMMENT>Gitsis DO-178C Requirements Management araci tarafindan export edildi.</COMMENT>
      <CREATION-TIME>${now}</CREATION-TIME>
      <REQ-IF-TOOL-ID>Gitsis</REQ-IF-TOOL-ID>
      <REQ-IF-VERSION>1.0</REQ-IF-VERSION>
      <SOURCE-TOOL-ID>Gitsis</SOURCE-TOOL-ID>
      <TITLE>${escXmlText(projectName || 'Gitsis Project')}</TITLE>
    </REQ-IF-HEADER>
  </THE-HEADER>
  <CORE-CONTENT>
    <REQ-IF-CONTENT>
      <DATATYPES>
        <DATATYPE-DEFINITION-STRING IDENTIFIER="DT-STRING" LAST-CHANGE="${lc}" LONG-NAME="String" MAX-LENGTH="${maxLength}"/>
        <DATATYPE-DEFINITION-XHTML IDENTIFIER="DT-XHTML" LAST-CHANGE="${lc}" LONG-NAME="XHTML"/>
      </DATATYPES>
      <SPEC-TYPES>${specObjectTypesXml}${relationTypesXml}
        <SPECIFICATION-TYPE IDENTIFIER="ST-GITSIS" LAST-CHANGE="${lc}" LONG-NAME="Gitsis Specification"/>
      </SPEC-TYPES>
      <SPEC-OBJECTS>`;

  // --- SPEC-OBJECTS: BATCH'lik gruplar halinde ------------------------------
  const write = { fixedAttrs, imagePaths: opts.imagePaths, english: opts.english };
  const objectIter = function* () {
    for (const r of requirements) {
      const parent = r.parentId ? reqIdentifier.get(r.parentId) : null;
      yield buildSpecObject(r, typeDefs.get(r.type), reqIdOf, parent, nowDate, write);
    }
    for (const t of testCases) yield buildSpecObject(t, typeDefs.get(t.type), testIdOf, undefined, nowDate, write);
  };
  yield* batched(objectIter());

  yield `
      </SPEC-OBJECTS>
      <SPEC-RELATIONS>`;
  yield* batched(resolvedLinks.map(relationXml));
  yield `
      </SPEC-RELATIONS>
      <SPECIFICATIONS>`;

  // --- SPECIFICATIONS: bir katman (layer) basina bir modul, PBS parentId
  // ile AYNI-katman ic ice yerlesimi (nesting) korunur; farkli-katman ebeveyni
  // olan (veya ebeveyni yok) kokler o katmanin modulunun ust seviyesindedir.
  for (const t of presentReqTypes) {
    const rows = requirements.filter((r) => r.type === t);
    const identifierOf = (r) => r.attributes?.reqifExternalId || reqIdOf(r);
    yield `
    <SPECIFICATION IDENTIFIER="SPEC-${slug(t)}" LAST-CHANGE="${lc}" LONG-NAME="${escXmlAttr(t)}">
      <TYPE><SPECIFICATION-TYPE-REF>ST-GITSIS</SPECIFICATION-TYPE-REF></TYPE>
      <CHILDREN>`;
    yield* batched(hierarchyChunks(rows, identifierOf, lc));
    yield `
      </CHILDREN>
    </SPECIFICATION>`;
  }
  for (const t of presentTestTypes) {
    const rows = testCases.filter((r) => r.type === t);
    const identifierOf = (r) => r.attributes?.reqifExternalId || testIdOf(r);
    yield `
    <SPECIFICATION IDENTIFIER="SPEC-${slug(t)}" LAST-CHANGE="${lc}" LONG-NAME="${escXmlAttr(t)}">
      <TYPE><SPECIFICATION-TYPE-REF>ST-GITSIS</SPECIFICATION-TYPE-REF></TYPE>
      <CHILDREN>`;
    yield* batched(
      rows.map(
        (r) => `
      <SPEC-HIERARCHY IDENTIFIER="GITSIS-NODE-${escXmlAttr(r.id)}" LAST-CHANGE="${lc}">
        <OBJECT><SPEC-OBJECT-REF>${escXmlAttr(identifierOf(r))}</SPEC-OBJECT-REF></OBJECT>
      </SPEC-HIERARCHY>`,
      ),
    );
    yield `
      </CHILDREN>
    </SPECIFICATION>`;
  }

  yield `
      </SPECIFICATIONS>
    </REQ-IF-CONTENT>
  </CORE-CONTENT>
</REQ-IF>
`;
}

/** Bir string iteratorunu BATCH'lik birlesik parcalara cevirir. */
function* batched(iterable) {
  let buf = [];
  for (const piece of iterable) {
    buf.push(piece);
    if (buf.length >= BATCH) {
      yield buf.join('');
      buf = [];
    }
  }
  if (buf.length) yield buf.join('');
}

/**
 * Async (akis) varyant: parcalari uretirken her parcadan sonra olay dongusune
 * nefes aldirir (setImmediate), boylece buyuk exportlar /api/health'i bloke etmez.
 * `for await (const part of buildReqIFChunks(args)) await write(part);`
 * Ciktilarin birlestirilmesi `buildReqIF` ile BAYT BAYT aynidir.
 */
export async function* buildReqIFChunks(args, opts = {}) {
  for (const part of reqifChunks(args, opts)) {
    yield part;
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/**
 * Requirement/TestCase satirlarindan tam bir ReqIF 1.0 XML belgesi uretir
 * (`reqifChunks`un birlestirilmis hali; kucuk veri/test icin).
 * @param {{ projectName: string, requirements: object[], testCases: object[], links: object[] }} args
 * @param {{ now?: Date }} [opts]
 * @returns {string} XML metni
 */
export function buildReqIF(args, opts = {}) {
  return [...reqifChunks(args, opts)].join('');
}
