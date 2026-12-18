// ============================================================================
//  doorsInterchange.js — Adim 11 (sozlesme 18 §7): KLASIK DOORS (9.x) ile dosya
//  uzerinden alisveris. Klasik DOORS'un ag arayuzu yoktur; alisveris ReqIF (DOORS
//  "ReqIF Exchange") ya da ReqIF kullanilamayan kurulumlarda CSV/TSV dosyasiyladir.
//
//    GET    /doors/profiles                         esleme profilleri
//    POST   /doors/profiles                         { key, name, content, reason }
//    GET    /doors/profiles/:id
//    PATCH  /doors/profiles/:id                     { version, name?, content?, isActive?, reason }
//    DELETE /doors/profiles/:id                     { reason }
//    GET    /doors/profiles/:id/json                profil JSON (disa aktarma)
//    POST   /doors/profiles/import                  { profile: <JSON>, key?, reason }
//    POST   /doors/profiles/:id/preview             multipart file (.reqif/.reqifz/.xml/.csv/.tsv/.txt) + module?
//    POST   /doors/profiles/:id/apply               ayni + apply / fingerprint / abortOnError / changeNote /
//                                                    changeRequestId / extendScope / relations
//    GET    /doors/profiles/:id/export?module=&format=reqif|reqifz   DOORS'a geri (ayni kimliklerle)
//    GET    /doors/identities?entityType=requirement&entityIds=a,b   ogelerin DOORS kimlikleri (toplu)
//
//  KIMLIK SAKLAMA KARARI: DOORS kimligi (modul + Absolute Number / ReqIF.ForeignID + SPEC-OBJECT
//  IDENTIFIER) ozel oznitelikte DEGIL, ayri ExternalIdentity tablosunda tutulur:
//    - kullanici normal duzenlemede degistiremez / bozamaz (oznitelik duzenlenebilir alandir);
//    - (proje, modul, Absolute Number) benzersizligi DB kisitidir; bir oge silinip yeniden
//      olusturulsa bile esleme acik bicimde yeniden baglanir;
//    - her proje icin oznitelik tanimi gerektirmez, Excel/ReqIF genel disa aktarimlarina sizmaz;
//    - bag (SPEC-RELATION) kimlikleri de ayni tabloda (entityType 'link') — DOORS'a geri
//      aktarimda bag kimlikleri de korunur;
//    - etiketi ogenin etiketidir (DB tetikleyicisi), gizlilik suzgeci SQL'de (db.js).
//  Modul kimligi = modul ADI (SPECIFICATION LONG-NAME; CSV'de profil/istekten): ReqIF ile
//  CSV ice alimlari ayni modulu ayni anahtarla tanir; SPECIFICATION IDENTIFIER meta'da saklanir.
//
//  KURALLAR (degismez 39 / 43): uygulama reimport.js'in NORMAL yolundan (runBulkUpdate ->
//  updateRequirementItem: dogrulama, onay kilidi, duzenleme kilidi 423, surum, gecmis, oy
//  sifirlama, supheli, changeRequiresRequest); engellenen satir raporlanir, zorlanmaz; dosyada
//  olmayan yalniz acik secimle (gerekceli) cop kutusuna. Baglar sunucunun normal bag kurma
//  yolundan (prepare + createTx: izin, kilit, veri modeli kuralı, ağaç üstü). OLE içeriği atılır ve
//  raporlanir; baslik nesneleri (yalniz ChapterName/Object Heading) gereksinim olmaz, raporlanir.
// ============================================================================
import express from 'express';
import multer from 'multer';
import { uploadGate } from './uploadGate.js';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { inspectReqifPackage, embedReqifMedia } from './reqifPackage.js';
import { packageReqifImages } from './reqifImages.js';
import {
  indexIdentity,
  uniqueMatch,
  identityConflict,
  relationInScope,
  markDuplicateDoorsObjects,
} from './reqifIdentity.js';
import { listDefs } from './attributes.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { assertDocumentWorkflowAllowsEdit, assertWorkflowAllowsEditTx } from './workflowRoutes.js';
import { revisionDocumentForWrite, revisionPlacement } from './revisionDocument.js';
import { TEXT_ID_MAX_LENGTH } from './idGen.js';
import { assertQdmsEdit, assertQdmsItemEdit } from './qdmsGuard.js';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  reasonOf,
  isProjectLead,
  hasPerm,
  assertPerm,
  plainText,
  textToHtml,
  safeFileName,
  normalizePlannedMethod,
} from './chainCommon.js';
import { analyseRows, applyReimport, REIMPORT_MAX_ROWS, HIDDEN_MATCH_ERROR } from './reimport.js';
import { runExtractTask } from './extractWorker.js';
import { parseRequirementTable } from './requirementImport.js';
import { currentModel, componentKeyOf } from './dataModel.js';
import { userPermissions, permits } from './permissions.js';
import { requireLinkOps, linkPermitted } from './linkOps.js';
import { validateLink } from './logic.js';
import { lockMap, assertEditableMany } from './editLocks.js';
import { richContentForm } from './richText.js';
import { currentClearance } from './access.js';
import { cleanRichText } from './sanitize.js';
import { checkWellFormed } from './xmlCheck.js';
import { createZip } from './zipUtil.js';

const SYSTEM = 'doors';
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 32 * 1024 * 1024, fields: 30, fieldSize: 512 * 1024, files: 1 },
});
const one = (req, res, next) =>
  uploadGate(req, res, () =>
    upload.single('file')(req, res, (e) =>
      e
        ? res
            .status(e.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
            .json({ error: 'Dosya yüklenemedi (en fazla 32 MB).', code: 'INVALID_FILE' })
        : next(),
    ),
  );
const lc = (s) =>
  String(s ?? '')
    .trim()
    .toLocaleLowerCase('tr');

// ---------------------------------------------------------------------------
//  Profil
// ---------------------------------------------------------------------------
export const TARGETS = ['title', 'heading', 'description', 'field', 'plannedVerificationMethod', 'identity', 'ignore'];
const TARGET_RE = /^attribute:[a-z0-9_]{1,64}$/i;
/** Profilde adi gecmeyen DOORS alanlari icin yerlesik esleme (klasik DOORS ReqIF + CSV adlari). */
export const BUILTIN_ATTRIBUTES = [
  { doors: 'ReqIF.ChapterName', target: 'heading' },
  { doors: 'Object Heading', target: 'heading' },
  { doors: 'Object Short Text', target: 'title' },
  { doors: 'ReqIF.Text', target: 'description' },
  { doors: 'Object Text', target: 'description' },
  { doors: 'ReqIF.Name', target: 'title' },
  { doors: 'ReqIF.ForeignID', target: 'identity' },
  { doors: 'Absolute Number', target: 'identity' },
];
const RESERVED_IGNORE = new Set(
  [
    'ReqIF.ForeignCreatedBy',
    'ReqIF.ForeignCreatedOn',
    'ReqIF.ForeignModifiedBy',
    'ReqIF.ForeignModifiedOn',
    'ReqIF.Prefix',
    'ReqIF.ForeignCreatedThru',
    'Created By',
    'Created On',
    'Last Modified By',
    'Last Modified On',
    'Object Number',
    'Object Level',
  ].map(lc),
);

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const str = (v, label, max = 200, { required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${label} zorunlu.`, 400, 'INVALID_PROFILE');
    return undefined;
  }
  if (typeof v !== 'string' || v.trim().length > max)
    throw bad(`${label} en fazla ${max} karakter metin olmalı.`, 400, 'INVALID_PROFILE');
  return v.trim();
};

/** Profil icerigini dogrular / normal bicime getirir (bilinmeyen anahtar reddedilir). */
export function normalizeProfileContent(raw, model = currentModel()) {
  if (raw === undefined || raw === null) raw = {};
  if (!isObj(raw)) throw bad('content nesne olmalı.', 400, 'INVALID_PROFILE');
  const allowed = ['defaultItemType', 'modules', 'attributes', 'relations', 'csv', 'export'];
  for (const k of Object.keys(raw))
    if (!allowed.includes(k)) throw bad(`Bilinmeyen profil anahtarı: ${k.slice(0, 40)}.`, 400, 'INVALID_PROFILE');
  const types = model.typesOf('requirement');
  const itemType = (v, label) => {
    const t = str(v, label, 120);
    if (t !== undefined && !types.includes(t))
      throw bad(`${label}: bilinmeyen gereksinim tipi "${t}".`, 400, 'INVALID_PROFILE');
    return t;
  };
  const out = { defaultItemType: itemType(raw.defaultItemType, 'defaultItemType') || null };
  if (raw.modules?.length > 200 || raw.attributes?.length > 300 || raw.relations?.length > 100)
    throw bad('Profil en fazla 200 modül, 300 alan ve 100 bağ kuralı içerebilir.', 400, 'INVALID_PROFILE');
  if (raw.modules !== undefined && !Array.isArray(raw.modules))
    throw bad('modules dizi olmalı.', 400, 'INVALID_PROFILE');
  out.modules = (raw.modules || []).slice(0, 200).map((m, i) => {
    if (!isObj(m)) throw bad(`modules[${i}] nesne olmalı.`, 400, 'INVALID_PROFILE');
    const documentId = str(m.documentId, `modules[${i}].documentId`, 64);
    return {
      match: str(m.match, `modules[${i}].match`, 500, { required: true }),
      itemType: itemType(m.itemType, `modules[${i}].itemType`) || null,
      documentId: documentId || null,
    };
  });
  if (raw.attributes !== undefined && !Array.isArray(raw.attributes))
    throw bad('attributes dizi olmalı.', 400, 'INVALID_PROFILE');
  const seen = new Set();
  out.attributes = (raw.attributes || []).slice(0, 300).map((a, i) => {
    if (!isObj(a)) throw bad(`attributes[${i}] nesne olmalı.`, 400, 'INVALID_PROFILE');
    const doors = str(a.doors, `attributes[${i}].doors`, 200, { required: true });
    const target = str(a.target, `attributes[${i}].target`, 80, { required: true });
    if (!TARGETS.includes(target) && !TARGET_RE.test(target))
      throw bad(
        `attributes[${i}].target ${TARGETS.join(' | ')} ya da attribute:<anahtar> olmalı.`,
        400,
        'INVALID_PROFILE',
      );
    if (seen.has(lc(doors))) throw bad(`DOORS özniteliği iki kez eşlenmiş: ${doors}.`, 400, 'INVALID_PROFILE');
    seen.add(lc(doors));
    return { doors, target };
  });
  if (raw.relations !== undefined && !Array.isArray(raw.relations))
    throw bad('relations dizi olmalı.', 400, 'INVALID_PROFILE');
  out.relations = (raw.relations || []).slice(0, 100).map((r, i) => {
    if (!isObj(r)) throw bad(`relations[${i}] nesne olmalı.`, 400, 'INVALID_PROFILE');
    const doors = str(r.doors, `relations[${i}].doors`, 200, { required: true });
    const linkType = str(r.linkType, `relations[${i}].linkType`, 120, { required: true });
    if (!model.linkTypeKeys().includes(linkType))
      throw bad(`relations[${i}].linkType bilinmeyen bağ tipi: ${linkType}.`, 400, 'INVALID_PROFILE');
    const upper = r.upper === undefined ? 'target' : r.upper;
    if (!['target', 'source'].includes(upper))
      throw bad(`relations[${i}].upper target | source olmalı.`, 400, 'INVALID_PROFILE');
    return { doors, linkType, upper };
  });
  const csv = raw.csv === undefined ? {} : raw.csv;
  if (
    new Set(out.modules.map((x) => lc(x.match))).size !== out.modules.length ||
    new Set(out.relations.map((x) => lc(x.doors))).size !== out.relations.length
  )
    throw bad('Modül veya bağ tipi birden fazla kurala eşlenmiş.', 400, 'INVALID_PROFILE');
  if (!isObj(csv)) throw bad('csv nesne olmalı.', 400, 'INVALID_PROFILE');
  out.csv = {
    identityColumn: str(csv.identityColumn, 'csv.identityColumn', 200) || 'Absolute Number',
    moduleName: str(csv.moduleName, 'csv.moduleName', 500) || null,
  };
  const exp = raw.export === undefined ? {} : raw.export;
  if (!isObj(exp)) throw bad('export nesne olmalı.', 400, 'INVALID_PROFILE');
  const textFormat = exp.textFormat === undefined ? 'xhtml' : exp.textFormat;
  if (!['xhtml', 'string'].includes(textFormat))
    throw bad('export.textFormat xhtml | string olmalı.', 400, 'INVALID_PROFILE');
  out.export = { textFormat };
  return out;
}

/** Profil + yerlesik eslemeler: ad (kucuk harf) -> hedef. */
function attributeMap(content) {
  const m = new Map();
  for (const a of content.attributes || []) m.set(lc(a.doors), a.target);
  for (const a of BUILTIN_ATTRIBUTES) if (!m.has(lc(a.doors))) m.set(lc(a.doors), a.target);
  return m;
}
const doorsNameFor = (content, target, fallback) =>
  (content.attributes || []).find((a) => a.target === target)?.doors ||
  BUILTIN_ATTRIBUTES.find((a) => a.target === target && a.doors.startsWith('ReqIF.'))?.doors ||
  fallback;

const profileView = (p) => ({
  id: p.id,
  key: p.key,
  name: p.name,
  content: p.content,
  version: p.version,
  isActive: p.isActive,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

/** Profildeki modules[].documentId: projede ve okuyana gorunur olmali (gizlilik SQL'de). */
async function assertProfileDocuments(pid, content) {
  const ids = [...new Set((content.modules || []).map((m) => m.documentId).filter(Boolean))];
  if (!ids.length) return;
  const found = new Set(
    (await prisma.document.findMany({ where: { projectId: pid, id: { in: ids } }, select: { id: true } })).map(
      (d) => d.id,
    ),
  );
  (content.modules || []).forEach((m, i) => {
    if (m.documentId && !found.has(m.documentId))
      throw bad(`modules[${i}].documentId: belge bulunamadı.`, 400, 'INVALID_PROFILE');
  });
}

async function assertProfileManager(req) {
  if (isProjectLead(req) || (await hasPerm(req, 'ingest_document'))) return;
  throw bad(
    'DOORS eşleme profillerini Proje Yürütücüsü ya da belge içe alma yetkilisi yönetir.',
    403,
    'PERMISSION_DENIED',
  );
}
async function loadProfile(db, pid, id) {
  const p = await db.doorsMappingProfile.findFirst({ where: { id: String(id), projectId: pid } });
  if (!p) throw bad('DOORS eşleme profili bulunamadı.', 404, 'NOT_FOUND');
  return p;
}

// ---------------------------------------------------------------------------
//  Dosya -> nesneler
// ---------------------------------------------------------------------------
const TABLE_EXT = ['.csv', '.tsv', '.txt', '.xlsx', '.xls'];

/**
 * Sekmeyle ayrilmis metin (DOORS "Export > Spreadsheet/Text") -> satirlar. Durum makinesi:
 * tirnakla baslayan hucrede sekme ve satir sonu korunur, `""` kacisi `"` olur; tirnaksiz
 * hucre sekme / satir sonuna kadar oldugu gibi alinir.
 */
export function parseDelimited(text, sep = '\t') {
  const rows = [];
  let row = [];
  let cell = '';
  let cells = 0;
  function pushCell() {
    if (rows.length > REIMPORT_MAX_ROWS + 100 || row.length >= 512 || ++cells > 500000)
      throw bad('Tablo sınırı aşıldı. Satırları veya sütunları bölün.', 413, 'TOO_MANY_ROWS');
    row.push(cell);
  }
  let quoted = false;
  let atStart = true;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && atStart) {
      quoted = true;
      atStart = false;
      continue;
    }
    if (ch === sep) {
      pushCell();
      cell = '';
      atStart = true;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      pushCell();
      rows.push(row);
      row = [];
      cell = '';
      atStart = true;
      continue;
    }
    cell += ch;
    atStart = false;
  }
  if (quoted) throw bad('Kapanmayan tırnak var. Tabloyu denetleyin.', 400, 'INVALID_FILE');
  if (cell !== '' || row.length || !atStart) {
    pushCell();
    rows.push(row);
  }
  return rows;
}
/** Hucreler -> RFC 4180 CSV (her hucre tirnakli; kayipsiz). */
const toCsv = (rows) => rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
const REQIF_EXT = ['.reqif', '.reqifz', '.xml'];

async function parseReqifFile(file) {
  const pkg = inspectReqifPackage(file);
  let xml;
  try {
    xml = await runExtractTask(
      'reqif-text',
      { buffer: new Uint8Array(file.buffer) },
      { timeoutMs: 120_000, maxMemoryMb: 2048 },
    );
  } catch (e) {
    throw bad('ReqIF okunamadı. Arşivin bütünlüğünü denetleyin.', e.status === 413 ? 413 : 400, 'INVALID_FILE');
  }
  let parsed;
  try {
    parsed = await runExtractTask('reqif-parse-detailed', { xml }, { timeoutMs: 120_000, maxMemoryMb: 2048 });
  } catch (e) {
    throw bad(
      'ReqIF ayrıştırılamadı. XML biçimini, kimlikleri ve sınırları denetleyin.',
      e.status === 413 ? 413 : 400,
      'INVALID_FILE',
    );
  }
  if (parsed.relations.length > REIMPORT_MAX_ROWS || parsed.specifications.length > 200)
    throw bad('Çok fazla bağ veya modül var. Dosyayı bölün.', 413, 'TOO_MANY_ROWS');
  parsed.mediaSummary = embedReqifMedia(parsed, pkg);
  return parsed;
}

/** Modulun nesneleri hiyerarsi sirasiyla (derinlik + ust nesne). */
function flattenSpec(spec) {
  const out = [];
  const walk = (children, depth, parent) => {
    for (const h of children || []) {
      if (!h.objectId) throw bad('Hiyerarşide nesne referansı eksik.', 400, 'INVALID_FILE');
      out.push({ objectId: h.objectId, depth, parentObjectId: parent, isTableInternal: h.isTableInternal });
      walk(h.children, depth + 1, h.objectId);
    }
  };
  walk(spec.children, 0, null);
  return out;
}

/** Nesne alanlarini profil eslemesine gore cozer. */
function mapFields(fields, amap, report) {
  const r = { attributes: {}, title: '', heading: '', description: '', identity: '', unmapped: [] };
  const mapped = new Map();
  for (const f of fields || []) {
    const target = amap.get(lc(f.name));
    const xhtml = f.kind === 'XHTML' || f.kind === 'EMBEDDED-DOCUMENT';
    const plain = xhtml ? plainText(f.value) : String(f.value ?? '').trim();
    if (!plain && !(xhtml && /<(?:img|table)\b/i.test(f.value))) continue;
    if (!target) {
      if (!['gitsis.textid', 'gitsis.clearance'].includes(f.name.toLowerCase()) && !RESERVED_IGNORE.has(lc(f.name)))
        r.unmapped.push(f.name);
      continue;
    }
    if (target === 'ignore') {
      report.ignored++;
      continue;
    }
    if (target !== 'description') {
      if (mapped.has(target) && mapped.get(target) !== plain) r.error = 'DOORS_FIELD_CONFLICT';
      mapped.set(target, plain);
      const max = target.startsWith('attribute:')
        ? 4000
        : target === 'plannedVerificationMethod'
          ? 60
          : ['title', 'heading'].includes(target)
            ? 500
            : 200;
      if (plain.length > max) r.error = 'DOORS_FIELD_LIMIT';
    }
    if (target === 'description') {
      const html = xhtml ? cleanRichText(f.value) : textToHtml(f.value);
      if (
        xhtml &&
        (/<[^>]+\bdata-(?:file|item|doc|node)-id=/i.test(html) ||
          (f.value.match(/<img\b/gi) || []).length !== (html.match(/<img\b/gi) || []).length)
      )
        r.error = 'REQIF_MEDIA_INVALID';
      r.description = r.description ? `${r.description}${html}` : html;
    } else if (target === 'title') r.title = plain.replace(/\s+/g, ' ');
    else if (target === 'heading') r.heading = plain.replace(/\s+/g, ' ');
    else if (target === 'identity') r.identity = plain;
    else if (target === 'field') r.field = plain;
    else if (target === 'plannedVerificationMethod') {
      try {
        r.method = normalizePlannedMethod(plain);
      } catch {
        r.error = 'INVALID_METHOD';
      }
    } else if (target.startsWith('attribute:')) {
      if (f.choices?.some((v) => /[|;\n]/.test(v))) r.error = 'DOORS_FIELD_CONFLICT';
      r.attributes[target.slice(10)] = f.choices ? f.choices.join('|') : plain;
    }
  }
  for (const n of r.unmapped) report.unmappedAttributes[n] = (report.unmappedAttributes[n] || 0) + 1;
  return r;
}

const emptyReport = () => ({
  source: null,
  module: null,
  moduleId: null,
  modulesInFile: [],
  objects: 0,
  headings: [],
  deleted: 0,
  tableInternal: 0,
  oleRemoved: 0,
  oleObjects: [],
  unmappedAttributes: Object.create(null),
  ignored: 0,
  skippedEmpty: 0,
  nested: 0,
  headingCount: 0,
  missingIdentity: 0,
  identities: { matched: 0, byTextId: 0, hidden: 0, new: 0 },
  relations: null,
  warnings: [],
});

const TRASHED_MATCH_ERROR =
  'Bu DOORS nesnesi çöp kutusundaki bir gereksinimle eşli; önce o kaydı geri yükleyin ya da kalıcı silin.';

/** Profil + dosya -> { rows, moduleName, moduleId, itemType, documentId, parsed, report } */
async function readDoorsFile(req, pid, profile, file, b) {
  const content = profile.content || {};
  const ext = path.extname(file?.originalname || '').toLowerCase();
  if (!file?.buffer?.length) throw bad('Dosya seçin.', 400, 'INVALID_FIELD');
  const report = emptyReport();
  const amap = attributeMap(content);
  const wanted = typeof b.module === 'string' && b.module.trim() ? b.module.trim() : null;
  let moduleName;
  let moduleId = null;
  let objects = [];
  let parsed = null;
  if (REQIF_EXT.includes(ext)) {
    report.source = 'reqif';
    parsed = await parseReqifFile(file);
    const specs = parsed.specifications || [];
    if (
      new Set(specs.map((s) => s.id)).size !== specs.length ||
      new Set(specs.map((s) => lc(s.name))).size !== specs.length ||
      parsed.warnings.some((w) => ['DUPLICATE_IDENTIFIER', 'MISSING_IDENTIFIER'].includes(w.code))
    )
      throw identityConflict();
    report.media = parsed.mediaSummary;
    const ownerOf = new Map();
    report.modulesInFile = specs.map((s) => {
      const nodes = flattenSpec(s);
      for (const h of nodes) {
        if (ownerOf.has(h.objectId) && ownerOf.get(h.objectId) !== s.id) throw identityConflict();
        ownerOf.set(h.objectId, s.id);
      }
      return { id: s.id, name: s.name, objects: nodes.length };
    });
    report.unplaced = parsed.requirements.filter((x) => !x.isDeleted && !ownerOf.has(x.externalId)).length;
    const groups = groupOf(parsed);
    const deleted = new Set(parsed.requirements.filter((x) => x.isDeleted).map((x) => x.externalId));
    for (const rel of parsed.relations) {
      const group = groups.get(rel.relationId);
      const s = ownerOf.get(rel.sourceExternalId);
      const t = ownerOf.get(rel.targetExternalId);
      if (
        (s && group?.sourceSpecificationId && s !== group.sourceSpecificationId) ||
        (t && group?.targetSpecificationId && t !== group.targetSpecificationId)
      )
        throw identityConflict();
      rel.deletedEndpoint = deleted.has(rel.sourceExternalId) || deleted.has(rel.targetExternalId);
    }
    report.warningCount = parsed.warnings.length;
    report.warnings = parsed.warnings.slice(0, 200);
    let spec;
    if (wanted) {
      const matches = specs.filter((s) => s.id === wanted || lc(s.name) === lc(wanted));
      if (matches.length > 1) throw identityConflict();
      spec = matches[0];
    } else if (specs.length === 1) spec = specs[0];
    else {
      const mapped = specs.filter((s) =>
        (content.modules || []).some((m) => m.match === s.id || lc(m.match) === lc(s.name)),
      );
      if (mapped.length === 1) spec = mapped[0];
    }
    if (!spec)
      throw bad(
        specs.length
          ? 'Dosyada birden fazla modül var; module alanıyla birini seçin.'
          : 'Dosyada modül (SPECIFICATION) yok.',
        400,
        'DOORS_MODULE_REQUIRED',
        { modules: report.modulesInFile },
      );
    moduleName = spec.name;
    moduleId = spec.id;
    if (moduleName.length > 500) throw identityConflict();
    const byId = new Map((parsed.requirements || []).map((o) => [o.externalId, o]));
    const nodes = flattenSpec(spec);
    if (nodes.length > REIMPORT_MAX_ROWS)
      throw bad('Seçili modülde çok fazla nesne var. Dosyayı bölün.', 413, 'TOO_MANY_ROWS');
    parsed.selectedIds = new Set(nodes.map((h) => h.objectId));
    let characters = 0;
    for (const h of nodes) {
      const o = byId.get(h.objectId);
      if (!o) throw bad('Modüldeki nesne dosyada bulunamadı.', 400, 'INVALID_FILE');
      for (const f of o.fields) characters += f.name.length + f.value.length;
      if (characters > 32 * 1024 * 1024) throw bad('Modüldeki içerik sınırı aşıldı.', 413, 'TOO_MANY_ROWS');
      objects.push({ ...o, depth: h.depth, parentObjectId: h.parentObjectId, isTableInternal: h.isTableInternal });
    }
  } else if (TABLE_EXT.includes(ext)) {
    report.source = 'table';
    moduleName = wanted || content.csv?.moduleName;
    if (!moduleName)
      throw bad('CSV/TSV için modül adı (module) zorunlu (DOORS modül adı ya da yolu).', 400, 'DOORS_MODULE_REQUIRED');
    let f = file;
    if (ext === '.tsv' || ext === '.txt') {
      // DOORS "Export > Spreadsheet/Text" sekmeyle ayrilmis; ayni tablo okuyucusundan gecer.
      let text;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer).replace(/^\uFEFF/, '');
      } catch {
        text = new TextDecoder('windows-1254').decode(file.buffer);
      }
      const csv = toCsv(parseDelimited(text, '\t'));
      f = { ...file, originalname: 'doors.csv', buffer: Buffer.from(csv, 'utf8') };
    }
    const table = parseRequirementTable(f, b.sheetName, {
      headerRow: b.headerRow ? Number(b.headerRow) : undefined,
      maxRows: REIMPORT_MAX_ROWS,
      maxBytes: 32 * 1024 * 1024,
    });
    const idCol = lc(content.csv?.identityColumn || 'Absolute Number');
    objects = table.rows.map((r) => ({
      externalId: '',
      fields: table.headers.map((h, i) => ({
        name: lc(h) === idCol ? 'Absolute Number' : h,
        value: String(r.cells[i] ?? ''),
        kind: 'STRING',
      })),
      oleCount: 0,
      isDeleted: false,
      depth: 0,
    }));
  } else throw bad('.reqif, .reqifz, .xml, .csv, .tsv, .txt ya da .xlsx seçin.', 400, 'INVALID_FILE');

  const rules = (content.modules || []).filter((m) => m.match === moduleId || lc(m.match) === lc(moduleName));
  if (rules.length > 1) throw identityConflict();
  const modMap = rules[0];
  const itemType = modMap?.itemType || content.defaultItemType || null;
  const documentId = modMap?.documentId || null;
  report.module = moduleName;
  report.moduleId = moduleId;
  report.objects = objects.length;

  const rows = [];
  const presentKeys = new Set();
  let n = 0;
  for (const o of objects) {
    if (o.isDeleted) {
      report.deleted += 1;
      continue;
    }
    if (o.isTableInternal) report.tableInternal += 1;
    if (o.depth) report.nested++;
    const f = mapFields(o.fields, amap, report);
    if (f.identity) presentKeys.add(f.identity);
    if (o.oleCount) {
      report.oleRemoved += o.oleCount;
      if (report.oleObjects.length < 200)
        report.oleObjects.push({
          specObjectId: o.externalId || null,
          absoluteNumber: f.identity || null,
          count: o.oleCount,
        });
    }
    const hasText = Boolean(plainText(f.description || '').trim() || /<(img|table)\b/i.test(f.description));
    if (f.heading && !hasText && !f.title && !o.isTableInternal && !f.error) {
      report.headingCount++;
      if (report.headings.length < 2000)
        report.headings.push({
          specObjectId: o.externalId || null,
          absoluteNumber: f.identity || null,
          heading: f.heading,
        });
      continue;
    }
    if (!f.title && !hasText && !Object.keys(f.attributes).length && !f.error) {
      report.skippedEmpty++;
      continue;
    }
    if (!f.identity) report.missingIdentity += 1;
    // Not: Turkce kucuk harf ('I' -> 'ı') "TextId"i bozar; bu ad yerel ayarsiz karsilastirilir.
    const sourceLevel = o.fields.find((x) => x.name.toLowerCase() === 'gitsis.clearance')?.value;
    if (sourceLevel && !/^[1-5]$/.test(sourceLevel)) f.error = 'INVALID_CLEARANCE';
    const codes = new Set(
      o.fields
        .filter((x) => x.name.trim().toLowerCase() === 'gitsis.textid')
        .map((x) => x.value.trim())
        .filter(Boolean),
    );
    const [code] = codes;
    if (codes.size > 1 || code?.length > TEXT_ID_MAX_LENGTH) f.error = 'REQIF_IDENTITY_CONFLICT';
    const claimedCode = codes.size === 1 && code.length <= TEXT_ID_MAX_LENGTH ? code : null;
    n += 1;
    rows.push({
      row: n,
      issue: f.error || (!f.identity && !o.externalId ? 'DOORS_NO_IDENTITY' : null),
      sourceLevel: Number(sourceLevel || 1),
      key: '',
      // Dış tablodaki kod yalnız çakışma denetimi içindir. Kod atama veya eşleme yetkisi vermez.
      claimedCode,
      textId: parsed?.sourceToolId === 'GITSIS DOORS profile' ? claimedCode : null,
      localId: null,
      title: f.title || f.heading || '',
      description: f.description || '',
      ...(f.field !== undefined ? { field: f.field } : {}),
      ...(f.method !== undefined ? { method: f.method } : {}),
      attributes: f.attributes,
      absNo: f.identity || '',
      specObjectId: o.externalId || '',
      objectTypeName: o.objectTypeName || null,
      order: n,
    });
  }
  if (rows.length > REIMPORT_MAX_ROWS)
    throw bad(`En fazla ${REIMPORT_MAX_ROWS} nesne içe alınabilir.`, 413, 'TOO_MANY_ROWS');
  markDuplicateDoorsObjects(rows);
  return { rows, moduleName, moduleId, itemType, documentId, parsed, report, presentKeys };
}

// ---------------------------------------------------------------------------
//  Kimlik eslemesi
// ---------------------------------------------------------------------------
/** Ham SQL: gizli ogeye ait kimlik de gorulur (yinelenen kayit olusmasin diye "gizli eslesme"). */
async function lookupIdentities(pid, moduleName, rows) {
  const keys = [...new Set(rows.map((r) => r.absNo || r.specObjectId).filter(Boolean))];
  const specIds = [...new Set(rows.map((r) => r.specObjectId).filter(Boolean))];
  if (!keys.length && !specIds.length) return { byKey: new Map(), bySpec: new Map() };
  const found = await prisma.$queryRaw`
    SELECT id, "externalKey", "specObjectId", "entityId", "clearanceLevel", "sourceKey", meta, "updatedAt"
    FROM "ExternalIdentity"
    WHERE "projectId" = ${pid} AND system = ${SYSTEM} AND "entityType" = 'requirement'
      AND (("sourceKey" = ${moduleName} AND "externalKey" = ANY(${keys}))
        OR ("specObjectId" <> '' AND "specObjectId" = ANY(${specIds})))`;
  const byKey = new Map();
  const bySpec = new Map();
  for (const f of found) {
    if (f.sourceKey === moduleName) indexIdentity(byKey, f.externalKey, f);
    indexIdentity(bySpec, f.specObjectId, f);
  }
  return { byKey, bySpec };
}

async function analyseDoors(req, pid, profile, file, b) {
  const src = await readDoorsFile(req, pid, profile, file, b);
  const { rows, moduleName, report } = src;
  if (src.itemType) await assertPerm(req, 'read', componentKeyOf('requirement', src.itemType));
  const { byKey, bySpec } = await lookupIdentities(pid, moduleName, rows);
  const incomingObjects = new Set(src.parsed?.requirements?.map((object) => object.externalId));
  const level = currentClearance() ?? 1;
  const defs = await listDefs(prisma, pid, 'requirement');
  const defined = new Set(defs.map((d) => d.key));
  const perms = await userPermissions(prisma, req);
  const textKeys = [...new Set(rows.map((r) => r.claimedCode).filter(Boolean))];
  const byText = new Map();
  if (textKeys.length) {
    const hits = await prisma.$queryRaw`SELECT id, text_id, type, "clearanceLevel", "deletedAt"
      FROM "Requirement" WHERE "projectId" = ${pid} AND text_id = ANY(${textKeys}::text[])`;
    for (const hit of hits) indexIdentity(byText, hit.text_id, hit);
  }
  // Tur 2 (B2-9): cop kutusundaki gereksinime isaret eden kimlik yeni kayit + kimlik tasima uretmesin.
  const identityIds = [...new Set([...byKey.values(), ...bySpec.values()].filter(Boolean).map((f) => f.entityId))];
  const trashed = new Set(
    identityIds.length
      ? (
          await prisma.$queryRaw`SELECT id, type FROM "Requirement"
            WHERE "projectId" = ${pid} AND id = ANY(${identityIds}::text[]) AND "deletedAt" IS NOT NULL`
        )
          .filter((x) => permits(perms, 'read', componentKeyOf('requirement', x.type)))
          .map((x) => x.id)
      : [],
  );
  for (const r of rows) {
    if (r.duplicate) continue;
    if (Object.keys(r.attributes).some((k) => !defined.has(k))) r.issue = 'DOORS_UNKNOWN_ATTRIBUTE';
    const id = uniqueMatch(byKey.get(r.absNo || r.specObjectId), bySpec.get(r.specObjectId));
    const text = uniqueMatch(byText.get(r.claimedCode));
    if (
      text &&
      (text.clearanceLevel > level ||
        text.deletedAt ||
        !permits(perms, 'read', componentKeyOf('requirement', text.type)))
    ) {
      r.hiddenMatch = true;
      r.textId = null;
      report.identities.hidden++;
      continue;
    }
    if (r.claimedCode && !r.textId && (!id || !text)) {
      r.issue = 'REQIF_IDENTITY_CONFLICT';
      continue;
    }
    if (id && text && text.id !== id.entityId) throw identityConflict();
    if (id?.meta?.moduleId && src.moduleId && id.meta.moduleId !== src.moduleId) throw identityConflict();
    if (id?.specObjectId && r.specObjectId && id.specObjectId !== r.specObjectId) {
      // DOORS may regenerate a SPEC-OBJECT identifier on a new exchange.
      // Require the same module and Absolute Number, with no competing binding.
      const stableNumber = r.absNo && id.externalKey === r.absNo && id.externalKey !== id.specObjectId;
      if (
        !stableNumber ||
        !src.moduleId ||
        id.meta?.moduleId !== src.moduleId ||
        id.sourceKey !== moduleName ||
        bySpec.has(r.specObjectId) ||
        incomingObjects.has(id.specObjectId)
      ) {
        throw identityConflict();
      }
    }
    if (id && r.absNo && id.specObjectId && id.externalKey !== id.specObjectId && id.externalKey !== r.absNo)
      throw identityConflict();
    if (id) {
      if (id.clearanceLevel <= level && trashed.has(id.entityId)) {
        r.trashedMatch = true;
        report.identities.trashed = (report.identities.trashed || 0) + 1;
      } else if (id.clearanceLevel > level) {
        r.hiddenMatch = true;
        report.identities.hidden += 1;
      } else {
        r.localId = id.entityId;
        r.identityKnown = true;
        // Modul adi degismis olabilir (SPEC-OBJECT kimligiyle eslesme): kimlik satiri tasinir.
        r.identitySource = id;
        report.identities.matched += 1;
      }
    } else if (text) {
      // Dosya başlığı yetki kanıtı değildir. Metin kodu tek başına kimlik devralamaz.
      if (r.specObjectId === `GITSIS-REQ-${text.id}`) {
        r.localId = text.id;
        report.identities.byTextId++;
      } else r.issue = 'REQIF_IDENTITY_CONFLICT';
    }
  }
  const scopeRows = await prisma.externalIdentity.findMany({
    where: { projectId: pid, system: SYSTEM, sourceKey: moduleName, entityType: 'requirement' },
    select: { entityId: true, externalKey: true, specObjectId: true },
    take: 20001,
  });
  if (scopeRows.length > 20000) throw bad('Modül kapsam sınırını aşıyor.', 413, 'TOO_MANY_ROWS');
  const classified = rows.filter((r) => r.sourceLevel > 1 && !r.hiddenMatch && !r.trashedMatch);
  if (classified.length) {
    const targets = await prisma.requirement.findMany({
      where: { projectId: pid, id: { in: classified.map((r) => r.localId).filter(Boolean) } },
      select: { id: true, clearanceLevel: true },
    });
    const levels = new Map(targets.map((r) => [r.id, r.clearanceLevel]));
    for (const r of classified) {
      if (r.sourceLevel > (levels.get(r.localId) ?? level)) r.issue = 'INVALID_CLEARANCE';
    }
  }
  // Ortak oluşturma yolu her satırın kaynak seviyesini ayrı uygular.
  const highest = Math.max(1, ...classified.filter((r) => !r.issue && !r.localId).map((r) => r.sourceLevel));
  if (highest > 1) report.highestSourceLevel = highest;
  const body = {
    ...b,
    type: src.itemType || undefined,
    scope: src.documentId ? JSON.stringify({ documentId: src.documentId }) : undefined,
  };
  const a = await analyseRows(req, pid, 'doors', { rows, columns: null }, body, {
    matchBy: 'text_id',
    defs,
    scopeIds: scopeRows
      .filter((x) => !src.presentKeys.has(x.externalKey) && !src.parsed?.selectedIds.has(x.specObjectId))
      .map((x) => x.entityId),
  });
  const fileRows = new Map(rows.map((r) => [r.row, r]));
  for (const r of a.rows) {
    const fr = fileRows.get(r.row);
    if (fr?.duplicate || fr?.issue || (r.status === 'new' && fr?.localId)) {
      for (const k of ['fileRow', 'set', 'changes', 'id', 'textId', 'version', 'approvalLocked', 'editLock'])
        delete r[k];
      r.status = 'error';
      r.code = fr.duplicate ? 'DUPLICATE_OBJECT' : fr.issue || 'REQIF_IDENTITY_CONFLICT';
      r.errors = [
        fr.duplicate
          ? 'Aynı DOORS nesnesi dosyada birden fazla kez geçiyor.'
          : 'Kaynak kimliği veya alan değeri aktarılamıyor. Profil eşlemelerini ve alan sınırlarını denetleyin.',
      ];
      continue;
    }
    if (r.status === 'new' && r.fileRow?.hiddenMatch) {
      r.status = 'error';
      r.code = 'HIDDEN_MATCH';
      r.errors = [HIDDEN_MATCH_ERROR];
      delete r.fileRow;
    } else if (r.status === 'new' && r.fileRow?.trashedMatch) {
      r.status = 'error';
      r.code = 'TRASHED_MATCH';
      r.errors = [TRASHED_MATCH_ERROR];
      delete r.fileRow;
    } else if (r.code === 'HIDDEN_MATCH' && fr?.identityKnown) {
      // Kimligi gorunur ama tipi okunamayan kayit: sayac "gizli" olarak duzeltilir.
      report.identities.matched -= 1;
      report.identities.hidden += 1;
    }
  }
  // Ortak fark yolu yalnız düz metni karşılaştırır. Görsel ve tablo değişimleri
  // de seçilebilir olsun. Önizlemede ham HTML veya görsel baytları döndürülmez.
  const candidates = a.rows.filter(
    (r) => ['changed', 'unchanged'].includes(r.status) && !r.set?.description && fileRows.get(r.row)?.description,
  );
  if (candidates.length) {
    const existing = await prisma.requirement.findMany({
      where: { projectId: pid, id: { in: candidates.map((r) => r.id) } },
      select: { id: true, description: true, locked: true, version: true },
    });
    const old = new Map(existing.map((r) => [r.id, r]));
    const added = [];
    const structure = (html) =>
      richContentForm(html)
        .replace(/<\/?div>/g, '')
        .replace(/>\s+</g, '><')
        .trim();
    for (const row of candidates) {
      const before = old.get(row.id);
      if (!before || before.version !== row.version) throw identityConflict();
      const after = fileRows.get(row.row).description;
      if (!/<(?:table|img)\b/i.test(before.description || '') && !/<(?:table|img)\b/i.test(after)) continue;
      if (structure(before.description) === structure(after)) continue;
      row.status = 'changed';
      row.set = { ...row.set, description: after };
      row.approvalLocked = Boolean(before.locked);
      row.changes = [
        ...(row.changes || []),
        {
          field: 'description',
          label: 'Görsel veya tablo',
          structural: true,
          oldValue: plainText(before.description, 500),
          newValue: plainText(after, 500),
        },
      ];
      added.push(row);
    }
    if (added.length) {
      const locks = await lockMap(
        prisma,
        pid,
        'requirement',
        added.map((r) => r.id),
      );
      for (const r of added) if (locks.has(r.id)) r.editLock = locks.get(r.id);
      report.structuralChanges = added.length;
    }
  }
  const count = (st) => a.rows.filter((r) => r.status === st).length;
  for (const st of ['new', 'changed', 'unchanged', 'error']) a.counts[st] = count(st);
  a.counts.approvalLocked = a.rows.filter((r) => r.approvalLocked).length;
  a.counts.editLocked = a.rows.filter((r) => r.editLock).length;
  report.identities.new = a.counts.new;
  // Eksik veya hatalı kaynak satırları yanlışlıkla silme adayı olmasın.
  if (a.counts.error || (!src.parsed && report.skippedEmpty) || report.deleted || report.unplaced) {
    a.missing = [];
    a.counts.missing = 0;
    report.missingSuppressed = true;
  }
  if (src.parsed) {
    const valid = new Set(a.rows.filter((r) => r.status !== 'error').map((r) => r.row));
    report.relations = await relationReport(
      req,
      pid,
      profile,
      src.parsed,
      rows.filter((r) => valid.has(r.row)),
    );
  }
  a.fingerprint = createHash('sha256')
    .update(file.buffer)
    .update(
      JSON.stringify([
        a.fingerprint,
        actorOf(req),
        level,
        profile.id,
        profile.version,
        moduleName,
        src.moduleId,
        src.documentId,
        src.itemType,
        defs,
        rows.map((r) => [r.issue, r.identitySource?.id, r.identitySource?.updatedAt]),
        a.rows.map((r) => [r.status, r.code, r.approvalLocked, r.editLock?.userId]),
        report.relations,
        src.parsed?.linkScope,
      ]),
    )
    .digest('hex');
  return { a, src, body };
}

// ---------------------------------------------------------------------------
//  Bag modulleri (SPEC-RELATION + RELATION-GROUP)
// ---------------------------------------------------------------------------
const relationRule = (content, rel) =>
  (content.relations || []).find((x) => lc(x.doors) === lc(rel.typeLongName || rel.typeName)) || null;

async function specObjectMap(req, pid, specIds) {
  if (!specIds.length) return new Map();
  // Istek kapsamli: gizli ogeye ait kimlik gorunmez (bag kurulamaz, "gizli uc" sayilir).
  const rows = await prisma.externalIdentity.findMany({
    where: { projectId: pid, system: SYSTEM, entityType: 'requirement', specObjectId: { in: specIds } },
    select: { specObjectId: true, entityId: true },
  });
  const perms = await userPermissions(prisma, req);
  const items = await prisma.requirement.findMany({
    where: { projectId: pid, id: { in: rows.map((r) => r.entityId) } },
    select: { id: true, type: true },
  });
  const readable = new Set(
    items.filter((r) => permits(perms, 'read', componentKeyOf('requirement', r.type))).map((r) => r.id),
  );
  const map = new Map();
  for (const row of rows) {
    if (!readable.has(row.entityId)) continue;
    if (map.has(row.specObjectId)) throw identityConflict();
    map.set(row.specObjectId, row.entityId);
  }
  return map;
}

function groupOf(parsed) {
  const m = new Map();
  for (const g of parsed.relationGroups || []) {
    for (const id of g.relationIds || []) {
      if (m.has(id)) throw identityConflict();
      m.set(id, g);
    }
  }
  return m;
}

async function relationReport(req, pid, profile, parsed, rows) {
  const content = profile.content || {};
  const rels = parsed.relations || [];
  const inFile = new Set(rows.map((r) => r.specObjectId).filter(Boolean));
  const known = await specObjectMap(req, pid, [
    ...new Set(rels.flatMap((r) => [r.sourceExternalId, r.targetExternalId])),
  ]);
  parsed.linkScope = [...known].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  groupOf(parsed);
  const out = {
    total: rels.length,
    mapped: 0,
    unmappedTypes: Object.create(null),
    outsideSelection: 0,
    resolvable: 0,
    pendingEnds: 0,
    groups: (parsed.relationGroups || []).length,
  };
  for (const rel of rels) {
    if (rel.deletedEndpoint || !relationInScope(rel, parsed.selectedIds, inFile)) {
      out.outsideSelection++;
      continue;
    }
    const rule = relationRule(content, rel);
    if (!rule) {
      const n = rel.typeLongName || rel.typeName || '?';
      out.unmappedTypes[n] = (out.unmappedTypes[n] || 0) + 1;
      continue;
    }
    out.mapped += 1;
    const ends = [rel.sourceExternalId, rel.targetExternalId];
    if (ends.every((e) => known.has(e))) out.resolvable += 1;
    else if (ends.every((e) => known.has(e) || inFile.has(e))) out.pendingEnds += 1;
  }
  return out;
}

async function applyRelations(req, pid, profile, parsed, batchTag, accepted) {
  const content = profile.content || {};
  const rels = parsed.relations || [];
  const groups = groupOf(parsed);
  const map = await specObjectMap(req, pid, [
    ...new Set(rels.flatMap((r) => [r.sourceExternalId, r.targetExternalId])),
  ]);
  const previous = new Map(parsed.linkScope);
  for (const [external, local] of map) {
    const expected = parsed.selectedIds.has(external) ? accepted.get(external) : previous.get(external);
    if (local !== expected) map.delete(external);
  }
  const ops = requireLinkOps();
  const res = { created: 0, existing: 0, skipped: 0, failed: 0, errors: [] };
  for (const rel of rels) {
    const rule = relationRule(content, rel);
    if (rel.deletedEndpoint || !rule || !relationInScope(rel, parsed.selectedIds, accepted)) {
      res.skipped += 1;
      continue;
    }
    const s = map.get(rel.sourceExternalId);
    const t = map.get(rel.targetExternalId);
    if (!s || !t) {
      res.skipped += 1;
      continue;
    }
    const [fromId, toId] = rule.upper === 'target' ? [t, s] : [s, t];
    const g = groups.get(rel.relationId) || null;
    const meta = {
      doorsType: rel.typeLongName || rel.typeName || '',
      groupId: g?.id || null,
      groupName: g?.name || null,
      groupTypeName: g?.typeName || null,
      sourceSpecObjectId: rel.sourceExternalId,
      targetSpecObjectId: rel.targetExternalId,
      upper: rule.upper,
    };
    try {
      const pair = { fromId, toId, type: rule.linkType };
      const prepared = await ops.prepare(pid, pair, req);
      const created = await projectTx(pid, (tx) =>
        withDocxWriteScope(tx, req, pid, async (fresh) => {
          await assertProfileManager(fresh);
          const active = await loadProfile(tx, pid, profile.id);
          if (!active.isActive || active.version !== profile.version) throw identityConflict();
          const perms = await userPermissions(tx, fresh);
          const ends = await tx.requirement.findMany({
            where: { projectId: pid, id: { in: [fromId, toId] } },
          });
          const from = ends.find((x) => x.id === fromId);
          const to = ends.find((x) => x.id === toId);
          if (!from || !to || ends.some((x) => !permits(perms, 'read', componentKeyOf('requirement', x.type))))
            throw identityConflict();
          const fromR = { kind: 'requirement', node: from };
          const toR = { kind: 'requirement', node: to };
          if (
            !linkPermitted(perms, currentModel().linkType(pair.type), fromR, toR) ||
            !validateLink(from, to, pair.type, 'requirement', currentModel(), {
              fromKind: 'requirement',
              forCreate: true,
            }).ok
          )
            throw identityConflict();
          const bindings = await tx.externalIdentity.findMany({
            where: {
              projectId: pid,
              system: SYSTEM,
              entityType: 'requirement',
              specObjectId: { in: [rel.sourceExternalId, rel.targetExternalId] },
            },
            select: { specObjectId: true, entityId: true },
          });
          if (bindings.length !== 2 || bindings.some((r) => map.get(r.specObjectId) !== r.entityId))
            throw identityConflict();
          const current = await tx.traceabilityLink.findFirst({ where: { projectId: pid, ...pair } });
          if (rel.relationId) {
            const previousIds = await tx.$queryRaw`SELECT "entityId" FROM "ExternalIdentity"
              WHERE "projectId" = ${pid} AND system = ${SYSTEM} AND "entityType" = 'link'
                AND "externalKey" = ${rel.relationId} LIMIT 2`;
            if (previousIds.length > 1 || previousIds.some((r) => r.entityId !== current?.id)) throw identityConflict();
            if (previousIds.length) return false;
          }
          if (from.locked || to.locked) throw bad('Bağ ucu kilitli.', 409, 'APPROVAL_LOCKED');
          await assertEditableMany(tx, 'requirement', [fromId, toId], actorOf(fresh));
          for (const id of [fromId, toId]) await assertQdmsItemEdit(tx, pid, 'requirement', id, fresh);
          const link = current || (await ops.createTx(tx, pid, pair, { ...prepared, fromR, toR }, actorOf(fresh)));
          if (!rel.relationId) return !current;
          await tx.externalIdentity.create({
            data: {
              projectId: pid,
              system: SYSTEM,
              profileId: profile.id,
              sourceKey: g?.name || '',
              externalKey: rel.relationId,
              specObjectId: rel.relationId,
              entityType: 'link',
              entityId: link.id,
              meta,
              createdBy: actorOf(req),
              lastImportedAt: new Date(),
            },
          });
          await audit(tx, pid, {
            action: 'DOORS_LINK_IDENTITY',
            entityType: 'link',
            entityId: link.id,
            actor: actorOf(req),
            newValue: auditValue({ relationId: rel.relationId, group: g?.name || null }),
            message: `DOORS bağ kimliği eşlendi: ${rel.relationId} ${batchTag}`,
          });
          return !current;
        }),
      );
      if (created) res.created++;
      else res.existing++;
    } catch (e) {
      res.failed++;
      if (res.errors.length < 200)
        res.errors.push({
          relationId: rel.relationId,
          code: e.status < 500 ? e.code || 'ERROR' : 'ERROR',
          message: 'Bağ veya kimlik eklenemedi. Uçları, yönü ve yetkinizi denetleyin.',
        });
    }
  }
  if (res.created) await ops.cascade(pid);
  return res;
}

// ---------------------------------------------------------------------------
//  Uygulama
// ---------------------------------------------------------------------------
async function applyDoors(req, pid, profile, file, b) {
  const { a, src, body } = await analyseDoors(req, pid, profile, file, b);
  const actor = actorOf(req);
  const moduleName = src.moduleName;
  // Kimlik sahibi hiçbir durumda değiştirilmez. CSV'nin taşımadığı ReqIF kimliğini de koru.
  const saveIdentity = async (tx, fr, entityId) => {
    const old = fr.identitySource;
    const externalKey = fr.absNo || old?.externalKey || fr.specObjectId;
    const specObjectId = fr.specObjectId || old?.specObjectId || '';
    if (!externalKey) throw identityConflict();
    const clashes = await tx.$queryRaw`SELECT id FROM "ExternalIdentity"
      WHERE "projectId" = ${pid} AND system = ${SYSTEM} AND "entityType" = 'requirement'
        AND (("sourceKey" = ${moduleName} AND "externalKey" = ${externalKey})
          OR ("specObjectId" <> '' AND "specObjectId" = ${specObjectId})) LIMIT 2`;
    if (clashes.some((x) => x.id !== old?.id)) throw identityConflict();
    const data = {
      profileId: profile.id,
      sourceKey: moduleName,
      externalKey,
      specObjectId,
      meta: {
        ...old?.meta,
        moduleId: src.moduleId || old?.meta?.moduleId || null,
        objectTypeName: fr.objectTypeName || old?.meta?.objectTypeName || null,
        order: fr.order,
      },
      lastImportedAt: new Date(),
    };
    if (old) {
      const updated = await tx.externalIdentity.updateMany({
        where: { id: old.id, projectId: pid, entityId, updatedAt: old.updatedAt },
        data,
      });
      if (updated.count !== 1) throw identityConflict();
    } else {
      await tx.externalIdentity.create({
        data: { ...data, projectId: pid, system: SYSTEM, entityType: 'requirement', entityId, createdBy: actor },
      });
    }
  };
  const assertCurrentProfile = async (tx, fresh) => {
    await assertProfileManager(fresh);
    const profileNow = await loadProfile(tx, pid, profile.id);
    if (!profileNow.isActive || profileNow.version !== profile.version)
      throw bad('Profil değişti. Önizlemeyi yenileyin.', 409, 'REIMPORT_CHANGED');
  };
  const withCurrentAccess = (tx, run) =>
    withDocxWriteScope(tx, req, pid, async (fresh) => {
      await assertCurrentProfile(tx, fresh);
      const project = await tx.project.findFirst({ where: { id: pid, archivedAt: null }, select: { id: true } });
      if (!project) throw bad('Proje düzenlenemiyor.', 403, 'PERMISSION_DENIED');
      return run(fresh);
    });
  let createAccess;
  const result = await applyReimport(req, pid, a, body, {
    beforeWrite: assertCurrentProfile,
    onCreated: async (tx, row, fr) => {
      if (!createAccess) {
        createAccess = await withCurrentAccess(tx, (fresh) => fresh);
        await assertPerm(createAccess, 'add_requirement', componentKeyOf('requirement', src.itemType));
        await assertPerm(createAccess, 'read', componentKeyOf('requirement', src.itemType));
        if (src.documentId) {
          await assertPerm(createAccess, 'manage_documents');
          const doc = await tx.document.findFirst({ where: { id: src.documentId, projectId: pid } });
          if (!doc || doc.clearanceLevel > createAccess.auth.clearanceLevel || doc.approvalCompletedAt)
            throw bad('Hedef belge düzenlenemiyor.', 409, 'DOCUMENT_LOCKED');
          await assertQdmsEdit(tx, doc, actor);
          await assertDocumentWorkflowAllowsEdit(tx, pid, doc, createAccess);
        }
      }
      if (row.clearanceLevel > createAccess.auth.clearanceLevel || row.clearanceLevel < fr.sourceLevel)
        throw bad('Gizlilik seviyesi değişti.', 403, 'PERMISSION_DENIED');
      await saveIdentity(tx, fr, row.id);
    },
  });
  const fileRows = new Map(src.rows.map((r) => [r.row, r]));
  const accepted = new Map();
  const applied = new Map();
  for (const x of result.results) {
    if (!['applied', 'unchanged'].includes(x.status)) continue;
    const fr = fileRows.get(x.row);
    if (x.category === 'changed') applied.set(x.row, x.status);
    if (x.category === 'new' && fr?.specObjectId) accepted.set(fr.specObjectId, x.id);
  }
  const matched = a.rows.filter((r) => r.id && (r.status === 'unchanged' || applied.has(r.row)));
  const finishImport = async (tx, fresh) => {
    const perms = await userPermissions(tx, fresh);
    const ids = matched.map((r) => r.id);
    const existing = await tx.requirement.findMany({
      where: { projectId: pid, id: { in: ids } },
      select: {
        id: true,
        type: true,
        clearanceLevel: true,
        locked: true,
        version: true,
        workflowState: true,
        approvalStatus: true,
      },
    });
    const current = new Map(existing.map((r) => [r.id, r]));
    // Metin değişmeden de modül adı veya sırası değişebilir. Bu satırlar normal
    // güncelleme yolundan geçmediği için kilitleri proje kilidi altında yeniden oku.
    const locks = await lockMap(tx, pid, 'requirement', ids);
    const writableDocs = new Set();
    const canMoveIdentity = async (row) => {
      if (row.locked || !permits(perms, 'write', componentKeyOf('requirement', row.type))) return false;
      const lock = locks.get(row.id);
      if (lock && lock.userId !== actor) return false;
      try {
        await assertWorkflowAllowsEditTx(tx, pid, 'requirement', row, { req: fresh });
        const node = await revisionPlacement(tx, pid, row.id, fresh.auth.clearanceLevel);
        if (node && !writableDocs.has(node.documentId)) {
          await revisionDocumentForWrite(pid, node.documentId, fresh, tx);
          writableDocs.add(node.documentId);
        }
        return true;
      } catch (error) {
        if ([403, 404, 409, 423].includes(error.status)) return false;
        throw error;
      }
    };
    for (const r of matched) {
      const fr = fileRows.get(r.row);
      const row = current.get(r.id);
      const expectedVersion = r.version + (applied.get(r.row) === 'applied' ? 1 : 0);
      if (
        !fr ||
        !row ||
        row.version !== expectedVersion ||
        row.clearanceLevel > fresh.auth.clearanceLevel ||
        !permits(perms, 'read', componentKeyOf('requirement', row.type))
      ) {
        src.report.identitySkipped = (src.report.identitySkipped || 0) + 1;
        continue;
      }
      const old = fr.identitySource;
      if (
        !old ||
        old.sourceKey !== moduleName ||
        (fr.specObjectId && old.specObjectId !== fr.specObjectId) ||
        (fr.absNo && old.externalKey !== fr.absNo) ||
        old.meta?.order !== fr.order
      ) {
        if (!(await canMoveIdentity(row))) {
          src.report.identitySkipped = (src.report.identitySkipped || 0) + 1;
          continue;
        }
        await saveIdentity(tx, fr, r.id);
      }
      if (fr.specObjectId) accepted.set(fr.specObjectId, r.id);
    }
    await audit(tx, pid, {
      action: 'DOORS_IMPORT',
      entityType: 'project',
      entityId: result.batchId,
      actor,
      newValue: auditValue({
        profile: profile.key,
        module: moduleName,
        source: src.report.source,
        counts: result.counts,
        identitySkipped: src.report.identitySkipped || 0,
        headings: src.report.headingCount,
        oleRemoved: src.report.oleRemoved,
      }),
      message: `DOORS içe alma (${profile.key}, modül "${moduleName}"): ${result.counts.applied} uygulandı, ${result.counts.skipped} atlandı, ${src.report.oleRemoved} OLE nesnesi atıldı. [toplu:${result.batchId}]`,
    });
  };
  await projectTx(pid, (tx) => withCurrentAccess(tx, (fresh) => finishImport(tx, fresh)));
  let relations = null;
  if (src.parsed && String(b.relations ?? 'true') !== 'false')
    relations = await applyRelations(req, pid, profile, src.parsed, `[toplu:${result.batchId}]`, accepted);
  const d = src.report;
  const partial = Boolean(
    result.counts.skipped ||
    result.warnings?.length ||
    a.counts.error ||
    d.identitySkipped ||
    d.oleRemoved ||
    d.deleted ||
    d.skippedEmpty ||
    d.headingCount ||
    d.nested ||
    d.warningCount ||
    d.media?.unused ||
    d.unplaced ||
    Object.keys(d.unmappedAttributes).length ||
    relations?.skipped ||
    relations?.failed,
  );
  return { ...result, partial, doors: { ...d, relationsApplied: relations } };
}

// ---------------------------------------------------------------------------
//  DOORS'a geri disa aktarma (ayni kimliklerle)
// ---------------------------------------------------------------------------
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/g;
const escAttr = (s) =>
  String(s ?? '')
    .replace(INVALID_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r/g, '&#13;')
    .replace(/\n/g, '&#10;')
    .replace(/\t/g, '&#9;');
const escText = (s) =>
  String(s ?? '')
    .replace(INVALID_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/** Temizlenmiş HTML → iyi biçimli xhtml:div. Başarısız dönüşümü reddet. */
export function toXhtml(html, imagePaths) {
  let x = cleanRichText(html || '').replace(INVALID_XML, '');
  if (imagePaths) {
    x = x.replace(/<img\b[^<>]*>/gi, (tag) =>
      tag.replace(/data-file-id="([0-9a-f-]{36})"/gi, (_, id) => {
        const name = imagePaths.get(id.toLowerCase());
        if (!name) throw bad('Görsel paketlenemedi.', 400, 'REQIF_MEDIA_INVALID');
        return `src="${escAttr(name)}"`;
      }),
    );
  }
  if ((String(html || '').match(/<img\b/gi) || []).length !== (x.match(/<img\b/gi) || []).length)
    throw bad('Görsel paketlenemedi.', 400, 'REQIF_MEDIA_INVALID');
  x = x.replace(/&nbsp;/g, '&#160;').replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;');
  x = x.replace(/<(br|hr|img|col)(\s[^>]*?)?\s*\/?>/gi, (_m, t, a = '') => `<${t}${a || ''}/>`);
  x = x.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?=[\s/>])/g, '<$1xhtml:$2');
  const wrapped = `<xhtml:div>${x}</xhtml:div>`;
  if (checkWellFormed(`<r xmlns:xhtml="http://www.w3.org/1999/xhtml">${wrapped}</r>`).ok) return wrapped;
  throw bad('Zengin metin XHTML olarak yazılamadı. Kaynak biçimini denetleyin.', 400, 'INVALID_FORMAT');
}

/** Saf yazici: DOORS ReqIF (modul basina SPECIFICATION, bag modulu basina RELATION-GROUP). */
export function buildDoorsReqif({ title, now = new Date(), attrs, specs, relations, groups }) {
  const ts = now.toISOString();
  const ids = new Set();
  const reserve = (id) => {
    if (!id || ids.has(id)) throw identityConflict();
    ids.add(id);
  };
  const relTypes = [...new Set(relations.map((r) => r.typeName))];
  const typeIndex = new Map(relTypes.map((t, i) => [t, i + 1]));
  for (const id of [
    `GITSIS-DOORS-${now.getTime()}`,
    'GITSIS-DT-STRING',
    'GITSIS-DT-XHTML',
    'GITSIS-SOT',
    'GITSIS-SPT',
    'GITSIS-RGT',
    ...relTypes.map((_, i) => `GITSIS-SRT-${i + 1}`),
  ])
    reserve(id);
  for (const item of [...attrs, ...relations, ...groups, ...specs]) reserve(item.id);
  let maxLength = 32000;
  for (const s of specs) {
    for (const o of s.objects) {
      reserve(o.id);
      reserve(`H-${o.id}`);
      for (const v of o.values) if (!v.xhtml) maxLength = Math.max(maxLength, String(v.value).length);
    }
  }
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push(
    '<REQ-IF xmlns="http://www.omg.org/spec/ReqIF/20110401/reqif.xsd" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  );
  L.push(
    `<THE-HEADER><REQ-IF-HEADER IDENTIFIER="GITSIS-DOORS-${now.getTime()}"><CREATION-TIME>${ts}</CREATION-TIME><REQ-IF-TOOL-ID>GITSIS</REQ-IF-TOOL-ID><REQ-IF-VERSION>1.0</REQ-IF-VERSION><SOURCE-TOOL-ID>GITSIS DOORS profile</SOURCE-TOOL-ID><TITLE>${escText(title)}</TITLE></REQ-IF-HEADER></THE-HEADER>`,
  );
  L.push('<CORE-CONTENT><REQ-IF-CONTENT>');
  L.push(
    `<DATATYPES><DATATYPE-DEFINITION-STRING IDENTIFIER="GITSIS-DT-STRING" LONG-NAME="T_String" LAST-CHANGE="${ts}" MAX-LENGTH="${maxLength}"/><DATATYPE-DEFINITION-XHTML IDENTIFIER="GITSIS-DT-XHTML" LONG-NAME="T_XHTML" LAST-CHANGE="${ts}"/></DATATYPES>`,
  );
  L.push('<SPEC-TYPES>');
  L.push(
    `<SPEC-OBJECT-TYPE IDENTIFIER="GITSIS-SOT" LONG-NAME="DOORS Object Type" LAST-CHANGE="${ts}"><SPEC-ATTRIBUTES>`,
  );
  for (const a of attrs) {
    const k = a.xhtml ? 'XHTML' : 'STRING';
    L.push(
      `<ATTRIBUTE-DEFINITION-${k} IDENTIFIER="${escAttr(a.id)}" LONG-NAME="${escAttr(a.name)}" LAST-CHANGE="${ts}"><TYPE><DATATYPE-DEFINITION-${k}-REF>GITSIS-DT-${k}</DATATYPE-DEFINITION-${k}-REF></TYPE></ATTRIBUTE-DEFINITION-${k}>`,
    );
  }
  L.push('</SPEC-ATTRIBUTES></SPEC-OBJECT-TYPE>');
  L.push(`<SPECIFICATION-TYPE IDENTIFIER="GITSIS-SPT" LONG-NAME="DOORS Module Type" LAST-CHANGE="${ts}"/>`);
  relTypes.forEach((t, i) =>
    L.push(`<SPEC-RELATION-TYPE IDENTIFIER="GITSIS-SRT-${i + 1}" LONG-NAME="${escAttr(t)}" LAST-CHANGE="${ts}"/>`),
  );
  if (groups.length)
    L.push(`<RELATION-GROUP-TYPE IDENTIFIER="GITSIS-RGT" LONG-NAME="DOORS Link Module" LAST-CHANGE="${ts}"/>`);
  L.push('</SPEC-TYPES>');
  L.push('<SPEC-OBJECTS>');
  for (const s of specs)
    for (const o of s.objects) {
      L.push(
        `<SPEC-OBJECT IDENTIFIER="${escAttr(o.id)}" LAST-CHANGE="${(o.lastChange || now).toISOString()}"><VALUES>`,
      );
      for (const v of o.values) {
        if (v.xhtml)
          L.push(
            `<ATTRIBUTE-VALUE-XHTML><DEFINITION><ATTRIBUTE-DEFINITION-XHTML-REF>${escText(v.defId)}</ATTRIBUTE-DEFINITION-XHTML-REF></DEFINITION><THE-VALUE>${v.value}</THE-VALUE></ATTRIBUTE-VALUE-XHTML>`,
          );
        else
          L.push(
            `<ATTRIBUTE-VALUE-STRING THE-VALUE="${escAttr(v.value)}"><DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>${escText(v.defId)}</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION></ATTRIBUTE-VALUE-STRING>`,
          );
      }
      L.push('</VALUES><TYPE><SPEC-OBJECT-TYPE-REF>GITSIS-SOT</SPEC-OBJECT-TYPE-REF></TYPE></SPEC-OBJECT>');
    }
  L.push('</SPEC-OBJECTS>');
  L.push('<SPEC-RELATIONS>');
  for (const r of relations)
    L.push(
      `<SPEC-RELATION IDENTIFIER="${escAttr(r.id)}" LAST-CHANGE="${ts}"><SOURCE><SPEC-OBJECT-REF>${escText(r.source)}</SPEC-OBJECT-REF></SOURCE><TARGET><SPEC-OBJECT-REF>${escText(r.target)}</SPEC-OBJECT-REF></TARGET><TYPE><SPEC-RELATION-TYPE-REF>GITSIS-SRT-${typeIndex.get(r.typeName)}</SPEC-RELATION-TYPE-REF></TYPE></SPEC-RELATION>`,
    );
  L.push('</SPEC-RELATIONS>');
  L.push('<SPECIFICATIONS>');
  for (const s of specs) {
    L.push(
      `<SPECIFICATION IDENTIFIER="${escAttr(s.id)}" LONG-NAME="${escAttr(s.name)}" LAST-CHANGE="${ts}"><CHILDREN>`,
    );
    for (const o of s.objects)
      L.push(
        `<SPEC-HIERARCHY IDENTIFIER="${escAttr(`H-${o.id}`)}" LAST-CHANGE="${ts}"><OBJECT><SPEC-OBJECT-REF>${escText(o.id)}</SPEC-OBJECT-REF></OBJECT></SPEC-HIERARCHY>`,
      );
    L.push('</CHILDREN><TYPE><SPECIFICATION-TYPE-REF>GITSIS-SPT</SPECIFICATION-TYPE-REF></TYPE></SPECIFICATION>');
  }
  L.push('</SPECIFICATIONS>');
  if (groups.length) {
    L.push('<SPEC-RELATION-GROUPS>');
    for (const g of groups)
      L.push(
        `<RELATION-GROUP IDENTIFIER="${escAttr(g.id)}" LONG-NAME="${escAttr(g.name)}" LAST-CHANGE="${ts}"><SOURCE-SPECIFICATION><SPECIFICATION-REF>${escText(g.sourceSpecId)}</SPECIFICATION-REF></SOURCE-SPECIFICATION><SPEC-RELATIONS>${g.relationIds
          .map((id) => `<SPEC-RELATION-REF>${escText(id)}</SPEC-RELATION-REF>`)
          .join(
            '',
          )}</SPEC-RELATIONS><TARGET-SPECIFICATION><SPECIFICATION-REF>${escText(g.targetSpecId)}</SPECIFICATION-REF></TARGET-SPECIFICATION><TYPE><RELATION-GROUP-TYPE-REF>GITSIS-RGT</RELATION-GROUP-TYPE-REF></TYPE></RELATION-GROUP>`,
      );
    L.push('</SPEC-RELATION-GROUPS>');
  }
  L.push('</REQ-IF-CONTENT></CORE-CONTENT></REQ-IF>');
  return L.join('\n');
}

export const DOORS_EXPORT_MAX = 50000;
async function exportDoors(req, pid, profile, q) {
  const content = profile.content || {};
  const perms = await userPermissions(prisma, req);
  const where = { projectId: pid, system: SYSTEM, entityType: 'requirement' };
  if (q.module) where.sourceKey = String(q.module);
  const all = await prisma.externalIdentity.findMany({
    where,
    orderBy: [{ lastImportedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    take: DOORS_EXPORT_MAX + 1,
  });
  if (all.length > DOORS_EXPORT_MAX)
    throw bad(`En fazla ${DOORS_EXPORT_MAX} nesne dışa aktarılabilir; module süzgeciyle bölün.`, 413, 'TOO_MANY_ROWS');
  const readable = currentModel()
    .requirementTypes()
    .filter((t) => permits(perms, 'read', componentKeyOf('requirement', t)));
  const reqs = new Map();
  let bytes = 0;
  for (let i = 0; i < all.length; i += 200) {
    const rows = await prisma.requirement.findMany({
      where: { projectId: pid, id: { in: all.slice(i, i + 200).map((r) => r.entityId) }, type: { in: readable } },
      select: {
        id: true,
        type: true,
        title: true,
        text_id: true,
        description: true,
        field: true,
        attributes: true,
        plannedVerificationMethod: true,
        clearanceLevel: true,
        updatedAt: true,
      },
    });
    for (const r of rows) {
      bytes += Buffer.byteLength(r.description || '') + Buffer.byteLength(JSON.stringify(r.attributes || {}));
      if (bytes > 32 * 1024 * 1024) throw bad('Çıktı çok büyük. Modülleri ayrı aktarın.', 413, 'TOO_MANY_ROWS');
      reqs.set(r.id, r);
    }
  }
  const seenReq = new Set();
  const seenSpec = new Set();
  const ids = all.filter((idn) => {
    if (!reqs.has(idn.entityId)) return false;
    if (seenReq.has(idn.entityId) || (idn.specObjectId && seenSpec.has(idn.specObjectId))) throw identityConflict();
    seenReq.add(idn.entityId);
    if (idn.specObjectId) seenSpec.add(idn.specObjectId);
    return true;
  });
  // Ozellik tanimlari: kimlik + baslik + metin + profildeki diger eslemeler.
  const idName = doorsNameFor(content, 'identity', 'ReqIF.ForeignID');
  const textName = doorsNameFor(content, 'description', 'ReqIF.Text');
  const titleName = (content.attributes || []).find((a) => a.target === 'title')?.doors || 'ReqIF.Name';
  const xhtmlText = content.export?.textFormat !== 'string';
  const attrs = [
    { id: 'GITSIS-AD-ID', name: idName, target: 'identity' },
    { id: 'GITSIS-AD-NAME', name: titleName, target: 'title' },
    { id: 'GITSIS-AD-TEXT', name: textName, target: 'description', xhtml: xhtmlText },
  ];
  let n = 0;
  for (const a of content.attributes || []) {
    if (['identity', 'title', 'description', 'heading', 'ignore'].includes(a.target)) continue;
    attrs.push({ id: `GITSIS-AD-${++n}`, name: a.doors, target: a.target });
  }
  const valueOf = (r, target) => {
    if (target === 'field') return r.field || '';
    if (target === 'plannedVerificationMethod') return r.plannedVerificationMethod || '';
    if (target.startsWith('attribute:')) {
      const v = (r.attributes || {})[target.slice(10)];
      if (Array.isArray(v) && v.some((x) => /[|;\n]/.test(x)))
        throw bad('Çoklu seçim değeri ayırıcı içeriyor. Alanı denetleyin.', 400, 'INVALID_FORMAT');
      return v === undefined || v === null ? '' : Array.isArray(v) ? v.join('|') : String(v);
    }
    return '';
  };
  const images = await packageReqifImages(prisma, pid, [...reqs.values()], { zipped: q.format === 'reqifz', perms });
  const imagePaths = new Map(images.map((f) => [path.posix.parse(f.name).name, f.name]));
  const bySpec = new Map();
  for (const idn of ids) {
    const r = reqs.get(idn.entityId);
    if (!r) continue;
    const specId = idn.meta?.moduleId || `GITSIS-MOD-${safeFileName(idn.sourceKey)}`;
    if (!bySpec.has(idn.sourceKey)) bySpec.set(idn.sourceKey, { id: specId, name: idn.sourceKey, objects: [] });
    const objId = idn.specObjectId || `GITSIS-REQ-${r.id}`;
    const values = [];
    for (const a of attrs) {
      let v;
      if (a.target === 'identity') v = idn.externalKey !== idn.specObjectId ? idn.externalKey : '';
      else if (a.target === 'title') v = r.title || '';
      else if (a.target === 'description') {
        if (!a.xhtml && /<(?:img|table)\b/i.test(r.description || ''))
          throw bad('Görsel veya tablo için profilin metin biçimini XHTML seçin.', 400, 'INVALID_FORMAT');
        // Önce izinli data-file-id ile temizle. Göreli yolları yalnız üretilen dosyalardan sonra yerleştir.
        v = a.xhtml ? toXhtml(r.description, imagePaths) : plainText(r.description || '');
      } else v = valueOf(r, a.target);
      if (v === '' || v === undefined) continue;
      bytes += Buffer.byteLength(String(v)) + 180;
      if (bytes > 64 * 1024 * 1024) throw bad('Çıktı çok büyük. Modülleri ayrı aktarın.', 413, 'TOO_MANY_ROWS');
      values.push({ defId: a.id, value: v, xhtml: Boolean(a.xhtml) });
    }
    values.push({ defId: 'GITSIS-AD-TEXTID', value: r.text_id });
    values.push({ defId: 'GITSIS-AD-CLEARANCE', value: String(r.clearanceLevel) });
    bySpec
      .get(idn.sourceKey)
      .objects.push({ id: objId, order: idn.meta?.order ?? 1e9, values, lastChange: r.updatedAt, reqId: r.id });
  }
  attrs.push({ id: 'GITSIS-AD-TEXTID', name: 'Gitsis.TextId', target: 'textId' });
  attrs.push({ id: 'GITSIS-AD-CLEARANCE', name: 'Gitsis.Clearance', target: 'clearance' });
  if (new Set(attrs.map((a) => lc(a.name))).size !== attrs.length)
    throw bad('Dışa aktarımda aynı alan adına birden fazla değer eşlendi.', 400, 'INVALID_PROFILE');
  const specs = [...bySpec.values()].map((s) => ({ ...s, objects: s.objects.sort((x, y) => x.order - y.order) }));
  const objOfReq = new Map(specs.flatMap((s) => s.objects.map((o) => [o.reqId, { obj: o.id, spec: s.id }])));
  // Baglar: her iki ucu da disa aktarilan ogeler arasinda; kayitli DOORS bag kimligi korunur.
  const reqIds = [...objOfReq.keys()];
  const links = reqIds.length
    ? await prisma.traceabilityLink.findMany({
        where: { projectId: pid, fromId: { in: reqIds }, toId: { in: reqIds } },
        take: REIMPORT_MAX_ROWS + 1,
      })
    : [];
  if (links.length > REIMPORT_MAX_ROWS) throw bad('Çok fazla bağ var. Modülleri ayrı aktarın.', 413, 'TOO_MANY_ROWS');
  const linkIds = new Map();
  const bindings = await prisma.externalIdentity.findMany({
    where: { projectId: pid, system: SYSTEM, entityType: 'link', entityId: { in: links.map((l) => l.id) } },
    take: links.length + 1,
  });
  for (const binding of bindings) {
    if (linkIds.has(binding.entityId)) throw identityConflict();
    linkIds.set(binding.entityId, binding);
  }
  const relations = [];
  const groups = new Map();
  for (const l of links) {
    const idn = linkIds.get(l.id);
    const matches = (content.relations || []).filter(
      (x) => x.linkType === l.type && (!idn || lc(x.doors) === lc(idn.meta?.doorsType)),
    );
    if (matches.length > 1) throw identityConflict();
    const rule = matches[0];
    if (!rule && !idn)
      throw bad('Eşlenmemiş bağ tipi var. Profilin bağ eşlemelerini tamamlayın.', 400, 'INVALID_PROFILE');
    const upper = idn?.meta?.upper || rule?.upper || 'target';
    const [srcReq, tgtReq] = upper === 'target' ? [l.toId, l.fromId] : [l.fromId, l.toId];
    const s = objOfReq.get(srcReq);
    const t = objOfReq.get(tgtReq);
    const rel = {
      id: idn?.externalKey || `GITSIS-LINK-${l.id}`,
      source: s.obj,
      target: t.obj,
      typeName: idn?.meta?.doorsType || rule?.doors || l.type,
    };
    relations.push(rel);
    const gName = idn?.meta?.groupName || `${rel.typeName}`;
    const gId = idn?.meta?.groupId || `GITSIS-LM-${safeFileName(`${s.spec}-${t.spec}-${rel.typeName}`)}`;
    if (!groups.has(gId))
      groups.set(gId, { id: gId, name: gName, sourceSpecId: s.spec, targetSpecId: t.spec, relationIds: [] });
    if (groups.get(gId).sourceSpecId !== s.spec || groups.get(gId).targetSpecId !== t.spec) throw identityConflict();
    groups.get(gId).relationIds.push(rel.id);
  }
  const xml = buildDoorsReqif({
    title: `${profile.name} — GITSIS → DOORS`,
    attrs,
    specs,
    relations,
    groups: [...groups.values()],
  });
  if (Buffer.byteLength(xml) + images.reduce((n, f) => n + f.data.length, 0) > 32 * 1024 * 1024)
    throw bad('Çıktı 32 MB sınırını aşıyor. Modülleri ayrı aktarın.', 413, 'TOO_MANY_ROWS');
  await projectTx(pid, (tx) =>
    audit(tx, pid, {
      action: 'DOORS_EXPORT',
      entityType: 'project',
      entityId: profile.id,
      actor: actorOf(req),
      newValue: auditValue({
        profile: profile.key,
        modules: specs.length,
        objects: reqIds.length,
        relations: relations.length,
      }),
      message: `DOORS'a dışa aktarma (${profile.key}): ${reqIds.length} nesne, ${relations.length} bağ.`,
    }),
  );
  return { xml, images, objects: reqIds.length, relations: relations.length };
}

/** Bag kimlikleri: bag gorunur (etiket SQL'de) ve iki ucu da tip izniyle okunabilir olmali. */
async function readableLinkIds(pid, ids, perms) {
  if (!ids.length) return [];
  const links = await prisma.traceabilityLink.findMany({
    where: { projectId: pid, id: { in: ids } },
    select: { id: true, fromId: true, toId: true },
  });
  const ends = [...new Set(links.flatMap((l) => [l.fromId, l.toId]))];
  if (!ends.length) return [];
  const model = currentModel();
  const [reqs, tests] = await Promise.all([
    prisma.requirement.findMany({ where: { projectId: pid, id: { in: ends } }, select: { id: true, type: true } }),
    prisma.testCase.findMany({ where: { projectId: pid, id: { in: ends } }, select: { id: true, type: true } }),
  ]);
  const ok = new Set([
    ...reqs.filter((r) => permits(perms, 'read', model.componentKeyOf('requirement', r.type))).map((r) => r.id),
    ...tests.filter((t) => permits(perms, 'read', model.componentKeyOf('testcase', t.type))).map((t) => t.id),
  ]);
  return links.filter((l) => ok.has(l.fromId) && ok.has(l.toId)).map((l) => l.id);
}

// ---------------------------------------------------------------------------
//  Yonlendirici
// ---------------------------------------------------------------------------
const KEY_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function doorsRouter() {
  const r = express.Router({ mergeParams: true });
  r.get(
    '/doors/profiles',
    wrap(async (req, res) => {
      const rows = await prisma.doorsMappingProfile.findMany({
        where: { projectId: req.params.pid },
        orderBy: { key: 'asc' },
      });
      res.set('Cache-Control', 'no-store').json({ data: rows.map(profileView), builtinAttributes: BUILTIN_ATTRIBUTES });
    }),
  );
  const createProfile = async (req, pid, { key, name, content }, how) => {
    if (typeof key !== 'string' || !KEY_RE.test(key))
      throw bad('key küçük harf, rakam, - _ (en fazla 64) olmalı.', 400, 'INVALID_PROFILE');
    const nm = str(name, 'name', 200, { required: true });
    const normalized = normalizeProfileContent(content);
    await assertProfileDocuments(pid, normalized);
    const reason = reasonOf(req, 'Gerekçe');
    return projectTx(pid, async (tx) => {
      const p = await tx.doorsMappingProfile.create({
        data: { projectId: pid, key, name: nm, content: normalized, createdBy: actorOf(req) },
      });
      await audit(tx, pid, {
        action: 'DOORS_PROFILE_CREATE',
        entityType: 'project',
        entityId: p.id,
        actor: actorOf(req),
        reason,
        newValue: auditValue(normalized),
        message: `DOORS eşleme profili ${how}: ${key}.`,
      });
      return p;
    });
  };
  r.post(
    '/doors/profiles',
    wrap(async (req, res) => {
      await assertProfileManager(req);
      res.status(201).json(profileView(await createProfile(req, req.params.pid, req.body || {}, 'oluşturuldu')));
    }),
  );
  r.post(
    '/doors/profiles/import',
    wrap(async (req, res) => {
      await assertProfileManager(req);
      const b = req.body || {};
      const p = isObj(b.profile) ? b.profile : null;
      if (!p || p.format !== 'gitsis-doors-profile-v1')
        throw bad(
          "profile bir GITSIS DOORS profil JSON'u olmalı (format gitsis-doors-profile-v1).",
          400,
          'INVALID_PROFILE',
        );
      const created = await createProfile(
        req,
        req.params.pid,
        { key: b.key || p.key, name: b.name || p.name, content: p.content },
        'içe aktarıldı',
      );
      res.status(201).json(profileView(created));
    }),
  );
  r.get(
    '/doors/profiles/:id',
    wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store').json(profileView(await loadProfile(prisma, req.params.pid, req.params.id)));
    }),
  );
  r.get(
    '/doors/profiles/:id/json',
    wrap(async (req, res) => {
      const p = await loadProfile(prisma, req.params.pid, req.params.id);
      res
        .set('Content-Disposition', `attachment; filename="doors-profile-${safeFileName(p.key)}.json"`)
        .json({ format: 'gitsis-doors-profile-v1', key: p.key, name: p.name, content: p.content });
    }),
  );
  r.patch(
    '/doors/profiles/:id',
    wrap(async (req, res) => {
      await assertProfileManager(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const reason = reasonOf(req, 'Gerekçe');
      const cur = await loadProfile(prisma, pid, req.params.id);
      if (!Number.isInteger(b.version)) throw bad('version zorunlu.', 400, 'INVALID_FIELD');
      const data = {};
      if (b.name !== undefined) data.name = str(b.name, 'name', 200, { required: true });
      if (b.content !== undefined) {
        data.content = normalizeProfileContent(b.content);
        await assertProfileDocuments(pid, data.content);
      }
      if (b.isActive !== undefined) {
        if (typeof b.isActive !== 'boolean') throw bad('isActive true/false olmalı.', 400, 'INVALID_FIELD');
        data.isActive = b.isActive;
      }
      if (!Object.keys(data).length) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
      const out = await projectTx(pid, async (tx) => {
        const n = await tx.doorsMappingProfile.updateMany({
          where: { id: cur.id, version: b.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (n.count !== 1)
          throw Object.assign(bad('Profil değişti. Ekranı yenileyin.', 409, 'VERSION_CONFLICT'), {
            currentVersion: cur.version,
          });
        await audit(tx, pid, {
          action: 'DOORS_PROFILE_UPDATE',
          entityType: 'project',
          entityId: cur.id,
          actor: actorOf(req),
          reason,
          oldValue: auditValue({ name: cur.name, content: cur.content, isActive: cur.isActive }),
          newValue: auditValue(data),
          message: `DOORS eşleme profili güncellendi: ${cur.key}.`,
        });
        return tx.doorsMappingProfile.findUnique({ where: { id: cur.id } });
      });
      res.json(profileView(out));
    }),
  );
  r.delete(
    '/doors/profiles/:id',
    wrap(async (req, res) => {
      await assertProfileManager(req);
      const pid = req.params.pid;
      const reason = reasonOf(req, 'Gerekçe');
      const cur = await loadProfile(prisma, pid, req.params.id);
      await projectTx(pid, async (tx) => {
        // Kimlik eslemeleri SILINMEZ (sonraki ice alimlar yine eslesir); yalniz profil bagi kopar.
        await tx.$executeRaw`UPDATE "ExternalIdentity" SET "profileId" = NULL WHERE "profileId" = ${cur.id}`;
        await tx.doorsMappingProfile.delete({ where: { id: cur.id } });
        await audit(tx, pid, {
          action: 'DOORS_PROFILE_DELETE',
          entityType: 'project',
          entityId: cur.id,
          actor: actorOf(req),
          reason,
          message: `DOORS eşleme profili silindi: ${cur.key} (kimlik eşlemeleri korundu).`,
        });
      });
      res.json({ ok: true });
    }),
  );
  const activeProfile = async (req) => {
    const p = await loadProfile(prisma, req.params.pid, req.params.id);
    if (!p.isActive) throw bad('Profil pasif.', 409, 'PROFILE_INACTIVE');
    return p;
  };
  const publicRow = (row) => {
    const { fileRow, set: _set, ...rest } = row;
    return fileRow
      ? {
          ...rest,
          preview: {
            title: fileRow.title || '',
            description: plainText(fileRow.description || '', 500),
            absoluteNumber: fileRow.absNo || null,
          },
        }
      : rest;
  };
  r.post(
    '/doors/profiles/:id/preview',
    one,
    wrap(async (req, res) => {
      await assertProfileManager(req);
      const p = await activeProfile(req);
      const { a, src } = await analyseDoors(req, req.params.pid, p, req.file, req.body || {});
      res.set('Cache-Control', 'no-store').json({
        ...a,
        rows: a.rows.map(publicRow),
        itemType: src.itemType,
        documentId: src.documentId,
        doors: src.report,
      });
    }),
  );
  r.post(
    '/doors/profiles/:id/apply',
    one,
    wrap(async (req, res) => {
      await assertProfileManager(req);
      const p = await activeProfile(req);
      res.json(await applyDoors(req, req.params.pid, p, req.file, req.body || {}));
    }),
  );
  r.get(
    '/doors/profiles/:id/export',
    wrap(async (req, res) => {
      await assertProfileManager(req);
      const p = await loadProfile(prisma, req.params.pid, req.params.id);
      const format = req.query.format === 'reqifz' ? 'reqifz' : 'reqif';
      const out = await exportDoors(req, req.params.pid, p, req.query || {});
      const base = `doors-${safeFileName(p.key)}`;
      res.set('Cache-Control', 'no-store');
      if (format === 'reqifz') {
        res
          .set('Content-Type', 'application/zip')
          .set('Content-Disposition', `attachment; filename="${base}.reqifz"`)
          .send(createZip([{ name: `${base}.reqif`, data: out.xml }, ...out.images]));
      } else
        res
          .set('Content-Type', 'application/xml; charset=utf-8')
          .set('Content-Disposition', `attachment; filename="${base}.reqif"`)
          .send(out.xml);
    }),
  );
  r.get(
    '/doors/identities',
    wrap(async (req, res) => {
      const ids = String(req.query.entityIds || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 1000);
      const entityType = req.query.entityType === 'link' ? 'link' : 'requirement';
      const perms = await userPermissions(prisma, req);
      let visible;
      if (entityType === 'requirement') {
        const rows = await prisma.requirement.findMany({
          where: { projectId: req.params.pid, id: { in: ids } },
          select: { id: true, type: true },
        });
        visible = rows.filter((x) => permits(perms, 'read', componentKeyOf('requirement', x.type))).map((x) => x.id);
      } else visible = await readableLinkIds(req.params.pid, ids, perms);
      const rows = visible.length
        ? await prisma.externalIdentity.findMany({
            where: { projectId: req.params.pid, system: SYSTEM, entityType, entityId: { in: visible } },
          })
        : [];
      res.set('Cache-Control', 'no-store').json({
        data: rows.map((x) => ({
          entityId: x.entityId,
          module: x.sourceKey,
          absoluteNumber: x.externalKey,
          specObjectId: x.specObjectId,
          profileId: x.profileId,
          lastImportedAt: x.lastImportedAt,
        })),
      });
    }),
  );
  return r;
}
