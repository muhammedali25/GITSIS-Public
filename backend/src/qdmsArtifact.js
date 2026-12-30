import { availableVersion } from './documentVersion.js';
import { appendixRows } from './appendixExport.js';
import { linkedDocuments, publicReference } from './documentReferences.js';
// QDMS dosyası ve resmi belge baseline'ı aynı tam yakalamadan türetilir.
// Proje kilidi ve işlem sınırı çağıranda. Bu modül dosya veya süreç kaydı yazmaz.
import { createHash } from 'node:crypto';
import { assertClearance, currentClearance, withAccessScope } from './access.js';
import { actorOf, bad, prisma } from './chainCommon.js';
import { isValidClearanceLevel } from './constants.js';
import { allowedTypes, permits, userPermissions } from './permissions.js';
import { captureDocumentItems, sha256, stable } from './docBaselineCapture.js';
import { assertOfficeExport, readOfficeArtifact } from './euroOfficeArtifact.js';
import { computeItemsHash } from './baselines.js';
import { bridgeProjects, cmsConfig, validNumber } from './cmsAdapter.js';
import { collectRichRefs } from './richRefs.js';
import { itemRichHtml } from './tadRich.js';
import { bindWordSource, freezeWordPublication, publicationCover } from './wordPublication.js';
import {
  assertBaselineManager,
  DEFAULT_VERSION_LABEL,
  persistDocumentBaseline,
  suggestVersionLabel,
  usedVersionLabels,
} from './docBaselines.js';

const changed = () => bad('Onaya gönderilen doküman değişti.', 409, 'QDMS_SOURCE_CHANGED');
const hidden = () => bad('Dokümanın tamamına okuma erişimi gerekiyor.', 403, 'HIDDEN_CONTENT');
const incomplete = () => bad('Onay dosyası eksik. İçeriği ve şablonu inceleyin.', 409, 'QDMS_INCOMPLETE');
const mismatch = () => bad('Kayıtlı QDMS onayı doğrulanamadı.', 409, 'QDMS_APPROVAL_MISMATCH');

function projectOf(req, doc) {
  const pid = doc?.projectId || req.params?.pid;
  if (
    !actorOf(req) ||
    !pid ||
    !doc?.id ||
    (req.params?.pid && req.params.pid !== pid) ||
    (req.projectAccess?.projectId && req.projectAccess.projectId !== pid)
  )
    throw bad('Dokümana erişim yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return pid;
}

export async function availableLabel(db, pid, doc, numeric = false) {
  const used = await usedVersionLabels(db, pid, doc.id);
  // Eski aktarımlarda etiket defteri eksik olabilir.
  const snapshots = await db.projectSnapshot.findMany({
    where: { projectId: pid, scope: 'document', documentId: doc.id, isBaseline: true },
    select: { documentVersionLabel: true, label: true },
  });
  for (const row of snapshots) {
    const label = row.documentVersionLabel || row.label;
    if (label) used.add(label);
  }
  const candidate = numeric
    ? availableVersion(doc.versionLabel, used)
    : suggestVersionLabel(doc.versionLabel?.trim() || DEFAULT_VERSION_LABEL, used);
  if (used.has(candidate) || candidate.length > 40)
    throw bad('Uygun doküman sürümü belirlenemedi.', 409, 'VERSION_LABEL_USED');
  return candidate;
}

// Test runs are append-only and may still be recorded after submission.
// Keep the exact run set and the derived verdicts that the approver saw.
// All authored content, permissions and the original evidence still get checked.
function pinVerification(cap, evidence) {
  const fields = (type) =>
    type === 'testcase' ? ['verificationStatus', 'updatedAt', 'status'] : ['verificationStatus', 'updatedAt'];
  const states = {};
  const runIds = new Set(evidence?.runIds ?? []);
  if (evidence) cap.items = cap.items.filter((it) => it.entityType !== 'testRun' || runIds.has(it.entityId));
  for (const { entityType, entityId, data } of cap.items) {
    if (entityType === 'testRun') runIds.add(entityId);
    // An external verification can gain new runs while this approval is open.
    // Freeze only the verdicts. The linked ID, authored method, version, visibility
    // and content hash still participate in the live source comparison.
    if (entityType === 'externalLink' && data.outsideEntityType === 'testcase' && data.outsideVerification) {
      const key = 'externalLink:' + entityId;
      const saved = evidence?.states?.[key];
      const proof = data.outsideVerification;
      if (saved) {
        if (
          saved.outsideId !== data.outsideId ||
          typeof saved.verificationStatus !== 'string' ||
          typeof saved.approvalStatus !== 'string'
        )
          throw changed();
        proof.verificationStatus = saved.verificationStatus;
        proof.approvalStatus = saved.approvalStatus;
      }
      states[key] = {
        outsideId: data.outsideId,
        verificationStatus: proof.verificationStatus,
        approvalStatus: proof.approvalStatus,
      };
      continue;
    }
    if (entityType !== 'testcase' && entityType !== 'requirement') continue;
    const key = entityType + ':' + entityId;
    const saved = evidence?.states?.[key];
    states[key] = {};
    for (const field of fields(entityType)) {
      if (saved && Object.hasOwn(saved, field)) data[field] = saved[field];
      if (data[field] !== undefined) states[key][field] = data[field];
    }
  }
  return evidence ?? JSON.parse(JSON.stringify({ states, runIds: [...runIds] }));
}

// CMS çağrısı yapılmaz. Belgeye bağlanmış tahsisin yerel kanıtını da sabitle.
async function cmsProof(db, doc, initial = false) {
  const { projectId, documentNumber: number, cmsNumberRequestId: id } = doc;
  // Sonradan açılan CMS geçmiş onaylara yeni bir tahsis zorunluluğu getirmez.
  const project = initial
    ? await db.project.findUnique({ where: { id: projectId }, select: { id: true, codePrefix: true } })
    : null;
  if (initial && !project) throw changed();
  const config = project && cmsConfig(project);
  if (!id && !config?.enabled) return null;
  const receipt =
    id &&
    (await db.cmsNumberRequest.findFirst({
      where: { id, projectId, number, claimKey: number, status: 'used' },
      select: { allocationId: true },
    }));
  if (
    !receipt?.allocationId ||
    !validNumber(
      number,
      config?.enabled ? config.projectCode : number.slice(3, 7),
      bridgeProjects().includes(projectId),
    )
  )
    throw bad('Doküman numarasının CMS tahsisini doğrulayın.', 409, 'CMS_ALLOCATION_REQUIRED');
  return sha256(stable([projectId, doc.id, number, id, receipt.allocationId]));
}

// Dosya henüz yokken şablon, profil, logo ve kitaplık görselleri değişebilir.
// Yalnız özetleri al. Dosya sabitlendikten sonra bu girdilerle yeniden üretme.
async function wordInputs(db, doc, cap, templateId) {
  if (doc.euroOfficeHash) {
    assertOfficeExport({ templateId, officeFormat: doc.euroOfficeFormat });
    return { templateId: null, fileIds: [], hash: doc.euroOfficeHash, euroOfficeHash: doc.euroOfficeHash };
  }
  const { DOC_LIMITS } = await import('./docExport.js');
  const { projectId: pid, typeKey } = doc;
  const project = await db.project.findUnique({
    where: { id: pid },
    select: { name: true, codePrefix: true, baselineSignatureRoles: true },
  });
  if (!project) throw changed();
  const type = await db.documentType.findUnique({
    where: { projectId_key: { projectId: pid, key: typeKey } },
    select: { exportProfile: true },
  });
  // Gizli etkin şablonun yok sayılıp yerleşik düzene düşmesini engelle.
  const [template] = await db.$queryRaw`
    SELECT id, "fileId", "clearanceLevel" FROM "DocumentTemplate"
     WHERE "projectId" = ${pid} AND "typeKey" = ${typeKey}
       AND CASE WHEN ${templateId}::text IS NULL THEN "isActive" ELSE id = ${templateId} END
     ORDER BY version DESC LIMIT 1`;
  if (templateId && !template) throw bad('Şablon sürümü bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
  if (template?.clearanceLevel > cap.clearance) throw incomplete();
  const ids = new Set();
  for (const { entityType, data } of cap.items) {
    if (!['documentNode', 'requirement', 'testcase'].includes(entityType)) continue;
    for (const id of collectRichRefs(entityType === 'documentNode' ? data.body : itemRichHtml(data)).fileIds) {
      ids.add(id);
      if (ids.size > DOC_LIMITS.maxImageCount) throw incomplete();
    }
  }
  const extra = template?.fileId || type?.exportProfile?.logoFileId;
  if (extra) ids.add(extra);
  const fileIds = [...ids].sort();
  if (fileIds.length) {
    const [budget] = await db.$queryRaw`
      SELECT count(*)::int AS n, sum(octet_length(content)) FILTER (WHERE id IS DISTINCT FROM ${extra ?? null}) AS bytes
        FROM "ProjectDocument" WHERE "projectId" = ${pid} AND id = ANY(${fileIds}::text[])
          AND "clearanceLevel" <= ${cap.clearance} AND size = octet_length(content)
          AND size BETWEEN 1 AND ${DOC_LIMITS.maxImageBytes}`;
    if (budget.n !== fileIds.length || Number(budget.bytes) > DOC_LIMITS.maxImageBytes) throw incomplete();
  }
  const files = fileIds.length
    ? await db.$queryRaw`
        SELECT id, ext, encode(sha256(content), 'hex') AS hash FROM "ProjectDocument"
         WHERE "projectId" = ${pid} AND id = ANY(${fileIds}::text[])
           AND "clearanceLevel" <= ${cap.clearance} AND octet_length(content) BETWEEN 1 AND ${DOC_LIMITS.maxImageBytes}
         ORDER BY id COLLATE "C"`
    : [];
  if (files.length !== fileIds.length) throw incomplete();
  return {
    templateId: template?.id ?? null,
    fileIds,
    hash: sha256(stable({ project, template, profile: type?.exportProfile, files })),
  };
}

async function approvedAppendices(db, projectId, documentId, level, perms) {
  const linked = await linkedDocuments(db, {
    projectId,
    documentId,
    level,
    perms,
    approved: true,
    withRelations: true,
  });
  const result = appendixRows(linked).map(publicReference);
  if (result.length > 100) throw incomplete();
  return result;
}

function readSource(db, req, doc, evidence, options) {
  const actorLevel = req.auth?.clearanceLevel;
  const level = isValidClearanceLevel(actorLevel)
    ? Math.min(currentClearance() ?? actorLevel, actorLevel)
    : (currentClearance() ?? 1);
  return withAccessScope(level, () => captureInScope(db, req, doc, evidence, options));
}

// PREPARED_BY ve DOCUMENT_REVISION, gönderimi yapan belge sahibinden ve
// onaya ayrılmış etiketten gelir. İşlem sayacı belge revizyonu değildir.
function capturedParticipants(cap, req, versionLabel, people) {
  const root = cap.items.find((it) => it.entityType === 'document' && it.data.root)?.data;
  if (!root || root.ownerId !== actorOf(req))
    throw bad('Yalnız doküman sahibi onaya gönderebilir.', 403, 'QDMS_OWNER_ONLY');
  if (!versionLabel || root.versionLabel !== versionLabel) throw changed();
  return { ...people, preparedBy: root.ownerName?.trim() || null, revision: root.versionLabel };
}

async function captureInScope(db, req, doc, evidence, { submission, preparing, fixedLabel, localWord } = {}) {
  const pid = projectOf(req, doc);
  const perms = await userPermissions(db, req);
  if (!permits(perms, 'read')) throw bad('Doküman okuma izni gerekiyor.', 403, 'PERMISSION_DENIED');
  const fresh = await db.document.findFirst({ where: { id: doc.id, projectId: pid } });
  if (!fresh) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  assertClearance(fresh.clearanceLevel);
  const pending = await db.documentPendingChange.findFirst({
    where: { projectId: pid, documentId: fresh.id, status: 'pending' },
    select: { id: true },
  });
  if (pending) throw bad('Önce bekleyen doküman değişikliklerini sonuçlandırın.', 409, 'PENDING_CHANGES');

  const { DOC_LIMITS } = await import('./docExport.js');
  // Match captureDocumentItems: conversion retains the original text outline
  // for history. Only the verified native file represents this revision.
  if (fresh.euroOfficeHash) await readOfficeArtifact(db, pid, fresh);
  const nodes = fresh.euroOfficeHash
    ? []
    : await db.documentNode.findMany({
        where: { projectId: pid, documentId: fresh.id },
        select: { requirementId: true, testCaseId: true },
        take: DOC_LIMITS.maxRequirements + 1,
      });
  if (nodes.length > DOC_LIMITS.maxRequirements) throw incomplete();
  const ids = nodes.map((node) => node.requirementId || node.testCaseId).filter(Boolean);
  let expectedLinks = 0;
  if (ids.length) {
    // Tam yakalama, karşı ucu çözülemeyen bağı atlar. Aktif bir ucu
    // gizlenmiş veya bozuk bağı eksiksiz bir onay belgesi gibi sunma.
    const [links] = await db.$queryRaw`
      SELECT count(*)::int AS n FROM (
        SELECT 1 FROM "TraceabilityLink" l
         WHERE l."projectId" = ${pid} AND (l."fromId" = ANY(${ids}::text[]) OR l."toId" = ANY(${ids}::text[]))
           AND NOT EXISTS (SELECT 1 FROM "Requirement" r WHERE r.id IN (l."fromId", l."toId") AND r."deletedAt" IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM "TestCase" t WHERE t.id IN (l."fromId", l."toId") AND t."deletedAt" IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM "GlossaryTerm" g WHERE g.id IN (l."fromId", l."toId") AND g."deletedAt" IS NOT NULL)
         LIMIT ${DOC_LIMITS.maxLinks + 1}
      ) visible`;
    expectedLinks = links.n;
    if (expectedLinks > DOC_LIMITS.maxLinks) throw incomplete();
  }
  const versionLabel = fixedLabel ?? (await availableLabel(db, pid, fresh));
  const cap = await captureDocumentItems(db, pid, [fresh], { perms, versionLabel });
  if (cap.hidden.nodes || cap.hidden.links || cap.hidden.unreadable) throw hidden();
  assertClearance(cap.clearance);
  if (
    nodes.length !== cap.nodeIds.length ||
    cap.items.filter((it) => it.entityType === 'documentNode').length !== nodes.length
  )
    throw bad('Dokümanın yapısı eksiksiz yakalanamadı.', 409, 'QDMS_INCOMPLETE');
  if (cap.items.filter((it) => it.entityType === 'link' || it.entityType === 'externalLink').length !== expectedLinks)
    throw incomplete();
  const readable = {
    requirement: new Set(allowedTypes(perms, 'read', 'requirement')),
    testcase: new Set(allowedTypes(perms, 'read', 'testcase')),
  };
  const outside = new Map();
  for (const { entityType, data } of cap.items) {
    if (entityType !== 'externalLink') continue;
    const types = readable[data.outsideEntityType];
    if (types && !types.has(data.outsideType)) throw hidden();
    if (types) outside.set(data.outsideId, [data.outsideEntityType, data.outsideId, data.outsideType]);
  }
  // documentContentHash değişiklik göstergesi içindir. Tam özet ayrıca iş
  // numaralarını, açıklamayı, düğüm özniteliklerini ve kanıtları da bağlar.
  const verificationEvidence = pinVerification(cap, evidence);
  const cmsHash = await cmsProof(db, fresh, !evidence);
  if (evidence && Object.hasOwn(evidence, 'cmsHash') && evidence.cmsHash !== cmsHash) throw changed();
  if (!evidence) verificationEvidence.cmsHash = cmsHash;
  if (submission || (preparing && evidence?.submission)) {
    const selection = submission ?? evidence.submission;
    const wordParticipants = capturedParticipants(cap, req, versionLabel, selection.wordParticipants);
    const inputs = await wordInputs(db, fresh, cap, selection.templateId);
    if (submission) {
      verificationEvidence.submission = { ...submission, wordParticipants, inputs, outside: [...outside.values()] };
      verificationEvidence.submission.appendices = await approvedAppendices(db, pid, fresh.id, cap.clearance, perms);
    } else if (inputs.hash !== selection.inputs.hash || stable(wordParticipants) !== stable(selection.wordParticipants))
      throw changed();
  }
  const referenceScope = localWord?.cover
    ? await bindWordSource(db, cap, verificationEvidence, localWord, perms)
    : undefined;
  const sourceHash = computeItemsHash(cap.items);
  return {
    fresh,
    perms,
    cap,
    sourceHash,
    versionLabel,
    clearanceLevel: cap.clearance,
    verificationEvidence,
    referenceScope,
  };
}

export async function captureQdmsSource(tx, req, doc, evidence, options) {
  const captured = await readSource(tx, req, doc, evidence, options);
  const { sourceHash, versionLabel, clearanceLevel, verificationEvidence } = captured;
  options?.onCapture?.(captured);
  return { sourceHash, versionLabel, clearanceLevel, verificationEvidence };
}

export async function renderQdmsDocx(req, doc, { versionLabel, templateId }) {
  const pid = projectOf(req, doc);
  const state = await prisma.qdmsProcess.findUnique({
    where: { documentId: doc.id },
    select: {
      projectId: true,
      stage: true,
      fileHash: true,
      sourceHash: true,
      versionLabel: true,
      templateId: true,
      verificationEvidence: true,
    },
  });
  if (state?.projectId !== pid || state.stage !== 'preparing' || state.fileHash)
    throw bad('Doküman dosya hazırlama aşamasında değil.', 409, 'QDMS_STAGE');
  const source = await readSource(prisma, req, doc, state.verificationEvidence, { preparing: true });
  if (source.fresh.ownerId !== actorOf(req))
    throw bad('Yalnız doküman sahibi onaya gönderebilir.', 403, 'QDMS_OWNER_ONLY');
  if (
    source.versionLabel !== versionLabel ||
    (state.templateId || null) !== (templateId || null) ||
    state.versionLabel !== versionLabel ||
    state.sourceHash !== source.sourceHash
  )
    throw changed();

  // Şablon, görsel ve yardımcı tablolar kaynağın sınıfını aşamaz.
  const { renderCapturedDocx } = await import('./docExport.js');
  const submission = state.verificationEvidence?.submission;
  source.wordParticipants = submission?.wordParticipants ?? capturedParticipants(source.cap, req, versionLabel);
  source.appendices = submission?.appendices;
  return withAccessScope(source.clearanceLevel, () =>
    renderCapturedDocx(pid, source, submission?.inputs.templateId ?? templateId),
  );
}

// Kaynak özeti Word dosyasının kendisini, hedefi veya dosya adını içermez.
// Bunları ilk saklama işleminde birlikte bağla. Eski kayıtları güncelleme.
export function fileProof(flow, fileName, fileHash) {
  const { projectId, documentId, sourceHash, versionLabel, templateId, approverId, publisherId } = flow;
  const { submission, cmsHash } = flow.verificationEvidence;
  return sha256(
    stable({
      projectId,
      documentId,
      sourceHash,
      versionLabel,
      templateId,
      approverId,
      publisherId,
      submission,
      cmsHash,
      fileName,
      fileHash,
    }),
  );
}

// Sonraki adımlarda süreç satırının kendi kendisiyle karşılaştırılması yetmez.
// Görev ve karar ilk teyit anında saklanır. Yayımda yalnız dosya yolu değişir.
export function receiptProof(flow) {
  const evidence = flow.verificationEvidence;
  if (!evidence?.submission) return null;
  if (flow.stage === 'approval') {
    return { ...evidence, review: { taskId: flow.taskId, storagePath: flow.storagePath } };
  }
  return { ...evidence, decisionHash: sha256(stable(approvalRecord(flow))) };
}

function checkReceipt(flow, fileName) {
  const evidence = flow.verificationEvidence;
  if (!evidence?.submission || flow.stage === 'preparing') return;
  if (!flow.taskId || evidence.review?.taskId !== flow.taskId || !evidence.review.storagePath) throw mismatch();
  const path = flow.stage === 'published' ? flow.destination + '/' + fileName : evidence.review.storagePath;
  if (flow.storagePath !== path) throw mismatch();
  if (flow.stage !== 'approval') {
    if (!flow.approvedAt || flow.approvedBy !== flow.approverId) throw mismatch();
    if (evidence.decisionHash !== sha256(stable(approvalRecord(flow)))) throw mismatch();
  }
}

export async function checkedQdmsFile(db, flow) {
  const { documentId, fileHash, verificationEvidence: evidence } = flow;
  const officeHash = evidence?.submission?.inputs?.euroOfficeHash;
  const row = await db.qdmsArtifact.findUnique({ where: { documentId } });
  if (
    !row?.bytes?.length ||
    row.bytes.length > 20 * 1024 * 1024 ||
    !fileHash ||
    (officeHash && officeHash !== fileHash) ||
    sha256(row.bytes) !== fileHash ||
    ((evidence?.submission || evidence?.fileProof) && fileProof(flow, row.fileName, fileHash) !== evidence.fileProof) ||
    (flow.storagePath && !flow.storagePath.endsWith('/' + row.fileName))
  )
    throw bad('Onaylı dosya doğrulanamadı.', 409, 'QDMS_FILE_MISMATCH');
  checkReceipt(flow, row.fileName);
  return { bytes: Buffer.from(row.bytes), fileName: row.fileName, sha256: fileHash };
}

// Donmuş dosya, canlı belge dışındaki başlıkları ve dosyaları da içerebilir.
// Bağ sonradan silinse bile ilk kapsamı ve güncel erişimi birlikte denetle.
export async function assertQdmsAccess(db, req, doc, flow, readers) {
  const { projectId, clearanceLevel, verificationEvidence: evidence } = flow;
  if (!evidence?.submission) {
    // Önceki sürümde kapsam listesi yok. Kullanılmış etiketi ilerletmeden doğrula.
    const source = await readSource(db, req, doc, evidence, { fixedLabel: flow.versionLabel });
    if (source.sourceHash !== flow.sourceHash || source.clearanceLevel > clearanceLevel) throw changed();
    for (const { entityType, data } of source.cap.items) {
      if (entityType !== 'externalLink' || !['requirement', 'testcase'].includes(data.outsideEntityType)) continue;
      if (readers.some((p) => !allowedTypes(p, 'read', data.outsideEntityType).includes(data.outsideType)))
        throw hidden();
    }
    return;
  }
  const { fileIds, templateId } = evidence.submission.inputs;
  // Prior submissions carry no appendix snapshot. Never enrich them with today's links.
  if (evidence.submission.appendices) {
    for (const permissions of new Set(readers)) {
      const now = await approvedAppendices(db, projectId, doc.id, clearanceLevel, permissions);
      if (stable(now) !== stable(evidence.submission.appendices)) throw changed();
    }
  }
  if (evidence.cmsHash !== (await cmsProof(db, doc))) throw changed();
  const scope = { projectId, clearanceLevel: { lte: clearanceLevel } };
  if (
    fileIds.length &&
    (await db.projectDocument.count({ where: { ...scope, id: { in: fileIds } } })) !== fileIds.length
  )
    throw hidden();
  if (templateId && !(await db.documentTemplate.count({ where: { ...scope, id: templateId } }))) throw hidden();
  for (const [kind, model] of [
    ['requirement', db.requirement],
    ['testcase', db.testCase],
  ]) {
    const external = evidence.submission.outside.filter(([type]) => type === kind);
    if (!external.length) continue;
    const allowed = readers.map((perms) => new Set(allowedTypes(perms, 'read', kind)));
    const readable = (type) => allowed.every((types) => types.has(type));
    if (external.some(([, , type]) => !readable(type))) throw hidden();
    for (let i = 0; i < external.length; i += 1000) {
      const ids = external.slice(i, i + 1000).map(([, id]) => id);
      const rows = await model.findMany({
        where: { ...scope, id: { in: ids }, deletedAt: null },
        select: { type: true },
      });
      if (rows.length !== ids.length || rows.some((row) => !readable(row.type))) throw hidden();
    }
  }
}

function approvalRecord(flow, revision) {
  const { taskId, sourceHash, fileHash, approverId, publisherId, verificationEvidence } = flow;
  return {
    decision: 'approved',
    taskId,
    sourceHash,
    fileHash,
    approverId,
    publisherId,
    revision,
    approvedAt: flow.approvedAt.toISOString(),
    signatureAt: flow.signatureAt?.toISOString() ?? null,
    templateId: flow.templateId ?? null,
    ...(verificationEvidence?.fileProof
      ? {
          fileProof: verificationEvidence.fileProof,
          reviewHash: sha256(stable(verificationEvidence.review)),
          cmsHash: verificationEvidence.cmsHash,
        }
      : {}),
  };
}

// computeItemsHash ile aynı sıralama ve JSON gösterimi. Büyük baseline'ı
// yeniden denemede tek bir diziye toplamadan iki özeti birlikte doğrula.
async function verifyFrozenItems(db, flow, snapshot) {
  const source = createHash('sha256').update('[');
  const all = createHash('sha256').update('[');
  let first = true;
  let firstSource = true;
  let lastType = '';
  let lastId = '';
  let lastRow = '';
  let meta;
  let integrity;
  for (;;) {
    const rows = await db.$queryRaw`
      SELECT i.id, i."entityType", i."entityId", i.data FROM "SnapshotItem" i
        JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
       WHERE s.id = ${snapshot.id} AND s."projectId" = ${flow.projectId}
         AND s."clearanceLevel" <= ${flow.clearanceLevel}
         AND (i."entityType" COLLATE "C", i."entityId" COLLATE "C", i.id) > (${lastType}, ${lastId}, ${lastRow})
       ORDER BY i."entityType" COLLATE "C", i."entityId" COLLATE "C", i.id LIMIT 500`;
    for (const { id, entityType, entityId, data } of rows) {
      if (lastType === entityType && lastId === entityId) throw mismatch();
      if (
        entityType === 'document' &&
        entityId === flow.documentId &&
        data.euroOfficeHash &&
        data.euroOfficeHash !== flow.fileHash
      )
        throw mismatch();
      lastRow = id;
      lastType = entityType;
      lastId = entityId;
      if (entityType === 'integrity') {
        if (entityId !== snapshot.id || integrity) throw mismatch();
        integrity = data;
        continue;
      }
      const value = stable([entityType, entityId, data]);
      all.update(first ? '' : ',').update(value);
      first = false;
      if (entityType === 'captureMeta') {
        if (entityId !== snapshot.id || meta) throw mismatch();
        meta = data;
      } else {
        source.update(firstSource ? '' : ',').update(value);
        firstSource = false;
      }
    }
    if (rows.length < 500) break;
  }
  const revision = flow.revision - (flow.stage === 'publishing' ? 1 : 0);
  if (
    integrity?.algorithm !== 'sha256' ||
    all.update(']').digest('hex') !== integrity.hash ||
    source.update(']').digest('hex') !== flow.sourceHash ||
    meta?.documentId !== flow.documentId ||
    meta.versionLabel !== flow.versionLabel ||
    meta.contentHash !== snapshot.contentHash ||
    stable(meta.qdms) !== stable(approvalRecord(flow, revision))
  )
    throw mismatch();
}

export async function verifyQdmsBaseline(db, flow) {
  if (!flow.baselineId || !flow.taskId || !flow.approvedAt || flow.approvedBy !== flow.approverId) throw mismatch();
  const snapshot = await db.projectSnapshot.findFirst({
    where: {
      id: flow.baselineId,
      projectId: flow.projectId,
      documentId: flow.documentId,
      documentVersionLabel: flow.versionLabel,
      scope: 'document',
      kind: 'baseline',
      isBaseline: true,
      createdBy: flow.publisherId,
      clearanceLevel: { lte: flow.clearanceLevel },
    },
    select: { id: true, contentHash: true },
  });
  if (!snapshot) throw mismatch();
  await verifyFrozenItems(db, flow, snapshot);
}

// An internal library entry has no remote task, upload path or receipt.
export async function publishLocalBaseline(tx, req, doc, flow) {
  return (await publishLocalVersion(tx, req, doc, flow)).baselineId;
}

export async function publishLocalVersion(tx, req, doc, flow) {
  const pid = projectOf(req, doc);
  const actor = actorOf(req);
  // Retain the approved review fingerprint in the immutable capture metadata.
  // A current capture cannot supply missing historical proof.
  const submittedHash = flow.localReview?.submittedHash;
  if (
    !flow.localReview ||
    flow.stage !== 'approved' ||
    flow.baselineId ||
    flow.documentId !== doc.id ||
    flow.approvedBy !== flow.approverId ||
    !flow.approvedAt ||
    req.projectAccess?.roleKey !== 'configuration_manager' ||
    actor === doc.ownerId ||
    actor === flow.approvedBy
  )
    throw mismatch();
  if (typeof submittedHash !== 'string' || !/^[a-f0-9]{64}$/.test(submittedHash)) throw changed();
  await assertBaselineManager(req, tx);
  const cover = await publicationCover(tx, doc);
  const source = await readSource(tx, req, doc, flow.verificationEvidence, {
    fixedLabel: flow.versionLabel,
    localWord: { cover, flow },
  });
  if (source.sourceHash !== flow.sourceHash || source.versionLabel !== flow.versionLabel) throw changed();
  const policy = await tx.project.findUniqueOrThrow({ where: { id: pid }, select: { baselineRequiresApproved: true } });
  // The existing label trigger checks both the authenticated actor and publisher.
  await tx.qdmsProcess.update({ where: { documentId: doc.id }, data: { publisherId: actor } });
  await tx.$queryRaw`SELECT set_config('gitsis.qdms_publish', ${doc.id}, true)`;
  const { snap } = await persistDocumentBaseline(tx, req, pid, [source.fresh], {
    name: `GİTSİS • ${doc.code} • ${flow.versionLabel}`,
    reason: 'Onaylanan doküman yayımlandı',
    versionLabel: flow.versionLabel,
    capture: source.cap,
    blocking: policy.baselineRequiresApproved,
    localApproval: {
      decision: 'approved',
      approvedBy: flow.approvedBy,
      approvedAt: flow.approvedAt.toISOString(),
      sourceHash: flow.sourceHash,
      submittedHash,
      revision: flow.revision,
      publisherId: actor,
    },
  });
  if (cover) await freezeWordPublication(tx, source, { ...flow, publisherId: actor }, snap, cover);
  return { baselineId: snap.id, publishedAt: snap.createdAt, hasWord: Boolean(cover) };
}

export async function createQdmsBaseline(tx, req, doc, flow) {
  const pid = projectOf(req, doc);
  const stored = await tx.qdmsProcess.findUnique({ where: { documentId: doc.id } });
  if (
    stored?.projectId !== pid ||
    stored.stage !== 'approved' ||
    flow?.stage !== 'approved' ||
    !stored.taskId ||
    !stored.versionLabel ||
    !stored.approverId ||
    stored.approvedBy !== stored.approverId ||
    !stored.approvedAt ||
    !/^[a-f0-9]{64}$/i.test(stored.fileHash) ||
    !/^[a-f0-9]{64}$/i.test(stored.sourceHash) ||
    ['sourceHash', 'versionLabel', 'taskId', 'fileHash'].some((key) => flow[key] !== stored[key]) ||
    ['projectId', 'documentId', 'revision', 'approverId'].some((key) => flow[key] != null && flow[key] !== stored[key])
  )
    throw mismatch();
  if (stored.publisherId !== actorOf(req) || (flow.publisherId && flow.publisherId !== stored.publisherId))
    throw bad('Yalnız atanmış konfigürasyon sorumlusu yayımlayabilir.', 403, 'QDMS_PUBLISHER_REQUIRED');
  await assertBaselineManager(req, tx);
  await checkedQdmsFile(tx, stored);
  if (stored.baselineId) {
    await verifyQdmsBaseline(tx, stored);
    return { baselineId: stored.baselineId };
  }

  const source = await readSource(tx, req, doc, stored.verificationEvidence);
  if (stored.sourceHash !== source.sourceHash || stored.versionLabel !== source.versionLabel) throw changed();
  if (source.fresh.euroOfficeHash && source.fresh.euroOfficeHash !== stored.fileHash) throw mismatch();
  const policy = await tx.project.findUnique({
    where: { id: pid },
    select: { baselineRequiresApproved: true },
  });
  if (!policy) throw bad('Proje bulunamadı.', 404, 'PROJECT_NOT_FOUND');
  const { versionLabel, sourceHash } = stored;
  const { snap } = await persistDocumentBaseline(tx, req, pid, [source.fresh], {
    name: `QDMS • ${source.fresh.code} • ${versionLabel} • ${sourceHash.slice(0, 12)}`,
    reason: 'QDMS sürecinde onaylanan dokümanın yayımlanması',
    versionLabel,
    capture: source.cap,
    qdms: approvalRecord(stored, stored.revision),
    blocking: policy.baselineRequiresApproved,
  });
  return { baselineId: snap.id };
}
