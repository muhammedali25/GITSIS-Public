// ============================================================================
//  documentMap.js — Belge haritasi (denetim/belge-haritasi/SOZLESME.md §1-§2).
//
//  Yollar (/api/projects/:pid altinda; :pid guard'i IDOR'u denetler):
//    GET    /document-map                 belgeler (blok) + belge baglari + canEdit
//    POST   /document-links               { fromDocumentId, toDocumentId, kind, customName?, note?, restoreOf? } -> 201 bag
//           restoreOf: { createdAt } — silinen bagin geri alinmasi: bag ESKI kurulus zamaniyla yazilir,
//           boylece "en eski yapisal bag" ve dolayisiyla ust belge aynen geri gelir (gecersizse yok sayilir).
//    PATCH  /document-links/:linkId       { kind?, customName?, note?, fromDocumentId?, toDocumentId? } -> bag (dongu / tekrar yeniden denetlenir)
//    DELETE /document-links/:linkId       { reason } -> 204 (bag silme gerekcesi zorunlu, /links/:id gibi)
//    PUT    /document-map/positions       { positions: [{ documentId, x, y }] } -> { saved }
//
//  Kurallar
//  - Kaynak → hedef. appendix: ek → ana doküman. other: customName zorunludur.
//  - Yön değişikliği aynı iki ucu ters sırada gönderir. Her iki uç için yazma izni gerekir.
//  - Kendine bag 400 DOCUMENT_LINK_SELF; ayni bag 409 DOCUMENT_LINK_EXISTS;
//    satisfies + verifies birlikte dongusuz (409 DOCUMENT_LINK_CYCLE); diğer türler serbest.
//  - Iki uc da projede ve cagiranca okunabilir olmali (istek kapsamli Prisma: gizlilik).
//    Bir ucu okunamayan bag hic dondurulmez; yazma yollarinda 404 DOCUMENT_LINK_NOT_FOUND.
//  - Yazma izni PATCH /spec-documents/:docId ile ayni: manage_documents + kaynak (from)
//    belgenin yasam dongusu kapisi (loadDocumentForWrite).
//  - Geriye uyum: Document.parentDocumentId = belgenin EN ESKI satisfies/verifies baginin
//    hedefi (yoksa null); her bag degisikliginde ayni transaction'da esitlenir
//    (syncPrimaryParentTx). Eski cagiranlar (POST/PATCH spec-documents parentDocumentId)
//    setParentDocumentTx ile eslesen bagi kurar ve onceki ust belgeye bagi kaldirir.
// ============================================================================
import express from 'express';
import { documentMilestones } from './documentMilestones.js';
import { addPresenceRoutes } from './documentPresence.js';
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
  optString,
  reasonOf,
} from './chainCommon.js';
import {
  loadDocument,
  loadDocumentForWrite,
  readableNodeWhere,
  readableTypes,
  withDocumentWriter,
  DOC_LIST_MAX,
} from './specDocuments.js';
import { assertReviewReasonTx } from './changeNotePolicy.js';
import { coverageForLinks } from './documentLinkCoverage.js';
import { ensureItemLinkRulesTx, reversedVerificationTx } from './documentLinkRules.js';
import {
  ANNOTATION_MAX,
  MAP_COLORS,
  annotationSize,
  annotationView,
  documentMapExtrasRouter,
} from './documentMapExtras.js';
import { qdmsContentLocked, qdmsGuardsFor } from './qdmsGuard.js';
import { approvalState, DOCUMENT_STATUS_OF_CATEGORY, loadWorkflowModel } from './workflow.js';

export const DOCUMENT_LINK_KINDS = ['satisfies', 'verifies', 'references', 'appendix', 'derived', 'supports', 'other'];

export function linkCustomName(kind, value) {
  if (kind !== 'other') {
    if (value != null && value !== '')
      throw bad('Özel ad yalnızca Diğer ilişkisi için kullanılabilir.', 400, 'INVALID_FIELD');
    return null;
  }
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || [...name].length > 100 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name) || !/[^\s\p{Cf}]/u.test(name))
    throw bad('İlişki adı 1 ile 100 karakter arasında ve tek satır olmalıdır.', 400, 'INVALID_FIELD', {
      field: 'customName',
    });
  return name;
}
/** Dongusuz kalmasi gereken (ve parentDocumentId'yi belirleyen) bag turleri. */
export const STRUCTURAL_LINK_KINDS = ['satisfies', 'verifies'];
export const MAX_POSITIONS = 500;
export const POSITION_LIMIT = 100000;
const NOTE_MAX = 2000;

/** Eski parentDocumentId icin bag turu: belgenin tipi 'testItem' tasiyorsa verifies, degilse satisfies. */
export const parentLinkKind = (nodeKinds) =>
  Array.isArray(nodeKinds) && nodeKinds.includes('testItem') ? 'verifies' : 'satisfies';

const isStructural = (kind) => STRUCTURAL_LINK_KINDS.includes(kind);

export function documentLinkView(l, metric, { missingRules } = {}) {
  return {
    // Yalniz yazma yanitlarinda: madde baglari icin eksik kalan (eklenmeyen) kurallar
    // (documentLinkRules.js yetki kurali); bos dizi = hicbir eksik yok.
    ...(Array.isArray(missingRules) ? { missingRules } : {}),
    id: l.id,
    projectId: l.projectId,
    fromDocumentId: l.fromDocumentId,
    toDocumentId: l.toDocumentId,
    kind: l.kind,
    customName: l.customName ?? null,
    note: l.note,
    createdBy: l.createdBy,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
    coverage: isStructural(l.kind) ? (metric?.coverage ?? null) : null,
    suspect: metric?.suspect ?? 0,
  };
}

// ===========================================================================
//  KANCA — kapsama / supheli (SOZLESME §4, ajan 5). TEK cagri yeri.
//  Donus: Map(linkId -> { coverage: { total, covered, percent } | null, suspect: number }).
//  Istek kapsamli Prisma ile (gizlilik + cop kutusu SQL'de); toplu, sabit sorgu sayisi.
// ===========================================================================
async function linkMetrics(db, pid, links, ctx) {
  return coverageForLinks(db, pid, links, ctx);
}

// ---------------------------------------------------------------------------
//  parentDocumentId esitleme (specDocuments.js de cagirir)
// ---------------------------------------------------------------------------

/**
 * Belgenin parentDocumentId'sini EN ESKI satisfies/verifies baginin hedefine esitler.
 * Ham SQL: cagiranin gizlilik kapsamindan bagimsiz (tum baglar sayilir); updatedAt degismez.
 * @returns {Promise<string|null>} yeni parentDocumentId
 */
export async function syncPrimaryParentTx(tx, docId) {
  const [first] = await tx.$queryRaw`
    SELECT "toDocumentId" FROM "DocumentLink"
    WHERE "fromDocumentId" = ${docId} AND kind IN ('satisfies', 'verifies')
    ORDER BY "createdAt" ASC, id ASC LIMIT 1`;
  const parent = first?.toDocumentId ?? null;
  await tx.$executeRaw`
    UPDATE "Document" SET "parentDocumentId" = ${parent}
    WHERE id = ${docId} AND "parentDocumentId" IS DISTINCT FROM ${parent}`;
  return parent;
}

/** Birden cok belge icin syncPrimaryParentTx. */
export async function syncPrimaryParentsTx(tx, docIds) {
  for (const id of new Set(docIds)) await syncPrimaryParentTx(tx, id);
}

/**
 * Belge silme: `remove()` (belgenin silinmesi; baglar FK ile CASCADE gider) sonrasinda,
 * silinen belgeye satisfies/verifies ile baglanan belgelerin parentDocumentId'si yeniden hesaplanir
 * (FK SET NULL yerine sonraki en eski bagin hedefi).
 */
export async function withParentResyncTx(tx, docId, remove) {
  const rows = await tx.$queryRaw`
    SELECT DISTINCT "fromDocumentId" AS id FROM "DocumentLink"
    WHERE "toDocumentId" = ${docId} AND kind IN ('satisfies', 'verifies')`;
  const out = await remove();
  await syncPrimaryParentsTx(
    tx,
    rows.map((r) => r.id).filter((id) => id !== docId),
  );
  return out;
}

/**
 * satisfies + verifies grafiginde from -> to eklemek dongu olusturur mu (to'dan from'a yol var mi)?
 * Dongu GIZLI belgeler uzerinden de kapanabilir, bu yuzden ham SQL ile TUM baglar yurunur. Yanit
 * (409 DOCUMENT_LINK_CYCLE) yalniz genel bir ileti tasir: yol, belge kimligi ya da kodu YOKTUR.
 * Kabul edilen odunlesim: reddin kendisi, cagiranin goremedigi bir yolun VAR oldugunu sezdirebilir
 * (varlik sinyali); grafigin dongusuz kalmasi bundan onemlidir.
 */
async function assertAcyclicTx(tx, pid, fromId, toId, excludeLinkId = null) {
  const edges = await tx.$queryRaw`
    SELECT "fromDocumentId" AS f, "toDocumentId" AS t FROM "DocumentLink"
    WHERE "projectId" = ${pid} AND kind IN ('satisfies', 'verifies')
      AND id IS DISTINCT FROM ${excludeLinkId}`;
  const out = new Map();
  for (const e of edges) {
    if (!out.has(e.f)) out.set(e.f, []);
    out.get(e.f).push(e.t);
  }
  const seen = new Set([toId]);
  const stack = [toId];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === fromId) throw bad('Bu bağlantı dokümanlar arasında döngü oluşturur.', 409, 'DOCUMENT_LINK_CYCLE');
    for (const next of out.get(cur) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      stack.push(next);
    }
  }
}

/** Denetim metni icin belge kodlari; cagiranin okuyamadigi belge kimligiyle yazilir. */
async function codesOf(tx, pid, ids) {
  const rows = await tx.document.findMany({
    where: { projectId: pid, id: { in: ids } },
    select: { id: true, code: true },
  });
  const map = new Map(rows.map((d) => [d.id, d.code]));
  return (id) => map.get(id) ?? id;
}

function auditLink(tx, pid, action, link, { actor, code, reason, oldValue, newValue, field, message }) {
  return audit(tx, pid, {
    action,
    entityType: 'document-link',
    entityId: link.id,
    textId: `${code(link.fromDocumentId)} -> ${code(link.toDocumentId)}`,
    actor,
    ...(field ? { field } : {}),
    ...(reason ? { reason } : {}),
    ...(oldValue !== undefined ? { oldValue: auditValue(oldValue) } : {}),
    ...(newValue !== undefined ? { newValue: auditValue(newValue) } : {}),
    message,
  });
}

const linkAuditValue = (l) => ({
  fromDocumentId: l.fromDocumentId,
  toDocumentId: l.toDocumentId,
  kind: l.kind,
  ...(l.customName ? { customName: l.customName } : {}),
  note: l.note,
});

/**
 * Eski cagiranlar (POST / PATCH /spec-documents parentDocumentId): ust belgeyi BAG olarak yazar.
 *  - ONCEKI ust belge cagiranin GORDUGU ust belgedir: `previousParentId` okunabiliyorsa o, degilse
 *    belgenin OKUNABILIR en eski satisfies/verifies baginin hedefi. Okunamayan belgeye giden bag
 *    asla silinmez, kimligi denetim kaydina / yanita yazilmaz (gizlilik).
 *  - onceki != parentId ise belgeden onceki ust belgeye satisfies/verifies baglari kaldirilir;
 *  - parentId verilmisse eslesen bag (tur kurali: parentLinkKind) yoksa kurulur (dongu denetimi) ve
 *    birincil (en eski) bag yapilir; boylece parentDocumentId istenen deger olur.
 *  - parentId null ise kalan en eski satisfies/verifies bagi ust belge olur (yoksa null).
 * Cagiran her iki belgeyi zaten yuklemis / izin denetimini yapmis olmalidir. `tx` istek kapsamli
 * olmalidir (Document gizlilik suzgeci). Donen deger ham esitlemedir: DTO'ya yazmadan once
 * specDocuments.redactHiddenParents ile suzulur.
 * @returns {Promise<string|null>} esitlenmis parentDocumentId
 */
export async function setParentDocumentTx(
  tx,
  pid,
  { docId, typeKey, previousParentId: claimedPrevious = null, parentId = null, actor = null },
) {
  const structural = await tx.documentLink.findMany({
    where: { projectId: pid, fromDocumentId: docId, kind: { in: STRUCTURAL_LINK_KINDS } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { toDocumentId: true },
  });
  const candidates = [...new Set([claimedPrevious, ...structural.map((l) => l.toDocumentId)].filter(Boolean))];
  const readable = new Set(
    candidates.length
      ? (await tx.document.findMany({ where: { projectId: pid, id: { in: candidates } }, select: { id: true } })).map(
          (d) => d.id,
        )
      : [],
  );
  const previousParentId =
    claimedPrevious && readable.has(claimedPrevious)
      ? claimedPrevious
      : (structural.map((l) => l.toDocumentId).find((id) => readable.has(id)) ?? null);
  // Bağın iki ucu da değişmiş sayılır. Zaten kurulu olan bağ için gerekçe sorulmaz.
  const removes = previousParentId && previousParentId !== parentId;
  const adds = parentId && !structural.some((l) => l.toDocumentId === parentId);
  if (removes || adds) await assertReviewReasonTx(tx, [docId, removes && previousParentId, adds && parentId]);
  const code = await codesOf(tx, pid, [docId, previousParentId, parentId].filter(Boolean));
  if (previousParentId && previousParentId !== parentId) {
    const old = await tx.documentLink.findMany({
      where: {
        projectId: pid,
        fromDocumentId: docId,
        toDocumentId: previousParentId,
        kind: { in: STRUCTURAL_LINK_KINDS },
      },
    });
    for (const l of old) {
      await tx.documentLink.delete({ where: { id: l.id } });
      await auditLink(tx, pid, 'DOCUMENT_LINK_DELETE', l, {
        actor,
        code,
        oldValue: linkAuditValue(l),
        message: `Belge bağlantısı kaldırıldı (üst belge değişti): ${code(l.fromDocumentId)} «${l.kind}» ${code(l.toDocumentId)}.`,
      });
    }
  }
  if (parentId) {
    if (parentId === docId) throw bad('Belge kendisine bağlanamaz.', 400, 'DOCUMENT_LINK_SELF');
    let link = await tx.documentLink.findFirst({
      where: { projectId: pid, fromDocumentId: docId, toDocumentId: parentId, kind: { in: STRUCTURAL_LINK_KINDS } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!link) {
      await assertAcyclicTx(tx, pid, docId, parentId);
      const type = typeKey
        ? await tx.documentType.findUnique({
            where: { projectId_key: { projectId: pid, key: typeKey } },
            select: { nodeKinds: true },
          })
        : null;
      link = await tx.documentLink.create({
        data: {
          projectId: pid,
          fromDocumentId: docId,
          toDocumentId: parentId,
          kind: parentLinkKind(type?.nodeKinds),
          createdBy: actor,
        },
      });
      await auditLink(tx, pid, 'DOCUMENT_LINK_CREATE', link, {
        actor,
        code,
        newValue: linkAuditValue(link),
        message: `Belge bağlantısı kuruldu (üst belge): ${code(docId)} «${link.kind}» ${code(parentId)}.`,
      });
    }
    // Istenen ust belge birincil olsun: bag en eski satisfies/verifies bagindan once tarihlenir.
    // (Zaman aritmetigi SQL'de: saat dilimsiz sutun + JS Date donusumu kaymasin.)
    await tx.$executeRaw`
      UPDATE "DocumentLink" l SET "createdAt" = m.first - interval '1 millisecond'
      FROM (SELECT MIN("createdAt") AS first FROM "DocumentLink"
            WHERE "fromDocumentId" = ${docId} AND kind IN ('satisfies', 'verifies') AND id <> ${link.id}) m
      WHERE l.id = ${link.id} AND m.first IS NOT NULL AND m.first <= l."createdAt"`;
  }
  return syncPrimaryParentTx(tx, docId);
}

// ---------------------------------------------------------------------------
//  Yardimcilar (yollar)
// ---------------------------------------------------------------------------
function kindOf(v) {
  if (!DOCUMENT_LINK_KINDS.includes(v))
    throw bad(`kind ${DOCUMENT_LINK_KINDS.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
  return v;
}
/**
 * restoreOf: { createdAt: ISO } — gecerliyse (gecmiste, makul) Date, aksi halde null (sessizce yok sayilir).
 * Cagiran manage_documents iznini zaten denetlemistir.
 */
const RESTORE_MIN = Date.UTC(2000, 0, 1);
export function restoredCreatedAtOf(v, now = Date.now()) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const raw = v.createdAt;
  if (typeof raw !== 'string' || raw.length > 40) return null;
  const d = new Date(raw);
  const t = d.getTime();
  if (Number.isNaN(t) || t >= now || t < RESTORE_MIN) return null;
  return d;
}

function idOf(v, label) {
  if (typeof v !== 'string' || !v.trim()) throw bad(`${label} zorunludur.`, 400, 'INVALID_FIELD');
  return v.trim();
}

// Proje kilidini aldıktan sonra oturumu, proje rolünü ve izni yeniden değerlendir.
function writeLink(req, pid, run) {
  return projectTx(pid, (tx) =>
    withDocumentWriter(tx, req, pid, async (_, fresh) => {
      await assertPerm(fresh, 'manage_documents');
      return run(tx, fresh);
    }),
  );
}

/** Uçlardan biri okunamıyorsa bağ yokmuş gibi 404 döner. */
async function loadLinkForWrite(tx, pid, linkId, req) {
  const link = await tx.documentLink.findFirst({ where: { id: String(linkId), projectId: pid } });
  const missing = () => bad('Doküman bağlantısı bulunamadı.', 404, 'DOCUMENT_LINK_NOT_FOUND');
  if (!link) throw missing();
  try {
    const to = await loadDocument(pid, link.toDocumentId, tx);
    const from = await loadDocumentForWrite(pid, link.fromDocumentId, req, tx);
    return { link, from, to };
  } catch (e) {
    if (e?.code === 'DOCUMENT_NOT_FOUND') throw missing();
    throw e;
  }
}

async function assertNoDuplicateTx(tx, pid, fromId, toId, kind, excludeId = null) {
  const dup = await tx.documentLink.findFirst({
    where: {
      projectId: pid,
      fromDocumentId: fromId,
      toDocumentId: toId,
      kind,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  if (dup) throw bad('Bu doküman bağlantısı zaten var.', 409, 'DOCUMENT_LINK_EXISTS', { linkId: dup.id });
}

function colorOf(v) {
  if (!MAP_COLORS.includes(v))
    throw bad(`color ${MAP_COLORS.map((c) => `'${c}'`).join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
  return v;
}

function finiteCoord(v, label) {
  const n = typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n)) throw bad(`${label} sonlu bir sayı olmalı.`, 400, 'INVALID_FIELD');
  return Math.max(-POSITION_LIMIT, Math.min(POSITION_LIMIT, n));
}

// ---------------------------------------------------------------------------
//  Router
// ---------------------------------------------------------------------------
/**
 * Belge bağını İŞLEM İÇİNDE kurar (yinelenme + döngü denetimi, üst belge eşitlemesi, denetim kaydı).
 * `from` / `to`: çağıranın yetki ve görünürlük denetiminden geçirdiği belge satırları ({ id, code, typeKey }).
 * POST /document-links ve POST /spec-documents `linkTo` dalı aynı yolu kullanır.
 */
export async function createDocumentLinkTx(
  tx,
  pid,
  { from, to, kind, customName, note = '', actor, canManageModel = false, restoredCreatedAt = null },
) {
  if (!DOCUMENT_LINK_KINDS.includes(kind)) throw bad('Geçersiz bağlantı türü.', 400, 'INVALID_FIELD');
  if (from.id === to.id) throw bad('Doküman kendisine bağlanamaz.', 400, 'DOCUMENT_LINK_SELF');
  await assertNoDuplicateTx(tx, pid, from.id, to.id, kind);
  if (isStructural(kind)) await assertAcyclicTx(tx, pid, from.id, to.id);
  if (kind === 'verifies' && (await reversedVerificationTx(tx, pid, from, to))) {
    // A client-supplied timestamp alone must not turn a new link into a legacy undo.
    const deleted =
      restoredCreatedAt &&
      (await tx.auditLog.findFirst({
        where: {
          projectId: pid,
          entityType: 'document-link',
          action: 'DOCUMENT_LINK_DELETE',
          oldValue: auditValue(linkAuditValue({ fromDocumentId: from.id, toDocumentId: to.id, kind, note })),
        },
        select: { id: true },
      }));
    if (!deleted)
      throw bad(
        'Test dokümanı gereksinim dokümanını doğrular. Bağlantının yönünü çevirin.',
        400,
        'DOCUMENT_LINK_VERIFY_DIRECTION',
      );
  }
  await assertReviewReasonTx(tx, [from.id, to.id]);
  const l = await tx.documentLink.create({
    data: {
      projectId: pid,
      fromDocumentId: from.id,
      toDocumentId: to.id,
      kind,
      customName: linkCustomName(kind, customName),
      note,
      createdBy: actor,
      ...(restoredCreatedAt ? { createdAt: restoredCreatedAt } : {}),
    },
  });
  if (isStructural(kind)) await syncPrimaryParentTx(tx, from.id);
  await auditLink(tx, pid, 'DOCUMENT_LINK_CREATE', l, {
    actor,
    code: (id) => (id === from.id ? from.code : to.code),
    newValue: linkAuditValue(l),
    message: restoredCreatedAt
      ? `Doküman bağlantısı geri yüklendi (silme geri alındı; ilk kuruluş zamanı ${restoredCreatedAt.toISOString()} korundu): ${from.code} «${kind}» ${to.code}.`
      : `Doküman bağlantısı kuruldu: ${from.code} «${kind}» ${to.code}.`,
  });
  // SOZLESME §4: iki belgenin maddeleri arasinda bag kurulabilsin (eksik `allowed` kurallar; kural silinmez).
  // Yetkisiz cagiranda kural eklenmez; eksikler `missingRules` olarak yanita gider.
  const rules = await ensureItemLinkRulesTx(tx, pid, {
    fromDocumentId: from.id,
    toDocumentId: to.id,
    kind,
    actor,
    from,
    to,
    canManageModel,
  });
  return Object.assign(l, { missingRules: rules.missingRules });
}

/** Tekilleştirilmiş ve doğrulanmış konumları tek SQL deyiminde yazar. */
function frameIdsOf(list) {
  if (!Array.isArray(list) || list.length > ANNOTATION_MAX)
    throw bad('outsideFrames bir dizi olmalı.', 400, 'INVALID_FIELD');
  return [...new Set(list.map((id) => idOf(id, 'outsideFrames')))];
}

export function upsertMapPositions(db, pid, positions) {
  return db.$executeRaw`
    WITH positions AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(positions)}::jsonb)
        AS p(id text, x float8, y float8, color text, outside jsonb)
    )
    INSERT INTO "DocumentMapPosition" ("documentId", "projectId", x, y, color, "outsideFrames", "updatedAt")
    SELECT id, ${pid}::text, x, y, COALESCE(color, ''),
      ARRAY(SELECT jsonb_array_elements_text(COALESCE(outside, '[]'::jsonb))), CURRENT_TIMESTAMP FROM positions
    ON CONFLICT ("documentId") DO UPDATE SET x = EXCLUDED.x, y = EXCLUDED.y,
      color = COALESCE((SELECT p.color FROM positions p WHERE p.id = EXCLUDED."documentId"), "DocumentMapPosition".color),
      "outsideFrames" = CASE WHEN EXISTS (
        SELECT 1 FROM positions p WHERE p.id = EXCLUDED."documentId" AND p.outside IS NOT NULL
      ) THEN EXCLUDED."outsideFrames" ELSE "DocumentMapPosition"."outsideFrames" END,
      "updatedAt" = CURRENT_TIMESTAMP`;
}

export function documentMapRouter() {
  const r = express.Router({ mergeParams: true });
  addPresenceRoutes(r);

  r.get(
    '/document-map',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      // Istek kapsamli Prisma: gizlilik etiketi okunamayan belgeler hic gelmez.
      const docs = await prisma.document.findMany({
        where: { projectId: pid },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: DOC_LIST_MAX + 1,
        select: {
          id: true,
          code: true,
          title: true,
          versionLabel: true,
          status: true,
          typeKey: true,
          ownerId: true,
          euroOfficeFormat: true,
          cloudUrl: true,
          clearanceLevel: true,
        },
      });
      const truncated = docs.length > DOC_LIST_MAX;
      // 17b: istege bagli suzgec (status virgullu liste, q kod/baslik); yalniz belgeleri daraltir, bag iki ucu kalirsa doner.
      const statuses =
        typeof req.query.status === 'string' && req.query.status.trim()
          ? new Set(
              req.query.status
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean),
            )
          : null;
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const candidates = docs
        .slice(0, DOC_LIST_MAX)
        .filter((d) => !q || d.code.toLowerCase().includes(q) || (d.title || '').toLowerCase().includes(q));
      const { approvalBadges } = await import('./documentRounds.js');
      const badges = await approvalBadges(candidates, req.auth?.userId ?? null);
      // Haritanın standart durumları saklıdır. Özel bir süzgeç anahtarı, yalnız
      // belgenin etkin akışında onaya eşlenen durumla eşleşebilir.
      const customCodes = new Set(statuses);
      for (const standard of Object.values(DOCUMENT_STATUS_OF_CATEGORY)) customCodes.delete(standard);
      const workflows = customCodes.size && candidates.length ? await loadWorkflowModel(prisma, pid) : null;
      const list = candidates.flatMap((doc) => {
        const display = badges.get(doc.id)?.displayStatus;
        if (display) doc = { ...doc, status: display };
        if (badges.get(doc.id)?.state !== 'completed') return !statuses || statuses.has(doc.status) ? [doc] : [];
        if (statuses && !statuses.has('approved')) {
          const flow = workflows?.workflowForDocument(doc.typeKey);
          if (!flow || !customCodes.has(approvalState(flow)?.key)) return [];
        }
        return [{ ...doc, status: 'approved' }];
      });
      const ids = list.map((d) => d.id);
      const { documentRevisions } = await import('./docBaselines.js');
      const readable = await readableTypes(req);
      const [types, counts, positions, links, canEdit, annotations, milestones, revisions, guards] = await Promise.all([
        prisma.documentType.findMany({
          where: { projectId: pid },
          select: { key: true, name: true, shortCode: true, nodeKinds: true, authoringPurpose: true },
        }),
        ids.length
          ? prisma.documentNode.groupBy({
              by: ['documentId'],
              where: {
                documentId: { in: ids },
                kind: { in: ['requirement', 'testItem'] },
                ...readableNodeWhere(readable),
              },
              _count: { _all: true },
            })
          : [],
        ids.length
          ? prisma.documentMapPosition.findMany({
              where: { projectId: pid, documentId: { in: ids } },
              select: { documentId: true, x: true, y: true, color: true, outsideFrames: true },
            })
          : [],
        ids.length
          ? prisma.documentLink.findMany({
              where: { projectId: pid, fromDocumentId: { in: ids }, toDocumentId: { in: ids } },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            })
          : [],
        hasPerm(req, 'manage_documents'),
        prisma.documentMapAnnotation.findMany({
          where: { projectId: pid },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        documentMilestones(pid, ids, req),
        documentRevisions(pid, list),
        qdmsGuardsFor(prisma, ids),
      ]);
      const typeOf = new Map(types.map((t) => [t.key, t]));
      const countOf = new Map(counts.map((c) => [c.documentId, c._count._all]));
      const posOf = new Map(positions.map((p) => [p.documentId, p]));
      const metrics = links.length ? await linkMetrics(prisma, pid, links, { req }) : new Map();
      res.json({
        documents: list.map((d) => {
          const t = typeOf.get(d.typeKey);
          const p = posOf.get(d.id);
          return {
            id: d.id,
            code: d.code,
            title: d.title,
            versionLabel: revisions.get(d.id)?.versionLabel ?? d.versionLabel,
            ...milestones.get(d.id),
            status: d.status,
            clearanceLevel: d.clearanceLevel,
            typeKey: d.typeKey,
            typeName: t?.name ?? null,
            authoringPurpose: t?.authoringPurpose ?? null,
            ...(d.cloudUrl && { cloudUrl: d.cloudUrl }),
            ...(d.euroOfficeFormat === 'xlsx' && { officeFormat: 'xlsx' }),
            shortCode: t?.shortCode ?? null,
            contentKinds: t?.nodeKinds ?? [],
            ...(t?.authoringPurpose === 'text' && d.ownerId !== req.auth?.userId && { commentOnly: true }),
            // Kilitli dokümandan bağ kurulamaz; harita bunu baştan söyler.
            ...(qdmsContentLocked(guards.get(d.id)) && { locked: true }),
            itemCount: countOf.get(d.id) ?? 0,
            x: p ? p.x : null,
            y: p ? p.y : null,
            color: p?.color ?? '',
            ...(p?.outsideFrames.length && { outsideFrames: p.outsideFrames }),
            approval: badges.get(d.id) ?? { state: null, approved: 0, total: 0, waitingForMe: false },
          };
        }),
        links: links.map((l) => documentLinkView(l, metrics.get(l.id))),
        canEdit,
        // Ek aciklamalar (cerceve / not): gizlilik seviyesinden bagimsiz tum proje uyelerince okunur.
        annotations: annotations.map(annotationView),
        truncated,
      });
    }),
  );

  r.post(
    '/document-links',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const b = req.body || {};
      const fromId = idOf(b.fromDocumentId, 'fromDocumentId');
      const toId = idOf(b.toDocumentId, 'toDocumentId');
      const kind = kindOf(b.kind);
      const note = optString(b.note, 'note', NOTE_MAX) || '';
      if (fromId === toId) throw bad('Doküman kendisine bağlanamaz.', 400, 'DOCUMENT_LINK_SELF');
      const link = await writeLink(req, pid, async (tx, fresh) => {
        const to = await loadDocument(pid, toId, tx);
        const from = await loadDocumentForWrite(pid, fromId, fresh, tx);
        return createDocumentLinkTx(tx, pid, {
          from,
          to,
          kind,
          note,
          customName: b.customName,
          actor: actorOf(fresh),
          canManageModel: await hasPerm(fresh, 'manage_data_model'),
          restoredCreatedAt: restoredCreatedAtOf(b.restoreOf),
        });
      });
      const metrics = await linkMetrics(prisma, pid, [link], { req });
      res.status(201).json(documentLinkView(link, metrics.get(link.id), { missingRules: link.missingRules ?? [] }));
    }),
  );

  r.patch(
    '/document-links/:linkId',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const b = req.body || {};
      const kind = b.kind === undefined ? undefined : kindOf(b.kind);
      const note = optString(b.note, 'note', NOTE_MAX);
      // Uçlar birlikte gönderilir. Aynı isteği yinelemek yönü ikinci kez çevirmemeli.
      const link = await writeLink(req, pid, async (tx, fresh) => {
        const { link: before, from, to } = await loadLinkForWrite(tx, pid, req.params.linkId, fresh);
        const nextKind = kind ?? before.kind;
        const name = linkCustomName(
          nextKind,
          b.customName === undefined && nextKind === before.kind ? before.customName : b.customName,
        );
        const data = {};
        if (nextKind !== before.kind) data.kind = nextKind;
        if (name !== before.customName) data.customName = name;
        if (note !== undefined && (note ?? '') !== before.note) data.note = note ?? '';
        const endpoints = b.fromDocumentId !== undefined || b.toDocumentId !== undefined;
        const reverse = endpoints && b.fromDocumentId === to.id && b.toDocumentId === from.id;
        if (reverse) {
          await loadDocumentForWrite(pid, to.id, fresh, tx);
          data.fromDocumentId = to.id;
          data.toDocumentId = from.id;
        } else if (endpoints && (b.fromDocumentId !== from.id || b.toDocumentId !== to.id)) {
          throw bad('Yalnızca mevcut iki dokümanın yönü değiştirilebilir.', 400, 'INVALID_FIELD');
        }
        const changed = Object.keys(data);
        if (!changed.length) return before;
        const [source, target] = reverse ? [to, from] : [from, to];
        if (reverse || data.kind) {
          await assertNoDuplicateTx(tx, pid, source.id, target.id, nextKind, before.id);
          if (isStructural(nextKind)) await assertAcyclicTx(tx, pid, source.id, target.id, before.id);
        }
        await assertReviewReasonTx(tx, [from.id, to.id]);
        const l = await tx.documentLink.update({ where: { id: before.id }, data });
        if (reverse || isStructural(before.kind) !== isStructural(nextKind)) {
          if (isStructural(before.kind)) await syncPrimaryParentTx(tx, before.fromDocumentId);
          if (isStructural(nextKind)) await syncPrimaryParentTx(tx, source.id);
        }
        const actor = actorOf(fresh);
        await auditLink(tx, pid, 'DOCUMENT_LINK_UPDATE', l, {
          actor,
          code: (id) => (id === from.id ? from.code : to.code),
          field: changed.join(','),
          oldValue: Object.fromEntries(changed.map((k) => [k, before[k]])),
          newValue: Object.fromEntries(changed.map((k) => [k, l[k]])),
          message: `Doküman bağlantısı güncellendi (${changed.join(', ')}): ${source.code} «${l.kind}» ${target.code}.`,
        });
        if (reverse || data.kind) {
          const rules = await ensureItemLinkRulesTx(tx, pid, {
            fromDocumentId: source.id,
            toDocumentId: target.id,
            kind: nextKind,
            actor,
            from: source,
            to: target,
            canManageModel: await hasPerm(fresh, 'manage_data_model'),
          });
          l.missingRules = rules.missingRules;
        }
        return l;
      });
      const metrics = await linkMetrics(prisma, pid, [link], { req });
      res.json(documentLinkView(link, metrics.get(link.id), { missingRules: link.missingRules ?? [] }));
    }),
  );

  r.delete(
    '/document-links/:linkId',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const reason = reasonOf(req, 'Bağlantı silme gerekçesi');
      await writeLink(req, pid, async (tx, fresh) => {
        const { link, from, to } = await loadLinkForWrite(tx, pid, req.params.linkId, fresh);
        await tx.documentLink.delete({ where: { id: link.id } });
        if (isStructural(link.kind)) await syncPrimaryParentTx(tx, link.fromDocumentId);
        await auditLink(tx, pid, 'DOCUMENT_LINK_DELETE', link, {
          actor: actorOf(fresh),
          code: (id) => (id === from.id ? from.code : to.code),
          reason,
          oldValue: linkAuditValue(link),
          message: `Doküman bağlantısı kaldırıldı: ${from.code} «${link.kind}» ${to.code}.`,
        });
      });
      res.status(204).end();
    }),
  );

  r.put(
    '/document-map/positions',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const list = req.body?.positions;
      if (!Array.isArray(list)) throw bad('positions bir dizi olmalı.', 400, 'INVALID_FIELD');
      if (list.length > MAX_POSITIONS)
        throw bad(`En fazla ${MAX_POSITIONS} konum gönderilebilir.`, 400, 'INVALID_FIELD');
      // Ayni belge birden cok kez gelirse sonuncusu gecerli.
      const byId = new Map();
      for (const p of list) {
        if (!p || typeof p !== 'object') throw bad('Konum { documentId, x, y } olmalı.', 400, 'INVALID_FIELD');
        const id = idOf(p.documentId, 'documentId');
        byId.set(id, {
          id,
          x: finiteCoord(p.x, 'x'),
          y: finiteCoord(p.y, 'y'),
          // Verilmediyse (undefined) renk degismez.
          color: p.color === undefined ? null : colorOf(p.color),
          // Verilmediyse kartin cercevelerle iliskisi degismez.
          ...(p.outsideFrames !== undefined && { outside: frameIdsOf(p.outsideFrames) }),
        });
      }
      const ids = [...byId.keys()];
      // Move a frame and its visible contents in one transaction. A removed
      // frame or missing document must not leave a partially moved group.
      const frame = req.body?.frame;
      if (frame !== undefined) {
        const frameId = idOf(frame?.id, 'frame.id');
        const data = {
          x: finiteCoord(frame.x, 'frame.x'),
          y: finiteCoord(frame.y, 'frame.y'),
          // Katli cercevenin ustune birakilan kart sigmazsa cerceve ayni islemde uzar.
          ...(frame.w !== undefined && { w: annotationSize(frame.w, 'frame.w') }),
          ...(frame.h !== undefined && { h: annotationSize(frame.h, 'frame.h') }),
        };
        await projectTx(pid, async (tx) => {
          const result = await tx.documentMapAnnotation.updateMany({
            where: { projectId: pid, id: frameId, kind: 'frame' },
            data,
          });
          if (result.count !== 1) throw bad('Çerçeve bulunamadı.', 404, 'ANNOTATION_NOT_FOUND');
          if (!ids.length) return;
          const found = await tx.document.findMany({
            where: { projectId: pid, id: { in: ids } },
            select: { id: true },
          });
          if (found.length !== ids.length) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
          await upsertMapPositions(tx, pid, [...byId.values()]);
        });
        return res.json({ saved: ids.length });
      }
      if (!ids.length) return res.json({ saved: 0 });
      const found = await prisma.document.findMany({
        where: { projectId: pid, id: { in: ids } },
        select: { id: true },
      });
      if (found.length !== ids.length) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      await upsertMapPositions(prisma, pid, [...byId.values()]);
      res.json({ saved: ids.length });
    }),
  );

  r.use(documentMapExtrasRouter());

  return r;
}
