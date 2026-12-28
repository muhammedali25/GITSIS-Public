// ============================================================================
//  itemOps.js — 2b-2: ogeyi COGALT (K-4, 3.5.11) ve gereksinimden DOGRULAYAN TEST
//  olustur (3.5.13, "Ilgili madde olustur" menusunun test adimi).
//
//  POST /api/projects/:pid/items/duplicate
//    { entityType: 'requirement'|'testcase', ids: [...], dryRun?: bool,
//      options?: { titleMode: 'suffix'|'prefix'|'none', titleText?, keepParent?: bool (varsayilan true),
//                  placeInDocument?: bool (varsayilan true),
//                  copyLinks?: 'none'|'satisfies'|'verifies'|'all' (varsayilan 'none') } }
//    -> { batchId, dryRun, results:[{ sourceId, sourceTextId, id?, textId?, title, status, ... }] }
//
//  POST /api/projects/:pid/requirements/:id/verifying-test
//    { title?, description?, verificationMethod?, preconditions?, steps?, type?,
//      documentId, parentNodeId?, afterNodeId? }
//    -> 201 { test, link, node }   (test + belge maddesi + Verifies bağı tek işlemde)
//
//  Kurallar:
//   - YENI kod daima yeni uretilir (kod / Parca No asla kopyalanmaz; invariant 3).
//   - Onay durumu sifirdir (Pending, kilitsiz); surum/gecmis yeniden baslar; kopyalandigi madde
//     `copied_from` ozniteligine ve CREATE + DUPLICATE denetim satirlarina yazilir.
//   - Gizlilik kaynaktan DUSUK olamaz. Kaynak belge alani (sourceDocument*) kopyalanmaz.
//   - Agac ustu ve birincil Satisfies bagi yalniz hierarchy.js uzerinden (createRequirementTx).
//   - Her oge kendi transaction'inda (proje kilidi altinda); biri basarisizsa digerleri korunur.
// ============================================================================
import express from 'express';
import { randomUUID } from 'node:crypto';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  assertPerm,
  hasPerm,
  isProjectLead,
  authorNameOf,
  createRequirementTx,
  labelOf,
  UUID_RE,
  plannedMethodKeys,
} from './chainCommon.js';
import { VERIFICATION_METHOD } from './constants.js';
import { componentKeyOf, currentModel, TREE_LINK_TYPE, VERIFICATION_LINK_TYPE } from './dataModel.js';
import { validateLink } from './logic.js';
import { COPIED_FROM_KEY, ensureCopiedFromDef, prepareNewTestCase, createTestCaseTx } from './itemCreate.js';
import { assertNodeKindAllowed, loadDocumentForWrite, placeItemNodeTx } from './specDocuments.js';
import { nextTdk28Ids } from './tdk28.js';
import { recomputeStatusesBulk } from './cascade.js';
import { bulkBatchStore, batchTag } from './batchContext.js';
import { skipReasonOf } from './bulkEdit.js';
import { assertClearance } from './access.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { loadMapItemLinks } from './mapItemLinks.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { scopeReason } from './reason.js';

export const DUPLICATE_MAX = 100;
const needsReason = (e) => e?.code === 'CHANGE_NOTE_REQUIRED';
/** Deneme yazimini geri alir. */
class ProbeRollback extends Error {}
const ENTITY = ['requirement', 'testcase'];
// Kimlik niteligindeki oznitelikler kopyalanmaz (musteri maddesine ozgu).
const NOT_COPIED_ATTRS = new Set(['external_id', 'section_no', 'clause_no']);
const DEFAULT_SUFFIX = ' (kopya)';
const DEFAULT_PREFIX = 'Kopya: ';
const METHOD_OF_PLANNED = {
  T: VERIFICATION_METHOD.TEST,
  A: VERIFICATION_METHOD.ANALYSIS,
  D: VERIFICATION_METHOD.DEMONSTRATION,
  I: VERIFICATION_METHOD.INSPECTION,
};

/** Kopya basligi: adlandirma kurali (prefix / suffix / none). Bos baslik bos kalir. */
export function duplicateTitle(title, opts = {}) {
  const t = String(title || '');
  if (!t.trim()) return '';
  const mode = opts.titleMode || 'suffix';
  if (mode === 'none') return t;
  const text =
    typeof opts.titleText === 'string' ? opts.titleText : mode === 'prefix' ? DEFAULT_PREFIX : DEFAULT_SUFFIX;
  return mode === 'prefix' ? `${text}${t}` : `${t}${text}`;
}

/** Gereksinim tipini dogrulayabilen ILK (rutbe sirasiyla) aktif test tipi (yoksa null) — 1b: modelden. */
export function verifyingTestTypeFor(reqType, model = currentModel()) {
  return model.verifyingTestTypeFor(reqType);
}

async function linkTx(tx, req, pid, from, to, type, actor) {
  const component = (r) => componentKeyOf(r.kind === 'test' ? 'testcase' : 'requirement', r.node.type);
  for (const end of [from, to]) {
    if (!(await hasPerm(req, 'read', component(end)))) return { ok: false, code: 'NOT_FOUND', error: 'Uç okunamıyor.' };
    if (end.node.locked && !isProjectLead(req))
      return { ok: false, code: 'LOCKED_ENDPOINT', error: 'Bağlantı ucu kilitli.' };
  }
  const check = validateLink(from.node, to.node, type, to.kind, currentModel(), {
    fromKind: from.kind,
    forCreate: true,
  });
  if (!check.ok) return check;
  const checkMap = await loadMapItemLinks(tx, pid, [from.node.id, to.node.id]);
  const mapped = checkMap(from.node.id, to.node.id, type);
  if (!mapped.ok) return mapped;
  const dup = await tx.traceabilityLink.findFirst({
    where: { projectId: pid, fromId: from.node.id, toId: to.node.id, type },
  });
  if (dup) return { ok: true, link: dup, existed: true };
  await assertItemReviewReasonTx(tx, [from.node.id, to.node.id]);
  const link = await tx.traceabilityLink.create({
    data: { projectId: pid, fromId: from.node.id, toId: to.node.id, type, createdBy: actor },
  });
  await audit(tx, pid, {
    action: 'LINK',
    entityType: 'link',
    entityId: link.id,
    textId: `${from.node.text_id} -> ${to.node.text_id}`,
    actor,
    message: `Bağlantı kuruldu: ${from.node.text_id} «${type}» ${to.node.text_id}.${
      bulkBatchStore.getStore() ? ` ${batchTag(bulkBatchStore.getStore().batchId)}` : ''
    }`,
  });
  return { ok: true, link };
}

/** Kaynak ogenin belgedeki dugumu varsa ve izin varsa kopyayi hemen arkasina yerlestirir. */
async function copyTarget(tx, req, pid, kind, src) {
  const node = await tx.documentNode.findFirst({
    where: { projectId: pid, kind, ...(kind === 'testItem' ? { testCaseId: src.id } : { requirementId: src.id }) },
  });
  if (!node) return { placed: false };
  if (!(await hasPerm(req, 'manage_documents'))) return { placed: false, denied: true };
  const doc = await loadDocumentForWrite(pid, node.documentId, req, tx);
  const textId = (await nextTdk28Ids(tx, pid, doc, { test: kind === 'testItem' }))?.[0];
  return { doc, node, kind, textId };
}

async function placeAfterOriginal(tx, pid, target, copy, actor) {
  if (!target.doc) return target;
  const { doc, node, kind } = target;
  const n = await placeItemNodeTx(tx, pid, doc, {
    kind,
    item: copy,
    place: { parentNodeId: node.parentNodeId, afterNodeId: node.id },
    actor,
  });
  return { placed: true, documentId: doc.id, documentCode: doc.code, nodeId: n.id };
}

async function assertCopyAccess(tx, req, pid, entityType, source, parent) {
  const component = componentKeyOf(entityType, source.type);
  await assertPerm(req, 'read', component);
  await assertPerm(req, entityType === 'requirement' ? 'add_requirement' : 'add_test', component);
  const current = await (entityType === 'requirement' ? tx.requirement : tx.testCase).findFirst({
    where: { id: source.id, projectId: pid, version: source.version, type: source.type },
  });
  if (!current || current.parentId !== source.parentId || current.clearanceLevel !== source.clearanceLevel)
    throw bad('Kaynak madde değişti. Yenileyin.', 409, 'SOURCE_SCOPE_CHANGED');
  if (!parent) return;
  await assertPerm(req, 'link_satisfies', component);
  const p = await tx.requirement.findFirst({ where: { id: parent.id, projectId: pid } });
  if (!p) throw bad('Üst gereksinim bulunamadı.', 404, 'NOT_FOUND');
  await assertPerm(req, 'read', componentKeyOf('requirement', p.type));
  if (p.locked && !isProjectLead(req)) throw bad('Üst gereksinim kilitli.', 403, 'LOCKED_PARENT');
  if (!currentModel().isPrimaryParentType(p.type, source.type))
    throw bad('Geçersiz üst gereksinim.', 400, 'INVALID_PARENT_TYPE');
}

async function duplicateOne(req, pid, entityType, id, options, { dryRun, probe }) {
  const actor = actorOf(req);
  const isReq = entityType === 'requirement';
  const copyLinks = options.copyLinks || 'none';
  const wantSatisfies = copyLinks === 'satisfies' || copyLinks === 'all';
  const wantVerifies = copyLinks === 'verifies' || copyLinks === 'all';
  const keepParent = options.keepParent !== false;
  const placeInDocument = options.placeInDocument !== false;

  const src = await (isReq ? prisma.requirement : prisma.testCase).findFirst({ where: { id, projectId: pid } });
  if (!src) throw bad(`${isReq ? 'Gereksinim' : 'Test'} bulunamadı.`, 404, 'NOT_FOUND');
  await assertPerm(req, 'read', componentKeyOf(entityType, src.type));
  await assertPerm(req, isReq ? 'add_requirement' : 'add_test', componentKeyOf(entityType, src.type));
  const title = duplicateTitle(src.title, options);
  const base = { sourceId: src.id, sourceTextId: src.text_id, title, type: src.type };

  let parent = null;
  if (isReq && keepParent && src.parentId) {
    parent = await prisma.requirement.findFirst({ where: { id: src.parentId, projectId: pid } });
    if (!parent) throw bad('Üst gereksinim bulunamadı ya da üst gereksinime erişiminiz yok.', 404, 'NOT_FOUND');
    await assertPerm(req, 'read', componentKeyOf('requirement', parent.type));
    await assertPerm(req, 'link_satisfies', componentKeyOf('requirement', src.type));
    if (parent.locked && !isProjectLead(req))
      throw bad(`Üst gereksinim "${parent.text_id}" onaylandı ve kilitli.`, 403, 'LOCKED_PARENT');
  }
  assertClearance(src.clearanceLevel);
  if (dryRun) return { ...base, status: 'will_create', parentTextId: parent?.text_id ?? null };

  const author = await authorNameOf(req);
  const project = isReq ? await prisma.project.findUnique({ where: { id: pid } }) : null;
  let counts = { satisfies: 0, verifies: 0, skipped: 0 };
  const write = async (tx, req) => {
    await assertCopyAccess(tx, req, pid, entityType, src, parent);
    await ensureCopiedFromDef(tx, pid, actor);
    const attrs = Object.fromEntries(Object.entries(src.attributes || {}).filter(([k]) => !NOT_COPIED_ATTRS.has(k)));
    attrs[COPIED_FROM_KEY] = src.text_id;
    let copy;
    let placement = { placed: false };
    const target = placeInDocument ? await copyTarget(tx, req, pid, isReq ? 'requirement' : 'testItem', src) : null;
    const place = async (row) => {
      if (target) placement = await placeAfterOriginal(tx, pid, target, row, actor);
    };
    if (isReq) {
      copy = await createRequirementTx(
        tx,
        pid,
        project,
        {
          type: src.type,
          textId: target?.textId,
          title,
          description: src.description,
          field: src.field,
          attributes: attrs,
          parent,
          clearanceLevel: src.clearanceLevel,
          componentId: src.componentId,
          plannedVerificationMethod: src.plannedVerificationMethod,
          author,
          actor,
          message: `Yeni gereksinim (${src.text_id} kopyası): "${labelOf({ ...src, title })}" (${src.type}).`,
        },
        place,
      );
    } else {
      copy = await createTestCaseTx(tx, pid, {
        type: src.type,
        textId: target?.textId,
        title,
        description: src.description,
        field: src.field,
        attributes: attrs,
        verificationMethod: src.verificationMethod,
        preconditions: src.preconditions,
        steps: src.steps,
        clearanceLevel: src.clearanceLevel,
        author,
        actor,
        message: `Yeni test senaryosu (${src.text_id} kopyası): "${labelOf({ ...src, title })}" (${src.type}).`,
      });
      await place(copy);
    }
    await audit(tx, pid, {
      action: 'DUPLICATE',
      entityType,
      entityId: copy.id,
      textId: copy.text_id,
      actor,
      field: 'copiedFrom',
      oldValue: src.text_id,
      newValue: copy.text_id,
      message: `Çoğaltıldı: ${src.text_id} -> ${copy.text_id}.${
        bulkBatchStore.getStore() ? ` ${batchTag(bulkBatchStore.getStore().batchId)}` : ''
      }`,
    });

    // Bag kopyalama: kopyanin bagi YENI ogeden kurulur; yetki/kilit/kural uymayan atlanir (sayilir).
    if (isReq && wantSatisfies) {
      const ups = await tx.traceabilityLink.findMany({
        where: { projectId: pid, toId: src.id, type: TREE_LINK_TYPE },
      });
      for (const l of ups) {
        if (l.fromId === src.parentId) continue; // keepParent=false ise eski üstü yeniden ekleme.
        const fromReq = await tx.requirement.findFirst({ where: { id: l.fromId, projectId: pid } });
        if (!fromReq || (fromReq.locked && !isProjectLead(req))) {
          counts.skipped += 1;
          continue;
        }
        if (!(await hasPerm(req, 'link_satisfies', componentKeyOf('requirement', copy.type)))) {
          counts.skipped += 1;
          continue;
        }
        const r = await linkTx(
          tx,
          req,
          pid,
          { kind: 'requirement', node: fromReq },
          { kind: 'requirement', node: copy },
          TREE_LINK_TYPE,
          actor,
        );
        if (r.ok && !r.existed) counts.satisfies += 1;
        else counts.skipped += 1;
      }
    }
    if (wantVerifies) {
      if (isReq) {
        const tests = await tx.traceabilityLink.findMany({
          where: { projectId: pid, fromId: src.id, type: VERIFICATION_LINK_TYPE },
        });
        for (const l of tests) {
          const t = await tx.testCase.findFirst({ where: { id: l.toId, projectId: pid } });
          if (!t || !(await hasPerm(req, 'link_verifies', componentKeyOf('testcase', t.type)))) {
            counts.skipped += 1;
            continue;
          }
          const r = await linkTx(
            tx,
            req,
            pid,
            { kind: 'requirement', node: copy },
            { kind: 'test', node: t },
            VERIFICATION_LINK_TYPE,
            actor,
          );
          if (r.ok && !r.existed) counts.verifies += 1;
          else counts.skipped += 1;
        }
      } else {
        const reqs = await tx.traceabilityLink.findMany({
          where: { projectId: pid, toId: src.id, type: VERIFICATION_LINK_TYPE },
        });
        for (const l of reqs) {
          const rq = await tx.requirement.findFirst({ where: { id: l.fromId, projectId: pid } });
          if (
            !rq ||
            (rq.locked && !isProjectLead(req)) ||
            !(await hasPerm(req, 'link_verifies', componentKeyOf('testcase', copy.type)))
          ) {
            counts.skipped += 1;
            continue;
          }
          const r = await linkTx(
            tx,
            req,
            pid,
            { kind: 'requirement', node: rq },
            { kind: 'test', node: copy },
            VERIFICATION_LINK_TYPE,
            actor,
          );
          if (r.ok && !r.existed) counts.verifies += 1;
          else counts.skipped += 1;
        }
      }
    }
    if (probe) throw new ProbeRollback();
    return { copy, placement };
  };
  const created = await projectTx(pid, (tx) => withDocxWriteScope(tx, req, pid, (fresh) => write(tx, fresh)));
  if (counts.satisfies || counts.verifies) await recomputeStatusesBulk(prisma, pid, { actor });
  return {
    ...base,
    status: 'created',
    id: created.copy.id,
    textId: created.copy.text_id,
    links: counts,
    placement: created.placement,
  };
}

// ---------------------------------------------------------------------------
//  Asama 6 kalanlari (c): ALT AGACLA cogaltma (options.includeSubtree).
//  Kok + gorunur tum torunlar TEK transaction'da (proje kilidi) kopyalanir:
//  yeni kodlar idGen ile, agac ustu + birincil Satisfies bagi hierarchy.js ile
//  (createRequirementTx; kopyanin ustu kopyalanan ustun KOPYASI), belge yeri
//  istege bagli (her kopya ozgununun ardina), bag kopyalama istege bagli (alt
//  agac icindeki ek Satisfies baglari kopyalara eslenir). Tek denetim partisi
//  (DUPLICATE satirlari + DUPLICATE_SUBTREE ozeti, ayni batchId).
//  Sinirlar: SUBTREE_MAX oge (413/400 SUBTREE_TOO_LARGE), derinlik maxDepth
//  (varsayilan 20, en cok 50; SUBTREE_TOO_DEEP). Alt agacta gorunmeyen (gizli)
//  oge varsa 403 HIDDEN_DESCENDANTS (kismi kopya uretilmez).
// ---------------------------------------------------------------------------
export const SUBTREE_MAX = Math.max(1, Number(process.env.DUPLICATE_SUBTREE_MAX) || 500);

async function collectSubtree(pid, root, maxDepth) {
  const nodes = [{ row: root, depth: 0 }];
  let frontier = [root.id];
  for (let depth = 1; frontier.length; depth++) {
    const kids = await prisma.requirement.findMany({
      where: { projectId: pid, parentId: { in: frontier } },
      orderBy: { text_id: 'asc' },
    });
    // Gizli cocuk (istek kapsami disinda kalan) var mi? Ham sayim gizlilikten bagimsiz.
    const raw = await prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM "Requirement"
      WHERE "projectId" = ${pid} AND "parentId" = ANY(${frontier}::text[]) AND "deletedAt" IS NULL`;
    if (raw[0].n > kids.length)
      throw bad(
        'Alt ağaçta erişemediğiniz öğeler olduğu için alt ağaçla çoğaltma yapılamıyor.',
        403,
        'HIDDEN_DESCENDANTS',
      );
    if (!kids.length) break;
    if (depth > maxDepth)
      throw bad(`Alt ağaç derinliği sınırı (${maxDepth}) aşıldı.`, 400, 'SUBTREE_TOO_DEEP', { maxDepth });
    for (const k of kids) nodes.push({ row: k, depth });
    if (nodes.length > SUBTREE_MAX)
      throw bad(`Alt ağaç en fazla ${SUBTREE_MAX} öğe olabilir.`, 400, 'SUBTREE_TOO_LARGE', { max: SUBTREE_MAX });
    frontier = kids.map((k) => k.id);
  }
  return nodes;
}

async function duplicateSubtree(req, pid, id, options, { dryRun, probe, batchId }) {
  const actor = actorOf(req);
  const keepParent = options.keepParent !== false;
  const placeInDocument = options.placeInDocument !== false;
  const copyLinks = options.copyLinks || 'none';
  const wantSatisfies = copyLinks === 'satisfies' || copyLinks === 'all';
  const wantVerifies = copyLinks === 'verifies' || copyLinks === 'all';
  const maxDepth = Math.min(Math.max(Number.parseInt(options.maxDepth, 10) || 20, 1), 50);
  const root = await prisma.requirement.findFirst({ where: { id, projectId: pid } });
  if (!root) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
  const nodes = await collectSubtree(pid, root, maxDepth);
  for (const n of nodes) {
    await assertPerm(req, 'read', componentKeyOf('requirement', n.row.type));
    await assertPerm(req, 'add_requirement', componentKeyOf('requirement', n.row.type));
    assertClearance(n.row.clearanceLevel);
  }
  let rootParent = null;
  if (keepParent && root.parentId) {
    rootParent = await prisma.requirement.findFirst({ where: { id: root.parentId, projectId: pid } });
    if (!rootParent) throw bad('Üst gereksinim bulunamadı ya da üst gereksinime erişiminiz yok.', 404, 'NOT_FOUND');
    await assertPerm(req, 'read', componentKeyOf('requirement', rootParent.type));
    await assertPerm(req, 'link_satisfies', componentKeyOf('requirement', root.type));
    if (rootParent.locked && !isProjectLead(req))
      throw bad(`Üst gereksinim "${rootParent.text_id}" onaylandı ve kilitli.`, 403, 'LOCKED_PARENT');
  }
  const base = {
    sourceId: root.id,
    sourceTextId: root.text_id,
    title: duplicateTitle(root.title, options),
    type: root.type,
    subtree: { items: nodes.length, depth: Math.max(...nodes.map((n) => n.depth)) },
  };
  if (dryRun) return { ...base, status: 'will_create', parentTextId: rootParent?.text_id ?? null };
  const author = await authorNameOf(req);
  const project = await prisma.project.findUnique({ where: { id: pid } });
  const counts = { satisfies: 0, verifies: 0, skipped: 0 };
  const write = async (tx, req) => {
    await ensureCopiedFromDef(tx, pid, actor);
    const map = new Map(); // ozgun id -> kopya
    const subtreeIds = new Set(nodes.map((n) => n.row.id));
    const placements = [];
    for (const { row: src } of nodes) {
      const attrs = Object.fromEntries(Object.entries(src.attributes || {}).filter(([k]) => !NOT_COPIED_ATTRS.has(k)));
      attrs[COPIED_FROM_KEY] = src.text_id;
      const parent = src.id === root.id ? rootParent : map.get(src.parentId);
      await assertCopyAccess(tx, req, pid, 'requirement', src, parent);
      const title = src.id === root.id ? duplicateTitle(src.title, options) : src.title;
      const target = placeInDocument ? await copyTarget(tx, req, pid, 'requirement', src) : null;
      const copy = await createRequirementTx(
        tx,
        pid,
        project,
        {
          type: src.type,
          textId: target?.textId,
          title,
          description: src.description,
          field: src.field,
          attributes: attrs,
          parent,
          clearanceLevel: src.clearanceLevel,
          componentId: src.componentId,
          plannedVerificationMethod: src.plannedVerificationMethod,
          author,
          actor,
          message: `Yeni gereksinim (${src.text_id} kopyası, alt ağaç ${root.text_id}): "${labelOf({ ...src, title })}" (${src.type}).`,
        },
        async (row) => {
          if (!target) return;
          const pl = await placeAfterOriginal(tx, pid, target, row, actor);
          if (pl.placed) placements.push({ sourceId: src.id, ...pl });
        },
      );
      map.set(src.id, copy);
      await audit(tx, pid, {
        action: 'DUPLICATE',
        entityType: 'requirement',
        entityId: copy.id,
        textId: copy.text_id,
        actor,
        field: 'copiedFrom',
        oldValue: src.text_id,
        newValue: copy.text_id,
        message: `Çoğaltıldı (alt ağaç ${root.text_id}): ${src.text_id} -> ${copy.text_id}. ${batchTag(batchId)}`,
      });
    }
    if (wantSatisfies || wantVerifies) {
      for (const { row: src } of nodes) {
        const copy = map.get(src.id);
        if (wantSatisfies) {
          const ups = await tx.traceabilityLink.findMany({
            where: { projectId: pid, toId: src.id, type: TREE_LINK_TYPE },
          });
          for (const l of ups) {
            if (l.fromId === src.parentId) continue; // birincil bag hierarchy.js ile kuruldu
            const fromId = subtreeIds.has(l.fromId) ? map.get(l.fromId).id : l.fromId;
            const fromReq = await tx.requirement.findFirst({ where: { id: fromId, projectId: pid } });
            if (
              !fromReq ||
              (fromReq.locked && !isProjectLead(req)) ||
              !(await hasPerm(req, 'link_satisfies', componentKeyOf('requirement', copy.type)))
            ) {
              counts.skipped += 1;
              continue;
            }
            const r = await linkTx(
              tx,
              req,
              pid,
              { kind: 'requirement', node: fromReq },
              { kind: 'requirement', node: copy },
              TREE_LINK_TYPE,
              actor,
            );
            if (r.ok && !r.existed) counts.satisfies += 1;
            else counts.skipped += 1;
          }
        }
        if (wantVerifies) {
          const tests = await tx.traceabilityLink.findMany({
            where: { projectId: pid, fromId: src.id, type: VERIFICATION_LINK_TYPE },
          });
          for (const l of tests) {
            const t = await tx.testCase.findFirst({ where: { id: l.toId, projectId: pid } });
            if (!t || !(await hasPerm(req, 'link_verifies', componentKeyOf('testcase', t.type)))) {
              counts.skipped += 1;
              continue;
            }
            const r = await linkTx(
              tx,
              req,
              pid,
              { kind: 'requirement', node: copy },
              { kind: 'test', node: t },
              VERIFICATION_LINK_TYPE,
              actor,
            );
            if (r.ok && !r.existed) counts.verifies += 1;
            else counts.skipped += 1;
          }
        }
      }
    }
    const rootCopy = map.get(root.id);
    await audit(tx, pid, {
      action: 'DUPLICATE_SUBTREE',
      entityType: 'requirement',
      entityId: rootCopy.id,
      textId: rootCopy.text_id,
      actor,
      oldValue: root.text_id,
      newValue: JSON.stringify({ items: nodes.length, links: counts }),
      message: `Alt ağaçla çoğaltıldı: ${root.text_id} -> ${rootCopy.text_id} (${nodes.length} öğe). ${batchTag(batchId)}`,
    });
    if (probe) throw new ProbeRollback();
    return { map, placements };
  };
  const out = await projectTx(pid, (tx) => withDocxWriteScope(tx, req, pid, (fresh) => write(tx, fresh)));
  if (counts.satisfies || counts.verifies) await recomputeStatusesBulk(prisma, pid, { actor });
  const rootCopy = out.map.get(root.id);
  return {
    ...base,
    status: 'created',
    id: rootCopy.id,
    textId: rootCopy.text_id,
    links: counts,
    placement: out.placements.find((p) => p.sourceId === root.id) || { placed: false },
    copies: nodes.map(({ row, depth }) => ({
      sourceId: row.id,
      sourceTextId: row.text_id,
      id: out.map.get(row.id).id,
      textId: out.map.get(row.id).text_id,
      parentId: out.map.get(row.id).parentId,
      depth,
    })),
  };
}

/** Secim gonderilmis bir dokumana dokunabilir mi? Kaba bakistir, kesin yaniti deneme yazimi verir. */
function mayNeedReason(pid, ids) {
  return projectTx(pid, async (tx) => {
    const rows = await tx.requirement.findMany({
      where: { projectId: pid, id: { in: ids } },
      select: { parentId: true },
    });
    const links = await tx.traceabilityLink.findMany({
      where: { projectId: pid, OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] },
      select: { fromId: true, toId: true },
    });
    try {
      await assertItemReviewReasonTx(tx, [
        ...ids,
        ...rows.map((r) => r.parentId),
        ...links.flatMap((l) => [l.fromId, l.toId]),
      ]);
      return false;
    } catch (e) {
      if (needsReason(e)) return true;
      throw e;
    }
  });
}

export function itemOpsRouter() {
  const r = express.Router({ mergeParams: true });

  r.post(
    '/items/duplicate',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      if (!ENTITY.includes(b.entityType))
        throw bad('entityType değeri requirement veya testcase olmalıdır.', 400, 'INVALID_FIELD');
      const ids = Array.isArray(b.ids) ? [...new Set(b.ids.filter((x) => typeof x === 'string' && x))] : [];
      if (!ids.length) throw bad('En az bir öğe seçin.', 400, 'INVALID_FIELD');
      if (ids.length > DUPLICATE_MAX)
        throw bad(`Tek istekte en fazla ${DUPLICATE_MAX} öğe çoğaltılabilir.`, 400, 'BULK_TOO_LARGE');
      const o = b.options && typeof b.options === 'object' ? b.options : {};
      if (o.titleMode !== undefined && !['suffix', 'prefix', 'none'].includes(o.titleMode))
        throw bad('titleMode değeri suffix, prefix veya none olmalıdır.', 400, 'INVALID_FIELD');
      if (o.titleText !== undefined && (typeof o.titleText !== 'string' || o.titleText.length > 60))
        throw bad('titleText en fazla 60 karakter uzunluğunda bir metin olmalıdır.', 400, 'INVALID_FIELD');
      if (o.copyLinks !== undefined && !['none', 'satisfies', 'verifies', 'all'].includes(o.copyLinks))
        throw bad('copyLinks değeri none, satisfies, verifies veya all olmalıdır.', 400, 'INVALID_FIELD');
      const dryRun = b.dryRun === true;
      const batchId = b.batchId && UUID_RE.test(b.batchId) ? b.batchId : randomUUID();
      const results = [];
      const subtree = o.includeSubtree === true;
      if (subtree && b.entityType !== 'requirement')
        throw bad('includeSubtree yalnızca gereksinimlerde kullanılabilir.', 400, 'INVALID_FIELD');
      // Alt agacla cogaltmada secili baska bir kokun alt agacindaki secim atlanir (cift kopya olmaz).
      const covered = new Set();
      if (subtree) {
        const sel = new Set(ids);
        for (const id of ids) {
          let cur = await prisma.requirement.findFirst({ where: { id, projectId: pid }, select: { parentId: true } });
          for (let i = 0; cur?.parentId && i < 60; i++) {
            if (sel.has(cur.parentId)) {
              covered.add(id);
              break;
            }
            cur = await prisma.requirement.findFirst({
              where: { id: cur.parentId, projectId: pid },
              select: { parentId: true },
            });
          }
        }
      }
      const duplicate = (id, probe = false) =>
        bulkBatchStore.run({ batchId }, () =>
          subtree
            ? duplicateSubtree(req, pid, id, o, { dryRun, probe, batchId })
            : duplicateOne(req, pid, b.entityType, id, o, { dryRun, probe }),
        );
      // Her oge ayri islemde yazilir. Gerekce gerekiyorsa ilk oge yazilmadan once sorulur; yetki, kilit
      // ya da gizlilik nedeniyle zaten atlanacak oge gerekce istetmez.
      if (!dryRun && ids.length > 1 && !scopeReason() && (subtree || (await mayNeedReason(pid, ids))))
        for (const id of ids) {
          if (covered.has(id)) continue;
          await duplicate(id, true).catch((e) => {
            if (needsReason(e)) throw e;
          });
        }
      for (const id of ids) {
        if (covered.has(id)) {
          results.push({
            sourceId: id,
            status: 'skipped',
            code: 'IN_SELECTED_SUBTREE',
            message: 'Öğe, seçili başka bir kökün alt ağacında.',
          });
          continue;
        }
        try {
          results.push(await duplicate(id));
        } catch (e) {
          if (needsReason(e)) throw e;
          const why = skipReasonOf(e);
          const row = await (b.entityType === 'requirement' ? prisma.requirement : prisma.testCase)
            .findFirst({ where: { id, projectId: pid }, select: { text_id: true } })
            .catch(() => null);
          results.push({ sourceId: id, sourceTextId: row?.text_id ?? null, status: 'skipped', ...why });
        }
      }
      res.status(dryRun ? 200 : 201).json({
        batchId,
        dryRun,
        counts: {
          total: results.length,
          created: results.filter((x) => x.status === 'created').length,
          willCreate: results.filter((x) => x.status === 'will_create').length,
          skipped: results.filter((x) => x.status === 'skipped').length,
        },
        results,
      });
    }),
  );

  r.post(
    '/requirements/:id/verifying-test',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const actor = actorOf(req);
      const requirement = await prisma.requirement.findFirst({ where: { id: req.params.id, projectId: pid } });
      if (!requirement) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
      await assertPerm(req, 'read', componentKeyOf('requirement', requirement.type));
      const model = currentModel();
      const defaultType = verifyingTestTypeFor(requirement.type, model);
      if (!defaultType)
        throw bad(`"${requirement.type}" için doğrulayan test türü yok.`, 400, 'NO_VERIFYING_TEST_TYPE');
      // 1b: birden fazla test tipi bu gereksinimi dogrulayabiliyorsa istemci secebilir.
      const type =
        b.type !== undefined &&
        model.isCreatableType('test', b.type) &&
        model.ruleFor(VERIFICATION_LINK_TYPE, requirement.type, b.type)
          ? b.type
          : defaultType;
      if (b.type !== undefined && b.type !== type)
        throw bad(`“${requirement.type}” yalnızca “${type}” ile doğrulanabilir.`, 400, 'INVALID_TYPE');
      if (requirement.locked && !isProjectLead(req))
        throw bad(
          'Onaylanarak kilitlenen gereksinime yalnızca Proje Yürütücüsü bağlantı ekleyebilir.',
          403,
          'APPROVAL_LOCKED',
        );
      await assertPerm(req, 'link_verifies', componentKeyOf('testcase', type));

      let doc = null;
      let docType = null;
      if (b.documentId) {
        await assertPerm(req, 'manage_documents');
        // Yazma yolu: belge yaşam döngüsü kilidi / durum rolü ve tipin düğüm kuralı burada da geçerlidir.
        doc = await loadDocumentForWrite(pid, b.documentId, req);
        docType = await prisma.documentType.findUnique({
          where: { projectId_key: { projectId: pid, key: doc.typeKey } },
        });
        assertNodeKindAllowed(docType, 'testItem');
      }
      const spec = await prepareNewTestCase(
        req,
        pid,
        docType,
        {
          title: b.title != null ? b.title : requirement.title ? `Doğrulama: ${requirement.title}` : '',
          description: b.description,
          field: b.field,
          clearanceLevel: requirement.clearanceLevel,
          verificationMethod:
            b.verificationMethod !== undefined
              ? b.verificationMethod
              : // Cok degerli planda ilk test karsiligi olan yontem (C'nin test karsiligi yoktur).
                (plannedMethodKeys(requirement.plannedVerificationMethod)
                  .map((k) => METHOD_OF_PLANNED[k])
                  .find(Boolean) ?? VERIFICATION_METHOD.TEST),
          preconditions: b.preconditions,
          steps: b.steps,
          type,
        },
        { defaultType: type },
      );
      const author = await authorNameOf(req);
      if (!doc) throw bad('Doğrulayan test için hedef belge gerekir.', 400, 'DOCUMENT_LINK_REQUIRED');
      const write = async (tx, req) => {
        await assertPerm(req, 'manage_documents');
        await assertPerm(req, 'add_test', componentKeyOf('testcase', type));
        await assertPerm(req, 'link_verifies', componentKeyOf('testcase', type));
        const current = await tx.requirement.findFirst({ where: { id: requirement.id, projectId: pid } });
        if (!current) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
        await loadDocumentForWrite(pid, doc.id, req, tx);
        await assertItemReviewReasonTx(tx, [current.id]);
        const test = await createTestCaseTx(tx, pid, {
          ...spec,
          textId: (await nextTdk28Ids(tx, pid, doc, { test: true }))?.[0],
          clearanceLevel: Math.max(spec.clearanceLevel ?? 1, current.clearanceLevel),
          author,
          actor,
          message: `Yeni test senaryosu: "${labelOf(spec)}" (${spec.type}) — ${requirement.text_id} için doğrulayan test.`,
        });
        const node = await placeItemNodeTx(tx, pid, doc, {
          kind: 'testItem',
          item: test,
          place: { parentNodeId: b.parentNodeId || null, afterNodeId: b.afterNodeId || undefined },
          actor,
        });
        const l = await linkTx(
          tx,
          req,
          pid,
          { kind: 'requirement', node: current },
          { kind: 'test', node: test },
          VERIFICATION_LINK_TYPE,
          actor,
        );
        if (!l.ok) throw bad(l.error, 400, l.code || 'INVALID_LINK');
        return { test, link: l.link, node };
      };
      const out = await projectTx(pid, (tx) => withDocxWriteScope(tx, req, pid, (fresh) => write(tx, fresh)));
      await recomputeStatusesBulk(prisma, pid, { actor });
      res.status(201).json({
        test: {
          id: out.test.id,
          text_id: out.test.text_id,
          title: out.test.title,
          type: out.test.type,
          version: out.test.version,
        },
        link: { id: out.link.id, fromId: out.link.fromId, toId: out.link.toId, type: out.link.type },
        node: out.node ? { id: out.node.id, documentId: out.node.documentId } : null,
      });
    }),
  );

  return r;
}
