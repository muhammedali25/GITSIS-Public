// ============================================================================
//  viewExport.js — 2b-2: "Bu gorunumu Excel'e aktar" ve "Excel'den guncelle" (Y-1, 3.8.6 / 3.8.8).
//
//  POST /api/projects/:pid/export/view            (JSON govde, XLSX yanit, akisli)
//    { entityType, ids: [sirali id'ler], columns: [{ key, label }], lang: 'tr'|'en' }
//    Istemci filtre/siralamayi uygular (liste istemcide suzulur); sunucu id'leri SIRAYLA okur,
//    DEGERLERI veritabanindan yeniden uretir (istemciden deger alinmaz), gizlilik + okuma izni SQL'de
//    uygulanir. Gorunmeyen id sessizce atlanir. Tavan: VIEW_EXPORT_MAX satir. EXPORT denetimli.
//    Sayfa 1 = gorunum (A sutunu gizli+kilitli: "id|surum"), sayfa 2 = sutun aciklamasi,
//    sayfa 3 = gizli kapsam ("dosyada yok" tespiti icin disa aktarilan id'ler).
//    Hücreye sığmayan açıklamalar varsa 4. sayfa parçaları sırayla içerir.
//
//  POST /api/projects/:pid/import/view-update/preview   (multipart: file)
//  POST /api/projects/:pid/import/view-update/apply     (multipart: file, selectedRows JSON, changeNote)
//    Satirlar id ile (yoksa kodla) eslestirilir; alan duzeyinde fark hesaplanir (eski -> yeni); onizleme
//    degisen / degismeyen / cakisma (surum oynamis) / bilinmeyen / dosyada yok / izinsiz-kilitli /
//    yeni madde ayirir. Uygulama, toplu guncellemeyle (bulkEdit.runBulkUpdate) AYNI yoldan gecer; dosyadan
//    hicbir sey SILINMEZ. Salt okunur sutunlarda yapilan duzenlemeler yok sayilir ve bildirilir.
// ============================================================================
import express from 'express';
import { effectiveStateMap } from './workflowRoutes.js';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { randomUUID } from 'node:crypto';
import {
  prisma,
  bad,
  wrap,
  actorOf,
  audit,
  auditValue,
  plainText,
  safeFileName,
  normalizePlannedMethod,
  plannedMethodsLabel,
} from './chainCommon.js';
import { MAX_CELL_CHARS, XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { localDay } from './localTime.js';
import { MARKS, markLabel, markText } from './markLabels.js';
import { assertClearance, currentClearance, withAccessScope } from './access.js';
import { xlsxPriorityLabel } from './xlsxPriority.js';
import { tadHtml, tadVisibleText } from './tadRich.js';
import { collectRichRefs, hasUnknownRichData, richRefsClearance } from './richRefs.js';
import { readTypeWhere, userPermissions } from './permissions.js';
import { listDefs, validateAndMergeAttributes } from './attributes.js';
import { normalizeCellForDef } from './importColumns.js';
import { parseRequirementTable } from './requirementImport.js';
import { runBulkUpdate } from './bulkEdit.js';
import { VERIFICATION_METHODS } from './constants.js';
import { TREE_LINK_TYPE, VERIFICATION_LINK_TYPE } from './dataModel.js';
import { getAssigneeIdsMap } from './assignees.js';

export const VIEW_EXPORT_MAX = 10000;
export const VIEW_UPDATE_APPLY_MAX = 2000;
const CHUNK = 400;
const VIEW_TEXT_MAX_BYTES = 64 * 1024 * 1024;
const FORMAT = 'GITSIS-VIEW-1';
const ENTITY = ['requirement', 'testcase'];

const SHEET_NAMES = {
  tr: { view: 'Görünüm', columns: 'Sütunlar', scope: '_kapsam', long: 'Uzun içerik' },
  en: { view: 'View', columns: 'Columns', scope: '_scope', long: 'Long content' },
};
const TXT = {
  tr: {
    id: 'GITSIS-ID (değiştirmeyin)',
    col: 'Sütun',
    key: 'Anahtar',
    editable: 'Düzenlenebilir',
    note: 'Açıklama',
    yes: 'Evet',
    no: 'Hayır',
    readOnly: 'Salt okunur: Excel’de değiştirmek etkisizdir.',
    editableNote: 'Excel’de düzenlenip geri yüklenebilir.',
    description: 'Açıklama zengin metindir; düzenleyicide değiştirilir.',
    parts: ['Kaynak satır', 'ID', 'Parça', 'Açıklama'],
    tooLarge: 'Excel çıktısı boyut sınırını aşıyor. Daha az satır veya sütun seçin.',
    cellLimit: 'Bir hücre Excel metin sınırını aşıyor. İlgili sütunu seçimden çıkarın.',
  },
  en: {
    id: 'GITSIS-ID (do not change)',
    col: 'Column',
    key: 'Key',
    editable: 'Editable',
    note: 'Note',
    yes: 'Yes',
    no: 'No',
    readOnly: 'Read-only: editing it in Excel has no effect.',
    editableNote: 'Can be edited in Excel and uploaded back.',
    description: 'The description is rich text; change it in the editor.',
    parts: ['Source row', 'ID', 'Part', 'Description'],
    tooLarge: 'The Excel export exceeds the size limit. Select fewer rows or columns.',
    cellLimit: 'A cell exceeds the Excel text limit. Deselect the affected column.',
  },
};

// --- Sutun katalogu ---------------------------------------------------------
const CODE_HEADER = 'ID';
const TRACE_COLS = new Set(['traceUp', 'traceDown', 'traceTests', 'linksUp', 'linksDown']);
const SIMPLE_COLS = {
  code: { editable: false },
  title: { editable: true, field: 'title' },
  description: { editable: false },
  type: { editable: false },
  field: { editable: true, field: 'field' },
  status: { editable: false },
  approvalStatus: { editable: false },
  clearanceLevel: { editable: false },
  assignees: { editable: false },
  component: { editable: false },
  links: { editable: false },
  plannedMethod: { editable: true, field: 'plannedVerificationMethod', only: 'requirement' },
  verificationMethod: { editable: true, field: 'verificationMethod', only: 'testcase' },
  verificationStatus: { editable: false, only: 'testcase' },
  // Adim 10 (5b kalani): etkin yasam dongusu durumu (salt okunur; durum gecisle degisir).
  workflowState: { editable: false },
};

/** Istemcinin istedigi sutunlari dogrular: bilinmeyenleri atar, oznitelik anahtarlarini tanimlarla eslestirir. */
function resolveColumns(requested, entityType, defs) {
  const out = [];
  const seen = new Set();
  for (const c of Array.isArray(requested) ? requested : []) {
    const key = String(c?.key || '');
    const label = String(c?.label || key).slice(0, 120);
    if (!key || seen.has(key)) continue;
    if (key.startsWith('attr:')) {
      const def = defs.find((d) => `attr:${d.key}` === key);
      if (def) {
        seen.add(key);
        out.push({ key, label: label || def.label, editable: true, attr: def });
      }
      continue;
    }
    if (TRACE_COLS.has(key)) {
      seen.add(key);
      out.push({ key, label, editable: false });
      continue;
    }
    const base = SIMPLE_COLS[key];
    if (!base || (base.only && base.only !== entityType)) continue;
    seen.add(key);
    // Sahip kararı 9: Excel'de kimlik sütununun başlığı her zaman "ID"dir (arayüz başlığı "Kod" kalsa da).
    // Geri okuma başlığa değil "Sütunlar" sayfasındaki anahtara bakar; eski "Kod" başlıklı dosyalar okunur.
    out.push({ key, label: key === 'code' ? CODE_HEADER : label, editable: base.editable, field: base.field });
  }
  // Kimlik sutunu her zaman var (eslesme yedegi); basa konur.
  if (!seen.has('code')) out.unshift({ key: 'code', label: CODE_HEADER, editable: false });
  return out;
}

// --- Deger bicimleri (disa aktarma ve karsilastirma ayni islevi kullanir) -------------------
function methodLabel(k, lang) {
  return k ? plannedMethodsLabel(k, lang) || k : '';
}
function attrDisplay(def, value, lang) {
  if (value === undefined || value === null) return '';
  if (def.dataType === 'boolean') return value === true ? TXT[lang].yes : value === false ? TXT[lang].no : '';
  if (def.dataType === 'select') {
    const labelOf = (v) => {
      const label = (def.options || []).find((o) => o.value === v)?.label ?? v;
      return label === v ? xlsxPriorityLabel(def, v, lang) : label;
    };
    return Array.isArray(value) ? value.map(labelOf).join('; ') : labelOf(value);
  }
  if (def.dataType === 'date' && typeof value === 'string') return value.slice(0, 10);
  if (Array.isArray(value)) return value.join('; ');
  return String(tadVisibleText(value));
}
// Durum adlari arayuz dilinde (arayuzdeki rozet adlariyla ayni): Ingilizce ham deger Excel'e sizmaz.
const APPROVAL_LABELS = {
  Pending: { tr: 'Beklemede', en: 'Pending' },
  Approved: { tr: 'Onaylandı', en: 'Approved' },
  Rejected: { tr: 'Reddedildi', en: 'Rejected' },
};
const REQ_STATUS_LABELS = {
  Unverifiable: { tr: 'Test yok', en: 'No test' },
  'In Review': { tr: 'Doğrulanmayı bekliyor', en: 'Awaiting verification' },
  Approved: { tr: 'Doğrulandı', en: 'Verified' },
  Rejected: { tr: 'Doğrulama başarısız', en: 'Verification failed' },
};
const VERIFICATION_LABELS = {
  'Not Run': { tr: 'Koşulmadı', en: 'Not run' },
  Passed: { tr: 'Geçti', en: 'Passed' },
  Failed: { tr: 'Kaldı', en: 'Failed' },
  Blocked: { tr: 'Engellendi', en: 'Blocked' },
  Stale: { tr: 'Eskidi', en: 'Stale' },
};
const labelOfValue = (map, v, lang) => (v == null || v === '' ? '' : (map[v]?.[lang] ?? v));
const toCell = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? v : String(v));

function valueOf(col, row, ctx) {
  const { lang } = ctx;
  if (col.attr) return attrDisplay(col.attr, (row.attributes || {})[col.attr.key], lang);
  switch (col.key) {
    case 'code':
      return row.text_id;
    case 'title':
      return row.title || '';
    case 'description':
      return plainText(row.description || '');
    case 'type':
      return row.type;
    case 'field':
      return row.field || '';
    case 'status':
      return ctx.entityType === 'testcase'
        ? labelOfValue(VERIFICATION_LABELS, row.verificationStatus, lang)
        : (ctx.trace.get(row.id)?.tests?.length ?? 0) === 0
          ? labelOfValue(REQ_STATUS_LABELS, 'Unverifiable', lang)
          : labelOfValue(REQ_STATUS_LABELS, row.status, lang);
    case 'approvalStatus':
      return labelOfValue(APPROVAL_LABELS, row.approvalStatus, lang);
    case 'clearanceLevel':
      return row.clearanceLevel;
    case 'assignees':
      return (ctx.assignees.get(row.id) || []).map((id) => ctx.userNames.get(id) || id).join('; ');
    case 'component':
      return ctx.componentNames.get(row.componentId) || '';
    case 'plannedMethod':
      return methodLabel(row.plannedVerificationMethod, lang);
    case 'verificationMethod':
      return row.verificationMethod || '';
    case 'workflowState': {
      const st = ctx.states?.get(row.id);
      return st ? (lang === 'en' && st.nameEn) || st.name : '';
    }
    case 'verificationStatus':
      return lang === 'tr'
        ? labelOfValue(VERIFICATION_LABELS, row.verificationStatus, lang)
        : row.verificationStatus || '';
    case 'links':
      return (ctx.trace.get(row.id)?.all ?? 0) || 0;
    case 'traceUp':
    case 'linksUp':
      return (ctx.trace.get(row.id)?.up || []).join('; ');
    case 'traceDown':
    case 'linksDown':
      return (ctx.trace.get(row.id)?.down || []).join('; ');
    case 'traceTests':
      return (ctx.trace.get(row.id)?.tests || []).join('; ');
    default:
      return '';
  }
}

/** Bir dilim satirin iz kod listeleri (toplu sorgu; satir basina istek yok). */
async function traceFor(pid, entityType, rows) {
  const ids = rows.map((r) => r.id);
  const links = await prisma.traceabilityLink.findMany({
    where: {
      projectId: pid,
      type: { in: [TREE_LINK_TYPE, VERIFICATION_LINK_TYPE] },
      OR: [{ fromId: { in: ids } }, { toId: { in: ids } }],
    },
    select: { fromId: true, toId: true, type: true, clearanceLevel: true },
  });
  const otherIds = [...new Set(links.flatMap((l) => [l.fromId, l.toId]))].filter((x) => !ids.includes(x));
  const [reqs, tests] = await Promise.all([
    prisma.requirement.findMany({
      where: { projectId: pid, id: { in: [...otherIds, ...ids] } },
      select: { id: true, text_id: true, clearanceLevel: true },
    }),
    prisma.testCase.findMany({
      where: { projectId: pid, id: { in: [...otherIds, ...ids] } },
      select: { id: true, text_id: true, clearanceLevel: true },
    }),
  ]);
  const ends = new Map([...reqs, ...tests].map((x) => [x.id, x]));
  const out = new Map(
    ids.map((id) => [id, { up: [], down: [], tests: [], all: 0, levels: { up: 1, down: 1, tests: 1 } }]),
  );
  // Yalnız hücreye yazılan bağın derecesi tutulur. Okunamayan ucun kodu da derecesi de çıktıya girmez.
  const put = (entry, side, link, endId) => {
    const end = ends.get(endId);
    if (!entry || !end?.text_id) return;
    entry[side].push(end.text_id);
    entry.levels[side] = Math.max(entry.levels[side], link.clearanceLevel, end.clearanceLevel);
  };
  for (const l of links) {
    const from = out.get(l.fromId);
    const to = out.get(l.toId);
    // Verifies: from = gereksinim, to = test. Testin "ust" izi = dogruladigi gereksinimler.
    put(from, l.type === TREE_LINK_TYPE ? 'down' : 'tests', l, l.toId);
    put(to, 'up', l, l.fromId);
  }
  for (const v of out.values()) {
    for (const k of ['up', 'down', 'tests']) v[k].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    v.all = v.up.length + v.down.length + v.tests.length;
  }
  return out;
}

const TRACE_SIDES = {
  traceUp: ['up'],
  linksUp: ['up'],
  traceDown: ['down'],
  linksDown: ['down'],
  traceTests: ['tests'],
  links: ['up', 'down', 'tests'],
};

/** Bir partinin hücrelerine yazılan içeriğin en yüksek derecesi. */
async function batchMarking(pid, rows, cols, ctx, perms) {
  let level = 1;
  const raise = (n) => {
    if (n > level) level = n;
  };
  const sides = [...new Set(cols.flatMap((c) => TRACE_SIDES[c.key] || []))];
  const htmls = [];
  for (const row of rows) {
    raise(row.clearanceLevel);
    for (const side of sides) raise(ctx.trace.get(row.id)?.levels[side] ?? 1);
    for (const c of cols) {
      if (c.key === 'description') htmls.push(row.description);
      else if (c.attr) htmls.push(tadHtml(row.attributes?.[c.attr.key]));
    }
  }
  const rich = htmls.filter(Boolean);
  // Metindeki atıf hedefin kodunu yazar. Kaynağı bilinmeyen veri isteğin üst sınırına çıkarır.
  if (rich.some(hasUnknownRichData)) raise(currentClearance() ?? level);
  raise((await richRefsClearance(prisma, pid, collectRichRefs(rich), perms, { files: false })).references);
  return level;
}

async function loadCtx(pid, entityType, rows, cols, lang, shared) {
  const needAssignees = cols.some((c) => c.key === 'assignees');
  const needTrace = cols.some(
    (c) => TRACE_COLS.has(c.key) || c.key === 'links' || (c.key === 'status' && entityType === 'requirement'),
  );
  const assignees = needAssignees
    ? await getAssigneeIdsMap(
        prisma,
        entityType,
        rows.map((r) => r.id),
      )
    : new Map();
  if (needAssignees) {
    const missing = [...new Set([...assignees.values()].flat())].filter((id) => !shared.userNames.has(id));
    if (missing.length) {
      const users = await prisma.user.findMany({
        where: { id: { in: missing } },
        select: { id: true, name: true, username: true },
      });
      for (const u of users) shared.userNames.set(u.id, u.name || u.username);
    }
  }
  return {
    lang,
    entityType,
    assignees,
    userNames: shared.userNames,
    componentNames: shared.componentNames,
    trace: needTrace ? await traceFor(pid, entityType, rows) : new Map(),
    states: cols.some((c) => c.key === 'workflowState')
      ? await effectiveStateMap(prisma, pid, entityType, rows)
      : new Map(),
  };
}

async function readRows(pid, entityType, ids, typeWhere) {
  const model = entityType === 'requirement' ? prisma.requirement : prisma.testCase;
  const rows = await model.findMany({ where: { projectId: pid, id: { in: ids }, ...(typeWhere || {}) } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

function assertEntity(entityType) {
  if (!ENTITY.includes(entityType))
    throw bad('entityType değeri requirement veya testcase olmalıdır.', 400, 'INVALID_FIELD');
}

// ---------------------------------------------------------------------------
//  Disa aktarma
// ---------------------------------------------------------------------------
// Satır sırası Excel'de değişebilir. Salt okunur başvuruyu sabit madde koduyla eşleştir.
const descriptionRef = (lang, code) => `${SHEET_NAMES[lang].long} → ID ${code}`;

function* descriptionParts(text) {
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + MAX_CELL_CHARS, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    yield text.slice(start, end);
    start = end;
  }
}

async function exportView(req, res) {
  const pid = req.params.pid;
  const b = req.body || {};
  assertEntity(b.entityType);
  const entityType = b.entityType;
  const lang = b.lang === 'en' ? 'en' : 'tr';
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.filter((x) => typeof x === 'string' && x))] : [];
  if (!ids.length) throw bad('Dışa aktarılacak satır yok.', 400, 'INVALID_FIELD');
  if (ids.length > VIEW_EXPORT_MAX)
    throw bad(
      `En fazla ${VIEW_EXPORT_MAX} satır dışa aktarılabilir. Seçimi filtreyle daraltın.`,
      413,
      'EXPORT_TOO_LARGE',
    );
  const defs = await listDefs(prisma, pid, entityType);
  const cols = resolveColumns(b.columns, entityType, defs);
  const typeWhere = await readTypeWhere(prisma, req, entityType);
  const perms = await userPermissions(prisma, req);
  const [project, components] = await Promise.all([
    prisma.project.findUnique({ where: { id: pid }, select: { name: true } }),
    prisma.component.findMany({ where: { projectId: pid }, select: { id: true, name: true } }),
  ]);
  const shared = { userNames: new Map(), componentNames: new Map(components.map((c) => [c.id, c.name])) };
  const names = SHEET_NAMES[lang];
  const t = TXT[lang];

  // Sayfa listesi akış başlamadan kesinleşmeli. Yetkili satırları bir kez oku,
  // yalnızca seçilen hücreleri geri yüklemenin metin bütçesi içinde sakla.
  const exported = [];
  const rows = [];
  const parts = [];
  let marking = 1;
  let remaining = VIEW_TEXT_MAX_BYTES;
  const storeRow = (target, cells) => {
    const data = Buffer.from(JSON.stringify(cells));
    remaining -= data.length;
    if (remaining < 0) throw bad(t.tooLarge, 413, 'EXPORT_TOO_LARGE');
    target.push(data);
  };
  if (cols.length + 1 > 16384) throw bad(t.tooLarge, 413, 'EXPORT_TOO_LARGE');
  for (let i = 0; i < ids.length; i += CHUNK) {
    if (res.destroyed) return;
    const batch = await readRows(pid, entityType, ids.slice(i, i + CHUNK), typeWhere);
    const ctx = await loadCtx(pid, entityType, batch, cols, lang, shared);
    marking = Math.max(marking, await batchMarking(pid, batch, cols, ctx, perms));
    for (const r of batch) {
      const key = `${r.id}|${r.version}`;
      const cells = [key];
      for (const c of cols) {
        let value = toCell(valueOf(c, r, ctx));
        if (typeof value === 'string' && value.length > MAX_CELL_CHARS) {
          if (c.key !== 'description') throw bad(`${t.cellLimit} (${c.label})`, 413, 'EXPORT_CELL_TOO_LONG');
          let index = 0;
          for (const part of descriptionParts(value)) {
            if (parts.length >= 1048575) throw bad(t.tooLarge, 413, 'EXPORT_TOO_LARGE');
            storeRow(parts, [rows.length + 2, r.text_id, ++index, part]);
          }
          value = descriptionRef(lang, r.text_id);
        }
        cells.push(value);
      }
      storeRow(rows, cells);
      exported.push(key);
    }
  }

  // Denetim kaydı dosyadan önce, çıktının derecesiyle yazılır. Yazılamazsa dosya üretilmez.
  assertClearance(marking);
  await withAccessScope(marking, async () => {
    await audit(prisma, pid, {
      action: 'EXPORT',
      entityType,
      actor: actorOf(req),
      field: 'xlsx',
      clearanceLevel: marking,
      newValue: auditValue({ view: true, rows: exported.length, marking, columns: cols.map((c) => c.key) }),
      message: `Görünüm Excel’e aktarıldı: ${exported.length} satır, ${cols.length} sütun (${entityType}).`,
    });
  });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Classification-Level', String(marking));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${safeFileName(`${project?.name || 'gitsis'}_${entityType === 'requirement' ? 'gereksinimler' : 'testler'}`)}_${localDay()}.xlsx"`,
  );
  const sheets = [names.view, names.columns, names.scope];
  if (parts.length) sheets.push(names.long);
  const xlsx = new XlsxStreamWriter(res, sheets, { [names.scope]: 'hidden' });
  await xlsx.start();
  const headerStyle = [
    XLSX_STYLE.HEADER_NAVY,
    ...cols.map((c) => (c.editable ? XLSX_STYLE.HEADER_BLUE : XLSX_STYLE.HEADER_NAVY)),
  ];
  const cellStyle = [XLSX_STYLE.DEFAULT, ...cols.map((c) => (c.editable ? XLSX_STYLE.UNLOCKED : XLSX_STYLE.READONLY))];
  const widths = [
    10,
    ...cols.map((c) => (c.key === 'title' ? 46 : c.key === 'description' ? 60 : c.key === 'code' ? 18 : 22)),
  ];
  const mark = MARKS[lang];
  const banner = markText(mark, marking);
  const viewOpts = { widths, hiddenCols: [0], freezeHeader: true, protect: true, banner };
  await xlsx.addSheet(names.view, viewOpts, async (sheet) => {
    await sheet.addRow([t.id, ...cols.map((c) => c.label)], headerStyle);
    for (const row of rows) await sheet.addRow(JSON.parse(row.toString()), cellStyle);
  });
  await xlsx.addSheet(names.columns, { widths: [30, 22, 16, 70, 30], freezeHeader: true, banner }, async (sheet) => {
    // Derece yalnız başlık satırına yazılır. Geri yükleme sonraki her satırı sütun tanımı sayar.
    const level = `${mark.marking}: ${markLabel(mark, marking)}`;
    await sheet.addRow([t.col, t.key, t.editable, t.note, level], XLSX_STYLE.HEADER_BLUE);
    for (const c of cols) {
      const note = c.key === 'description' ? t.description : c.editable ? t.editableNote : t.readOnly;
      await sheet.addRow([c.label, c.key, c.editable ? t.yes : t.no, note]);
    }
  });
  await xlsx.addSheet(names.scope, { widths: [60, 16, 40, 30], banner }, async (sheet) => {
    await sheet.addRow([FORMAT, entityType, pid, new Date().toISOString()]);
    for (const v of exported) await sheet.addRow([v]);
  });
  if (parts.length) {
    const opts = { widths: [18, 22, 12, 90], freezeHeader: true, protect: true, banner };
    await xlsx.addSheet(names.long, opts, async (sheet) => {
      await sheet.addRow(t.parts, XLSX_STYLE.HEADER_BLUE);
      for (const part of parts) await sheet.addRow(JSON.parse(part.toString()), XLSX_STYLE.WRAPPED);
    });
  }
  await xlsx.finish();
}

// ---------------------------------------------------------------------------
//  Excel'den guncelle: okuma + fark
// ---------------------------------------------------------------------------
const readOpts = { headerRow: 1, maxRows: VIEW_EXPORT_MAX, maxBytes: VIEW_TEXT_MAX_BYTES };

function readWorkbook(file) {
  if (!file?.buffer?.length) throw bad('Bir Excel dosyası seçin.', 400, 'INVALID_FIELD');
  let names;
  try {
    names = XLSX.read(file.buffer, { type: 'buffer', bookSheets: true }).SheetNames;
  } catch {
    throw bad('Dosya okunamadı. Geçerli ve şifresiz bir .xlsx dosyası seçin.', 400, 'INVALID_FILE');
  }
  if (!names || names.length < 3)
    throw bad('Bu dosya GITSIS’in “Görünümü Excel’e aktar” işlemiyle oluşturulmamış.', 400, 'NOT_A_VIEW_EXPORT');
  const scope = parseRequirementTable(file, names[2], readOpts);
  if (scope.headers[0] !== FORMAT)
    throw bad('Bu dosya GITSIS’in “Görünümü Excel’e aktar” işlemiyle oluşturulmamış.', 400, 'NOT_A_VIEW_EXPORT');
  const view = parseRequirementTable(file, names[0], readOpts);
  const meta = parseRequirementTable(file, names[1], { ...readOpts, maxRows: 500 });
  return {
    view,
    meta,
    scope: {
      entityType: scope.headers[1],
      projectId: scope.headers[2],
      ids: scope.rows.map((r) => String(r.cells[0] || '').split('|')[0]).filter(Boolean),
    },
  };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const norm = (v) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** Bir satirin dosyadaki duzenlenebilir hucrelerinden `set` ve gostermelik farklari uretir. */
function diffRow(entityType, current, cells, cols, lang, ctx) {
  const set = {};
  const changes = [];
  const ignored = [];
  const errors = [];
  cols.forEach((c, i) => {
    const raw = String(cells[i + 1] ?? '').trim();
    const value = valueOf(c, current, ctx);
    const shown = norm(
      c.key === 'description' && value.length > MAX_CELL_CHARS ? descriptionRef(lang, current.text_id) : value,
    );
    if (!c.editable) {
      // Salt okunur: dosyadaki deger farkliysa yok sayilir ve bildirilir (kod sutunu eslesme anahtaridir).
      if (c.key !== 'code' && norm(raw) !== shown && !(raw === '' && shown === '')) ignored.push(c.label);
      return;
    }
    if (c.attr) {
      const def = c.attr;
      const stored = (current.attributes || {})[def.key] ?? null;
      // A cell holds visible text only. Formatting, pictures and tables are changed
      // in the editor, never replaced by the plain text of a returned workbook.
      if (tadHtml(stored) !== null) {
        if (norm(raw) !== shown && raw !== stored.trim()) ignored.push(c.label);
        return;
      }
      let next;
      try {
        const cand = raw === '' ? null : normalizeCellForDef(def, raw);
        next = validateAndMergeAttributes([{ ...def, required: false }], { [def.key]: cand }, {})[def.key] ?? null;
      } catch (e) {
        errors.push({ field: c.label, message: e.message });
        return;
      }
      const prev = stored;
      const eqPrev =
        def.dataType === 'date' && typeof prev === 'string' && typeof next === 'string'
          ? prev.slice(0, 10) === next.slice(0, 10)
          : same(prev, next);
      if (!eqPrev && !(prev === null && next === null)) {
        set.attributes = { ...(set.attributes || {}), [def.key]: next };
        changes.push({
          field: `attributes.${def.key}`,
          label: c.label,
          oldValue: shown || null,
          newValue: raw || null,
        });
      }
      return;
    }
    if (c.field === 'plannedVerificationMethod') {
      let next;
      try {
        next = normalizePlannedMethod(raw === '' ? null : raw);
      } catch (e) {
        errors.push({ field: c.label, message: e.message });
        return;
      }
      if ((current.plannedVerificationMethod ?? null) !== (next ?? null)) {
        set.plannedVerificationMethod = next ?? null;
        changes.push({
          field: c.field,
          label: c.label,
          oldValue: shown || null,
          newValue: methodLabel(next, lang) || null,
        });
      }
      return;
    }
    if (c.field === 'verificationMethod') {
      const next = VERIFICATION_METHODS.find((m) => m.toLowerCase() === raw.toLowerCase());
      if (raw === '' || !next) {
        if (raw !== '')
          errors.push({ field: c.label, message: `Doğrulama yöntemi geçersiz (${VERIFICATION_METHODS.join(' | ')}).` });
        return;
      }
      if (current.verificationMethod !== next) {
        set.verificationMethod = next;
        changes.push({ field: c.field, label: c.label, oldValue: shown || null, newValue: next });
      }
      return;
    }
    // title / field: duz metin
    if (norm(raw) !== shown) {
      set[c.field] = raw === '' ? (c.field === 'field' ? null : '') : raw;
      changes.push({ field: c.field, label: c.label, oldValue: shown || null, newValue: raw || null });
    }
  });
  return { set, changes, ignored, errors };
}

async function analyse(req, pid, file) {
  const { view, meta, scope } = readWorkbook(file);
  if (scope.projectId !== pid) throw bad('Bu dosya başka bir projeye ait.', 400, 'WRONG_PROJECT');
  assertEntity(scope.entityType);
  const entityType = scope.entityType;
  const lang = /^Görünüm$/.test(view.sheetName) ? 'tr' : 'en';
  const defs = await listDefs(prisma, pid, entityType);
  // Sutun anahtarlari: sayfa 2'nin (Sutun, Anahtar, ...) sirasi; baslik sirasiyla ayni olmali.
  const keys = meta.rows.map((r) => String(r.cells[1] || ''));
  const labels = meta.rows.map((r) => String(r.cells[0] || ''));
  const cols = resolveColumns(
    keys.map((k, i) => ({ key: k, label: labels[i] })),
    entityType,
    defs,
  );
  if (cols.length !== keys.length)
    throw bad('Sütun tanımları bu sürümle uyumsuz. Dosyayı yeniden dışa aktarın.', 400, 'COLUMNS_MISMATCH');
  if (view.headers.length < cols.length + 1)
    throw bad('Sütun sayısı tanımla uyuşmuyor. Dosyayı yeniden dışa aktarın.', 400, 'COLUMNS_MISMATCH');

  const typeWhere = await readTypeWhere(prisma, req, entityType);
  const model = entityType === 'requirement' ? prisma.requirement : prisma.testCase;
  const codeIdx = cols.findIndex((c) => c.key === 'code') + 1;
  const fileRows = view.rows.map((r) => {
    const [id, version] = String(r.cells[0] || '').split('|');
    return {
      number: r.number,
      id: id || null,
      version: Number(version) || null,
      cells: r.cells,
      code: codeIdx ? String(r.cells[codeIdx] || '').trim() : '',
    };
  });
  const ids = [...new Set(fileRows.map((r) => r.id).filter(Boolean))];
  const codes = [...new Set(fileRows.filter((r) => !r.id && r.code).map((r) => r.code))];
  const current = new Map();
  for (let i = 0; i < ids.length; i += CHUNK) {
    for (const row of await model.findMany({
      where: { projectId: pid, id: { in: ids.slice(i, i + CHUNK) }, ...(typeWhere || {}) },
    }))
      current.set(row.id, row);
  }
  const byCode = new Map();
  for (let i = 0; i < codes.length; i += CHUNK) {
    for (const row of await model.findMany({
      where: { projectId: pid, text_id: { in: codes.slice(i, i + CHUNK) }, ...(typeWhere || {}) },
    }))
      byCode.set(row.text_id, row);
  }
  const rowsOut = [];
  const candidates = [];
  const components = await prisma.component.findMany({ where: { projectId: pid }, select: { id: true, name: true } });
  const shared = { userNames: new Map(), componentNames: new Map(components.map((c) => [c.id, c.name])) };
  // Salt okunur sutun karsilastirmasi icin iz / atama baglami: dilimler halinde TOPLU yuklenir (satir basina istek yok).
  const matched = fileRows
    .map((fr) => (fr.id ? current.get(fr.id) : fr.code ? byCode.get(fr.code) : null))
    .filter(Boolean);
  const ctx = {
    lang,
    entityType,
    assignees: new Map(),
    userNames: shared.userNames,
    componentNames: shared.componentNames,
    trace: new Map(),
    states: new Map(),
  };
  for (let i = 0; i < matched.length; i += CHUNK) {
    const c = await loadCtx(pid, entityType, matched.slice(i, i + CHUNK), cols, lang, shared);
    for (const [k, v] of c.assignees) ctx.assignees.set(k, v);
    for (const [k, v] of c.trace) ctx.trace.set(k, v);
    for (const [k, v] of c.states) ctx.states.set(k, v);
  }
  const titleIdx = cols.findIndex((c) => c.key === 'title') + 1;
  let unchanged = 0;
  const present = new Set();
  for (const fr of fileRows) {
    const cur = fr.id ? current.get(fr.id) : fr.code ? byCode.get(fr.code) : null;
    const fileTitle = titleIdx ? String(fr.cells[titleIdx] || '') : '';
    if (!cur) {
      if (fr.id || fr.code)
        rowsOut.push({ row: fr.number, status: 'unknown', textId: fr.code || null, title: fileTitle });
      else rowsOut.push({ row: fr.number, status: 'new', title: fileTitle });
      continue;
    }
    present.add(cur.id);
    const d = diffRow(entityType, cur, fr.cells, cols, lang, ctx);
    const base = { row: fr.number, id: cur.id, textId: cur.text_id, title: cur.title || '', version: cur.version };
    if (d.errors.length) {
      rowsOut.push({ ...base, status: 'invalid', errors: d.errors, ignored: d.ignored });
      continue;
    }
    if (!Object.keys(d.set).length) {
      if (d.ignored.length) rowsOut.push({ ...base, status: 'unchanged', ignored: d.ignored });
      else unchanged += 1;
      continue;
    }
    candidates.push({ fr, cur, d, base });
  }
  return { entityType, cols, rowsOut, candidates, unchanged, present, scopeIds: scope.ids, typeWhere, model };
}

async function runCandidates(req, pid, a, { dryRun, selected, changeNote }) {
  const picked = a.candidates.filter((c) => !selected || selected.has(c.fr.number));
  if (picked.length > VIEW_UPDATE_APPLY_MAX)
    throw bad(`En fazla ${VIEW_UPDATE_APPLY_MAX} değişen satır uygulanabilir. Dosyayı bölün.`, 413, 'BULK_TOO_LARGE');
  if (!picked.length) return { batchId: null, results: [], counts: null };
  const out = await runBulkUpdate(req, pid, {
    entityType: a.entityType,
    items: picked.map((c) => ({ id: c.cur.id, version: c.fr.version ?? undefined, set: c.d.set })),
    dryRun,
    changeNote,
    label: 'excel',
    max: VIEW_UPDATE_APPLY_MAX,
    autoLink: false,
  });
  return { ...out, picked };
}

const STATUS_OF_SKIP = {
  VERSION_CONFLICT: 'conflict',
  APPROVAL_LOCKED: 'locked',
  ITEM_LOCKED: 'locked',
  PERMISSION_DENIED: 'not_permitted',
  NOT_FOUND: 'unknown',
};

function viewResult(c, r) {
  const base = { ...c.base, ignored: c.d.ignored };
  if (r.status === 'skipped') {
    return {
      ...base,
      status: STATUS_OF_SKIP[r.code] || 'invalid',
      code: r.code,
      message: r.message,
      holder: r.holder ?? null,
      currentVersion: r.currentVersion ?? null,
      changes: c.d.changes,
    };
  }
  if (r.status === 'unchanged') return { ...base, status: 'unchanged' };
  return { ...base, status: r.status === 'changed' ? 'changed' : 'will_change', changes: c.d.changes };
}

async function missingRows(pid, a) {
  const missing = a.scopeIds.filter((id) => !a.present.has(id) && !a.rowsOut.some((r) => r.id === id));
  if (!missing.length) return [];
  const rows = [];
  for (let i = 0; i < missing.length; i += CHUNK)
    rows.push(
      ...(await a.model.findMany({
        where: { projectId: pid, id: { in: missing.slice(i, i + CHUNK) }, ...(a.typeWhere || {}) },
        select: { id: true, text_id: true, title: true },
      })),
    );
  return rows.map((r) => ({ id: r.id, textId: r.text_id, title: r.title || '' }));
}

export function viewExportRouter() {
  const r = express.Router({ mergeParams: true });
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 16 * 1024 * 1024, fields: 10, fieldSize: 256 * 1024, files: 1 },
  });
  const one = (req, res, next) =>
    upload.single('file')(req, res, (err) =>
      err
        ? res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
            error:
              err.code === 'LIMIT_FILE_SIZE' ? 'Dosya 16 MB boyut sınırını aşıyor.' : 'Dosya yükleme isteği okunamadı.',
            code: err.code === 'LIMIT_FILE_SIZE' ? 'LIMIT_FILE_SIZE' : 'INVALID_UPLOAD',
          })
        : next(),
    );

  r.post('/export/view', wrap(exportView));

  r.post(
    '/import/view-update/preview',
    one,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const a = await analyse(req, pid, req.file);
      const run = await runCandidates(req, pid, a, { dryRun: true });
      const byId = new Map((run.results || []).map((x) => [x.id, x]));
      const rows = [...a.rowsOut, ...(run.picked || []).map((c) => viewResult(c, byId.get(c.cur.id)))].sort(
        (x, y) => x.row - y.row,
      );
      const unchangedFromRun = rows.filter((x) => x.status === 'unchanged' && !x.ignored?.length).length;
      const shown = rows.filter((x) => x.status !== 'unchanged' || x.ignored?.length);
      const missing = await missingRows(pid, a);
      const count = (s) => rows.filter((x) => x.status === s).length;
      res.set('Cache-Control', 'no-store').json({
        entityType: a.entityType,
        columns: a.cols.map((c) => ({ key: c.key, label: c.label, editable: c.editable })),
        counts: {
          changed: count('will_change'),
          unchanged: a.unchanged + unchangedFromRun,
          conflict: count('conflict'),
          locked: count('locked'),
          notPermitted: count('not_permitted'),
          unknown: count('unknown'),
          invalid: count('invalid'),
          new: count('new'),
          missing: missing.length,
        },
        rows: shown,
        missing,
      });
    }),
  );

  r.post(
    '/import/view-update/apply',
    one,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      let selectedRows;
      try {
        selectedRows = JSON.parse(req.body?.selectedRows || '[]');
      } catch {
        throw bad('selectedRows değeri geçersiz.', 400, 'INVALID_FIELD');
      }
      if (!Array.isArray(selectedRows) || !selectedRows.length)
        throw bad('Uygulanacak satırları seçin.', 400, 'INVALID_FIELD');
      const a = await analyse(req, pid, req.file);
      const run = await runCandidates(req, pid, a, {
        dryRun: false,
        selected: new Set(selectedRows.map(Number)),
        changeNote: req.body?.changeNote || undefined,
      });
      const byId = new Map((run.results || []).map((x) => [x.id, x]));
      res.json({
        batchId: run.batchId || randomUUID(),
        counts: run.counts,
        rows: (run.picked || []).map((c) => viewResult(c, byId.get(c.cur.id))),
      });
    }),
  );

  return r;
}
