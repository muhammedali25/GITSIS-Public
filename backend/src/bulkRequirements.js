// ============================================================================
//  bulkRequirements.js  —  Toplu gereksinim olusturma (belge maddelerinden).
//  POST /api/projects/:pid/requirements/bulk
//
//  Tek gereksinim olusturmayla (POST /requirements) AYNI kurallar: tip/izin, ozniteliklerin
//  dogrulanmasi, ust (agac) tip kurali + birincil Satisfies bagi, gizlilik mirasi, kaynak dokuman
//  izlenebilirligi (sourceDocumentId/sourceQuote/sourceStart/sourceEnd), Parca No, CREATE/LINK
//  audit'i. Farklar: TEK transaction (proje kilidi altinda), kimlikler tip basina toplu uretilir
//  (eszamanli isteklerde cakismaz), her satirin sonucu doner, hepsi ayni `batchId` altinda audit'lenir.
// ============================================================================
import { randomUUID } from 'node:crypto';
import { STATUS } from './constants.js';
import { currentModel } from './dataModel.js';
import { validateParentType } from './logic.js';
import { listDefs, validateAndMergeAttributes, extractAttributeInput } from './attributes.js';
import { cleanRichText } from './sanitize.js';
import { nextTextIdBatch } from './idGen.js';
import { allocatePartNo, PART_NO_AUDIT_FIELD } from './partNo.js';
import { ensurePrimaryLinkTx } from './hierarchy.js';
import { labelOf } from './label.js';
import { normalizeKey } from './importColumns.js';

export const BULK_MAX_ITEMS = 500;
const bad = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Tekrar karsilastirmasi: HTML/bosluk/noktalama ve Turkce harf (I/i/ı/İ) farklari yok sayilir.
const plain = (html) =>
  normalizeKey(
    String(html ?? '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' '),
  );

/**
 * @param {object} ctx  server.js yardimcilari: { prisma, projectTx, canEntity, isRequestPM,
 *                      authorNameOf, actorOf, audit, assertRequirementVisible, isValidClearanceLevel }
 */
export async function bulkCreateRequirements(ctx, req, pid, body) {
  const b = body || {};
  const items = b.items;
  if (!Array.isArray(items) || items.length === 0) throw bad('En az bir madde seçin.', 400, { code: 'INVALID_FIELD' });
  if (items.length > BULK_MAX_ITEMS)
    throw bad(`Tek istekte en fazla ${BULK_MAX_ITEMS} madde oluşturulabilir.`, 400, { code: 'BULK_TOO_LARGE' });
  const batchId = b.batchId != null ? String(b.batchId) : randomUUID();
  if (!UUID_RE.test(batchId)) throw bad('batchId geçerli bir UUID olmalıdır.', 400, { code: 'INVALID_FIELD' });
  const atomic = b.atomic === true;
  const skipDuplicates = b.skipDuplicates === true;
  const { prisma } = ctx;

  // 1) Izin: her TIP icin add_requirement (biri bile yetkisizse istegin tumu 403 — kismi uygulama yok).
  const types = [...new Set(items.map((i) => i?.type))];
  for (const type of types) {
    if (!currentModel().isCreatableType('requirement', type))
      throw bad('Gereksinim tipi geçersiz.', 400, { code: 'INVALID_TYPE' });
    await ctx.canEntity(req, 'add_requirement', 'requirement', { type });
  }
  const defs = await listDefs(prisma, pid, 'requirement');
  const userLevel = req.auth?.clearanceLevel ?? 1;
  const isPM = await ctx.isRequestPM(req);

  // 2) On yukleme: kaynak dokumanlar, ust gereksinimler, mevcut metinler (tekrar tespiti).
  const docIds = [
    ...new Set(
      items
        .map((i) => i?.sourceDocumentId)
        .filter(Boolean)
        .map(String),
    ),
  ];
  const docs = new Map(
    (
      await prisma.projectDocument.findMany({
        where: { id: { in: docIds }, projectId: pid },
        select: { id: true, fileName: true, clearanceLevel: true },
      })
    ).map((d) => [d.id, d]),
  );
  const parentIds = [
    ...new Set(
      items
        .map((i) => i?.parentId)
        .filter(Boolean)
        .map(String),
    ),
  ];
  const parents = new Map(
    (await prisma.requirement.findMany({ where: { id: { in: parentIds }, projectId: pid } })).map((p) => [p.id, p]),
  );
  const existing = await prisma.requirement.findMany({
    where: { projectId: pid },
    select: { text_id: true, type: true, description: true },
  });
  const existingText = new Map();
  for (const r of existing) {
    const k = plain(r.description);
    if (k && !existingText.has(`${r.type}|${k}`)) existingText.set(`${r.type}|${k}`, r.text_id);
  }
  const seenInBatch = new Map();

  // 3) Satir dogrulamasi (hicbir sey yazmadan).
  const results = [];
  const accepted = [];
  items.forEach((raw, index) => {
    const item = raw && typeof raw === 'object' ? raw : {};
    const result = { index, ref: item.ref ?? null };
    results.push(result);
    try {
      for (const key of ['title', 'description', 'field']) {
        if (item[key] != null && typeof item[key] !== 'string') throw bad(`${key} metin olmalı.`);
      }
      const description = cleanRichText((item.description || '').trim());
      if (!plain(description)) throw bad('Metin boş olamaz.');
      const title = (item.title || '').trim();
      if (title.length > 500) throw bad('Başlık en fazla 500 karakter olabilir.');
      const attributes = validateAndMergeAttributes(defs, extractAttributeInput(item), {}, { isCreate: true });
      // Kaynak dokuman (IDOR: ayni proje) + alinti/aralik.
      let source = {};
      let sourceLevel = 1;
      if (item.sourceDocumentId) {
        const doc = docs.get(String(item.sourceDocumentId));
        if (!doc) throw bad('Kaynak doküman bulunamadı.');
        const toInt = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
        const start = toInt(item.sourceStart);
        const end = toInt(item.sourceEnd);
        sourceLevel = doc.clearanceLevel ?? 1;
        source = {
          sourceDocumentId: doc.id,
          sourceDocumentName: doc.fileName,
          sourceStart: start,
          sourceEnd: end !== null && start !== null && end > start ? end : null,
          sourceQuote:
            String(item.sourceQuote || '')
              .trim()
              .slice(0, 5000) || null,
        };
      }
      // Ust gereksinim: tip kurali, gorunurluk, kilitli ust (yalniz PM), gizlilik mirasi.
      let parent = null;
      let clearanceLevel = item.clearanceLevel != null ? Number(item.clearanceLevel) : null;
      if (item.parentId) {
        parent = parents.get(String(item.parentId));
        if (!parent) throw bad('Üst gereksinim bulunamadı.', 404);
        ctx.assertRequirementVisible(req, parent);
        const check = validateParentType({ type: item.type }, parent);
        if (!check.ok) throw bad(check.error, 400, { code: 'INVALID_PARENT_TYPE' });
        if (parent.locked && !isPM)
          throw bad(`Üst gereksinim “${parent.text_id}” onaylanıp kilitlendiği için altına gereksinim eklenemez.`, 403);
        clearanceLevel = parent.clearanceLevel;
      }
      if (clearanceLevel == null) clearanceLevel = 1;
      if (!ctx.isValidClearanceLevel(clearanceLevel))
        throw bad('Gizlilik seviyesi (clearanceLevel) 1 ile 5 arasında olmalıdır.');
      if (clearanceLevel > userLevel) throw bad('Bu seviyede gereksinim oluşturamazsınız.', 403);
      if (sourceLevel > clearanceLevel)
        throw bad(
          `Gereksinimin gizlilik seviyesi kaynak dokümanın seviyesi olan ${sourceLevel} veya üzerinde olmalıdır.`,
        );
      // Tekrar: mevcut bir gereksinimle ya da ayni istek icindeki onceki maddeyle ayni metin.
      const key = `${item.type}|${plain(description)}`;
      const dup = existingText.get(key) || seenInBatch.get(key);
      if (dup) {
        result.duplicateOf = dup;
        if (skipDuplicates) {
          result.status = 'duplicate';
          return;
        }
      }
      seenInBatch.set(key, `#${index + 1}`);
      accepted.push({
        index,
        type: item.type,
        title,
        description,
        field: item.field || null,
        attributes,
        source,
        parent,
        clearanceLevel,
      });
    } catch (e) {
      result.status = 'error';
      result.error = e.message;
      result.code = e.code;
      result.httpStatus = e.status || 400;
    }
  });
  const errors = results.filter((r) => r.status === 'error');
  if (atomic && errors.length) {
    throw bad(`${errors.length} madde doğrulanamadığı için toplu oluşturma iptal edildi.`, 400, {
      results,
      code: 'INVALID_FIELD',
    });
  }
  if (!accepted.length) {
    return {
      batchId,
      created: 0,
      failed: errors.length,
      skipped: results.filter((r) => r.status === 'duplicate').length,
      results,
    };
  }

  // 4) Tek transaction: kimlikler (tip basina toplu), kayit, Parca No, audit, ust bagi.
  const author = await ctx.authorNameOf(req);
  const actor = ctx.actorOf(req);
  const project = await prisma.project.findUnique({ where: { id: pid } });
  await ctx.projectTx(pid, async (tx) => {
    const idsByType = new Map();
    for (const type of new Set(accepted.map((a) => a.type))) {
      idsByType.set(type, await nextTextIdBatch(tx, pid, type, false, accepted.filter((a) => a.type === type).length));
    }
    for (const a of accepted) {
      let partNo;
      try {
        partNo = await allocatePartNo(tx, pid, a.parent?.id ?? null, project);
      } catch {
        partNo = null; // Parca No uretilemezse gereksinim yine de olusur (tek olusturmayla ayni).
      }
      const created = await tx.requirement.create({
        data: {
          projectId: pid,
          text_id: idsByType.get(a.type).shift(),
          partNo,
          title: a.title,
          description: a.description,
          type: a.type,
          field: a.field,
          status: STATUS.IN_REVIEW,
          attributes: a.attributes,
          author,
          relatedDocuments: [],
          parentId: a.parent?.id ?? null,
          clearanceLevel: a.clearanceLevel,
          ...a.source,
        },
      });
      await ctx.audit(
        pid,
        {
          action: 'CREATE',
          entityType: 'requirement',
          entityId: created.id,
          textId: created.text_id,
          actor,
          message:
            `Yeni gereksinim: "${labelOf(created)}" (${created.type}) — toplu oluşturma [${batchId.slice(0, 8)}]` +
            (a.source.sourceDocumentName ? `, kaynak: "${a.source.sourceDocumentName}".` : '.'),
        },
        tx,
      );
      if (created.partNo)
        await ctx.audit(
          pid,
          {
            action: 'PARTNO_ASSIGN',
            entityType: 'requirement',
            entityId: created.id,
            textId: created.partNo,
            field: PART_NO_AUDIT_FIELD,
            newValue: created.partNo,
            message: `Parça No atandı: ${created.partNo} (${created.text_id}).`,
            actor,
          },
          tx,
        );
      if (a.parent) await ensurePrimaryLinkTx(tx, pid, created, { actor, parent: a.parent });
      Object.assign(results[a.index], { status: 'created', id: created.id, text_id: created.text_id });
    }
    await ctx.audit(
      pid,
      {
        action: 'BULK_CREATE',
        entityType: 'project',
        entityId: pid,
        actor,
        message: `Belge maddelerinden toplu oluşturma [${batchId}]: ${accepted.length} gereksinim.`,
      },
      tx,
    );
  });
  return {
    batchId,
    created: accepted.length,
    failed: errors.length,
    skipped: results.filter((r) => r.status === 'duplicate').length,
    results,
  };
}
