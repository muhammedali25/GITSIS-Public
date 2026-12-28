// ============================================================================
//  roundTrip.js — 7a (IP-7.8): WORD GIDIS-DONUS (dis inceleme).
//
//    GET  /spec-documents/:docId/roundtrip/export?baselineId=&lang=     kimlik isaretli .docx
//    GET  /spec-documents/:docId/roundtrip/exports                       disa aktarim kayitlari
//    POST /spec-documents/:docId/roundtrip/import   multipart file, mode=propose|apply, dryRun=true|false
//
//  Disa aktarim, belge kabinin sablonlu Word ciktisidir (docExport + templateExport) ve her ogeyi
//  bir icerik denetimiyle isaretler (docxRoundTrip.js basligi); disa aktarilan metinler
//  RoundTripExport satirinda saklanir. Geri alinan dosyada:
//    - degisen baslik / metin  -> varsayilan: DEGISIKLIK ONERISI (proposals.createProposalTx,
//      baseVersion = disa aktarim surumu); mode=apply ve yazma izni: normal guncelleme yolu.
//    - eklenen paragraf        -> varsayilan: onceki ogede "onerilen yeni gereksinim" yorum zinciri;
//      mode=apply (add_requirement + manage_documents): belgede onceki ogenin ardina yeni gereksinim.
//    - silinen blok            -> ASLA silinmez: ogede yorum zinciri (rapor).
//    - izlenen degisiklikler    -> kabul edilmis gorunum; yazarlar oneri gerekcesine yazilir.
//    - Word yorumlari          -> ogenin yorum zincirine.
//  Oge disa aktarimdan sonra aracta degistiyse (surum farkli) "stale" raporlanir, oneri acilmaz.
//
//  SECILI UYGULAMA (T2-B): kuru calisma her isleme kararli bir `opId`, planin tamamina `planHash`
//  verir. Gercek ice alma istege bagli `selectedOpIds` (JSON dizi) + `planHash` alir; sunucu plani
//  yeniden hesaplar, ozet uyusmuyorsa 409 ROUNDTRIP_PLAN_CHANGED doner ve hicbir sey yazmaz.
//  Secilmeyen uygulanabilir islem `not_selected` raporlanir; bayat / atlanan islem secilse de
//  yazilmaz. Iki alan da yoksa davranis onceki ile ayni (tum islemler).
// ============================================================================
import express from 'express';
import { createHash } from 'node:crypto';
import multer from 'multer';
import { uploadGate } from './uploadGate.js';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  authorNameOf,
  createRequirementTx,
  plainText,
} from './chainCommon.js';
import { exportDocumentHandler, wrap as exportWrap } from './docExport.js';
import { runExtractTask } from './extractWorker.js';
import { createProposalTx } from './proposals.js';
import { COMMENT_BODY_MAX, createThreadTx } from './threads.js';
import { loadItem, assertItemReadable } from './reviewCommon.js';
import { itemUpdater } from './itemUpdaters.js';
import { richPlainText } from './richText.js';
import { compareRevision, reviewDelta, unorderedFields } from './roundTripReview.js';
import { cleanRichText } from './sanitize.js';
import { placeItemNodeTx, ensureRulesAfterPlacementTx, loadDocument } from './specDocuments.js';
import { nextTdk28Ids } from './tdk28.js';
import { revisionDocumentForWrite, revisionPlacementType } from './revisionDocument.js';
import { currentModel, componentKeyOf } from './dataModel.js';
import { allowedTypes, permits, userPermissions } from './permissions.js';
import { reviewPermissionsFrom } from './systemRoles.js';
import { currentClearance } from './access.js';
import { containsRetainedRich, restoreRoundTripField, richMismatch, verifyRoundTripField } from './roundTripRich.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { assertReviewReasonTx, documentSubmittedTx } from './changeNotePolicy.js';
import { scopeReason } from './reason.js';
import { projectArchiveRefusal } from './adminPlus.js';
import { recomputeStatusesBulk } from './cascade.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 32 * 1024 * 1024, files: 1, fields: 10 },
});
const one = (req, res, next) =>
  uploadGate(req, res, () =>
    upload.single('file')(req, res, (err) =>
      err
        ? res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'Dosya yüklenemedi (en fazla 32 MB).' })
        : next(),
    ),
  );
const norm = (s) =>
  String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .trim();

const placementSelect = { id: true, parentNodeId: true, sortKey: true, kind: true };
const placementOf = (node) => node && JSON.stringify([node.id, node.parentNodeId, node.sortKey, node.kind]);

// Incoming tags identify candidate slots only. The readable document placement
// and the server-side export manifest determine the authorized set.
async function planImport(req, pid, doc, parsed) {
  // Older editors may remove custom properties. Only paired markers provide
  // an alternative lookup key. Never promote the file's own item/version list.
  const [first, last] = parsed.markers;
  const markerId = first?.kind === 'begin' && last?.kind === 'end' && first.id === last.id ? first.id : null;
  const exportId = parsed.customProps.GitsisRoundTripId || markerId;
  const richVersion = parsed.customProps.GitsisRichVersion;
  if (
    !exportId ||
    exportId.length > 128 ||
    (parsed.customProps.GitsisProjectId !== undefined && parsed.customProps.GitsisProjectId !== pid) ||
    (richVersion !== undefined && (richVersion !== '1' || parsed.customProps.GitsisProjectId !== pid))
  )
    throw bad('Bu dosyanın dışa aktarım kaydı doğrulanamadı.', 400, 'ROUNDTRIP_UNKNOWN');
  const exp = await prisma.roundTripExport.findFirst({ where: { id: exportId, projectId: pid } });
  if (!exp || !Array.isArray(exp.items) || !exp.items.length || exp.items.length !== exp.itemCount)
    throw bad('Bu dosyanın dışa aktarım kaydı bulunamadı.', 400, 'ROUNDTRIP_UNKNOWN');
  if (exp.items.length > 20000) throw bad('Dışa aktarım kaydı çok büyük.', 413, 'EXTRACT_LIMIT');
  if (exp.documentId !== doc.id)
    throw bad('Dosya başka bir belgeden dışa aktarılmış.', 400, 'ROUNDTRIP_WRONG_DOCUMENT');

  const exportsByItem = new Map(exp.items.map((item) => [`${item.kind}:${item.entityId}`, item]));
  if (exportsByItem.size !== exp.items.length) throw bad('Dışa aktarım kaydı tekil değil.', 400, 'ROUNDTRIP_UNKNOWN');
  const currentExport = Boolean(richVersion || exp.items.some((item) => item.rich));
  const alignedRegion =
    Boolean(exp) &&
    parsed.markers?.length === 2 &&
    parsed.markers[0].kind === 'begin' &&
    parsed.markers[0].id === exp.id &&
    parsed.markers[1].kind === 'end' &&
    parsed.markers[1].id === exp.id;
  const warnings = [...parsed.warnings];
  const expectedKeys = exp.items.flatMap(({ kind, entityId }) =>
    kind === 'requirement' ? [`title:${entityId}`, `text:${entityId}`] : [`${kind}:${entityId}`],
  );
  const allowedKeys = new Set(expectedKeys);
  const moved = unorderedFields(
    expectedKeys,
    parsed.entries.map((e) => `${e.kind}:${e.id}`),
  );
  if (moved.size) warnings.push('ROUNDTRIP_MOVED');
  if (!currentExport || exp.items.some((item) => item.rich && !item.rich.review)) warnings.push('ROUNDTRIP_LEGACY');
  if (parsed.bookmarkFallback) {
    // The DOCX index is untrusted. Require the complete original field order
    // and tag versions before planning any edits, additions or deletion reports.
    const expected = (exp?.items ?? []).flatMap((item) =>
      item.kind === 'requirement'
        ? [`title:${item.entityId}:${item.version ?? 0}`, `text:${item.entityId}:${item.version ?? 0}`]
        : [`${item.kind}:${item.entityId}:0`],
    );
    const fields = parsed.entries.filter((entry) => !['test', 'added'].includes(entry.kind));
    if (
      !alignedRegion ||
      fields.length !== expected.length ||
      fields.some(
        (entry, i) => entry.regionId !== exp.id || `${entry.kind}:${entry.id}:${entry.version}` !== expected[i],
      )
    )
      throw bad('Bu dosyanın dışa aktarım kaydı doğrulanamadı.', 400, 'ROUNDTRIP_UNKNOWN');
  }
  if (!alignedRegion) warnings.push('ROUNDTRIP_REGION_UNVERIFIED');

  const found = new Map();
  const repeats = new Set();
  for (const entry of parsed.entries) {
    if (entry.kind === 'added' || entry.kind === 'test') continue;
    const key = `${entry.kind}:${entry.id}`;
    if (!allowedKeys.has(key)) {
      warnings.push('ROUNDTRIP_UNKNOWN_FIELD');
      continue;
    }
    if (entry.ambiguous) repeats.add(key);
    if (found.has(key)) repeats.add(key);
    else found.set(key, entry);
  }
  const reqIds = exp.items.filter((item) => item.kind === 'requirement').map((item) => item.entityId);
  const nodeIds = (exp?.items ?? [])
    .filter((item) => ['heading', 'body'].includes(item.kind))
    .map((item) => item.entityId);
  const level = currentClearance() ?? 1;
  const perms = await userPermissions(prisma, req);
  const [requirements, nodes] = await Promise.all([
    reqIds.length
      ? prisma.requirement.findMany({
          where: {
            projectId: pid,
            id: { in: reqIds },
            type: { in: allowedTypes(perms, 'read', 'requirement') },
            documentNode: { is: { projectId: pid, documentId: doc.id, clearanceLevel: { lte: level } } },
          },
          select: {
            id: true,
            text_id: true,
            title: true,
            description: true,
            version: true,
            clearanceLevel: true,
            documentNode: { select: placementSelect },
          },
        })
      : [],
    nodeIds.length
      ? prisma.documentNode.findMany({
          where: {
            projectId: pid,
            documentId: doc.id,
            id: { in: nodeIds },
            kind: { in: ['heading', 'text', 'clause'] },
          },
          select: { ...placementSelect, heading: true, body: true, version: true, clearanceLevel: true },
        })
      : [],
  ]);
  // Plan sirasi kararli olsun (disa aktarim kaydi / dosya sirasi): satir tablodaki fiziksel
  // siraya gore degil, belgedeki siraya gore listelenir.
  const byOrder = (ids) => {
    const at = new Map(ids.map((id, i) => [id, i]));
    return (x, y) => at.get(x.id) - at.get(y.id);
  };
  requirements.sort(byOrder(reqIds));
  nodes.sort(byOrder(nodeIds));
  if (requirements.length + nodes.length !== exp.items.length) warnings.push('ROUNDTRIP_TARGET_UNAVAILABLE');
  const ops = [];
  const duplicates = [];
  const rationale = (entry) =>
    entry.authors?.length
      ? `Word gidiş-dönüşü (dış inceleme). İzlenen değişiklikler: ${entry.authors.join(', ')}.`
      : 'Word gidiş-dönüşü (dış inceleme).';
  const planField = async ({ base, kind, field, old, live, exported, current }) => {
    const key = `${kind}:${base.entityId}`;
    const entry = found.get(key);
    const skip = (reason, issues = []) =>
      ops.push({
        ...base,
        field,
        op: 'skip',
        reason,
        ...(issues.length ? { issues } : {}),
        ...(reason.startsWith('ROUNDTRIP_RICH') ? { richContent: reason } : {}),
      });
    if (!entry) return skip('ROUNDTRIP_MISSING_FIELD');
    if (repeats.has(key)) {
      duplicates.push({ kind, entityId: base.entityId });
      skip('ROUNDTRIP_DUPLICATE_FIELD');
      return;
    }
    if (moved.has(key)) return skip('ROUNDTRIP_MOVED');
    const recordedVersion = exported.version;
    const tagVersion = base.entityType === 'documentNode' ? 0 : (recordedVersion ?? 0);
    if (!alignedRegion || entry.regionId !== exp.id || entry.version !== tagVersion) {
      skip('ROUNDTRIP_RICH_UNVERIFIED');
      return;
    }
    const isRich = field === 'description' || field === 'body';
    if ((!isRich || !exported.rich) && (entry.unsupported || entry.atoms.length))
      return skip('ROUNDTRIP_RICH_UNVERIFIED');
    let html = entry.html;
    let changed = norm(entry.text) !== norm(old);
    let richProof;
    let delta = {};
    if (isRich && exported?.rich) {
      const reason = verifyRoundTripField(entry, exported.rich);
      if (reason) {
        skip(reason, reason === 'ROUNDTRIP_RICH_ATOM_MISMATCH' ? richMismatch(entry, exported.rich) : []);
        return;
      }
      delta = reviewDelta(exported.rich.review, entry.blocks);
      changed = entry.digest !== exported.rich.digest || delta.textChanged || delta.formatOnly;
      if (changed) {
        richProof = { entry, manifest: exported.rich };
        try {
          html = await restoreRoundTripField(prisma, pid, entry, exported.rich, {
            sourceHtml: live,
            perms,
            clearanceLevel: current.clearanceLevel,
          });
        } catch {
          skip('ROUNDTRIP_RICH_UNAVAILABLE');
          return;
        }
      }
    } else if (isRich && ((containsRetainedRich(live) && changed) || currentExport)) {
      skip('ROUNDTRIP_RICH_UNVERIFIED');
      return;
    }
    const version = recordedVersion || null;
    const sourceDigest = sha256(String(live ?? ''));
    const differs = isRich
      ? exported.rich?.sourceDigest
        ? exported.rich.sourceDigest !== sourceDigest
        : !exported.rich && norm(plainText(live)) !== norm(old)
      : norm(live) !== norm(old);
    const stale = !Number.isInteger(version) || version !== current.version || differs;
    if (!changed && differs) warnings.push('ROUNDTRIP_LOCAL_ONLY');
    const currentValue = isRich && changed ? richPlainText(live) : live;
    const placement = placementOf(current.documentNode ?? current);
    if (entry.commentIds.length && stale) warnings.push('ROUNDTRIP_COMMENT_UNBOUND');
    if (changed)
      ops.push({
        ...base,
        field,
        op: stale ? 'stale' : 'edit',
        oldValue: old,
        currentValue,
        currentVersion: current.version,
        comparison: compareRevision(old, currentValue, entry.text),
        placement,
        sourceDigest,
        ...delta,
        newValue: entry.text,
        html,
        baseVersion: version,
        rationale: rationale(entry),
        authors: entry.authors ?? [],
        commentIds: entry.commentIds,
        ...(richProof ? { richProof, richContent: 'preserved' } : {}),
      });
    if (!stale && entry.commentIds?.length)
      ops.push({ ...base, op: 'comments', placement, commentIds: entry.commentIds });
  };

  for (const row of requirements) {
    const exported = exportsByItem.get(`requirement:${row.id}`);
    const base = { entityType: 'requirement', entityId: row.id, code: row.text_id };
    if (!found.has(`title:${row.id}`) && !found.has(`text:${row.id}`)) {
      if (alignedRegion) ops.push({ ...base, op: 'deleted', placement: placementOf(row.documentNode) });
      continue;
    }
    await planField({
      base,
      kind: 'title',
      field: 'title',
      old: exported?.title ?? row.title,
      live: row.title,
      exported,
      current: row,
    });
    await planField({
      base,
      kind: 'text',
      field: 'description',
      old: exported?.text ?? plainText(row.description),
      live: row.description,
      exported,
      current: row,
    });
  }
  for (const node of nodes) {
    const kind = node.kind === 'heading' ? 'heading' : 'body';
    const exported = exportsByItem.get(`${kind}:${node.id}`);
    if (!exported) {
      warnings.push('ROUNDTRIP_TARGET_UNAVAILABLE');
      continue;
    }
    const base = { entityType: 'documentNode', entityId: node.id, code: doc.code };
    if (!found.has(`${kind}:${node.id}`)) {
      if (alignedRegion) ops.push({ ...base, op: 'deleted', field: kind, placement: placementOf(node) });
      continue;
    }
    await planField({ base, kind, field: kind, old: exported.text, live: node[kind], exported, current: node });
  }
  const allowedAnchors = new Map([
    ...requirements.map((row) => [`requirement:${row.id}`, row.documentNode]),
    ...nodes.map((node) => [`documentNode:${node.id}`, node]),
  ]);
  if (alignedRegion) {
    const unsafeAnchors = new Set(
      ops.filter((op) => op.op === 'skip' || op.op === 'deleted').map((op) => `${op.entityType}:${op.entityId}`),
    );
    for (const entry of parsed.entries.filter((row) => row.kind === 'added')) {
      if (
        entry.unsupported ||
        entry.atoms?.length ||
        unsafeAnchors.has(entry.after) ||
        (entry.after && !allowedAnchors.get(entry.after)) ||
        entry.regionId !== exp.id
      ) {
        ops.push({ op: 'skip', reason: 'ROUNDTRIP_RICH_UNVERIFIED', richContent: 'ROUNDTRIP_RICH_UNVERIFIED' });
      } else
        ops.push({
          op: 'added',
          text: entry.text,
          html: entry.html,
          after: entry.after,
          placement: placementOf(allowedAnchors.get(entry.after)),
          rationale: rationale(entry),
          authors: entry.authors ?? [],
          commentIds: entry.commentIds,
        });
    }
  }
  return { exp, ops, duplicates, warnings: [...new Set(warnings)] };
}

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
// Kararli bicim: anahtarlar sirali, tanimsiz alan yok (ayni girdi = ayni ozet).
const stable = (value) =>
  Array.isArray(value)
    ? `[${value.map(stable).join(',')}]`
    : value && typeof value === 'object'
      ? `{${Object.keys(value)
          .filter((key) => value[key] !== undefined)
          .sort()
          .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
          .join(',')}}`
      : JSON.stringify(value ?? null);
export const ROUNDTRIP_APPLICABLE_OPS = new Set(['edit', 'added', 'deleted', 'comments']);
const OP_ID_RE = /^[0-9a-f]{32}(?:-\d+)?$/;

// The file identifies the paragraph. Live placement belongs to plan validation
// only. Pass placement here solely to look up pre-upgrade operation markers.
const additionDigest = (op) => sha256(stable([op.text ?? null, op.html ?? null]));
function operationBase(op, exportId, placement, textDigest) {
  return sha256(
    stable({
      exportId,
      op: op.op,
      entityType: op.entityType,
      entityId: op.entityId,
      field: op.field,
      reason: op.reason,
      baseVersion: op.baseVersion,
      value: op.op === 'edit' || op.op === 'stale' ? sha256(stable([op.newValue ?? null, op.html ?? null])) : undefined,
      text: op.op === 'added' ? (textDigest ?? additionDigest(op)) : undefined,
      after: op.after,
      placement,
      commentIds: op.commentIds,
    }),
  ).slice(0, 32);
}

/**
 * Her isleme kararli `opId` ve plana `planHash` ekler. opId = disa aktarim kaydi + islem turu +
 * oge + alan + disa aktarim surumu + deger ozeti; ayni icerikli iki islem sira ekiyle ayrilir.
 * planHash = donen dosya icerigi + disa aktarim kaydi + islemlerin kararli bicimi (sirali opId'ler).
 */
function sealPlan(plan, fileBuffer, docId) {
  const seen = new Map();
  for (const op of plan.ops) {
    const base = operationBase(op, plan.exp?.id ?? null);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    op.opId = n ? `${base}-${n}` : base;
  }
  plan.planHash = sha256(
    stable({
      v: 1,
      documentId: docId,
      file: sha256(fileBuffer),
      exportRecord: plan.exp
        ? { id: plan.exp.id, documentId: plan.exp.documentId, items: sha256(stable(plan.exp.items ?? [])) }
        : null,
      ops: plan.ops.map((op) => sha256(stable([op.opId, op.placement, op.currentVersion, op.sourceDigest]))).sort(),
    }),
  );
  return plan;
}

/** Istek govdesindeki secimi okur; dosya cozumlenmeden once bicim hatalarini reddeder. */
function readSelection(body) {
  const rawIds = body?.selectedOpIds;
  const planHash = typeof body?.planHash === 'string' && body.planHash ? body.planHash : null;
  if (rawIds === undefined && !planHash) return null;
  if (planHash && !/^[0-9a-f]{64}$/.test(planHash)) throw bad('Plan özeti geçersiz.', 400, 'ROUNDTRIP_BAD_SELECTION');
  if (rawIds === undefined) return { planHash, ids: null };
  let ids = rawIds;
  if (typeof ids === 'string') {
    try {
      ids = JSON.parse(ids);
    } catch {
      throw bad('Seçim listesi okunamadı.', 400, 'ROUNDTRIP_BAD_SELECTION');
    }
  }
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string'))
    throw bad('Seçim listesi okunamadı.', 400, 'ROUNDTRIP_BAD_SELECTION');
  if (!planHash) throw bad('Seçili uygulama için plan özeti (planHash) gerekir.', 400, 'ROUNDTRIP_PLAN_HASH_REQUIRED');
  if (!ids.length) throw bad('İçe alınacak en az bir değişiklik seçin.', 400, 'ROUNDTRIP_EMPTY_SELECTION');
  if (ids.some((id) => !OP_ID_RE.test(id)))
    throw bad('Seçimde bu plana ait olmayan bir işlem var.', 400, 'ROUNDTRIP_UNKNOWN_OP');
  return { planHash, ids: new Set(ids) };
}

async function loadPlacedItem(tx, req, pid, docId, entityType, id) {
  const item = await loadItem(tx, pid, entityType, id);
  await assertItemReadable(req, item, tx);
  const placed =
    entityType === 'documentNode'
      ? item.documentId === docId && item.row
      : await tx.documentNode.findFirst({
          where: {
            projectId: pid,
            documentId: docId,
            [entityType === 'testcase' ? 'testCaseId' : 'requirementId']: id,
          },
          select: placementSelect,
        });
  if (!placed) throw bad('Belge öğesi bulunamadı.', 404, 'NOT_FOUND');
  return { item, placement: placed };
}

const proposedValueOf = (op) =>
  op.field === 'description' || op.field === 'body' ? cleanRichText(op.html || `<p>${op.newValue}</p>`) : op.newValue;

const hiddenEdit = () =>
  Object.assign(bad('Düzenleme için geçerli belge erişimi doğrulanamadı.', 403, 'PERMISSION_DENIED'), {
    hideSubject: true,
  });

// Importing an external review can create proposals, threads and a receipt even
// when no direct edit succeeds. Keep the pre-migration review default only for
// roles without the key. This check never replaces the per-operation write gates.
function assertReturnedWordAccess(req, doc, perms) {
  const review = Object.hasOwn(perms, 'review') ? perms : reviewPermissionsFrom(perms);
  if (
    permits(review, 'review') ||
    (doc.ownerId && doc.ownerId === req.auth?.userId) ||
    permits(perms, 'manage_documents') ||
    allowedTypes(perms, 'write', 'requirement').length
  )
    return;
  throw hiddenEdit();
}

// Every operation may have waited behind another project writer, including the
// final receipt. Never reuse the planning request's role or document state.
function importTx(req, pid, doc, exp, contentWrite, run) {
  return projectTx(pid, (tx) =>
    withDocxWriteScope(tx, req, pid, async (scoped) => {
      const perms = await userPermissions(tx, scoped);
      if (!permits(perms, 'read') || scoped.auth.clearanceLevel < doc.clearanceLevel) throw hiddenEdit();
      const project = await tx.project.findUnique({ where: { id: pid }, select: { archivedAt: true } });
      if (!project) throw hiddenEdit();
      if (project.archivedAt) throw projectArchiveRefusal();
      if (
        exp &&
        !(await tx.roundTripExport.findFirst({
          where: { id: exp.id, projectId: pid, documentId: doc.id },
          select: { id: true },
        }))
      )
        throw hiddenEdit();
      const current = await (
        contentWrite ? revisionDocumentForWrite(pid, doc.id, scoped, tx) : loadDocument(pid, doc.id, tx)
      ).catch((error) => {
        if (error.status === 404) throw hiddenEdit();
        throw error;
      });
      assertReturnedWordAccess(scoped, current, perms);
      // Baştaki denetimden sonra gönderilmiş olabilir. Otomatik not gerekçe yerine geçmez.
      if (contentWrite) await assertReviewReasonTx(tx, doc.id);
      return run(tx, scoped, current);
    }),
  );
}

const isContentOp = (op) => op.op === 'edit' || op.op === 'added';
const isReviewReasonError = (e) => e?.code === 'CHANGE_NOTE_REQUIRED' && e.extra?.policy === 'review';

/**
 * Bu dosya uygulanırsa gerekçe gerekir mi? Kilit almadan okunur, yazma sırasını etkilemez. Dokümana
 * yazamayan kişiye veya açık onay turunda sorulmaz, engel her zamanki gibi satır satır bildirilir.
 */
async function importReasonRequired(req, pid, doc, writes) {
  if (!writes || !(await documentSubmittedTx(prisma, doc.id))) return false;
  try {
    await revisionDocumentForWrite(pid, doc.id, req, prisma);
    return true;
  } catch (e) {
    if (!e?.status || e.status >= 500) throw e;
    return false;
  }
}

/** Gerekçe başta bir kez istenir, eksikse hiçbir paragraf yazılmaz. */
async function assertImportReason(req, pid, doc, plan, selected) {
  if (scopeReason()) return;
  const writes = plan.ops.some((op) => isContentOp(op) && (selected ? selected.has(op.opId) : !op.formatOnly));
  if (await importReasonRequired(req, pid, doc, writes))
    await importTx(req, pid, doc, plan.exp, false, (tx) => assertReviewReasonTx(tx, doc.id));
}

// Keep individual opIds and result order, but never commit the title before
// checking the description from the same selected requirement revision.
function selectedEdits(ops, selected) {
  const groups = new Map();
  for (const op of ops) {
    if (op.op !== 'edit' || op.entityType !== 'requirement') continue;
    if (selected ? !selected.has(op.opId) : op.formatOnly) continue;
    const key = `${op.entityId}:${op.baseVersion}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(op);
  }
  return groups;
}

function resultOf(op) {
  return {
    op: op.op,
    entityType: op.entityType || null,
    entityId: op.entityId || null,
    code: op.code || null,
    field: op.field || null,
    opId: op.opId,
    authors: Array.isArray(op.authors) ? op.authors : [],
    ...(op.issues ? { issues: op.issues } : {}),
    ...(op.richContent ? { richContent: op.richContent } : {}),
  };
}

const anchorChanged = () => bad('Ekleme konumu değişti. Önizlemeyi yenileyin.', 409, 'ROUNDTRIP_PLAN_CHANGED');

async function insertionAnchor(tx, scoped, pid, docId, ref) {
  if (!ref) return null;
  const [kind, id] = ref.split(':');
  if (!id || !['requirement', 'documentNode'].includes(kind)) throw anchorChanged();
  const { placement } = await loadPlacedItem(tx, scoped, pid, docId, kind, id).catch((error) => {
    if (error.status === 403 || error.status === 404) throw anchorChanged();
    throw error;
  });
  return placement;
}

// Older markers included the anchor's then-current position. Use only scoped
// move history to reconstruct candidate hashes, never as response data.
async function legacyPositions(tx, pid, exp, op) {
  if (!op.placement || !exp?.imports) return [];
  const [id, , , kind] = JSON.parse(op.placement);
  const moves = await tx.auditLog.findMany({
    where: { projectId: pid, entityType: 'document-node', entityId: id, action: 'NODE_MOVE' },
    select: { oldValue: true },
    take: 5001,
  });
  if (moves.length > 5000) throw bad('Konum geçmişi doğrulanamadı.', 409, 'ROUNDTRIP_TARGET_UNAVAILABLE');
  const positions = new Set([op.placement]);
  for (const move of moves) {
    try {
      const { parentNodeId, sortKey } = JSON.parse(move.oldValue);
      if (typeof sortKey === 'string') positions.add(placementOf({ id, parentNodeId, sortKey, kind }));
    } catch {
      // Ignore historical audit values that were not structured positions.
    }
  }
  return [...positions];
}

function legacyKeys(exp, scope, op, positions) {
  if (!positions.length) return [];
  const digest = additionDigest(op);
  return positions.map((placement) => {
    const identity = operationBase(op, exp.id, placement, digest) + op.opId.slice(32);
    return sha256(stable([scope, identity]));
  });
}

async function previousAddition(tx, pid, exp, scope, op) {
  const keys = legacyKeys(exp, scope, op, await legacyPositions(tx, pid, exp, op));
  if (!keys.length) return null;
  return tx.roundTripOperation.findFirst({ where: { projectId: pid, key: { in: keys } }, select: { resultId: true } });
}

// Read only receipts from the same import, closest source paragraph first.
// Never create or upgrade a marker for an unselected paragraph.
async function precedingAddition(tx, pid, exp, scope, chain) {
  const { pending, lastId } = chain;
  if (!pending.length) return lastId;
  const positions = await legacyPositions(tx, pid, exp, pending[0]);
  const batchSize = Math.max(1, Math.floor(1024 / (positions.length + 1)));
  for (let end = pending.length; end > 0; end -= batchSize) {
    const batch = pending.slice(Math.max(0, end - batchSize), end).reverse();
    // Bound the product of skipped paragraphs and historical positions, including failed attempts.
    chain.remainingKeys -= batch.length * (positions.length + 1);
    if (chain.remainingKeys < 0) throw bad('Konum geçmişi doğrulanamadı.', 409, 'ROUNDTRIP_TARGET_UNAVAILABLE');
    const keys = batch.flatMap((op) => [sha256(stable([scope, op.opId])), ...legacyKeys(exp, scope, op, positions)]);
    const rows = await tx.roundTripOperation.findMany({
      where: { projectId: pid, key: { in: keys } },
      select: { key: true, resultId: true },
    });
    const byKey = new Map(rows.map((row) => [row.key, row.resultId]));
    for (const key of keys) if (byKey.has(key)) return byKey.get(key);
  }
  return lastId;
}

// Each creation and its private marker commit together under the project lock.
// A new export or a different file is an independent import. Selection and the
// mutable plan hash must not change the identity of an already committed op.
async function createOnce(tx, projectId, scope, identity, create, legacy) {
  const key = sha256(stable([scope, identity]));
  const prior = await tx.roundTripOperation.findUnique({ where: { key } });
  if (prior) return { id: prior.resultId, replayed: true };
  const old = await legacy?.();
  const result = old ? { id: old.resultId, replayed: true } : await create();
  await tx.roundTripOperation.create({ data: { projectId, key, resultId: result.id } });
  return result;
}

async function executeImport(req, pid, doc, plan, parsed, { mode, fileName, selected = null, record }) {
  const results = new Map();
  const edits = mode === 'apply' ? selectedEdits(plan.ops, selected) : null;
  const includedComments = new Set(
    plan.ops.filter((op) => op.op === 'comments' && (!selected || selected.has(op.opId))).map((op) => op.commentIds),
  );
  const actor = actorOf(req);
  const scope = [pid, doc.id, actor, plan.exp?.id, sha256(req.file.buffer), mode];
  const createOp = (tx, op, create) =>
    createOnce(
      tx,
      pid,
      scope,
      op.opId,
      create,
      op.op === 'added' ? () => previousAddition(tx, pid, plan.exp, scope, op) : null,
    );
  const createThread = (tx, scoped, op, item, body) => {
    if (body.length > COMMENT_BODY_MAX) throw bad('Yorum çok uzun.', 400, 'ROUNDTRIP_COMMENT_LIMIT');
    return createOp(
      tx,
      op,
      async () =>
        (await createThreadTx(tx, scoped, pid, item, { body, clearanceLevel: plan.exp.clearanceLevel })).thread,
    );
  };
  const commentText = (ids) =>
    (ids || [])
      .map((id) => parsed.comments[id])
      .filter(Boolean)
      .map((c) => `${c.author}: ${c.text}`)
      .join('\n');
  // The audit describes the selection, not the number of successful writes.
  // An interrupted request must leave a receipt with its first committed write.
  const resultCount = plan.ops.length;
  const receipt = ['receipt', selected ? [...selected].sort() : null];
  let recorded = false;
  let replayed = false;
  let recomputePending = false;
  const transact = async (contentWrite, run) => {
    const result = await importTx(req, pid, doc, plan.exp, contentWrite, async (tx, scoped, current) => {
      const value = await run(tx, scoped, current);
      if (!recorded && !value.replayed) {
        await createOnce(tx, pid, scope, receipt, () => record(tx, scoped, current, resultCount));
      }
      return value;
    });
    if (result.replayed) replayed = true;
    else recorded = true;
    return result;
  };
  // Her çapa için son başarılı eklemeden sonraki adayları kaynak sırasıyla tut.
  // Önceki isteklerde yazılmış olanları yalnızca yeni eklemenin kilidi altında çöz.
  const additions = new Map();
  for (const op of plan.ops) {
    if (results.has(op)) continue;
    if (mode === 'apply' && op.op === 'added' && !additions.has(op.after))
      additions.set(op.after, { lastId: null, pending: [], remainingKeys: 20000 });
    const out = resultOf(op);
    const batch =
      op.op === 'edit' && op.entityType === 'requirement'
        ? (edits?.get(`${op.entityId}:${op.baseVersion}`) ?? [op])
        : [op];
    try {
      if (op.op === 'skip' || op.op === 'stale') {
        results.set(op, { ...out, status: 'skipped', reason: op.op === 'stale' ? 'STALE' : op.reason });
        continue;
      }
      // Secili uygulama: secilmeyen isleme yazma yok; acikca raporlanir.
      if (selected ? !selected.has(op.opId) : op.formatOnly) {
        if (mode === 'apply' && op.op === 'added') additions.get(op.after).pending.push(op);
        results.set(op, { ...out, status: 'not_selected' });
        continue;
      }
      if (op.op === 'edit') {
        const res = await transact(mode === 'apply', async (tx, scoped) => {
          const { item, placement } = await loadPlacedItem(tx, scoped, pid, doc.id, op.entityType, op.entityId).catch(
            (error) => {
              if (error.status === 404 || error.status === 403) throw hiddenEdit();
              throw error;
            },
          );
          if (op.baseVersion != null && item.version !== op.baseVersion)
            throw bad('Kayıt sürümü değişti.', 409, 'VERSION_CONFLICT');
          const body = {};
          for (const edit of batch) {
            if (
              placementOf(placement) !== edit.placement ||
              sha256(String(item.row[edit.field] ?? '')) !== edit.sourceDigest
            )
              throw anchorChanged();
            body[edit.field] = edit.richProof
              ? await restoreRoundTripField(tx, pid, edit.richProof.entry, edit.richProof.manifest, {
                  sourceHtml: item.row[edit.field],
                  perms: await userPermissions(tx, scoped),
                  clearanceLevel: item.clearanceLevel,
                })
              : proposedValueOf(edit);
          }
          if (mode === 'apply') {
            // The native updater enforces both role and additive document rights.
            if (op.baseVersion != null) body.expectedVersion = op.baseVersion;
            body.changeNote = scopeReason() ?? `Word gidiş-dönüşü: ${fileName}`.slice(0, 500);
            const r = await itemUpdater(op.entityType)(scoped, pid, op.entityId, body, {
              tx,
              documentId: doc.id,
              proposalLabel: 'Word gidis-donus',
              autoLink: false,
            });
            return { status: r.changed ? 'applied' : 'unchanged', post: r.post };
          }
          const comments = includedComments.has(op.commentIds) ? commentText(op.commentIds) : '';
          const rationale = `${op.rationale}${comments ? `\nWord yorumları:\n${comments}` : ''}`;
          if (rationale.length > 5000) throw bad('Yorum çok uzun.', 400, 'ROUNDTRIP_COMMENT_LIMIT');
          const p = await createOnce(tx, pid, scope, op.opId, () =>
            createProposalTx(tx, scoped, pid, item, {
              field: op.field,
              proposedValue: body[op.field],
              baseVersion: op.baseVersion ?? undefined,
              rationale,
            }),
          );
          if (p.replayed) return { status: 'unchanged', replayed: true };
          return { status: 'proposed', proposalId: p.id, proposalCode: `ONR-${p.seq}` };
        });
        for (const edit of batch)
          results.set(edit, {
            ...resultOf(edit),
            status: res.status,
            ...(res.replayed ? { replayed: true } : {}),
            ...(res.proposalId ? { proposalId: res.proposalId, proposalCode: res.proposalCode } : {}),
          });
        if (res.post) {
          try {
            await res.post();
            // Only a changed requirement runs a project-wide cascade. An
            // unchanged revision or a node's no-op post cannot clear a failure.
            if (op.entityType === 'requirement' && res.status === 'applied') recomputePending = false;
          } catch {
            // Content and history are durable. Retry the derived statuses only,
            // with current membership and archive state, never the item updater.
            try {
              await importTx(req, pid, doc, plan.exp, false, (tx, scoped) =>
                recomputeStatusesBulk(tx, pid, { actor: actorOf(scoped), inTransaction: true }),
              );
              recomputePending = false;
            } catch {
              recomputePending = true;
            }
          }
        }
        continue;
      }
      if (op.op === 'comments') {
        const text = commentText(op.commentIds);
        if (!text) {
          results.set(op, { ...out, status: 'skipped', reason: 'ROUNDTRIP_NO_COMMENT_TEXT' });
          continue;
        }
        const th = await transact(false, async (tx, scoped) => {
          const { item, placement } = await loadPlacedItem(tx, scoped, pid, doc.id, op.entityType, op.entityId);
          if (placementOf(placement) !== op.placement) throw anchorChanged();
          return createThread(tx, scoped, op, item, `Word yorumu (${fileName}):\n${text}`);
        });
        results.set(
          op,
          th.replayed
            ? { ...out, status: 'unchanged', replayed: true }
            : { ...out, status: 'commented', threadId: th.id },
        );
        continue;
      }
      if (op.op === 'deleted') {
        const th = await transact(false, async (tx, scoped) => {
          const { item, placement } = await loadPlacedItem(tx, scoped, pid, doc.id, op.entityType, op.entityId);
          if (placementOf(placement) !== op.placement) throw anchorChanged();
          return createThread(
            tx,
            scoped,
            op,
            item,
            `Dış incelemede (${fileName}) bu blok silinmiş. Kayıt silinmedi; gerekiyorsa elle değerlendirin.`,
          );
        });
        results.set(
          op,
          th.replayed
            ? { ...out, status: 'unchanged', replayed: true }
            : { ...out, status: 'reported', threadId: th.id },
        );
        continue;
      }
      if (op.op === 'added') {
        const [afterType, afterId] = String(op.after || '').split(':');
        if (mode === 'apply') {
          const chain = additions.get(op.after);
          const row = await transact(true, async (tx, scoped, current) => {
            const type =
              (await revisionPlacementType(tx, pid, current)) || currentModel().requirementTypes({ active: true })[0];
            if (!currentModel().isCreatableType('requirement', type))
              throw bad('Geçersiz gereksinim türü.', 400, 'INVALID_TYPE');
            await assertPerm(scoped, 'add_requirement', componentKeyOf('requirement', type));
            await assertPerm(scoped, 'read', componentKeyOf('requirement', type));
            await assertPerm(scoped, 'manage_documents');
            const anchor = await insertionAnchor(tx, scoped, pid, current.id, op.after);
            if (anchor && placementOf(anchor) !== op.placement) throw anchorChanged();
            const parentNodeId = anchor?.parentNodeId ?? null;
            const result = await createOp(tx, op, async () => {
              const previousId = await precedingAddition(tx, pid, plan.exp, scope, chain);
              const previous = previousId
                ? await insertionAnchor(tx, scoped, pid, current.id, `requirement:${previousId}`)
                : null;
              if (
                previous &&
                (previous.parentNodeId !== parentNodeId || (anchor && previous.sortKey <= anchor.sortKey))
              )
                throw anchorChanged();
              const project = await tx.project.findUniqueOrThrow({ where: { id: pid } });
              const author = await authorNameOf(scoped, tx);
              const created = await createRequirementTx(tx, pid, project, {
                type,
                textId: (await nextTdk28Ids(tx, pid, current))?.[0],
                description: cleanRichText(op.html),
                clearanceLevel: Math.max(current.clearanceLevel, plan.exp.clearanceLevel),
                author,
                actor,
                message: `Word gidiş-dönüşünde eklenen paragraftan yeni gereksinim (${fileName}).`,
              });
              await placeItemNodeTx(tx, pid, current, {
                kind: 'requirement',
                item: created,
                place: { parentNodeId, afterNodeId: previous?.id ?? anchor?.id, position: 'first' },
                actor,
              });
              // Belge haritasi: belgenin belge baglari icin madde kurallari (bag kurmayla ayni yetki).
              const { missingRules } = await ensureRulesAfterPlacementTx(tx, scoped, pid, current.id);
              return Object.assign(created, { missingRules });
            });
            if (!result.replayed) return result;
            // A receipt is not an access grant. Resolve the current placement
            // and code again, including type and classification restrictions.
            const { item, placement } = await loadPlacedItem(
              tx,
              scoped,
              pid,
              current.id,
              'requirement',
              result.id,
            ).catch((error) => {
              if (error.status === 403 || error.status === 404) throw hiddenEdit();
              throw error;
            });
            if (placement.parentNodeId !== parentNodeId) throw anchorChanged();
            return { ...result, text_id: item.code, missingRules: [] };
          });
          chain.lastId = row.id;
          chain.pending.length = 0;
          results.set(op, {
            ...out,
            op: 'added',
            status: row.replayed ? 'unchanged' : 'created',
            ...(row.replayed ? { replayed: true } : {}),
            entityType: 'requirement',
            entityId: row.id,
            code: row.text_id,
            text: op.text.slice(0, 300),
            ...(row.missingRules.length ? { missingRules: row.missingRules } : {}),
          });
          continue;
        }
        // Varsayilan: onceki ogede (yoksa belgenin ilk basligi / dugumunde) "onerilen yeni gereksinim" yorumu.
        const {
          target,
          th,
          replayed: alreadyProposed,
        } = await transact(false, async (tx, scoped) => {
          let target =
            afterType && afterId
              ? { entityType: afterType === 'testcase' ? 'testcase' : afterType, entityId: afterId }
              : null;
          if (!target) {
            const first = await tx.documentNode.findFirst({
              where: { documentId: doc.id },
              orderBy: { sortKey: 'asc' },
            });
            if (first) target = { entityType: 'documentNode', entityId: first.id };
          }
          if (!target) throw bad('Eklenen paragraf için bağlanacak öğe yok.', 400, 'NO_ANCHOR');
          const { item, placement } = await loadPlacedItem(tx, scoped, pid, doc.id, target.entityType, target.entityId);
          if (op.after && placementOf(placement) !== op.placement) throw anchorChanged();
          const thread = await createThread(
            tx,
            scoped,
            op,
            item,
            `Önerilen yeni gereksinim (Word gidiş-dönüşü, ${fileName}) — bu maddeden sonra:\n${op.text}`,
          );
          return { target, th: thread, replayed: thread.replayed };
        });
        if (alreadyProposed) {
          results.set(op, { ...out, status: 'unchanged', replayed: true });
          continue;
        }
        // Yorum zinciri `entityType/entityId` ogesinde acilir (anchor ayni ogeyi tasir, geriye uyum).
        results.set(op, {
          ...out,
          op: 'added',
          status: 'proposed',
          entityType: target.entityType,
          entityId: target.entityId,
          threadId: th.id,
          anchor: target,
          text: op.text.slice(0, 300),
        });
        continue;
      }
    } catch (e) {
      if (mode === 'apply' && op.op === 'added') additions.get(op.after).pending.push(op);
      if (['SESSION_REVOKED', 'PASSWORD_CHANGE_REQUIRED', 'PROJECT_ACCESS_DENIED', 'PROJECT_ARCHIVED'].includes(e.code))
        throw e;
      if (isReviewReasonError(e)) throw e;
      for (const failed of batch)
        results.set(failed, {
          ...(e.hideSubject || e.status === 404 ? { op: failed.op, opId: failed.opId } : resultOf(failed)),
          status: 'skipped',
          reason: typeof e.code === 'string' && /^[A-Z_]+$/.test(e.code) ? e.code : 'ERROR',
          ...(e.status < 500 && !e.hideSubject ? { message: String(e.message).slice(0, 300) } : {}),
        });
    }
  }
  // Even read-only replays must pass the final access and archive check.
  await importTx(req, pid, doc, plan.exp, false, async (tx, scoped, current) => {
    if (!recorded && !replayed) await record(tx, scoped, current, results.size);
  });
  if (recomputePending) plan.warnings.push('ROUNDTRIP_RECOMPUTE_PENDING');
  return plan.ops.map((op) => results.get(op)).filter(Boolean);
}

export function roundTripRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/spec-documents/:docId/roundtrip/export',
    exportWrap(async (req, res) => {
      await loadDocument(req.params.pid, req.params.docId);
      req.query = { ...req.query, documentId: req.params.docId, format: 'docx', layout: 'paragraph' };
      if (req.query.template === 'none') delete req.query.template;
      req.gitsisRoundTrip = true;
      await exportDocumentHandler(req, res);
    }),
  );

  r.get(
    '/spec-documents/:docId/roundtrip/exports',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const doc = await loadDocument(req.params.pid, req.params.docId);
      const rows = await prisma.roundTripExport.findMany({
        where: { projectId: req.params.pid, documentId: doc.id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          baselineId: true,
          itemCount: true,
          imports: true,
          lastImportAt: true,
          createdBy: true,
          createdAt: true,
          clearanceLevel: true,
        },
        take: 100,
      });
      res.json({ data: rows });
    }),
  );

  r.post(
    '/spec-documents/:docId/roundtrip/import',
    one,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const doc = await loadDocument(pid, req.params.docId);
      assertReturnedWordAccess(req, doc, await userPermissions(prisma, req));
      if (!req.file?.buffer?.length || !/\.docx$/i.test(req.file.originalname || ''))
        throw bad('Gidiş-dönüş için dışa aktarılmış .docx dosyasını seçin.', 400, 'INVALID_FILE');
      if (
        (req.body?.mode !== undefined && !['apply', 'propose'].includes(req.body.mode)) ||
        (req.body?.dryRun !== undefined && !['true', 'false'].includes(req.body.dryRun))
      )
        throw bad('İçe aktarma seçimi geçersiz.', 400, 'ROUNDTRIP_BAD_SELECTION');
      const mode = req.body?.mode === 'apply' ? 'apply' : 'propose';
      const dryRun = String(req.body?.dryRun) === 'true';
      const selection = dryRun ? null : readSelection(req.body);
      let parsed;
      try {
        parsed = await runExtractTask(
          'docx-roundtrip',
          { buffer: new Uint8Array(req.file.buffer) },
          { timeoutMs: 120_000, maxMemoryMb: 1024 },
        );
      } catch (e) {
        throw bad(
          'Word dosyası okunamadı veya desteklenen sınırı aşıyor.',
          e.status === 413 ? 413 : 400,
          e.code === 'EXTRACT_LIMIT' ? 'EXTRACT_LIMIT' : 'INVALID_FILE',
        );
      }
      res.set('Cache-Control', 'no-store');
      const plan = sealPlan(await planImport(req, pid, doc, parsed), req.file.buffer, doc.id);
      if (selection) {
        // Plan yeniden hesaplandi; kullanicinin gordugu plan degilse HICBIR sey yazilmaz.
        if (selection.planHash !== plan.planHash)
          throw bad(
            'Plan değişti; kuru çalıştırmayı yenileyip seçimi yeniden yapın. Hiçbir şey yazılmadı.',
            409,
            'ROUNDTRIP_PLAN_CHANGED',
          );
        if (selection.ids) {
          const known = new Set(plan.ops.map((op) => op.opId));
          if ([...selection.ids].some((id) => !known.has(id)))
            throw bad('Seçimde bu plana ait olmayan bir işlem var.', 400, 'ROUNDTRIP_UNKNOWN_OP');
        }
      }
      const applicable = plan.ops.filter((op) => ROUNDTRIP_APPLICABLE_OPS.has(op.op));
      const selectionCounts = selection?.ids
        ? {
            selected: applicable.filter((op) => selection.ids.has(op.opId)).length,
            notSelected: applicable.filter((op) => !selection.ids.has(op.opId)).length,
            notApplicable: plan.ops.length - applicable.length,
          }
        : null;
      const summary = {
        exportId: plan.exp?.id ?? null,
        exportRecord: Boolean(plan.exp),
        trackedChanges: parsed.trackedChanges,
        region: parsed.region,
        warnings: plan.warnings,
        duplicates: plan.duplicates,
        review: {
          skipped: plan.ops.filter((o) => o.op === 'skip').length,
          conflicts: plan.ops.filter((o) => o.comparison === 'conflict').length,
          formatting: plan.ops.filter((o) => o.formatOnly).length,
        },
        counts: {
          edited: plan.ops.filter((o) => o.op === 'edit').length,
          stale: plan.ops.filter((o) => o.op === 'stale').length,
          added: plan.ops.filter((o) => o.op === 'added').length,
          deleted: plan.ops.filter((o) => o.op === 'deleted').length,
          comments: plan.ops.filter((o) => o.op === 'comments').length,
        },
      };
      if (dryRun)
        return res.json({
          ...summary,
          mode,
          dryRun: true,
          reasonRequired: await importReasonRequired(req, pid, doc, plan.ops.some(isContentOp)),
          planHash: plan.planHash,
          changes: plan.ops.map(
            ({ html: _h, richProof: _proof, placement: _placement, sourceDigest: _digest, ...o }) => o,
          ),
        });
      if (mode === 'apply') await assertImportReason(req, pid, doc, plan, selection?.ids ?? null);
      const record = async (tx, scoped, current, resultCount) => {
        if (plan.exp)
          await tx.roundTripExport.update({
            where: { id: plan.exp.id },
            data: { imports: { increment: 1 }, lastImportAt: new Date() },
          });
        return audit(tx, pid, {
          action: 'ROUNDTRIP_IMPORT',
          entityType: 'spec-document',
          entityId: doc.id,
          textId: current.code,
          actor: actorOf(scoped),
          newValue: auditValue({
            mode,
            exportId: plan.exp?.id ?? null,
            counts: summary.counts,
            results: resultCount,
            // Yalniz sayilar; secilen islemlerin icerigi ya da kimligi yazilmaz.
            ...(selectionCounts ? { selection: selectionCounts } : {}),
          }),
          message:
            `Word gidiş-dönüş dosyası içe alındı (${req.file.originalname}, ${mode}): ${summary.counts.edited} duzenleme, ${summary.counts.added} ekleme, ${summary.counts.deleted} silinen blok.` +
            (selectionCounts
              ? ` Seçili uygulama: ${selectionCounts.selected} seçildi, ${selectionCounts.notSelected} seçilmedi.`
              : ''),
        });
      };
      const results = await executeImport(req, pid, doc, plan, parsed, {
        mode,
        fileName: req.file.originalname,
        selected: selection?.ids ?? null,
        record,
      });
      res.json({
        ...summary,
        mode,
        dryRun: false,
        ...(selectionCounts ? { selection: selectionCounts } : {}),
        results,
      });
    }),
  );

  return r;
}
