// ============================================================================
//  matrixColumns.js — V6 "Bağ matrisi": sütun kataloğu (saf, veritabanı yok).
//
//  Her sütun: anahtar -> { group, labelTr, labelEn, rows, multi, joinWith?, editable,
//  value(row, ctx), contributes(row, ctx) -> öğe kimlikleri }. Bilinmeyen anahtar
//  reddedilir (400 MATRIX_BAD_COLUMN, viewExport.resolveColumns ile aynı beyaz liste
//  kuralı); satır biçimine uymayan sütun 400 MATRIX_COLUMN_ROWS.
//
//  Hücre değerleri GÖSTERİM değeridir (ctx.lang): metin, metin dizisi (çok değerli
//  sütun; yazıcı `joinWith` ya da satır sonu ile birleştirir), sayı ya da mantıksal
//  (eksik işaretleri; yazıcı true -> "X"). Değerler yalnız grafikteki (g) satırlardan
//  üretilir: g, SQL gizlilik + çöp kutusu + okuma izni süzgecinden geçmiş satırları
//  taşır; gizli uç hiç görünmez (kimlik, sayı ya da yer tutucu yok).
//
//  Satır modeli linkMatrix.js'dedir (`mode: 'item' | 'chain'`).
// ============================================================================
import { bad, plainText, methodKeyOfTest, plannedMethodsLabel, PLANNED_METHODS } from './chainCommon.js';
import { expectsTest } from './plannedMethods.js';
import { byTextId } from './chainGraph.js';
import { enumLabel, itemTypeLabel } from './reportLabels.js';
import { xlsxPriorityLabel } from './xlsxPriority.js';
import { tadVisibleText } from './tadRich.js';
import { COMPLIANCE_LABELS } from './compliance.js';
import { canBeRoot, parentDocuments } from './requirementParents.js';

export { canBeRoot };

export const MAX_COLUMNS = 120;
export const MAX_DEPTH = 50;
const ROWS_BOTH = Object.freeze(['item', 'chain']);
const ROWS_ITEM = Object.freeze(['item']);
const ROWS_CHAIN = Object.freeze(['chain']);
const DOC_TEXT_MAX = 8000;

const CLEARANCE_LABELS = {
  tr: ['Tasnif Dışı', 'Hizmete Özel', 'Gizli', 'Çok Gizli', 'Çok Gizli'],
  en: ['Unclassified', 'Restricted', 'Confidential', 'Secret', 'Secret'],
};
const DIR_LABELS = {
  down: { tr: 'aşağı', en: 'down' },
  up: { tr: 'yukarı', en: 'up' },
  side: { tr: 'yan', en: 'side' },
};
const LINK_PART_LABELS = {
  id: { tr: '', en: '' },
  text: { tr: ' — metin', en: ' — text' },
  document: { tr: ' — doküman', en: ' — document' },
};

/** Sütun aileleri (sütun seçicideki gruplar). `compliance` ailesi okuma kuralına tabidir (3.8). */
export const COLUMN_GROUPS = Object.freeze([
  { key: 'item', labelTr: 'Madde', labelEn: 'Item' },
  { key: 'parent', labelTr: 'Üst madde', labelEn: 'Parent item' },
  { key: 'child', labelTr: 'Alt madde', labelEn: 'Child item' },
  { key: 'links', labelTr: 'Diğer bağlantılar', labelEn: 'Other links' },
  { key: 'test', labelTr: 'Test ve sonuç', labelEn: 'Test and result' },
  { key: 'compliance', labelTr: 'Uyum', labelEn: 'Compliance' },
  { key: 'gap', labelTr: 'Eksikler', labelEn: 'Gaps' },
]);

// ---------------------------------------------------------------------------
//  Yardımcılar (saf)
// ---------------------------------------------------------------------------
const en = (ctx) => ctx?.lang === 'en';
const L = (ctx) => (en(ctx) ? 'en' : 'tr');
const display = (ctx) => ctx?.display || {};
const methodCodes = (ctx) => display(ctx).method !== 'names';
const mLabel = (k, ctx) => (k ? plannedMethodsLabel(k, L(ctx), { codes: methodCodes(ctx) }) || String(k) : '');
const uniq = (ids) => [...new Set(ids)];

/** Öğe (gereksinim ya da test) grafikten; yoksa null. */
export const itemOf = (g, id) => g.reqById.get(id) || g.testById.get(id) || null;

/** Bir satırın çapası (madde) — öğe modunda öğe, zincir modunda müşteri maddesi. */
const anchorId = (row) => row.itemId;

function cached(ctx, key, fn) {
  if (!ctx) return fn();
  if (!ctx.cache) ctx.cache = new Map();
  if (!ctx.cache.has(key)) ctx.cache.set(key, fn());
  return ctx.cache.get(key);
}

/** Belgenin "bölüm numarası -> başlık metni" eşlemesi (g.outlines; heading düğümleri). */
function headingTitles(g, documentId, ctx) {
  return cached(ctx, `h:${documentId}`, () => {
    const map = new Map();
    for (const n of g.outlines?.get(documentId) || [])
      if (n.kind === 'heading' && n.number) map.set(n.number, n.heading || '');
    return map;
  });
}

/** Bölüm sütununda metni yazılan başlığın derecesi (çıktı damgası için); başlık yazılmıyorsa 0. */
export function printedHeadingLevel(row, columns, ctx) {
  if (row.mode === 'chain' || display(ctx).section !== 'numberAndHeading') return 0;
  if (!columns.some((c) => c.key === 'item.section')) return 0;
  const p = ctx.g.placement.get(row.itemId);
  if (!p?.sectionNumber) return 0;
  const levels = cached(ctx, `hl:${p.documentId}`, () => {
    const map = new Map();
    for (const n of ctx.g.outlines?.get(p.documentId) || [])
      if (n.kind === 'heading' && n.number) map.set(n.number, n.clearanceLevel || 1);
    return map;
  });
  return levels.get(p.sectionNumber) || 0;
}

/** Bölüm metni: yalnız numara (varsayılan) ya da numara + başlık (belge tablosu kuralı). */
function sectionText(g, p, ctx) {
  if (!p) return '';
  const no = p.sectionNumber || '';
  if (display(ctx).section !== 'numberAndHeading') return no;
  const title = headingTitles(g, p.documentId, ctx).get(no) || '';
  return [no, title].filter(Boolean).join(' ');
}

/**
 * Fix 19: düz metin hücresi tabloyu ve görseli düşürür; dışa aktarımda (XLSX/DOCX hücreleri düz metindir, zengin
 * HTML gömülmez) içerik sessizce kaybolmasın diye metnin sonuna "[Tablo]" / "[Görsel]" işareti eklenir.
 */
export function richMarkers(html, lang) {
  const h = String(html ?? '');
  const tables = (h.match(/<table[\s>]/gi) || []).length;
  const images = (h.match(/<img[\s>]/gi) || []).length;
  const en = lang === 'en';
  const out = [];
  if (tables) out.push(`[${en ? 'Table' : 'Tablo'}${tables > 1 ? ` x${tables}` : ''}]`);
  if (images) out.push(`[${en ? 'Image' : 'Görsel'}${images > 1 ? ` x${images}` : ''}]`);
  return out.join(' ');
}
const withMarkers = (text, html, lang) => {
  const m = richMarkers(html, lang);
  return m ? (text ? `${text}\n${m}` : m) : text;
};

/** Madde metni: açıklamanın düz metni (≤1000) ya da belge tablosu kuralı (başlık + açıklama, ≤8000). */
function itemText(g, x, ctx) {
  if (!x) return '';
  if (display(ctx).text === 'titleAndBody') {
    const t = String(x.title || '').trim();
    const d = plainText(x.description ?? '', ctx.exportFullText ? 0 : DOC_TEXT_MAX);
    const body = !t || t === d ? d : d ? `${t}\n${d}` : t;
    return withMarkers(body, x.description, L(ctx));
  }
  return withMarkers(g.shortText(x, 1000), x.description, L(ctx));
}

function typeLabelOf(g, type, ctx) {
  return itemTypeLabel(g.model, type, L(ctx));
}

const parentDocsByGraph = new WeakMap();
function missingRequirementParent(g, row) {
  if (canBeRoot(g.model, row.item.type)) return false;
  // Belge haritası saklanmamış eski anlık görüntülerin kuralını koru.
  if (!g.documentLinks) return !parentsOf(g, row).length;
  if (!parentDocsByGraph.has(g)) parentDocsByGraph.set(g, parentDocuments(g.documentLinks));
  const expected = parentDocsByGraph.get(g).get(g.placement.get(row.itemId)?.documentId);
  if (!expected) return false;
  return !parentsOf(g, row).some((id) => expected.has(g.placement.get(id)?.documentId));
}

/** parentDocuments'ın ters yönü: üst doküman → alt dokümanlar. */
const childDocsByGraph = new WeakMap();
function childDocuments(g) {
  let children = childDocsByGraph.get(g);
  if (children) return children;
  children = new Map();
  for (const [child, parents] of parentDocuments(g.documentLinks))
    for (const parent of parents) children.set(parent, (children.get(parent) ?? new Set()).add(child));
  childDocsByGraph.set(g, children);
  return children;
}

/** Maddenin altı beklenir mi? Tür alt kabul etmeli ve haritada dokümanının altında doküman olmalı. */
export function expectsChild(g, row) {
  if (row.kind !== 'requirement' || !primaryChildTypes(g.model, row.item.type).length) return false;
  // Belge haritası saklanmamış eski anlık görüntülerin kuralını koru.
  return !g.documentLinks || childDocuments(g).has(g.placement.get(row.itemId)?.documentId);
}

function missingRequirementChild(g, row) {
  if (!expectsChild(g, row)) return false;
  const children = childrenOf(g, row.itemId);
  if (!g.documentLinks) return !children.length;
  const expected = childDocuments(g).get(g.placement.get(row.itemId)?.documentId);
  return !children.some((id) => expected.has(g.placement.get(id)?.documentId));
}

/** Birincil alt tipleri (ağaç bağının birincil üst kuralları; bu tip üst uçta). */
export function primaryChildTypes(model, type) {
  if (!model?.treeLinkType || typeof model.rulesFor !== 'function') return [];
  return model
    .rulesFor(model.treeLinkType)
    .filter((r) => r.isPrimaryParentRule && r.fromItemType === type)
    .map((r) => r.toItemType);
}

/** Gereksinimin görünür üstleri (text_id sırası; belge tablosu kuralı). Test çapası: doğruladığı gereksinimler. */
export function parentsOf(g, row) {
  if (row.kind === 'testItem') return row.verifiedReqIds || [];
  return uniq(g.satParents.get(row.itemId) || [])
    .map((id) => g.reqById.get(id))
    .filter(Boolean)
    .sort(byTextId)
    .map((x) => x.id);
}
/** Gereksinimin görünür altları (öğe sırası; uyum matrisi kuralı). */
export function childrenOf(g, id) {
  return uniq(g.satChildren.get(id) || [])
    .map((x) => g.reqById.get(x))
    .filter(Boolean)
    .sort(g.itemOrder)
    .map((x) => x.id);
}

/** Geçişli ağaç komşuları (BFS, ziyaret kümesi, derinlik ≤ 50). */
function walk(g, startIds, next, ctx, key) {
  return cached(ctx, key, () => {
    const seen = new Set(startIds);
    const out = [];
    let level = [...startIds];
    for (let depth = 0; depth < MAX_DEPTH && level.length; depth += 1) {
      const nxt = [];
      for (const id of level)
        for (const y of next(id)) {
          if (seen.has(y)) continue;
          seen.add(y);
          out.push(y);
          nxt.push(y);
        }
      level = nxt;
    }
    return out;
  });
}
export const descendantsOf = (g, id, ctx) => walk(g, [id], (x) => childrenOf(g, x), ctx, `d:${id}`);
export function ancestorsOf(g, row, ctx) {
  const start = row.kind === 'testItem' ? row.verifiedReqIds || [] : [row.itemId];
  const up = (x) =>
    uniq(g.satParents.get(x) || [])
      .map((y) => g.reqById.get(y))
      .filter(Boolean)
      .sort(byTextId)
      .map((y) => y.id);
  const found = walk(g, start, up, ctx, `a:${row.kind}:${row.itemId}`);
  return row.kind === 'testItem' ? [...start, ...found] : found;
}

/** En yakın `level` seviyesindeki torunlar (öğe modu): bir yolda ilk isabet; altına inilmez. */
function nearestAtLevel(g, id, level, ctx) {
  return cached(ctx, `n:${level}:${id}`, () => {
    const levelOf = (x) => g.model?.levelOf?.(x.type) ?? null;
    const out = [];
    const seen = new Set([id]);
    let frontier = [id];
    for (let depth = 0; depth < MAX_DEPTH && frontier.length; depth += 1) {
      const nxt = [];
      for (const x of frontier)
        for (const y of childrenOf(g, x)) {
          if (seen.has(y)) continue;
          seen.add(y);
          if (levelOf(g.reqById.get(y)) === level) out.push(y);
          else nxt.push(y);
        }
      frontier = nxt;
    }
    return out;
  });
}

/**
 * Belge çifti (hazır görünüm `pair`): satırın karşı belgesinde (row.pairDocumentId) ona HERHANGİ bir bağ
 * tipiyle, iki yönde bağlı görünür maddeler (belge sırası). `g.linksOf` (allLinkTypes) yoksa ağaç ve
 * doğrulama bağlarına düşülür. Çift dışı satırda boş.
 * @returns {{ id:string, types:string[] }[]}
 */
export function pairHops(g, row, ctx = null) {
  const other = row?.pairDocumentId;
  if (!other) return [];
  return cached(ctx, `pair:${row.itemId}`, () => {
    const types = new Map(); // id -> Set(tip)
    const add = (id, type) => {
      if (id === row.itemId || g.placement.get(id)?.documentId !== other || !itemOf(g, id)) return;
      if (!types.has(id)) types.set(id, new Set());
      if (type) types.get(id).add(type);
    };
    if (g.linksOf) {
      for (const [type, b] of Object.entries(g.linksOf))
        for (const dir of ['down', 'up', 'side']) for (const h of b[dir].get(row.itemId) || []) add(h.id, type);
    } else {
      const tree = g.model?.treeLinkType || null;
      const ver = g.model?.verificationLinkTypes?.[0] || null;
      for (const id of g.satParents.get(row.itemId) || []) add(id, tree);
      for (const id of g.satChildren.get(row.itemId) || []) add(id, tree);
      for (const v of g.verifiers.get(row.itemId) || []) add(v.testId, ver);
      for (const id of row.verifiedReqIds || []) add(id, ver);
    }
    return [...types.keys()]
      .map((id) => itemOf(g, id))
      .sort(g.itemOrder || byTextId)
      .map((x) => ({ id: x.id, types: [...types.get(x.id)] }));
  });
}
const pairIds = (g, row, ctx) => pairHops(g, row, ctx).map((h) => h.id);

/** Doğrulayan testler (görünür; öğe modunda verificationRows sırası). */
function testsOf(row) {
  if (row.mode === 'chain') return row.chain.test ? [row.chain.test] : [];
  if (row.kind === 'testItem') return [];
  return row.ver?.verifyingItems || [];
}

/** Zincir satırında tek değer (yolun testi), öğe modunda liste. */
const oneOrMany = (row, list) => (row.mode === 'chain' ? (list[0] ?? '') : list);

/** Zincir satırının uç (yaprak) öğesi: alt sistem > sistem > madde. */
const leafOf = (row) => row.chain.subsystemRequirement || row.chain.system || row.chain.clause;

/** Zincir satırının uğrak öğeleri (madde -> sistem yolu -> alt sistem yolu -> test). */
function chainHops(row) {
  const c = row.chain;
  return [c.clause, ...(c.systemPath || []), ...(c.subsystemPath || []), ...(c.test ? [c.test] : [])].filter(Boolean);
}

const refCode = (g, id) => itemOf(g, id)?.text_id || '';
const refDoc = (g, id) => g.placement.get(id)?.documentCode || '';
const refSection = (g, id) => g.placement.get(id)?.sectionNumber || '';
const refTitle = (g, id) => itemOf(g, id)?.title || '';
const refText = (g, id) => g.shortText(itemOf(g, id) || {}, 1000);

/** Bir referans listesinin istenen parçası (id / text / document / section / title). */
function partsOf(g, ids, part) {
  switch (part) {
    case 'text':
      return ids.map((id) => refText(g, id));
    case 'document':
      return ids.map((id) => refDoc(g, id));
    case 'section':
      return ids.map((id) => refSection(g, id));
    case 'title':
      return ids.map((id) => refTitle(g, id));
    default:
      return ids.map((id) => refCode(g, id));
  }
}

/** Zincir modundaki itemRef nesnesinin parçası. */
function chainRefPart(ref, part) {
  if (!ref) return '';
  switch (part) {
    case 'title':
      return ref.title || '';
    case 'document':
      return ref.documentCode || '';
    case 'section':
      return ref.sectionNumber || '';
    default:
      return ref.text_id || '';
  }
}

/** Görüntüleme ve süzme, satırın düzenleme izninden bağımsızdır. */
function complianceOfRow(row) {
  return row.compliance?.compliance ?? null;
}

// ---------------------------------------------------------------------------
//  Eksik işaretleri (sütunlar ve süzgeçler aynı kuralı kullanır)
// ---------------------------------------------------------------------------
/** Yalnız madde satırlarında hesaplanan bayraklar (zincir satırında hiçbir zaman). */
export const ITEM_FLAG_KEYS = Object.freeze(['testNotRun', 'testFailed', 'unassigned', 'tbd', 'openComments']);
export const GAP_KEYS = Object.freeze([
  'noParent',
  'noChild',
  // Ne üstü, ne altı, ne de testi var. Testte hiç doğruladığı madde yok.
  'noLink',
  'noTest',
  'noMethod',
  'openDefects',
  'suspect',
  'sourceRemoved',
  'notAssessed',
  'anyGap',
  'noPair',
  ...ITEM_FLAG_KEYS,
]);

/** Testin ya da gereksinimi doğrulayan testlerden birinin sonucu bu mu? Şüpheli bağ sonucu gizlemez. */
const hasTestResult = (row, status) =>
  row.kind === 'requirement'
    ? (row.ver?.verifyingItems || []).some((t) => t.verificationStatus === status)
    : row.item?.verificationStatus === status;

/** Satır için tek bir eksik işareti (mantıksal). */
export function gapOf(row, gap, g) {
  if (row.mode === 'chain') {
    const c = row.chain;
    switch (gap) {
      case 'noParent':
        return false;
      case 'noChild':
        return !c.system && !c.subsystemRequirement;
      case 'noTest':
        return !c.testLinked && expectsTest(c.method);
      case 'noMethod':
        return !c.method;
      case 'openDefects':
        return (row.openDefects || 0) > 0;
      case 'suspect':
        return Boolean(c.test?.suspect);
      case 'sourceRemoved':
        return Boolean(c.clause?.sourceRemoved);
      case 'notAssessed':
        return (c.compliance || 'not_assessed') === 'not_assessed';
      case 'anyGap':
        return !c.method || (!c.testLinked && expectsTest(c.method));
      default:
        return false;
    }
  }
  const isReq = row.kind === 'requirement';
  switch (gap) {
    case 'noParent':
      if (!isReq) return !(row.verifiedReqIds || []).length;
      return missingRequirementParent(g, row);
    case 'noChild':
      return missingRequirementChild(g, row);
    case 'noLink':
      if (!isReq) return !(row.verifiedReqIds || []).length;
      return ![g.satParents, g.satChildren, g.verifiers].some((links) => links?.get(row.itemId)?.length);
    case 'noTest':
      return isReq && Boolean(row.ver?.flags?.noVerifyingItem);
    case 'noMethod':
      return isReq && Boolean(row.ver?.flags?.noMethod);
    case 'openDefects':
      return (row.openDefects || 0) > 0;
    case 'testNotRun':
      return hasTestResult(row, 'Not Run');
    case 'testFailed':
      return hasTestResult(row, 'Failed');
    case 'unassigned':
    case 'tbd':
    case 'openComments':
      return Boolean(row.marks?.[gap]);
    case 'suspect': {
      if (isReq && (row.ver?.verifyingItems || []).some((t) => t.suspect)) return true;
      const pairs = g.suspectPairs;
      if (pairs?.size) {
        if (isReq) {
          for (const x of g.satParents.get(row.itemId) || []) if (pairs.has(`${x}>${row.itemId}`)) return true;
          for (const x of g.satChildren.get(row.itemId) || []) if (pairs.has(`${row.itemId}>${x}`)) return true;
        } else for (const x of row.verifiedReqIds || []) if (pairs.has(`${x}>${row.itemId}`)) return true;
      }
      for (const b of Object.values(g.linksOf || {}))
        for (const dir of ['down', 'up', 'side'])
          if ((b[dir].get(row.itemId) || []).some((h) => h.suspect)) return true;
      return false;
    }
    case 'sourceRemoved':
      return Boolean(g.placement.get(row.itemId)?.sourceRemoved);
    case 'notAssessed':
      return complianceOfRow(row)?.status === 'not_assessed';
    case 'anyGap':
      // Eski `flag=any`: yöntemi ya da doğrulayanı olmayan.
      return isReq && Boolean(row.ver?.flags?.noMethod || row.ver?.flags?.noVerifyingItem);
    case 'noPair':
      // Belge çifti: karşı belgede bağlı maddesi yok (çift dışı satırda hiçbir zaman).
      return Boolean(row.pairDocumentId) && pairHops(g, row).length === 0;
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
//  Statik katalog
// ---------------------------------------------------------------------------
const col = (key, group, labelTr, labelEn, def) =>
  Object.freeze({
    key,
    group,
    labelTr,
    labelEn,
    rows: ROWS_BOTH,
    multi: false,
    editable: null,
    contributes: () => [],
    ...def,
  });

/** Zincir modunda referans; öğe modunda id listesi döndüren sütun üreticisi (seviye sütunları). */
function levelCols(level, prop, labelTr, labelEn) {
  const parts = [
    ['id', '', ''],
    ['title', ' — başlık', ' — title'],
    ['document', ' — doküman', ' — document'],
    ['section', ' — bölüm', ' — section'],
  ];
  return parts.map(([part, sufTr, sufEn]) =>
    col(`level:${level}.${part}`, 'child', `${labelTr}${sufTr}`, `${labelEn}${sufEn}`, {
      multi: true,
      value: (row, ctx) =>
        row.mode === 'chain'
          ? chainRefPart(row.chain[prop], part)
          : partsOf(ctx.g, nearestAtLevel(ctx.g, row.itemId, level, ctx), part),
      contributes: (row, ctx) =>
        row.mode === 'chain'
          ? row.chain[prop]
            ? [row.chain[prop].id]
            : []
          : nearestAtLevel(ctx.g, row.itemId, level, ctx),
    }),
  );
}

function verdictLabel(t, ctx, { suspect = true } = {}) {
  return enumLabel('testVerdict', suspect && t.suspect ? 'Suspect' : t.verificationStatus, L(ctx));
}

const STATIC = [
  // --- Madde ---------------------------------------------------------------
  col('item.id', 'item', 'ID', 'ID', {
    value: (row) => (row.mode === 'chain' ? row.chain.clause.text_id : row.item.text_id) || '',
  }),
  col('item.clauseNo', 'item', 'Madde no (yoksa bölüm no)', 'Clause no. (or section no.)', {
    value: (row, ctx) => {
      if (row.mode === 'chain') return row.chain.clause.clauseNo || row.chain.clause.sectionNumber || '';
      return row.clauseNo || ctx.g.placement.get(row.itemId)?.sectionNumber || '';
    },
  }),
  col('item.section', 'item', 'Bölüm', 'Section', {
    value: (row, ctx) =>
      row.mode === 'chain'
        ? row.chain.clause.sectionNumber || ''
        : sectionText(ctx.g, ctx.g.placement.get(row.itemId), ctx),
  }),
  col('item.document', 'item', 'Doküman', 'Document', {
    value: (row, ctx) => (row.mode === 'chain' ? row.chain.clause.documentCode || '' : refDoc(ctx.g, row.itemId)),
  }),
  col('item.title', 'item', 'Başlık', 'Title', {
    value: (row) => (row.mode === 'chain' ? row.chain.clause.title : row.item.title) || '',
  }),
  col('item.text', 'item', 'Metin', 'Text', {
    value: (row, ctx) =>
      row.mode === 'chain'
        ? withMarkers(row.chain.clause.text || '', ctx.g.reqById.get(row.chain.clause.id)?.description, L(ctx))
        : itemText(ctx.g, row.item, ctx),
  }),
  col('item.type', 'item', 'Tip', 'Type', {
    value: (row, ctx) => typeLabelOf(ctx.g, row.mode === 'chain' ? row.chain.clause.type : row.item.type, ctx),
  }),
  col('item.status', 'item', 'Doğrulama durumu', 'Verification status', {
    value: (row, ctx) =>
      row.kind === 'testItem'
        ? enumLabel('testVerdict', row.item.verificationStatus, L(ctx))
        : enumLabel('requirementStatus', row.mode === 'chain' ? row.chain.clause.status : row.item.status, L(ctx)),
  }),
  col('item.approval', 'item', 'Onay', 'Approval', {
    value: (row, ctx) => {
      const k = row.item?.approvalStatus;
      return enumLabel('approval', k, L(ctx));
    },
  }),
  col('item.workflowState', 'item', 'Yaşam döngüsü', 'Lifecycle', {
    rows: ROWS_ITEM,
    requires: 'lifecycle',
    value: (row, ctx) => {
      const s = ctx.extras?.workflowStates?.get(row.itemId);
      return s ? (en(ctx) ? s.nameEn || s.name : s.name) || s.key || '' : '';
    },
  }),
  col('item.clearance', 'item', 'Gizlilik', 'Classification', {
    value: (row, ctx) => {
      const lv = row.item?.clearanceLevel;
      return Number.isInteger(lv) && lv >= 1 ? CLEARANCE_LABELS[L(ctx)][Math.min(lv, 5) - 1] : '';
    },
  }),

  // --- Üst madde -----------------------------------------------------------
  ...[
    ['id', 'Karşıladığı üst madde', 'Satisfied parent item'],
    ['text', 'Üst madde metni', 'Parent item text'],
    ['document', 'Üst madde dokümanı', 'Parent item document'],
  ].map(([part, tr, en_]) =>
    col(`parent.${part}`, 'parent', tr, en_, {
      rows: ROWS_ITEM,
      multi: true,
      value: (row, ctx) => partsOf(ctx.g, parentsOf(ctx.g, row), part),
      contributes: (row, ctx) => parentsOf(ctx.g, row),
    }),
  ),
  col('parent.all.id', 'parent', 'Tüm üst zincir', 'All ancestors', {
    rows: ROWS_ITEM,
    multi: true,
    value: (row, ctx) => partsOf(ctx.g, ancestorsOf(ctx.g, row, ctx), 'id'),
    contributes: (row, ctx) => ancestorsOf(ctx.g, row, ctx),
  }),

  // --- Alt madde -----------------------------------------------------------
  ...[
    ['id', 'Karşılayan alt madde', 'Satisfying child item'],
    ['text', 'Alt madde metni', 'Child item text'],
    ['document', 'Alt madde dokümanı', 'Child item document'],
    ['section', 'Alt madde bölümü', 'Child item section'],
  ].map(([part, tr, en_]) =>
    col(`child.${part}`, 'child', tr, en_, {
      rows: ROWS_ITEM,
      multi: true,
      value: (row, ctx) => (row.kind === 'testItem' ? [] : partsOf(ctx.g, childrenOf(ctx.g, row.itemId), part)),
      contributes: (row, ctx) => (row.kind === 'testItem' ? [] : childrenOf(ctx.g, row.itemId)),
    }),
  ),
  // Uyum matrisi "Karşılayan gereksinimler" sütunu: ID (BELGE §bölüm).
  col('child.ref', 'child', 'Karşılayan gereksinimler', 'Satisfying requirements', {
    rows: ROWS_ITEM,
    multi: true,
    value: (row, ctx) =>
      row.kind === 'testItem'
        ? []
        : childrenOf(ctx.g, row.itemId).map((id) => {
            const p = ctx.g.placement.get(id);
            const code = p?.documentCode;
            const sec = p?.sectionNumber;
            return `${refCode(ctx.g, id)}${code ? ` (${code}${sec ? ` §${sec}` : ''})` : ''}`;
          }),
    contributes: (row, ctx) => (row.kind === 'testItem' ? [] : childrenOf(ctx.g, row.itemId)),
  }),
  // Teknik İster Doğrulama Matrisi: karşılayan maddenin ID + metni (Word'de tek hücre).
  col('child.idText', 'child', 'Karşılayan madde (ID + metin)', 'Satisfying item (ID + text)', {
    rows: ROWS_ITEM,
    multi: true,
    value: (row, ctx) =>
      row.kind === 'testItem'
        ? []
        : childrenOf(ctx.g, row.itemId).map((id) => {
            const s = ctx.g.reqById.get(id);
            const text = ctx.g.shortText(s, 400) || s.title || '';
            return `${s.text_id}: ${ctx.exportFullText ? text : plainText(text, 400)}`;
          }),
    contributes: (row, ctx) => (row.kind === 'testItem' ? [] : childrenOf(ctx.g, row.itemId)),
  }),
  ...[
    ['id', 'Tüm alt madde', 'All descendants'],
    ['document', 'Tüm alt madde dokümanı', 'All descendant documents'],
  ].map(([part, tr, en_]) =>
    col(`child.all.${part}`, 'child', tr, en_, {
      rows: ROWS_ITEM,
      multi: true,
      value: (row, ctx) => (row.kind === 'testItem' ? [] : partsOf(ctx.g, descendantsOf(ctx.g, row.itemId, ctx), part)),
      contributes: (row, ctx) => (row.kind === 'testItem' ? [] : descendantsOf(ctx.g, row.itemId, ctx)),
    }),
  ),
  ...levelCols('system', 'system', 'Sistem gereksinimi', 'System requirement'),
  col('subsystem.name', 'child', 'Alt sistem', 'Subsystem', {
    multi: true,
    value: (row, ctx) => {
      if (row.mode === 'chain') return row.chain.subsystem?.name || '';
      const names = nearestAtLevel(ctx.g, row.itemId, 'subsystem', ctx)
        .map((id) => ctx.g.subsystemOf(ctx.g.reqById.get(id))?.name)
        .filter(Boolean);
      return uniq(names);
    },
    contributes: (row, ctx) =>
      row.mode === 'chain'
        ? row.chain.subsystemRequirement
          ? [row.chain.subsystemRequirement.id]
          : []
        : nearestAtLevel(ctx.g, row.itemId, 'subsystem', ctx),
  }),
  ...levelCols('subsystem', 'subsystemRequirement', 'Alt sistem gereksinimi', 'Subsystem requirement'),
  col('chain.path', 'child', 'İz yolu', 'Trace path', {
    rows: ROWS_CHAIN,
    value: (row) =>
      chainHops(row)
        .map((x) => x.text_id)
        .join(' › '),
    contributes: (row) => chainHops(row).map((x) => x.id),
  }),
  // "Doğrulama durumu" adi zincirde test sonucunundur (matrixWriter GIM basliklari).
  col('chain.status', 'child', 'Gereksinim doğrulaması', 'Requirement verification', {
    rows: ROWS_CHAIN,
    value: (row, ctx) => enumLabel('requirementStatus', row.chain.requirementStatus, L(ctx)),
    contributes: (row) => [leafOf(row).id],
  }),

  // --- Belge çifti (hazır görünüm `pair`) -----------------------------------
  ...[
    ['id', 'Karşı dokümandaki bağlı madde', 'Linked item in the paired document'],
    ['text', 'Karşı dokümandaki madde metni', 'Paired document item text'],
    ['section', 'Karşı dokümandaki madde bölümü', 'Paired document item section'],
  ].map(([part, tr, en_]) =>
    col(`pair.${part}`, 'links', tr, en_, {
      rows: ROWS_ITEM,
      multi: true,
      needs: 'allLinkTypes',
      value: (row, ctx) => partsOf(ctx.g, pairIds(ctx.g, row, ctx), part),
      contributes: (row, ctx) => pairIds(ctx.g, row, ctx),
    }),
  ),
  col('pair.linkType', 'links', 'Karşı dokümanla bağlantı türü', 'Link type to the paired document', {
    rows: ROWS_ITEM,
    multi: true,
    needs: 'allLinkTypes',
    value: (row, ctx) =>
      uniq(pairHops(ctx.g, row, ctx).flatMap((h) => h.types)).map((type) => {
        const lt = ctx.g.model?.linkType?.(type);
        return (en(ctx) ? lt?.forwardNameEn : lt?.forwardNameTr) || type;
      }),
    contributes: (row, ctx) => pairIds(ctx.g, row, ctx),
  }),

  // --- Test ve sonuç -------------------------------------------------------
  col('method.planned', 'test', 'Planlanan yöntem', 'Planned method', {
    editable: 'method',
    value: (row, ctx) => {
      if (row.mode === 'chain') return mLabel(leafOf(row).plannedVerificationMethod, ctx);
      if (row.kind === 'testItem') {
        const m = row.item.verificationMethod;
        if (!m) return '';
        return mLabel(methodKeyOfTest(m), ctx) || m;
      }
      return mLabel(row.item.plannedVerificationMethod, ctx);
    },
    contributes: (row) => (row.mode === 'chain' ? [leafOf(row).id] : []),
  }),
  col('method.effective', 'test', 'Uygulanan yöntem', 'Effective method', {
    multi: true,
    joinWith: ', ',
    value: (row, ctx) => {
      if (row.mode === 'chain') return mLabel(row.chain.method, ctx);
      if (row.kind === 'testItem') return mLabel(methodKeyOfTest(row.item.verificationMethod), ctx);
      return (row.ver?.effectiveMethods || []).map((m) => mLabel(m, ctx));
    },
    contributes: (row) =>
      row.mode === 'chain'
        ? [leafOf(row).id, ...(row.chain.test ? [row.chain.test.id] : [])]
        : testsOf(row).map((t) => t.id),
  }),
  ...[
    ['id', 'Doğrulayan test', 'Verifying test'],
    ['title', 'Test başlığı', 'Test title'],
    ['document', 'Test dokümanı', 'Test document'],
    ['section', 'Test bölümü', 'Test section'],
  ].map(([part, tr, en_]) =>
    col(`test.${part}`, 'test', tr, en_, {
      multi: true,
      value: (row) =>
        oneOrMany(
          row,
          testsOf(row).map((t) => chainRefPart(t, part)),
        ),
      contributes: (row) => testsOf(row).map((t) => t.id),
    }),
  ),
  // Doğrulama Matrisi "Doğrulayan maddeler": ID (BELGE).
  col('test.ref', 'test', 'Doğrulayan maddeler', 'Verifying items', {
    multi: true,
    value: (row) =>
      oneOrMany(
        row,
        testsOf(row).map((t) => `${t.text_id}${t.documentCode ? ` (${t.documentCode})` : ''}`),
      ),
    contributes: (row) => testsOf(row).map((t) => t.id),
  }),
  col('test.method', 'test', 'Test yöntemi', 'Test method', {
    multi: true,
    value: (row, ctx) =>
      oneOrMany(
        row,
        testsOf(row).map((t) => mLabel(t.method ?? methodKeyOfTest(t.verificationMethod), ctx)),
      ),
    contributes: (row) => testsOf(row).map((t) => t.id),
  }),
  col('test.verdict', 'test', 'Sonuç', 'Result', {
    multi: true,
    value: (row, ctx) =>
      row.mode === 'chain'
        ? enumLabel('testVerdict', row.chain.verificationStatus, L(ctx))
        : testsOf(row).map((t) => verdictLabel(t, ctx)),
    contributes: (row) => testsOf(row).map((t) => t.id),
  }),
  // Doğrulama Matrisi "Madde durumu": ID: sonuç.
  col('test.idVerdict', 'test', 'Madde durumu', 'Item status', {
    multi: true,
    value: (row, ctx) =>
      oneOrMany(
        row,
        testsOf(row).map((t) => `${t.text_id}: ${verdictLabel(t, ctx, { suspect: row.mode !== 'chain' })}`),
      ),
    contributes: (row) => testsOf(row).map((t) => t.id),
  }),
  col('test.suspect', 'test', 'Şüpheli bağlantı', 'Suspect link', {
    value: (row) => testsOf(row).some((t) => t.suspect),
    contributes: (row) => testsOf(row).map((t) => t.id),
  }),
  col('verification', 'test', 'Doğrulama', 'Verification', {
    rows: ROWS_ITEM,
    value: (row, ctx) => (row.ver ? enumLabel('verification', row.ver.verification, L(ctx)) : ''),
    contributes: (row) => testsOf(row).map((t) => t.id),
  }),
  col('activities', 'test', 'Doğrulama etkinlikleri', 'Verification activities', {
    rows: ROWS_ITEM,
    multi: true,
    activity: true,
    value: (row, ctx) =>
      (row.ver?.verifyingActivities || []).map((a) => {
        const name = en(ctx) ? a.typeNameEn : a.typeNameTr;
        const verdict = enumLabel('testVerdict', a.verdict, L(ctx));
        const at = a.recordedAt instanceof Date ? a.recordedAt.toISOString() : String(a.recordedAt ?? '');
        return `${name} · ${mLabel(a.family, { ...ctx, display: { method: 'codes' } })} · ${verdict} · ${at} · ${a.evidence?.fileName ?? ''}`;
      }),
  }),
  col('activityPartial', 'test', 'Kısmi kanıt', 'Partial evidence', {
    rows: ROWS_ITEM,
    activity: true,
    value: (row) => Boolean(row.ver?.activityCoveragePartial),
  }),
  col('openDefects', 'test', 'Açık hata', 'Open defects', {
    value: (row) => row.openDefects || 0,
  }),

  // --- Uyum (yazılabilir satırları sunucunun düzenleme izni belirler) ------
  col('compliance.status', 'compliance', 'Uyum durumu', 'Compliance status', {
    editable: 'compliance',
    value: (row, ctx) => {
      if (row.mode === 'chain') {
        const k = row.chain.compliance || 'not_assessed';
        return COMPLIANCE_LABELS[k]?.[L(ctx)] || k;
      }
      const c = complianceOfRow(row);
      return c ? COMPLIANCE_LABELS[c.status]?.[L(ctx)] || c.status : '';
    },
  }),
  col('compliance.justification', 'compliance', 'Gerekçe', 'Justification', {
    editable: 'compliance',
    value: (row) => complianceOfRow(row)?.justification || '',
  }),
  col('compliance.remark', 'compliance', 'Açıklama', 'Remark', {
    editable: 'compliance',
    value: (row) => complianceOfRow(row)?.remark || '',
  }),
  col('compliance.responsible', 'compliance', 'Sorumlu', 'Responsible', {
    editable: 'compliance',
    value: (row, ctx) => {
      const id = complianceOfRow(row)?.responsibleId;
      return id ? ctx.userNames?.get(id) || '' : '';
    },
  }),
  col('compliance.warnings', 'compliance', 'Uyarılar', 'Warnings', {
    multi: true,
    value: (row, ctx) => row.compliance?.warnings.map((w) => enumLabel('warning', w, L(ctx))) || [],
  }),
  col('compliance.updatedAt', 'compliance', 'Son güncelleme', 'Last update', {
    value: (row, ctx) => {
      const c = complianceOfRow(row);
      if (!c?.updatedAt) return '';
      const at = c.updatedAt instanceof Date ? c.updatedAt.toISOString() : String(c.updatedAt);
      const by = c.updatedBy ? ctx.userNames?.get(c.updatedBy) || '' : '';
      return by ? `${at} · ${by}` : at;
    },
  }),

  // --- Eksikler ------------------------------------------------------------
  ...[
    ['noParent', 'Üst maddesi yok', 'No parent'],
    ['noChild', 'Alt maddesi yok', 'No child'],
    ['noTest', 'Testi yok', 'No test'],
    ['noMethod', 'Yöntemi yok', 'No method'],
    ['suspect', 'Şüpheli bağlantı var', 'Suspect link'],
    ['sourceRemoved', 'Kaynaktan kaldırıldı', 'Removed from source'],
    ['notAssessed', 'Uyum değerlendirilmedi', 'Compliance not assessed'],
    ['noPair', 'Karşı dokümanda bağlantısı yok', 'Not linked to the paired document'],
  ].map(([gap, tr, en_]) =>
    col(`gap.${gap}`, 'gap', tr, en_, {
      value: (row, ctx) => gapOf(row, gap, ctx.g),
    }),
  ),
];

export const MATRIX_COLUMNS = Object.freeze(Object.fromEntries(STATIC.map((c) => [c.key, c])));

// ---------------------------------------------------------------------------
//  Dinamik sütunlar: attr:<anahtar>, link:<tip>:<yön>[.id|.text|.document]
// ---------------------------------------------------------------------------
const ATTR_KEY_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const LINK_RE = /^link:(.{1,80}):(down|up|side)(?:\.(id|text|document))?$/;

function attrValue(v, ctx, def) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map((x) => attrValue(x, ctx, def)).filter((x) => x !== '');
  if (typeof v === 'boolean') return v ? (en(ctx) ? 'Yes' : 'Evet') : en(ctx) ? 'No' : 'Hayır';
  if (typeof v === 'object') return JSON.stringify(v);
  const text = tadVisibleText(v);
  return String(ctx?.exportFormat === 'xlsx' ? xlsxPriorityLabel(def, text, L(ctx)) : text);
}

function attrColumn(key, label, def) {
  // Yerleşik öncelik tanımı İngilizce adla kayıtlıdır; adı değiştirilmemişse Türkçesi gösterilir.
  const labelTr = key === 'priority' && label === 'Priority' ? 'Öncelik' : label || key;
  return col(`attr:${key}`, 'item', labelTr, label || key, {
    multi: true,
    value: (row, ctx) => attrValue(row.item?.attributes?.[key], ctx, def),
  });
}

function linkHops(g, type, dir, id) {
  const list = g.linksOf?.[type]?.[dir]?.get(id) || [];
  return list
    .map((h) => itemOf(g, h.id))
    .filter(Boolean)
    .sort(byTextId)
    .map((x) => x.id);
}

function linkColumn(model, type, dir, part = 'id') {
  const lt = model?.linkType?.(type);
  const nameTr = lt?.forwardNameTr || type;
  const nameEn = lt?.forwardNameEn || type;
  const suffix = part === 'id' ? 'id' : part;
  return col(
    `link:${type}:${dir}${part === 'id' ? '' : `.${part}`}`,
    'links',
    `${nameTr} (${DIR_LABELS[dir].tr})${LINK_PART_LABELS[suffix].tr}`,
    `${nameEn} (${DIR_LABELS[dir].en})${LINK_PART_LABELS[suffix].en}`,
    {
      rows: ROWS_ITEM,
      multi: true,
      needs: 'allLinkTypes',
      value: (row, ctx) => partsOf(ctx.g, linkHops(ctx.g, type, dir, row.itemId), part),
      contributes: (row, ctx) => linkHops(ctx.g, type, dir, row.itemId),
    },
  );
}

/** Bağ tipinin geçerli yönleri: yönsüz tip yalnız `side`, yönlü tip `down` + `up`. */
export function linkDirections(model, type) {
  const lt = model?.linkType?.(type);
  if (!lt || lt.isActive === false || lt.category === 'glossary') return [];
  return model.upperEndOf(type) === 'none' ? ['side'] : ['down', 'up'];
}

/** Bir anahtarı sütun tanımına çevirir; bilinmeyen -> null. */
function lookup(key, ctx) {
  if (typeof key !== 'string') return null;
  if (MATRIX_COLUMNS[key]) {
    const c = MATRIX_COLUMNS[key];
    if (c.requires === 'lifecycle' && !ctx?.lifecycleInUse) return null;
    return c;
  }
  if (key.startsWith('attr:')) {
    const k = key.slice(5);
    if (!ATTR_KEY_RE.test(k)) return null;
    const known = ctx?.attributes;
    if (Array.isArray(known)) {
      const a = known.find((x) => x.key === k);
      return a ? attrColumn(k, a.label, a) : null;
    }
    return attrColumn(k, null);
  }
  const m = LINK_RE.exec(key);
  if (m) {
    const [, type, dir, part] = m;
    if (!linkDirections(ctx?.model, type).includes(dir)) return null;
    return linkColumn(ctx.model, type, dir, part || 'id');
  }
  return null;
}

/**
 * Sıralı anahtar listesini doğrular ve sütun tanımlarına çevirir (aynı anahtar bir kez).
 * @param {string[]} keys
 * @param {{rows?:'item'|'chain', model?:object, attributes?:{key:string,label:string}[], lifecycleInUse?:boolean}} ctx
 */
export function resolveColumns(keys, ctx = {}) {
  if (!Array.isArray(keys) || !keys.length)
    throw bad('En az bir sütun seçilmelidir.', 400, 'MATRIX_BAD_COLUMN', { unknown: [] });
  const ordered = uniq(keys);
  if (ordered.length > MAX_COLUMNS)
    throw bad(`En fazla ${MAX_COLUMNS} sütun seçilebilir.`, 400, 'MATRIX_BAD_COLUMN', { unknown: [] });
  const unknown = [];
  const wrongRows = [];
  const out = [];
  const shape = ctx.rows === 'chain' ? 'chain' : 'item';
  for (const key of ordered) {
    const c = lookup(key, ctx);
    if (!c) unknown.push(String(key));
    else if (!c.rows.includes(shape)) wrongRows.push(key);
    else out.push(c);
  }
  if (unknown.length) throw bad(`Bilinmeyen sütun: ${unknown.join(', ')}.`, 400, 'MATRIX_BAD_COLUMN', { unknown });
  if (wrongRows.length)
    throw bad(
      `Bu sütunlar ${shape === 'chain' ? '"Her zincir bir satır"' : '"Her madde bir satır"'} görünümünde kullanılamaz: ${wrongRows.join(', ')}.`,
      400,
      'MATRIX_COLUMN_ROWS',
      { columns: wrongRows },
    );
  return out;
}

/** Sütunların gerektirdiği grafik seçenekleri (chainGraph.loadProjectGraph). */
export function graphOptionsFor(columns, { display: d = {}, scope: s = {} } = {}) {
  const keys = columns.map((c) => c.key);
  // Belge çifti: karşı belgedeki bağlar (noPair özeti / süzgeci) her bağ tipini ister.
  const pair = Boolean(s?.pair || s?.fromDocumentId || s?.toDocumentId);
  return {
    allLinkTypes: pair || columns.some((c) => c.needs === 'allLinkTypes'),
    withAttributes: keys.some((k) => k.startsWith('attr:')),
    withHeadings: d.section === 'numberAndHeading' && keys.includes('item.section'),
    testDescriptions: d.text === 'titleAndBody' && keys.includes('item.text'),
    withLabels: true,
  };
}

/** Sütunun başlığı (dil). */
export const columnLabel = (c, lang) => (lang === 'en' ? c.labelEn : c.labelTr);

/** Satırın hücreleri: { anahtar: değer }. */
export function cellsFor(row, columns, ctx) {
  const cells = {};
  for (const c of columns) cells[c.key] = c.value(row, ctx);
  return cells;
}

/** Hücreye katkıda bulunan öğeler (çapa her zaman dahil). */
export function rowContributors(row, columns, ctx) {
  const ids = new Set([anchorId(row)]);
  if (row.mode === 'chain') ids.add(row.chain.clause.id);
  for (const c of columns) for (const id of c.contributes(row, ctx) || []) if (id) ids.add(id);
  return ids;
}

/** Katalog listesi (sütun seçici): statik + bağ tipleri + öznitelikler. */
export function catalogueColumns({ model = null, attributes = [], lifecycleInUse = false } = {}) {
  const out = [];
  const view = (c) => ({
    key: c.key,
    group: c.group,
    labelTr: c.labelTr,
    labelEn: c.labelEn,
    multi: c.multi,
    editable: c.editable,
    rows: [...c.rows],
  });
  for (const c of STATIC) {
    if (c.requires === 'lifecycle' && !lifecycleInUse) continue;
    out.push(view(c));
  }
  for (const a of attributes || []) if (ATTR_KEY_RE.test(a.key)) out.push(view(attrColumn(a.key, a.label)));
  for (const lt of model?.linkTypes || [])
    for (const dir of linkDirections(model, lt.key))
      for (const part of ['id', 'text', 'document']) out.push(view(linkColumn(model, lt.key, dir, part)));
  return out;
}

/** Yöntem süzgeci değeri (T/D/A/C/I) geçerli mi? */
export const isPlannedMethodKey = (m) => PLANNED_METHODS.includes(m);
