// ============================================================================
//  documentMapExtras.js — Belge haritasi eklentileri (documentMap.js icinden baglanir).
//
//    POST   /document-map/annotations        { kind, x, y, w, h, text?, color? } -> 201 not / cerceve
//    PATCH  /document-map/annotations/:id    { x?, y?, w?, h?, text?, color? }   -> not / cerceve
//    DELETE /document-map/annotations/:id    -> 204
//    POST   /spec-documents/:docId/duplicate { title?, withLinks? }              -> 201 yeni belge
//
//  GIZLILIK UYARISI (ek aciklamalar): cerceve / not metni belgelere bagli DEGILDIR; okuma yetkisi olan
//  her proje uyesi, gizlilik seviyesinden bagimsiz hepsini okur. Sunucu metni reddetmez (duz metin,
//  kontrol karakterleri ayiklanir); arayuz kullaniciyi uyarir.
// ============================================================================
import { documentClassFor } from './documentClassification.js';
import { copyPurpose } from './documentPurpose.js';
import { copyTadGroups } from './tadCategories.js';
import { readWordCover } from './wordCover.js';
import { isNativeOffice, readOfficeArtifact } from './euroOfficeArtifact.js';
import express from 'express';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  hasPerm,
  authorNameOf,
  createRequirementTx,
  labelOf,
  DEFAULT_DOCUMENT_VERSION_LABEL,
} from './chainCommon.js';
import {
  loadDocument,
  documentView,
  revisionFields,
  redactHiddenParents,
  typeView,
  createCustomDocumentTypeTx,
  assertTypeRepeatable,
  resolveCode,
  registerCode,
  loadDocumentNodes,
  withDocumentWriter,
} from './specDocuments.js';
import { createDocumentLinkTx } from './documentMap.js';
import { lockProject } from './baselines.js';
import { ensureComponentLink, syncPrimaryComponents } from './components.js';
import { componentKeyOf } from './dataModel.js';
import { COPIED_FROM_KEY, ensureCopiedFromDef, createTestCaseTx } from './itemCreate.js';

export const MAP_COLORS = Object.freeze(['', 'blue', 'green', 'amber', 'rose', 'violet', 'slate']);
export const ANNOTATION_KINDS = Object.freeze(['frame', 'note']);
export const ANNOTATION_MAX = 200;
export const ANNOTATION_TEXT_MAX = 500;
export const ANNOTATION_COORD_LIMIT = 100000;
export const ANNOTATION_SIZE_MIN = 48;
export const ANNOTATION_SIZE_MAX = 4000;
// Belge cogaltma her maddeyi createRequirementTx / createTestCaseTx ile tek tek yazar ve proje kilidini
// tum sure boyunca tutar. Kilit suresini sinirlamak icin bir ust sinir uygulanir.
export const DUPLICATE_NODE_MAX = 500;
const DUPLICATE_TX = { maxWait: 15000, timeout: 120000 };
/** Testler: cogaltma transaction suresini daraltir (zaman asimi yolu). null = varsayilan. */
export function __setDuplicateTxTimeout(ms) {
  DUPLICATE_TX.timeout = ms ?? 120000;
}
const isTxTimeout = (e) =>
  e?.code === 'P2028' ||
  /Transaction (already closed|API error)|expired transaction|Unable to start a transaction/i.test(
    String(e?.message ?? ''),
  );

export const annotationView = (a) => ({
  id: a.id,
  kind: a.kind,
  x: a.x,
  y: a.y,
  w: a.w,
  h: a.h,
  text: a.text,
  color: a.color,
});

function num(v, label, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`${label} sonlu bir sayı olmalı.`, 400, 'INVALID_FIELD');
  return Math.max(min, Math.min(max, v));
}
const coord = (v, label) => num(v, label, -ANNOTATION_COORD_LIMIT, ANNOTATION_COORD_LIMIT);
export const annotationSize = (v, label) => num(v, label, ANNOTATION_SIZE_MIN, ANNOTATION_SIZE_MAX);

function textOf(v) {
  if (typeof v !== 'string') throw bad('text metin olmalı.', 400, 'INVALID_FIELD');
  // Duz metin: kontrol karakterleri (satir sonu ve sekme haric) ayiklanir.
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (t.length > ANNOTATION_TEXT_MAX)
    throw bad(`Metin en fazla ${ANNOTATION_TEXT_MAX} karakter olabilir.`, 400, 'INVALID_FIELD');
  return t;
}
function colorOf(v) {
  if (!MAP_COLORS.includes(v)) throw bad('Geçersiz renk.', 400, 'INVALID_FIELD');
  return v;
}

async function loadAnnotation(pid, id) {
  const a = await prisma.documentMapAnnotation.findFirst({ where: { id: String(id), projectId: pid } });
  if (!a) throw bad('Harita notu bulunamadı.', 404, 'ANNOTATION_NOT_FOUND');
  return a;
}

const ann = (a) => `${a.kind === 'frame' ? 'çerçeve' : 'not'}${a.text ? ` "${a.text.slice(0, 40)}"` : ''}`;

// ---------------------------------------------------------------------------
//  Belge cogaltma
// ---------------------------------------------------------------------------
/** Belge tipinin dugum turlerinden `custom.content` degeri. */
function contentOf(nodeKinds) {
  const k = Array.isArray(nodeKinds) ? nodeKinds : [];
  const hasTest = k.includes('testItem');
  const hasReq = k.includes('requirement') || k.includes('clause');
  return hasTest && hasReq ? 'mixed' : hasTest ? 'test' : hasReq ? 'requirement' : 'text';
}

const NOT_COPIED_ATTRS = new Set(['external_id', 'section_no', 'clause_no']);
const copiedAttrs = (s) => ({
  ...Object.fromEntries(Object.entries(s.attributes || {}).filter(([k]) => !NOT_COPIED_ATTRS.has(k))),
  [COPIED_FROM_KEY]: s.text_id,
});

export function documentMapExtrasRouter() {
  const r = express.Router({ mergeParams: true });

  // ---- Ek aciklamalar -------------------------------------------------------
  r.post(
    '/document-map/annotations',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const b = req.body || {};
      if (!ANNOTATION_KINDS.includes(b.kind))
        throw bad(`kind ${ANNOTATION_KINDS.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
      const data = {
        kind: b.kind,
        x: coord(b.x, 'x'),
        y: coord(b.y, 'y'),
        w: annotationSize(b.w, 'w'),
        h: annotationSize(b.h, 'h'),
        text: b.text === undefined ? '' : textOf(b.text),
        color: b.color === undefined ? '' : colorOf(b.color),
      };
      const actor = actorOf(req);
      const row = await projectTx(pid, async (tx) => {
        const n = await tx.documentMapAnnotation.count({ where: { projectId: pid } });
        if (n >= ANNOTATION_MAX)
          throw bad(`Haritada en fazla ${ANNOTATION_MAX} not / çerçeve olabilir.`, 409, 'ANNOTATION_LIMIT');
        const a = await tx.documentMapAnnotation.create({ data: { projectId: pid, createdBy: actor, ...data } });
        await audit(tx, pid, {
          action: 'MAP_ANNOTATION_CREATE',
          entityType: 'document-map-annotation',
          entityId: a.id,
          actor,
          newValue: auditValue(annotationView(a)),
          message: `Belge haritasına ${ann(a)} eklendi.`,
        });
        return a;
      });
      res.status(201).json(annotationView(row));
    }),
  );

  r.patch(
    '/document-map/annotations/:id',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const b = req.body || {};
      const before = await loadAnnotation(pid, req.params.id);
      const data = {};
      if (b.x !== undefined) data.x = coord(b.x, 'x');
      if (b.y !== undefined) data.y = coord(b.y, 'y');
      if (b.w !== undefined) data.w = annotationSize(b.w, 'w');
      if (b.h !== undefined) data.h = annotationSize(b.h, 'h');
      if (b.text !== undefined) data.text = textOf(b.text);
      if (b.color !== undefined) data.color = colorOf(b.color);
      const changed = Object.keys(data).filter((k) => data[k] !== before[k]);
      if (!changed.length) return res.json(annotationView(before));
      const actor = actorOf(req);
      const row = await projectTx(pid, async (tx) => {
        const a = await tx.documentMapAnnotation.update({ where: { id: before.id }, data });
        // Yalniz metin / renk degisimi denetlenir; yer-boyut surukleme gurultusu denetim kaydina yazilmaz.
        if (changed.some((k) => k === 'text' || k === 'color'))
          await audit(tx, pid, {
            action: 'MAP_ANNOTATION_UPDATE',
            entityType: 'document-map-annotation',
            entityId: a.id,
            actor,
            field: changed.join(','),
            oldValue: auditValue(Object.fromEntries(changed.map((k) => [k, before[k]]))),
            newValue: auditValue(Object.fromEntries(changed.map((k) => [k, a[k]]))),
            message: `Belge haritası ${ann(a)} güncellendi (${changed.join(', ')}).`,
          });
        return a;
      });
      res.json(annotationView(row));
    }),
  );

  r.delete(
    '/document-map/annotations/:id',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const a = await loadAnnotation(pid, req.params.id);
      await projectTx(pid, async (tx) => {
        await tx.documentMapAnnotation.delete({ where: { id: a.id } });
        await audit(tx, pid, {
          action: 'MAP_ANNOTATION_DELETE',
          entityType: 'document-map-annotation',
          entityId: a.id,
          actor: actorOf(req),
          oldValue: auditValue(annotationView(a)),
          message: `Belge haritasından ${ann(a)} silindi.`,
        });
      });
      res.status(204).end();
    }),
  );

  // ---- Belgeyi cogalt ---------------------------------------------------------
  r.post(
    '/spec-documents/:docId/duplicate',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const b = req.body || {};
      if (b.title !== undefined && (typeof b.title !== 'string' || b.title.length > 300))
        throw bad('title en fazla 300 karakterlik metin olmalı.', 400, 'INVALID_FIELD');
      if (b.withLinks !== undefined && typeof b.withLinks !== 'boolean')
        throw bad('withLinks true/false olmalı.', 400, 'INVALID_FIELD');
      const duplicateTx = async (tx, fresh) => {
        await assertPerm(fresh, 'manage_documents');
        const src = await loadDocument(pid, fresh.params.docId, tx);
        if (src.cloudUrl) throw bad('Bulut bağlantısı çoğaltılamaz.', 409, 'CLOUD_LINK_ONLY');
        await documentClassFor(tx, pid, src.clearanceLevel, src.clearanceLevel);
        const total = await tx.documentNode.count({ where: { documentId: src.id } });
        if (total > DUPLICATE_NODE_MAX)
          throw bad(
            `Belgede ${total} düğüm var; en fazla ${DUPLICATE_NODE_MAX} düğümlü belge çoğaltılabilir.`,
            409,
            'DOCUMENT_TOO_LARGE',
          );
        const srcType = await tx.documentType.findUnique({
          where: { projectId_key: { projectId: pid, key: src.typeKey } },
        });
        if (!srcType) throw bad('Doküman türü bulunamadı.', 404, 'DOCUMENT_TYPE_NOT_FOUND');
        if (
          (isNativeOffice(src) || srcType.authoringPurpose === 'text') &&
          (!src.ownerId || src.ownerId !== actorOf(fresh))
        )
          throw bad(
            req.query.lang === 'en'
              ? 'Only the owner can duplicate this document.'
              : 'Serbest dokümanı yalnızca sahibi çoğaltabilir.',
            403,
            'DOCUMENT_OWNER_ONLY',
          );
        if (!srcType.dedicated) {
          if (srcType.generated) throw bad('Üretilen rapor tipleri için belge oluşturulamaz.', 400, 'GENERATED_TYPE');
          if (!srcType.isActive) throw bad('Doküman türü pasif.', 400, 'DOCUMENT_TYPE_INACTIVE');
          await assertTypeRepeatable(tx, pid, srcType, false); // 409 DOCUMENT_TYPE_NOT_REPEATABLE
        }
        const title = (b.title ?? '').trim() || `${src.title} (kopya)`.slice(0, 300);

        // Yalniz cagiranin OKUYABILDIGI dugumler (gizlilik + okuma izni): gizli madde / baslik kopyalanmaz.
        if (src.euroOfficeFormat === 'xlsx') await assertPerm(fresh, 'read');
        const officeFile = isNativeOffice(src) ? await readOfficeArtifact(tx, pid, src, req.query.lang) : null;
        const nodes = officeFile ? [] : await loadDocumentNodes(fresh, src.id, { db: tx, forCopy: true });
        const depthOf = new Map();
        const byId = new Map(nodes.map((n) => [n.id, n]));
        const walk = (n) => {
          if (depthOf.has(n.id)) return depthOf.get(n.id);
          const p = n.parentNodeId ? byId.get(n.parentNodeId) : null;
          // Haric tutma alt agaca yayilir: gorunmeyen ustun torunlari da kopyalanmaz (koke dusmez).
          const pd = p ? walk(p) : -1;
          const d = n.parentNodeId ? (pd < 0 ? -1 : pd + 1) : 0;
          depthOf.set(n.id, d);
          return d;
        };
        // Ustu gorunmeyen dugum (d < 0) kopyalanmaz.
        const ordered = nodes
          .filter((n) => walk(n) >= 0)
          .sort(
            (a, b2) =>
              depthOf.get(a.id) - depthOf.get(b2.id) || (a.sortKey < b2.sortKey ? -1 : a.sortKey > b2.sortKey ? 1 : 0),
          );
        // Kopyada yeni madde olusturmak icin ekleme izni (belgedeki her tip icin).
        for (const t of new Set(ordered.filter((n) => n.requirement).map((n) => n.requirement.type)))
          await assertPerm(fresh, 'add_requirement', componentKeyOf('requirement', t));
        for (const t of new Set(ordered.filter((n) => n.testCase).map((n) => n.testCase.type)))
          await assertPerm(fresh, 'add_test', componentKeyOf('testcase', t));

        // withLinks: kaynagin giden baglari; ucu okunamayan bag kopyalanmaz.
        let linkTargets = [];
        if (b.withLinks === true) {
          const out = await tx.documentLink.findMany({
            where: { projectId: pid, fromDocumentId: src.id },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
          const readable = out.length
            ? await tx.document.findMany({
                where: { projectId: pid, id: { in: [...new Set(out.map((l) => l.toDocumentId))] } },
                select: { id: true, code: true, typeKey: true, cloudUrl: true },
              })
            : [];
          const rm = new Map(readable.map((d) => [d.id, d]));
          linkTargets = out.filter((l) => rm.has(l.toDocumentId)).map((l) => ({ link: l, to: rm.get(l.toDocumentId) }));
        }

        const actor = actorOf(fresh);
        const author = ordered.some((n) => n.requirement || n.testCase) ? await authorNameOf(fresh, tx) : null;
        const project = ordered.some((n) => n.requirement) ? await tx.project.findUnique({ where: { id: pid } }) : null;
        const canManageModel = linkTargets.length ? await hasPerm(fresh, 'manage_data_model') : false;
        const component = src.componentId
          ? await tx.component.findFirst({
              where: { id: src.componentId, projectId: pid },
              select: { id: true, name: true },
            })
          : null;

        let type = srcType;
        if (srcType.dedicated)
          type = await createCustomDocumentTypeTx(
            tx,
            pid,
            {
              name: srcType.name,
              shortCode: srcType.shortCode,
              content: ['design', 'analysis', 'structured'].includes(srcType.authoringPurpose)
                ? srcType.authoringPurpose
                : contentOf(srcType.nodeKinds),
              role: srcType.role,
            },
            actor,
          );
        const code = await resolveCode(tx, pid, undefined, type, component?.name);
        const d = await tx.document.create({
          data: {
            projectId: pid,
            typeKey: type.key,
            code,
            title,
            versionLabel: DEFAULT_DOCUMENT_VERSION_LABEL,
            status: 'draft',
            description: src.description || '',
            ...(officeFile
              ? {
                  euroOfficeHash: src.euroOfficeHash,
                  euroOfficeSize: officeFile.length,
                  euroOfficeFormat: src.euroOfficeFormat,
                }
              : {}),
            clearanceLevel: src.clearanceLevel,
            ownerId: actor,
            componentId: component?.id ?? null,
            createdBy: actor,
          },
        });
        if (officeFile)
          await tx.euroOfficeFile.create({
            data: { projectId: pid, documentId: d.id, hash: src.euroOfficeHash, content: officeFile },
            select: { hash: true },
          });
        await registerCode(tx, pid, code);
        // Urun agaci: kaynagin (okuyanin gorebildigi) kalem baglari kopyaya da kurulur; birincil
        // kalem gorunmuyorsa kopyanin birincili ilk kopyalanan baga gecer.
        const compLinks = await tx.componentDocument.findMany({
          where: { projectId: pid, documentId: src.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { componentId: true },
        });
        if (compLinks.length) {
          await tx.componentDocument.createMany({
            data: compLinks.map((l) => ({
              projectId: pid,
              componentId: l.componentId,
              documentId: d.id,
              createdBy: actor,
            })),
            skipDuplicates: true,
          });
        }
        if (d.componentId) await ensureComponentLink(tx, pid, d.id, d.componentId, actor);
        if (compLinks.length && !d.componentId) {
          await syncPrimaryComponents(tx, [d.id]);
          d.componentId =
            (await tx.document.findUnique({ where: { id: d.id }, select: { componentId: true } }))?.componentId ?? null;
        }

        if (nodes.some((n) => n.requirement || n.testCase)) await ensureCopiedFromDef(tx, pid, actor);
        const sourceCover = src.euroOfficeFormat === 'xlsx' ? null : await readWordCover(tx, src.id);
        const groups =
          sourceCover?.purposeKey === 'tdk21'
            ? await copyTadGroups(tx, d, ordered, sourceCover.purposeNodes)
            : new Map();
        const nodeMap = new Map();
        let items = 0;
        for (const n of ordered) {
          let requirementId = null;
          let testCaseId = null;
          if (n.requirement) {
            const s = n.requirement;
            // Madde baglari (agac ustu dahil) kopyalanmaz: parent verilmez.
            const c = await createRequirementTx(tx, pid, project, {
              type: s.type,
              title: s.title,
              description: s.description,
              field: s.field,
              attributes: copiedAttrs(s),
              parent: null,
              clearanceLevel: s.clearanceLevel,
              componentId: s.componentId,
              plannedVerificationMethod: s.plannedVerificationMethod,
              author,
              actor,
              message: `Yeni gereksinim (${s.text_id} kopyası): "${labelOf(s)}" (${s.type}) — belge ${d.code}.`,
            });
            requirementId = c.id;
            items += 1;
          } else if (n.testCase) {
            const s = n.testCase;
            const c = await createTestCaseTx(tx, pid, {
              textId: groups.get(n.id)?.textId,
              type: s.type,
              title: s.title,
              description: s.description,
              field: s.field ?? null,
              attributes: copiedAttrs(s),
              verificationMethod: s.verificationMethod,
              preconditions: s.preconditions,
              steps: s.steps,
              clearanceLevel: s.clearanceLevel,
              author,
              actor,
              message: `Yeni test senaryosu (${s.text_id} kopyası): "${labelOf(s)}" (${s.type}) — belge ${d.code}.`,
            });
            testCaseId = c.id;
            items += 1;
          }
          const created = await tx.documentNode.create({
            data: {
              projectId: pid,
              documentId: d.id,
              parentNodeId: n.parentNodeId ? (nodeMap.get(n.parentNodeId) ?? null) : null,
              ...(groups.get(n.id)?.tadCategory && { attributes: groups.get(n.id) }),
              ...(n.kind === 'text' &&
                n.attributes?.abbreviationList === true && { attributes: { abbreviationList: true } }),
              sortKey: n.sortKey,
              kind: n.kind,
              requirementId,
              testCaseId,
              heading: n.heading,
              body: n.body,
              clauseNo: n.clauseNo,
              clearanceLevel: n.clearanceLevel,
              createdBy: actor,
            },
          });
          nodeMap.set(n.id, created.id);
        }
        if (sourceCover) await copyPurpose(tx, sourceCover, d.id, nodeMap);
        for (const { link, to } of linkTargets)
          await createDocumentLinkTx(tx, pid, {
            from: d,
            to,
            kind: link.kind,
            customName: link.customName,
            note: link.note,
            actor,
            canManageModel,
          });
        await audit(tx, pid, {
          action: 'DOCUMENT_DUPLICATE',
          entityType: 'spec-document',
          entityId: d.id,
          textId: d.code,
          actor,
          message: `Belge çoğaltıldı: ${src.code} -> ${d.code} (${ordered.length} düğüm, ${items} madde${linkTargets.length ? `, ${linkTargets.length} belge bağlantısı` : ''}).`,
        });
        d.parentDocumentId =
          (await tx.document.findUnique({ where: { id: d.id }, select: { parentDocumentId: true } }))
            ?.parentDocumentId ?? null;
        return { doc: d, type, component };
      };
      const { doc, type, component } = await prisma
        .$transaction(async (tx) => {
          await lockProject(tx, pid);
          return withDocumentWriter(tx, req, pid, duplicateTx);
        }, DUPLICATE_TX)
        .catch((e) => {
          if (e?.status || !isTxTimeout(e)) throw e;
          throw bad(
            'Belge çoğaltma zaman aşımına uğradı (proje meşgul ya da belge çok büyük); hiçbir şey kaydedilmedi. Daha sonra yeniden deneyin ya da belgeyi bölün.',
            409,
            'DOCUMENT_DUPLICATE_TIMEOUT',
          );
        });
      await redactHiddenParents(prisma, pid, [doc]);
      res.status(201).json(
        documentView(doc, {
          ...revisionFields(null, doc),
          type: typeView(type),
          componentName: component?.name ?? null,
        }),
      );
    }),
  );

  return r;
}
