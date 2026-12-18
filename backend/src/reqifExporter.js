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
//   - Icerik: baslik ReqIF.Name ve aciklama ReqIF.Text, IKISI DE STRING
//     (ATTRIBUTE-VALUE-STRING/THE-VALUE XML ATTRIBUTE'u) olarak yazilir —
//     description'in HTML'i (kalin/italik gibi ic ice bicimlendirme dahil)
//     KAYIPSIZ, oldugu gibi kacislanmis (escaped) metin olarak gomulur.
//     BILINCLI TERCIH: standart ReqIF'te ReqIF.Text genelde XHTML (govde
//     ic ice XML elemanlari) tipindedir, ama fast-xml-parser (reqifParser.js)
//     preserveOrder OLMADAN metin+eleman KARISIK icerigin (orn. "<p>metin
//     <b>kalin</b> metin</p>") SIRASINI/ICERIGINI KORUYAMAZ — bu, kelimelerin
//     sessizce kaybolmasina yol acardi. STRING tipi bu belirsizligi TAMAMEN
//     ortadan kaldirir (XML ATTRIBUTE degeri asla "karisik icerik" olamaz),
//     Gitsis<->Gitsis dongusunu bicim de dahil KAYIPSIZ kapatir. Tek bedeli:
//     DOORS bu alani zengin metin olarak DEGIL, ham HTML etiketleriyle duz
//     metin olarak gosterir — veri kaybina kiyasla kabul edilebilir bir
//     bicimlendirme odunudur. Alan/Yazar/oznitelik torbasi (priority,
//     dal_level, projeye ozel alanlar) Gitsis.Field / Gitsis.Author /
//     Gitsis.Attr.<anahtar> adiyla ayri STRING oznitelikleri olarak yazilir.
//   - Baglar: SATISFIES/VERIFIES TraceabilityLink'leri SPEC-RELATION olarak,
//     yalnizca HER IKI ucu da bu export'ta yer alan nesneler arasinda yazilir
//     (kapsam disi bir ucu olan bag, DOORS tarafinda "asili referans" olurdu).
// ============================================================================
import { REQ_TYPE, TEST_TYPE, LINK_TYPE } from './constants.js';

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

function buildSpecObjectType(typeName, attrKeys, lastChange, fixedAttrs = GITSIS_FIXED_ATTRS) {
  const ts = slug(typeName);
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
    attr: Object.fromEntries(attrKeys.map((k, i) => [k, `AD-${ts}-ATTR-${i + 1}-${slug(k)}`])),
  };
  const attrDefsXml = attrKeys
    .map(
      (k) => `
        <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="${ids.attr[k]}" LAST-CHANGE="${lastChange}" LONG-NAME="Gitsis.Attr.${escXmlAttr(k)}">
          <TYPE><DATATYPE-DEFINITION-STRING-REF>DT-STRING</DATATYPE-DEFINITION-STRING-REF></TYPE>
        </ATTRIBUTE-DEFINITION-STRING>`,
    )
    .join('');

  const xml = `
    <SPEC-OBJECT-TYPE IDENTIFIER="${ids.type}" LAST-CHANGE="${lastChange}" LONG-NAME="${escXmlAttr(typeName)}">
      <SPEC-ATTRIBUTES>
        <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="${ids.name}" LAST-CHANGE="${lastChange}" LONG-NAME="ReqIF.Name">
          <TYPE><DATATYPE-DEFINITION-STRING-REF>DT-STRING</DATATYPE-DEFINITION-STRING-REF></TYPE>
        </ATTRIBUTE-DEFINITION-STRING>
        <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="${ids.text}" LAST-CHANGE="${lastChange}" LONG-NAME="ReqIF.Text">
          <TYPE><DATATYPE-DEFINITION-STRING-REF>DT-STRING</DATATYPE-DEFINITION-STRING-REF></TYPE>
        </ATTRIBUTE-DEFINITION-STRING>
        <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="${ids.foreignId}" LAST-CHANGE="${lastChange}" LONG-NAME="ReqIF.ForeignID">
          <TYPE><DATATYPE-DEFINITION-STRING-REF>DT-STRING</DATATYPE-DEFINITION-STRING-REF></TYPE>
        </ATTRIBUTE-DEFINITION-STRING>
        <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="${ids.field}" LAST-CHANGE="${lastChange}" LONG-NAME="Gitsis.Field">
          <TYPE><DATATYPE-DEFINITION-STRING-REF>DT-STRING</DATATYPE-DEFINITION-STRING-REF></TYPE>
        </ATTRIBUTE-DEFINITION-STRING>
        <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="${ids.author}" LAST-CHANGE="${lastChange}" LONG-NAME="Gitsis.Author">
          <TYPE><DATATYPE-DEFINITION-STRING-REF>DT-STRING</DATATYPE-DEFINITION-STRING-REF></TYPE>
        </ATTRIBUTE-DEFINITION-STRING>${fixedAttrs
          .map(
            ([key, longName]) => `
        <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="${ids[key]}" LAST-CHANGE="${lastChange}" LONG-NAME="${longName}">
          <TYPE><DATATYPE-DEFINITION-STRING-REF>DT-STRING</DATATYPE-DEFINITION-STRING-REF></TYPE>
        </ATTRIBUTE-DEFINITION-STRING>`,
          )
          .join('')}${attrDefsXml}
      </SPEC-ATTRIBUTES>
    </SPEC-OBJECT-TYPE>`;

  return { ids, xml };
}

// LAST-CHANGE (xs:dateTime): kaydin son degisim zamani; yoksa export zamani.
function lastChangeOf(row, fallback = new Date()) {
  const d = row.updatedAt || row.createdAt;
  const t = d ? new Date(d) : null;
  return (t && !Number.isNaN(t.getTime()) ? t : fallback).toISOString();
}

function buildSpecObject(row, ids, idOf, parentIdentifier, fallbackTime, fixedAttrs = GITSIS_FIXED_ATTRS) {
  const identifier = row.attributes?.reqifExternalId || idOf(row);
  const foreignId = idOf(row);
  const attrs = row.attributes || {};

  let valuesXml = `
        <ATTRIBUTE-VALUE-STRING THE-VALUE="${escXmlAttr(row.title || '')}">
          <DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${ids.name}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION>
        </ATTRIBUTE-VALUE-STRING>
        <ATTRIBUTE-VALUE-STRING THE-VALUE="${escXmlAttr(row.description || '')}">
          <DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${ids.text}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION>
        </ATTRIBUTE-VALUE-STRING>
        <ATTRIBUTE-VALUE-STRING THE-VALUE="${escXmlAttr(foreignId)}">
          <DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${ids.foreignId}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION>
        </ATTRIBUTE-VALUE-STRING>`;

  if (row.field) {
    valuesXml += `
        <ATTRIBUTE-VALUE-STRING THE-VALUE="${escXmlAttr(row.field)}">
          <DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${ids.field}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION>
        </ATTRIBUTE-VALUE-STRING>`;
  }
  if (row.author) {
    valuesXml += `
        <ATTRIBUTE-VALUE-STRING THE-VALUE="${escXmlAttr(row.author)}">
          <DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${ids.author}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION>
        </ATTRIBUTE-VALUE-STRING>`;
  }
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
    valuesXml += `
        <ATTRIBUTE-VALUE-STRING THE-VALUE="${escXmlAttr(String(v))}">
          <DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${ids[key]}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION>
        </ATTRIBUTE-VALUE-STRING>`;
  }
  for (const [k, defId] of Object.entries(ids.attr)) {
    const v = attrs[k];
    if (v == null || v === '') continue;
    valuesXml += `
        <ATTRIBUTE-VALUE-STRING THE-VALUE="${escXmlAttr(attrValueString(v))}">
          <DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${defId}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION>
        </ATTRIBUTE-VALUE-STRING>`;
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
 * @param {{ now?: Date }} [opts] test/yeniden uretilebilirlik icin sabit zaman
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
  for (const t of presentReqTypes) typeDefs.set(t, buildSpecObjectType(t, reqAttrKeys, lc, fixedAttrs));
  for (const t of presentTestTypes) typeDefs.set(t, buildSpecObjectType(t, testAttrKeys, lc, fixedAttrs));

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
    for (const id of [headerId, 'ST-GITSIS', 'DT-STRING', ...types.map((t) => `SPEC-${slug(t)}`)]) claim(id);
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
    maxLength = Math.max(maxLength, String(r.title || '').length, String(r.description || '').length);
    for (const v of Object.values(r.attributes || {})) maxLength = Math.max(maxLength, attrValueString(v).length);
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
<REQ-IF xmlns="http://www.omg.org/spec/ReqIF/20110401/reqif.xsd" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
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
      </DATATYPES>
      <SPEC-TYPES>${specObjectTypesXml}${relationTypesXml}
        <SPECIFICATION-TYPE IDENTIFIER="ST-GITSIS" LAST-CHANGE="${lc}" LONG-NAME="Gitsis Specification"/>
      </SPEC-TYPES>
      <SPEC-OBJECTS>`;

  // --- SPEC-OBJECTS: BATCH'lik gruplar halinde ------------------------------
  const objectIter = function* () {
    for (const r of requirements) {
      yield buildSpecObject(
        r,
        typeDefs.get(r.type).ids,
        reqIdOf,
        r.parentId ? reqIdentifier.get(r.parentId) : null,
        nowDate,
        fixedAttrs,
      );
    }
    for (const t of testCases)
      yield buildSpecObject(t, typeDefs.get(t.type).ids, testIdOf, undefined, nowDate, fixedAttrs);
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
