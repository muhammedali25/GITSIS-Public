// ============================================================================
//  linkOps.js — Adim 12 (sozlesme 19 §12): surukle-birak bag destegi.
//    POST /api/projects/:pid/links/check-bulk  { sourceIds, targetIds, types? }
//         -> her (kaynak, hedef) cifti icin iki yonde izinli bag tipleri (yazmaz)
//    POST /api/projects/:pid/links/bulk        { links: [{ fromId, toId, type }], abortOnError? }
//         -> TEK transaction (projectTx), engellenen ciftler raporlanir
//
//  Ayri bir bag kurma kurali YOKTUR: server.js tek bag yolunun (POST /links) iki
//  parcasini kaydeder (registerLinkOps): `prepare` (dogrulama: uclar, bag izni,
//  kilitli uc, veri modeli kurali, mevcut bag) ve `createTx` (bag + LINK denetimi +
//  K13 birincil ust benimseme, cagiranin transaction'inda). Toplu olusturma once
//  her cifti `prepare` ile denetler, sonra engellenmeyenleri tek `projectTx` icinde
//  `createTx` ile yazar; sonunda bir kez kaskad. Yazma aninda reddedilen bag (4xx: ornegin
//  denetim ile yazma arasinda kilitlenen / silinen uc, ayni anda kurulmus ayni bag) kendi
//  SAVEPOINT'ine geri alinir ve `blocked[]`'a girer; digerleri yazilir (abortOnError yoksa).
//  Gerekce eksikse satir atlanmaz: gonderilmis dokumana dokunan bag varsa tek 400 doner, hicbir bag yazilmaz.
//  5xx hatalari tum islemi dusurur. SAVEPOINT secildi cunku yazma anindaki retler (yaris,
//  tetikleyici) hazirlik asamasinda ongorulemez; bag basina iki ek komut (<= 500 bag).
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, actorOf, audit, qdmsWriteError } from './chainCommon.js';
import { userPermissions, permits, allowedTypes } from './permissions.js';
import { currentClearance } from './access.js';
import { currentModel, componentKeyOf, TREE_LINK_TYPE } from './dataModel.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { assertMapItemLink, loadMapItemLinks, withMapItemLinks } from './mapItemLinks.js';
import { randomUUID } from 'node:crypto';
import { batchTag, bulkBatchStore } from './batchContext.js';
import { assertItemReviewReasonTx, itemDocumentsTx } from './placementHistory.js';
import { documentSubmittedTx } from './changeNotePolicy.js';
import { ancestorPairs } from './hierarchy.js';
import { LOCKED_ADD_MESSAGE, linkEndStates, parentWriteIssue } from './linkStage.js';

/** D1: server.js LINK_RATIONALE_MAX ile ayni (dongusel ice aktarma olmasin diye burada da tanimli). */
const LINK_RATIONALE_MAX = 2000;

let ops = null;
/** server.js kaydeder: { prepare(pid, {fromId,toId,type}, req), createTx(tx, pid, link, prepared, actor), cascade(pid), projectTx } */
export function registerLinkOps(o) {
  ops = o;
}
/** Kayitli bag yolu (testler sarmalamak icin okur). */
export const registeredLinkOps = () => ops;
export const requireLinkOps = () => {
  if (!ops)
    throw Object.assign(new Error('Bağ yolu kayıtlı değil (registerLinkOps).'), {
      status: 500,
      code: 'LINK_OPS_NOT_REGISTERED',
    });
  return ops;
};

// checkWork: cift x tip x 2 yon toplam dogrulama isi ust siniri (senkron dongu olay dongusunu
// bloke etmesin).
export const BULK_LINK_LIMITS = Object.freeze({ checkPairs: 2500, create: 500, checkWork: 100000 });
export const BULK_UNDO_WINDOW_MS = 15 * 60 * 1000;

export function linkEndpointReadable(perms, r) {
  if (!r) return false;
  if (r.kind === 'glossary') return permits(perms, 'read');
  return permits(perms, 'read', componentKeyOf(r.kind === 'test' ? 'testcase' : 'requirement', r.node.type));
}

// Deleting a link also deletes its causes. A visible link can therefore be
// read-only even when both endpoints are readable.
export const linkRemovalScope = () => ({
  suspectCauses: { none: { clearanceLevel: { gt: currentClearance() ?? 1 } } },
});

/** Kimlik listesi -> { kind, node } (gorunur: db.js gizlilik + cop kutusu suzgeci). */
async function resolveMany(pid, ids, db = prisma) {
  const [reqs, tests, terms] = await Promise.all([
    db.requirement.findMany({ where: { projectId: pid, id: { in: ids } } }),
    db.testCase.findMany({ where: { projectId: pid, id: { in: ids } } }),
    db.glossaryTerm.findMany({ where: { projectId: pid, id: { in: ids } } }),
  ]);
  const out = new Map();
  for (const r of reqs) out.set(r.id, { kind: 'requirement', node: r });
  for (const t of tests) out.set(t.id, { kind: 'test', node: t });
  for (const g of terms) out.set(g.id, { kind: 'glossary', node: { ...g, type: 'Glossary' } });
  return out;
}

/** server.js assertLinkPermission ile ayni kural (toplu, istisnasiz). */
export function linkPermitted(perms, lt, fromR, toR) {
  const key = lt?.permissionKey;
  if (key === 'link_satisfies') {
    const comps = [fromR, toR]
      .filter((r) => r?.kind === 'requirement')
      .map((r) => componentKeyOf('requirement', r.node.type));
    return comps.length ? comps.some((c) => permits(perms, 'link_satisfies', c)) : permits(perms, 'link_satisfies');
  }
  if (key === 'link_verifies')
    return toR?.kind === 'test'
      ? permits(perms, 'link_verifies', componentKeyOf('testcase', toR.node.type))
      : permits(perms, 'link_verifies');
  if (key === 'link_assigned') return permits(perms, 'link_assigned');
  return false;
}

const idList = (v, label) => {
  if (!Array.isArray(v) || !v.length) throw bad(`${label} en az bir kimlik içermeli.`, 400, 'INVALID_FIELD');
  const out = [...new Set(v.map((x) => String(x ?? '').trim()).filter(Boolean))];
  if (out.some((x) => x.length > 100)) throw bad(`${label} geçersiz kimlik içeriyor.`, 400, 'INVALID_ID');
  return out;
};

/** Gözden geçirmeye gönderilmiş dokümanda duran maddeler. Bağ bu maddelerde gerekçe ister. */
async function submittedItems(ids) {
  const placed = await itemDocumentsTx(prisma, ids);
  const sent = new Set();
  for (const doc of new Set(placed.values())) if (await documentSubmittedTx(prisma, doc)) sent.add(doc);
  return new Set([...placed].filter(([, doc]) => sent.has(doc)).map(([id]) => id));
}

async function checkBulk(req) {
  const pid = req.params.pid;
  const b = req.body || {};
  const sources = idList(b.sourceIds, 'sourceIds');
  const targets = idList(b.targetIds, 'targetIds');
  if (sources.length * targets.length > BULK_LINK_LIMITS.checkPairs)
    throw bad(`En fazla ${BULK_LINK_LIMITS.checkPairs} çift denetlenebilir.`, 400, 'TOO_MANY_PAIRS');
  const model = currentModel();
  const allTypes = model.linkTypeKeys();
  // Tekrarlar tekillestirilir; tekil sayi modeldeki bag tipi sayisini asamaz.
  const types = [
    ...new Set(Array.isArray(b.types) && b.types.length ? b.types.map(String) : model.linkTypeKeys({ active: true })),
  ];
  if (types.length > allTypes.length)
    throw bad(`types en fazla ${allTypes.length} farklı bağlantı türü içerebilir.`, 400, 'TOO_MANY_TYPES');
  const unknown = types.filter((t) => !model.linkType(t));
  if (unknown.length) throw bad(`Bilinmeyen bağlantı türü: ${unknown.join(', ')}.`, 400, 'UNKNOWN_LINK_TYPE');
  if (sources.length * targets.length * types.length * 2 > BULK_LINK_LIMITS.checkWork)
    throw bad(
      `Tek istekte en fazla ${BULK_LINK_LIMITS.checkWork} (çift × tip × yön) denetimi yapılabilir; çiftleri ya da tipleri azaltın.`,
      400,
      'TOO_MANY_PAIRS',
      { limit: BULK_LINK_LIMITS.checkWork },
    );
  const perms = await userPermissions(prisma, req);
  const nodes = await resolveMany(pid, [...new Set([...sources, ...targets])]);
  for (const [id, r] of nodes) if (!linkEndpointReadable(perms, r)) nodes.delete(id);
  const allIds = [...nodes.keys()];
  const checkMap = await loadMapItemLinks(prisma, pid, allIds, model);
  const existing = allIds.length
    ? await prisma.traceabilityLink.findMany({
        where: { projectId: pid, fromId: { in: allIds }, toId: { in: allIds } },
        select: { id: true, fromId: true, toId: true, type: true },
      })
    : [];
  const exists = new Map(existing.map((l) => [`${l.fromId}|${l.toId}|${l.type}`, l.id]));
  // Yazma anındaki iki kural önceden söylenir: ağaçta döngü ve gönderilmiş dokümanda gerekçe.
  const reqIds = [...nodes].filter(([, r]) => r.kind === 'requirement').map(([id]) => id);
  const above = await ancestorPairs(prisma, pid, reqIds);
  const submitted = await submittedItems(allIds);
  const states = await linkEndStates(prisma, pid, reqIds);
  const isPM = req.projectAccess?.roleKey === 'pm';
  const pairs = [];
  for (const s of sources)
    for (const t of targets) {
      const S1 = nodes.get(s);
      const T1 = nodes.get(t);
      if (!S1 || !T1 || s === t) {
        pairs.push({
          sourceId: s,
          targetId: t,
          allowed: [],
          existing: [],
          blocked: [{ code: s === t ? 'SELF_LINK' : 'NOT_FOUND' }],
        });
        continue;
      }
      const allowed = [];
      const blocked = [];
      const existingHere = [];
      for (const type of types) {
        const lt = model.linkType(type);
        for (const [fromR, toR, direction] of [
          [S1, T1, 'forward'],
          [T1, S1, 'reverse'],
        ]) {
          const key = `${fromR.node.id}|${toR.node.id}|${type}`;
          if (exists.has(key)) {
            existingHere.push({ type, fromId: fromR.node.id, toId: toR.node.id, linkId: exists.get(key) });
            continue;
          }
          const v = model.validateLink(fromR.node, toR.node, type, toR.kind, {
            fromKind: fromR.kind,
            forCreate: true,
          });
          if (!v.ok) continue; // kural disi yon: sessiz (yalniz izinli secenekler listelenir)
          if (!linkPermitted(perms, lt, fromR, toR)) {
            blocked.push({ type, direction, fromId: fromR.node.id, toId: toR.node.id, code: 'PERMISSION_DENIED' });
            continue;
          }
          const locked = [fromR, toR].some((r) => r.kind !== 'glossary' && r.node.locked);
          if (locked && !isPM) {
            blocked.push({ type, direction, fromId: fromR.node.id, toId: toR.node.id, code: 'LOCKED_ENDPOINT' });
            continue;
          }
          const mapped = checkMap(fromR.node.id, toR.node.id, type);
          if (!mapped.ok) {
            blocked.push({ type, direction, fromId: fromR.node.id, toId: toR.node.id, code: mapped.code });
            continue;
          }
          if (
            type === TREE_LINK_TYPE &&
            fromR.kind === 'requirement' &&
            toR.kind === 'requirement' &&
            above.has(`${fromR.node.id}|${toR.node.id}`)
          ) {
            blocked.push({ type, direction, fromId: fromR.node.id, toId: toR.node.id, code: 'HIERARCHY_CYCLE' });
            continue;
          }
          // Tekli data-model/check-link ile aynı öngörü; benimseme kararı yazma
          // anında hierarchy.js tarafından yeniden denetlenir.
          let treeEffect = null;
          if (lt?.definesTree && fromR.kind === 'requirement' && toR.kind === 'requirement') {
            treeEffect = toR.node.parentId
              ? toR.node.parentId === fromR.node.id
                ? 'already_primary'
                : 'secondary'
              : model.isPrimaryParentType(fromR.node.type, toR.node.type) &&
                  (fromR.node.clearanceLevel ?? 1) <= (toR.node.clearanceLevel ?? 1)
                ? 'becomes_primary'
                : 'secondary';
          }
          // Bu bağ alt maddenin üstünü de yazar. Doküman kapalıysa yazma anında reddedilecektir.
          const parentIssue =
            treeEffect === 'becomes_primary' ? parentWriteIssue(states.get(toR.node.id), req.auth?.userId) : null;
          if (parentIssue) {
            blocked.push({ type, direction, fromId: fromR.node.id, toId: toR.node.id, code: parentIssue });
            continue;
          }
          allowed.push({
            type,
            direction,
            fromId: fromR.node.id,
            toId: toR.node.id,
            label: { tr: lt.forwardNameTr || type, en: lt.forwardNameEn || type },
            category: lt.category,
            treeEffect,
            reasonRequired: submitted.has(fromR.node.id) || submitted.has(toR.node.id),
          });
        }
      }
      pairs.push({ sourceId: s, targetId: t, allowed, existing: existingHere, blocked });
    }
  return {
    pairs,
    summary: {
      pairs: pairs.length,
      linkable: pairs.filter((p) => p.allowed.length).length,
      alreadyLinked: pairs.filter((p) => p.existing.length).length,
    },
  };
}

// Kilit beklenirken rol, veri modeli, belge yerleşimi ve uçlar değişebilir.
// Haritayı dışarıdaki hazırlıktan devralma. Her toplu işlemde bir kez oku.
function bulkWriteTx(o, req, pid, ready, write) {
  const ids = [...new Set(ready.flatMap(({ link }) => [link.fromId, link.toId]))];
  return o.projectTx(pid, (tx) =>
    withDocxWriteScope(tx, req, pid, async (fresh) => {
      const perms = await userPermissions(tx, fresh);
      const nodes = await resolveMany(pid, ids, tx);
      return withMapItemLinks(tx, pid, ids, () => write(tx, nodes, perms, fresh.projectAccess.roleKey === 'pm'));
    }),
  );
}

// Picker previews and transactional writes use the same endpoint policy.
// Document placement is checked separately by mapItemLinks.
export function linkEndpointIssue(type, fromR, toR, perms, isPM, { removing = false } = {}) {
  if (!linkEndpointReadable(perms, fromR) || !linkEndpointReadable(perms, toR))
    return { error: 'Bağlantının bir veya iki ucu bulunamadı.', status: 404, code: 'NOT_FOUND' };
  const model = currentModel();
  if (!linkPermitted(perms, model.linkType(type), fromR, toR))
    return { error: 'Bu bağlantı türü için yetkiniz yok.', status: 403, code: 'PERMISSION_DENIED' };
  // Link Center permits cleaning up a historic edge after creation rules change. Onaylı uç
  // kuralını silmede removeTx uygular (linkStage.js), burada yalnız ekleme kuralı vardır.
  if (removing) return null;
  if (!isPM && [fromR, toR].some((r) => r.kind !== 'glossary' && r.node.locked))
    return { error: LOCKED_ADD_MESSAGE, status: 403, code: 'LOCKED_ENDPOINT' };
  const v = model.validateLink(fromR.node, toR.node, type, toR.kind, { fromKind: fromR.kind, forCreate: true });
  return v.ok ? null : { error: v.error, status: 400, code: v.code };
}

function recheckLink({ fromId, toId, type }, nodes, perms, isPM) {
  const fromR = nodes.get(fromId);
  const toR = nodes.get(toId);
  const issue = linkEndpointIssue(type, fromR, toR, perms, isPM);
  if (issue) throw bad(issue.error, issue.status, issue.code);
  return { fromR, toR };
}

async function createBulk(req) {
  const pid = req.params.pid;
  const b = req.body || {};
  if (!Array.isArray(b.links) || !b.links.length) throw bad('links en az bir bağlantı içermeli.', 400, 'INVALID_FIELD');
  if (b.links.length > BULK_LINK_LIMITS.create)
    throw bad(`Tek istekte en fazla ${BULK_LINK_LIMITS.create} bağlantı.`, 400, 'TOO_MANY_LINKS');
  const o = requireLinkOps();
  // D1: istege bagli ortak gerekce (her bag icin ayni; tek bag kurmadaki kural ve sinir).
  const rationale = b.rationale;
  if (rationale !== undefined && rationale !== null && typeof rationale !== 'string')
    throw bad('rationale metin ya da null olmalıdır.', 400, 'INVALID_FIELD');
  if (typeof rationale === 'string' && rationale.trim().length > LINK_RATIONALE_MAX)
    throw bad(`Bağlantı gerekçesi en fazla ${LINK_RATIONALE_MAX} karakter olabilir.`, 400, 'RATIONALE_TOO_LONG');
  const seen = new Set();
  const ready = [];
  const blocked = [];
  const skipped = [];
  const perms = await userPermissions(prisma, req);
  for (const [index, l] of b.links.entries()) {
    const link = { fromId: String(l?.fromId ?? ''), toId: String(l?.toId ?? ''), type: String(l?.type ?? '') };
    const key = `${link.fromId}|${link.toId}|${link.type}`;
    if (seen.has(key)) {
      skipped.push({ index, ...link, reason: 'duplicate' });
      continue;
    }
    seen.add(key);
    try {
      const p = await o.prepare(pid, rationale === undefined ? link : { ...link, rationale }, req);
      if (!linkEndpointReadable(perms, p.fromR) || !linkEndpointReadable(perms, p.toR))
        throw bad('Bağlantının bir veya iki ucu bulunamadı.', 404, 'NOT_FOUND');
      if (p.dup) skipped.push({ index, ...link, reason: 'already_linked', linkId: p.dup.id });
      else ready.push({ index, link, p });
    } catch (e) {
      if (!e?.status || e.status >= 500) throw e;
      blocked.push({ index, ...link, status: e.status, code: e.code || null, error: e.message });
    }
  }
  if (blocked.length && b.abortOnError === true)
    throw bad('Bazı bağlantılar kurulamıyor; hiçbiri yazılmadı.', 409, 'BULK_LINK_BLOCKED', { blocked, skipped });
  const batchId = randomUUID();
  const actor = actorOf(req);
  let undoExpiresAt = null;
  const run = (fn) => o.withRationale(rationale, () => bulkBatchStore.run({ batchId }, fn));
  const created = ready.length
    ? await run(() =>
        bulkWriteTx(o, req, pid, ready, async (tx, nodes, freshPerms, isPM) => {
          const out = [];
          // Yetki ya da kilit nedeniyle zaten yazilamayacak bag icin gerekce sorulmaz.
          const writable = ready.filter(
            ({ link: l }) => !linkEndpointIssue(l.type, nodes.get(l.fromId), nodes.get(l.toId), freshPerms, isPM),
          );
          await assertItemReviewReasonTx(
            tx,
            writable.flatMap(({ link: l }) => [l.fromId, l.toId]),
          );
          for (const r of ready) {
            await tx.$executeRawUnsafe('SAVEPOINT gitsis_bulk_link');
            let row;
            try {
              const ends = recheckLink(r.link, nodes, freshPerms, isPM);
              await assertMapItemLink(tx, pid, r.link.fromId, r.link.toId, r.link.type);
              row = await o.createTx(tx, pid, r.link, { ...r.p, ...ends }, actor);
            } catch (raw) {
              // Doküman kilidini veritabanı da uygular. Bu ret öteki bağları düşürmez.
              const e = qdmsWriteError(raw) ?? raw;
              const unique = e?.code === 'P2002';
              if (!unique && (!e?.status || e.status >= 500 || e.code === 'CHANGE_NOTE_REQUIRED')) throw e;
              await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT gitsis_bulk_link');
              await tx.$executeRawUnsafe('RELEASE SAVEPOINT gitsis_bulk_link');
              if (unique) skipped.push({ index: r.index, ...r.link, reason: 'already_linked' });
              else
                blocked.push({
                  index: r.index,
                  ...r.link,
                  status: e.status,
                  code: e.code || null,
                  error: e.message,
                  atWrite: true,
                });
              continue;
            }
            await tx.$executeRawUnsafe('RELEASE SAVEPOINT gitsis_bulk_link');
            out.push({
              index: r.index,
              id: row.id,
              fromId: row.fromId,
              toId: row.toId,
              type: row.type,
              treeParentSet: row.treeParentSet ?? false,
            });
          }
          // abortOnError: yazma aninda engellenen varsa da hicbiri yazilmaz (transaction geri alinir).
          if (b.abortOnError === true && blocked.length)
            throw bad('Bazı bağlantılar kurulamıyor; hiçbiri yazılmadı.', 409, 'BULK_LINK_BLOCKED', {
              blocked,
              skipped,
            });
          if (out.length) {
            const links = await tx.traceabilityLink.findMany({
              where: { projectId: pid, id: { in: out.map((r) => r.id) } },
            });
            const adopted = await tx.requirement.findMany({
              where: { projectId: pid, id: { in: out.filter((r) => r.treeParentSet).map((r) => r.toId) } },
              select: { id: true, version: true },
            });
            const versions = new Map(adopted.map((r) => [r.id, r.version]));
            const payload = {
              version: 1,
              links: links.map((l) => ({
                id: l.id,
                fromId: l.fromId,
                toId: l.toId,
                type: l.type,
                createdAt: l.createdAt.toISOString(),
                createdBy: l.createdBy,
                isSuspect: l.isSuspect,
                suspectFromSource: l.suspectFromSource,
                suspectFromTarget: l.suspectFromTarget,
                treeParentSet: out.find((r) => r.id === l.id).treeParentSet,
                ...(versions.has(l.toId) ? { childVersion: versions.get(l.toId) } : {}),
              })),
            };
            const expiresAt = new Date(Date.now() + BULK_UNDO_WINDOW_MS);
            await tx.linkBulkBatch.create({
              data: {
                id: batchId,
                projectId: pid,
                actorId: actor,
                endpointIds: [...new Set(links.flatMap((l) => [l.fromId, l.toId]))],
                payload,
                expiresAt,
                clearanceLevel: Math.max(...links.map((l) => l.clearanceLevel)),
              },
            });
            undoExpiresAt = expiresAt.toISOString();
            await audit(tx, pid, {
              action: 'BULK_LINK_CREATED',
              entityType: 'link-batch',
              entityId: batchId,
              actor,
              newValue: JSON.stringify({ count: out.length }),
              clearanceLevel: Math.max(...links.map((l) => l.clearanceLevel)),
              message: `${out.length} bağlantı toplu işlemle kuruldu.`,
            });
          }
          return out;
        }),
      )
    : [];
  if (created.length) await o.cascade(pid);
  return {
    batchId: created.length ? batchId : null,
    batchTag: created.length ? batchTag(batchId) : null,
    undoExpiresAt,
    created,
    skipped,
    blocked,
    summary: { requested: b.links.length, created: created.length, skipped: skipped.length, blocked: blocked.length },
  };
}

async function undoBulk(req) {
  const pid = req.params.pid;
  const batchId = req.body?.batchId;
  if (typeof batchId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId))
    throw bad('Geçerli batchId zorunlu.', 400, 'INVALID_FIELD');
  const actor = actorOf(req);
  const o = requireLinkOps();
  const perms = await userPermissions(prisma, req);
  const missing = () => bad('Toplu işlem bulunamadı.', 404, 'NOT_FOUND');
  if (!permits(perms, 'read')) throw missing();
  return bulkBatchStore.run({ batchId }, () =>
    o.projectTx(pid, async (tx) => {
      const header = await tx.linkBulkBatch.findFirst({
        where: { id: batchId, projectId: pid, actorId: actor },
        select: { id: true, endpointIds: true, expiresAt: true, undoneAt: true, clearanceLevel: true },
      });
      if (!header) throw missing();
      // Standalone cascade: cascade kilidi → satır kilitleri. Aynı sırayı koru;
      // hesap aşamasındaki yeniden alma aynı transaction içinde zararsızdır.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cascade:${pid}`}))`;
      // Onay/gizlilik değişimi, yetki denetimi ile silme arasına giremez.
      // Ham SQL yalnız zaten aktör/proje/etiket kapısından geçen batch uçlarını
      // kendi proje, canlılık, gizlilik ve tip okuma kapsamıyla kilitler.
      const level = currentClearance() ?? 1;
      const reqTypes = allowedTypes(perms, 'read', 'requirement');
      const testTypes = allowedTypes(perms, 'read', 'testcase');
      await tx.$queryRaw`SELECT id FROM "Requirement" WHERE "projectId" = ${pid}
        AND id = ANY(${header.endpointIds}::text[]) AND "clearanceLevel" <= ${level}
        AND "deletedAt" IS NULL AND type = ANY(${reqTypes}::text[]) ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "TestCase" WHERE "projectId" = ${pid}
        AND id = ANY(${header.endpointIds}::text[]) AND "clearanceLevel" <= ${level}
        AND "deletedAt" IS NULL AND type = ANY(${testTypes}::text[]) ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "GlossaryTerm" WHERE "projectId" = ${pid}
        AND id = ANY(${header.endpointIds}::text[]) AND "deletedAt" IS NULL ORDER BY id FOR UPDATE`;
      const endpoints = await resolveMany(pid, header.endpointIds, tx);
      if (header.endpointIds.some((id) => !linkEndpointReadable(perms, endpoints.get(id)))) throw missing();
      // Tamamlanmış çağrı yeniden yazmaz; aktör/proje ve güncel okuma yine denetlenir.
      if (header.undoneAt) return { ok: true, batchId, alreadyUndone: true, removed: 0 };
      if (header.expiresAt.getTime() < Date.now())
        throw bad('Toplu işlemi geri alma süresi doldu.', 409, 'BULK_UNDO_EXPIRED');
      const receipt = await tx.linkBulkBatch.findFirst({
        where: { id: batchId, projectId: pid, actorId: actor },
        select: { payload: true },
      });
      const links = receipt?.payload?.version === 1 ? receipt.payload.links : null;
      if (!Array.isArray(links) || !links.length || links.length > BULK_LINK_LIMITS.create)
        throw bad('Toplu işlem kaydı geçersiz.', 409, 'BULK_UNDO_CHANGED');
      const [current, causes] = await Promise.all([
        tx.traceabilityLink.findMany({ where: { projectId: pid, id: { in: links.map((l) => l.id) } } }),
        tx.suspectCause.findMany({
          where: { projectId: pid, linkId: { in: links.map((l) => l.id) } },
          select: { linkId: true },
        }),
      ]);
      const currentById = new Map(current.map((l) => [l.id, l]));
      const withCauses = new Set(causes.map((c) => c.linkId));
      await o.prepareUndoTx(tx, links, req);
      for (const link of links)
        await o.undoTx(tx, pid, link, req, {
          link: currentById.get(link.id),
          fromR: endpoints.get(link.fromId),
          toR: endpoints.get(link.toId),
          hasCauses: withCauses.has(link.id),
        });
      await o.cascadeTx(tx, pid, actor);
      await tx.linkBulkBatch.update({ where: { id: batchId }, data: { undoneAt: new Date() } });
      await audit(tx, pid, {
        action: 'BULK_LINK_UNDONE',
        entityType: 'link-batch',
        entityId: batchId,
        actor,
        clearanceLevel: header.clearanceLevel,
        newValue: JSON.stringify({ count: links.length }),
        reason: 'Toplu bağlantı oluşturma işlemi geri alındı.',
        message: `${links.length} bağlantının toplu işlemi geri alındı.`,
      });
      return { ok: true, batchId, alreadyUndone: false, removed: links.length };
    }),
  );
}

export function bulkLinkRouter() {
  const r = express.Router({ mergeParams: true });
  r.put(
    '/links/verifies',
    wrap(async (req, res) => {
      const { saveVerification } = await import('./verificationWrite.js');
      res.set('Cache-Control', 'no-store').json(await saveVerification(req));
    }),
  );
  r.post(
    '/links/bulk/undo',
    wrap(async (req, res) => res.set('Cache-Control', 'no-store').json(await undoBulk(req))),
  );
  r.post(
    '/links/check-bulk',
    wrap(async (req, res) => res.set('Cache-Control', 'no-store').json(await checkBulk(req))),
  );
  r.post(
    '/links/bulk',
    wrap(async (req, res) => {
      const out = await createBulk(req);
      res
        .status(out.created.length ? 201 : 409)
        .json(out.created.length ? out : { error: 'Hiçbir bağlantı kurulamadı.', code: 'NO_LINKS_CREATED', ...out });
    }),
  );
  return r;
}
