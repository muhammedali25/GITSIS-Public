import { maskVersionSources } from './whatIfPublication.js';
import { snapshotIdentityFields, snapshotItemTotals } from './snapshotPresentation.js';
// ============================================================================
//  baselines.js — Baseline etiketleme + geri yukleme (restore) + fark (diff).
//  Issue #128. Altyapi #8'de kuruldu (ProjectSnapshot/SnapshotItem); burasi
//  onun uzerine DOORS'taki baseline davranisini ekler.
//
//  UC KAVRAM:
//    snapshot  — belirli bir andaki donmus kopya (her zaman salt okunur).
//    baseline  — "resmi" olarak isaretlenmis snapshot: etiketli (v1.0/SRR/
//                PDR/CDR), gerekceli ve DONDURULMUS (normal yoldan silinemez,
//                ad/etiket/gerekce/isaret degistirilemez — yalniz `force`).
//    safety    — restore ONCESI otomatik alinan kopya: islem geri alinabilsin.
//
//  RESTORE TEK TRANSACTION'DIR. Yarida kalirsa hicbir sey yazilmaz; proje ya
//  tamamen eski haline doner ya da hic dokunulmamis kalir (DO-178C: kismi
//  uygulanmis bir geri donus, izlenemez bir ara duruma yol acardi). Guvenlik
//  kopyasi AYNI transaction'in icinde alinir: restore basarisiz olursa o
//  denemenin guvenlik kopyasi da (yetim kalmadan) geri sarilir.
//
//  KILITLI (locked) KAYITLAR: baseline'a donmek, ONAY DURUMUNU DA o andaki
//  haline dondurmek demektir. Bu yuzden canli kayittaki `locked`/
//  `approvalStatus` degerleri restore'u ENGELLEMEZ; snapshot'taki degerlerle
//  DEGISTIRILIR — oy satirlari (Approval) da snapshot'tan geri yuklenir ki
//  durum ile oylar tutarli kalsin (BSL-01).
//
//  KAPSAM (scope): baseline tum projeyi ya da yalnizca secili MODULLERI
//  (sol menu sayfalari; bkz. modules.js) dondurur. Modul baseline'inin
//  RESTORE'u yalnizca o modulun kayitlarina dokunur. Kapsam disina giden
//  baglar 'externalLink' olarak (hedefin text_id'si ve SURUMU ile) saklanir;
//  hedef hala varsa, geri gelen kaydin bu baglari yeniden kurulur.
//
//  YAKALANANLAR (captureMeta.version 2): gereksinim/test/sozluk, baglar,
//  oznitelik semasi, menu + ONAY OYLARI, YORUMLAR, GEREKSINIM GECMISI; proje
//  kapsaminda ayrica BILESEN agaci (+ Requirement.componentId) ve proje
//  ayarlari (codePrefix/partNoFormat/partNoBlockStep). Eski snapshot'larda
//  captureMeta yoktur: yakalanmamis tur restore'da DOKUNULMAZ.
//
//  EKLENEN GUVENCELER (Faz 2): restore kaydi YERINDE gunceller (ayni id, gecmis
//  korunur) ve degisen gereksinime yeni RequirementHistory surumu yazar;
//  proje bazli advisory kilit eszamanli restore/snapshot'i siraya sokar;
//  kayit bazinda audit yazilir; baseline icerik ozeti (SHA-256) ile
//  dogrulanir; baseline surum sayaci kalicidir (silinen surum yeniden verilmez).
//
//  FAZ 3 (kanit korunumu): restore baseline sonrasi gereksinim/test/sozluk
//  kayitlarini FIZIKSEL silmez; ortak soft-delete yoluyla (softDelete.js) cop
//  kutusuna tasir (gecmis/yorum/oy/TestRun yerinde; geri alinabilir; yalniz
//  purge siler). Cop kutusundaki kod/Parca No cakismasi ACIK 409'dur. TestRun
//  kosumlari proje/test-modulu snapshot'larinda salt okunur KANIT olarak
//  yakalanir (hash'e dahil, diff'te 'eklenen kosum', ASLA restore edilmez).
//  Turemis test alanlari (status/verificationStatus) geri yazilmaz; her restore
//  sonrasi kaskad (recomputeStatusesBulk) calisir.
//
//  HAM SQL YERLERI (soft-delete icin `"deletedAt" IS NULL` eklenebilir):
//    lockProject()  — yalniz pg_advisory_xact_lock; tablo okumaz.
//    (baska ham SQL YOKTUR; idGen.insertUsedIdentifiers kendi tablosunu kullanir)
// ============================================================================
import { logger } from './logger.js';
import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  assertClearance,
  assertFullProjectClearance,
  currentClearance,
  withAccessScope,
  getScopeValue,
} from './access.js';
import { normalizeReason, isMeaningfulReason, scopeReason } from './reason.js';
import { checkHierarchy } from './hierarchy.js';
import { getNavLayout, materializeDefaults } from './nav.js';
import { SCOPE, normalizeScope, scopeMatcher, moduleKeyOf, moduleLabel, scopeIncludesTests } from './modules.js';
import { recomputeStatusesBulk } from './cascade.js';
import { insertUsedIdentifiers } from './idGen.js';
import { ensureComponentLink, syncPrimaryComponents } from './components.js';
import { guardPlacedItemChangesTx, softDeleteTx } from './softDelete.js';
import { finalizeProjectTx } from './txHooks.js';
import { componentKeyOf, currentModel, getModel, TREE_LINK_TYPE } from './dataModel.js';
import { permits } from './permissions.js';
import { resolveProjectRole } from './projectRoles.js';
import { localStamp } from './localTime.js';
import { setVersionMeta } from './versionMeta.js';
import { loadWorkflowModel, workflowSnapshotRows, WORKFLOW_SNAPSHOT_FIELDS } from './workflow.js';

const bad = (msg, status, code) => Object.assign(new Error(msg), { status, code });

/** Snapshot turleri. */
export const SNAPSHOT_KIND = { MANUAL: 'manual', BASELINE: 'baseline', SAFETY: 'safety' };

/** Fark kayitlarinin durumu. */
export const DIFF_STATUS = { ADDED: 'added', REMOVED: 'removed', CHANGED: 'changed' };

// Buyuk projelerde (3000+ gereksinim) varsayilan 5 sn'lik interaktif
// transaction zaman asimi yetmez (BSL-19/PERF-03).
const TX_OPTIONS = { timeout: 180_000, maxWait: 15_000 };
const CAPTURE_VERSION = 2;
const CREATE_CHUNK = 400; // genis tablolarda bind-parametre sinirina (32767) karsi
const ID_CHUNK = 5000;

const chunks = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/**
 * İstek kapsamındaki değerler işlemin veritabanı ayarlarına. Yalnız bu işlem sürerken geçerlidir.
 * `reason_rule` gönderilmiş dokümanda gerekçe kapısını açar (20261226100000_reason_gate). Tek yazan yer
 * burasıdır: kilitten sonra lockProject ve chainCommon.js projectTx çağırır.
 */
export async function bindRequestTx(tx) {
  // 07-belge-onayi: istegin kullanicisi tetikleyicilere (surum yazari yedegi, bekleyen degisiklik).
  const actor = getScopeValue('readerId');
  if (actor) await tx.$executeRaw`SELECT set_config('gitsis.actor', ${actor}, true)`;
  await tx.$executeRaw`SELECT set_config('gitsis.reason_rule', '1', true),
    set_config('gitsis.change_reason', ${scopeReason() ?? ''}, true)`;
}

/**
 * Proje bazli advisory kilit: ayni projede restore / snapshot / baseline
 * islemleri SIRAYA girer (deadlock ve surum yarisi yerine). Transaction
 * bitince kilit otomatik birakilir.
 */
export async function lockProject(tx, projectId) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${projectId}))`;
  await bindRequestTx(tx);
}

// Canli tabloya GERI YAZILACAK kolonlar. Snapshot verisi `flatten()` ile
// uretildigi icin modular oznitelikler hem `attributes` torbasinda hem de ust
// seviyede duz alan olarak bulunur; buraya YALNIZCA gercek kolonlari yazariz,
// aksi halde Prisma bilinmeyen alan hatasi verirdi.
// TUREMIS test alanlari (Faz 3): `status` ve `verificationStatus` kosumlardan
// `recomputeStatusesBulk` ile TUREtilir. Snapshot'ta GORUNTULEME icin yakalanir
// ama ASLA geri yazilmaz ve fark/onizleme "degisen" sayimlarina girmez; her
// restore sonrasi kaskad yeniden hesaplar. (Gereksinim `status` alani da
// kaskadla yeniden hesaplanir ama eski davranisla ayni sekilde karsilastirilir.)
export const DERIVED_FIELDS = {
  testcase: ['status', 'verificationStatus'],
};

const REQUIREMENT_COLUMNS = [
  'text_id',
  'title',
  'description',
  'type',
  'field',
  'status',
  'attributes',
  'author',
  'approvalStatus',
  'locked',
  'clearanceLevel',
  'relatedDocuments',
  'sourceStart',
  'sourceEnd',
  'sourceQuote',
  'sourceDocumentName',
  'partNo',
  'partNoBlock',
  // Faz 1: planlanan dogrulama yontemi (eski snapshot'larda yok -> dokunulmaz).
  'plannedVerificationMethod',
  // 5b: yasam dongusu durumu (eski snapshot'larda yok -> dokunulmaz).
  'workflowState',
];

const TESTCASE_COLUMNS = [
  'clearanceLevel',
  'text_id',
  'title',
  'description',
  'type',
  'field',
  'verificationMethod',
  'preconditions',
  'steps',
  'attributes',
  'author',
  'approvalStatus',
  'locked',
  // 5b: yasam dongusu durumu (eski snapshot'larda yok -> dokunulmaz).
  'workflowState',
];

const GLOSSARY_COLUMNS = ['text_id', 'term', 'definition', 'author'];

const COMPONENT_COLUMNS = ['name', 'description', 'partNo', 'partNoBlock', 'sortIndex', 'clearanceLevel'];

const ATTRIBUTE_DEF_COLUMNS = [
  'entityType',
  'key',
  'label',
  'dataType',
  'options',
  'multiple',
  'required',
  'defaultValue',
  'order',
  'system',
];

// D1: bag gerekcesi de saklanir / geri yuklenir; anahtari olmayan eski goruntulerde dokunulmaz.
const LINK_COLUMNS = ['fromId', 'toId', 'type', 'isSuspect', 'createdBy', 'rationale'];

const APPROVAL_COLUMNS = [
  'entityType',
  'entityId',
  'voterId',
  'voterName',
  'decision',
  'comment',
  'invitedById',
  // Dondurulmus onaylayanlar geri yuklemede korunur (belge onay listesi).
  'requested',
];
const COMMENT_COLUMNS = ['entityType', 'entityId', 'authorId', 'authorName', 'authorRole', 'text'];
const HISTORY_COLUMNS = [
  'requirementId',
  'version',
  'text_id',
  'title',
  'description',
  'type',
  'field',
  'status',
  'approvalStatus',
  'locked',
  'attributes',
  'author',
  'relatedDocuments',
  'changedAt',
  'changedBy',
];
const PROJECT_SETTING_COLUMNS = ['codePrefix', 'partNoFormat', 'partNoBlockStep'];

// Kapsam DISINA giden baglarda farkin anlamli oldugu alanlar. Hedef kaydin
// o anki SURUMU (`outsideVersion`) de karsilastirilir: bag ayni kalsa bile
// hedef degistiyse baseline sonrasi zincirin kaydigi buradan gorulur.
const EXTERNAL_LINK_FIELDS = [
  'type',
  'isSuspect',
  'fromTextId',
  'toTextId',
  'outsideTextId',
  'outsideVersion',
  'outsideModule',
];

// Fark raporunda KARSILASTIRILAN alanlar. Teknik/otomatik alanlar (updatedAt
// gibi) disarida birakilir: her kaydeditte degistikleri icin farki gurultuye
// bogar, denetim acisindan bir sey anlatmazlar.
// 1b: snapshot'ta saklanan veri modeli alanlari.
const MODEL_ITEM_FIELDS = [
  'key',
  'kind',
  'nameTr',
  'nameEn',
  'level',
  'rank',
  'prefix',
  'permissionComponent',
  'isSystem',
  'isActive',
];
const MODEL_LINK_FIELDS = [
  'key',
  'forwardNameTr',
  'forwardNameEn',
  'backwardNameTr',
  'backwardNameEn',
  'category',
  'definesTree',
  'countsAsVerification',
  'suspectOnSourceChange',
  'suspectOnTargetChange',
  'permissionKey',
  'isActive',
];
const MODEL_RULE_FIELDS = ['linkTypeKey', 'fromItemType', 'toItemType', 'allowed', 'isPrimaryParentRule'];
const modelRuleKey = (r) => `${r.linkTypeKey}|${r.fromItemType}|${r.toItemType}`;
const pickModel = (row, fields) => Object.fromEntries(fields.map((f) => [f, row[f] ?? null]));
/** Veri modelinin snapshot / fark satirlari (kararli kimlikler: anahtar). */
export function modelSnapshotRows(model) {
  return [
    ...model.itemTypes.map((t) => ({ entityType: 'itemType', entityId: t.key, data: pickModel(t, MODEL_ITEM_FIELDS) })),
    ...model.linkTypes.map((t) => ({ entityType: 'linkType', entityId: t.key, data: pickModel(t, MODEL_LINK_FIELDS) })),
    ...model.rules.map((r) => ({
      entityType: 'linkRule',
      entityId: modelRuleKey(r),
      data: pickModel(
        { ...r, allowed: r.allowed !== false, isPrimaryParentRule: !!r.isPrimaryParentRule },
        MODEL_RULE_FIELDS,
      ),
    })),
  ];
}

const DIFF_FIELDS = {
  requirement: REQUIREMENT_COLUMNS.concat(['parentId', 'componentId', 'assigneeIds']),
  testcase: TESTCASE_COLUMNS.concat(['assigneeIds']),
  glossary: GLOSSARY_COLUMNS,
  link: LINK_COLUMNS,
  externalLink: EXTERNAL_LINK_FIELDS,
  attributeDef: ATTRIBUTE_DEF_COLUMNS,
  // Faz 3: kosumlar append-only KANITtir; alan farki yoktur (yalniz eklenen/kalkan).
  testRun: [],
  // 1b: veri modeli (salt okunur kanit; restore edilmez, toplamlara girmez).
  itemType: MODEL_ITEM_FIELDS,
  linkType: MODEL_LINK_FIELDS,
  linkRule: MODEL_RULE_FIELDS,
  // 5b: yasam dongusu tanimlari (salt okunur kanit; restore edilmez, toplamlara girmez).
  workflow: WORKFLOW_SNAPSHOT_FIELDS,
};
const MODEL_DIFF_TYPES = ['itemType', 'linkType', 'linkRule', 'workflow'];

// Kapsam disina giden baglar RESTORE EDILMEZ (hedefleri bu baseline'in
// parcasi degildir) — yalnizca referans olarak saklanir. (Hedef hala varsa,
// geri gelen kaydin baglari yeniden kurulur; bkz. computeWork.)
// Plan toplamlarina giren turler (BSL-07: yalniz GERCEKTEN degisenler sayilir).
const RESTORABLE_TYPES = ['requirement', 'testcase', 'glossary', 'link', 'attributeDef', 'component'];

// Silinmis bir kayit restore ile yeniden dogarsa surumu snapshot'takinin
// bir fazlasi olur (eski surum numarasina asla geri donulmez).
const restoredVersion = (data) => (Number.isInteger(data?.version) ? data.version : 0) + 1;

const pick = (source, columns) => {
  const out = {};
  for (const key of columns) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
};

// Json'a donusmus (Date -> ISO) kopya: ozet ve karsilastirmalar icin.
const jsonSafe = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

/** Anahtar sirasindan bagimsiz, kararli JSON metni. */
function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
}

/** Iki degerin denk olup olmadigi (tarih/dizi/nesne farkliliklarina dayanikli). */
function sameValue(a, b) {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  if (typeof a === 'object' || typeof b === 'object') return stable(jsonSafe(a)) === stable(jsonSafe(b));
  return String(a) === String(b);
}

// ---------------------------------------------------------------------------
//  Icerik ozeti (BSL-05): baseline'in ogeleri uzerinden SHA-256
// ---------------------------------------------------------------------------

/** @returns {string} hex SHA-256 — integrity ogesi HARIC tum ogelerin kararli JSON'u uzerinden */
export function computeItemsHash(items) {
  const list = items
    .filter((i) => i.entityType !== 'integrity')
    .map((i) => [i.entityType, i.entityId, jsonSafe(i.data)])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  return crypto.createHash('sha256').update(stable(list)).digest('hex');
}

/**
 * Okurken yeniden hesaplanan ozet: { hash, ok }. Baseline degilse ya da eski
 * (ozetsiz) bir baseline ise hash/ok null'dir.
 */
export function integrityOfItems(items) {
  const stored = items.find((i) => i.entityType === 'integrity');
  if (!stored) return { hash: null, ok: null };
  const hash = stored.data?.hash ?? null;
  return { hash, ok: hash != null && computeItemsHash(items) === hash };
}

/** Snapshot satirina (items'li ya da itemsiz) `integrity` ekler. */
export async function withIntegrity(prisma, snapshot) {
  if (!snapshot) return snapshot;
  const items = snapshot.items ?? (await prisma.snapshotItem.findMany({ where: { snapshotId: snapshot.id } }));
  return { ...snapshot, integrity: integrityOfItems(items) };
}

/** Liste yaniti icin: yalniz baseline satirlari icin ozet yeniden hesaplanir. */
export async function listWithIntegrity(prisma, rows) {
  const totals = await snapshotItemTotals(prisma, rows);
  const out = [];
  for (const row of rows) {
    const item = row.isBaseline ? await withIntegrity(prisma, row) : { ...row, integrity: { hash: null, ok: null } };
    if (totals.has(row.id)) item.itemsTotal = totals.get(row.id);
    out.push(item);
  }
  return out;
}

// ---------------------------------------------------------------------------
//  Snapshot alma (#8'den tasindi; safety kopyasi da ayni yoldan gecer)
// ---------------------------------------------------------------------------

/**
 * Projenin o anki tam kopyasini cikarir (DB'ye yazmadan).
 * attributeDefs (modular oznitelik SEMASI) ve nav duzeni de dahildir: ikisi
 * de zamanla degisir, snapshot'in KENDI basina yorumlanabilir kalmasi icin
 * an be an yakalanir (bkz. #99).
 *
 * @param {object} [opts] { extras: false } fark/rapor gibi hafif okumalarda
 *   onay/yorum/gecmis/bilesen/ayar satirlari okunmaz.
 */
export async function collectProjectState(prisma, projectId, { extras = true } = {}) {
  const [requirements, testCases, glossary, links, attributeDefs, navLayout, reqAssignees, tcAssignees] =
    await Promise.all([
      prisma.requirement.findMany({ where: { projectId } }),
      prisma.testCase.findMany({ where: { projectId } }),
      prisma.glossaryTerm.findMany({ where: { projectId } }),
      prisma.traceabilityLink.findMany({ where: { projectId } }),
      prisma.attributeDefinition.findMany({
        where: { projectId },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      }),
      getNavLayout(prisma, projectId),
      // BSL-32: atama tablolari PROJEYE suzulur (eskiden tum projeler okunuyordu).
      prisma.requirementAssignee.findMany({
        where: { requirement: { projectId } },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.testCaseAssignee.findMany({
        where: { testCase: { projectId } },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

  let histories = [];
  let approvals = [];
  let comments = [];
  let components = [];
  let testRuns = [];
  let project = null;
  const versionOf = new Map();
  if (extras) {
    [histories, approvals, comments, components, project, testRuns] = await Promise.all([
      prisma.requirementHistory.findMany({ where: { projectId } }),
      prisma.approval.findMany({ where: { projectId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      prisma.comment.findMany({ where: { projectId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      prisma.component.findMany({ where: { projectId }, orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }] }),
      prisma.project.findUnique({ where: { id: projectId } }),
      // Faz 3: kosum kayitlari (append-only kanit). Cop kutusundaki testlerin
      // kosumlari db.js tarafindan gizlenir.
      prisma.testRun.findMany({ where: { projectId }, orderBy: { seq: 'asc' } }),
    ]);
    await maskVersionSources(prisma, projectId, histories, { portable: true });
    // Urun agaci (08): kalemin belge baglari kalemle birlikte yakalanir (`documentIds`, sirali).
    // Bu anahtari tasimayan eski snapshot'larin restore'u baglara dokunmaz.
    const componentLinks = components.length
      ? await prisma.componentDocument.findMany({
          where: { projectId },
          select: { componentId: true, documentId: true },
        })
      : [];
    const linksOf = new Map();
    for (const l of componentLinks) {
      if (!linksOf.has(l.componentId)) linksOf.set(l.componentId, []);
      linksOf.get(l.componentId).push(l.documentId);
    }
    components = components.map((c) => ({ ...c, documentIds: (linksOf.get(c.id) || []).sort() }));
    // RequirementHistory degisiklik ONCESI hali tutar; dolayisiyla canli
    // surum = en buyuk gecmis surum + 1 (bkz. versioning.js).
    for (const h of histories) {
      versionOf.set(h.requirementId, Math.max(versionOf.get(h.requirementId) || 1, h.version + 1));
    }
  } else {
    // Kapsam disina giden baglarin hedefi SURUMUYLE birlikte kaydedilir.
    const grouped = await prisma.requirementHistory.groupBy({
      by: ['requirementId'],
      where: { projectId },
      _max: { version: true },
    });
    for (const row of grouped) versionOf.set(row.requirementId, (row._max.version || 0) + 1);
  }

  // Coklu atama (#114/#115) snapshot'in bir parcasidir: yalnizca legacy
  // assigneeId saklanirsa restore sonrasi atama listesi kaybolurdu.
  const groupAssignees = (rows, key) => {
    const map = new Map();
    for (const row of rows) {
      if (!map.has(row[key])) map.set(row[key], []);
      map.get(row[key]).push(row.userId);
    }
    return map;
  };
  const reqAssigneeMap = groupAssignees(reqAssignees, 'requirementId');
  const tcAssigneeMap = groupAssignees(tcAssignees, 'testCaseId');

  return {
    requirements,
    testCases,
    glossary,
    links,
    attributeDefs,
    navLayout,
    reqAssigneeMap,
    tcAssigneeMap,
    versionOf,
    histories,
    approvals,
    comments,
    components,
    testRuns,
    project,
  };
}

/**
 * Proje genelindeki kayitlari id -> kimlik bilgisi olarak indeksler. Kapsam
 * DISINDAKI bag hedefleri bu indeksten cozulur.
 */
function entityIndex(state) {
  const index = new Map();
  for (const r of state.requirements) {
    index.set(r.id, {
      entityType: 'requirement',
      textId: r.text_id,
      type: r.type,
      module: moduleKeyOf('requirement', r.type),
      // Gereksinimde hic degisiklik yoksa gecmis satiri da yoktur: surum 1.
      version: state.versionOf.get(r.id) || 1,
    });
  }
  for (const t of state.testCases) {
    index.set(t.id, {
      entityType: 'testcase',
      textId: t.text_id,
      type: t.type,
      module: moduleKeyOf('testcase', t.type),
      version: null, // testlerin backend'de surum gecmisi yok (#57 yalnizca gereksinim)
    });
  }
  for (const g of state.glossary) {
    index.set(g.id, { entityType: 'glossary', textId: g.text_id, type: null, module: 'glossary', version: null });
  }
  return index;
}

/**
 * Proje durumunu BASELINE KAPSAMINA indirger.
 *
 * Baglar uca gore ayrilir:
 *   - iki ucu da kapsamda  -> `links`         (baseline'in parcasi, restore edilir)
 *   - tek ucu kapsamda     -> `externalLinks` (referans; hedef varsa geri kurulur)
 *   - hicbir ucu kapsamda degil -> disarida birakilir
 *
 * @param {object} state collectProjectState ciktisi
 * @param {string[]|null} modules null ise kapsam tum projedir (her sey girer)
 */
export function scopeState(state, modules) {
  const inScope = scopeMatcher(modules);
  const requirements = state.requirements.filter((r) => inScope('requirement', r.type));
  const testCases = state.testCases.filter((t) => inScope('testcase', t.type));
  const glossary = state.glossary.filter(() => inScope('glossary', null));

  const ids = new Set();
  for (const r of requirements) ids.add(r.id);
  for (const t of testCases) ids.add(t.id);
  for (const g of glossary) ids.add(g.id);

  const index = entityIndex(state);
  const links = [];
  const externalLinks = [];
  for (const link of state.links) {
    const fromIn = ids.has(link.fromId);
    const toIn = ids.has(link.toId);
    if (fromIn && toIn) {
      links.push(link);
      continue;
    }
    if (!fromIn && !toIn) continue;
    const insideId = fromIn ? link.fromId : link.toId;
    const outsideId = fromIn ? link.toId : link.fromId;
    const outside = index.get(outsideId);
    externalLinks.push({
      id: link.id,
      fromId: link.fromId,
      toId: link.toId,
      type: link.type,
      isSuspect: link.isSuspect,
      createdAt: link.createdAt,
      createdBy: link.createdBy,
      rationale: link.rationale ?? null,
      fromTextId: index.get(link.fromId)?.textId || link.fromId,
      toTextId: index.get(link.toId)?.textId || link.toId,
      // Kapsam disindaki UC: kodu, tipi, modulu ve o anki surumu ile.
      insideId,
      outsideId,
      outsideTextId: outside?.textId || outsideId,
      outsideEntityType: outside?.entityType || null,
      outsideModule: outside?.module || null,
      outsideVersion: outside?.version ?? null,
      // Bag kapsamdaki kayittan mi cikiyor, ona mi geliyor?
      direction: fromIn ? 'outgoing' : 'incoming',
    });
  }

  // Modul kapsaminda: ust dugumu kapsamda olan KAPSAM DISI cocuklar (kapsamdaki
  // kayit silinip geri gelirse parentId bosa dusen cocuklari yeniden baglamak
  // icin — BSL-11). Proje kapsaminda yoktur.
  const externalParents = modules
    ? state.requirements
        .filter((r) => !ids.has(r.id) && r.parentId && ids.has(r.parentId))
        .map((r) => ({ childId: r.id, childTextId: r.text_id, parentId: r.parentId }))
    : [];

  return { requirements, testCases, glossary, links, externalLinks, externalParents, ids };
}

/**
 * Ayni kapsam icindeki bir sonraki BASELINE surum numarasi.
 *
 * Sayac `moduleKey` bazlidir: her modulun baseline gecmisi ve surum numarasi
 * BAGIMSIZ ilerler (SRS v1 → v2 iken SDD hala v1 olabilir). Proje geneli ve
 * cok modullu baseline'lar (moduleKey = null) ortak bir proje sayacini
 * kullanir. Siradan snapshot ve guvenlik kopyalari surum ALMAZ.
 *
 * BSL-13: sayac KALICIDIR (IdCounter) ve proje kilidi altinda artar — eszamanli
 * baseline'lar benzersiz surum alir, silinen baseline'in surumu yeniden verilmez.
 * Cagiran, transaction icinde `lockProject` ile kilidi almis olmalidir.
 */
async function allocateBaselineVersion(tx, projectId, moduleKey) {
  const scope = `baseline-version:${moduleKey ?? '__project'}`;
  const [counter, agg] = await Promise.all([
    tx.idCounter.findUnique({ where: { projectId_scope: { projectId, scope } } }),
    tx.projectSnapshot.aggregate({
      where: { projectId, isBaseline: true, moduleKey: moduleKey ?? null },
      _max: { version: true },
    }),
  ]);
  const next = Math.max(counter?.value ?? 0, agg._max.version || 0) + 1;
  await tx.idCounter.upsert({
    where: { projectId_scope: { projectId, scope } },
    create: { projectId, scope, value: next },
    update: { value: next },
  });
  return next;
}

// BSL-09: serbest metin alanlarinin uzunluk siniri ve baseline gerekcesinin asgari uzunlugu
// (1 karakterlik "x" gerekcesi ya da 100k karakterlik ad kabul edilmez).
const TEXT_LIMITS = { name: 200, label: 100, description: 5000, reason: 2000 };
const BASELINE_MIN_REASON = 3;
function assertTextLimits(fields) {
  for (const [key, value] of Object.entries(fields)) {
    if (value != null && String(value).length > TEXT_LIMITS[key]) {
      throw bad(`${key} en fazla ${TEXT_LIMITS[key]} karakter olabilir.`, 400, 'INVALID_FIELD');
    }
  }
}
function assertBaselineReason(reason) {
  if (!reason) throw bad('Baseline için gerekçe zorunludur.', 400, 'REASON_REQUIRED');
  if (reason.length < BASELINE_MIN_REASON || !isMeaningfulReason(reason)) {
    throw bad(`Baseline gerekçesi en az ${BASELINE_MIN_REASON} karakter olmalıdır.`, 400, 'REASON_REQUIRED');
  }
}

const DUPLICATE_NAME_MSG = 'Bu adla bir anlık görüntü zaten var. Farklı bir ad girin.';

/** Beklenen veritabani hatalarini (yaris/cakisma) temiz 4xx'e cevirir. */
function mapDbError(e) {
  if (e?.status) return e;
  if (e?.code === 'P2002') {
    const target = JSON.stringify(e?.meta?.target ?? '');
    if (/name/.test(target) && /projectId/.test(target)) return bad(DUPLICATE_NAME_MSG, 409, 'SNAPSHOT_NAME_EXISTS');
    return bad(
      'Geri yüklenecek kaydın kodu veya parça numarası mevcut bir kayıtla çakışıyor.',
      409,
      'SNAPSHOT_RESTORE_CONFLICT',
    );
  }
  if (['P2034', 'P2028'].includes(e?.code) || /40P01|40001|deadlock/i.test(String(e?.message ?? ''))) {
    return bad('Eşzamanlı bir işlemle çakıştı. Yeniden deneyin.', 409, 'SNAPSHOT_CONCURRENT_CHANGE');
  }
  return e;
}

/**
 * Snapshot satirini + ogelerini bir transaction'in ICINDE yazar. Cagiran
 * `lockProject` ile kilidi almis olmalidir. `state` verilirse yeniden okunmaz.
 */
async function writeSnapshot(tx, projectId, ctx, actor, flatten, state) {
  const { name, label, description, isBaseline, kind, reason, restoredFromId, scope, modules, setId, clearance } = ctx;
  const moduleKey = scope === SCOPE.MODULE && modules.length === 1 ? modules[0] : null;
  const live = state ?? (await collectProjectState(tx, projectId));
  const scoped = scopeState(live, modules);
  const { requirements, testCases, glossary, links, externalLinks, externalParents } = scoped;
  const projectWide = !modules;

  // Link satirlarinda o ANDAKI text_id'ler de saklanir: kayit sonradan
  // silinse bile fark raporu "hangi kod hangi koda bagliydi" diyebilsin.
  const textIdOf = new Map();
  for (const r of live.requirements) textIdOf.set(r.id, r.text_id);
  for (const t of live.testCases) textIdOf.set(t.id, t.text_id);
  for (const g of live.glossary) textIdOf.set(g.id, g.text_id);

  const snap = await tx.projectSnapshot.create({
    data: {
      projectId,
      name,
      label,
      description,
      isBaseline,
      clearanceLevel: clearance,
      kind,
      reason,
      restoredFromId: restoredFromId ?? null,
      scope,
      modules: modules ?? undefined,
      moduleKey,
      version: isBaseline ? await allocateBaselineVersion(tx, projectId, moduleKey) : null,
      setId: setId ?? null,
      createdBy: actor ?? null,
    },
  });

  const items = [];
  const push = (entityType, entityId, data) => items.push({ snapshotId: snap.id, entityType, entityId, data });

  for (const r of requirements) {
    push('requirement', r.id, { ...flatten(r), assigneeIds: live.reqAssigneeMap.get(r.id) || [] });
  }
  for (const t of testCases) {
    push('testcase', t.id, { ...flatten(t), assigneeIds: live.tcAssigneeMap.get(t.id) || [] });
  }
  for (const g of glossary) push('glossary', g.id, g);
  for (const l of links) {
    push('link', l.id, {
      id: l.id,
      projectId: l.projectId,
      fromId: l.fromId,
      toId: l.toId,
      type: l.type,
      // Issue #128: supheli (suspect) durumu farkta gorunmeli.
      isSuspect: l.isSuspect,
      createdAt: l.createdAt,
      createdBy: l.createdBy,
      rationale: l.rationale ?? null,
      fromTextId: textIdOf.get(l.fromId) || l.fromId,
      toTextId: textIdOf.get(l.toId) || l.toId,
    });
  }
  // Kapsam disina giden baglar: referans olarak saklanir (hedef varsa geri kurulur).
  for (const ext of externalLinks) push('externalLink', ext.id, ext);
  for (const ep of externalParents) push('externalParent', ep.childId, ep);
  // Oznitelik SEMASI ve menu duzeni kapsamdan BAGIMSIZ olarak saklanir:
  // ikisi de proje geneli olup, donmus kayitlarin tek basina yorumlanmasi
  // icin gereklidir (#99). Modul baseline'i RESTORE edilirken bunlara
  // DOKUNULMAZ — kapsam disi sayilirlar (bkz. restoreSnapshot).
  for (const d of live.attributeDefs) push('attributeDef', d.id, d);
  // Menu duzeni TEK satirdir (ic ice items[] hiyerarsiyi tasir).
  push('navLayout', projectId, live.navLayout);
  // 1b: projenin veri modeli (madde tipleri, bag tipleri, kurallar) SALT OKUNUR kanit
  // olarak; restore modeli DEGISTIRMEZ (notRestored). Model satiri olmayan (yerlesik)
  // projede yakalanmaz.
  const dataModelNow = await getModel(tx, projectId);
  if (!dataModelNow.isBuiltin) {
    for (const row of modelSnapshotRows(dataModelNow)) push(row.entityType, row.entityId, row.data);
  }
  // 5b: projenin yasam dongusu tanimlari (yerlesikte yakalanmaz; restore DEGISTIRMEZ).
  const workflowNow = await loadWorkflowModel(tx, projectId);
  if (!workflowNow.isBuiltin) {
    for (const row of workflowSnapshotRows(workflowNow)) push(row.entityType, row.entityId, row.data);
  }

  // BSL-04: oy satirlari, yorumlar, gereksinim gecmisi KAPSAMDAKI kayitlarla;
  // bilesen agaci ve proje ayarlari yalniz proje kapsaminda.
  const inIds = (id) => scoped.ids.has(id);
  for (const a of live.approvals) if (inIds(a.entityId)) push('approval', a.id, a);
  for (const c of live.comments) if (inIds(c.entityId)) push('comment', c.id, c);
  const reqIds = new Set(requirements.map((r) => r.id));
  for (const h of live.histories) if (reqIds.has(h.requirementId)) push('history', h.id, h);
  const types = ['approval', 'comment', 'history'];
  if (!dataModelNow.isBuiltin) types.push('dataModel');
  if (!workflowNow.isBuiltin) types.push('workflow');
  // Faz 3: kosumlar KANIT olarak (salt okunur; restore EDILMEZ). Yalniz test
  // iceren kapsamlarda yakalanir.
  if (scopeIncludesTests(modules)) {
    const testIds = new Map(testCases.map((t) => [t.id, t.text_id]));
    for (const r of live.testRuns) {
      if (testIds.has(r.testCaseId)) push('testRun', r.id, { ...r, testTextId: testIds.get(r.testCaseId) });
    }
    types.push('testRun');
  }
  if (modules) types.push('externalParent');
  if (projectWide) {
    for (const c of live.components) push('component', c.id, c);
    if (live.project) push('projectSettings', projectId, pick(live.project, PROJECT_SETTING_COLUMNS));
    types.push('component', 'projectSettings');
  }
  // Faz 2 (IP-2.6): kapsamdaki ogeleri kapsayan KAPANMIS gozden gecirme
  // kayitlari kanit olarak (ozetiyle) eklenir; geri yuklemede kullanilmaz.
  const records = await tx.reviewRecord.findMany({
    where: { projectId },
    select: {
      id: true,
      campaignId: true,
      contentHash: true,
      signed: true,
      createdAt: true,
      entityIds: true,
      campaign: { select: { seq: true, title: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  for (const rec of records) {
    const covered = rec.entityIds.filter((id) => scoped.ids.has(id));
    if (!covered.length) continue;
    push('reviewRecord', rec.id, {
      recordId: rec.id,
      campaignId: rec.campaignId,
      campaignCode: `GG-${rec.campaign.seq}`,
      title: rec.campaign.title,
      contentHash: rec.contentHash,
      signed: rec.signed,
      closedAt: rec.createdAt,
      coveredItems: covered.length,
    });
  }
  if (records.length) types.push('reviewRecord');
  // Tartisma zincirleri ve yorumlari kanit olarak yakalanir (salt okunur; geri yuklenmez).
  // threads.js tembel yuklenir: ust duzey import dongusel bagimlilik olusturur (docExport -> baselines -> threads).
  const { threadSnapshotItems } = await import('./threads.js');
  const threads = await threadSnapshotItems(tx, projectId, { entityIds: projectWide ? null : scoped.ids });
  for (const th of threads) push('thread', th.entityId, th.data);
  if (threads.length) types.push('thread');
  push('captureMeta', snap.id, { version: CAPTURE_VERSION, types });
  // Baseline'in icerik ozeti: okurken yeniden hesaplanip karsilastirilir.
  if (isBaseline) push('integrity', snap.id, { algorithm: 'sha256', hash: computeItemsHash(items) });

  for (const part of chunks(items, 1000)) await tx.snapshotItem.createMany({ data: part });
  return snap;
}

/** Istek govdesinden dogrulanmis, yazmaya hazir snapshot baglami. */
async function snapshotContext(prisma, projectId, opts) {
  const clearance = await assertFullProjectClearance(prisma, projectId);
  const name = String(opts?.name ?? '').trim();
  if (!name) throw bad('Anlık görüntünün adı zorunludur.', 400, 'SNAPSHOT_NAME_REQUIRED');
  const isBaseline = Boolean(opts?.isBaseline);
  const kind = opts?.kind || (isBaseline ? SNAPSHOT_KIND.BASELINE : SNAPSHOT_KIND.MANUAL);
  const reason = opts?.reason == null ? null : String(opts.reason).trim() || null;
  assertTextLimits({ name, label: opts?.label, description: opts?.description, reason });
  // Baseline "resmi" bir isarettir: neden donduruldugu yazilmadan alinamaz.
  if (isBaseline) assertBaselineReason(reason);
  const { scope, modules } = normalizeScope(opts ?? {});
  return {
    name,
    label: opts?.label ? String(opts.label).trim() : null,
    description: String(opts?.description ?? '').trim(),
    isBaseline,
    kind,
    reason,
    restoredFromId: opts?.restoredFromId ?? null,
    scope,
    modules,
    setId: opts?.setId ?? null,
    clearance,
  };
}

/**
 * Snapshot + items'i TEK transaction icinde yazar.
 * @param {object} opts { name, label, description, isBaseline, kind, reason,
 *                        restoredFromId, scope, modules, setId }
 */
export async function createSnapshot(prisma, projectId, opts, actor, flatten) {
  const ctx = await snapshotContext(prisma, projectId, opts);
  try {
    return await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      return writeSnapshot(tx, projectId, ctx, actor, flatten);
    }, TX_OPTIONS);
  } catch (e) {
    throw mapDbError(e);
  }
}

/**
 * BASELINE SET: birden cok MODUL baseline'ini tek bir teslim noktasi altinda
 * toplar ("CDR paketi" = SRS v1.0 + SDD v1.2 + Test Plani v1.0).
 *
 * DOORS davranisi: set bir kopya DEGILDIR — her modul icin AYRI bir baseline
 * alinir ve her biri KENDI surum gecmisinde ilerler; set yalnizca onlari bir
 * arada adlandirir. Bu yuzden setin silinmesi baseline'lari yok etmez.
 *
 * @returns {Promise<{set: object, snapshots: object[]}>}
 */
export async function createBaselineSet(prisma, projectId, opts, actor, flatten) {
  const name = String(opts?.name ?? '').trim();
  if (!name) throw bad('Baseline setinin adı zorunludur.', 400, 'BASELINE_SET_NAME_REQUIRED');
  const { scope, modules } = normalizeScope(opts ?? {});
  if (scope !== SCOPE.MODULE || modules.length < 2) {
    throw bad('Baseline seti için en az iki modül seçin.', 400, 'BASELINE_SET_MODULES_REQUIRED');
  }
  const reason = opts?.reason == null ? null : String(opts.reason).trim() || null;
  assertTextLimits({ name, label: opts?.label, description: opts?.description, reason });
  if (opts?.isBaseline) assertBaselineReason(reason);

  // BSL-32: setin TUM modul baseline'lari TEK transaction'da, proje kilidi
  // altinda alinir -> hepsi AYNI andaki durumu yansitir (eskiden her modul ayri
  // transaction'daydi; aralarinda yapilan bir duzenleme setin bir kismina
  // girip digerine girmiyordu). Ya hepsi ya hicbiri (rollback).
  const contexts = [];
  for (const moduleKey of modules) {
    contexts.push(
      await snapshotContext(prisma, projectId, {
        name: `${name} · ${moduleLabel(moduleKey)}`,
        label: opts?.label,
        description: opts?.description,
        isBaseline: opts?.isBaseline,
        reason,
        scope: SCOPE.MODULE,
        modules: [moduleKey],
      }),
    );
  }
  let set;
  let snapshots;
  try {
    ({ set, snapshots } = await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const created = await tx.baselineSet.create({
        data: {
          projectId,
          name,
          label: opts?.label ? String(opts.label).trim() : null,
          description: String(opts?.description ?? '').trim(),
          reason,
          createdBy: actor ?? null,
        },
      });
      // Canli durum bir kez (kilit altinda) okunur; tum moduller ayni andan yazilir.
      const live = await collectProjectState(tx, projectId);
      const rows = [];
      for (const ctx of contexts) {
        rows.push(await writeSnapshot(tx, projectId, { ...ctx, setId: created.id }, actor, flatten, live));
      }
      return { set: created, snapshots: rows };
    }, TX_OPTIONS));
  } catch (e) {
    throw mapDbError(
      e?.code === 'P2002' && /BaselineSet/.test(String(e?.meta?.modelName ?? ''))
        ? bad('Bu adla bir baseline seti zaten var.', 409, 'BASELINE_SET_NAME_EXISTS')
        : e,
    );
  }

  return { set, snapshots };
}

/**
 * Kapsam secimine gore dogru yolu secer:
 *   tek modul / tum proje  -> tek snapshot
 *   birden cok modul       -> baseline SET (modul basina bir baseline)
 *
 * @returns {Promise<{set: object|null, snapshots: object[], snapshot: object}>}
 */
// Asama 0: "resmi baseline" isareti yalniz gercek boolean olabilir
// ("false" metni ya da 1 gibi degerler Boolean() ile true'ya donusmesin).
function assertBooleanFlag(value, key) {
  if (value !== undefined && typeof value !== 'boolean')
    throw bad(`${key} true ya da false olmalıdır.`, 400, 'INVALID_FIELD');
}

export async function createSnapshotForScope(prisma, projectId, body, actor, flatten) {
  assertBooleanFlag(body?.isBaseline, 'isBaseline');
  const { scope, modules } = normalizeScope(body ?? {});
  if (scope === SCOPE.MODULE && modules.length > 1) {
    const { set, snapshots } = await createBaselineSet(prisma, projectId, { ...body, modules }, actor, flatten);
    return { set, snapshots, snapshot: snapshots[0] };
  }
  const snapshot = await createSnapshot(prisma, projectId, { ...body, scope, modules }, actor, flatten);
  return { set: null, snapshots: [snapshot], snapshot };
}

// ---------------------------------------------------------------------------
//  Restore — onizleme + uygulama
// ---------------------------------------------------------------------------

const GROUPED_TYPES = [
  'itemType',
  'linkType',
  'linkRule',
  'workflow',
  'requirement',
  'testcase',
  'glossary',
  'link',
  'externalLink',
  'externalParent',
  'attributeDef',
  'component',
  'approval',
  'comment',
  'history',
  'testRun',
];

/**
 * BSL-18: gereksinim / test / sozluk ogelerinin `text_id`'sini canli (ya da
 * RENAME izine gore guncel) koda esler. Ogeler KOPYALANIR; snapshot verisi
 * (ve butunluk ozeti) degismez.
 */
function keepLiveTextIds(grouped, live, renamedTo = new Map()) {
  const current = new Map();
  for (const rows of [live.requirements, live.testCases, live.glossary]) {
    for (const r of rows) current.set(r.id, r.text_id);
  }
  const out = { ...grouped };
  for (const type of ['requirement', 'testcase', 'glossary']) {
    out[type] = grouped[type].map((item) => {
      const want = current.get(item.entityId) ?? renamedTo.get(item.entityId);
      if (!want || want === item.data?.text_id) return item;
      return { ...item, data: { ...item.data, text_id: want }, originalTextId: item.data?.text_id ?? null };
    });
  }
  return out;
}

/** Snapshot satirlarini tipe gore gruplar. */
function groupItems(items) {
  const grouped = Object.fromEntries(GROUPED_TYPES.map((t) => [t, []]));
  grouped.navLayout = null;
  grouped.projectSettings = null;
  grouped.captureMeta = null;
  for (const item of items) {
    if (item.entityType === 'navLayout') grouped.navLayout = item.data;
    else if (item.entityType === 'projectSettings') grouped.projectSettings = item.data;
    else if (item.entityType === 'captureMeta') grouped.captureMeta = item.data;
    else if (grouped[item.entityType]) grouped[item.entityType].push(item);
  }
  return grouped;
}

async function loadSnapshot(prisma, projectId, snapshotId) {
  const snapshot = await prisma.projectSnapshot.findUnique({ where: { id: snapshotId }, include: { items: true } });
  if (!snapshot || snapshot.projectId !== projectId) throw bad('Anlık görüntü bulunamadı.', 404, 'SNAPSHOT_NOT_FOUND');
  return snapshot;
}

/** Snapshot satirinin kapsam listesi (Json alan; eski kayitlarda null). */
const modulesOf = (snapshot) => (Array.isArray(snapshot?.modules) ? snapshot.modules : null);

/** Snapshot ust verisi — API yanitlarinda ortak sekil. */
export function snapshotMeta(snapshot) {
  return {
    id: snapshot.id,
    name: snapshot.name,
    label: snapshot.label,
    isBaseline: snapshot.isBaseline,
    kind: snapshot.kind,
    scope: snapshot.scope,
    modules: modulesOf(snapshot),
    moduleKey: snapshot.moduleKey ?? null,
    version: snapshot.version ?? null,
    setId: snapshot.setId ?? null,
    setName: snapshot.set?.name ?? null,
    createdAt: snapshot.createdAt,
    createdBy: snapshot.createdBy,
  };
}

/** Bir snapshot satirini kisaca tanitan kod/etiket. */
function labelOfItem(entityType, data, entityId) {
  if (entityType === 'link' || entityType === 'externalLink') {
    return `${data.fromTextId || data.fromId} -> ${data.toTextId || data.toId} (${data.type})`;
  }
  if (entityType === 'attributeDef') return data.key || data.label || entityId;
  if (entityType === 'component') return data.name || data.partNo || entityId;
  return data.text_id || data.term || data.title || entityId;
}

/**
 * Secim (kismi restore) listesini normalize eder.
 * @param {string[]|null|undefined} raw geri yuklenecek entityId listesi
 * @returns {Set<string>|null} null = TAM restore
 */
export function normalizeSelection(raw) {
  if (raw == null) return null;
  if (!Array.isArray(raw)) throw bad('Seçim listesi dizi olmalıdır.', 400, 'INVALID_SELECTION');
  const ids = raw.map((id) => String(id).trim()).filter(Boolean);
  if (ids.length === 0) throw bad('Kısmi geri yükleme için en az bir kayıt seçin.', 400, 'INVALID_SELECTION');
  return new Set(ids);
}

/** Secimdeki her id snapshot'ta geri yuklenebilir bir kayit olmali (BSL-27). */
function assertSelectionKnown(grouped, picked, projectWide) {
  if (!picked) return;
  const known = new Set();
  for (const type of RESTORABLE_TYPES) {
    if ((type === 'attributeDef' || type === 'component') && !projectWide) continue;
    for (const item of grouped[type]) known.add(item.entityId);
  }
  const unknown = [...picked].filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw bad(
      `Seçimdeki ${unknown.length} kayıt bu anlık görüntüde bulunmuyor veya geri yüklenemiyor: ${unknown.slice(0, 5).join(', ')}.`,
      400,
      'INVALID_SELECTION',
    );
  }
}

/** Baseline'in icerik ozeti tutmuyorsa restore REDDEDILIR (409). */
function assertIntegrity(snapshot) {
  const { ok } = integrityOfItems(snapshot.items);
  if (ok === false) {
    throw bad(
      `"${snapshot.name}" içerik özeti (SHA-256) doğrulanamadı. Baseline değiştirilmiş olabilir.`,
      409,
      'SNAPSHOT_INTEGRITY_FAILED',
    );
  }
}

// notRestored gerekceleri (UI'da oldugu gibi gosterilebilir).
const MODULE_SCOPE_REASON = {
  attributeDef: 'Projenin öznitelik şeması modül geri yüklemesinin kapsamı dışındadır.',
  component: 'Projenin bileşen ağacı modül geri yüklemesinin kapsamı dışındadır.',
  projectSettings:
    'Proje ayarları (kod öneki, parça numarası biçimi ve blok adımı) modül geri yüklemesinin kapsamı dışındadır.',
};
const TEST_RUN_REASON =
  'Test koşumları değiştirilemez kanıtlardır. Baseline koşumları yalnızca referans olarak saklar.';

const capsOf = (grouped) => new Set(grouped.captureMeta?.types ?? []);

const idMap = (rows) => new Map(rows.map((r) => [r.id, r]));

/**
 * Restore'un TEK hesap noktasi: snapshot <-> canli durum farkindan, neyin
 * eklenecegini/guncelleneceğini/silinecegini cikarir. Hem onizleme hem
 * uygulama bunu kullanir (onizleme = uygulananin birebir ozeti, BSL-07).
 *
 * @param {object} env { documentIds:Set, memberIds:Set }
 */
function computeWork(snapshot, rawGrouped, live, picked, env, revived = new Set()) {
  const modules = modulesOf(snapshot);
  const projectWide = snapshot.scope !== SCOPE.MODULE;
  const caps = capsOf(rawGrouped);
  const partial = Boolean(picked);
  // BSL-18: proje ayarlari (codePrefix) yalniz TAM proje restore'unda (ve
  // ayarlari yakalamis snapshot'ta) geri yazilir. Diger restore'larda (modul /
  // kismi) kimlikler eski oneke CEVRILMEZ: canli kaydin kodu korunur, canlida
  // olmayan kayit RENAME izindeki son koduyla doner. Aksi halde proje yeni
  // onekte kalirken kayitlar eski koda donuyor ve kod uzayi karisiyordu.
  const settingsRestored =
    projectWide && !partial && caps.has('projectSettings') && Boolean(rawGrouped.projectSettings);
  const grouped = settingsRestored ? rawGrouped : keepLiveTextIds(rawGrouped, live, env.renamedTo);
  const liveScoped = scopeState(live, modules);
  const sel = (items) => (picked ? items.filter((i) => picked.has(i.entityId)) : items);
  const validUser = (id) => (id && env.memberIds.has(id) ? id : null);

  const liveBy = {
    requirement: idMap(live.requirements),
    testcase: idMap(live.testCases),
    glossary: idMap(live.glossary),
    component: idMap(live.components),
    attributeDef: idMap(live.attributeDefs),
    link: idMap(live.links),
  };
  const scopedLive = {
    requirement: liveScoped.requirements,
    testcase: liveScoped.testCases,
    glossary: liveScoped.glossary,
    component: live.components,
    attributeDef: live.attributeDefs,
  };
  // Bilesen agaci yalniz yakalanmis (captureMeta) proje snapshot'larinda restore
  // edilir: eski snapshot'ta bilesen YOKTUR, canli bilesenler silinmemeli.
  const enabled = (type) =>
    type === 'attributeDef' ? projectWide : type === 'component' ? projectWide && caps.has('component') : true;

  const textIdOf = new Map();
  for (const m of [live.requirements, live.testCases, live.glossary]) for (const r of m) textIdOf.set(r.id, r.text_id);
  for (const type of ['requirement', 'testcase', 'glossary']) {
    for (const i of grouped[type]) if (!textIdOf.has(i.entityId)) textIdOf.set(i.entityId, i.data.text_id);
  }

  // 1) Silinecekler (yalniz TAM restore) ve olusturulacaklar.
  const work = { modules, projectWide, partial, caps, textIdOf, types: {} };
  for (const type of ['requirement', 'testcase', 'glossary', 'component', 'attributeDef']) {
    const all = enabled(type) ? grouped[type] : [];
    const snapIds = new Set(all.map((i) => i.entityId));
    const items = sel(all);
    work.types[type] = {
      items,
      create: items.filter((i) => !liveBy[type].has(i.entityId)),
      update: [],
      remove: picked || !enabled(type) ? [] : scopedLive[type].filter((row) => !snapIds.has(row.id)),
    };
  }
  const deletedIds = new Set();
  for (const type of ['requirement', 'testcase', 'glossary']) {
    for (const row of work.types[type].remove) deletedIds.add(row.id);
  }
  const deletedComponentIds = new Set(work.types.component.remove.map((c) => c.id));
  const createdIds = new Set();
  for (const type of ['requirement', 'testcase', 'glossary']) {
    for (const i of work.types[type].create) createdIds.add(i.entityId);
  }
  const reqAfterSet = new Set([
    ...live.requirements.filter((r) => !deletedIds.has(r.id)).map((r) => r.id),
    ...work.types.requirement.create.map((i) => i.entityId),
  ]);
  const compAfterSet = new Set([
    ...live.components.filter((c) => !deletedComponentIds.has(c.id)).map((c) => c.id),
    ...work.types.component.create.map((i) => i.entityId),
  ]);
  const entityAfter = (id) =>
    reqAfterSet.has(id) ||
    createdIds.has(id) ||
    (!deletedIds.has(id) && (liveBy.testcase.has(id) || liveBy.glossary.has(id)));

  const effParent = (id) => (id && reqAfterSet.has(id) ? id : null);
  const effComponent = (id) => (id && compAfterSet.has(id) ? id : null);
  const effDoc = (id) => (id && env.documentIds.has(id) ? id : null);
  // Urun agaci: snapshot'taki belge baglarindan yalniz hala var olan belgeler (sirali).
  const effComponentDocs = (ids) => [...new Set(ids.filter((id) => env.specDocumentIds?.has(id)))].sort();
  const assigneesOf = (map, id) => map.get(id) || [];
  const wantedAssignees = (data) => (data.assigneeIds || []).filter((id) => env.memberIds.has(id));

  // 2) Degisenler — yalniz gercekten FARKLI olanlar (BSL-07).
  const changedFields = {
    requirement(row, data) {
      const f = REQUIREMENT_COLUMNS.filter((c) => data[c] !== undefined && !sameValue(row[c], data[c]));
      const liveParent = row.parentId && !deletedIds.has(row.parentId) ? row.parentId : null;
      if (!sameValue(liveParent, effParent(data.parentId))) f.push('parentId');
      if (data.componentId !== undefined) {
        const liveComp = row.componentId && !deletedComponentIds.has(row.componentId) ? row.componentId : null;
        if (!sameValue(liveComp, effComponent(data.componentId))) f.push('componentId');
      }
      if (!sameValue(row.assigneeId, validUser(data.assigneeId))) f.push('assigneeId');
      if (!sameValue(row.sourceDocumentId, effDoc(data.sourceDocumentId))) f.push('sourceDocumentId');
      if (!sameValue(assigneesOf(live.reqAssigneeMap, row.id), wantedAssignees(data))) f.push('assigneeIds');
      return f;
    },
    testcase(row, data) {
      const f = TESTCASE_COLUMNS.filter((c) => data[c] !== undefined && !sameValue(row[c], data[c]));
      if (!sameValue(row.assigneeId, validUser(data.assigneeId))) f.push('assigneeId');
      if (!sameValue(assigneesOf(live.tcAssigneeMap, row.id), wantedAssignees(data))) f.push('assigneeIds');
      return f;
    },
    glossary: (row, data) => GLOSSARY_COLUMNS.filter((c) => data[c] !== undefined && !sameValue(row[c], data[c])),
    component(row, data) {
      const f = COMPONENT_COLUMNS.filter((c) => data[c] !== undefined && !sameValue(row[c], data[c]));
      const liveParent = row.parentId && !deletedComponentIds.has(row.parentId) ? row.parentId : null;
      if (!sameValue(liveParent, effComponent(data.parentId))) f.push('parentId');
      if (Array.isArray(data.documentIds) && !sameValue(row.documentIds || [], effComponentDocs(data.documentIds)))
        f.push('documentIds');
      return f;
    },
    attributeDef: (row, data) =>
      ATTRIBUTE_DEF_COLUMNS.filter((c) => data[c] !== undefined && !sameValue(row[c], data[c])),
  };
  for (const type of Object.keys(changedFields)) {
    for (const item of work.types[type].items) {
      const row = liveBy[type].get(item.entityId);
      if (!row) continue;
      const fields = changedFields[type](row, item.data);
      // Cop kutusundan geri alinan kayit icerik ayni olsa da DEGISMISTIR.
      if (fields.length === 0 && revived.has(item.entityId)) fields.push('deletedAt');
      if (fields.length > 0) work.types[type].update.push({ item, row, fields });
    }
  }

  // 3) Baglar. Silinen kaydin TUM baglari (kapsam disi uc dahil) temizlenir
  //    (BSL-10): yetim bag kalmaz.
  const linkItems = sel(grouped.link);
  const snapLinkIds = new Set(grouped.link.map((i) => i.entityId));
  const linkRemoveMap = new Map();
  if (!picked) {
    for (const l of liveScoped.links) if (!snapLinkIds.has(l.id)) linkRemoveMap.set(l.id, l);
  }
  for (const l of live.links) {
    if (deletedIds.has(l.fromId) || deletedIds.has(l.toId)) linkRemoveMap.set(l.id, l);
  }
  const linkKey = (l) => `${l.fromId}|${l.toId}|${l.type}`;
  const liveKeys = new Map(live.links.filter((l) => !linkRemoveMap.has(l.id)).map((l) => [linkKey(l), l.id]));
  const linkCreate = [];
  const linkUpdate = [];
  const linkSkipped = [];
  const endpointOk = (id) => entityAfter(id);
  for (const item of linkItems) {
    const row = liveBy.link.get(item.entityId);
    if (!row) {
      if (!endpointOk(item.data.fromId) || !endpointOk(item.data.toId)) {
        if (picked)
          throw bad(
            `Seçilen bağlantının ucu bulunamadı (${labelOfItem('link', item.data, item.entityId)}). Önce bağlantının uçlarını da seçin.`,
            400,
            'DANGLING_RELATION',
          );
        linkSkipped.push(item);
        continue;
      }
      if (liveKeys.has(linkKey(item.data)) && liveKeys.get(linkKey(item.data)) !== item.entityId) continue; // zaten var
      liveKeys.set(linkKey(item.data), item.entityId);
      linkCreate.push(item);
    } else {
      const fields = LINK_COLUMNS.filter((c) => item.data[c] !== undefined && !sameValue(row[c], item.data[c]));
      if (fields.length > 0) linkUpdate.push({ item, row, fields });
    }
  }
  // Geri gelen kaydin kapsam-disi baglari: diger uc hala varsa yeniden kurulur (BSL-11).
  const relink = [];
  if (!picked) {
    for (const item of grouped.externalLink) {
      const ext = item.data;
      if (!createdIds.has(ext.insideId)) continue;
      if (!entityAfter(ext.outsideId) || !entityAfter(ext.insideId)) continue;
      if (liveBy.link.has(item.entityId) && !linkRemoveMap.has(item.entityId)) continue;
      if (liveKeys.has(linkKey(ext))) continue;
      liveKeys.set(linkKey(ext), item.entityId);
      relink.push(item);
    }
  }
  const reparent = [];
  if (!picked) {
    for (const item of grouped.externalParent) {
      const ep = item.data;
      const child = liveBy.requirement.get(ep.childId);
      if (!child || deletedIds.has(child.id) || !createdIds.has(ep.parentId)) continue;
      const liveParent = child.parentId && !deletedIds.has(child.parentId) ? child.parentId : null;
      if (!liveParent) reparent.push(ep);
    }
  }
  work.links = {
    create: linkCreate,
    update: linkUpdate,
    remove: [...linkRemoveMap.values()],
    skipped: linkSkipped,
    relink,
    reparent,
  };

  // 4) Yardimci turler: oy satirlari, yorumlar, gecmis, proje ayarlari.
  const restoredEntityIds = new Set();
  const scopeAllIds = new Set();
  for (const type of ['requirement', 'testcase', 'glossary']) {
    for (const row of scopedLive[type]) scopeAllIds.add(row.id);
    for (const i of grouped[type]) scopeAllIds.add(i.entityId);
    for (const i of work.types[type].items) restoredEntityIds.add(i.entityId);
  }
  const domain = picked ? restoredEntityIds : scopeAllIds;
  const auxiliary = {};
  for (const [type, liveRows, columns] of [
    ['approval', live.approvals, APPROVAL_COLUMNS],
    ['comment', live.comments, COMMENT_COLUMNS],
  ]) {
    if (!caps.has(type)) {
      auxiliary[type] = { added: 0, updated: 0, deleted: 0, captured: false, create: [], update: [], remove: [] };
      continue;
    }
    const liveMap = idMap(liveRows);
    const snapIds = new Set(grouped[type].map((i) => i.entityId));
    const create = [];
    const update = [];
    for (const item of grouped[type]) {
      if (!domain.has(item.data.entityId) || !entityAfter(item.data.entityId)) continue;
      const row = liveMap.get(item.entityId);
      if (!row) create.push(item);
      else if (columns.some((c) => item.data[c] !== undefined && !sameValue(row[c], item.data[c])))
        update.push({ item, row });
    }
    // Snapshot'ta olmayan satirlar silinir. COP KUTUSUNA tasinan kayitlarin
    // oy/yorumlari ise KORUNUR (Faz 3: kanit/gecmis, geri yukleme ve kalici
    // silme yolu softDelete.js'in isidir).
    const remove = liveRows.filter((r) => domain.has(r.entityId) && !snapIds.has(r.id) && !deletedIds.has(r.entityId));
    auxiliary[type] = {
      added: create.length,
      updated: update.length,
      deleted: remove.length,
      captured: true,
      create,
      update,
      remove,
    };
  }
  // Gecmis: yalniz EKLENIR (append-only); canlida zaten olan satira dokunulmaz.
  if (caps.has('history')) {
    const liveHist = new Set(live.histories.map((h) => h.id));
    const create = grouped.history.filter(
      (i) =>
        !liveHist.has(i.entityId) &&
        restoredEntityIds.has(i.data.requirementId) &&
        reqAfterSet.has(i.data.requirementId),
    );
    auxiliary.history = { added: create.length, updated: 0, deleted: 0, captured: true, create };
  } else {
    auxiliary.history = { added: 0, updated: 0, deleted: 0, captured: false, create: [] };
  }
  let settings = null;
  if (projectWide && !picked && caps.has('projectSettings') && grouped.projectSettings && live.project) {
    const fields = PROJECT_SETTING_COLUMNS.filter(
      (c) => grouped.projectSettings[c] !== undefined && !sameValue(live.project[c], grouped.projectSettings[c]),
    );
    if (fields.length > 0) settings = { fields, data: pick(grouped.projectSettings, PROJECT_SETTING_COLUMNS) };
  }
  work.auxiliary = auxiliary;
  work.settings = settings;
  work.deletedIds = deletedIds;
  work.createdIds = createdIds;
  work.deletedComponentIds = deletedComponentIds;
  work.reqAfterSet = reqAfterSet;
  work.compAfterSet = compAfterSet;
  work.effParent = effParent;
  work.effComponent = effComponent;
  work.effComponentDocs = effComponentDocs;
  work.effDoc = effDoc;
  work.validUser = validUser;
  work.wantedAssignees = wantedAssignees;
  work.liveBy = liveBy;

  // Plan ozeti.
  const summary = {};
  const entries = [];
  let totals = { added: 0, updated: 0, deleted: 0 };
  const labelLive = (type, row) =>
    type === 'component' ? row.name || row.partNo || row.id : labelOfItem(type, row, row.id);
  for (const type of RESTORABLE_TYPES) {
    let created;
    let updated;
    let removed;
    if (type === 'link') {
      created = [...work.links.create, ...work.links.relink];
      updated = work.links.update;
      removed = work.links.remove;
    } else {
      created = work.types[type].create;
      updated = work.types[type].update;
      removed = work.types[type].remove;
    }
    const counts = { added: created.length, updated: updated.length, deleted: removed.length };
    for (const item of created) {
      entries.push({
        entityType: type,
        entityId: item.entityId,
        label: labelOfItem(type, item.data, item.entityId),
        action: 'add',
      });
    }
    for (const u of updated) {
      entries.push({
        entityType: type,
        entityId: u.item.entityId,
        label: labelOfItem(type, u.item.data, u.item.entityId),
        action: 'update',
        fields: u.fields,
      });
    }
    for (const row of removed) {
      const label =
        type === 'link'
          ? `${textIdOf.get(row.fromId) || row.fromId} -> ${textIdOf.get(row.toId) || row.toId} (${row.type})`
          : labelLive(type, row);
      entries.push({ entityType: type, entityId: row.id, label, action: 'delete' });
    }
    summary[type] = counts;
    totals = {
      added: totals.added + counts.added,
      updated: totals.updated + counts.updated,
      deleted: totals.deleted + counts.deleted,
    };
  }
  work.summary = summary;
  work.entries = entries;
  work.totals = totals;
  const auxCount = Object.values(auxiliary).reduce((s, a) => s + a.added + a.updated + a.deleted, 0);
  work.reparentCount = reparent.length;
  work.empty = totals.added + totals.updated + totals.deleted + auxCount + (settings ? 1 : 0) + reparent.length === 0;

  // Geri YUKLENMEYECEK ogeler (BSL-07): kullanici neyin disarida kaldigini gorur.
  const notRestored = [];
  for (const item of grouped.externalLink) {
    if (relink.includes(item)) continue;
    const e = item.data;
    notRestored.push({
      entityType: 'externalLink',
      entityId: item.entityId,
      label: `${e.fromTextId || e.fromId} -> ${e.toTextId || e.toId} (${e.type})`,
      reason: 'Kapsam dışı bağlantı referans olarak saklanır.',
    });
  }
  if (!projectWide) {
    for (const type of ['attributeDef', 'component']) {
      for (const item of grouped[type]) {
        notRestored.push({
          entityType: type,
          entityId: item.entityId,
          label: labelOfItem(type, item.data, item.entityId),
          reason: MODULE_SCOPE_REASON[type],
        });
      }
    }
    // Bilesen agaci ve proje ayarlari modul snapshot'inda yakalanmaz bile;
    // yine de acikca belirtilir: modul restore'u bunlara KESINLIKLE dokunmaz.
    for (const type of ['component', 'projectSettings']) {
      if (type === 'component' && grouped.component.length > 0) continue; // ogeler yukarida tek tek listelendi
      notRestored.push({
        entityType: type,
        entityId: null,
        label: type === 'component' ? 'Bileşen ağacı' : 'Proje ayarları',
        reason: MODULE_SCOPE_REASON[type],
      });
    }
  }
  // Faz 3: kosum kayitlari append-only KANITtir; hicbir restore onlari
  // yazmaz/ezmez/silmez. Tek satirda toplanir (binlerce kosum olabilir).
  if (grouped.testRun.length > 0) {
    notRestored.push({
      entityType: 'testRun',
      entityId: null,
      label: `${grouped.testRun.length} test koşumu`,
      count: grouped.testRun.length,
      reason: TEST_RUN_REASON,
    });
  }
  for (const type of ['approval', 'comment', 'history']) {
    if (!caps.has(type)) {
      notRestored.push({
        entityType: type,
        entityId: null,
        label: type,
        reason: 'Eski anlık görüntü bu türü içermediği için mevcut kayıtlar korunur.',
      });
    }
  }
  if (projectWide && !caps.has('component')) {
    notRestored.push({
      entityType: 'component',
      entityId: null,
      label: 'component',
      reason: 'Eski anlık görüntüde kaydedilmemiş.',
    });
  }
  // 1b: veri modeli kanit olarak saklanir; restore projenin GUNCEL modelini degistirmez.
  if (caps.has('dataModel')) {
    notRestored.push({
      entityType: 'dataModel',
      entityId: null,
      label: `veri modeli (${grouped.itemType.length} madde türü, ${grouped.linkType.length} bağlantı türü, ${grouped.linkRule.length} kural)`,
      count: grouped.itemType.length + grouped.linkType.length + grouped.linkRule.length,
      reason: 'Veri modeli salt okunur kanıttır. Geri yükleme projenin güncel modelini değiştirmez.',
    });
  }
  // 5b: yasam dongusu tanimlari da salt okunur kanittir.
  if (caps.has('workflow')) {
    notRestored.push({
      entityType: 'workflow',
      entityId: null,
      label: `yaşam döngüsü (${grouped.workflow.length} tanım)`,
      count: grouped.workflow.length,
      reason: 'yaşam döngüsü tanımları salt okunur kanıttır: geri yükleme projenin güncel tanımlarını değiştirmez',
    });
  }
  for (const item of work.links.skipped) {
    notRestored.push({
      entityType: 'link',
      entityId: item.entityId,
      label: labelOfItem('link', item.data, item.entityId),
      reason: 'Bağlantının ucu bulunamadı.',
    });
  }
  work.notRestored = notRestored;
  return work;
}

/**
 * Hiyerarsi onizlemesi: restore SONRASI olusacak requirement/Satisfies durumunu
 * (canli + work) bellekte kurar ve hierarchy.js `checkHierarchy` ile AYNI kurallarla
 * denetler (checkHierarchy yalniz iki findMany okur; sahte istemci verilir).
 * Restore hiyerarsiyi UZLASTIRMAZ — baseline yakalandigi gibi yuklenir; bu rapor
 * kullaniciya tutarsizlik getirip getirmeyecegini onceden soyler.
 */
function plannedHierarchyState(live, work) {
  const reqs = new Map();
  for (const r of live.requirements) {
    if (work.deletedIds.has(r.id)) continue;
    reqs.set(r.id, {
      id: r.id,
      text_id: r.text_id,
      title: r.title,
      type: r.type,
      parentId: r.parentId && work.reqAfterSet.has(r.parentId) ? r.parentId : null,
      clearanceLevel: r.clearanceLevel,
      locked: r.locked,
    });
  }
  for (const item of work.types.requirement.items) {
    const d = item.data;
    const cur = reqs.get(item.entityId);
    reqs.set(item.entityId, {
      id: item.entityId,
      text_id: d.text_id ?? cur?.text_id,
      title: d.title ?? cur?.title,
      type: d.type ?? cur?.type,
      parentId: work.effParent(d.parentId) ?? null,
      clearanceLevel: d.clearanceLevel ?? cur?.clearanceLevel ?? 1,
      locked: d.locked ?? cur?.locked ?? false,
    });
  }
  for (const ep of work.links.reparent) {
    const r = reqs.get(ep.childId);
    if (r) r.parentId = ep.parentId;
  }
  const removed = new Set(work.links.remove.map((l) => l.id));
  const links = new Map();
  for (const l of work.liveBy.link.values()) if (!removed.has(l.id)) links.set(l.id, l);
  for (const item of [...work.links.create, ...work.links.relink]) {
    const d = item.data;
    links.set(item.entityId, { id: item.entityId, fromId: d.fromId, toId: d.toId, type: d.type });
  }
  for (const u of work.links.update) {
    links.set(u.row.id, { ...u.row, ...pick(u.item.data, LINK_COLUMNS) });
  }
  return { reqs: [...reqs.values()], links: [...links.values()] };
}

async function summarizeHierarchy(client, projectId) {
  const report = await checkHierarchy(client, projectId);
  return {
    ok: report.ok,
    byCode: report.byCode,
    // Ilk 50 bulgu (ayrinti icin tutarlilik karti); tam liste checkHierarchy ile alinir.
    issues: report.issues.slice(0, 50).map((i) => ({
      code: i.code,
      requirementId: i.requirement?.id,
      text_id: i.requirement?.text_id,
    })),
    issuesTruncated: report.issues.length > 50,
  };
}

async function planHierarchy(live, work, projectId) {
  const { reqs, links } = plannedHierarchyState(live, work);
  // 1b: restore modeli DEGISTIRMEZ -> planlanan agac projenin GUNCEL modeliyle denetlenir.
  const fake = {
    dataModel: currentModel(),
    requirement: { findMany: async () => reqs },
    traceabilityLink: { findMany: async () => links.filter((l) => l.type === TREE_LINK_TYPE) },
  };
  return summarizeHierarchy(fake, projectId);
}

function planOf(snapshot, grouped, work) {
  const projectWide = work.projectWide;
  return {
    snapshot: snapshotMeta(snapshot),
    scope: snapshot.scope,
    modules: work.modules,
    partial: work.partial,
    summary: work.summary,
    totals: work.totals,
    entries: work.entries,
    auxiliary: Object.fromEntries(
      Object.entries(work.auxiliary).map(([k, v]) => [
        k,
        { added: v.added, updated: v.updated, deleted: v.deleted, captured: v.captured },
      ]),
    ),
    projectSettings: work.settings ? { updated: work.settings.fields } : null,
    // Kapsam disina giden baglar: sayi + (yeniden kurulacaklar haric) tam liste.
    externalLinks: grouped.externalLink.length,
    relinkedExternalLinks: work.links.relink.length,
    notRestored: work.notRestored,
    // Faz 3: kosum kanitlari — her zaman restore DISI.
    testRuns: { captured: work.caps.has('testRun'), count: grouped.testRun.length, restored: false },
    empty: work.empty,
    navLayoutRestored: projectWide && !work.partial && Boolean(grouped.navLayout),
    // Restore sonrasi hiyerarsi durumu (planlanan): {ok, byCode, issues}. Restore uzlastirmaz.
    hierarchy: work.hierarchy ?? null,
  };
}

// Soft-delete (cop kutusu) uyumu: `deletedAt` alani YALNIZ calisma zamaninda
// (dmmf) varsa kullanilir; alan yoksa bu islevler hicbir sey yapmaz.
const MODEL_FIELDS = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, new Set(m.fields.map((f) => f.name))]));

/**
 * Snapshot'ta yer alip cop kutusunda duran kayitlari GERI ALIR (ayni id/kod
 * yeniden yaratilamaz). Geri alinanlar bu restore'da guncellenmis sayilir.
 * @returns {Promise<Set<string>>} geri alinan id'ler
 */
async function reviveTrashed(tx, projectId, grouped, picked) {
  const revived = new Set();
  for (const [model, delegate, type] of [
    ['Requirement', tx.requirement, 'requirement'],
    ['TestCase', tx.testCase, 'testcase'],
    ['GlossaryTerm', tx.glossaryTerm, 'glossary'],
  ]) {
    const fields = MODEL_FIELDS.get(model);
    if (!fields?.has('deletedAt')) continue;
    const wanted = grouped[type].map((i) => i.entityId).filter((id) => !picked || picked.has(id));
    const data = { deletedAt: null };
    for (const f of ['deletedBy', 'deleteReason']) if (fields.has(f)) data[f] = null;
    for (const part of chunks(wanted, ID_CHUNK)) {
      const rows = await delegate.findMany({
        where: { projectId, id: { in: part }, deletedAt: { not: null } },
        select: { id: true },
      });
      if (rows.length === 0) continue;
      // `deletedAt` where'de ACIKCA verilmeli: aksi halde db.js varsayilan suzgeci satirlari gizler.
      await delegate.updateMany({ where: { id: { in: rows.map((r) => r.id) }, deletedAt: { not: null } }, data });
      for (const r of rows) revived.add(r.id);
    }
  }
  return revived;
}

async function restoreEnv(prisma, projectId) {
  // Dis kaynaklara isaret eden alanlarin hala gecerli olup olmadigi.
  const [documents, members, renames, specDocuments] = await Promise.all([
    prisma.projectDocument.findMany({ where: { projectId }, select: { id: true } }),
    prisma.projectMember.findMany({ where: { projectId }, select: { userId: true } }),
    // BSL-18: kod oneki gocunun (RENAME) izi — gizlilik suzgecsiz ham SQL (kimlik
    // eslemesi seviyeden bagimsiz olmali), eskiden yeniye sirali.
    prisma.$queryRaw`
      SELECT "entityId", "newValue" FROM "AuditLog"
      WHERE "projectId" = ${projectId} AND "action" = 'RENAME' AND "field" = 'text_id' AND "newValue" IS NOT NULL
      ORDER BY "createdAt" ASC, "id" ASC`,
    // Urun agaci: kalem <-> belge baglarinin hedefi olabilecek (hala var olan) belgeler.
    prisma.document.findMany({ where: { projectId }, select: { id: true } }),
  ]);
  const renamedTo = new Map();
  for (const r of renames) if (r.entityId) renamedTo.set(r.entityId, r.newValue);
  return {
    documentIds: new Set(documents.map((d) => d.id)),
    memberIds: new Set(members.map((m) => m.userId)),
    specDocumentIds: new Set(specDocuments.map((d) => d.id)),
    renamedTo,
  };
}

/**
 * Restore ONIZLEMESI: kac kayit eklenecek / guncellenecek / silinecek.
 * Hicbir sey YAZMAZ — kullanici onaylamadan uygulama yapilmaz.
 *
 * KAPSAM: yalnizca baseline'in kapsamindaki (modul) kayitlar sayilir; kapsam
 * disindaki canli kayitlar "silinecek" listesine GIRMEZ.
 *
 * SADECE GERCEKTEN DEGISECEKLER "updated" sayilir; baglar text_id ile
 * gosterilir; geri yuklenmeyecek ogeler `notRestored` altinda ayrica listelenir.
 *
 * KISMI RESTORE (`selection`): yalnizca secili kayitlar geri yuklenir ve
 * HICBIR SEY SILINMEZ.
 *
 * ÇAKIŞMA: `conflicts`, uygulamanın 409 `SNAPSHOT_RESTORE_CONFLICT` vereceği kayıtlardır. Seçim verilmemişse
 * `partialConflicts` kısmi geri yüklemeyi de anlatır: bir satır, `entityId` seçilince geçerlidir. `freedIfPicked`
 * satırı, çakışan kayıt (`holder.id`) da seçilince düşer.
 *
 * @param {object} [opts] { selection: string[] }
 */
export async function buildRestorePlan(prisma, projectId, snapshotId, opts = {}) {
  const snapshot = await loadSnapshot(prisma, projectId, snapshotId);
  const grouped = groupItems(snapshot.items);
  const picked = normalizeSelection(opts.selection);
  assertSelectionKnown(grouped, picked, snapshot.scope !== SCOPE.MODULE);
  const [live, env] = await Promise.all([collectProjectState(prisma, projectId), restoreEnv(prisma, projectId)]);
  const work = computeWork(snapshot, grouped, live, picked, env);
  work.hierarchy = await planHierarchy(live, work, projectId).catch((e) => {
    logger.error('baselines.hierarchy_preview_failed', { projectId, err: e });
    return null;
  });
  const { state, revived } = await withTrashed(prisma, projectId, grouped, picked, live);
  const check = (ids) => computeWork(snapshot, grouped, state, ids, env, revived);
  const plan = planOf(snapshot, grouped, work);
  plan.conflicts = (await restoreConflicts(prisma, projectId, revived.size ? check(picked) : work, revived)).filter(
    (c) => !c.freedIfPicked,
  );
  if (!picked) {
    const coded = ['requirement', 'testcase', 'glossary', 'component'].flatMap((type) => grouped[type]);
    const any = check(new Set(coded.map((item) => item.entityId)));
    plan.partialConflicts = await restoreConflicts(prisma, projectId, any, revived);
  }
  return plan;
}

// ----- Restore uygulama yardimcilari ---------------------------------------

const AUDIT_VALUE_MAX = 2000;
const clip = (v) => {
  if (v === undefined || v === null) return null;
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  return text.length > AUDIT_VALUE_MAX ? `${text.slice(0, AUDIT_VALUE_MAX)}…` : text;
};

function fieldAudit(fields, row, data) {
  const oldValue = {};
  const newValue = {};
  for (const f of fields) {
    oldValue[f] = f === 'deletedAt' ? '(cop kutusunda)' : clip(row[f]);
    newValue[f] = f === 'deletedAt' ? null : clip(data[f]);
  }
  return { field: fields.join(','), oldValue: JSON.stringify(oldValue), newValue: JSON.stringify(newValue) };
}

/** createMany'i bind-parametre sinirina uygun parcalarla yazar. */
async function createChunked(delegate, rows, size = CREATE_CHUNK, extra = {}) {
  for (const part of chunks(rows, size)) {
    if (part.length > 0) await delegate.createMany({ data: part, ...extra });
  }
}

async function deleteByIds(delegate, ids) {
  for (const part of chunks(ids, ID_CHUNK)) {
    if (part.length > 0) await delegate.deleteMany({ where: { id: { in: part } } });
  }
}

/**
 * Snapshot'i canli duruma geri yukler.
 *
 *   0) Proje kilidi + (kilit altinda) canli durum okunur; plan hesaplanir.
 *   1) Guvenlik kopyasi AYNI transaction'da alinir.
 *   2) Silinecekler: baglar (yetim birakmadan), oy/yorumlar, kayitlar.
 *   3) Kayitlar YERINDE guncellenir (ayni id; degisen gereksinim icin yeni
 *      RequirementHistory surumu), eksikler createMany ile yaratilir.
 *   4) Oy satirlari, yorumlar, gecmis, bilesenler, ayarlar, atamalar, menu.
 *   5) Kayit bazinda audit (DELETE/CREATE/UPDATE) — ayni transaction'da.
 *   6) Commit sonrasi (modul/kismi restore) durum kaskadi.
 *
 * Basarisiz restore SNAPSHOT_RESTORE_FAILED olarak audit'e yazilir; hicbir
 * sey (guvenlik kopyasi dahil) kalmaz.
 *
 * @returns {Promise<{plan, safetySnapshotId}>}
 */
export async function restoreSnapshot(prisma, projectId, snapshotId, { reason, actor, flatten, selection }) {
  const clean = normalizeReason(String(reason ?? ''));
  if (!isMeaningfulReason(clean))
    throw bad('Geri yükleme gerekçesi zorunludur (en az 3 harf veya rakam).', 400, 'REASON_REQUIRED');

  const snapshot = await loadSnapshot(prisma, projectId, snapshotId);
  const modules = modulesOf(snapshot);
  const projectWide = snapshot.scope !== SCOPE.MODULE;

  let outcome;
  try {
    const picked = normalizeSelection(selection);
    const grouped = groupItems(snapshot.items);
    assertSelectionKnown(grouped, picked, projectWide);
    assertIntegrity(snapshot);
    const clearance = await assertFullProjectClearance(prisma, projectId);
    const env = await restoreEnv(prisma, projectId);

    outcome = await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const revived = await reviveTrashed(tx, projectId, grouped, picked);
      const live = await collectProjectState(tx, projectId);
      const work = computeWork(snapshot, grouped, live, picked, env, revived);
      if (work.empty)
        throw bad(
          'Geri yüklenecek bir fark yok. Projenin güncel durumu bu anlık görüntüyle aynı.',
          400,
          'SNAPSHOT_NO_CHANGES',
        );
      await assertNoTrashCollisions(tx, projectId, work);
      for (const type of ['requirement', 'testcase']) {
        const changes = work.types[type].update.map((u) => u.row.id);
        if (type === 'requirement') changes.push(...work.links.reparent.map((edge) => edge.childId));
        for (const part of chunks(changes, ID_CHUNK)) {
          const added = part.filter((id) => revived.has(id));
          const updated = part.filter((id) => !revived.has(id));
          await guardPlacedItemChangesTx(tx, projectId, type, added, actor, 'block_added');
          await guardPlacedItemChangesTx(tx, projectId, type, updated, actor, 'content_changed');
        }
      }

      // 1) Guvenlik kopyasi (kilit altinda, ayni okunan durumdan; ayni tx).
      const stamp = localStamp();
      const safety = await writeSnapshot(
        tx,
        projectId,
        {
          name: `[otomatik] Geri yükleme öncesi ${stamp}`,
          label: null,
          description: `"${snapshot.name}" anlık görüntüsüne dönülmeden önce otomatik olarak alındı.`,
          isBaseline: false,
          kind: SNAPSHOT_KIND.SAFETY,
          reason: clean,
          restoredFromId: snapshot.id,
          // Guvenlik kopyasi, geri yuklenecek olanla AYNI kapsami alir.
          scope: snapshot.scope,
          modules,
          setId: null,
          clearance,
        },
        actor,
        flatten,
        live,
      );

      await applyWork(tx, { projectId, snapshot, grouped, work, live, actor, clean, picked });
      // Planlanan hiyerarsi (live + work) — ayni tx icinde okunan durumdan.
      work.hierarchy = await planHierarchy(live, work, projectId).catch(() => null);
      await finalizeProjectTx(tx);
      return { work, safety, grouped };
    }, TX_OPTIONS);
  } catch (e) {
    const err = mapDbError(e);
    // BSL-12: basarisiz deneme de izlenir (tx geri sarildi; yetim guvenlik kopyasi yok).
    // The snapshot can have a lower label than the document or lock that refused the restore.
    const failure = ['DOCUMENT_APPROVED', 'REMOVAL_VIA_DOCUMENT', 'ITEM_LOCKED'].includes(err.code)
      ? err.code
      : err.code === 'SNAPSHOT_RESTORE_CONFLICT'
        ? 'Kod veya parça numarası çakışması.'
        : String(err.message ?? err).slice(0, 500);
    await prisma.auditLog
      .create({
        data: {
          projectId,
          action: 'SNAPSHOT_RESTORE_FAILED',
          entityType: 'snapshot',
          entityId: snapshot.id,
          textId: snapshot.label ? `${snapshot.name} (${snapshot.label})` : snapshot.name,
          actor: actor ?? null,
          reason: clean,
          message: `Geri yükleme başarısız: ${snapshot.name}. Hiçbir değişiklik uygulanmadı. ${failure}`,
        },
      })
      .catch((auditErr) => logger.error('baselines.restore_failure_audit_failed', { projectId, err: auditErr }));
    throw err;
  }

  const { work, safety, grouped } = outcome;
  // BSL-28 + Faz 3: TUREMIS durumlar (test hukmu <- kosumlar, gereksinim durumu
  // <- testler) HICBIR restore'da geri yazilmaz; her restore sonrasi (tam proje
  // dahil) kaskad yeniden hesaplar. Commit sonrasi calisir; hata restore'u
  // geri almaz ama `cascadeError` ile bildirilir.
  let cascadeUpdated = 0;
  let cascadeError = null;
  try {
    cascadeUpdated = await recomputeStatusesBulk(prisma, projectId, { actor });
  } catch (e) {
    cascadeError = String(e?.message || e);
    logger.error('baselines.restore_cascade_failed', { projectId, err: e });
  }

  // Restore hiyerarsiyi UZLASTIRMAZ (baseline yakalandigi gibi yuklenir). Gercek sonucu
  // commit sonrasi denetleyip bildiririz: {ok, byCode, issues}. Hata restore'u geri almaz.
  let hierarchy = null;
  let hierarchyError = null;
  try {
    hierarchy = await summarizeHierarchy(prisma, projectId);
  } catch (e) {
    hierarchyError = String(e?.message || e);
    logger.error('baselines.restore_hierarchy_check_failed', { projectId, err: e });
  }

  return {
    plan: planOf(snapshot, grouped, work),
    hierarchy,
    hierarchyError,
    safetySnapshotId: safety.id,
    safetySnapshotName: safety.name,
    scope: snapshot.scope,
    modules,
    partial: work.partial,
    cascadeUpdated,
    cascadeError,
  };
}

/**
 * Cop kutusundaki (ya da bu restore ile cop kutusuna GIDECEK) bir kaydin
 * text_id / Parca No'su, geri yuklenecek baska bir kayitla cakisirsa ACIK 409
 * verir (ham P2002 yerine). Cop kutusundaki satir kimligini (kod) koruduguu
 * icin sessizce yeniden adlandirilmaz/silinmez; kullanici once o kaydi cop
 * kutusundan geri yuklemeli ya da kalici silmelidir.
 */
async function assertNoTrashCollisions(tx, projectId, work) {
  const [clash] = await trashCollisions(tx, projectId, work);
  if (clash)
    throw bad(
      `Geri yükleme çakışması: ${clash.field === 'text_id' ? 'kod' : 'parça numarası'} "${clash.value}", çöp kutusundaki ` +
        `veya bu işlemle çöp kutusuna taşınacak "${clash.holder.label}" kaydına ait. ` +
        `Önce o kaydı çöp kutusundan geri yükleyin veya kalıcı olarak silin.`,
      409,
      'SNAPSHOT_RESTORE_CONFLICT',
    );
  await assertPartNumbersFree(tx, projectId, work);
}

/**
 * Silinen ya da değişen numara elle yeniden verilebilir (partNo.js). Geri yüklenen numara bu arada başka bir
 * gereksinime ya da bileşene verildiyse iki kayıtta duramaz. Bu işlemle silinen bileşen numarasını bırakır.
 */
async function assertPartNumbersFree(tx, projectId, work) {
  const clash = (await takenPartNumbers(tx, projectId, work)).find((c) => !c.freed);
  if (clash)
    throw bad(
      `Geri yükleme çakışması: parça numarası "${clash.value}" artık "${clash.holder.label}" kaydında duruyor. ` +
        'Önce o kaydın numarasını değiştirin.',
      409,
      'SNAPSHOT_RESTORE_CONFLICT',
    );
}

// Çakışan kaydı tanıtan alanlar ve okuma izninin dayandığı tip ile derece.
const HOLDER_SELECT = {
  requirement: { id: true, text_id: true, title: true, type: true, clearanceLevel: true, partNo: true },
  testcase: { id: true, text_id: true, title: true, type: true, clearanceLevel: true },
  glossary: { id: true, text_id: true, term: true },
};
const codeHolder = (entityType, row, inTrash) => ({
  entityType,
  id: row.id,
  label: row.text_id,
  title: row.title || row.term || null,
  type: row.type,
  clearanceLevel: row.clearanceLevel,
  inTrash,
});

/**
 * Yalnız okur. Geri yüklenecek kaydın kodunu ya da numarasını taşıyan, çöp kutusundaki ya da bu işlemle oraya
 * gidecek kayıtlar. `revived`: önizlemede henüz çöpte duran, uygulamanın önce geri alacağı kayıtlar.
 */
async function trashCollisions(tx, projectId, work, revived = new Set()) {
  const models = { requirement: tx.requirement, testcase: tx.testCase, glossary: tx.glossaryTerm };
  const found = [];
  for (const [type, delegate] of Object.entries(models)) {
    const wanted = [...work.types[type].create, ...work.types[type].update.map((u) => u.item)];
    const holders = new Map(); // anahtar -> cop kutusundaki / gidecek kayit
    for (const row of work.types[type].remove) {
      holders.set(`text_id:${row.text_id}`, codeHolder(type, row, false));
      if (type === 'requirement' && row.partNo) holders.set(`partNo:${row.partNo}`, codeHolder(type, row, false));
    }
    const keys = [['text_id', wanted.map((i) => i.data.text_id)]];
    if (type === 'requirement') keys.push(['partNo', wanted.map((i) => i.data.partNo)]);
    for (const [field, values] of keys) {
      for (const part of chunks([...new Set(values.filter(Boolean))], ID_CHUNK)) {
        const rows = await delegate.findMany({
          where: { projectId, deletedAt: { not: null }, [field]: { in: part } },
          select: HOLDER_SELECT[type],
        });
        for (const r of rows) if (!revived.has(r.id)) holders.set(`${field}:${r[field]}`, codeHolder(type, r, true));
      }
    }
    for (const item of wanted) {
      for (const [field] of keys) {
        const value = item.data[field];
        const holder = value && holders.get(`${field}:${value}`);
        if (holder && holder.id !== item.entityId) found.push({ type, item, field, value, holder });
      }
    }
  }
  return found;
}

/**
 * Yalnız okur. Geri yüklenecek numarayı taşıyan öteki kayıtlar. `freed`: kayıt bu geri yüklemede numarasını
 * bırakır (silinen bileşen ya da numarası da geri yüklenen kayıt), çakışma sayılmaz.
 */
async function takenPartNumbers(tx, projectId, work) {
  const { requirement, component } = work.types;
  const wanted = new Map(); // numara -> geri yüklenen kayıtlar
  const leaving = new Set(component.remove.map((row) => row.id));
  for (const [type, { create, update }] of Object.entries({ requirement, component }))
    for (const item of [...create, ...update.map((u) => u.item)]) {
      const value = item.data.partNo;
      if (value === undefined) continue;
      leaving.add(item.entityId);
      if (value) wanted.set(value, [...(wanted.get(value) || []), { type, item }]);
    }
  const found = [];
  for (const part of chunks([...wanted.keys()], ID_CHUNK)) {
    const holders = await tx.$queryRaw`
      SELECT id, "partNo", text_id AS label, title, type, "clearanceLevel", "deletedAt" IS NOT NULL AS "inTrash",
          'requirement' AS "entityType" FROM "Requirement"
        WHERE "projectId" = ${projectId} AND "partNo" = ANY(${part}::text[])
      UNION ALL SELECT id, "partNo", name, NULL, NULL, "clearanceLevel", FALSE, 'component' FROM "Component"
        WHERE "projectId" = ${projectId} AND "partNo" = ANY(${part}::text[])`;
    for (const { partNo: value, ...holder } of holders)
      for (const { type, item } of wanted.get(value))
        if (holder.id !== item.entityId)
          found.push({ type, item, field: 'partNo', value, holder, freed: leaving.has(holder.id) });
  }
  return found;
}

/** Geri yüklenecek kodu taşıyan ve bu işlemle kodu değişmeyen kayıtlar (uygulamada veritabanı reddeder). */
function codesInUse(work) {
  const found = [];
  for (const type of ['requirement', 'testcase', 'glossary']) {
    const { create, update, remove } = work.types[type];
    const moving = new Set(remove.map((row) => row.id));
    for (const u of update) if (u.fields.includes('text_id')) moving.add(u.row.id);
    const holders = new Map();
    for (const row of work.liveBy[type].values()) if (!moving.has(row.id)) holders.set(row.text_id, row);
    for (const item of [...create, ...update.map((u) => u.item)]) {
      const value = item.data.text_id;
      const row = value && holders.get(value);
      if (row && row.id !== item.entityId)
        found.push({ type, item, field: 'text_id', value, holder: codeHolder(type, row, Boolean(row.deletedAt)) });
    }
  }
  return found;
}

/** Önizleme: uygulamanın önce çöp kutusundan geri alacağı kayıtlar (reviveTrashed) yazmadan canlı sayılır. */
async function withTrashed(prisma, projectId, grouped, picked, live) {
  const state = { ...live };
  const revived = new Set();
  for (const [delegate, type, key] of [
    [prisma.requirement, 'requirement', 'requirements'],
    [prisma.testCase, 'testcase', 'testCases'],
    [prisma.glossaryTerm, 'glossary', 'glossary'],
  ]) {
    const wanted = grouped[type].map((i) => i.entityId).filter((id) => !picked || picked.has(id));
    for (const part of chunks(wanted, ID_CHUNK)) {
      const rows = await delegate.findMany({ where: { projectId, id: { in: part }, deletedAt: { not: null } } });
      if (rows.length > 0) state[key] = [...state[key], ...rows];
      for (const r of rows) revived.add(r.id);
    }
  }
  return { state, revived };
}

/**
 * İsteği yapan bu kaydı okuyabilir mi? Numara denetimi ham SQL okur, gizlilik süzgeci orada yoktur. İzin,
 * projedeki rolden her istekte çözülür. İstek dışı çağrıda okuyan kişi yoktur, süzgeç uygulanmaz.
 */
async function holderReader(prisma, projectId) {
  const level = currentClearance();
  const readerId = getScopeValue('readerId');
  const role = readerId ? await resolveProjectRole(prisma, projectId, readerId) : null;
  return (row) => {
    if (level != null && (row.clearanceLevel ?? 1) > level) return false;
    if (!readerId) return true;
    const typed = row.entityType === 'requirement' || row.entityType === 'testcase';
    return permits(role?.permissions, 'read', typed ? componentKeyOf(row.entityType, row.type) : null);
  };
}

/**
 * Önizleme: geri yükleme hangi kayıtlara takılır? Uygulamanın denetimiyle aynı hesap, yazmadan. Okuyanın
 * göremediği kayıt hiç bildirilmez. Adı da varlığı da sızmaz, uygulama anındaki denetim yine reddeder.
 */
async function restoreConflicts(prisma, projectId, work, revived) {
  const found = [
    ...(await trashCollisions(prisma, projectId, work, revived)),
    ...codesInUse(work),
    ...(await takenPartNumbers(prisma, projectId, work)),
  ];
  if (found.length === 0) return [];
  const mayRead = await holderReader(prisma, projectId);
  const out = new Map();
  for (const { type, item, field, value, holder, freed } of found) {
    const key = [item.entityId, field, holder.id].join('|');
    if (out.has(key) || !mayRead(holder)) continue;
    out.set(key, {
      entityType: type,
      entityId: item.entityId,
      label: labelOfItem(type, item.data, item.entityId),
      field,
      value,
      holder: {
        entityType: holder.entityType,
        id: holder.id,
        label: holder.label,
        title: holder.title,
        inTrash: holder.inTrash,
      },
      freedIfPicked: Boolean(freed),
    });
  }
  return [...out.values()];
}

async function applyWork(tx, { projectId, snapshot, grouped, work, live, actor, clean, picked }) {
  const tag = `Geri yükleme: ${snapshot.name}`;
  const audits = [];
  const addAudit = (row) =>
    audits.push({
      id: row.id ?? crypto.randomUUID(),
      projectId,
      entityType: row.entityType,
      entityId: row.entityId ?? null,
      textId: row.textId ?? null,
      action: row.action,
      field: row.field ?? null,
      oldValue: row.oldValue ?? null,
      newValue: row.newValue ?? null,
      message: `${tag} — ${row.note}`,
      reason: clean,
      actor: actor ?? null,
      clearanceLevel: row.clearanceLevel ?? 1,
    });
  const T = work.types;

  // ---- 2) Silmeler ---------------------------------------------------------
  //  Faz 3: baseline'dan SONRA olusan gereksinim/test/sozluk kayitlari FIZIKSEL
  //  silinmez; ortak soft-delete yoluyla COP KUTUSUNA tasinir (softDelete.js):
  //  history/yorum/oy/atama ve test KOSUMLARI yerinde kalir, baglar DELETE
  //  audit'inin anlik goruntusune yazilir, kayit cop kutusundan geri alinabilir.
  //  Yalniz kalici silme (purge) veriyi gercekten yok eder. Sirasi onemli:
  //  baglar soft-delete ICINDE temizlenir ki anlik goruntu dolu olsun.
  const trashReason = `baseline restore: ${snapshot.name} — ${clean}`;
  for (const [type, label] of [
    ['requirement', 'gereksinim çöp kutusuna taşındı'],
    ['testcase', 'test çöp kutusuna taşındı'],
    ['glossary', 'sözlük terimi çöp kutusuna taşındı'],
  ]) {
    for (const part of chunks(T[type].remove, 2000)) {
      await softDeleteTx(tx, projectId, type, part, {
        documentGate: { userId: actor },
        reason: trashReason,
        actor,
        messageOf: () => `${tag} — ${label}`,
      });
    }
  }
  const linkLabel = (l) =>
    `${work.textIdOf.get(l.fromId) || l.fromId} -> ${work.textIdOf.get(l.toId) || l.toId} (${l.type})`;
  await deleteByIds(
    tx.traceabilityLink,
    work.links.remove.map((l) => l.id),
  );
  for (const l of work.links.remove) {
    addAudit({
      action: 'DELETE',
      entityType: 'link',
      entityId: l.id,
      textId: linkLabel(l),
      note: 'bağlantı kaldırıldı',
      clearanceLevel: l.clearanceLevel,
    });
  }
  // Oy/yorum satirlari: yalniz snapshot'ta OLMAYAN ve cop kutusuna GITMEYEN
  // kayitlara ait olanlar silinir (computeWork zaten ayirir).
  const auxRemoveIds = (type) => work.auxiliary[type].remove.map((r) => r.id);
  await deleteByIds(tx.approval, auxRemoveIds('approval'));
  await deleteByIds(tx.comment, auxRemoveIds('comment'));
  await deleteByIds(
    tx.attributeDefinition,
    T.attributeDef.remove.map((r) => r.id),
  );
  // Silinen kodlar bir daha kullanilmaz (kara liste).
  await insertUsedIdentifiers(
    tx,
    projectId,
    'text_id',
    [...T.requirement.remove, ...T.testcase.remove, ...T.glossary.remove].map((r) => r.text_id).filter(Boolean),
  );
  await insertUsedIdentifiers(
    tx,
    projectId,
    'partNo',
    [...T.requirement.remove, ...T.component.remove].map((r) => r.partNo).filter(Boolean),
  );

  // Silinecek bilesenler en sonda silinir. Numaralari geri yuklenen bilesene simdiden birakilir.
  for (const part of chunks(
    T.component.remove.filter((r) => r.partNo).map((r) => r.id),
    ID_CHUNK,
  ))
    await tx.component.updateMany({ where: { id: { in: part } }, data: { partNo: null } });

  // ---- Gecici yeniden adlandirma: text_id/Parca No TAKASI cakismasin (BSL-12)
  for (const [type, delegate] of [
    ['requirement', tx.requirement],
    ['testcase', tx.testCase],
    ['glossary', tx.glossaryTerm],
    ['component', tx.component],
  ]) {
    for (const u of T[type].update) {
      const touchesKey = u.fields.includes('text_id') || u.fields.includes('partNo');
      if (!touchesKey) continue;
      const data = {};
      if (type !== 'component' && u.fields.includes('text_id')) data.text_id = `~restore~${u.row.id}`;
      if (u.fields.includes('partNo') && type !== 'glossary' && type !== 'testcase') data.partNo = null;
      if (Object.keys(data).length > 0) await delegate.update({ where: { id: u.row.id }, data });
    }
  }

  // ---- 3a) Bilesenler (gereksinimlerden ONCE: componentId FK) --------------
  for (const part of chunks(T.component.create, CREATE_CHUNK)) {
    await tx.component.createMany({
      data: part.map((i) => ({
        id: i.entityId,
        projectId,
        ...pick(i.data, COMPONENT_COLUMNS),
        parentId: null,
        createdAt: i.data.createdAt ? new Date(i.data.createdAt) : undefined,
      })),
    });
  }
  for (const u of T.component.update) {
    const data = pick(u.item.data, COMPONENT_COLUMNS);
    await tx.component.update({ where: { id: u.row.id }, data });
  }
  {
    const byParent = new Map();
    const restoredComps = [
      ...T.component.create.map((i) => ({ id: i.entityId, data: i.data, live: null })),
      ...T.component.update.map((u) => ({ id: u.row.id, data: u.item.data, live: u.row })),
    ];
    for (const c of restoredComps) {
      const target = work.effComponent(c.data.parentId);
      const current = c.live?.parentId && !work.deletedComponentIds.has(c.live.parentId) ? c.live.parentId : null;
      if (target === current) continue;
      if (!byParent.has(target)) byParent.set(target, []);
      byParent.get(target).push(c.id);
    }
    for (const [parentId, ids] of byParent) {
      for (const part of chunks(ids, ID_CHUNK))
        await tx.component.updateMany({ where: { id: { in: part } }, data: { parentId } });
    }
  }
  // Urun agaci: kalem <-> belge baglari (yalniz `documentIds` tasiyan snapshot'larda).
  {
    const touched = new Set();
    const wanted = [
      ...T.component.create
        .filter((i) => Array.isArray(i.data.documentIds))
        .map((i) => ({ id: i.entityId, ids: work.effComponentDocs(i.data.documentIds) })),
      ...T.component.update
        .filter((u) => u.fields.includes('documentIds'))
        .map((u) => ({ id: u.row.id, ids: work.effComponentDocs(u.item.data.documentIds) })),
    ];
    for (const w of wanted) {
      const old = await tx.$queryRaw`SELECT "documentId" FROM "ComponentDocument" WHERE "componentId" = ${w.id}`;
      const previous = new Set(old.map((o) => o.documentId));
      const next = new Set(w.ids);
      for (const id of previous) if (!next.has(id)) touched.add(id);
      await tx.$executeRaw`DELETE FROM "ComponentDocument"
        WHERE "componentId" = ${w.id} AND NOT ("documentId" = ANY(${w.ids}::text[]))`;
      for (const docId of w.ids) {
        if (!previous.has(docId)) touched.add(docId);
        await ensureComponentLink(tx, projectId, docId, w.id, null);
      }
    }
    work.componentDocsTouched = touched;
  }
  for (const i of T.component.create) {
    addAudit({
      action: 'CREATE',
      entityType: 'component',
      entityId: i.entityId,
      textId: i.data.partNo || i.data.name,
      note: 'bileşen yeniden oluşturuldu',
      clearanceLevel: i.data.clearanceLevel,
    });
  }
  for (const u of T.component.update) {
    addAudit({
      action: 'UPDATE',
      entityType: 'component',
      entityId: u.row.id,
      textId: u.row.partNo || u.row.name,
      ...fieldAudit(u.fields, u.row, u.item.data),
      note: 'bileşen güncellendi',
      clearanceLevel: u.row.clearanceLevel,
    });
  }

  // ---- 3b) Gereksinimler ----------------------------------------------------
  const reqData = (data) => {
    const out = pick(data, REQUIREMENT_COLUMNS);
    out.sourceDocumentId = work.effDoc(data.sourceDocumentId);
    out.assigneeId = work.validUser(data.assigneeId);
    if (data.componentId !== undefined) out.componentId = work.effComponent(data.componentId);
    return out;
  };
  await createChunked(
    tx.requirement,
    T.requirement.create.map((i) => ({
      id: i.entityId,
      projectId,
      ...reqData(i.data),
      parentId: null,
      version: restoredVersion(i.data),
      createdAt: i.data.createdAt ? new Date(i.data.createdAt) : undefined,
    })),
  );
  for (const i of T.requirement.create) {
    addAudit({
      action: 'CREATE',
      entityType: 'requirement',
      entityId: i.entityId,
      textId: i.data.text_id,
      note: 'gereksinim yeniden oluşturuldu',
      clearanceLevel: i.data.clearanceLevel,
    });
  }

  // Gecmis: snapshot'ta olup canlida olmayan satirlar (silinip geri gelen
  // gereksinimler) YENIDEN eklenir; canli satirlara dokunulmaz.
  if (work.auxiliary.history.create.length > 0) {
    await createChunked(
      tx.requirementHistory,
      work.auxiliary.history.create.map((i) => ({
        id: i.entityId,
        projectId,
        ...pick(i.data, HISTORY_COLUMNS),
        changedAt: i.data.changedAt ? new Date(i.data.changedAt) : undefined,
        auditLogId: null,
      })),
      CREATE_CHUNK,
      { skipDuplicates: true },
    );
  }
  // Degisen her gereksinim icin YENI surum: restore ONCESI hali.
  const changedReqIds = T.requirement.update.map((u) => u.row.id);
  const maxVersion = new Map();
  for (const part of chunks(changedReqIds, ID_CHUNK)) {
    const grouped_ = await tx.requirementHistory.groupBy({
      by: ['requirementId'],
      where: { projectId, requirementId: { in: part } },
      _max: { version: true },
    });
    for (const g of grouped_) maxVersion.set(g.requirementId, g._max.version || 0);
  }
  const auditIdOfReq = new Map();
  for (const u of T.requirement.update) {
    const id = crypto.randomUUID();
    auditIdOfReq.set(u.row.id, id);
    addAudit({
      id,
      action: 'UPDATE',
      entityType: 'requirement',
      entityId: u.row.id,
      textId: u.row.text_id,
      ...fieldAudit(u.fields, u.row, u.item.data),
      note: 'gereksinim anlık görüntüdeki hâline getirildi',
      clearanceLevel: u.row.clearanceLevel,
    });
  }
  if (T.requirement.update.length > 0) {
    // Gecmis satirlari audit'e FK ile baglandigi icin audit ONCE yazilir.
    await createChunked(tx.auditLog, audits.splice(0, audits.length), 1000);
    await createChunked(
      tx.requirementHistory,
      T.requirement.update.map((u) => ({
        projectId,
        requirementId: u.row.id,
        version: (maxVersion.get(u.row.id) || 0) + 1,
        text_id: u.row.text_id,
        title: u.row.title,
        description: u.row.description,
        type: u.row.type,
        field: u.row.field,
        status: u.row.status,
        approvalStatus: u.row.approvalStatus,
        locked: u.row.locked,
        attributes: u.row.attributes ?? {},
        author: u.row.author,
        relatedDocuments: u.row.relatedDocuments ?? [],
        changedAt: new Date(),
        changedBy: actor ?? null,
        auditLogId: auditIdOfReq.get(u.row.id),
      })),
    );
  }
  for (const u of T.requirement.update) {
    const data = reqData(u.item.data);
    await setVersionMeta(tx, { itemId: u.row.id, actor, source: 'restore', note: `Geri yükleme: ${snapshot.name}` });
    await tx.requirement.update({ where: { id: u.row.id }, data: { ...data, version: { increment: 1 } } });
  }
  {
    // parentId: tum satirlar artik mevcut; hedefe gore kume kume yazilir.
    const byParent = new Map();
    const restored = [
      ...T.requirement.create.map((i) => ({ id: i.entityId, data: i.data, current: null })),
      ...T.requirement.update.map((u) => ({
        id: u.row.id,
        data: u.item.data,
        current: u.row.parentId && !work.deletedIds.has(u.row.parentId) ? u.row.parentId : null,
      })),
    ];
    for (const r of restored) {
      const target = work.effParent(r.data.parentId);
      if (target === r.current) continue;
      if (!byParent.has(target)) byParent.set(target, []);
      byParent.get(target).push(r.id);
    }
    for (const ep of work.links.reparent) {
      if (!byParent.has(ep.parentId)) byParent.set(ep.parentId, []);
      byParent.get(ep.parentId).push(ep.childId);
    }
    for (const [parentId, ids] of byParent) {
      for (const part of chunks(ids, ID_CHUNK))
        await tx.requirement.updateMany({ where: { id: { in: part } }, data: { parentId } });
    }
  }

  // ---- Testler / sozluk / oznitelik semasi -----------------------------------
  await createChunked(
    tx.testCase,
    T.testcase.create.map((i) => ({
      id: i.entityId,
      projectId,
      ...pick(i.data, TESTCASE_COLUMNS),
      assigneeId: work.validUser(i.data.assigneeId),
      version: restoredVersion(i.data),
      createdAt: i.data.createdAt ? new Date(i.data.createdAt) : undefined,
    })),
  );
  for (const u of T.testcase.update) {
    const data = pick(u.item.data, TESTCASE_COLUMNS);
    data.assigneeId = work.validUser(u.item.data.assigneeId);
    await setVersionMeta(tx, { itemId: u.row.id, actor, source: 'restore', note: `Geri yükleme: ${snapshot.name}` });
    await tx.testCase.update({ where: { id: u.row.id }, data: { ...data, version: { increment: 1 } } });
  }
  await createChunked(
    tx.glossaryTerm,
    T.glossary.create.map((i) => ({
      id: i.entityId,
      projectId,
      ...pick(i.data, GLOSSARY_COLUMNS),
      createdAt: i.data.createdAt ? new Date(i.data.createdAt) : undefined,
    })),
  );
  for (const u of T.glossary.update) {
    await tx.glossaryTerm.update({ where: { id: u.row.id }, data: pick(u.item.data, GLOSSARY_COLUMNS) });
  }
  await createChunked(
    tx.attributeDefinition,
    T.attributeDef.create.map((i) => ({ id: i.entityId, projectId, ...pick(i.data, ATTRIBUTE_DEF_COLUMNS) })),
  );
  for (const u of T.attributeDef.update) {
    await tx.attributeDefinition.update({ where: { id: u.row.id }, data: pick(u.item.data, ATTRIBUTE_DEF_COLUMNS) });
  }
  for (const [type, label] of [
    ['testcase', 'test'],
    ['glossary', 'sözlük terimi'],
  ]) {
    for (const i of T[type].create) {
      addAudit({
        action: 'CREATE',
        entityType: type,
        entityId: i.entityId,
        textId: i.data.text_id,
        note: `${label} yeniden oluşturuldu`,
        clearanceLevel: i.data.clearanceLevel,
      });
    }
    for (const u of T[type].update) {
      addAudit({
        action: 'UPDATE',
        entityType: type,
        entityId: u.row.id,
        textId: u.row.text_id,
        ...fieldAudit(u.fields, u.row, u.item.data),
        note: `${label} anlık görüntüdeki hâline getirildi`,
        clearanceLevel: u.row.clearanceLevel,
      });
    }
  }

  // ---- Baglar ------------------------------------------------------------------
  const linkRow = (item) => ({
    id: item.entityId,
    projectId,
    ...pick(item.data, LINK_COLUMNS),
    createdAt: item.data.createdAt ? new Date(item.data.createdAt) : undefined,
  });
  await createChunked(tx.traceabilityLink, work.links.create.map(linkRow), CREATE_CHUNK, { skipDuplicates: true });
  await createChunked(tx.traceabilityLink, work.links.relink.map(linkRow), CREATE_CHUNK, { skipDuplicates: true });
  for (const u of work.links.update) {
    await tx.traceabilityLink.update({ where: { id: u.row.id }, data: pick(u.item.data, LINK_COLUMNS) });
  }
  for (const item of [...work.links.create, ...work.links.relink]) {
    addAudit({
      action: 'CREATE',
      entityType: 'link',
      entityId: item.entityId,
      textId: labelOfItem('link', item.data, item.entityId),
      note: 'bağlantı yeniden kuruldu',
      clearanceLevel: item.data.clearanceLevel,
    });
  }
  for (const u of work.links.update) {
    addAudit({
      action: 'UPDATE',
      entityType: 'link',
      entityId: u.row.id,
      textId: labelOfItem('link', u.item.data, u.row.id),
      ...fieldAudit(u.fields, u.row, u.item.data),
      note: 'bağlantı güncellendi',
      clearanceLevel: u.row.clearanceLevel,
    });
  }

  // ---- Coklu atama: yalniz degisen/yeni satirlar ------------------------------
  const syncAssignees = async (items, model, fkField) => {
    const ids = items.map((i) => i.entityId);
    for (const part of chunks(ids, ID_CHUNK)) await tx[model].deleteMany({ where: { [fkField]: { in: part } } });
    const rows = [];
    for (const item of items) {
      work
        .wantedAssignees(item.data)
        .forEach((userId, order) => rows.push({ [fkField]: item.entityId, userId, order }));
    }
    await createChunked(tx[model], rows, 2000);
  };
  await syncAssignees(
    [
      ...T.requirement.create,
      ...T.requirement.update.filter((u) => u.fields.includes('assigneeIds')).map((u) => u.item),
    ],
    'requirementAssignee',
    'requirementId',
  );
  await syncAssignees(
    [...T.testcase.create, ...T.testcase.update.filter((u) => u.fields.includes('assigneeIds')).map((u) => u.item)],
    'testCaseAssignee',
    'testCaseId',
  );

  // ---- Oy satirlari / yorumlar ---------------------------------------------------
  for (const [type, delegate, columns] of [
    ['approval', tx.approval, APPROVAL_COLUMNS],
    ['comment', tx.comment, COMMENT_COLUMNS],
  ]) {
    const aux = work.auxiliary[type];
    // Eski oy/yorum kimligi ile cakisan (projectId, entity, voter) icin once silinenler gitti.
    await createChunked(
      delegate,
      aux.create.map((i) => ({
        id: i.entityId,
        projectId,
        ...pick(i.data, columns),
        clearanceLevel: i.data.clearanceLevel ?? 1,
        createdAt: i.data.createdAt ? new Date(i.data.createdAt) : undefined,
        ...(type === 'approval' && i.data.updatedAt ? { updatedAt: new Date(i.data.updatedAt) } : {}),
      })),
    );
    for (const u of aux.update) await delegate.update({ where: { id: u.row.id }, data: pick(u.item.data, columns) });
  }

  // ---- Proje ayarlari -------------------------------------------------------------
  if (work.settings) {
    await tx.project.update({ where: { id: projectId }, data: work.settings.data });
    addAudit({
      action: 'UPDATE',
      entityType: 'project',
      entityId: projectId,
      textId: null,
      ...fieldAudit(work.settings.fields, live.project, work.settings.data),
      note: 'proje ayarları anlık görüntüdeki hâline getirildi',
    });
  }

  // ---- Bilesen silmeleri (gereksinim componentId'leri guncellendikten sonra) ----------
  const removedComponents = T.component.remove.map((c) => c.id);
  const touchedDocs = [...work.componentDocsTouched];
  const primaryDocs =
    removedComponents.length || touchedDocs.length
      ? await tx.$queryRaw`
    SELECT d.id, d."componentId", d."clearanceLevel", d.status, d."approvalCompletedAt",
           EXISTS (SELECT 1 FROM "ComponentDocument" cd WHERE cd."documentId" = d.id
                    AND cd."componentId" = d."componentId") AS linked
      FROM "Document" d WHERE d."projectId" = ${projectId}
       AND (d.id = ANY(${touchedDocs}::text[]) OR d."componentId" = ANY(${removedComponents}::text[]))`
      : [];
  const removedSet = new Set(removedComponents);
  const syncIds = [];
  for (const d of primaryDocs) {
    assertClearance(d.clearanceLevel);
    if (d.status === 'approved' || d.approvalCompletedAt) {
      if (d.componentId && (!d.linked || removedSet.has(d.componentId)))
        throw bad('Birincil bileşeni değiştirmek için önce belgeyi yeniden açın.', 409, 'DOCUMENT_APPROVED');
    } else {
      syncIds.push(d.id);
    }
  }
  if (removedComponents.length) {
    const dependencies = await tx.requirement.findMany({
      where: { projectId, componentId: { in: removedComponents } },
      select: { id: true },
    });
    for (const part of chunks(
      dependencies.map((r) => r.id),
      ID_CHUNK,
    ))
      await guardPlacedItemChangesTx(tx, projectId, 'requirement', part, actor, 'content_changed');
  }
  await deleteByIds(tx.component, removedComponents);
  for (const c of T.component.remove) {
    addAudit({
      action: 'DELETE',
      entityType: 'component',
      entityId: c.id,
      textId: c.partNo || c.name,
      note: 'bileşen silindi',
      clearanceLevel: c.clearanceLevel,
    });
  }
  // Urun agaci: birincil kalem (Document.componentId) esitlemesi — degisen baglar ve silinen
  // kalemlerin (SetNull) birincil oldugu belgeler kalan baglarina gecer.
  if (syncIds.length) {
    await syncPrimaryComponents(tx, syncIds);
    const after = await tx.document.findMany({
      where: { projectId, id: { in: syncIds } },
      select: { id: true, componentId: true },
    });
    const old = new Map(primaryDocs.map((d) => [d.id, d]));
    for (const d of after) {
      const before = old.get(d.id);
      if (before.componentId === d.componentId) continue;
      await tx.$executeRaw`SELECT gitsis_doc_round_invalidate(${d.id}, 'content_changed')`;
      addAudit({
        action: 'DOCUMENT_UPDATE',
        entityType: 'spec-document',
        entityId: d.id,
        field: 'componentId',
        oldValue: before.componentId,
        newValue: d.componentId,
        clearanceLevel: before.clearanceLevel,
        note: 'belgenin birincil bileşeni güncellendi',
      });
    }
  }

  // ---- Menu duzeni: yalniz TAM ve PROJE kapsamli restore ---------------------------------
  //  Menu proje genelidir; modul baseline'i ve kismi restore ona DOKUNMAZ.
  if (work.projectWide && !picked && grouped.navLayout) {
    await tx.navItem.deleteMany({ where: { projectId } });
    await tx.navGroup.deleteMany({ where: { projectId } });
    for (const [gi, group] of (grouped.navLayout.groups || []).entries()) {
      const created = await tx.navGroup.create({
        data: { projectId, name: group.name, order: group.order ?? gi },
      });
      for (const [ii, navItem] of (group.items || []).entries()) {
        await tx.navItem.create({
          data: {
            projectId,
            groupId: created.id,
            pageKey: navItem.pageKey,
            label: navItem.label ?? null,
            fieldFilter: navItem.fieldFilter ?? null,
            typeFilter: navItem.typeFilter ?? null,
            order: navItem.order ?? ii,
          },
        });
      }
    }
    for (const [ii, navItem] of (grouped.navLayout.ungrouped || []).entries()) {
      await tx.navItem.create({
        data: {
          projectId,
          groupId: null,
          pageKey: navItem.pageKey,
          label: navItem.label ?? null,
          fieldFilter: navItem.fieldFilter ?? null,
          typeFilter: navItem.typeFilter ?? null,
          order: navItem.order ?? ii,
        },
      });
    }
    // Snapshot menuyu hic materialize etmemis olabilir; bos kalmasin.
    const count = await tx.navItem.count({ where: { projectId } });
    if (count === 0) await materializeDefaults(tx, projectId);
  }

  // ---- Kayit bazinda audit (BSL-02) -------------------------------------------------
  await createChunked(tx.auditLog, audits, 1000);
}

// ---------------------------------------------------------------------------
//  Diff — iki baseline ya da baseline <-> canli
// ---------------------------------------------------------------------------

/** Canli durumu gosteren ozel referans. */
const LIVE_REF = 'live';

/**
 * Bir tarafin YALNIZCA ust verisi. Karsilastirma kapsami (hangi moduller)
 * satirlar yuklenmeden ONCE bilinmelidir: canli taraf, kapsam disina giden
 * baglari ancak kapsami bilerek cikarabilir.
 */
async function metaOf(prisma, projectId, ref) {
  if (ref === LIVE_REF) {
    return { id: LIVE_REF, name: 'Canli durum', isLive: true, scope: SCOPE.PROJECT, modules: null };
  }
  const snapshot = await prisma.projectSnapshot.findUnique({ where: { id: ref }, include: { set: true } });
  if (!snapshot || snapshot.projectId !== projectId) throw bad('Anlık görüntü bulunamadı.', 404, 'SNAPSHOT_NOT_FOUND');
  return { ...snapshotMeta(snapshot), isLive: false };
}

/**
 * Karsilastirma icin bir tarafi ortak sekle getirir.
 *
 * `modules` KARSILASTIRMA KAPSAMIDIR (null = tum proje): bir modul baseline'i
 * canli durumla karsilastirildiginda, canli taraf da AYNI module indirgenir.
 * Aksi halde kapsam disindaki her kayit "eklenmis" gorunur ve rapor
 * anlamsizlasirdi.
 */
async function sideOf(prisma, projectId, ref, flatten, modules) {
  if (ref === LIVE_REF) {
    const live = await collectProjectState(prisma, projectId, { extras: false });
    const scoped = scopeState(live, modules);
    const textIdOf = new Map();
    for (const r of live.requirements) textIdOf.set(r.id, r.text_id);
    for (const t of live.testCases) textIdOf.set(t.id, t.text_id);
    for (const g of live.glossary) textIdOf.set(g.id, g.text_id);
    const rows = {
      requirement: scoped.requirements.map((r) => ({
        ...flatten(r),
        assigneeIds: live.reqAssigneeMap.get(r.id) || [],
      })),
      testcase: scoped.testCases.map((t) => ({ ...flatten(t), assigneeIds: live.tcAssigneeMap.get(t.id) || [] })),
      glossary: scoped.glossary,
      link: scoped.links.map((l) => ({
        ...l,
        fromTextId: textIdOf.get(l.fromId) || l.fromId,
        toTextId: textIdOf.get(l.toId) || l.toId,
      })),
      externalLink: scoped.externalLinks,
      attributeDef: live.attributeDefs,
      // Faz 3: kosum kanitlari (canli taraf her zaman "yakalanmis" sayilir).
      testRun:
        scoped.testCases.length === 0
          ? []
          : (await prisma.testRun.findMany({ where: { projectId }, orderBy: { seq: 'asc' } }))
              .filter((r) => scoped.ids.has(r.testCaseId))
              .map((r) => ({ ...r, testTextId: textIdOf.get(r.testCaseId) || r.testCaseId })),
    };
    // 1b: canli veri modeli (yerlesik modelde karsilastirilmaz: null).
    const dm = await getModel(prisma, projectId);
    for (const t of ['itemType', 'linkType', 'linkRule']) rows[t] = dm.isBuiltin ? null : [];
    if (!dm.isBuiltin)
      for (const row of modelSnapshotRows(dm)) rows[row.entityType].push({ id: row.entityId, ...row.data });
    // 5b: canli yasam dongusu (yerlesikte karsilastirilmaz: null).
    const wfm = await loadWorkflowModel(prisma, projectId);
    rows.workflow = wfm.isBuiltin ? null : workflowSnapshotRows(wfm).map((r) => ({ id: r.entityId, ...r.data }));
    return {
      meta: { id: 'live', name: 'Canli durum', isLive: true, scope: SCOPE.PROJECT, modules: null },
      rows,
    };
  }

  const snapshot = await loadSnapshot(prisma, projectId, ref);
  const grouped = groupItems(snapshot.items);
  const rowsOf = (type) => grouped[type].map((i) => ({ id: i.entityId, ...i.data }));
  const rows = {
    requirement: rowsOf('requirement'),
    testcase: rowsOf('testcase'),
    glossary: rowsOf('glossary'),
    link: rowsOf('link'),
    externalLink: rowsOf('externalLink'),
    attributeDef: rowsOf('attributeDef'),
    // Eski snapshot'ta kosumlar yakalanmamistir: null = "karsilastirilamaz".
    testRun: capsOf(grouped).has('testRun') ? rowsOf('testRun') : null,
    // 1b: veri modelini yakalamamis snapshot -> null (karsilastirilamaz).
    itemType: capsOf(grouped).has('dataModel') ? rowsOf('itemType') : null,
    linkType: capsOf(grouped).has('dataModel') ? rowsOf('linkType') : null,
    linkRule: capsOf(grouped).has('dataModel') ? rowsOf('linkRule') : null,
    // 5b: yasam dongusunu yakalamamis snapshot -> null (karsilastirilamaz).
    workflow: capsOf(grouped).has('workflow') ? rowsOf('workflow') : null,
  };
  // Snapshot kendi kapsamiyla donmustur; ORTAK kapsam daha darsa (orn. proje
  // snapshot'i bir modul baseline'iyla karsilastiriliyorsa) burada indirgenir.
  return applyScope({ meta: { ...snapshotMeta(snapshot), isLive: false }, rows }, modules);
}

/**
 * Iki tarafin ORTAK karsilastirma kapsami.
 *
 * Bir taraf modul kapsamliysa fark yalnizca o modul(ler) uzerinden okunur:
 * "SRS v1.0 <-> canli" sorusunun cevabi SRS'tir, projenin tamami degil. Iki
 * taraf da modul kapsamliysa kapsamlarin BIRLESIMI alinir — birinde olup
 * otekinde olmayan bir modul, "eklenmis/silinmis" olarak gorunmelidir.
 */
function diffScope(fromMeta, toMeta) {
  const a = Array.isArray(fromMeta.modules) ? fromMeta.modules : null;
  const b = Array.isArray(toMeta.modules) ? toMeta.modules : null;
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  const union = new Set([...a, ...b]);
  return [...union];
}

/** Bir tarafin satirlarini verilen kapsama indirger. */
function applyScope(side, modules) {
  if (!modules) return side;
  const inScope = scopeMatcher(modules);
  const keep = (entityType) => (row) => inScope(entityType, row.type);
  const rows = {
    ...side.rows,
    requirement: side.rows.requirement.filter(keep('requirement')),
    testcase: side.rows.testcase.filter(keep('testcase')),
    glossary: side.rows.glossary.filter(() => inScope('glossary', null)),
  };
  // Bag ancak IKI UCU da kapsamda kalirsa "kapsam ici" sayilir; tek ucu
  // kalanlar kapsam disi bag olarak okunur.
  const ids = new Set([
    ...rows.requirement.map((r) => r.id),
    ...rows.testcase.map((t) => t.id),
    ...rows.glossary.map((g) => g.id),
  ]);
  rows.testRun = side.rows.testRun ? side.rows.testRun.filter((r) => ids.has(r.testCaseId)) : null;
  rows.link = side.rows.link.filter((l) => ids.has(l.fromId) && ids.has(l.toId));
  rows.externalLink = (side.rows.externalLink || []).filter((l) => ids.has(l.insideId));
  return { ...side, rows };
}

/** Fark satirinda kaydi tanitan kod/etiket. */
function labelOfRow(entityType, row) {
  if (!row) return null;
  if (entityType === 'link' || entityType === 'externalLink') {
    return `${row.fromTextId || row.fromId} -> ${row.toTextId || row.toId} (${row.type})`;
  }
  if (entityType === 'attributeDef') return row.key || row.label || row.id;
  if (entityType === 'testRun') return `${row.testTextId || row.testCaseId} · ${row.result} · #${row.seq ?? '?'}`;
  if (entityType === 'itemType' || entityType === 'linkType' || entityType === 'workflow') return row.key || row.id;
  if (entityType === 'linkRule') return `${row.linkTypeKey}: ${row.fromItemType} -> ${row.toItemType}`;
  return row.text_id || row.term || row.title || row.id;
}

// Older workflows omitted empty rule lists. Apply their defaults only when comparing
// fields; changed entries still return the original captured values as evidence.
function workflowDiffValue(field, value) {
  if (field === 'automations' && value === undefined) return [];
  if (field === 'states' && Array.isArray(value)) {
    return value.map((state) =>
      state && typeof state === 'object' && !Array.isArray(state)
        ? { requiredFields: [], editRoles: [], ...state }
        : state,
    );
  }
  return value;
}

/**
 * Iki taraf arasindaki farki cikarir.
 * @param {string} fromRef snapshot id ya da 'live'
 * @param {string} toRef   snapshot id ya da 'live'
 */
export async function diffSnapshots(prisma, projectId, fromRef, toRef, flatten, perms) {
  if (fromRef === toRef) throw bad('Karşılaştırma için iki farklı sürüm seçin.', 400, 'SNAPSHOT_COMPARE_SAME_VERSION');
  // Kapsam ancak iki tarafin ust verisi okunduktan SONRA bilinir; satirlar
  // dogrudan o kapsamla yuklenir (canli taraf, kapsam disi baglari ancak
  // kapsami bilerek cikarabilir).
  const [fromMeta, toMeta] = await Promise.all([metaOf(prisma, projectId, fromRef), metaOf(prisma, projectId, toRef)]);
  const scope = diffScope(fromMeta, toMeta);
  const [from, to] = await Promise.all([
    sideOf(prisma, projectId, fromRef, flatten, scope),
    sideOf(prisma, projectId, toRef, flatten, scope),
  ]);

  const entries = [];
  const summary = {};
  let totals = { added: 0, removed: 0, changed: 0, unchanged: 0 };

  for (const entityType of Object.keys(DIFF_FIELDS)) {
    if (MODEL_DIFF_TYPES.includes(entityType) && (!from.rows[entityType] || !to.rows[entityType])) {
      summary[entityType] = { added: 0, removed: 0, changed: 0, unchanged: 0, captured: false };
      continue;
    }
    if (entityType === 'testRun' && (!from.rows.testRun || !to.rows.testRun)) {
      // Taraflardan biri kosumlari yakalamamis (eski snapshot): karsilastirma yok.
      summary.testRun = { added: 0, removed: 0, changed: 0, unchanged: 0, captured: false };
      continue;
    }
    const fromMap = new Map((from.rows[entityType] || []).map((r) => [r.id, r]));
    const toMap = new Map((to.rows[entityType] || []).map((r) => [r.id, r]));
    const counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };

    for (const [id, toRow] of toMap) {
      const fromRow = fromMap.get(id);
      if (!fromRow) {
        counts.added += 1;
        entries.push({
          entityType,
          entityId: id,
          label: labelOfRow(entityType, toRow),
          status: DIFF_STATUS.ADDED,
          fields: snapshotIdentityFields(projectId, perms, entityType, toRow, DIFF_STATUS.ADDED),
          ...(entityType === 'testRun' ? { readOnly: true, evidence: true } : {}),
        });
        continue;
      }
      const fields = [];
      for (const field of DIFF_FIELDS[entityType]) {
        const before = fromRow[field];
        const after = toRow[field];
        const equal =
          entityType === 'workflow'
            ? sameValue(workflowDiffValue(field, before), workflowDiffValue(field, after))
            : sameValue(before, after);
        if (!equal) {
          fields.push({ field, from: before ?? null, to: after ?? null });
        }
      }
      // Turemis alanlar (status/verificationStatus) "degisen" SAYILMAZ; yalniz
      // kayit baska bir nedenle degistiyse bilgi olarak eklenir.
      const derived = [];
      for (const field of DERIVED_FIELDS[entityType] || []) {
        if (!sameValue(fromRow[field], toRow[field])) {
          derived.push({ field, from: fromRow[field] ?? null, to: toRow[field] ?? null });
        }
      }
      if (fields.length > 0) {
        counts.changed += 1;
        entries.push({
          entityType,
          entityId: id,
          label: labelOfRow(entityType, toRow),
          status: DIFF_STATUS.CHANGED,
          fields,
          ...(derived.length > 0 ? { derived } : {}),
        });
      } else {
        counts.unchanged += 1;
      }
    }
    for (const [id, fromRow] of fromMap) {
      if (toMap.has(id)) continue;
      counts.removed += 1;
      entries.push({
        entityType,
        entityId: id,
        label: labelOfRow(entityType, fromRow),
        status: DIFF_STATUS.REMOVED,
        fields: snapshotIdentityFields(projectId, perms, entityType, fromRow, DIFF_STATUS.REMOVED),
        ...(entityType === 'testRun' ? { readOnly: true, evidence: true } : {}),
      });
    }

    summary[entityType] =
      entityType === 'testRun' || MODEL_DIFF_TYPES.includes(entityType) ? { ...counts, captured: true } : counts;
    // 1b: veri modeli farki kayit toplamlarina girmez (yalniz summary + entries).
    if (MODEL_DIFF_TYPES.includes(entityType)) continue;
    totals = {
      added: totals.added + counts.added,
      removed: totals.removed + counts.removed,
      changed: totals.changed + counts.changed,
      unchanged: totals.unchanged + counts.unchanged,
    };
  }

  // Denetim raporunda okunabilir bir sira: tipe, sonra duruma, sonra koda.
  const order = { requirement: 0, testcase: 1, link: 2, externalLink: 3, glossary: 4, attributeDef: 5, testRun: 6 };
  entries.sort(
    (a, b) =>
      (order[a.entityType] ?? 9) - (order[b.entityType] ?? 9) ||
      String(a.status).localeCompare(String(b.status)) ||
      String(a.label).localeCompare(String(b.label), 'tr'),
  );

  return {
    from: from.meta,
    to: to.meta,
    scope: scope ? SCOPE.MODULE : SCOPE.PROJECT,
    modules: scope,
    summary,
    totals,
    entries,
  };
}

// ---------------------------------------------------------------------------
//  Baseline dondurma kurallari
// ---------------------------------------------------------------------------

/**
 * Baseline DONDURULMUSTUR: normal yoldan silinemez. Yalnizca acikca `force`
 * isaretiyle (ozel izin) ve gerekceyle silinebilir — bu da audit'e yazilir.
 * @throws {Error} 409 baseline ve force verilmemisse
 */
export function assertDeletable(snapshot, { force = false } = {}) {
  if (snapshot.isBaseline && force !== true) {
    throw bad(
      `"${snapshot.name}" dondurulmuş bir baseline. Silmek için özel izin (force) gerekir.`,
      409,
      'BASELINE_FROZEN',
    );
  }
}

const FORCE_MIN_REASON = 3;

/**
 * Baseline alanlari (etiket/aciklama/isaret) guncellenir.
 * Bir kayit baseline olarak isaretlendikten sonra ICERIGI (items) asla
 * degismez. DONDURULMUS bir baseline'da `isBaseline:false`, ad, etiket ve
 * gerekce degisikligi YALNIZ acik `force === true` (gercek boolean; "true"
 * metni kabul edilmez) ve en az 3 karakterlik gerekceyle yapilabilir; aksi
 * halde 409 (BSL-05/BSL-13). Guvenlik kopyasi (kind 'safety') baseline olamaz.
 *
 * Donus degeri `prisma.projectSnapshot.update` icin `data`dir; `justification`
 * (force gerekcesi) enumerable OLMAYAN bir alan olarak eklenir.
 */
export function validateBaselineUpdate(snapshot, body) {
  const data = {};
  const b = body ?? {};
  const norm = (v) => (v == null ? null : String(v).trim() || null);
  let frozenChange = false;
  let otherThanReason = false;

  if (b.label !== undefined) {
    data.label = b.label ? String(b.label).trim() : null;
    if (snapshot.isBaseline && norm(data.label) !== norm(snapshot.label)) frozenChange = otherThanReason = true;
  }
  if (b.description !== undefined) data.description = String(b.description ?? '').trim();
  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name) throw bad('Anlık görüntünün adı boş olamaz.', 400, 'SNAPSHOT_NAME_REQUIRED');
    data.name = name;
    if (snapshot.isBaseline && name !== snapshot.name) frozenChange = otherThanReason = true;
  }
  const reason = String(b.reason ?? '').trim();
  assertTextLimits({ name: b.name, label: b.label, description: b.description, reason });
  if (b.isBaseline !== undefined) {
    assertBooleanFlag(b.isBaseline, 'isBaseline');
    const next = b.isBaseline;
    if (next && snapshot.kind === SNAPSHOT_KIND.SAFETY) {
      throw bad('Otomatik güvenlik kopyası baseline olarak işaretlenemez.', 409, 'BASELINE_SAFETY_COPY');
    }
    if (next && !snapshot.isBaseline && !reason && !snapshot.reason)
      throw bad('Baseline için gerekçe zorunludur.', 400, 'REASON_REQUIRED');
    if (next && !snapshot.isBaseline && reason) assertBaselineReason(reason);
    if (!next && snapshot.isBaseline) {
      frozenChange = otherThanReason = true;
      if (!reason) throw bad('Baseline işaretini kaldırmak için gerekçe zorunludur.', 409, 'REASON_REQUIRED');
    }
    data.isBaseline = next;
    data.kind = next ? SNAPSHOT_KIND.BASELINE : SNAPSHOT_KIND.MANUAL;
    if (reason) data.reason = reason;
    if (!next) data.version = null; // surum numarasi yalniz resmi baseline'a aittir
  } else if (b.reason !== undefined) {
    if (snapshot.isBaseline && norm(b.reason) !== norm(snapshot.reason)) frozenChange = true;
    data.reason = norm(b.reason);
  }

  if (frozenChange) {
    if (b.force !== true) {
      throw bad(
        `"${snapshot.name}" dondurulmuş bir baseline. Adını, etiketini, gerekçesini veya işaretini değiştirmek için özel izin (force: true) gerekir.`,
        409,
        'BASELINE_FROZEN',
      );
    }
    if (reason.length < FORCE_MIN_REASON) {
      throw bad(
        `Dondurulmuş baseline değişikliği için gerekçe zorunludur (en az ${FORCE_MIN_REASON} karakter).`,
        409,
        'REASON_REQUIRED',
      );
    }
    // Ad/etiket duzeltmesinde (isaret kaldirilmiyorsa) ASIL baseline gerekcesi
    // ezilmez; force gerekcesi audit'e `justification` olarak gider.
    if (otherThanReason && b.isBaseline !== false) delete data.reason;
  }
  Object.defineProperty(data, 'justification', { value: reason || null, enumerable: false });
  if (Object.keys(data).length === 0) throw bad('Güncellenecek alan yok.', 400, 'EMPTY_OBJECT');
  return data;
}

/**
 * validateBaselineUpdate + yazma: kilit altinda SURUM tahsisi (sonradan
 * baseline'a yukseltilen snapshot da surum alir) ve icerik ozeti.
 *
 * @returns {Promise<{before, snapshot, data, justification}>}
 */
export async function updateSnapshotMeta(prisma, projectId, snapshotId, body) {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const before = await tx.projectSnapshot.findUnique({ where: { id: snapshotId } });
      if (!before || before.projectId !== projectId) throw bad('Anlık görüntü bulunamadı.', 404, 'SNAPSHOT_NOT_FOUND');
      const data = validateBaselineUpdate(before, body);
      const justification = data.justification;
      if (data.isBaseline === true && !before.isBaseline) {
        data.version = await allocateBaselineVersion(tx, projectId, before.moduleKey);
        const items = await tx.snapshotItem.findMany({ where: { snapshotId } });
        if (!items.some((i) => i.entityType === 'integrity')) {
          await tx.snapshotItem.create({
            data: {
              snapshotId,
              entityType: 'integrity',
              entityId: snapshotId,
              data: { algorithm: 'sha256', hash: computeItemsHash(items) },
            },
          });
        }
      }
      const snapshot = await tx.projectSnapshot.update({ where: { id: snapshotId }, data });
      return { before, snapshot, data, justification };
    }, TX_OPTIONS);
  } catch (e) {
    throw mapDbError(e);
  }
}

// ---------------------------------------------------------------------------
//  Kayit uzerinde baseline gorunurlugu (Issue #128, madde 5)
//
//  Buradaki soru "bu kayda baseline atalim mi" DEGILDIR — baseline bir kayit
//  kumesini (modulu) bir butun olarak dondurur. Soru sudur: BU KAYIT hangi
//  modul baseline'larinin icinde kaldi? Cevap SnapshotItem'dan okunur; kayda
//  ayrica bir sey yazmaya gerek yoktur.
// ---------------------------------------------------------------------------

const RECORD_ENTITY_TYPES = ['requirement', 'testcase', 'glossary'];

function assertRecordEntityType(entityType) {
  if (!RECORD_ENTITY_TYPES.includes(entityType)) throw bad(`Geçersiz kayıt türü: ${entityType}.`, 400, 'INVALID_TYPE');
}

/**
 * Bir kaydin icinde yer aldigi snapshot/baseline'lari dondurur (yeniden
 * eskiye). Kayit hicbirinde yoksa liste BOS doner — cagiran taraf bunu
 * "henuz hicbir surume girmemis yeni kayit" olarak gosterir.
 *
 * @param {'requirement'|'testcase'|'glossary'} entityType
 * @returns {Promise<{entityType, entityId, baselines: object[], total: number}>}
 */
export async function listRecordBaselines(prisma, projectId, entityType, entityId, visible = async (rows) => rows) {
  assertRecordEntityType(entityType);
  const items = await prisma.snapshotItem.findMany({
    where: { entityType, entityId, snapshot: { projectId } },
    select: { snapshotId: true },
  });
  if (items.length === 0) return { entityType, entityId, baselines: [], total: 0 };

  const snapshots = await prisma.projectSnapshot.findMany({
    where: { id: { in: items.map((i) => i.snapshotId) } },
    include: { set: true },
    // Resmi baseline'lar once: kullanicinin aradigi "hangi surumde teslim
    // edildi" sorusunun cevabi onlardir, ara kayitlar degil.
    orderBy: [{ isBaseline: 'desc' }, { createdAt: 'desc' }],
  });
  return {
    entityType,
    entityId,
    baselines: (await visible(snapshots)).map(snapshotMeta),
    total: snapshots.length,
  };
}

/**
 * Kaydin SECILEN baseline'daki hali + canli haliyle ALAN BAZINDA farki
 * ("v1.0'dan bu yana ne degisti").
 *
 * Kayit canlida silinmisse `live` null doner ve tum alanlar "silinmis" farki
 * olarak okunur — baseline'daki hal yine de salt okunur gosterilebilir.
 */
export async function recordBaselineDetail(
  prisma,
  projectId,
  entityType,
  entityId,
  snapshotId,
  flatten,
  visible = async (rows) => rows,
) {
  assertRecordEntityType(entityType);
  const snapshot = await prisma.projectSnapshot.findUnique({ where: { id: snapshotId }, include: { set: true } });
  if (!snapshot || snapshot.projectId !== projectId) throw bad('Anlık görüntü bulunamadı.', 404, 'SNAPSHOT_NOT_FOUND');

  const item = await prisma.snapshotItem.findFirst({ where: { snapshotId, entityType, entityId } });
  if (!item) throw bad('Kayıt bu baseline içinde yer almıyor.', 404, 'NOT_FOUND');

  const model = { requirement: 'requirement', testcase: 'testCase', glossary: 'glossaryTerm' }[entityType];
  const liveRow = await prisma[model].findUnique({ where: { id: entityId } });
  const live =
    liveRow && liveRow.projectId === projectId
      ? entityType === 'glossary'
        ? liveRow
        : { ...flatten(liveRow), assigneeIds: await assigneeIdsOf(prisma, entityType, entityId) }
      : null;

  const fields = [];
  for (const field of DIFF_FIELDS[entityType]) {
    const before = item.data[field] ?? null;
    const after = live ? (live[field] ?? null) : null;
    if (!sameValue(before, after)) fields.push({ field, from: before, to: after });
  }

  return {
    snapshot: snapshotMeta((await visible([snapshot]))[0]),
    entityType,
    entityId,
    // Baseline'daki hal: salt okunur gosterilir.
    data: item.data,
    live,
    liveDeleted: live == null,
    fields,
    changed: fields.length > 0,
  };
}

/** Coklu atama listesi (fark raporunda alan olarak karsilastirilir). */
async function assigneeIdsOf(prisma, entityType, entityId) {
  if (entityType === 'requirement') {
    const rows = await prisma.requirementAssignee.findMany({
      where: { requirementId: entityId },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((r) => r.userId);
  }
  const rows = await prisma.testCaseAssignee.findMany({
    where: { testCaseId: entityId },
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map((r) => r.userId);
}

/**
 * Baseline setleri: her set, icerdigi modul baseline'lariyla birlikte doner.
 */
export async function listBaselineSets(prisma, projectId) {
  const sets = await prisma.baselineSet.findMany({
    where: { projectId },
    orderBy: { createdAt: 'desc' },
    include: { snapshots: { orderBy: { createdAt: 'asc' } } },
  });
  return sets.map((set) => ({
    id: set.id,
    name: set.name,
    label: set.label,
    description: set.description,
    reason: set.reason,
    createdBy: set.createdBy,
    createdAt: set.createdAt,
    snapshots: set.snapshots.map(snapshotMeta),
  }));
}

// ---------------------------------------------------------------------------
//  BSL-32 / PERF-16: snapshot saklama politikasi + parcali okuma
// ---------------------------------------------------------------------------

const intEnv = (raw, fallback) => {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

/**
 * Proje basina tutulacak en fazla otomatik guvenlik kopyasi / elle snapshot.
 * 0 = sinirsiz. Varsayilan: guvenlik kopyasi 20, elle snapshot sinirsiz.
 * BASELINE'lara (isBaseline / kind=baseline) ASLA dokunulmaz.
 */
export function retentionLimits(env = process.env) {
  return {
    [SNAPSHOT_KIND.SAFETY]: intEnv(env.SNAPSHOT_RETENTION_SAFETY, 20),
    [SNAPSHOT_KIND.MANUAL]: intEnv(env.SNAPSHOT_RETENTION_MANUAL, 0),
  };
}

/**
 * Saklama sinirini asan EN ESKI guvenlik/elle snapshot'lari siler (her biri
 * SNAPSHOT_PRUNE audit satiriyla, tek transaction). Baseline, bir sete bagli
 * snapshot ve `keepIds` (orn. az once donulen snapshot) korunur.
 * @returns {Promise<{id: string, name: string, kind: string}[]>} silinenler
 */
export async function pruneSnapshots(
  prisma,
  projectId,
  { actor = null, keepIds = [], limits = retentionLimits() } = {},
) {
  const keep = new Set(keepIds.filter(Boolean));
  const victims = [];
  await withAccessScope(undefined, async () => {
    for (const [kind, limit] of Object.entries(limits)) {
      if (!limit) continue;
      const rows = await prisma.projectSnapshot.findMany({
        where: { projectId, kind, isBaseline: false, setId: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, name: true, kind: true, clearanceLevel: true },
        skip: limit,
      });
      for (const r of rows) if (!keep.has(r.id)) victims.push(r);
    }
    if (victims.length === 0) return;
    await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const ids = victims.map((v) => v.id);
      for (const part of chunks(ids, ID_CHUNK)) {
        await tx.snapshotItem.deleteMany({ where: { snapshotId: { in: part } } });
        await tx.projectSnapshot.deleteMany({ where: { id: { in: part }, isBaseline: false } });
      }
      await tx.auditLog.createMany({
        data: victims.map((v) => ({
          projectId,
          action: 'SNAPSHOT_PRUNE',
          entityType: 'snapshot',
          entityId: v.id,
          textId: v.name,
          actor,
          clearanceLevel: v.clearanceLevel ?? 5,
          message: `Saklama politikası: en eski ${v.kind === SNAPSHOT_KIND.SAFETY ? 'güvenlik kopyası' : 'anlık görüntü'} silindi: "${v.name}".`,
        })),
      });
    }, TX_OPTIONS);
  });
  return victims.map((v) => ({ id: v.id, name: v.name, kind: v.kind }));
}

export const SNAPSHOT_ITEMS_DEFAULT_TAKE = 2000;
export const SNAPSHOT_ITEMS_MAX_TAKE = 5000;

/**
 * GET /snapshots/:id icin: ust veri + tip bazli oge sayilari + (istege bagli)
 * oge SAYFASI. Butunluk ozeti tum ogeler uzerinden sunucuda hesaplanir ama
 * yanit varsayilan olarak en cok SNAPSHOT_ITEMS_DEFAULT_TAKE oge tasir.
 * @param {object} q { items: 'page'|'none'|'all', itemsSkip, itemsTake, entityType }
 */
export async function snapshotDetail(prisma, projectId, snapshotId, q = {}) {
  const snapshot = await prisma.projectSnapshot.findUnique({ where: { id: snapshotId }, include: { set: true } });
  if (!snapshot || snapshot.projectId !== projectId) throw bad('Anlık görüntü bulunamadı.', 404, 'SNAPSHOT_NOT_FOUND');
  const mode = q.items === undefined ? 'page' : String(q.items);
  if (!['page', 'none', 'all'].includes(mode))
    throw bad('items alanı için page, none veya all kullanın.', 400, 'INVALID_FIELD');
  const num = (v, def, name, max) => {
    if (v === undefined || v === '') return def;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || (max && n > max))
      throw bad(
        `${name} sıfır veya pozitif bir tam sayı olmalıdır${max ? ` (en fazla ${max})` : ''}.`,
        400,
        'INVALID_PAGINATION',
      );
    return n;
  };
  const skip = num(q.itemsSkip, 0, 'itemsSkip');
  const take = num(q.itemsTake, SNAPSHOT_ITEMS_DEFAULT_TAKE, 'itemsTake', SNAPSHOT_ITEMS_MAX_TAKE);
  const entityType = q.entityType === undefined || q.entityType === '' ? undefined : String(q.entityType);
  const counts = await prisma.snapshotItem.groupBy({
    by: ['entityType'],
    where: { snapshotId },
    _count: { _all: true },
  });
  const itemCounts = Object.fromEntries(counts.map((c) => [c.entityType, c._count._all]));
  const itemsTotal = Object.values(itemCounts).reduce((a, b) => a + b, 0);
  const where = { snapshotId, ...(entityType ? { entityType } : {}) };
  const filteredTotal = entityType ? (itemCounts[entityType] ?? 0) : itemsTotal;
  const items =
    mode === 'none'
      ? []
      : await prisma.snapshotItem.findMany({
          where,
          orderBy: [{ entityType: 'asc' }, { entityId: 'asc' }, { id: 'asc' }],
          ...(mode === 'page' ? { skip, take } : {}),
        });
  const withHash = await withIntegrity(prisma, { ...snapshot, items: undefined });
  const pageEnd = mode === 'page' ? skip + items.length : filteredTotal;
  return {
    ...withHash,
    items,
    itemCounts,
    itemsTotal,
    itemsPage: {
      mode,
      entityType: entityType ?? null,
      skip: mode === 'page' ? skip : 0,
      take: mode === 'page' ? take : filteredTotal,
      returned: items.length,
      total: filteredTotal,
      hasMore: pageEnd < filteredTotal,
    },
  };
}
