// ============================================================================
//  linkMatrixRoutes.js — V6 "Bağ matrisi" uçları (plan 3.2; /api/projects/:pid altında).
//
//    GET  /reports/link-matrix/catalogue  okunabilir sütunlar, hazır görünümler, bağ tipleri,
//                                         öznitelikler, belge tipi adları
//    POST /reports/link-matrix            satırlar (sayfalı JSON)
//    POST /reports/link-matrix/export     XLSX / DOCX (yalnız seçilen sütunlar, seçilen sırada)
//
//  Satır ve hücre üretimi saf çekirdektedir (linkMatrix.js, matrixColumns.js,
//  matrixPresets.js); dosya yazımı matrixWriter.js'tedir. Bu dosya yalnız kapıyı,
//  toplu okumaları ve yanıt biçimini tutar:
//
//  Kapı (plan 3.8 kural 1): istek TEK bir RepeatableRead transaction + withMatrixReadScope
//  içinde çalışır (/reports/verification-matrix ile aynı): sistem yöneticisi rolü
//  (User.roleKey 'admin') REDDEDİLİR, okuma izinleri anlık görüntüdeki rolle kesiştirilir,
//  gizlilik = min(istek, kullanıcı). Grafik bir kez, aynı tx ve izinlerle okunur; gizli,
//  çöpteki ya da okuma izni olmayan öğe hiç gelmez (sayı / kimlik / yer tutucu yok).
//  Proje yalıtımı app.param('pid') korumasındadır.
//
//  Uyum sütun ailesi (Uyum durumu / Gerekçe / Açıklama / Sorumlu / Uyarılar / Son
//  güncelleme, "Uyum değerlendirilmedi" eksiği ve uyum süzgeçleri) req-user OKUMA izni
//  ister (bugünkü /compliance kapısı): yoksa katalogda yoktur, açıkça istenirse
//  403 MATRIX_COLUMN_FORBIDDEN { columns } (teslim dosyası sütunu sessizce düşürmez).
//
//  Dışa aktarım: satır tavanı EXPORT_MAX_ROWS (413 EXPORT_ROW_LIMIT), damga = seçilen
//  sütunlara katkıda bulunan her öğenin, düğümünün ve adı geçen belgenin EN YÜKSEK
//  etiketi (linkMatrix.matrixMarking) + kapsam belgeleri; TEK EXPORT denetim satırı
//  (entityType 'link-matrix'; içerik yok, doğrulama etkinliği varsa yalnız { format }).
//  Dosya salt okunurdur; istemcinin gönderdiği hücre değeri hiçbir yerde kullanılmaz.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, actorOf, auditValue, safeFileName } from './chainCommon.js';
import { loadProjectGraph } from './chainGraph.js';
import { myDocuments } from './requirementParents.js';
import { attachVersions, pageOf, PAGE_LIMIT_MAX } from './chainReports.js';
import { COMPLIANCE_LABELS, complianceLabels } from './compliance.js';
import { getModel } from './dataModel.js';
import { localDay } from './localTime.js';
import { featuresOf } from './docTypeFeatures.js';
import { filterReadableTypes } from './documentTypeAccess.js';
import { buildMatrix, matrixMarking, matrixSummary, rowView } from './linkMatrix.js';
import {
  catalogueColumns,
  columnLabel,
  COLUMN_GROUPS,
  GAP_KEYS,
  graphOptionsFor,
  MAX_COLUMNS,
  resolveColumns,
} from './matrixColumns.js';
import { PRESETS, PRESET_KEYS, presetOf, effectiveSpec, exportColumnsOf, presetView } from './matrixPresets.js';
import { EXPORT_FORMATS, fileStemOf, writeMatrix } from './matrixWriter.js';
import { allowedTypes, permits, userPermissions } from './permissions.js';
import { EXPORT_LIMITS } from './traceability.js';
import { openDefectCounts } from './verification.js';
import { tbdItemIds } from './docInsights.js';
import { withMatrixReadScope } from './verificationActivityAccess.js';
import { loadVerificationActivityCoverage } from './verificationActivityCoverage.js';
import { effectiveStateMap, lifecycleInUse } from './workflowRoutes.js';

export const MATRIX_NAV_KEY = 'link-matrix';
const READ_ANY = ['req-user', 'req-system', 'req-subsystem'];
const COMPLIANCE_COMPONENT = 'req-user';
const TX = { isolationLevel: 'RepeatableRead', maxWait: 15000, timeout: 120000 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVITY_FAMILIES = ['A', 'I', 'D', 'C'];
const SCOPE_FLAGS = [
  'includeDescendants',
  'customer',
  'requirementDocs',
  'mine',
  'placedOnly',
  'includeTests',
  'pair',
  'reverse',
];
const DISPLAY = { method: ['codes', 'names'], section: ['number', 'numberAndHeading'], text: ['body', 'titleAndBody'] };
const COMPLIANCE_FILTERS = { complianceStatus: 'compliance.status', warning: 'compliance.warnings' };

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const langOf = (v) => (v === 'en' ? 'en' : 'tr');

/** Uyum ailesinden mi (req-user okuma kuralı)? */
export const isComplianceColumn = (c) => c.group === 'compliance' || c.key === 'gap.notAssessed';

// ---------------------------------------------------------------------------
//  İstek gövdesi (biçim denetimi; anlam denetimi saf çekirdekte)
// ---------------------------------------------------------------------------
function parseBody(raw, { exportMode = false } = {}) {
  const b = isPlain(raw) ? raw : {};
  if (b.preset != null && (typeof b.preset !== 'string' || !b.preset || b.preset.length > 80))
    throw bad('Bilinmeyen hazır görünüm.', 400, 'MATRIX_BAD_PRESET', { preset: null });
  const out = { preset: b.preset ?? null, lang: langOf(b.lang) };
  if (b.scope != null) {
    if (!isPlain(b.scope)) throw bad('Kapsam bir nesne olmalıdır.', 400, 'MATRIX_BAD_SCOPE');
    const s = {};
    if (b.scope.documentIds !== undefined) s.documentIds = b.scope.documentIds;
    // Belge çifti (hazır görünüm `pair`): açık uçlar; anlam denetimi linkMatrix.pairScope'ta.
    for (const k of ['fromDocumentId', 'toDocumentId']) if (b.scope[k] !== undefined) s[k] = b.scope[k];
    for (const k of SCOPE_FLAGS) {
      if (b.scope[k] === undefined) continue;
      if (typeof b.scope[k] !== 'boolean')
        throw bad(`Kapsam alanı "${k}" true/false olmalıdır.`, 400, 'MATRIX_BAD_SCOPE');
      s[k] = b.scope[k];
    }
    if (b.scope.level !== undefined) s.level = b.scope.level;
    if (b.scope.type !== undefined) s.type = b.scope.type;
    out.scope = s;
  }
  if (b.rows !== undefined) out.rows = b.rows;
  if (b.columns !== undefined) {
    if (!Array.isArray(b.columns) || b.columns.some((k) => typeof k !== 'string'))
      throw bad('Sütun listesi metin anahtarlarından oluşmalıdır.', 400, 'MATRIX_BAD_COLUMN', { unknown: [] });
    out.columns = b.columns;
  }
  if (b.gaps !== undefined) out.gaps = b.gaps;
  if (b.filters !== undefined) {
    if (!isPlain(b.filters)) throw bad('Süzgeç bir nesne olmalıdır.', 400, 'INVALID_FIELD');
    const f = {};
    if (b.filters.method != null && b.filters.method !== '') f.method = b.filters.method;
    if (b.filters.complianceStatus != null && b.filters.complianceStatus !== '')
      f.complianceStatus = b.filters.complianceStatus;
    if (b.filters.warning) f.warning = String(b.filters.warning).slice(0, 60);
    if (b.filters.responsibleId) f.responsibleId = String(b.filters.responsibleId).slice(0, 80);
    out.filters = f;
  }
  if (b.display !== undefined) {
    if (!isPlain(b.display)) throw bad('Gösterim bir nesne olmalıdır.', 400, 'INVALID_FIELD');
    const d = {};
    for (const [k, allowed] of Object.entries(DISPLAY))
      if (b.display[k] !== undefined) {
        if (!allowed.includes(b.display[k])) throw bad(`Gösterim alanı "${k}" geçersiz.`, 400, 'INVALID_FIELD');
        d[k] = b.display[k];
      }
    out.display = d;
  }
  out.limit = b.limit;
  out.cursor = typeof b.cursor === 'string' ? b.cursor.slice(0, 40) : null;
  if (exportMode) {
    if (!EXPORT_FORMATS.includes(b.format)) throw bad("format 'xlsx' ya da 'docx' olmalıdır.", 400, 'INVALID_FORMAT');
    out.format = b.format;
    if (b.selectedRowKeys !== undefined) {
      const keys = b.selectedRowKeys;
      if (
        !Array.isArray(keys) ||
        !keys.length ||
        keys.length > 5000 ||
        keys.some((k) => typeof k !== 'string' || !/^[rct]:[a-f0-9:#-]{1,180}$/i.test(k)) ||
        new Set(keys).size !== keys.length
      )
        throw bad('Geçerli ve benzersiz satırlar seçin (en çok 5000).', 400, 'MATRIX_BAD_SELECTION');
      out.selectedRowKeys = new Set(keys);
    }
    out.title = typeof b.title === 'string' ? b.title.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  }
  return out;
}

// ---------------------------------------------------------------------------
//  Hazır görünüm ya da kayıtlı görünüm (SavedView navKey 'link-matrix')
// ---------------------------------------------------------------------------
async function resolvePreset(tx, req, pid, key) {
  if (key == null) return { preset: null, view: null };
  if (PRESET_KEYS.includes(key)) return { preset: presetOf(key), view: null };
  if (!UUID_RE.test(key)) presetOf(key); // 400 MATRIX_BAD_PRESET
  const view = await tx.savedView.findFirst({
    where: {
      id: key,
      projectId: pid,
      navKey: MATRIX_NAV_KEY,
      OR: [{ userId: req.auth?.userId ?? '__none__' }, { scope: 'project' }],
    },
  });
  if (!view) throw bad('Kayıtlı görünüm bulunamadı.', 400, 'MATRIX_BAD_PRESET', { preset: key });
  const m = isPlain(view.filters?.matrix) ? view.filters.matrix : {};
  const base = typeof m.preset === 'string' && PRESET_KEYS.includes(m.preset) ? PRESETS[m.preset] : null;
  const columns = (Array.isArray(view.columns) ? view.columns : [])
    .filter((c) => c && typeof c.key === 'string' && c.visible !== false)
    .map((c) => c.key);
  const preset = {
    ...(base || {}),
    key: base?.key ?? null,
    rows: m.rows ?? base?.rows ?? 'item',
    scope: { ...(base?.scope || {}), ...(isPlain(m.scope) ? m.scope : {}) },
    columns: columns.length ? columns : [...(base?.columns || [])],
    gaps: Array.isArray(m.gaps) ? m.gaps : [...(base?.gaps || [])],
  };
  if (columns.length) {
    // Kayıtlı sütunlar: dışa aktarımın da varsayılanı (görünüm neyse dosya o).
    preset.exportColumns = preset.columns;
    preset.exportColumnsByFormat = null;
    preset.activityColumns = null;
  }
  return {
    preset,
    view: { id: view.id, name: view.name, scope: view.scope },
    viewColumns: columns.length > 0,
    viewFilters: isPlain(m.filters) ? m.filters : null,
  };
}

/** Proje öznitelik tanımları ({ key, label }, anahtar başına bir kez). */
async function attributeDefs(tx, pid, includeOptions = false) {
  const rows = await tx.attributeDefinition.findMany({
    where: { projectId: pid },
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    select: { key: true, label: true, ...(includeOptions && { dataType: true, options: true }) },
  });
  const seen = new Set();
  return rows.filter((r) => (seen.has(r.key) ? false : seen.add(r.key)));
}

const readerOf = (perms) => ({
  reqTypes: allowedTypes(perms, 'read', 'requirement'),
  testTypes: allowedTypes(perms, 'read', 'testcase'),
});

/** Kayıtlı görünümün anahtarlarını katalogla yeniden doğrular: bilinmeyen / izinsiz olanlar düşer. */
function revalidateKeys(keys, ctx, canCompliance) {
  const kept = [];
  const dropped = [];
  for (const k of keys) {
    try {
      const [c] = resolveColumns([k], ctx);
      if (!canCompliance && isComplianceColumn(c)) dropped.push(k);
      else kept.push(k);
    } catch {
      dropped.push(k);
    }
  }
  return { kept, dropped };
}

/** Belgenin Tablo görünümü olan hazır görünümler: dolu öznitelikler kendiliğinden sütun olur. */
const AUTO_ATTRIBUTE_PRESETS = new Set(['document', 'tidm', 'methods']);

/**
 * Ekranda, sütun seçilmemiş belge tablosuna eklenecek öznitelik anahtarları. Madde no sütunu zaten
 * varsa müşteri madde no özniteliği yinelenmez. Boş tanımlar sütun kotasını tüketmez.
 */
function autoAttributeKeys(keys, colCtx, rows) {
  const have = new Set(keys);
  if (have.has('item.clauseNo')) have.add('attr:clause_no');
  const filled = new Set();
  const hasValue = (v) => (Array.isArray(v) ? v.some(hasValue) : v != null && String(v).trim() !== '');
  // Yalnız izin ve süzgeçlerden geçen satırlar dikkate alınır. 0 ve false da veri sayılır.
  for (const row of rows) {
    for (const [key, value] of Object.entries(row.item?.attributes || {})) {
      if (hasValue(value)) filled.add(key);
    }
  }
  const wanted = colCtx.attributes
    .filter((a) => filled.has(a.key))
    .map((a) => `attr:${a.key}`)
    .filter((key) => !have.has(key));
  return revalidateKeys(wanted, colCtx, true).kept.slice(0, Math.max(0, MAX_COLUMNS - keys.length));
}

/** Uyum ailesi kuralı: sütunlar, eksikler, süzgeçler. */
function forbiddenComplianceKeys(columns, spec) {
  const out = columns.filter(isComplianceColumn).map((c) => c.key);
  if ((spec.gaps || []).includes('notAssessed')) out.push('gap.notAssessed');
  for (const [k, col] of Object.entries(COMPLIANCE_FILTERS)) if (spec.filters?.[k] != null) out.push(col);
  if (spec.filters?.responsibleId) out.push('compliance.responsible');
  return [...new Set(out)];
}

/** Madde bayrakları: sorumlusu yok, açık yorumu var, belirsiz ifade. Yalnız okunabilen maddeler verilir. */
async function itemFlags(tx, pid, reqIds, testIds) {
  const free = (ids) => ({ where: { projectId: pid, id: { in: ids }, assigneeId: null }, select: { id: true } });
  const [reqs, tests, threads, tbd] = await Promise.all([
    reqIds.length ? tx.requirement.findMany(free(reqIds)) : [],
    testIds.length ? tx.testCase.findMany(free(testIds)) : [],
    tx.commentThread.findMany({
      where: { projectId: pid, entityType: { in: ['requirement', 'testcase'] }, status: { in: ['open', 'reopened'] } },
      select: { entityId: true },
    }),
    reqIds.length || testIds.length ? tbdItemIds(tx, pid, reqIds, testIds) : new Set(),
  ]);
  return {
    unassigned: new Set([...reqs, ...tests].map((x) => x.id)),
    openComments: new Set(threads.map((t) => t.entityId)),
    tbd,
  };
}

// ---------------------------------------------------------------------------
//  Ortak boru hattı (tx + kapı içinde)
// ---------------------------------------------------------------------------
async function runMatrix(tx, req, readPermissions, body, { exportMode }) {
  const pid = req.params.pid;
  const model = await getModel(tx, pid);
  const canCompliance = permits(readPermissions, 'read', COMPLIANCE_COMPONENT);
  const reader = readerOf(readPermissions);
  const { preset, view, viewColumns, viewFilters } = await resolvePreset(tx, req, pid, body.preset);
  const spec = effectiveSpec(preset, {
    scope: body.scope,
    rows: body.rows,
    gaps: body.gaps,
    filters: body.filters ?? viewFilters ?? undefined,
    display: body.display,
  });
  // Sütun anahtarları: açık liste > (dışa aktarım) hazır görünümün dosya sütunları > ekran sütunları.
  let keys = body.columns;
  let defaultExport = false;
  if (!keys) {
    if (exportMode && preset) {
      keys = exportColumnsOf(preset, body.format);
      defaultExport = true;
    } else keys = spec.columns;
  }
  const wantsLifecycle = keys.includes('item.workflowState');
  const autoAttrs =
    !exportMode &&
    !body.columns &&
    !view &&
    spec.rows === 'item' &&
    AUTO_ATTRIBUTE_PRESETS.has(preset?.key) &&
    Boolean(spec.scope?.documentIds?.length);
  const wantsAttrs = autoAttrs || keys.some((k) => typeof k === 'string' && k.startsWith('attr:'));
  const [lifecycle, attributes] = await Promise.all([
    wantsLifecycle ? lifecycleInUse(tx, pid, reader) : false,
    wantsAttrs
      ? attributeDefs(tx, pid, body.format === 'xlsx' && body.lang === 'tr' && keys.includes('attr:priority'))
      : [],
  ]);
  const colCtx = { rows: spec.rows, model, attributes, lifecycleInUse: lifecycle };
  let notice = null;
  if (!body.columns && viewColumns) {
    const { kept, dropped } = revalidateKeys(keys, colCtx, canCompliance);
    if (dropped.length) notice = { droppedColumns: dropped };
    keys = kept;
  }
  spec.columns = keys;
  const columns = resolveColumns(keys, colCtx);
  if (!canCompliance) {
    const forbidden = forbiddenComplianceKeys(columns, spec);
    if (forbidden.length)
      throw bad(
        'Uyum sütunlarını görmek için müşteri maddelerini okuma yetkiniz olmalıdır.',
        403,
        'MATRIX_COLUMN_FORBIDDEN',
        { columns: forbidden },
      );
  }

  const graphOptions = graphOptionsFor(columns, spec);
  if (autoAttrs) graphOptions.withAttributes = true;
  const g = await loadProjectGraph(req, pid, { db: tx, readPermissions, ...graphOptions });
  const reqIds = g.reqs.map((r) => r.id);
  const extras = {};
  if (spec.scope.mine) {
    const docs = await tx.document.findMany({ where: myDocuments(pid, req.auth.userId), select: { id: true } });
    extras.mineDocumentIds = new Set(docs.map((d) => d.id));
  }
  if (spec.rows !== 'chain') {
    // Etkinlik kapsamı yalnız A / I / D / C planlı gereksinimlerde olabilir (SQL de bunu süzer).
    const candidates = g.reqs
      .filter((r) =>
        String(r.plannedVerificationMethod || '')
          .split(',')
          .some((m) => ACTIVITY_FAMILIES.includes(m.trim())),
      )
      .map((r) => r.id);
    extras.activityCoverage = await loadVerificationActivityCoverage(tx, req, candidates, readPermissions);
  }
  extras.openDefects = await openDefectCounts(tx, pid, reqIds);
  if (spec.rows !== 'chain')
    Object.assign(
      extras,
      await itemFlags(
        tx,
        pid,
        reqIds,
        g.tests.map((t) => t.id),
      ),
    );
  if (wantsLifecycle && lifecycle) {
    const select = { id: true, type: true, workflowState: true, approvalStatus: true };
    const [rs, ts] = await Promise.all([
      reqIds.length ? tx.requirement.findMany({ where: { projectId: pid, id: { in: reqIds } }, select }) : [],
      g.tests.length
        ? tx.testCase.findMany({ where: { projectId: pid, id: { in: g.tests.map((t) => t.id) } }, select })
        : [],
    ]);
    const [a, b] = await Promise.all([
      effectiveStateMap(tx, pid, 'requirement', rs),
      effectiveStateMap(tx, pid, 'testcase', ts),
    ]);
    extras.workflowStates = new Map([...a, ...b]);
  }

  const userNames = new Map();
  const m = buildMatrix(g, spec, extras, {
    lang: body.lang,
    userNames,
    lifecycleInUse: lifecycle,
    attributes,
  });
  if (autoAttrs) {
    const extraKeys = autoAttributeKeys(keys, colCtx, m.rows);
    if (extraKeys.length) {
      spec.columns = [...keys, ...extraKeys];
      m.columns.push(...resolveColumns(extraKeys, colCtx));
    }
  }
  if (m.meta.userIds.length) {
    const users = await tx.user.findMany({ where: { id: { in: m.meta.userIds } }, select: { id: true, name: true } });
    for (const u of users) userNames.set(u.id, u.name);
  }
  if (!canCompliance) delete m.summary.compliance;
  // Doğrulama etkinliği (K11) dosyaya / yanıta giriyorsa: önbellek yok, denetim kaydı içeriksiz.
  if (exportMode && defaultExport && preset?.activityColumns && m.rows.some((r) => r.ver?.verifyingActivities)) {
    m.columns = [...m.columns, ...resolveColumns(preset.activityColumns, colCtx)];
  }
  const activity = m.columns.some((c) => c.activity) || m.rows.some((r) => r.ver?.verifyingActivities);
  return { pid, g, m, spec, preset, view, notice, canCompliance, activity };
}

const columnView = (c, lang) => ({
  key: c.key,
  label: columnLabel(c, lang),
  group: c.group,
  multi: c.multi,
  editable: c.editable,
});

/** Satır içi düzenleme tutamakları (yazma yolu yok; mevcut uçlar kullanılır). */
async function editHandles(tx, pid, rows, columns, { canEditCompliance }) {
  const wantsMethod = columns.some((c) => c.editable === 'method');
  const wantsCompliance = canEditCompliance && columns.some((c) => c.editable === 'compliance');
  const targetOf = (r) => {
    if (r.mode === 'chain') {
      const leaf = r.chain.subsystemRequirement || r.chain.system || r.chain.clause;
      return leaf?.id ?? null;
    }
    return r.kind === 'requirement' ? r.itemId : null;
  };
  const versions = new Map();
  if (wantsMethod) {
    const ids = [...new Set(rows.map(targetOf).filter(Boolean))].map((id) => ({ id, version: null }));
    await attachVersions(tx, pid, ids);
    for (const x of ids) versions.set(x.id, x.version);
  }
  return rows.map((r) => {
    const edit = {};
    const target = wantsMethod ? targetOf(r) : null;
    if (target && versions.get(target) != null) {
      edit.requirementId = target;
      edit.requirementVersion = versions.get(target);
      // Ham yöntem anahtarları (istemci hücre etiketinden geri çözmek zorunda kalmaz). Yalnız
      // madde satırı: zincir satırında istemci yöntem hücresini düzenlemez.
      if (r.mode !== 'chain' && r.item) edit.plannedVerificationMethod = r.item.plannedVerificationMethod || null;
    }
    if (wantsCompliance && r.isCustomerClause && r.compliance) {
      // Ham alanlar: aynı satırda uyum sütunları zaten görünür (okuma kuralı aynı); sorumlu kimliği
      // görünen sorumlu adının karşılığıdır.
      const c = r.compliance.compliance;
      edit.compliance = {
        requirementId: r.itemId,
        version: c.version,
        status: c.status,
        justification: c.justification,
        remark: c.remark,
        responsibleId: c.responsibleId,
      };
    }
    return edit;
  });
}

const scopeDocsLabel = (g, ids) =>
  ids
    .map((id) => g.docById.get(id))
    .filter(Boolean)
    .map((d) => d.code)
    .join(', ');

function scopeText(g, spec, meta, lang) {
  const en = lang === 'en';
  const docs = scopeDocsLabel(g, meta.documentIds || []);
  const s = spec.scope || {};
  const kind = s.customer
    ? en
      ? 'Customer documents'
      : 'Müşteri belgeleri'
    : s.requirementDocs
      ? s.placedOnly
        ? en
          ? 'Items placed in requirement documents'
          : 'Gereksinim belgelerine yerleşmiş maddeler'
        : en
          ? 'Requirement documents'
          : 'Gereksinim belgeleri'
      : en
        ? 'Selected documents'
        : 'Seçilen belgeler';
  return docs ? `${kind}: ${docs}` : kind;
}

// ---------------------------------------------------------------------------
//  Yönlendirici
// ---------------------------------------------------------------------------
export function linkMatrixRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/reports/link-matrix/catalogue',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const out = await prisma.$transaction(
        (tx) =>
          withMatrixReadScope(tx, req, READ_ANY, async (readPermissions) => {
            const model = await getModel(tx, pid);
            const canCompliance = permits(readPermissions, 'read', COMPLIANCE_COMPONENT);
            const [attributes, lifecycle, types] = await Promise.all([
              attributeDefs(tx, pid),
              lifecycleInUse(tx, pid, readerOf(readPermissions)),
              tx.documentType.findMany({
                where: { projectId: pid, isActive: true },
                orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
                select: {
                  key: true,
                  name: true,
                  shortCode: true,
                  role: true,
                  generated: true,
                  features: true,
                  dedicated: true,
                },
              }),
            ]);
            const columns = catalogueColumns({ model, attributes, lifecycleInUse: lifecycle }).filter(
              (c) => canCompliance || !isComplianceColumn(c),
            );
            const allowed = new Set(columns.map((c) => c.key));
            const presets = PRESET_KEYS.map((k) => {
              const p = PRESETS[k];
              const keys = [...p.columns, ...(p.exportColumns || [])];
              return {
                ...presetView(p),
                exportColumnsByFormat: p.exportColumnsByFormat ? { ...p.exportColumnsByFormat } : null,
                activityColumns: p.activityColumns ? [...p.activityColumns] : null,
                scopeRequires: p.scopeRequires ?? null,
                available: keys.every((key) => allowed.has(key)),
              };
            });
            const linkTypes = (model.linkTypes || [])
              .filter((lt) => lt.isActive !== false && lt.category !== 'glossary')
              .map((lt) => ({
                key: lt.key,
                name: lt.forwardNameTr || lt.key,
                nameEn: lt.forwardNameEn || lt.key,
                directed: model.upperEndOf(lt.key) !== 'none',
              }));
            const typeNames = {};
            for (const t of await filterReadableTypes(tx, pid, types)) {
              const f = featuresOf(t);
              if (!f.listed) continue;
              const role = t.role || 'generic';
              if (!typeNames[role]) typeNames[role] = [];
              typeNames[role].push({
                key: t.key,
                name: t.name,
                shortCode: t.shortCode,
                complianceTracked: f.complianceTracked,
              });
            }
            return {
              columns,
              groups: COLUMN_GROUPS.filter((gr) => canCompliance || gr.key !== 'compliance').map((gr) => ({ ...gr })),
              gaps: GAP_KEYS.filter((k) => canCompliance || k !== 'notAssessed'),
              presets,
              linkTypes,
              attributes: attributes.map((a) => ({ key: a.key, label: a.label })),
              typeNames,
              limits: { pageMax: PAGE_LIMIT_MAX, maxColumns: MAX_COLUMNS, exportMaxRows: EXPORT_LIMITS.maxRows },
            };
          }),
        TX,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json(out);
    }),
  );

  r.post(
    '/reports/link-matrix',
    wrap(async (req, res) => {
      const body = parseBody(req.body);
      const out = await prisma.$transaction(
        (tx) =>
          withMatrixReadScope(tx, req, READ_ANY, async (readPermissions) => {
            const run = await runMatrix(tx, req, readPermissions, body, { exportMode: false });
            const { pid, m, spec } = run;
            const pg = pageOf(m.rows, { limit: body.limit, cursor: body.cursor });
            const perms = await userPermissions(tx, req);
            const handles = await editHandles(tx, pid, pg.data, m.columns, {
              canEditCompliance: run.canCompliance && permits(perms, 'edit_compliance'),
            });
            return {
              preset: spec.preset,
              ...(run.view ? { view: run.view } : {}),
              rows: spec.rows,
              scope: spec.scope,
              gaps: spec.gaps,
              filters: spec.filters,
              columns: m.columns.map((c) => columnView(c, body.lang)),
              summary: m.summary,
              total: m.rows.length,
              nextCursor: pg.nextCursor,
              ...(run.notice ? { notice: run.notice } : {}),
              data: pg.data.map((row, i) => ({ ...rowView(row, m.columns, m.ctx), edit: handles[i] })),
            };
          }),
        TX,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json(out);
    }),
  );

  r.post(
    '/reports/link-matrix/export',
    wrap(async (req, res) => {
      const body = parseBody(req.body, { exportMode: true });
      const pid = req.params.pid;
      const lang = body.lang;
      const en = lang === 'en';
      const run = await prisma.$transaction(
        (tx) =>
          withMatrixReadScope(tx, req, READ_ANY, async (readPermissions) => {
            const out = await runMatrix(tx, req, readPermissions, body, { exportMode: true });
            // Use the effective scope including the pair and any expanded children.
            if (out.m.meta.documentIds.length) {
              const { assertDocumentExport } = await import('./documentExportAccess.js');
              await assertDocumentExport(tx, req, out.m.meta.documentIds);
            }
            // Rebuild from the authorized snapshot. A stale selection must never widen the export.
            if (body.selectedRowKeys) {
              out.m.rows = out.m.rows.filter((r) => body.selectedRowKeys.has(r.rowKey));
              if (out.m.rows.length !== body.selectedRowKeys.size)
                throw bad('Satır seçimi güncel değil. Görünümü yenileyin.', 409, 'MATRIX_BAD_SELECTION');
            }
            out.m.summary = matrixSummary(out.m.rows, out.spec, {}, out.g);
            if (!out.canCompliance) delete out.m.summary.compliance;
            const { m } = out;
            if (m.rows.length > EXPORT_LIMITS.maxRows)
              throw bad(
                `Bağlantı matrisi için ${m.rows.length} satır üretilecek. En fazla ${EXPORT_LIMITS.maxRows} satır dışa aktarılabilir. ` +
                  'Kapsamı ya da süzgeci daraltın.',
                413,
                'EXPORT_ROW_LIMIT',
                { rows: m.rows.length, limit: EXPORT_LIMITS.maxRows },
              );
            // Damga: katkıda bulunan öğeler + düğümler + adı geçen belgeler + kapsam belgeleri.
            let marking = matrixMarking(m.rows, m.columns, m.ctx);
            for (const id of m.meta.documentIds || []) {
              const lv = out.g.docById.get(id)?.clearanceLevel;
              if (Number.isInteger(lv) && lv > marking) marking = Math.min(lv, 5);
            }
            const [project, docTypes] = await Promise.all([
              tx.project.findUnique({ where: { id: pid }, select: { name: true } }),
              out.spec.preset === 'tidm'
                ? tx.documentType.findMany({
                    where: { projectId: pid },
                    orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
                    select: {
                      key: true,
                      role: true,
                      generated: true,
                      features: true,
                      name: true,
                      shortCode: true,
                      isActive: true,
                      dedicated: true,
                    },
                  })
                : [],
            ]);
            return { ...out, marking, project, docTypes: await filterReadableTypes(tx, pid, docTypes) };
          }),
        TX,
      );
      const { g, m, spec, preset, view } = run;
      const stamp = localDay();
      const presetLabel = preset?.key ? (en ? PRESETS[preset.key].labelEn : PRESETS[preset.key].labelTr) : null;
      const title = body.title || view?.name || presetLabel || (en ? 'Link matrix' : 'Bağlantı matrisi');
      let subtitle = run.project?.name || '';
      if (spec.preset === 'tidm') {
        const ids = m.meta.documentIds || [];
        const { source, system } = complianceLabels(
          run.docTypes,
          ids.map((id) => g.docById.get(id)),
        );
        const between = [source, system].filter(Boolean).join(' ↔ ');
        subtitle = [between, run.project?.name].filter(Boolean).join(' — ');
      }
      const info = [
        [en ? 'Project' : 'Proje', run.project?.name || ''],
        [en ? 'Date' : 'Tarih', stamp],
        [en ? 'Scope' : 'Kapsam', scopeText(g, spec, m.meta, lang)],
        [en ? 'Rows' : 'Satır', m.rows.length],
        ...(body.selectedRowKeys
          ? [[en ? 'Selection' : 'Seçim', en ? 'Selected rows only' : 'Yalnızca seçili satırlar']]
          : []),
      ];
      if (m.summary.compliance)
        for (const [k, v] of Object.entries(m.summary.compliance.byStatus))
          info.push([`${en ? 'Compliance' : 'Uyum'}: ${COMPLIANCE_LABELS[k]?.[lang] || k}`, v]);
      const keys = m.columns.map((c) => c.key);
      await prisma.auditLog.create({
        data: {
          projectId: pid,
          action: 'EXPORT',
          entityType: 'link-matrix',
          entityId: view?.id ?? null,
          actor: actorOf(req),
          field: body.format,
          newValue: auditValue(
            run.activity
              ? { format: body.format }
              : {
                  format: body.format,
                  preset: spec.preset,
                  rows: spec.rows,
                  columns: keys,
                  total: m.rows.length,
                  marking: run.marking,
                },
          ),
          message: run.activity
            ? `Bağlantı matrisi dışa aktarıldı (${body.format}).`
            : `Bağlantı matrisi dışa aktarıldı (${body.format}): ${presetLabel || view?.name || 'özel görünüm'}, ${m.rows.length} satır.`,
        },
      });
      // Tek dokümanlık kapsamda dosya, dokümanın kodu ve adıyla iner.
      const only = m.meta.documentIds?.length === 1 ? g.docById.get(m.meta.documentIds[0]) : null;
      const fileScope = only
        ? `${safeFileName(only.code)}_${safeFileName(only.title)}`
        : safeFileName(run.project?.name);
      // Preview text is abbreviated. Never reuse those display limits in a file.
      const fileCtx = {
        ...m.ctx,
        exportFormat: body.format,
        exportFullText: true,
        g: { ...m.ctx.g, shortText: (item) => m.ctx.g.shortText(item, 0) },
      };
      await writeMatrix(res, {
        format: body.format,
        lang,
        preset: spec.preset,
        title,
        subtitle,
        info,
        columns: m.columns,
        rows: m.rows,
        valuesOf: (row) => m.columns.map((c) => c.value(row, fileCtx)),
        marking: run.marking,
        fileBase: `${fileStemOf(spec.preset)}_${fileScope}_${stamp}`,
      });
    }),
  );

  return r;
}
