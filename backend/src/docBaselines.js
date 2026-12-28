import { availableVersion, versionNumber } from './documentVersion.js';
// ============================================================================
//  docBaselines.js — 5a (IP-5.3 / IP-5.4): BELGE baseline'i, surum etiketi,
//  imza, fark, kirmizi cizgili cikti, eski surume donus ve belgeyi geri yukleme.
//  Sozlesme: denetim/yol-haritasi/11-belge-baseline-api-sozlesmesi.md
//
//  Depolama: mevcut ProjectSnapshot / SnapshotItem (scope = 'document',
//  documentId, documentIds) + ayni butunluk ozeti (baselines.computeItemsHash).
//  Baseline DONDURULMUSTUR (proje baseline'lariyla ayni kural). Etiket = icerigin
//  en yuksek gizlilik seviyesi; alinirken kullanicinin goremedigi icerik varsa
//  reddedilir (403 HIDDEN_CONTENT).
//
//  Yollar (/api/projects/:pid altinda):
//    GET    /baseline-signature-roles                         imza anlamlari
//    PUT    /baseline-signature-roles                         (proje lideri, gerekce)
//    GET    /spec-documents/:docId/baselines                  belge baseline listesi + son baseline + degisti mi
//    GET    /spec-documents/:docId/baselines/preflight        onerilen surum etiketi, uyarilar, politika
//    POST   /spec-documents/:docId/baselines                  baseline al (proje lideri)
//    GET    /spec-documents/:docId/baselines/diff             fark (sayfali JSON)
//    GET    /spec-documents/:docId/baselines/diff/export      kirmizi cizgili DOCX / HTML, degisiklik listesi XLSX
//    GET    /spec-documents/:docId/baselines/:baselineId      ayrinti (ana hat, imzalar)
//    GET    /spec-documents/:docId/baselines/:baselineId/items[/:entityId]
//    GET    /spec-documents/:docId/baselines/:baselineId/consistency   zincir uyumu
//    POST   /spec-documents/:docId/baselines/:baselineId/signatories   (proje lideri)
//    DELETE /spec-documents/:docId/baselines/:baselineId/signatories/:signatoryId (proje lideri, gerekce)
//    POST   /spec-documents/:docId/baselines/:baselineId/sign          imza (parola)
//    POST   /spec-documents/:docId/baselines/:baselineId/revert-preview | revert   (proje lideri)
//    GET    /spec-documents/:docId/baselines/:baselineId/restore-preview
//    POST   /spec-documents/:docId/baselines/:baselineId/restore      (proje lideri)
// ============================================================================
import express from 'express';
import { parallelPage, versionLines } from './parallelVersions.js';
import { Prisma } from '@prisma/client';
import { assertClearance, currentClearance, withAccessScope } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  isProjectLead,
  reasonOf,
  optString,
  DEFAULT_DOCUMENT_VERSION_LABEL,
} from './chainCommon.js';
import { userPermissions, permits } from './permissions.js';
import { assertDocumentExport } from './documentExportAccess.js';
import { componentKeyOf, REQUIREMENT_TYPE_KEY, TEST_TYPE_KEY } from './dataModel.js';
import { computeItemsHash, integrityOfItems } from './baselines.js';
import { assertOfficeRestoreAllowed, isNativeOffice, readOfficeArtifact } from './euroOfficeArtifact.js';
import {
  addOfficeNodes,
  describeOfficeChanges,
  nativeDocuments,
  officeDeadline,
  officeLines,
  officeNode,
  projectOfficeText,
} from './officeText.js';
import {
  captureDocumentItems,
  documentScope,
  stateFromItems,
  documentContentHash,
  diffStates,
  contentOf,
  contentHashOf,
  sameValue,
  DOC_CAPTURE_VERSION,
  nodeLabel,
} from './docBaselineCapture.js';
import { revertBodyFor, revertItemTx, contentDiff } from './itemVersions.js';
import { verifySignature } from './signature.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { notify } from './notifications.js';
import { notifyAppendixRevisionTx } from './documentAppendix.js';
import { projectMembers } from './reviewCommon.js';
import { assertEditableMany, liveLock } from './editLocks.js';
import { recomputeStatusesBulk } from './cascade.js';
import { softDeleteTx } from './softDelete.js';
import { localStamp } from './localTime.js';
import { isMeaningfulReason, normalizeReason } from './reason.js';
import { setVersionMeta } from './versionMeta.js';
import { writeRedline } from './redlineExport.js';
import { qdmsGuardsFor } from './qdmsGuard.js';
import { readableDocuments } from './documentHistory.js';
import { isDocumentManager } from './documentRounds.js';

const ldapSettings = createLdapSettingsService(prisma);
const LABEL_KIND = 'docVersionLabel';
const PAGE_MAX = 500;

// ---------------------------------------------------------------------------
//  Imza anlamlari (proje ayari; NULL = yerlesik varsayilan)
// ---------------------------------------------------------------------------
export const DEFAULT_SIGNATURE_ROLES = Object.freeze([
  { key: 'prepared', label: 'Hazırlayan', labelEn: 'Prepared by', required: true, fourEyes: false, order: 1 },
  { key: 'checked', label: 'Kontrol eden', labelEn: 'Checked by', required: true, fourEyes: false, order: 2 },
  { key: 'approved', label: 'Onaylayan', labelEn: 'Approved by', required: true, fourEyes: true, order: 3 },
]);
export const SIGNATURE_DECISIONS = ['approved', 'conditional', 'rejected', 'reviewed'];
const ROLE_KEY_RE = /^[a-z][a-z0-9_-]{1,31}$/;

export function signatureRolesOf(project) {
  const raw = project?.baselineSignatureRoles;
  const list = Array.isArray(raw) && raw.length ? raw : DEFAULT_SIGNATURE_ROLES;
  return [...list]
    .map((r, i) => ({
      key: r.key,
      label: r.label,
      labelEn: r.labelEn || r.label,
      required: r.required !== false,
      fourEyes: Boolean(r.fourEyes),
      order: Number.isInteger(r.order) ? r.order : i + 1,
    }))
    .sort((a, b) => a.order - b.order);
}

function normalizeRoles(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 10)
    throw bad('İmza rolleri (roles) 1 ile 10 öğe içeren bir liste olmalıdır.', 400, 'INVALID_FIELD');
  const seen = new Set();
  return input.map((r, i) => {
    const key = String(r?.key ?? '').trim();
    if (!ROLE_KEY_RE.test(key))
      throw bad(
        'İmza anlamı anahtarı 2 ile 32 karakter olmalı, yalnızca küçük harf, rakam veya tire içermelidir.',
        400,
        'INVALID_FIELD',
      );
    if (seen.has(key)) throw bad(`İmza anlamı anahtarı tekrarlanamaz: ${key}.`, 400, 'INVALID_FIELD');
    seen.add(key);
    const label = String(r?.label ?? '').trim();
    if (!label || label.length > 60)
      throw bad('Etiket (label) 1 ile 60 karakter arasında olmalıdır.', 400, 'INVALID_FIELD');
    const labelEn = r?.labelEn == null ? label : String(r.labelEn).trim().slice(0, 60) || label;
    for (const k of ['required', 'fourEyes'])
      if (r?.[k] !== undefined && typeof r[k] !== 'boolean')
        throw bad(`${k} değeri true veya false olmalıdır.`, 400, 'INVALID_FIELD');
    return { key, label, labelEn, required: r?.required !== false, fourEyes: Boolean(r?.fourEyes), order: i + 1 };
  });
}

// ---------------------------------------------------------------------------
//  Surum etiketi
// ---------------------------------------------------------------------------
function bumpLetters(s, base) {
  const chars = s.split('');
  let i = chars.length - 1;
  while (i >= 0) {
    if (chars[i] !== (base === 65 ? 'Z' : 'z')) {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join('');
    }
    chars[i] = String.fromCharCode(base);
    i--;
  }
  return String.fromCharCode(base) + chars.join('');
}

/** "A"->"B", "Z"->"AA", "1.0"->"1.1", "1.9"->"1.10", "v1"->"v2", "Rev A"->"Rev B", ""->"A". */
export function nextVersionLabel(label) {
  const s = String(label ?? '').trim();
  if (!s) return 'A';
  let m = /^(.*?)(\d+)$/.exec(s);
  if (m)
    return `${m[1]}${String(Number(m[2]) + 1).padStart(m[2].length > 1 && m[2].startsWith('0') ? m[2].length : 1, '0')}`;
  m = /^(.*?)([A-Z]+)$/.exec(s);
  if (m) return `${m[1]}${bumpLetters(m[2], 65)}`;
  m = /^(.*?)([a-z]+)$/.exec(s);
  if (m) return `${m[1]}${bumpLetters(m[2], 97)}`;
  return `${s}.1`;
}

export function suggestVersionLabel(current, used) {
  const cur = String(current ?? '').trim();
  let cand = cur && !used.has(cur) ? cur : nextVersionLabel(cur);
  for (let i = 0; i < 1000 && used.has(cand); i++) cand = nextVersionLabel(cand);
  return cand;
}

export async function usedVersionLabels(db, pid, docId) {
  const rows = await db.usedIdentifier.findMany({
    where: { projectId: pid, kind: LABEL_KIND, value: { startsWith: `${docId}|` } },
    select: { value: true },
  });
  return new Set(rows.map((r) => r.value.slice(docId.length + 1)));
}

/** Belge PATCH'inde: baseline'da kullanilmis bir etiket elle yeniden verilemez. */
export async function assertVersionLabelFree(db, pid, doc, label) {
  if (!label || label === doc.versionLabel) return;
  const used = await usedVersionLabels(db, pid, doc.id);
  if (used.has(label))
    throw bad(
      `“${label}” sürüm etiketi bu belgenin bir baseline’ında kullanıldığı için yeniden verilemez.`,
      409,
      'VERSION_LABEL_USED',
      {
        suggestedVersionLabel: suggestVersionLabel(doc.versionLabel, used),
      },
    );
}

// ---------------------------------------------------------------------------
//  Yardimcilar
// ---------------------------------------------------------------------------
async function loadDoc(pid, docId) {
  const d = await prisma.document.findFirst({ where: { id: String(docId), projectId: pid } });
  if (!d) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  return d;
}
function assertLead(req) {
  if (!isProjectLead(req)) throw bad('Bu işlemi yalnızca Proje Yürütücüsü yapabilir.', 403, 'PROJECT_LEAD_REQUIRED');
}
/** V4: Baseline alma ve imzaci atama — proje lideri ya da `manage_baselines` izni. */
async function canManageBaselines(req, db = prisma) {
  return isProjectLead(req) || permits(await userPermissions(db, req), 'manage_baselines');
}
export async function assertBaselineManager(req, db = prisma) {
  if (!(await canManageBaselines(req, db)))
    throw bad(
      'Bu işlemi yalnızca Proje Yürütücüsü ya da Baseline yönetme izni olan üye yapabilir.',
      403,
      'PROJECT_LEAD_REQUIRED',
    );
}
const docIdsOf = (s) => (Array.isArray(s.documentIds) ? s.documentIds : s.documentId ? [s.documentId] : []);

// Exact built-ins from 2.6.3. These keys are valid only in frozen documents.
// Never infer a grant from a prefix, a custom label or a snapshot's own metadata.
const historicalRequirements = new Map([
  ['User Requirement', 'req-user'],
  ['System Requirement', 'req-system'],
  ['Software Requirement', 'req-subsystem'],
  ['Hardware Requirement', 'req-subsystem'],
]);
const historicalTests = new Map([
  ['Acceptance Test', 'test-acceptance'],
  ['System Test', 'test-system'],
  ['Sub-system Test', 'test-subsystem'],
]);

// A document snapshot is read as a whole, including the frozen ends of external
// links. Return only keys checked for this snapshot, never a live model alias.
export async function assertDocumentSnapshotRead(req, pid, snapshotId) {
  const perms = await userPermissions(prisma, req);
  const denied = () => bad('Bu doküman sürümündeki tüm maddeler için okuma izni gerekiyor.', 403, 'PERMISSION_DENIED');
  const level = currentClearance() ?? 1;
  const kinds = await prisma.$queryRaw`
    WITH captured AS (
      SELECT DISTINCT s.id, s."clearanceLevel" AS ceiling,
        COALESCE(i.data->'clearanceLevel', to_jsonb(s."clearanceLevel")) AS marking,
        COALESCE(i.data->'outsideClearanceLevel', to_jsonb(s."clearanceLevel")) AS outside,
        CASE WHEN i."entityType" = 'externalLink' THEN i.data->>'outsideEntityType' ELSE i."entityType" END AS entity,
        CASE WHEN i."entityType" = 'externalLink' THEN i.data->>'outsideType' ELSE i.data->>'type' END AS type
      FROM "ProjectSnapshot" s JOIN "SnapshotItem" i ON i."snapshotId" = s.id
      WHERE s.id = ${snapshotId} AND s."projectId" = ${pid} AND s.scope = 'document'
        AND s."clearanceLevel" <= ${level} AND i."entityType" IN ('requirement', 'testcase', 'externalLink')
    )
    SELECT c.*, m.id AS "definitionId", m.data AS definition
    FROM captured c LEFT JOIN "SnapshotItem" m
      ON m."snapshotId" = c.id AND m."entityType" = 'itemType' AND m."entityId" = c.type`;
  const reqTypes = new Set();
  const testTypes = new Set();
  for (const { entity, type, definitionId, definition, marking, outside, ceiling } of kinds) {
    // 2.6.3 did not store a separate outside label. Never export a snapshot
    // whose own marking understates the classification of a captured item.
    if (![ceiling, marking, outside].every((n) => isValidClearanceLevel(n) && n <= ceiling)) throw denied();
    if (entity === 'glossary' && type === 'Glossary') continue;
    if (entity !== 'requirement' && entity !== 'testcase') throw denied();
    const requirement = entity === 'requirement';
    const currentType = requirement ? REQUIREMENT_TYPE_KEY : TEST_TYPE_KEY;
    const current = componentKeyOf(entity, currentType);
    const original =
      type === currentType ? current : (requirement ? historicalRequirements : historicalTests).get(type);
    if (
      !original ||
      current === 'unknown-item-type' ||
      !permits(perms, 'read', current) ||
      !permits(perms, 'read', original)
    )
      throw denied();
    if (
      definitionId != null &&
      (definition?.key !== type ||
        definition.kind !== (requirement ? 'requirement' : 'test') ||
        definition.permissionComponent !== original ||
        definition.isSystem !== true)
    )
      throw denied();
    (requirement ? reqTypes : testTypes).add(type);
  }
  return { reqTypes: [...reqTypes], testTypes: [...testTypes] };
}

async function loadBaseline(req, pid, docId, baselineId) {
  const s = await prisma.projectSnapshot.findFirst({
    where: { id: String(baselineId), projectId: pid, scope: 'document' },
  });
  if (!s || (s.documentId !== docId && !docIdsOf(s).includes(docId)))
    throw bad('Belge baseline’ı bulunamadı.', 404, 'BASELINE_NOT_FOUND');
  await assertDocumentSnapshotRead(req, pid, s.id);
  return s;
}
async function itemsOf(db, snapshotId) {
  return db.snapshotItem.findMany({ where: { snapshotId }, select: { entityType: true, entityId: true, data: true } });
}
async function userNames(ids) {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return new Map();
  return new Map(
    (await prisma.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } })).map((u) => [
      u.id,
      u.name,
    ]),
  );
}

/** Imza durumu: unsigned | pending | partial | signed | rejected. */
export function signatureSummary(roles, signatories, signatures) {
  const sigOf = new Map(signatures.map((s) => [`${s.meaning}|${s.signerId}`, s]));
  const required = roles.filter((r) => r.required).map((r) => r.key);
  const assigned = new Set(signatories.map((s) => s.meaning));
  const missing = roles.filter((r) => r.required && !assigned.has(r.key));
  const missingMeanings = missing.map((r) => r.key);
  const signed = signatories.filter((s) => sigOf.has(`${s.meaning}|${s.userId}`)).length;
  const rejected = signatures.filter((s) => s.decision === 'rejected').length;
  let status;
  if (rejected) status = 'rejected';
  else if (!signatories.length) status = 'unsigned';
  else if (signed === signatories.length && !missingMeanings.length) status = 'signed';
  else if (signed) status = 'partial';
  else status = 'pending';
  return {
    status,
    signed,
    pending: signatories.length - signed,
    total: signatories.length,
    rejected,
    required,
    missingMeanings,
    missingMeaningLabels: missing.map(({ key, label, labelEn }) => ({ key, label, labelEn })),
  };
}

/**
 * Süreçteki kişilerin adını okuyabileceği dokümanlar. Onaylayan ve yayımlayanın adı yalnız dokümanın
 * sahibine, süreç katılımcısına ve yönetici rollerine açılır. Dokümanın bütününü okuyamayan kimse ad
 * görmez (Geçmiş ekranıyla aynı koşul). Sorgu sayısı doküman sayısıyla artmaz.
 */
async function namedDocuments(req, docIds, db = prisma) {
  const ids = [...new Set(docIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const pid = req.params.pid;
  const level = currentClearance() ?? 1;
  const [docs, flows] = await Promise.all([
    db.document.findMany({ where: { id: { in: ids }, projectId: pid } }),
    db.qdmsProcess.findMany({
      where: { documentId: { in: ids } },
      select: {
        documentId: true,
        projectId: true,
        clearanceLevel: true,
        reviewerIds: true,
        controllerIds: true,
        approverId: true,
        publisherId: true,
      },
    }),
  ]);
  const flowOf = new Map(flows.map((flow) => [flow.documentId, flow]));
  const actor = actorOf(req);
  const own = docs.filter((doc) => {
    const flow = flowOf.get(doc.id);
    if (flow && (flow.projectId !== pid || flow.clearanceLevel > level)) return false;
    const participants = flow ? [...flow.reviewerIds, ...flow.controllerIds, flow.approverId, flow.publisherId] : [];
    return isDocumentManager(req, doc) || participants.includes(actor);
  });
  if (!own.length) return new Set();
  const access = req.projectAccess;
  const cfg = { projectId: pid, level, membershipId: access?.memberId || Boolean(access?.oversight) };
  return readableDocuments(db, own, cfg, await userPermissions(db, req));
}

function approverGate(req) {
  const seen = new Map();
  return (docId) => {
    if (!docId) return false;
    if (!seen.has(docId))
      seen.set(
        docId,
        namedDocuments(req, [docId]).then((named) => named.has(docId)),
      );
    return seen.get(docId);
  };
}

/** Sürümün onay kanıtı hangi alanda. Süreçten geçmeyen sürümde null. */
const proofKey = (meta) =>
  meta?.localApproval?.decision === 'approved' ? 'localApproval' : meta?.qdms ? 'qdms' : null;

/** Süreçteki kişiler, adlarını görme hakkı olmayana kimlikle de verilmez. */
function withoutPeople(rows) {
  return rows.map((r) => {
    const key = r.entityType === 'captureMeta' && ['localApproval', 'qdms'].find((k) => r.data?.[k]);
    if (!key) return r;
    const { approvedBy: _approver, approverId: _assigned, publisherId: _publisher, ...proof } = r.data[key];
    return { ...r, data: { ...r.data, [key]: proof } };
  });
}
async function withoutProcessPeople(rows, mayName) {
  const proof = rows.some((r) => r.entityType === 'captureMeta' && (r.data?.localApproval || r.data?.qdms));
  return !proof || (await mayName()) ? rows : withoutPeople(rows);
}

/**
 * Genel sürüm uçlarının (`/snapshots`) satırları. Süreçten geçen doküman sürümünü yayımlayan ve ham
 * onay kanıtındaki kişiler yalnız adları okuyabilene verilir. Proje kaydı olduğu gibi döner.
 */
export async function withoutVersionPeople(req, snapshots, db = prisma) {
  const versions = snapshots.filter((s) => s.documentId);
  if (!versions.length) return snapshots;
  const named = await namedDocuments(
    req,
    versions.map((s) => s.documentId),
    db,
  );
  const closed = versions.filter((s) => !named.has(s.documentId)).map((s) => s.id);
  if (!closed.length) return snapshots;
  const metas = await db.snapshotItem.findMany({
    where: { snapshotId: { in: closed }, entityType: 'captureMeta' },
    select: { snapshotId: true, data: true },
  });
  const processed = new Set(metas.filter((m) => proofKey(m.data)).map((m) => m.snapshotId));
  return snapshots.map((s) =>
    processed.has(s.id) ? { ...s, createdBy: null, ...(s.items && { items: withoutPeople(s.items) }) } : s,
  );
}

/** Yayımlanan sürümün onayı. `names` verilmezse kişi adları boş kalır. */
const approvalView = (approved, names) => ({
  by: names?.get(approved.approvedBy) ?? null,
  at: approved.approvedAt ?? null,
  publishedBy: names?.get(approved.publisherId) ?? null,
  revision: approved.revision ?? null,
});

/** Birçok sürümün onayı tek seferde: sürüm kimliği -> onay. Onay kanıtı olmayan sürüm yer almaz. */
export async function versionApprovals(req, versions) {
  const docOf = new Map(versions.filter((v) => v.documentId).map((v) => [v.id, v.documentId]));
  if (!docOf.size) return new Map();
  const metas = await prisma.snapshotItem.findMany({
    where: { snapshotId: { in: [...docOf.keys()] }, entityType: 'captureMeta' },
    select: { snapshotId: true, data: true },
  });
  const rows = metas.filter((m) => proofKey(m.data) === 'localApproval');
  const named = await namedDocuments(
    req,
    rows.map((m) => docOf.get(m.snapshotId)),
  );
  const open = rows.filter((m) => named.has(docOf.get(m.snapshotId)));
  const names = await userNames(
    open.flatMap(({ data: { localApproval } }) => [localApproval.approvedBy, localApproval.publisherId]),
  );
  return new Map(rows.map((m) => [m.snapshotId, approvalView(m.data.localApproval, open.includes(m) ? names : null)]));
}

const PROCESS_LOG = /^(?:QDMS_|DOCUMENT_REVIEW_|DOCUMENT_CHANGE_|DOCUMENT_APPROV|BASELINE_CREATE$)/;
const PROCESS_PEOPLE = new Set([
  'reviewerIds',
  'controllerIds',
  'approverId',
  'approverIds',
  'approvedBy',
  'publisherId',
  'userIds',
]);
const parsedJson = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/**
 * Değişiklik Geçmişi satırındaki ham değerler. Süreçte bekleyenlerin ve onay kanıtındaki kişilerin
 * kimliği aynı kurala bağlıdır. İşlemi yapan kişi satırda kalır.
 */
export async function withoutLoggedPeople(req, rows) {
  const subject = new Map();
  for (const r of rows) {
    if (!PROCESS_LOG.test(r.action) || !(r.oldValue || r.newValue)) continue;
    subject.set(r, r.entityType === 'snapshot' ? (parsedJson(r.newValue)?.documentId ?? null) : r.entityId);
  }
  if (!subject.size) return rows;
  const named = await namedDocuments(req, [...subject.values()]);
  const strip = (raw) => {
    if (typeof raw !== 'string' || !/^\s*[[{]/.test(raw)) return raw;
    const value = parsedJson(raw);
    return value && JSON.stringify(value, (key, inner) => (PROCESS_PEOPLE.has(key) ? undefined : inner));
  };
  return rows.map((r) =>
    subject.has(r) && !named.has(subject.get(r))
      ? { ...r, oldValue: strip(r.oldValue), newValue: strip(r.newValue) }
      : r,
  );
}

async function baselineView(s, { roles, items, names, withSignatures = true, mayName = null }) {
  const frozen = items ?? (await itemsOf(prisma, s.id));
  const integrity = integrityOfItems(frozen);
  // Onay kanıtı yayımla birlikte yazılır. Eski sürümde yoktur, o zaman onay bilgisi de dönmez.
  const meta = frozen.find((i) => i.entityType === 'captureMeta')?.data;
  const proof = proofKey(meta);
  const approved = proof === 'localApproval' ? meta.localApproval : null;
  const processed = Boolean(proof);
  const named = processed && Boolean(mayName && (await mayName(s.documentId)));
  // Süreçten geçen sürümü yayımlayan kaydeder, o ad da aynı kurala bağlıdır.
  const createdBy = processed && !named ? null : s.createdBy;
  const [signatories, signatures] = withSignatures
    ? await Promise.all([
        prisma.baselineSignatory.findMany({
          where: { snapshotId: s.id },
          orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
        }),
        prisma.baselineSignature.findMany({ where: { snapshotId: s.id }, orderBy: { signedAt: 'asc' } }),
      ])
    : [[], []];
  const nm =
    names ??
    (await userNames([
      createdBy,
      ...signatories.map((x) => x.userId),
      ...(named && approved ? [approved.approvedBy, approved.publisherId] : []),
    ]));
  const sigOf = new Map(signatures.map((x) => [`${x.meaning}|${x.signerId}`, x]));
  const sigView = (x) => ({
    id: x.id,
    meaning: x.meaning,
    meaningLabel: x.meaningLabel,
    decision: x.decision,
    comment: x.comment,
    signerId: x.signerId,
    signerName: x.signerName,
    method: x.method,
    signedAt: x.signedAt,
    integrityHash: x.integrityHash,
    contentHash: x.contentHash,
    documentVersionLabel: x.documentVersionLabel,
    valid: integrity.ok === true && x.integrityHash === integrity.hash,
  });
  return {
    id: s.id,
    name: s.name,
    label: s.label,
    versionLabel: s.documentVersionLabel,
    version: s.version,
    description: s.description,
    reason: s.reason,
    kind: s.kind,
    isBaseline: s.isBaseline,
    scope: s.scope,
    documentId: s.documentId,
    documentIds: docIdsOf(s),
    contentHash: s.contentHash,
    clearanceLevel: s.clearanceLevel,
    restoredFromId: s.restoredFromId,
    createdAt: s.createdAt,
    createdBy,
    createdByName: nm.get(createdBy) ?? null,
    integrity,
    approval: approved && approvalView(approved, named ? nm : null),
    signature: signatureSummary(roles, signatories, signatures),
    signatories: signatories.map((x) => ({
      id: x.id,
      meaning: x.meaning,
      meaningLabel: x.meaningLabel,
      userId: x.userId,
      userName: nm.get(x.userId) ?? null,
      required: x.required,
      signed: sigOf.has(`${x.meaning}|${x.userId}`),
      signature: sigOf.has(`${x.meaning}|${x.userId}`) ? sigView(sigOf.get(`${x.meaning}|${x.userId}`)) : null,
    })),
    signatures: signatures.map(sigView),
  };
}

async function projectRow(pid) {
  return prisma.project.findUnique({
    where: { id: pid },
    select: {
      id: true,
      name: true,
      requireFourEyes: true,
      baselineRequiresApproved: true,
      baselineSignatureRoles: true,
    },
  });
}

/** Son belge baseline'i (yalniz resmi baseline; guvenlik kopyasi degil). */
export async function lastDocumentBaseline(db, pid, docId) {
  return db.projectSnapshot.findFirst({
    where: { projectId: pid, scope: 'document', documentId: docId, isBaseline: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

/** Canli icerik ozeti (hafif okuma) ve "baseline'dan beri degisti mi". */
export async function documentBaselineStatus(req, pid, doc) {
  const last = await lastDocumentBaseline(prisma, pid, doc.id);
  if (!last) return { last: null, changedSinceBaseline: null };
  const meta = await prisma.snapshotItem.findFirst({
    where: { snapshotId: last.id, entityType: 'captureMeta' },
    select: { data: true },
  });
  const docs = await documentScope(prisma, pid, doc.id, Boolean(meta?.data?.includeDescendants));
  const cap = await captureDocumentItems(prisma, pid, docs, { light: true, perms: await userPermissions(prisma, req) });
  const hash = documentContentHash(stateFromItems(cap.items));
  const partial = cap.hidden.nodes + cap.hidden.links + cap.hidden.unreadable > 0;
  return {
    last: {
      id: last.id,
      name: last.name,
      versionLabel: last.documentVersionLabel,
      version: last.version,
      createdAt: last.createdAt,
      contentHash: last.contentHash,
    },
    changedSinceBaseline: partial ? true : hash !== last.contentHash,
    currentContentHash: hash,
    partial,
  };
}

// ---------------------------------------------------------------------------
//  Revizyon duzeni (V4, sahip karari 7): belge 1.0 ile baslar; Baseline o
//  surumu dondurur; Baseline'dan SONRAKI ilk icerik degisikliginde belge
//  kendiliginden bir sonraki surume (1.1) gecer.
//
//  Secilen yol: OKUMA ANINDA TURETME. Saklanan `Document.versionLabel` yalniz
//  Baseline alinirken (ya da kullanici elle degistirince) yazilir; gosterilen
//  surum, canli icerik ozeti son Baseline'in `contentHash` degerinden farkliysa
//  "bir sonraki kullanilmamis etiket"tir. Boylece hicbir yazma yoluna kanca
//  eklenmez, kacirilan bir yazma yolu yanlis surum uretemez ve degisiklik geri
//  alinirsa belge yeniden dondurulmus surumunu gosterir.
//
//  Ozet TAM kapsamda hesaplanir (withAccessScope(5), izin suzgeci yok): surum
//  belgenin kendi ust verisidir ve okuyana gore degismemelidir (Word kapaginda
//  herkes ayni surumu gorur). Disari yalniz etiket + durum cikar; gizli ogenin
//  kimligi, sayisi ya da icerigi cikmaz. Mevcut `lastBaseline` /
//  `changedSinceBaseline` alanlari okuyan kapsaminda kalir (degismedi).
// ---------------------------------------------------------------------------
export const DEFAULT_VERSION_LABEL = DEFAULT_DOCUMENT_VERSION_LABEL;

function revisionView(stored, last, changed, used) {
  const cur = String(stored ?? '');
  if (!last)
    return {
      versionLabel: versionNumber(cur),
      versionState: 'draft',
      lastBaselineLabel: null,
      storedVersionLabel: cur,
    };
  const lastLabel = last.documentVersionLabel ? versionNumber(last.documentVersionLabel) : null;
  const frozenLabel = used.has(cur);
  let versionLabel = versionNumber(cur);
  let versionState = 'draft';
  if (frozenLabel && changed) versionLabel = availableVersion(cur, used);
  else if (frozenLabel) versionState = 'baselined';
  return { versionLabel, versionState, lastBaselineLabel: lastLabel, storedVersionLabel: cur };
}

/**
 * Belgelerin gosterilen surumu: Map<docId, { versionLabel, versionState: 'draft' | 'baselined',
 * lastBaselineLabel, storedVersionLabel }>. Baseline'i olmayan belge icin ek okuma yok.
 * @param {string} pid
 * @param {object[]} docs Document satirlari
 * @param {{ db?: object, known?: Map<string, { lastId: string, changed: boolean }> }} [opts]
 *   known: cagiranin (tam goren okuyucu icin) zaten hesapladigi sonuc; ikinci yakalamayi onler.
 */
export async function documentRevisions(pid, docs, opts = {}) {
  const db = opts.db || prisma;
  const out = new Map();
  if (!docs.length) return out;
  return withAccessScope(5, async () => {
    const snaps = await db.projectSnapshot.findMany({
      where: { projectId: pid, scope: 'document', isBaseline: true, documentId: { in: docs.map((d) => d.id) } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, documentId: true, documentVersionLabel: true, contentHash: true },
    });
    const processes = snaps.length
      ? await qdmsGuardsFor(
          db,
          docs.map((d) => d.id),
        )
      : new Map();
    const lastOf = new Map();
    for (const s of snaps) if (!lastOf.has(s.documentId)) lastOf.set(s.documentId, s);
    for (const doc of docs) {
      const last = lastOf.get(doc.id);
      if (!last) {
        out.set(doc.id, revisionView(doc.versionLabel, null, false, new Set()));
        continue;
      }
      const used = await usedVersionLabels(db, pid, doc.id);
      if (last.documentVersionLabel) used.add(last.documentVersionLabel);
      let changed = false;
      // Etiket henuz dondurulmamissa (elle ilerletilmis) icerik ozeti sonucu degistirmez.
      if (processes.get(doc.id)?.stage !== 'published' && used.has(String(doc.versionLabel ?? ''))) {
        const known = opts.known?.get(doc.id);
        if (known && known.lastId === last.id) changed = Boolean(known.changed);
        else {
          const meta = await db.snapshotItem.findFirst({
            where: { snapshotId: last.id, entityType: 'captureMeta' },
            select: { data: true },
          });
          const scope = await documentScope(db, pid, doc.id, Boolean(meta?.data?.includeDescendants));
          const cap = await captureDocumentItems(db, pid, scope, { light: true });
          changed = documentContentHash(stateFromItems(cap.items)) !== last.contentHash;
        }
      }
      out.set(doc.id, revisionView(doc.versionLabel, last, changed, used));
    }
    return out;
  });
}

/** Okuyanin hesapladigi `documentBaselineStatus` sonucunu (tam goruyorsa) yeniden kullanarak belgenin surumu. */
export async function documentRevisionFromStatus(pid, doc, status) {
  const known =
    status?.last && status.partial === false
      ? new Map([[doc.id, { lastId: status.last.id, changed: status.changedSinceBaseline === true }]])
      : undefined;
  return documentRevision(pid, doc, { known });
}

/** Tek belge icin `documentRevisions`. */
export async function documentRevision(pid, doc, opts = {}) {
  return (await documentRevisions(pid, [doc], opts)).get(doc.id);
}

/** Belge satirina gosterilen surumu uygular (cikti yollari: kapak, bilgi sayfasi). */
export async function withEffectiveVersion(pid, doc) {
  const rev = await documentRevision(pid, doc);
  return rev ? { ...doc, versionLabel: rev.versionLabel, versionState: rev.versionState } : doc;
}

const blockingFindingsScope = (pid, ids) => Prisma.sql`
  FROM "ReviewFinding" f
  JOIN "ReviewCampaign" c ON c.id = f."campaignId" AND c."projectId" = f."projectId"
  WHERE f."projectId" = ${pid} AND f."entityId" = ANY(${ids}) AND c.status <> 'cancelled'
    AND f.severity IN ('blocking', 'major') AND f.status NOT IN ('closed', 'withdrawn')`;

async function openFindingsFor(db, pid, ids, enforce) {
  if (!ids.length) return [];
  const scope = blockingFindingsScope(pid, ids);
  const level = currentClearance() ?? 5;
  const rows = await db.$queryRaw`
    WITH findings AS (
      SELECT f.id, f.seq, f."entityType", f."entityId", f.severity, f.status, f."campaignId",
        GREATEST(f."clearanceLevel", c."clearanceLevel") AS level ${scope}
    )
    SELECT id, seq, "entityType", "entityId", severity, status, "campaignId" FROM findings WHERE level <= ${level}
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, NULL, NULL, NULL
    WHERE ${enforce} AND EXISTS (SELECT 1 FROM findings WHERE level > ${level})`;
  if (rows.some((row) => row.id === null))
    throw bad('Baseline ön koşulları sağlanmıyor (proje politikası).', 409, 'BASELINE_PRECONDITIONS');
  return rows;
}

/** Baseline on kosullari: rapor edilir; proje politikasi aciksa ilk ikisi ENGELLER. */
export async function baselineWarnings(db, pid, st, blocking, _opts = {}) {
  const items = [...st.items.values()];
  const warnings = [];
  const unapproved = items.filter((i) => i.data.approvalStatus !== 'Approved');
  if (unapproved.length)
    warnings.push({
      code: 'UNAPPROVED_ITEMS',
      blocking,
      count: unapproved.length,
      items: unapproved.slice(0, 200).map((i) => ({
        entityType: i.entityType,
        entityId: i.id,
        code: i.data.text_id,
        approvalStatus: i.data.approvalStatus,
      })),
    });
  const ids = [...items.map((i) => i.id), ...st.nodes.keys()];
  // Tur 3 (18): gozden gecirme bulgulari artik baseline'i engellemez (onay belge turuyla); yalniz bilgi.
  const open = await openFindingsFor(db, pid, ids, false);
  if (open.length)
    warnings.push({
      code: 'OPEN_BLOCKING_FINDINGS',
      blocking: false,
      count: open.length,
      findings: open.slice(0, 200).map((f) => ({
        findingId: f.id,
        code: `BLG-${f.seq}`,
        entityType: f.entityType,
        entityId: f.entityId,
        severity: f.severity,
        status: f.status,
        campaignId: f.campaignId,
      })),
    });
  const suspect = [...st.links.values()].filter((l) => l.isSuspect);
  if (suspect.length)
    warnings.push({
      code: 'SUSPECT_LINKS',
      blocking: false,
      count: suspect.length,
      links: suspect
        .slice(0, 200)
        .map((l) => ({ linkId: l.id, type: l.type, fromCode: l.fromTextId, toCode: l.toTextId })),
    });
  // Asama 6: saklanmis ve GUNCEL (surumu tutan) kalite cozumlemesindeki acik
  // engelleyici / onemli bulgular (yalniz uyari; cozumleme yapilmamissa bos).
  const q = await qualityWarningFor(db, pid, items);
  if (q) warnings.push(q);
  return warnings;
}

async function qualityWarningFor(db, pid, items) {
  if (!items.length) return null;
  const ids = items.map((i) => i.id);
  const results = await db.qualityResult.findMany({
    where: { projectId: pid, entityId: { in: ids } },
    select: { entityId: true, itemVersion: true },
  });
  const versionOf = new Map(items.map((i) => [i.id, i.data.version ?? 1]));
  const fresh = new Set(results.filter((r) => versionOf.get(r.entityId) === r.itemVersion).map((r) => r.entityId));
  if (!fresh.size) return null;
  const [findings, waivers] = await Promise.all([
    db.qualityFinding.findMany({
      where: { projectId: pid, entityId: { in: [...fresh] }, severity: { in: ['blocking', 'major'] } },
      select: { entityType: true, entityId: true, ruleId: true, severity: true, spanKey: true, excerpt: true },
    }),
    db.qualityWaiver.findMany({
      where: { projectId: pid, entityId: { in: [...fresh] } },
      select: { entityId: true, spanKey: true },
    }),
  ]);
  const waived = new Set(waivers.map((w) => `${w.entityId}:${w.spanKey}`));
  const open = findings.filter((f) => !waived.has(`${f.entityId}:${f.spanKey}`));
  if (!open.length) return null;
  const codeOf = new Map(items.map((i) => [i.id, i.data.text_id]));
  return {
    code: 'QUALITY_FINDINGS',
    blocking: false,
    count: open.length,
    findings: open.slice(0, 200).map((f) => ({
      entityType: f.entityType,
      entityId: f.entityId,
      code: codeOf.get(f.entityId),
      ruleId: f.ruleId,
      severity: f.severity,
      excerpt: f.excerpt,
    })),
  };
}

async function allocateDocVersion(tx, pid, docId) {
  const scope = `baseline-version:doc:${docId}`;
  const [counter, agg] = await Promise.all([
    tx.idCounter.findUnique({ where: { projectId_scope: { projectId: pid, scope } } }),
    tx.projectSnapshot.aggregate({
      where: { projectId: pid, documentId: docId, isBaseline: true },
      _max: { version: true },
    }),
  ]);
  const next = Math.max(counter?.value ?? 0, agg._max.version || 0) + 1;
  await tx.idCounter.upsert({
    where: { projectId_scope: { projectId: pid, scope } },
    create: { projectId: pid, scope, value: next },
    update: { value: next },
  });
  return next;
}

/**
 * Belge baseline'ini (ya da guvenlik kopyasini) cagiranin transaction'inda yazar.
 * @returns {Promise<{ snap, st, warnings, cap }>}
 */
async function writeDocumentBaseline(tx, req, pid, docs, ctx) {
  const cap =
    ctx.capture ??
    (await captureDocumentItems(tx, pid, docs, {
      perms: await userPermissions(prisma, req),
      versionLabel: ctx.versionLabel,
    }));
  const hiddenTotal = cap.hidden.nodes + cap.hidden.links + cap.hidden.unreadable;
  if (hiddenTotal > 0)
    throw bad('Belgede erişemediğiniz içerik olduğu için baseline alınamıyor.', 403, 'HIDDEN_CONTENT', {
      hidden: cap.hidden,
    });
  const st = stateFromItems(cap.items);
  // A local approval stores only the immutable reference. Verify it before publishing the snapshot.
  for (const frozen of st.documents.values())
    if (isNativeOffice(frozen)) await readOfficeArtifact(tx, pid, frozen, req.query?.lang);
  const contentHash = documentContentHash(st);
  const warnings =
    ctx.kind === 'baseline' ? await baselineWarnings(tx, pid, st, Boolean(ctx.blocking), { enforce: true }) : [];
  // Doğrulanmış harici belge kararı sadece eski madde onayı şartını karşılar.
  if (ctx.qdms?.decision === 'approved' || ctx.localApproval?.decision === 'approved') {
    const oldApproval = warnings.find((w) => w.code === 'UNAPPROVED_ITEMS');
    if (oldApproval) oldApproval.blocking = false;
  }
  if (ctx.blocking && warnings.some((w) => w.blocking))
    throw bad('Baseline ön koşulları sağlanmıyor (proje politikası).', 409, 'BASELINE_PRECONDITIONS', { warnings });
  const root = docs[0];
  const isBaseline = ctx.kind === 'baseline';
  let snap;
  try {
    snap = await tx.projectSnapshot.create({
      data: {
        projectId: pid,
        name: ctx.name,
        label: isBaseline ? ctx.versionLabel || null : null,
        description: ctx.description || '',
        isBaseline,
        kind: ctx.kind,
        reason: ctx.reason,
        restoredFromId: ctx.restoredFromId ?? null,
        scope: 'document',
        modules: undefined,
        moduleKey: null,
        version: isBaseline ? await allocateDocVersion(tx, pid, root.id) : null,
        clearanceLevel: cap.clearance,
        documentId: root.id,
        documentIds: docs.map((d) => d.id),
        documentVersionLabel: isBaseline ? ctx.versionLabel || null : root.versionLabel || null,
        contentHash,
        createdBy: actorOf(req),
      },
    });
  } catch (e) {
    if (e?.code === 'P2002')
      throw bad('Bu adla bir anlık görüntü zaten var. Farklı bir ad girin.', 409, 'DUPLICATE_NAME');
    throw e;
  }
  const types = [...new Set(cap.items.map((i) => i.entityType))];
  const items = cap.items.map((i) => ({ snapshotId: snap.id, ...i }));
  items.push({
    snapshotId: snap.id,
    entityType: 'captureMeta',
    entityId: snap.id,
    data: {
      version: DOC_CAPTURE_VERSION,
      scope: 'document',
      documentId: root.id,
      documentIds: docs.map((d) => d.id),
      includeDescendants: Boolean(ctx.includeDescendants),
      versionLabel: snap.documentVersionLabel,
      contentHash,
      ...(ctx.qdms ? { qdms: ctx.qdms } : {}),
      ...(ctx.localApproval ? { localApproval: ctx.localApproval } : {}),
      warnings,
      types,
    },
  });
  items.push({
    snapshotId: snap.id,
    entityType: 'integrity',
    entityId: snap.id,
    data: { algorithm: 'sha256', hash: computeItemsHash(items) },
  });
  for (let i = 0; i < items.length; i += 1000) await tx.snapshotItem.createMany({ data: items.slice(i, i + 1000) });
  return { snap, st, warnings, cap };
}

async function hasManagedDocument(db, docs) {
  const guards = await qdmsGuardsFor(
    db,
    docs.map((d) => d.id),
  );
  return guards.size > 0 || docs.some((d) => d.ownerId);
}

// Her iki resmi yolda da etiket, içerik, bütünlük ve denetim tek işlemde yazılır.
export async function persistDocumentBaseline(tx, req, pid, docs, ctx) {
  const { versionLabel: label, reason, qdms } = ctx;
  const doc = docs[0];
  const { snap, warnings, cap } = await writeDocumentBaseline(tx, req, pid, docs, { ...ctx, kind: 'baseline' });
  await tx.usedIdentifier.createMany({
    data: [{ projectId: pid, kind: LABEL_KIND, value: `${doc.id}|${label}` }],
    skipDuplicates: true,
  });
  if (doc.versionLabel !== label) {
    const revised = await tx.document.update({ where: { id: doc.id }, data: { versionLabel: label } });
    await notifyAppendixRevisionTx(tx, pid, actorOf(req), doc, revised);
    await audit(tx, pid, {
      action: 'DOCUMENT_UPDATE',
      entityType: 'spec-document',
      entityId: doc.id,
      textId: doc.code,
      actor: actorOf(req),
      field: 'versionLabel',
      oldValue: doc.versionLabel,
      newValue: label,
      message: `Belge sürüm etiketi baseline ile ilerledi: ${doc.versionLabel || '-'} -> ${label} (${doc.code}).`,
    });
  }
  await audit(tx, pid, {
    action: 'BASELINE_CREATE',
    entityType: 'snapshot',
    entityId: snap.id,
    textId: `${snap.name} (${label})`,
    actor: actorOf(req),
    ...(qdms ? { clearanceLevel: cap.clearance } : {}),
    reason,
    newValue: auditValue({
      documentId: doc.id,
      documentIds: docs.map((d) => d.id),
      versionLabel: label,
      contentHash: snap.contentHash,
      ...(qdms ? { qdms } : {}),
      ...(ctx.localApproval ? { localApproval: ctx.localApproval } : {}),
      warnings: warnings.map((w) => ({ code: w.code, count: w.count })),
    }),
    message:
      `Belge baseline’ı alındı: ${doc.code} ${label} “${snap.name}” (sürüm ${snap.version}, ` +
      `${cap.nodeIds.length} düğüm, ${cap.itemIds.length} madde).` +
      (warnings.length ? ` Uyarılar: ${warnings.map((w) => `${w.code}=${w.count}`).join(', ')}.` : ''),
  });
  return { snap, warnings };
}

async function validateSignatories(pid, roles, list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 50)
    throw bad('İmzacı listesi (signatories) en fazla 50 öğe içermelidir.', 400, 'INVALID_FIELD');
  const byKey = new Map(roles.map((r) => [r.key, r]));
  const out = [];
  const seen = new Set();
  const members = await projectMembers(prisma, pid, [...new Set(list.map((x) => String(x?.userId ?? '')))]);
  for (const x of list) {
    const role = byKey.get(String(x?.meaning ?? ''));
    if (!role) throw bad(`Bilinmeyen imza anlamı: ${x?.meaning}.`, 400, 'INVALID_MEANING');
    const userId = String(x?.userId ?? '');
    const m = members.get(userId);
    if (!m) throw bad('İmzacı projenin aktif üyesi olmalıdır.', 400, 'SIGNATORY_NOT_ELIGIBLE', { userId });
    const key = `${role.key}|${userId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ role, userId, member: m });
  }
  return out;
}

async function addSignatoriesTx(tx, req, pid, snap, list, roles) {
  const created = [];
  for (const { role, userId } of list) {
    const exists = await tx.baselineSignatory.findFirst({ where: { snapshotId: snap.id, meaning: role.key, userId } });
    if (exists) continue;
    created.push(
      await tx.baselineSignatory.create({
        data: {
          projectId: pid,
          snapshotId: snap.id,
          meaning: role.key,
          meaningLabel: role.label,
          userId,
          required: role.required,
          sortIndex: roles.findIndex((r) => r.key === role.key),
          invitedBy: actorOf(req),
        },
      }),
    );
  }
  if (created.length) {
    const actor = await prisma.user.findUnique({ where: { id: actorOf(req) }, select: { name: true } });
    for (const s of created)
      await notify(tx, {
        projectId: pid,
        type: 'baseline_signature_requested',
        recipients: [s.userId],
        actorId: actorOf(req),
        actorName: actor?.name ?? null,
        clearanceLevel: snap.clearanceLevel,
        title: `Baseline imzanız istendi: ${snap.name} (${s.meaningLabel})`,
        body: snap.reason || '',
        mailLine: `"${snap.documentVersionLabel || snap.name}" baseline'ı için ${s.meaningLabel} imzanız istendi.`,
        target: { page: 'document', projectId: pid, documentId: snap.documentId, baselineId: snap.id },
        allowSelf: true,
      });
    await audit(tx, pid, {
      action: 'BASELINE_SIGNATORY_ADD',
      entityType: 'snapshot',
      entityId: snap.id,
      textId: snap.name,
      actor: actorOf(req),
      newValue: auditValue(created.map((s) => ({ meaning: s.meaning, userId: s.userId }))),
      message: `Baseline imzacıları eklendi (${created.length}): “${snap.name}”.`,
    });
  }
  return created;
}

function baselineNameAndReason(b) {
  const name = optString(b.name, 'name', 200);
  if (!name) throw bad('Baseline adı zorunludur.', 400, 'INVALID_FIELD');
  const reason = normalizeReason(b.reason);
  if (!isMeaningfulReason(reason))
    throw bad('Baseline gerekçesi zorunludur (en az 3 harf veya rakam).', 400, 'REASON_REQUIRED');
  if (reason.length > 2000) throw bad('Gerekçe en fazla 2000 karakter olabilir.', 400, 'INVALID_FIELD');
  const description = optString(b.description, 'description', 5000) || '';
  return { name, reason, description };
}

function resolveLabel(b, doc, used, effectiveLabel) {
  const given =
    b.versionLabel === undefined || b.versionLabel === null ? '' : optString(b.versionLabel, 'versionLabel', 40);
  let label;
  if (given) label = given;
  else if (b.bumpVersion === true) label = suggestVersionLabel(nextVersionLabel(doc.versionLabel || ''), used);
  // V4: etiket verilmezse belgenin GOSTERILEN surumu alinir (icerik son Baseline'dan
  // beri degistiyse bir sonraki etiket; degismediyse saklanan etiket -> kullanildiysa 409).
  else label = effectiveLabel || doc.versionLabel || suggestVersionLabel('', used);
  if (used.has(label))
    throw bad(`“${label}” sürüm etiketi bu belgede zaten kullanıldı.`, 409, 'VERSION_LABEL_USED', {
      suggestedVersionLabel: suggestVersionLabel(doc.versionLabel, used),
    });
  return label;
}

// ---------------------------------------------------------------------------
//  Fark kaynaklari
// ---------------------------------------------------------------------------
async function sideOf(req, pid, doc, ref, otherSnapshot) {
  if (ref === 'live') {
    let ids = [doc.id];
    let includeDescendants = false;
    if (otherSnapshot) {
      ids = docIdsOf(otherSnapshot);
      const meta = await prisma.snapshotItem.findFirst({
        where: { snapshotId: otherSnapshot.id, entityType: 'captureMeta' },
        select: { data: true },
      });
      includeDescendants = Boolean(meta?.data?.includeDescendants);
    }
    let docs = await documentScope(prisma, pid, doc.id, includeDescendants);
    if (!includeDescendants && ids.length > 1) {
      const extra = await prisma.document.findMany({ where: { projectId: pid, id: { in: ids } } });
      const have = new Set(docs.map((d) => d.id));
      docs = [...docs, ...extra.filter((d) => !have.has(d.id))];
    }
    const cap = await captureDocumentItems(prisma, pid, docs, { perms: await userPermissions(prisma, req) });
    const st = stateFromItems(cap.items);
    return {
      meta: {
        ref: 'live',
        live: true,
        baselineId: null,
        name: null,
        versionLabel: doc.versionLabel,
        createdAt: null,
        contentHash: documentContentHash(st),
        partial: cap.hidden.nodes + cap.hidden.links + cap.hidden.unreadable > 0,
      },
      st,
      snapshot: null,
    };
  }
  const s = await loadBaseline(req, pid, doc.id, ref);
  const st = stateFromItems(await itemsOf(prisma, s.id));
  return {
    meta: {
      ref: s.id,
      live: false,
      baselineId: s.id,
      name: s.name,
      versionLabel: s.documentVersionLabel,
      version: s.version,
      kind: s.kind,
      createdAt: s.createdAt,
      contentHash: s.contentHash,
    },
    st,
    snapshot: s,
  };
}

export async function documentDiff(req, pid, doc, fromRef, toRef) {
  let from = String(fromRef || '').trim();
  const to = String(toRef || 'live').trim();
  if (!from) {
    const last = await lastDocumentBaseline(prisma, pid, doc.id);
    if (!last) throw bad('Karşılaştırılacak baseline yok.', 400, 'NO_BASELINE');
    from = last.id;
  }
  if (from === 'live' && to === 'live')
    throw bad('Karşılaştırmanın en az bir tarafı baseline olmalıdır.', 400, 'INVALID_DIFF');
  const fromSnap = from === 'live' ? null : await loadBaseline(req, pid, doc.id, from);
  const toSnap = to === 'live' ? null : await loadBaseline(req, pid, doc.id, to);
  const A = await sideOf(req, pid, doc, from, toSnap);
  const B = await sideOf(req, pid, doc, to, fromSnap);
  // The content hashes of both sides are already taken. Only the comparison reads the file text.
  const office = await projectOfficeText(prisma, pid, A.st, B.st, {
    lang: req.query?.lang,
    perms: await userPermissions(prisma, req),
  });
  const { changes, summary } = diffStates(A.st, B.st);
  describeOfficeChanges(changes, office);
  return { from: A, to: B, changes, summary, officeContent: office.get(doc.id) ?? null };
}

// ---------------------------------------------------------------------------
//  Eski surume donus (secili maddeler) ve belgeyi geri yukleme
// ---------------------------------------------------------------------------
async function liveRows(db, pid, ids) {
  const [reqs, tests, nodes] = await Promise.all([
    db.requirement.findMany({ where: { projectId: pid, id: { in: ids } } }),
    db.testCase.findMany({ where: { projectId: pid, id: { in: ids } } }),
    db.documentNode.findMany({ where: { projectId: pid, id: { in: ids } } }),
  ]);
  const map = new Map();
  for (const r of reqs) map.set(r.id, { kind: 'requirement', row: r });
  for (const t of tests) map.set(t.id, { kind: 'testcase', row: t });
  for (const n of nodes) map.set(n.id, { kind: 'documentNode', row: n });
  return map;
}

async function assertRestorableSource(db, pid, st, lang) {
  assertOfficeRestoreAllowed(st.documents.values(), lang);
  const current = await db.document.findMany({
    where: {
      projectId: pid,
      id: { in: [...st.documents.keys()] },
      OR: [{ euroOfficeHash: { not: null } }, { euroOfficeFormat: { not: null } }],
    },
    select: { euroOfficeHash: true, euroOfficeFormat: true },
  });
  assertOfficeRestoreAllowed(current, lang);
}

/**
 * Secili (ya da farkli olan tum) maddelerin baseline icerigine donus plani.
 * @returns {{ willChange, cannotRevert, unchanged }}
 */
async function planRevert(req, pid, st, entityIds) {
  await assertRestorableSource(prisma, pid, st, req.query?.lang);
  const perms = await userPermissions(prisma, req);
  const userId = req.auth.userId;
  const targets = [];
  for (const it of st.items.values()) targets.push({ kind: it.entityType, id: it.id, data: it.data });
  for (const n of st.nodes.values())
    if (!n.requirementId && !n.testCaseId) targets.push({ kind: 'documentNode', id: n.id, data: n });
  const wanted = Array.isArray(entityIds) && entityIds.length ? new Set(entityIds.map(String)) : null;
  const list = wanted ? targets.filter((t) => wanted.has(t.id)) : targets;
  const plan = { willChange: [], cannotRevert: [], unchanged: [] };
  if (wanted) {
    const known = new Set(targets.map((t) => t.id));
    for (const id of wanted) if (!known.has(id)) plan.cannotRevert.push({ entityId: id, reason: 'NOT_IN_BASELINE' });
  }
  const live = await liveRows(
    prisma,
    pid,
    list.map((t) => t.id),
  );
  for (const t of list) {
    const ref = {
      entityType: t.kind,
      entityId: t.id,
      code: t.kind === 'documentNode' ? nodeLabel(t.data, st) : t.data.text_id,
      baselineVersion: t.data.version ?? null,
    };
    const cur = live.get(t.id);
    if (!cur || cur.kind !== t.kind) {
      let reason = 'MISSING';
      if (t.kind !== 'documentNode') {
        const model = t.kind === 'requirement' ? prisma.requirement : prisma.testCase;
        const trashed = await model.findFirst({
          where: { id: t.id, projectId: pid, deletedAt: { not: null } },
          select: { id: true },
        });
        if (trashed) reason = 'IN_TRASH';
      }
      plan.cannotRevert.push({ ...ref, reason });
      continue;
    }
    const row = cur.row;
    ref.currentVersion = row.version;
    if (sameValue(contentOf(t.kind, t.data), contentOf(t.kind, row))) {
      plan.unchanged.push(ref);
      continue;
    }
    if (row.locked) {
      plan.cannotRevert.push({ ...ref, reason: 'APPROVAL_LOCKED' });
      continue;
    }
    const canWrite =
      t.kind === 'documentNode'
        ? permits(perms, 'manage_documents')
        : permits(perms, 'write', componentKeyOf(t.kind, row.type));
    if (!canWrite) {
      plan.cannotRevert.push({ ...ref, reason: 'PERMISSION_DENIED' });
      continue;
    }
    const lock = await liveLock(prisma, t.kind, t.id);
    if (lock && lock.userId !== userId) {
      plan.cannotRevert.push({
        ...ref,
        reason: 'ITEM_LOCKED',
        holder: { userId: lock.userId, expiresAt: lock.expiresAt },
      });
      continue;
    }
    const { body, notReverted } = await revertBodyFor(prisma, pid, t.kind, t.data, row);
    if (!Object.keys(body).length) {
      plan.cannotRevert.push({ ...ref, reason: notReverted[0]?.reason || 'NOTHING_REVERTIBLE', notReverted });
      continue;
    }
    const d = contentDiff(t.kind, row, t.data);
    plan.willChange.push({ ...ref, fields: d.fields, attributes: d.attributes, notReverted, data: t.data });
  }
  return plan;
}

const stripData = (list) => list.map(({ data: _d, ...rest }) => rest);

async function applyRevertTx(tx, req, pid, snap, willChange, reason) {
  const results = [];
  const posts = new Map();
  for (const w of willChange) {
    const cur =
      w.entityType === 'requirement'
        ? await tx.requirement.findFirst({ where: { id: w.entityId, projectId: pid } })
        : w.entityType === 'testcase'
          ? await tx.testCase.findFirst({ where: { id: w.entityId, projectId: pid } })
          : await tx.documentNode.findFirst({ where: { id: w.entityId, projectId: pid } });
    if (!cur) throw bad('Madde başka bir işlemde silindi. Ön izlemeyi yenileyin.', 409, 'PLAN_STALE');
    const r = await revertItemTx(tx, req, pid, w.entityType, cur, w.data, {
      reason: `Baseline'a donus (${snap.documentVersionLabel || snap.name}): ${reason}`,
      revertedFromVersion: Number.isInteger(w.baselineVersion) ? w.baselineVersion : null,
      documentId: cur.documentId,
    });
    if (r.changed) {
      results.push({ entityType: w.entityType, entityId: w.entityId, code: w.code, version: r.result.row.version });
      if (!posts.has(w.entityType)) posts.set(w.entityType, r.result.post);
    }
  }
  return { results, posts: [...posts.values()] };
}

/** Belgeyi geri yukleme plani: madde icerigi + ana hat. */
async function planRestore(req, pid, doc, snap, st, { trashNewItems }) {
  const items = await planRevert(req, pid, st, null);
  const perms = await userPermissions(prisma, req);
  const nodeIds = [...st.nodes.keys()];
  const itemIds = [...st.items.keys()];
  // A placement can have moved to a more classified document since capture.
  // Do not mistake a filtered placement for a missing node and try to recreate it.
  const [placement] = await prisma.$queryRaw`
    SELECT MAX(n."clearanceLevel") AS level FROM "DocumentNode" n WHERE n."projectId" = ${pid}
      AND (n.id = ANY(${nodeIds}::text[]) OR n."requirementId" = ANY(${itemIds}::text[])
        OR n."testCaseId" = ANY(${itemIds}::text[]))`;
  assertClearance(placement.level);
  const [liveNodes, placed] = await Promise.all([
    prisma.documentNode.findMany({ where: { projectId: pid, id: { in: nodeIds } } }),
    itemIds.length
      ? prisma.documentNode.findMany({
          where: { projectId: pid, OR: [{ requirementId: { in: itemIds } }, { testCaseId: { in: itemIds } }] },
        })
      : [],
  ]);
  const liveById = new Map(liveNodes.map((n) => [n.id, n]));
  const placedByItem = new Map(placed.map((n) => [n.requirementId || n.testCaseId, n]));
  const outline = { move: [], recreate: [], cannotRestore: [], newSinceBaseline: [], trash: [] };
  const restorable = new Map(); // baseline node -> placement ID after restore
  for (const nb of [...st.nodes.values()].sort((a, b) => a.order - b.order)) {
    const ref = {
      nodeId: nb.id,
      nodeKind: nb.kind,
      label: nodeLabel(nb, st),
      section: nb.number || nb.sectionNumber || '',
    };
    if (nb.parentNodeId && !restorable.has(nb.parentNodeId)) {
      outline.cannotRestore.push({ ...ref, reason: 'PARENT_MISSING' });
      continue;
    }
    const parentNodeId = restorable.get(nb.parentNodeId) ?? null;
    const itemId = nb.requirementId || nb.testCaseId;
    let live = liveById.get(nb.id);
    if (!live && itemId && placedByItem.has(itemId)) live = placedByItem.get(itemId);
    if (live) {
      restorable.set(nb.id, live.id);
      const same =
        live.documentId === nb.documentId &&
        (live.parentNodeId ?? null) === parentNodeId &&
        live.sortKey === nb.sortKey;
      if (!same)
        outline.move.push({
          ...ref,
          liveNodeId: live.id,
          fromDocumentId: live.documentId,
          toDocumentId: nb.documentId,
          toParentNodeId: parentNodeId,
          sortKey: nb.sortKey,
        });
      continue;
    }
    if (itemId) {
      const model = nb.requirementId ? prisma.requirement : prisma.testCase;
      const alive = await model.findFirst({ where: { id: itemId, projectId: pid }, select: { id: true } });
      if (!alive) {
        const trashed = await model.findFirst({
          where: { id: itemId, projectId: pid, deletedAt: { not: null } },
          select: { id: true },
        });
        outline.cannotRestore.push({ ...ref, reason: trashed ? 'ITEM_IN_TRASH' : 'ITEM_MISSING' });
        continue;
      }
    }
    restorable.set(nb.id, nb.id);
    outline.recreate.push({ ...ref, data: { ...nb, parentNodeId } });
  }
  // Baseline'dan sonra eklenen dugumler (kapsamdaki belgelerde)
  const docIds = docIdsOf(snap);
  const current = await prisma.documentNode.findMany({
    where: { projectId: pid, documentId: { in: docIds } },
    include: {
      requirement: { select: { id: true, text_id: true, title: true, type: true, locked: true } },
      testCase: { select: { id: true, text_id: true, title: true, type: true, locked: true } },
    },
  });
  for (const n of current) {
    const itemId = n.requirementId || n.testCaseId;
    if (st.nodes.has(n.id) || (itemId && st.items.has(itemId))) continue;
    const item = n.requirement || n.testCase;
    const ref = {
      nodeId: n.id,
      nodeKind: n.kind,
      entityType: n.requirementId ? 'requirement' : n.testCaseId ? 'testcase' : 'documentNode',
      entityId: itemId || n.id,
      label: item ? `${item.text_id}${item.title ? ` — ${item.title}` : ''}` : n.heading || n.clauseNo || '',
    };
    outline.newSinceBaseline.push(ref);
    if (!trashNewItems || !item) continue;
    const entityType = n.requirementId ? 'requirement' : 'testcase';
    let reason = null;
    if (item.locked) reason = 'APPROVAL_LOCKED';
    else if (!permits(perms, 'delete', componentKeyOf(entityType, item.type))) reason = 'PERMISSION_DENIED';
    else if (entityType === 'requirement') {
      const kids = await prisma.requirement.count({ where: { projectId: pid, parentId: item.id } });
      if (kids) reason = 'HAS_CHILDREN';
    }
    // Baskasinin duzenleme kilidindeki madde cop kutusuna tasinmaz (normal silme yolu gibi).
    let holder = null;
    if (!reason) {
      const lock = await liveLock(prisma, entityType, item.id);
      if (lock && lock.userId !== req.auth.userId) {
        reason = 'ITEM_LOCKED';
        holder = { userId: lock.userId, expiresAt: lock.expiresAt };
      }
    }
    if (reason) outline.cannotRestore.push({ ...ref, reason, action: 'trash', ...(holder ? { holder } : {}) });
    else outline.trash.push({ ...ref, entityType });
  }
  // Yeniden olusturulacak metin/baslik dugumleri madde planinda "eksik" gorunmesin.
  const recreated = new Set(outline.recreate.map((c) => c.nodeId));
  items.cannotRevert = items.cannotRevert.filter(
    (c) => !(c.entityType === 'documentNode' && recreated.has(c.entityId)),
  );
  const blocked = await blockCompletedDocuments(prisma, pid, outline, items, req.query?.lang);
  // Geri yuklenmeyenler (bilgi): baglar, uyum kayitlari, belge ust verisi.
  const liveSide = await sideOf(req, pid, doc, 'live', snap);
  const { changes } = diffStates(st, liveSide.st);
  const notRestored = {
    links: changes.filter((c) => c.kind === 'link').length,
    compliance: changes.filter((c) => c.kind === 'compliance').length,
    documents: changes.filter((c) => c.kind === 'document').length,
  };
  return { items, outline, notRestored, blocked };
}

/**
 * K2-4: anlati kilitli (onayli) belgede baslik / metin / madde dugumune dokunan adimlar (tasima,
 * yeniden olusturma, icerik donusu) uygulanmaz: planda `cannotRestore` / `cannotRevert` satiri
 * (reason DOCUMENT_APPROVED) olur ve geri yukleme 409 ile reddedilir (guvenlik kopyasindan once).
 * @returns {Promise<null | { code: 'DOCUMENT_APPROVED', documentIds: string[] }>}
 */
async function blockCompletedDocuments(db, pid, outline, items, lang) {
  const edits = [...items.willChange, ...outline.trash];
  const ids = edits.map((w) => w.entityId);
  const editRows = ids.length
    ? await db.$queryRaw`SELECT id, "requirementId", "testCaseId", "clearanceLevel", "documentId" FROM "DocumentNode"
        WHERE "projectId" = ${pid} AND (id = ANY(${ids}::text[]) OR "requirementId" = ANY(${ids}::text[])
          OR "testCaseId" = ANY(${ids}::text[]))`
    : [];
  const editDoc = new Map();
  for (const n of editRows) {
    assertClearance(n.clearanceLevel);
    editDoc.set(n.id, n.documentId);
    editDoc.set(n.requirementId || n.testCaseId || n.id, n.documentId);
  }
  const docsOf = new Map();
  for (const m of outline.move) docsOf.set(m, [m.fromDocumentId, m.toDocumentId]);
  for (const c of outline.recreate) docsOf.set(c, [c.data.documentId]);
  for (const w of edits) if (editDoc.has(w.entityId)) docsOf.set(w, [editDoc.get(w.entityId)]);
  const touched = [...new Set([...docsOf.values()].flat().filter(Boolean))];
  if (!touched.length) return null;
  const docs =
    await db.$queryRaw`SELECT id, status, "approvalCompletedAt", "clearanceLevel", "euroOfficeHash", "euroOfficeFormat"
    FROM "Document"
    WHERE "projectId" = ${pid} AND id = ANY(${touched}::text[])`;
  for (const d of docs) assertClearance(d.clearanceLevel);
  assertOfficeRestoreAllowed(docs, lang);
  if (docs.length !== touched.length) throw bad('Belge değişti. Ön izlemeyi yenileyin.', 409, 'PLAN_STALE');
  const locked = new Set(docs.filter((d) => d.status === 'approved' || d.approvalCompletedAt).map((d) => d.id));
  if (!locked.size) return null;
  const hit = (entry) => (docsOf.get(entry) || []).some((id) => locked.has(id));
  const reason = 'DOCUMENT_APPROVED';
  const toBlocked = ({ nodeId, nodeKind, label, section }) => ({ nodeId, nodeKind, label, section, reason });
  outline.cannotRestore.push(
    ...outline.move.filter(hit).map(toBlocked),
    ...outline.recreate.filter(hit).map(toBlocked),
    ...outline.trash.filter(hit).map((t) => ({ ...toBlocked(t), action: 'trash' })),
  );
  outline.move = outline.move.filter((m) => !hit(m));
  outline.recreate = outline.recreate.filter((c) => !hit(c));
  outline.trash = outline.trash.filter((t) => !hit(t));
  items.cannotRevert.push(...items.willChange.filter(hit).map(({ data: _d, ...rest }) => ({ ...rest, reason })));
  items.willChange = items.willChange.filter((w) => !hit(w));
  return { code: 'DOCUMENT_APPROVED', documentIds: [...locked] };
}

function planView(plan) {
  return {
    items: {
      willChange: stripData(plan.items.willChange),
      cannotRevert: plan.items.cannotRevert,
      unchanged: plan.items.unchanged,
    },
    outline: {
      move: plan.outline.move,
      recreate: plan.outline.recreate.map(({ data: _d, ...r }) => r),
      cannotRestore: plan.outline.cannotRestore,
      newSinceBaseline: plan.outline.newSinceBaseline,
      trash: plan.outline.trash,
    },
    notRestored: plan.notRestored,
    // K2-4: onayli belgede anlatiya dokunan plan uygulanamaz (null = engel yok).
    restoreBlocked: plan.blocked ?? null,
    totals: {
      itemsChanged: plan.items.willChange.length,
      itemsBlocked: plan.items.cannotRevert.length,
      nodesMoved: plan.outline.move.length,
      nodesRecreated: plan.outline.recreate.length,
      nodesBlocked: plan.outline.cannotRestore.length,
      newSinceBaseline: plan.outline.newSinceBaseline.length,
      itemsTrashed: plan.outline.trash.length,
    },
  };
}

async function maxItemVersion(tx, itemId) {
  const agg = await tx.itemVersion.aggregate({ where: { itemKind: 'documentNode', itemId }, _max: { version: true } });
  return agg._max.version || 0;
}

// ---------------------------------------------------------------------------
//  Zincir uyumu (adim 6)
// ---------------------------------------------------------------------------
export async function chainConsistency(pid, snap, st) {
  const ext = [...st.links.values()].filter((l) => l.external && l.outsideDocumentId);
  const byDoc = new Map();
  for (const l of ext) {
    if (!byDoc.has(l.outsideDocumentId)) byDoc.set(l.outsideDocumentId, { code: l.outsideDocumentCode, links: [] });
    byDoc.get(l.outsideDocumentId).links.push(l);
  }
  const out = [];
  for (const [docId, g] of byDoc) {
    const doc = await prisma.document.findFirst({
      where: { id: docId, projectId: pid },
      select: { id: true, code: true, title: true },
    });
    const baselines = await prisma.projectSnapshot.findMany({
      where: { projectId: pid, scope: 'document', documentId: docId, isBaseline: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, documentVersionLabel: true, version: true, createdAt: true },
    });
    const outsideIds = [...new Set(g.links.map((l) => l.outsideId))];
    const rows = baselines.length
      ? await prisma.snapshotItem.findMany({
          where: {
            snapshotId: { in: baselines.map((b) => b.id) },
            entityId: { in: outsideIds },
            entityType: { in: ['requirement', 'testcase'] },
          },
          select: { snapshotId: true, entityId: true, entityType: true, data: true },
        })
      : [];
    const bySnap = new Map();
    for (const r of rows) {
      if (!bySnap.has(r.snapshotId)) bySnap.set(r.snapshotId, new Map());
      bySnap.get(r.snapshotId).set(r.entityId, r);
    }
    const expected = new Map(g.links.map((l) => [l.outsideId, l]));
    const views = baselines.map((b) => {
      const m = bySnap.get(b.id) || new Map();
      let matched = 0;
      let mismatched = 0;
      let missing = 0;
      for (const [id, l] of expected) {
        const it = m.get(id);
        if (!it) missing++;
        else if (it.data.version === l.outsideVersion || contentHashOf(it.entityType, it.data) === l.outsideContentHash)
          matched++;
        else mismatched++;
      }
      return {
        baselineId: b.id,
        name: b.name,
        versionLabel: b.documentVersionLabel,
        version: b.version,
        createdAt: b.createdAt,
        matched,
        mismatched,
        missing,
        consistent: mismatched === 0 && missing === 0 && matched > 0,
      };
    });
    // Canli karsi uc: baseline alindiktan sonra degisti mi?
    const liveRowsList = [
      ...(await prisma.requirement.findMany({ where: { projectId: pid, id: { in: outsideIds } } })).map((r) => [
        'requirement',
        r,
      ]),
      ...(await prisma.testCase.findMany({ where: { projectId: pid, id: { in: outsideIds } } })).map((r) => [
        'testcase',
        r,
      ]),
    ];
    let liveChanged = 0;
    let liveMissing = outsideIds.length - liveRowsList.length;
    for (const [kind, r] of liveRowsList) {
      const l = expected.get(r.id);
      if (r.version !== l.outsideVersion && contentHashOf(kind, r) !== l.outsideContentHash) liveChanged++;
    }
    const consistentWith = views.filter((v) => v.consistent);
    out.push({
      documentId: docId,
      code: doc?.code ?? g.code,
      title: doc?.title ?? null,
      direction: [...new Set(g.links.map((l) => l.direction))],
      linkCount: g.links.length,
      items: outsideIds.length,
      baselines: views,
      consistentWith: consistentWith.map((v) => v.baselineId),
      latestConsistent: consistentWith.length ? consistentWith[consistentWith.length - 1] : null,
      live: { changed: liveChanged, missing: liveMissing, consistent: liveChanged === 0 && liveMissing === 0 },
      links: g.links.slice(0, 500).map((l) => ({
        linkId: l.id,
        type: l.type,
        direction: l.direction,
        insideId: l.insideId,
        outsideId: l.outsideId,
        outsideCode: l.outsideTextId,
        outsideTitle: l.outsideTitle,
        outsideVersion: l.outsideVersion,
        outsideContentHash: l.outsideContentHash,
      })),
    });
  }
  const unplaced = [...st.links.values()].filter((l) => l.external && !l.outsideDocumentId).length;
  return { baselineId: snap.id, documents: out, unplacedExternalLinks: unplaced };
}

// ---------------------------------------------------------------------------
//  Router
// ---------------------------------------------------------------------------
export function docBaselineRouter() {
  const r = express.Router({ mergeParams: true });

  // ---- Imza anlamlari -------------------------------------------------------
  r.get(
    '/baseline-signature-roles',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const project = await projectRow(req.params.pid);
      res.json({
        roles: signatureRolesOf(project),
        isDefault: !Array.isArray(project?.baselineSignatureRoles),
        decisions: SIGNATURE_DECISIONS,
      });
    }),
  );
  r.put(
    '/baseline-signature-roles',
    wrap(async (req, res) => {
      assertLead(req);
      const pid = req.params.pid;
      const reason = reasonOf(req, 'İmza anlamlarını değiştirme gerekçesi');
      const reset = req.body?.reset === true;
      const roles = reset ? null : normalizeRoles(req.body?.roles);
      const before = signatureRolesOf(await projectRow(pid));
      await projectTx(pid, async (tx) => {
        await tx.project.update({ where: { id: pid }, data: { baselineSignatureRoles: roles ?? undefined } });
        if (reset) await tx.$executeRaw`UPDATE "Project" SET "baselineSignatureRoles" = NULL WHERE id = ${pid}`;
        await audit(tx, pid, {
          action: 'BASELINE_SIGNATURE_ROLES_UPDATE',
          entityType: 'project',
          entityId: pid,
          actor: actorOf(req),
          reason,
          oldValue: auditValue(before),
          newValue: auditValue(roles ?? DEFAULT_SIGNATURE_ROLES),
          message: 'Baseline imza anlamları güncellendi.',
        });
      });
      const project = await projectRow(pid);
      res.json({ roles: signatureRolesOf(project), isDefault: !Array.isArray(project?.baselineSignatureRoles) });
    }),
  );

  // ---- Liste / on kontrol / olustur -------------------------------------------
  r.get(
    '/spec-documents/:docId/baselines',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const doc = await loadDoc(pid, req.params.docId);
      const kinds = String(req.query.includeSafety ?? '') === '1' ? ['baseline', 'safety'] : ['baseline'];
      const rows = await prisma.projectSnapshot.findMany({
        where: {
          projectId: pid,
          scope: 'document',
          kind: { in: kinds },
          OR: [{ documentId: doc.id }, { documentIds: { array_contains: [doc.id] } }],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 200,
      });
      const project = await projectRow(pid);
      const roles = signatureRolesOf(project);
      const data = [];
      const mayName = approverGate(req);
      for (const s of rows) data.push(await baselineView(s, { roles, mayName }));
      const status = await documentBaselineStatus(req, pid, doc);
      const rev = await documentRevisionFromStatus(pid, doc, status);
      res.json({
        documentId: doc.id,
        code: doc.code,
        currentVersionLabel: rev.versionLabel,
        versionState: rev.versionState,
        lastBaselineLabel: rev.lastBaselineLabel,
        storedVersionLabel: rev.storedVersionLabel,
        lastBaseline: status.last,
        changedSinceBaseline: status.changedSinceBaseline,
        data,
      });
    }),
  );

  r.get(
    '/spec-documents/:docId/baselines/preflight',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const doc = await loadDoc(pid, req.params.docId);
      const includeDescendants = String(req.query.includeDescendants ?? '') === 'true';
      const docs = await documentScope(prisma, pid, doc.id, includeDescendants);
      const project = await projectRow(pid);
      const cap = await captureDocumentItems(prisma, pid, docs, { perms: await userPermissions(prisma, req) });
      const st = stateFromItems(cap.items);
      const used = await usedVersionLabels(prisma, pid, doc.id);
      const status = await documentBaselineStatus(req, pid, doc);
      const rev = await documentRevisionFromStatus(pid, doc, status);
      res.json({
        documentId: doc.id,
        code: doc.code,
        currentVersionLabel: rev.versionLabel,
        versionState: rev.versionState,
        lastBaselineLabel: rev.lastBaselineLabel,
        storedVersionLabel: rev.storedVersionLabel,
        suggestedVersionLabel: suggestVersionLabel(doc.versionLabel, used),
        // V4: "bir sonraki" oneri gosterilen surumden turetilir (1.1 taslakken 1.2).
        nextVersionLabel: suggestVersionLabel(nextVersionLabel(rev.versionLabel || ''), used),
        usedVersionLabels: [...used],
        policy: {
          baselineRequiresApproved: Boolean(project?.baselineRequiresApproved),
          requireFourEyes: Boolean(project?.requireFourEyes),
        },
        warnings: await baselineWarnings(prisma, pid, st, Boolean(project?.baselineRequiresApproved)),
        hidden: cap.hidden,
        canCreate:
          (await canManageBaselines(req)) &&
          cap.hidden.nodes + cap.hidden.links + cap.hidden.unreadable === 0 &&
          !(await hasManagedDocument(prisma, docs)),
        documents: docs.map((d) => ({ id: d.id, code: d.code, title: d.title, versionLabel: d.versionLabel })),
        counts: {
          nodes: st.nodes.size,
          requirements: [...st.items.values()].filter((i) => i.entityType === 'requirement').length,
          tests: [...st.items.values()].filter((i) => i.entityType === 'testcase').length,
          links: [...st.links.values()].filter((l) => !l.external).length,
          externalLinks: [...st.links.values()].filter((l) => l.external).length,
          compliance: st.compliance.size,
          reviewRecords: st.reviewRecords.length,
        },
        lastBaseline: status.last,
        changedSinceBaseline: status.changedSinceBaseline,
        signatureRoles: signatureRolesOf(project),
      });
    }),
  );

  r.post(
    '/spec-documents/:docId/baselines',
    wrap(async (req, res) => {
      await assertBaselineManager(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const { name, reason, description } = baselineNameAndReason(b);
      if (b.includeDescendants !== undefined && typeof b.includeDescendants !== 'boolean')
        throw bad('includeDescendants değeri true veya false olmalıdır.', 400, 'INVALID_FIELD');
      if (b.bumpVersion !== undefined && typeof b.bumpVersion !== 'boolean')
        throw bad('bumpVersion değeri true veya false olmalıdır.', 400, 'INVALID_FIELD');
      const doc = await loadDoc(pid, req.params.docId);
      const project = await projectRow(pid);
      const roles = signatureRolesOf(project);
      const signatories = await validateSignatories(pid, roles, b.signatories);
      const out = await projectTx(pid, async (tx) => {
        const fresh = await tx.document.findFirst({ where: { id: doc.id, projectId: pid } });
        if (!fresh) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
        const docs = await documentScope(tx, pid, doc.id, b.includeDescendants === true);
        if (await hasManagedDocument(tx, docs))
          throw bad(
            'Doküman sürümünü yalnızca konfigürasyon sorumlusu onaydan sonra kütüphaneye aktarabilir.',
            409,
            'QDMS_MANAGED',
          );
        const used = await usedVersionLabels(tx, pid, doc.id);
        const implicit =
          (b.versionLabel === undefined || b.versionLabel === null || b.versionLabel === '') &&
          b.bumpVersion !== true &&
          used.has(String(fresh.versionLabel ?? ''));
        const rev = implicit ? await documentRevision(pid, fresh, { db: tx }) : null;
        const label = resolveLabel(b, fresh, used, rev?.versionLabel);
        const { snap, warnings } = await persistDocumentBaseline(tx, req, pid, docs, {
          name,
          reason,
          description,
          versionLabel: label,
          includeDescendants: b.includeDescendants === true,
          blocking: Boolean(project?.baselineRequiresApproved),
        });
        await addSignatoriesTx(tx, req, pid, snap, signatories, roles);
        return { snap, warnings };
      });
      const view = await baselineView(out.snap, { roles, mayName: approverGate(req) });
      res.status(201).json({ ...view, warnings: out.warnings });
    }),
  );

  // ---- Fark ve kirmizi cizgili cikti -----------------------------------------
  r.get(
    '/spec-documents/:docId/baselines/diff',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const doc = await loadDoc(pid, req.params.docId);
      const d = await documentDiff(req, pid, doc, req.query.from, req.query.to);
      const kind = req.query.kind ? String(req.query.kind) : null;
      if (kind && !['node', 'item', 'link', 'compliance', 'document'].includes(kind))
        throw bad('kind değeri node, item, link, compliance veya document olmalıdır.', 400, 'INVALID_FIELD');
      const list = kind ? d.changes.filter((c) => c.kind === kind) : d.changes;
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), PAGE_MAX);
      const page = list.slice(offset, offset + limit);
      const sides = [d.from.st, d.to.st];
      const lines = req.query.parallel === '1' ? sides.map((st) => versionLines(st, doc.id)) : null;
      // Two empty pages would read as two empty versions of a Word file.
      const readable =
        lines && (lines.some((l) => l.length) || !sides.some((st) => isNativeOffice(st.documents.get(doc.id))));
      res.json({
        documentId: doc.id,
        from: d.from.meta,
        to: d.to.meta,
        identical: d.changes.length === 0,
        ...(d.officeContent && { officeContent: d.officeContent }),
        ...(readable && { parallel: parallelPage(...lines, d.changes, req.query) }),
        summary: d.summary,
        total: list.length,
        offset,
        limit,
        nextOffset: offset + page.length < list.length ? offset + page.length : null,
        changes: page,
      });
    }),
  );

  r.get(
    '/spec-documents/:docId/baselines/diff/export',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const format = String(req.query.format || 'docx');
      if (!['docx', 'html', 'xlsx'].includes(format))
        throw bad('Çıktı biçimi (format) docx, html veya xlsx olmalıdır.', 400, 'INVALID_FORMAT');
      const lang = String(req.query?.lang || 'tr') === 'en' ? 'en' : 'tr';
      const doc = await loadDoc(pid, req.params.docId);
      await assertDocumentExport(prisma, req, doc.id);
      const d = await documentDiff(req, pid, doc, req.query.from, req.query.to);
      const project = await projectRow(pid);
      let marking = 1;
      for (const side of [d.from, d.to]) {
        if ([...side.st.documents.values()].some(isNativeOffice))
          throw bad(
            lang === 'en'
              ? 'Download the original files to compare these two versions.'
              : 'Bu iki sürümü karşılaştırmak için özgün dosyalarını indirin.',
            409,
            'EURO_OFFICE_DIFF_UNSUPPORTED',
          );
        for (const n of side.st.nodes.values()) marking = Math.max(marking, n.clearanceLevel || 1);
        for (const i of side.st.items.values()) marking = Math.max(marking, i.data.clearanceLevel || 1);
        for (const x of side.st.documents.values()) marking = Math.max(marking, x.clearanceLevel || 1);
        if (side.snapshot) marking = Math.max(marking, side.snapshot.clearanceLevel || 1);
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Classification-Level', String(marking));
      // Denetim satiri akistan ONCE yazilir: istemci dosyayi aldiginda kayit hazirdir.
      await audit(prisma, pid, {
        action: 'EXPORT',
        entityType: 'spec-document',
        entityId: doc.id,
        textId: doc.code,
        actor: actorOf(req),
        field: `redline-${format}`,
        newValue: auditValue({ from: d.from.meta.ref, to: d.to.meta.ref, changes: d.changes.length, marking }),
        message: `Belge farkı dışa aktarıldı (${format}): ${doc.code} ${d.from.meta.versionLabel || d.from.meta.ref} -> ${d.to.meta.live ? 'güncel' : d.to.meta.versionLabel || d.to.meta.ref} (${d.changes.length} değişiklik).`,
      });
      await writeRedline(res, {
        format,
        lang,
        project,
        doc,
        diff: d,
        marking,
        download: String(req.query.download ?? '') === '1',
      });
      if (!res.writableEnded) res.end();
    }),
  );

  // ---- Ayrinti ---------------------------------------------------------------
  r.get(
    '/spec-documents/:docId/baselines/:baselineId',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const s = await loadBaseline(req, pid, req.params.docId, req.params.baselineId);
      const items = await itemsOf(prisma, s.id);
      const st = stateFromItems(items);
      const project = await projectRow(pid);
      const view = await baselineView(s, { roles: signatureRolesOf(project), items, mayName: approverGate(req) });
      const capturedNodes = st.nodes.size;
      const office = [];
      const deadline = officeDeadline();
      // The signature window needs no file text.
      for (const d of req.query?.text === '0' ? [] : nativeDocuments(st)) {
        const { status, lines } = await officeLines(prisma, pid, d, req.query?.lang, deadline);
        office.push(status);
        addOfficeNodes(
          st,
          d,
          lines.map((line, i) => officeNode(d, i, line)),
        );
      }
      const outline = [...st.nodes.values()]
        .sort((a, b) => a.order - b.order)
        .map((n) => {
          const it = st.items.get(n.requirementId || n.testCaseId);
          return {
            id: n.id,
            documentId: n.documentId,
            parentNodeId: n.parentNodeId,
            kind: n.kind,
            order: n.order,
            depth: n.depth,
            number: n.number,
            sectionNumber: n.sectionNumber,
            heading: n.heading,
            body: n.kind === 'heading' ? null : n.body,
            clauseNo: n.clauseNo,
            version: n.version,
            entityType: it?.entityType ?? null,
            entityId: it?.id ?? null,
            code: it?.data.text_id ?? null,
            title: it?.data.title ?? null,
            itemVersion: it?.data.version ?? null,
            approvalStatus: it?.data.approvalStatus ?? null,
            plannedVerificationMethod: it?.data.plannedVerificationMethod ?? null,
          };
        });
      res.json({
        ...view,
        documents: [...st.documents.values()].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
        outline,
        ...(office.length && {
          officeContent: ['unavailable', 'spreadsheet'].find((status) => office.includes(status)) ?? 'text',
        }),
        counts: {
          nodes: capturedNodes,
          requirements: [...st.items.values()].filter((i) => i.entityType === 'requirement').length,
          tests: [...st.items.values()].filter((i) => i.entityType === 'testcase').length,
          links: [...st.links.values()].filter((l) => !l.external).length,
          externalLinks: [...st.links.values()].filter((l) => l.external).length,
          compliance: st.compliance.size,
          approvals: st.approvals.length,
          reviewRecords: st.reviewRecords.length,
          testRuns: st.testRuns.length,
        },
        reviewRecords: st.reviewRecords,
        warnings: st.meta?.warnings ?? [],
        captureVersion: st.meta?.version ?? null,
        includeDescendants: Boolean(st.meta?.includeDescendants),
      });
    }),
  );

  r.get(
    '/spec-documents/:docId/baselines/:baselineId/items',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const s = await loadBaseline(req, pid, req.params.docId, req.params.baselineId);
      const entityType = req.query.entityType ? String(req.query.entityType) : null;
      // Tamsayi + sinir (docInsights ile ayni): 1.5 ya da asiri buyuk deger 500 uretmez.
      const offset = Math.min(Math.max(0, Number.parseInt(req.query.offset, 10) || 0), 2 ** 31 - 1);
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 200, 1), PAGE_MAX);
      const where = { snapshotId: s.id, ...(entityType ? { entityType } : {}) };
      const [total, rows] = await Promise.all([
        prisma.snapshotItem.count({ where }),
        prisma.snapshotItem.findMany({
          where,
          orderBy: [{ entityType: 'asc' }, { entityId: 'asc' }],
          skip: offset,
          take: limit,
          select: { entityType: true, entityId: true, data: true },
        }),
      ]);
      res.json({
        total,
        offset,
        limit,
        nextOffset: offset + rows.length < total ? offset + rows.length : null,
        data: await withoutProcessPeople(rows, () => approverGate(req)(s.documentId)),
      });
    }),
  );
  r.get(
    '/spec-documents/:docId/baselines/:baselineId/items/:entityId',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const s = await loadBaseline(req, pid, req.params.docId, req.params.baselineId);
      const rows = await prisma.snapshotItem.findMany({
        where: {
          snapshotId: s.id,
          entityId: String(req.params.entityId),
          entityType: { in: ['requirement', 'testcase', 'documentNode', 'compliance', 'document'] },
        },
        select: { entityType: true, entityId: true, data: true },
      });
      if (!rows.length) throw bad('Öğe bu baseline’da yok.', 404, 'NOT_IN_BASELINE');
      res.json({ baselineId: s.id, data: rows });
    }),
  );

  r.get(
    '/spec-documents/:docId/baselines/:baselineId/consistency',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const s = await loadBaseline(req, pid, req.params.docId, req.params.baselineId);
      const st = stateFromItems(await itemsOf(prisma, s.id));
      res.json(await chainConsistency(pid, s, st));
    }),
  );

  // ---- Imzacilar ve imza -------------------------------------------------------
  r.post(
    '/spec-documents/:docId/baselines/:baselineId/signatories',
    wrap(async (req, res) => {
      await assertBaselineManager(req);
      const pid = req.params.pid;
      const s = await loadBaseline(req, pid, req.params.docId, req.params.baselineId);
      if (!s.isBaseline) throw bad('Güvenlik kopyası imzalanamaz.', 400, 'NOT_A_BASELINE');
      const project = await projectRow(pid);
      const roles = signatureRolesOf(project);
      const list = await validateSignatories(pid, roles, req.body?.signatories);
      if (!list.length) throw bad('İmzacı listesi (signatories) boş olamaz.', 400, 'INVALID_FIELD');
      const created = await projectTx(pid, (tx) => addSignatoriesTx(tx, req, pid, s, list, roles));
      const view = await baselineView(s, { roles, mayName: approverGate(req) });
      res.status(201).json({ added: created.length, ...view });
    }),
  );

  r.delete(
    '/spec-documents/:docId/baselines/:baselineId/signatories/:signatoryId',
    wrap(async (req, res) => {
      await assertBaselineManager(req);
      const pid = req.params.pid;
      const reason = reasonOf(req, 'İmzacı kaldırma gerekçesi');
      const s = await loadBaseline(req, pid, req.params.docId, req.params.baselineId);
      await projectTx(pid, async (tx) => {
        const slot = await tx.baselineSignatory.findFirst({
          where: { id: String(req.params.signatoryId), snapshotId: s.id },
        });
        if (!slot) throw bad('İmzacı bulunamadı.', 404, 'NOT_FOUND');
        const signed = await tx.baselineSignature.findFirst({
          where: { snapshotId: s.id, meaning: slot.meaning, signerId: slot.userId },
        });
        if (signed) throw bad('İmza atmış bir imzacı kaldırılamaz.', 409, 'ALREADY_SIGNED');
        await tx.baselineSignatory.delete({ where: { id: slot.id } });
        await audit(tx, pid, {
          action: 'BASELINE_SIGNATORY_REMOVE',
          entityType: 'snapshot',
          entityId: s.id,
          textId: s.name,
          actor: actorOf(req),
          reason,
          oldValue: auditValue({ meaning: slot.meaning, userId: slot.userId }),
          message: `Baseline imzacısı kaldırıldı (${slot.meaningLabel}): “${s.name}”.`,
        });
      });
      const roles = signatureRolesOf(await projectRow(pid));
      res.json(await baselineView(s, { roles, mayName: approverGate(req) }));
    }),
  );

  r.post(
    '/spec-documents/:docId/baselines/:baselineId/sign',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const me = actorOf(req);
      const b = req.body || {};
      const s = await loadBaseline(req, pid, req.params.docId, req.params.baselineId);
      if (!s.isBaseline) throw bad('Güvenlik kopyası imzalanamaz.', 400, 'NOT_A_BASELINE');
      const project = await projectRow(pid);
      const roles = signatureRolesOf(project);
      const meaning = String(b.meaning ?? '');
      const role = roles.find((x) => x.key === meaning);
      if (!role) throw bad('Bilinmeyen imza anlamı.', 400, 'INVALID_MEANING');
      const decision = b.decision === undefined ? 'approved' : String(b.decision);
      if (!SIGNATURE_DECISIONS.includes(decision))
        throw bad(
          `decision değeri şu seçeneklerden biri olmalıdır: ${SIGNATURE_DECISIONS.join(', ')}.`,
          400,
          'INVALID_FIELD',
        );
      const comment = b.comment == null ? null : optString(b.comment, 'comment', 1000) || null;
      if (decision !== 'approved' && !comment && decision !== 'reviewed')
        throw bad('Koşullu onay ya da ret için açıklama zorunludur.', 400, 'COMMENT_REQUIRED');
      const slot = await prisma.baselineSignatory.findFirst({ where: { snapshotId: s.id, meaning, userId: me } });
      if (!slot) throw bad('Bu baseline’da bu anlam için imzacı olarak atanmadınız.', 403, 'NOT_A_SIGNATORY');
      const members = await projectMembers(prisma, pid, [me]);
      if (!members.get(me)) throw bad('Projenin aktif üyesi değilsiniz.', 403, 'NOT_A_SIGNATORY');
      if (await prisma.baselineSignature.findFirst({ where: { snapshotId: s.id, meaning, signerId: me } }))
        throw bad('Bu anlam için zaten imza attınız.', 409, 'ALREADY_SIGNED');
      if (role.fourEyes && project?.requireFourEyes && s.createdBy === me)
        throw bad('Dört göz ilkesi gereği baseline’ı alan kişi bu anlam için imza atamaz.', 403, 'FOUR_EYES');
      const items = await itemsOf(prisma, s.id);
      const integrity = integrityOfItems(items);
      if (!integrity.ok)
        throw bad('Baseline bütünlük özeti doğrulanamadığı için imzalanamaz.', 409, 'INTEGRITY_MISMATCH');
      await verifySignature(prisma, {
        userId: me,
        password: b.password,
        pid,
        getDirectory: () => ldapSettings.current(),
      });
      const user = await prisma.user.findUnique({ where: { id: me }, select: { name: true, authProvider: true } });
      const out = await projectTx(pid, async (tx) => {
        if (await tx.baselineSignature.findFirst({ where: { snapshotId: s.id, meaning, signerId: me } }))
          throw bad('Bu anlam için zaten imza attınız.', 409, 'ALREADY_SIGNED');
        const sig = await tx.baselineSignature.create({
          data: {
            projectId: pid,
            snapshotId: s.id,
            signatoryId: slot.id,
            meaning,
            meaningLabel: role.label,
            decision,
            comment,
            signerId: me,
            signerName: user?.name || me,
            method: user?.authProvider === 'ldap' ? 'ldap' : 'password',
            integrityHash: integrity.hash,
            contentHash: s.contentHash,
            documentVersionLabel: s.documentVersionLabel,
          },
        });
        await audit(tx, pid, {
          action: 'BASELINE_SIGN',
          entityType: 'snapshot',
          entityId: s.id,
          textId: `${s.name}${s.documentVersionLabel ? ` (${s.documentVersionLabel})` : ''}`,
          actor: me,
          field: meaning,
          newValue: auditValue({ decision, integrityHash: integrity.hash }),
          reason: comment,
          message: `Baseline imzalandı (${role.label}, ${decision}): “${s.name}”.`,
        });
        const [slots, sigs] = await Promise.all([
          tx.baselineSignatory.findMany({ where: { snapshotId: s.id } }),
          tx.baselineSignature.findMany({ where: { snapshotId: s.id } }),
        ]);
        const summary = signatureSummary(roles, slots, sigs);
        if (summary.status === 'signed') {
          await audit(tx, pid, {
            action: 'BASELINE_SIGNED',
            entityType: 'snapshot',
            entityId: s.id,
            textId: s.name,
            actor: me,
            message: `Baseline tüm zorunlu imzaları aldı: “${s.name}”${s.documentVersionLabel ? ` (${s.documentVersionLabel})` : ''}.`,
          });
          if (s.createdBy)
            await notify(tx, {
              projectId: pid,
              type: 'baseline_signed',
              recipients: [s.createdBy],
              actorId: me,
              actorName: user?.name ?? null,
              clearanceLevel: s.clearanceLevel,
              title: `Baseline imzalandı: ${s.name}`,
              body: '',
              mailLine: `"${s.documentVersionLabel || s.name}" baseline'ı tüm imzaları aldı.`,
              target: { page: 'document', projectId: pid, documentId: s.documentId, baselineId: s.id },
            });
        }
        return { sig, summary };
      });
      res.status(201).json({
        ...(await baselineView(s, { roles, mayName: approverGate(req) })),
        newSignature: {
          id: out.sig.id,
          meaning,
          decision,
          signedAt: out.sig.signedAt,
          integrityHash: out.sig.integrityHash,
        },
      });
    }),
  );

  // ---- Eski surume donus (secili maddeler) -------------------------------------
  const revertCtx = async (req) => {
    assertLead(req);
    const pid = req.params.pid;
    const s = await loadBaseline(req, pid, req.params.docId, req.params.baselineId);
    const st = stateFromItems(await itemsOf(prisma, s.id));
    const ids = req.body?.entityIds;
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 5000))
      throw bad('Madde kimliği listesi (entityIds) en fazla 5000 öğe içermelidir.', 400, 'INVALID_FIELD');
    return { pid, s, st, ids };
  };
  r.post(
    '/spec-documents/:docId/baselines/:baselineId/revert-preview',
    wrap(async (req, res) => {
      const { pid, s, st, ids } = await revertCtx(req);
      const plan = await planRevert(req, pid, st, ids);
      res.json({
        baselineId: s.id,
        willChange: stripData(plan.willChange),
        cannotRevert: plan.cannotRevert,
        unchanged: plan.unchanged,
        totals: {
          willChange: plan.willChange.length,
          cannotRevert: plan.cannotRevert.length,
          unchanged: plan.unchanged.length,
        },
      });
    }),
  );
  r.post(
    '/spec-documents/:docId/baselines/:baselineId/revert',
    wrap(async (req, res) => {
      const reason = reasonOf(req, 'Baseline’a dönüş gerekçesi');
      const { pid, s, st, ids } = await revertCtx(req);
      const plan = await planRevert(req, pid, st, ids);
      if (!plan.willChange.length)
        throw bad('Geri alınacak madde yok.', 400, 'NO_CHANGE', { cannotRevert: plan.cannotRevert });
      const out = await projectTx(pid, async (tx) => {
        await assertRestorableSource(tx, pid, st, req.query?.lang);
        const applied = await applyRevertTx(tx, req, pid, s, plan.willChange, reason);
        await audit(tx, pid, {
          action: 'DOCUMENT_REVERT',
          entityType: 'snapshot',
          entityId: s.id,
          textId: s.name,
          actor: actorOf(req),
          reason,
          newValue: auditValue({ reverted: applied.results.map((x) => x.code), skipped: plan.cannotRevert.length }),
          message: `Belge maddeleri “${s.name}” baseline’ına döndürüldü. ${applied.results.length} madde geri alındı, ${plan.cannotRevert.length} madde geri alınamadı.`,
        });
        return applied;
      });
      for (const post of out.posts) await post();
      res.json({
        baselineId: s.id,
        reverted: out.results,
        cannotRevert: plan.cannotRevert,
        unchanged: plan.unchanged.length,
      });
    }),
  );

  // ---- Belgeyi baseline'dan geri yukle ------------------------------------------
  r.get(
    '/spec-documents/:docId/baselines/:baselineId/restore-preview',
    wrap(async (req, res) => {
      assertLead(req);
      const pid = req.params.pid;
      const doc = await loadDoc(pid, req.params.docId);
      const s = await loadBaseline(req, pid, doc.id, req.params.baselineId);
      const st = stateFromItems(await itemsOf(prisma, s.id));
      const plan = await planRestore(req, pid, doc, s, st, {
        trashNewItems: String(req.query.trashNewItems ?? '') === 'true',
      });
      res.json({ baselineId: s.id, safetyBaseline: true, ...planView(plan) });
    }),
  );
  r.post(
    '/spec-documents/:docId/baselines/:baselineId/restore',
    wrap(async (req, res) => {
      assertLead(req);
      const pid = req.params.pid;
      const reason = reasonOf(req, 'Geri yükleme gerekçesi');
      const trashNewItems = req.body?.trashNewItems === true;
      const doc = await loadDoc(pid, req.params.docId);
      const s = await loadBaseline(req, pid, doc.id, req.params.baselineId);
      const st = stateFromItems(await itemsOf(prisma, s.id));
      const plan = await planRestore(req, pid, doc, s, st, { trashNewItems });
      const actor = actorOf(req);
      const out = await projectTx(pid, async (tx) => {
        await assertRestorableSource(tx, pid, st, req.query?.lang);
        const blocked =
          plan.blocked || (await blockCompletedDocuments(tx, pid, plan.outline, plan.items, req.query?.lang));
        if (blocked)
          throw bad('Belge onaylı. Geri yüklemek için önce belgeyi yeniden açın.', 409, 'DOCUMENT_APPROVED', {
            documentIds: blocked.documentIds,
          });
        const moveIds = plan.outline.move.map((m) => m.liveNodeId);
        const moving = await tx.documentNode.findMany({ where: { projectId: pid, id: { in: moveIds } } });
        const liveById = new Map(moving.map((n) => [n.id, n]));
        if (plan.outline.move.some((m) => liveById.get(m.liveNodeId)?.documentId !== m.fromDocumentId))
          throw bad('Düğüm değişti. Ön izlemeyi yenileyin.', 409, 'PLAN_STALE');
        const destinations = [
          ...plan.outline.move.map((m) => ({ id: m.liveNodeId, doc: m.toDocumentId, parent: m.toParentNodeId })),
          ...plan.outline.recreate.map(({ data: n }) => ({ id: n.id, doc: n.documentId, parent: n.parentNodeId })),
        ];
        const finalDocs = new Map(destinations.map((n) => [n.id, n.doc]));
        const parentIds = [...new Set(destinations.map((n) => n.parent).filter((id) => id && !finalDocs.has(id)))];
        if (parentIds.length) {
          const parents = await tx.documentNode.findMany({
            where: { projectId: pid, id: { in: parentIds } },
            select: { id: true, documentId: true },
          });
          for (const p of parents) finalDocs.set(p.id, p.documentId);
        }
        if (destinations.some((n) => n.parent && finalDocs.get(n.parent) !== n.doc))
          throw bad('Üst düğüm değişti. Ön izlemeyi yenileyin.', 409, 'PLAN_STALE');
        const transfers = plan.outline.move.filter((m) => m.fromDocumentId !== m.toDocumentId);
        if (transfers.length) {
          const movedById = new Map(plan.outline.move.map((m) => [m.liveNodeId, m]));
          // A filtered (classified or trashed) child is also subject to the physical parent FK.
          const children = await tx.$queryRaw`SELECT id, "parentNodeId", "documentId" FROM "DocumentNode"
            WHERE "parentNodeId" = ANY(${transfers.map((m) => m.liveNodeId)}::text[])`;
          for (const child of children) {
            const step = movedById.get(child.id);
            if (step && step.toParentNodeId !== child.parentNodeId) continue;
            if ((step?.toDocumentId ?? child.documentId) !== movedById.get(child.parentNodeId).toDocumentId)
              throw bad('Alt blokları bulunan düğüm tek başına başka belgeye taşınamaz.', 409, 'NODE_HAS_CHILDREN');
          }
        }
        const placements = [...moving, ...plan.outline.recreate.map((c) => c.data)];
        await assertEditableMany(tx, 'documentNode', moveIds, actor);
        for (const [type, key] of [
          ['requirement', 'requirementId'],
          ['testcase', 'testCaseId'],
        ])
          await assertEditableMany(tx, type, placements.map((n) => n[key]).filter(Boolean), actor);
        // 1) Guvenlik kopyasi (ayni transaction; geri yukleme basarisizsa o da geri sarilir)
        const docs = await documentScope(tx, pid, doc.id, false);
        const scopeIds = docIdsOf(s);
        const extra =
          scopeIds.length > 1
            ? await tx.document.findMany({
                where: { projectId: pid, id: { in: scopeIds.filter((x) => x !== doc.id) } },
              })
            : [];
        const stamp = localStamp();
        const safety = await writeDocumentBaseline(tx, req, pid, [...docs, ...extra], {
          kind: 'safety',
          name: `Guvenlik kopyasi: ${doc.code} ${stamp}`.slice(0, 200),
          reason: `Geri yukleme oncesi: ${s.name}`,
          description: '',
          restoredFromId: s.id,
          includeDescendants: false,
        });
        // 2) Ana hat: tasima ve yeniden olusturma (baseline DFS sirasiyla; ust once)
        let moved = 0;
        let recreated = 0;
        const codeOf = new Map([...docs, ...extra].map((d) => [d.id, d.code]));
        const moveNode = async (m) => {
          const old = liveById.get(m.liveNodeId);
          const place = { parentNodeId: m.toParentNodeId, sortKey: m.sortKey };
          await tx.documentNode.update({ where: { id: m.liveNodeId }, data: { documentId: m.toDocumentId, ...place } });
          // Kayıtsız kalırsa geçmişe bakma bu içeriği bugünkü yerinde gösterir. Eski doküman için de geçerli
          // olsun diye ayrılma satırından önce yazılır.
          await audit(tx, pid, {
            action: 'NODE_MOVE',
            entityType: 'document-node',
            entityId: m.liveNodeId,
            textId: codeOf.get(m.toDocumentId),
            actor,
            reason,
            field: 'parentNodeId,sortKey',
            oldValue: JSON.stringify({ parentNodeId: old.parentNodeId, sortKey: old.sortKey }),
            newValue: JSON.stringify(place),
            message: `Taşıma geri alındı, içerik eski yerine döndü (${codeOf.get(m.toDocumentId)}).`,
          });
          if (m.fromDocumentId !== m.toDocumentId)
            await audit(tx, pid, {
              action: 'NODE_RESTORE',
              entityType: 'spec-document',
              entityId: m.fromDocumentId,
              actor,
              reason,
              oldValue: JSON.stringify({ nodeId: m.liveNodeId }),
              message: 'Baseline geri yüklemesiyle blok belgeden taşındı.',
            });
          moved++;
        };
        const recreateNode = async (c) => {
          const nb = c.data;
          const version = (await maxItemVersion(tx, nb.id)) + 1;
          await setVersionMeta(tx, { itemId: nb.id, actor, source: 'restore', note: `Geri yukleme: ${s.name}` });
          await tx.documentNode.create({
            data: {
              id: nb.id,
              projectId: pid,
              documentId: nb.documentId,
              parentNodeId: nb.parentNodeId ?? null,
              sortKey: nb.sortKey,
              kind: nb.kind,
              requirementId: nb.requirementId ?? null,
              testCaseId: nb.testCaseId ?? null,
              heading: nb.heading ?? null,
              body: nb.body ?? null,
              clauseNo: nb.clauseNo ?? null,
              sourcePage: nb.sourcePage ?? null,
              attributes: nb.attributes ?? {},
              version,
              clearanceLevel: nb.clearanceLevel ?? 1,
              createdBy: actor,
            },
          });
          recreated++;
        };
        const moves = new Map(plan.outline.move.map((m) => [m.nodeId, m]));
        const additions = new Map(plan.outline.recreate.map((c) => [c.nodeId, c]));
        for (const nb of [...st.nodes.values()].sort((a, b) => a.order - b.order)) {
          if (moves.has(nb.id)) await moveNode(moves.get(nb.id));
          else if (additions.has(nb.id)) await recreateNode(additions.get(nb.id));
        }
        for (const target of [...docs, ...extra]) {
          const movedHere = plan.outline.move.filter((m) => m.toDocumentId === target.id).map((m) => m.liveNodeId);
          const recreatedHere = plan.outline.recreate
            .filter((c) => c.data.documentId === target.id)
            .map((c) => c.nodeId);
          if (!movedHere.length && !recreatedHere.length) continue;
          await audit(tx, pid, {
            action: 'NODE_RESTORE',
            entityType: 'spec-document',
            entityId: target.id,
            textId: target.code,
            actor,
            reason,
            // Kesilirse JSON bozulur, geçmiş geri gelen içeriği bulamaz.
            newValue: JSON.stringify({ moved: movedHere, recreated: recreatedHere }),
            message: `Belge ana hattı baseline’a döndürüldü (${target.code}). ${movedHere.length} düğüm taşındı, ${recreatedHere.length} düğüm yeniden oluşturuldu.`,
          });
        }
        // 3) Madde icerigi: normal guncelleme yolundan yeni surum
        const applied = await applyRevertTx(tx, req, pid, s, plan.items.willChange, reason);
        // 4) Baseline sonrasi eklenen maddeler: yalniz istenirse cop kutusuna
        let trashed = 0;
        for (const t of plan.outline.trash) {
          const model = t.entityType === 'requirement' ? tx.requirement : tx.testCase;
          const row = await model.findFirst({ where: { id: t.entityId, projectId: pid } });
          if (!row) throw bad('Madde değişti. Ön izlemeyi yenileyin.', 409, 'PLAN_STALE');
          const placement = await tx.documentNode.findFirst({
            where: {
              projectId: pid,
              id: t.nodeId,
              documentId: { in: scopeIds },
              [t.entityType === 'requirement' ? 'requirementId' : 'testCaseId']: row.id,
            },
            select: { id: true },
          });
          if (!placement) throw bad('Düğüm değişti. Ön izlemeyi yenileyin.', 409, 'PLAN_STALE');
          trashed += await softDeleteTx(tx, pid, t.entityType, [row], {
            documentGate: { userId: actor },
            reason: `Belge geri yukleme (${s.name}): ${reason}`,
            actor,
            messageOf: (x) => `Belge geri yüklenirken çöp kutusuna taşındı: ${x.text_id} (${doc.code}).`,
          });
        }
        await audit(tx, pid, {
          action: 'DOCUMENT_RESTORE',
          entityType: 'snapshot',
          entityId: s.id,
          textId: s.name,
          actor,
          reason,
          newValue: auditValue({
            safetyBaselineId: safety.snap.id,
            items: applied.results.length,
            moved,
            recreated,
            trashed,
          }),
          message:
            `Belge baseline’dan geri yüklendi: ${doc.code} ← “${s.name}”${s.documentVersionLabel ? ` (${s.documentVersionLabel})` : ''}. ` +
            `${applied.results.length} madde, ${moved} taşıma, ${recreated} yeniden oluşturma, ${trashed} çöp kutusuna taşıma. ` +
            `Güvenlik kopyası: “${safety.snap.name}”. Koşum kayıtlarına dokunulmadı.`,
        });
        return { safety: safety.snap, applied, moved, recreated, trashed };
      });
      for (const post of out.applied.posts) await post();
      // Cop kutusuna tasinan test / gereksinim baglari da kalkar: turetilmis durumlar
      // icerik donusu olmasa da yeniden hesaplanir.
      if (out.trashed) await recomputeStatusesBulk(prisma, pid, { actor });
      res.json({
        baselineId: s.id,
        safetyBaselineId: out.safety.id,
        safetyBaselineName: out.safety.name,
        reverted: out.applied.results,
        moved: out.moved,
        recreated: out.recreated,
        trashed: out.trashed,
        ...planView(plan),
      });
    }),
  );

  return r;
}
