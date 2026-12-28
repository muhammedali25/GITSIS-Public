// ============================================================================
//  derivation.js — Faz 1 (IP-1.6): belgeden belgeye turetme + kapsama raporu.
//
//  POST /api/projects/:pid/derivations
//    Bir ya da birden çok kaynak gereksinimden hedef belgede
//    alt gereksinim(ler) olusturur. Tek transaction, proje kilidi altinda:
//    kayit + hedef belge dugumu + agac ustu / birincil Satisfies (hierarchy.js
//    createRequirementTx -> ensurePrimaryLinkTx) + ek Satisfies baglari
//    (coktan-bire) + DERIVE denetim satiri (ayni batchId).
//      mode 'each'     : her kaynak icin `count` alt gereksinim (birden-coka)
//      mode 'combined' : tum kaynaklari karsilayan TEK alt gereksinim (coktan-bire)
//  GET /api/projects/:pid/coverage/documents?sourceDocumentId=&targetDocumentId=
//    Belge cifti icin: turetilmemis kaynak maddeler, kaynagi olmayan (yetim)
//    hedef maddeler ve sayilar. targetDocumentId yoksa: herhangi bir alt madde.
//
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
  auditValue,
  assertPerm,
  isProjectLead,
  authorNameOf,
  createRequirementTx,
  normalizePlannedMethod,
  plainText,
} from './chainCommon.js';
import { isValidClearanceLevel } from './constants.js';
import { documentRequirementIds } from './tdk28.js';
import { componentKeyOf, currentModel, TREE_LINK_TYPE } from './dataModel.js';
import { validateLink, validateParentType } from './logic.js';
import { cleanRichText } from './sanitize.js';
import { assertClearance } from './access.js';
import { userPermissions, permits } from './permissions.js';
import {
  siblings,
  assertParent,
  buildOutline,
  loadDocumentNodes,
  loadDocumentForWrite,
  ensureRulesAfterPlacementTx,
} from './specDocuments.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { assertMapItemLink } from './mapItemLinks.js';
import { keyAfter, keyBetween } from './sortKey.js';
import { assertReviewReasonTx } from './changeNotePolicy.js';
import { assertItemReviewReasonTx } from './placementHistory.js';

export const DERIVE_MAX_SOURCES = 200;
export const DERIVE_MAX_CHILDREN = 500;
export const COVERAGE_LIST_MAX = 2000;
export function defaultDerivedType(sourceType, model = currentModel()) {
  return model.isCreatableType('requirement', sourceType) && model.isPrimaryParentType(sourceType, sourceType)
    ? sourceType
    : null;
}

async function linkSatisfiesTx(tx, pid, from, to, actor, batchId) {
  const exists = await tx.traceabilityLink.findFirst({
    where: { projectId: pid, fromId: from.id, toId: to.id, type: TREE_LINK_TYPE },
  });
  if (exists) return false;
  await assertMapItemLink(tx, pid, from.id, to.id, TREE_LINK_TYPE);
  const link = await tx.traceabilityLink.create({
    data: { projectId: pid, fromId: from.id, toId: to.id, type: TREE_LINK_TYPE, createdBy: actor },
  });
  await audit(tx, pid, {
    action: 'LINK',
    entityType: 'link',
    entityId: link.id,
    textId: `${from.text_id} -> ${to.text_id}`,
    actor,
    message: `Bağlantı kuruldu (türetme [${batchId.slice(0, 8)}]): ${from.text_id} «Satisfies» ${to.text_id}.`,
  });
  return true;
}

export function derivationRouter() {
  const r = express.Router({ mergeParams: true });

  r.post(
    '/derivations',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const ids = b.sourceRequirementIds;
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > DERIVE_MAX_SOURCES ||
        !ids.every((x) => typeof x === 'string')
      )
        throw bad(
          `sourceRequirementIds listesi 1 ile ${DERIVE_MAX_SOURCES} arasında kaynak gereksinim kimliği içermelidir.`,
          400,
          'INVALID_FIELD',
        );
      const mode = b.mode ?? 'each';
      if (!['each', 'combined'].includes(mode))
        throw bad("mode değeri 'each' veya 'combined' olmalıdır.", 400, 'INVALID_FIELD');
      const count = b.count == null ? 1 : Number(b.count);
      if (!Number.isInteger(count) || count < 1 || count > 20)
        throw bad('count değeri 1 ile 20 arasında olmalıdır.', 400, 'INVALID_FIELD');
      const derive = async (tx, req) => {
        const sources = await tx.requirement.findMany({ where: { projectId: pid, id: { in: [...new Set(ids)] } } });
        if (sources.length !== new Set(ids).size)
          throw bad('Kaynak gereksinimlerden biri bulunamadı.', 404, 'NOT_FOUND');
        const ordered = ids.filter((x, i) => ids.indexOf(x) === i).map((id) => sources.find((s) => s.id === id));
        for (const t of new Set(sources.map((s) => s.type)))
          await assertPerm(req, 'read', componentKeyOf('requirement', t));
        if (!b.targetDocumentId) throw bad('Türetme için hedef belge gerekir.', 400, 'DOCUMENT_LINK_REQUIRED');
        await assertPerm(req, 'manage_documents');
        const doc = await loadDocumentForWrite(pid, String(b.targetDocumentId), req, tx);
        const model = currentModel();
        const type = b.type || defaultDerivedType(ordered[0].type, model);
        if (!model.isCreatableType('requirement', type))
          throw bad('Geçersiz hedef gereksinim türü.', 400, 'INVALID_TYPE');
        await assertPerm(req, 'add_requirement', componentKeyOf('requirement', type));
        // Bag izinleri: Satisfies (cocugun ya da kaynagin bileseni) — server.js kuraliyla ayni.
        const perms = await userPermissions(tx, req);
        const childComp = componentKeyOf('requirement', type);
        for (const s of ordered) {
          // Bilinmeyen/gecersiz tip cifti izin denetiminden ONCE 400 (Y-11 ile ayni ilke).
          const v = validateLink(s, { id: '__new__', type }, TREE_LINK_TYPE, 'requirement', model, {
            fromKind: 'requirement',
            forCreate: true,
          });
          if (!v.ok) throw bad(`${s.text_id}: ${v.error}`, 400, 'INVALID_DERIVATION');
          const ok =
            permits(perms, 'link_satisfies', childComp) ||
            permits(perms, 'link_satisfies', componentKeyOf('requirement', s.type));
          if (!ok) throw bad('Satisfies bağlantısı kurma yetkiniz yok (link_satisfies).', 403, 'PERMISSION_DENIED');
          if (s.locked && !isProjectLead(req))
            throw bad(
              `Kaynak “${s.text_id}” onaylandı ve kilitli. Bu kaynaktan yalnızca Proje Yürütücüsü gereksinim türetebilir.`,
              403,
              'LOCKED_PARENT',
            );
        }
        const groups =
          mode === 'combined' ? [ordered] : ordered.flatMap((s) => Array.from({ length: count }, () => [s]));
        if (groups.length > DERIVE_MAX_CHILDREN)
          throw bad(`Tek istekte en fazla ${DERIVE_MAX_CHILDREN} gereksinim türetilir.`, 400, 'INVALID_FIELD');
        const items = Array.isArray(b.items) ? b.items : null;
        if (items && items.length !== groups.length)
          throw bad(
            `items listesi, türetilecek gereksinim sayısı kadar öğe içermelidir (${groups.length}).`,
            400,
            'INVALID_FIELD',
          );
        let componentId = doc?.componentId ?? null;
        if (b.componentId !== undefined) {
          if (b.componentId === null || b.componentId === '') componentId = null;
          else {
            const c = await tx.component.findFirst({
              where: { id: String(b.componentId), projectId: pid },
              select: { id: true },
            });
            if (!c) throw bad('Bileşen bulunamadı.', 404, 'COMPONENT_NOT_FOUND');
            componentId = c.id;
          }
        }
        const planned = normalizePlannedMethod(b.plannedVerificationMethod) ?? null;
        const specs = groups.map((g, i) => {
          const it = items?.[i] && typeof items[i] === 'object' ? items[i] : {};
          for (const k of ['title', 'description'])
            if (it[k] != null && typeof it[k] !== 'string')
              throw bad(`items[${i}].${k} metin olmalı.`, 400, 'INVALID_FIELD');
          const primary = g.find((s) => validateParentType({ type }, s).ok) || null;
          const level = Math.max(1, ...g.map((s) => s.clearanceLevel), Number(b.clearanceLevel || 1));
          if (!isValidClearanceLevel(level))
            throw bad('Gizlilik seviyesi (clearanceLevel) 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
          assertClearance(level);
          const copy = b.copyText === true && g.length === 1;
          return {
            group: g,
            primary,
            spec: {
              type,
              title: (it.title ?? (copy ? g[0].title : '') ?? '').trim().slice(0, 500),
              description: cleanRichText(String(it.description ?? (copy ? g[0].description : '') ?? '').trim()),
              clearanceLevel: level,
              componentId,
              plannedVerificationMethod:
                it.plannedVerificationMethod !== undefined
                  ? normalizePlannedMethod(it.plannedVerificationMethod)
                  : planned,
              parent: primary,
            },
          };
        });
        // Türetme hedef dokümanı değiştirir, kaynak maddeye de bağ ekler. Gerekçe bir kez sorulur.
        await assertReviewReasonTx(tx, doc.id);
        await assertItemReviewReasonTx(tx, ids);
        const author = await authorNameOf(req, tx);
        const actor = actorOf(req);
        const batchId = randomUUID();
        const project = await tx.project.findUnique({ where: { id: pid } });
        const parentNode = await assertParent(tx, doc, b.parentNodeId, 'requirement');
        let key = null;
        let upper = null;
        const sibs = await siblings(tx, doc.id, parentNode?.id ?? null);
        if (b.afterNodeId) {
          const i = sibs.findIndex((s) => s.id === b.afterNodeId);
          if (i < 0)
            throw bad('afterNodeId ile belirtilen düğüm aynı üst düğümün altında olmalıdır.', 400, 'INVALID_POSITION');
          key = sibs[i].sortKey;
          upper = sibs[i + 1]?.sortKey ?? null;
        } else key = sibs.at(-1)?.sortKey ?? null;
        const created = [];
        const docType = await tx.documentType.findUnique({
          where: { projectId_key: { projectId: pid, key: doc.typeKey } },
          select: { idPrefix: true },
        });
        const idsForDocument = await documentRequirementIds(tx, pid, doc, docType, specs.length, b.tdk28Group);
        let links = 0;
        for (const { group, primary, spec } of specs) {
          let nodeId;
          const row = await createRequirementTx(
            tx,
            pid,
            project,
            {
              ...spec,
              textId: idsForDocument[created.length],
              author,
              actor,
              message: `Türetildi [${batchId.slice(0, 8)}]: ${group.map((s) => s.text_id).join(', ')} -> yeni ${type} (${doc.code}).`,
            },
            async (child) => {
              const sortKey = upper ? keyBetween(key || null, upper) : keyAfter(key);
              key = sortKey;
              const node = await tx.documentNode.create({
                data: {
                  projectId: pid,
                  documentId: doc.id,
                  parentNodeId: parentNode?.id ?? null,
                  sortKey,
                  kind: 'requirement',
                  requirementId: child.id,
                  createdBy: actor,
                },
              });
              nodeId = node.id;
            },
          );
          if (primary) links += 1; // birincil bag (hierarchy.js, LINK audit'i orada)
          for (const s of group)
            if (s !== primary && (await linkSatisfiesTx(tx, pid, s, row, actor, batchId))) links += 1;
          created.push({
            requirementId: row.id,
            text_id: row.text_id,
            nodeId,
            sourceIds: group.map((s) => s.id),
            parentId: row.parentId,
          });
        }
        await audit(tx, pid, {
          action: 'DERIVE',
          entityType: 'spec-document',
          entityId: doc.id,
          textId: doc.code,
          actor,
          field: 'batchId',
          newValue: auditValue({
            batchId,
            mode,
            sources: ordered.map((s) => s.text_id),
            created: created.map((c) => c.text_id),
          }),
          message: `Türetme [${batchId}]: ${ordered.length} kaynaktan ${created.length} ${type} -> ${doc.code}. ${links} Satisfies bağlantısı kuruldu.`,
        });
        await ensureRulesAfterPlacementTx(tx, req, pid, doc.id);
        return { batchId, type, targetDocumentId: doc.id, created, links };
      };
      const out = await projectTx(pid, (tx) => withDocxWriteScope(tx, req, pid, (fresh) => derive(tx, fresh)));
      res.status(201).json(out);
    }),
  );

  r.get(
    '/coverage/documents',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const sid = String(req.query.sourceDocumentId || '');
      if (!sid) throw bad('Kaynak belge kimliği (sourceDocumentId) zorunludur.', 400, 'INVALID_FIELD');
      const src = await prisma.document.findFirst({ where: { id: sid, projectId: pid } });
      if (!src) throw bad('Kaynak belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      const tid = req.query.targetDocumentId ? String(req.query.targetDocumentId) : null;
      const tgt = tid ? await prisma.document.findFirst({ where: { id: tid, projectId: pid } }) : null;
      if (tid && !tgt) throw bad('Hedef belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      const srcNodes = buildOutline(await loadDocumentNodes(req, src.id)).filter(
        (n) => n.kind === 'requirement' && n.requirement,
      );
      const tgtNodes = tgt
        ? buildOutline(await loadDocumentNodes(req, tgt.id)).filter((n) => n.kind === 'requirement' && n.requirement)
        : [];
      const srcIds = srcNodes.map((n) => n.requirementId);
      const links = srcIds.length
        ? await prisma.traceabilityLink.findMany({
            where: {
              projectId: pid,
              type: TREE_LINK_TYPE,
              OR: [
                { fromId: { in: srcIds } },
                ...(tgt ? [{ toId: { in: tgtNodes.map((n) => n.requirementId) } }] : []),
              ],
            },
            select: { fromId: true, toId: true },
          })
        : tgt
          ? await prisma.traceabilityLink.findMany({
              where: { projectId: pid, type: TREE_LINK_TYPE, toId: { in: tgtNodes.map((n) => n.requirementId) } },
              select: { fromId: true, toId: true },
            })
          : [];
      // Gorunur (gizlilik + cop kutusu) hedefler: belgesiz modda alt maddeler de dogrulanir.
      const srcSet = new Set(srcIds);
      const tgtSet = tgt ? new Set(tgtNodes.map((n) => n.requirementId)) : null;
      let liveChildren = null;
      if (!tgt) {
        const childIds = [...new Set(links.filter((l) => srcSet.has(l.fromId)).map((l) => l.toId))];
        liveChildren = new Set(
          (
            await prisma.requirement.findMany({ where: { projectId: pid, id: { in: childIds } }, select: { id: true } })
          ).map((x) => x.id),
        );
      }
      const pairs = links.filter(
        (l) => srcSet.has(l.fromId) && (tgtSet ? tgtSet.has(l.toId) : liveChildren.has(l.toId)),
      );
      const covered = new Set(pairs.map((l) => l.fromId));
      const traced = new Set(pairs.map((l) => l.toId));
      const brief = (n) => ({
        requirementId: n.requirementId,
        nodeId: n.id,
        text_id: n.requirement.text_id,
        title: n.requirement.title,
        text: plainText(n.requirement.description, 300),
        type: n.requirement.type,
        sectionNumber: n.sectionNumber,
        clauseNo: n.clauseNo || n.requirement.attributes?.clause_no || null,
        sourceRemoved: Boolean(n.attributes?.sourceRemoved),
      });
      const uncovered = srcNodes.filter((n) => !covered.has(n.requirementId) && !n.attributes?.sourceRemoved);
      const orphans = tgtNodes.filter((n) => !traced.has(n.requirementId));
      const docBrief = (d) => (d ? { id: d.id, code: d.code, title: d.title, typeKey: d.typeKey } : null);
      res.json({
        source: docBrief(src),
        target: docBrief(tgt),
        counts: {
          sourceItems: srcNodes.length,
          coveredSourceItems: srcNodes.filter((n) => covered.has(n.requirementId)).length,
          uncoveredSourceItems: uncovered.length,
          targetItems: tgt ? tgtNodes.length : traced.size,
          tracedTargetItems: traced.size,
          orphanTargetItems: orphans.length,
          links: pairs.length,
        },
        uncovered: uncovered.slice(0, COVERAGE_LIST_MAX).map(brief),
        orphans: orphans.slice(0, COVERAGE_LIST_MAX).map(brief),
        truncated: uncovered.length > COVERAGE_LIST_MAX || orphans.length > COVERAGE_LIST_MAX,
      });
    }),
  );

  return r;
}
