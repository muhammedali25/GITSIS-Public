import { activePublishedSourceGate, auditPublicationGate } from './whatIfPublication.js';
import { getScopeValue } from './access.js';
import { effectiveResultSql } from './testRuns.js';
// ============================================================================
//  itemTimeline.js — Adim 12 (sozlesme 19 §5): ogenin hikayesi.
//    GET /api/projects/:pid/items/:entityType/:id/timeline?types=&limit=&cursor=&order=desc|asc
//    entityType: requirement | testcase
//
//  Tek zaman cizgisi: surumler (ItemVersion), oylar (Approval), yasam dongusu gecisleri,
//  gozden gecirme kampanyalari (ogenin kampanyaya girisi / kapanis) + bulgular + hukumler,
//  degisiklik onerileri, degisiklik talepleri, test kosumlari ve kusurlar, baseline'lar
//  (imza durumu), supheli isaretleri ve temizlenmeleri, tartismalar, tasinma / bag
//  degisiklikleri (denetim izi).
//
//  Kaynak basina TEK toplu sorgu (sabit ~14 sorgu + yapi olaylarinin bagli kayitlari icin
//  en cok 2 toplu sorgu, N+1 yok). Gizlilik ve okuma izni SQL'de: her satir `visible`
//  bayragini SQL'de hesaplar (kendi etiketi <= seviye VE karsi ucu — bagli test / bagli
//  oge / bag ucu — okunabilir). Gorunmeyen olay LISTELENMEZ (turu ve zamani da bilgi
//  sizdirir): yanitta yalniz tek bir toplam `redacted` sayisi kalir (TUM turler uzerinden,
//  `types` suzgecinden bagimsiz); `counts`, `total` ve sayfalama yalniz gorunur olaylar
//  uzerindedir.
//  Yapi (denetim izi) olaylarinda ham denetim iletisi DONDURULMEZ: ileti gorunur uclarin
//  kodlarindan yeniden kurulur (gizli bag ucu -> olay gorunmez; gizli belge / ust ->
//  notr "erisilemeyen belge" / "erisilemeyen oge").
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import { prisma, bad, wrap } from './chainCommon.js';
import { currentClearance } from './access.js';
import { userPermissions, permits, allowedTypes } from './permissions.js';
import { componentKeyOf, currentModel } from './dataModel.js';
import { signatureRolesOf, signatureSummary, versionApprovals } from './docBaselines.js';
import { addVersionContentChanges } from './timelineContentChanges.js';

const S = Prisma.sql;
const arr = (list) => (list.length ? S`ARRAY[${Prisma.join(list)}]::text[]` : S`ARRAY[]::text[]`);

export const TIMELINE_KINDS = Object.freeze([
  'version',
  'vote',
  'workflow',
  'review',
  'finding',
  'verdict',
  'proposal',
  'changeRequest',
  'testRun',
  'defect',
  'baseline',
  'suspect',
  'thread',
  'structure',
]);
const SOURCE_CAP = 2000;
const MAX_LIMIT = 200;
const STRUCTURE_ACTIONS = [
  'MOVE',
  'LINK',
  'UNLINK',
  'ASSIGN',
  'NODE_ADD',
  'NODE_MOVE',
  'NODE_TRANSFER',
  'DELETE',
  'RESTORE',
  'UNLOCK',
  'LOCK_BREAK',
  'ITEM_REVERT',
  'CHANGE_COSMETIC',
];
/** Doküman satırında duran yapı kayıtları. Hangi maddeyi anlattıkları oldValue / newValue içindedir. */
const DOCUMENT_ACTIONS = ['NODE_DELETE', 'NODE_ITEM_TRASHED', 'NODE_RESTORE', 'NODE_UNFILED_ON_RESTORE'];
const parsed = (raw) => {
  try {
    return JSON.parse(raw || 'null');
  } catch {
    return null;
  }
};

/** Hidden events leave SQL only as a null marker: no kind, timestamp or content. */
export async function timelineEventRows(db, query) {
  const rows = await db.$queryRaw`
    WITH events AS (${query})
    SELECT CASE WHEN visible THEN to_jsonb(events) END AS event FROM events WHERE at IS NOT NULL`;
  return rows.map(({ event }) => {
    if (!event) return { visible: false };
    // JSON timestamps are restored to the Date values returned by the former raw queries.
    for (const [key, value] of Object.entries(event)) {
      if (!value || (key !== 'at' && !key.endsWith('At'))) continue;
      // PostgreSQL to_jsonb strips the zone from Prisma's timestamp(3) UTC values.
      const bare = typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?$/.test(value);
      event[key] = new Date(bare ? value + 'Z' : value);
    }
    return event;
  });
}

/** Ogeyi coz (gorunur + okunabilir; aksi 404). */
async function loadItem(req, pid, entityType, id) {
  const perms = await userPermissions(prisma, req);
  const model = entityType === 'testcase' ? prisma.testCase : prisma.requirement;
  const row = await model.findFirst({
    where: { id: String(id), projectId: pid },
    select: { id: true, text_id: true, title: true, type: true, version: true, clearanceLevel: true },
  });
  if (!row || !permits(perms, 'read', componentKeyOf(entityType, row.type)))
    throw bad('Öğe bulunamadı.', 404, 'NOT_FOUND');
  return { row, perms };
}

/**
 * Kaynaklar: her biri bir sorgu; satirlar { kind, at, visible, ...veri }.
 * Kaynak sorgulari `types` suzgecinden BAGIMSIZ olarak hep calisir: `redacted` tum turler
 * uzerinden tek bir toplamdir (tur basina gizli sayi sizmasin); `kinds` yalniz gorunur
 * olaylarin zenginlestirilmesini (yapi iletileri, baseline imza durumu) sinirlar.
 */
async function collect(req, pid, entityType, item, ctx, kinds) {
  const L = ctx.level;
  const id = item.id;
  const RT = arr(ctx.reqTypes);
  const TT = arr(ctx.testTypes);
  const want = (_kind) => true; // tum kaynaklar: redacted tum turler uzerinden
  const q = [];
  const eventsQuery = (strings, ...values) => timelineEventRows(prisma, S(strings, ...values));
  const visReq = (a) =>
    S`(${Prisma.raw(a)}."deletedAt" IS NULL AND ${Prisma.raw(a)}."clearanceLevel" <= ${L} AND ${Prisma.raw(a)}.type = ANY(${RT}))`;
  const visTest = (a) =>
    S`(${Prisma.raw(a)}."deletedAt" IS NULL AND ${Prisma.raw(a)}."clearanceLevel" <= ${L} AND ${Prisma.raw(a)}.type = ANY(${TT}))`;
  // Sozluk terimi bag ucu (etiketsiz): ayni proje, cop disi, genel okuma izni (GET /glossary).
  const visGlossary = (cond) =>
    ctx.readDocs
      ? S`EXISTS (SELECT 1 FROM "GlossaryTerm" g WHERE g."projectId" = ${pid} AND g."deletedAt" IS NULL AND ${cond})`
      : S`FALSE`;

  const canSeeVersionProposal = activePublishedSourceGate(pid, 'proposal', S`v."changeProposalId"`, L);
  const canSeeVersionRequest = activePublishedSourceGate(pid, 'changeRequest', S`v."changeRequestId"`, L);
  if (want('version'))
    q.push(
      eventsQuery`SELECT 'version' AS kind, v."changedAt" AS at, v."clearanceLevel" <= ${L} AS visible,
          v.version, v."changedBy", u.name AS "changedByName", CASE WHEN ${canSeeVersionProposal} THEN v."changeNote" END AS "changeNote",
          CASE WHEN v.source='proposal' AND NOT ${canSeeVersionProposal} THEN 'update' ELSE v.source END AS source,
          CASE WHEN ${canSeeVersionProposal} THEN v."changeProposalId" END AS "changeProposalId",
          CASE WHEN ${canSeeVersionRequest} THEN v."changeRequestId" END AS "changeRequestId", v."revertedFromVersion", v.cosmetic
        FROM "ItemVersion" v LEFT JOIN "User" u ON u.id = v."changedBy"
        WHERE v."projectId" = ${pid} AND v."itemKind" = ${entityType} AND v."itemId" = ${id}
        ORDER BY v."changedAt" DESC, v.version DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('vote'))
    q.push(
      eventsQuery`SELECT 'vote' AS kind, a."updatedAt" AS at, a."clearanceLevel" <= ${L} AS visible,
          a.decision, a."voterId", a."voterName", a.comment, a."signedAt", a."signedContentVersion"
        FROM "Approval" a WHERE a."projectId" = ${pid} AND a."entityType" = ${entityType} AND a."entityId" = ${id}
        ORDER BY a."updatedAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('workflow'))
    q.push(
      eventsQuery`SELECT 'workflow' AS kind, w."createdAt" AS at, w."clearanceLevel" <= ${L} AS visible,
          w."fromState", w."toState", w."transitionKey", w."workflowKey", w.automatic, w.reason, w."actorName",
          w.signed, w."itemVersion"
        FROM "WorkflowTransition" w WHERE w."projectId" = ${pid} AND w."entityType" = ${entityType} AND w."entityId" = ${id}
        ORDER BY w."createdAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('review')) {
    q.push(
      eventsQuery`SELECT 'review' AS kind, COALESCE(c."closedAt", c."openedAt", ri."createdAt") AS at,
          ri."clearanceLevel" <= ${L} AND c."clearanceLevel" <= ${L} AS visible,
          c.id AS "campaignId", 'GG-' || c.seq AS code, c.title, c.status, c."openedAt", c."closedAt",
          ri."versionAtStart", ri."versionAtClose", ri."removedAt"
        FROM "ReviewItem" ri JOIN "ReviewCampaign" c ON c.id = ri."campaignId"
        WHERE ri."projectId" = ${pid} AND ri."entityType" = ${entityType} AND ri."entityId" = ${id}
        ORDER BY at DESC LIMIT ${SOURCE_CAP}`,
    );
  }
  if (want('verdict'))
    q.push(
      eventsQuery`SELECT 'verdict' AS kind, p."verdictAt" AS at, c."clearanceLevel" <= ${L} AS visible,
          c.id AS "campaignId", 'GG-' || c.seq AS code, p."userName", p."roleKey", p.verdict, p."verdictComment", p."signedAt"
        FROM "ReviewParticipant" p JOIN "ReviewCampaign" c ON c.id = p."campaignId"
        WHERE p."projectId" = ${pid} AND p.verdict IS NOT NULL AND p."verdictAt" IS NOT NULL
          AND EXISTS (SELECT 1 FROM "ReviewItem" ri WHERE ri."campaignId" = c.id AND ri."entityType" = ${entityType} AND ri."entityId" = ${id})
        ORDER BY p."verdictAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('finding'))
    q.push(
      eventsQuery`SELECT 'finding' AS kind, f."createdAt" AS at,
          f."clearanceLevel" <= ${L} AND EXISTS (SELECT 1 FROM "ReviewCampaign" fc WHERE fc.id = f."campaignId" AND fc."clearanceLevel" <= ${L}) AS visible,
          f.id AS "findingId", 'BLG-' || f.seq AS code, f.type AS "findingType", f.severity, f.status, f.disposition,
          f."authorName", f."campaignId", f."closedAt", f."dispositionedAt", left(f.text, 300) AS text
        FROM "ReviewFinding" f WHERE f."projectId" = ${pid} AND f."entityType" = ${entityType} AND f."entityId" = ${id}
        ORDER BY f."createdAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('proposal'))
    q.push(
      eventsQuery`SELECT 'proposal' AS kind, COALESCE(p."decidedAt", p."createdAt") AS at, p."clearanceLevel" <= ${L} AS visible,
          p.id AS "proposalId", 'ONR-' || p.seq AS code, p.field, p.status, p."proposerName", p."decidedByName",
          p."baseVersion", p."appliedVersion", p."createdAt", p."decidedAt"
        FROM "ChangeProposal" p WHERE ${activePublishedSourceGate(pid, 'proposal', Prisma.sql`p.id`, L)} AND p."projectId" = ${pid} AND p."entityType" = ${entityType} AND p."entityId" = ${id}
        ORDER BY at DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('changeRequest'))
    q.push(
      eventsQuery`SELECT 'changeRequest' AS kind, COALESCE(t."implementedAt", t."createdAt") AS at,
          t."clearanceLevel" <= ${L} AND c."clearanceLevel" <= ${L} AND c."deletedAt" IS NULL AS visible,
          c.id AS "changeRequestId", c.code, c.title, c.status AS "requestStatus", t.status AS "targetStatus",
          t."baseVersion", t."implementedVersion", t."scopeExtension", t."createdAt", t."implementedAt"
        FROM "ChangeRequestTarget" t JOIN "ChangeRequest" c ON c.id = t."changeRequestId"
        WHERE ${activePublishedSourceGate(pid, 'changeTarget', Prisma.sql`t.id`, L)} AND t."projectId" = ${pid} AND t."entityType" = ${entityType} AND t."entityId" = ${id}
        ORDER BY at DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('testRun')) {
    // Test icin kendi kosumlari; gereksinim icin onu dogrulayan testlerin kosumlari (test okunabilir olmali).
    const scope =
      entityType === 'testcase'
        ? S`r."testCaseId" = ${id}`
        : S`r."testCaseId" IN (SELECT l."toId" FROM "TraceabilityLink" l WHERE l."projectId" = ${pid} AND l."fromId" = ${id}
             AND l.type = ANY(${arr(ctx.verificationTypes)}))`;
    q.push(
      eventsQuery`SELECT 'testRun' AS kind, r."executedAt" AS at, ${visTest('t')} AS visible,
          r.id AS "runId", ${effectiveResultSql} AS result, r."executedByName", r."testVersion", r.environment, r.build, r."cycleId",
          t.id AS "testCaseId", t.text_id AS "testCode"
        FROM "TestRun" r JOIN "TestCase" t ON t.id = r."testCaseId"
        WHERE r."projectId" = ${pid} AND ${scope}
        ORDER BY r."executedAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  }
  if (want('defect'))
    q.push(
      eventsQuery`SELECT DISTINCT ON (d.id) 'defect' AS kind, d."createdAt" AS at,
          d."clearanceLevel" <= ${L} AND (d."testCaseId" IS NULL OR EXISTS (SELECT 1 FROM "TestCase" dt WHERE dt.id = d."testCaseId" AND ${visTest('dt')})) AS visible,
          d.id AS "defectId", d.code, d.title, d.severity, d.status, d."closedAt"
        FROM "Defect" d LEFT JOIN "DefectLink" dl ON dl."defectId" = d.id
        WHERE d."projectId" = ${pid} AND ((dl."entityType" = ${entityType} AND dl."entityId" = ${id})
          ${entityType === 'testcase' ? S`OR d."testCaseId" = ${id}` : Prisma.empty})
        ORDER BY d.id, d."createdAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('baseline'))
    q.push(
      eventsQuery`SELECT 'baseline' AS kind, s."createdAt" AS at, s."clearanceLevel" <= ${L} AS visible,
          s.id AS "baselineId", s.name, s.label, s.scope, s."documentId", s."documentVersionLabel",
          (si.data ->> 'version')::int AS "capturedVersion"
        FROM "SnapshotItem" si JOIN "ProjectSnapshot" s ON s.id = si."snapshotId"
        WHERE s."projectId" = ${pid} AND s."isBaseline" = TRUE AND si."entityType" = ${entityType} AND si."entityId" = ${id}
        ORDER BY s."createdAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('suspect')) {
    // Karsi uc okunabilir olmali (bagin ve nedenin etiketi de).
    const other = S`(CASE WHEN l."fromId" = ${id} THEN l."toId" ELSE l."fromId" END)`;
    q.push(
      eventsQuery`SELECT 'suspect' AS kind, sc."changedAt" AS at,
          sc."clearanceLevel" <= ${L} AND l."clearanceLevel" <= ${L}
            AND (EXISTS (SELECT 1 FROM "Requirement" x WHERE x.id = ${other} AND ${visReq('x')})
              OR EXISTS (SELECT 1 FROM "TestCase" y WHERE y.id = ${other} AND ${visTest('y')})
              OR ${visGlossary(S`g.id = ${other}`)}) AS visible,
          sc.id AS "causeId", sc."linkId", l.type AS "linkType", sc.side, sc."originCode", sc."fromVersion", sc."toVersion",
          sc.status, sc."clearedAt", sc."clearResolution", sc.depth, sc.mode, CASE WHEN ${activePublishedSourceGate(pid, 'changeRequest', S`sc."changeRequestId"`, L)} THEN sc."changeRequestId" END AS "changeRequestId"
        FROM "SuspectCause" sc JOIN "TraceabilityLink" l ON l.id = sc."linkId"
        WHERE sc."projectId" = ${pid} AND (l."fromId" = ${id} OR l."toId" = ${id})
        ORDER BY sc."changedAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  }
  if (want('thread'))
    q.push(
      eventsQuery`SELECT 'thread' AS kind, t."createdAt" AS at, t."clearanceLevel" <= ${L} AS visible,
          t.id AS "threadId", t.status, t."createdByName", t."commentCount", t."resolvedAt", t."lastActivityAt",
          t."anchorField", left(t."anchorQuote", 200) AS "anchorQuote"
        FROM "CommentThread" t WHERE t."projectId" = ${pid} AND t."entityType" = ${entityType} AND t."entityId" = ${id}
        ORDER BY t."createdAt" DESC LIMIT ${SOURCE_CAP}`,
    );
  if (want('structure')) {
    // Tasinma, atama, cop kutusu, kilit, geri alma: ogenin kendi denetim satirlari;
    // bag kurma / koparma: denetim metin kimligi "KOD -> KOD" (kodlar degismez).
    // LIKE joker karakterleri kacirilir (kod sabit karakter kumesinde olsa da).
    // LINK / UNLINK: karsi ucun kodu metin kimliginden cikarilir ve SQL'de cozulur;
    // karsi uc (ayni proje, cop disi, etiket <= seviye, tipi okunabilir) gorunmuyorsa
    // olay gorunmez sayilir. Denetim satirinin etiketi bagin sonradan yukselen etiketini
    // izlemedigi icin karar uc uzerinden verilir.
    const code = String(item.text_id).replace(/[\\%_]/g, '\\$&');
    const other = S`(CASE WHEN a."textId" LIKE ${`${code} -> %`} THEN substr(a."textId", ${item.text_id.length + 5}::int)
      ELSE split_part(a."textId", ' -> ', 1) END)`;
    q.push(
      eventsQuery`SELECT 'structure' AS kind, a."createdAt" AS at,
          a."clearanceLevel" <= ${L} AND (a.action NOT IN ('LINK', 'UNLINK')
            OR EXISTS (SELECT 1 FROM "Requirement" x WHERE x."projectId" = ${pid} AND x.text_id = ${other} AND ${visReq('x')})
            OR EXISTS (SELECT 1 FROM "TestCase" y WHERE y."projectId" = ${pid} AND y.text_id = ${other} AND ${visTest('y')})
            OR ${visGlossary(S`g.text_id = ${other}`)}) AS visible,
          a.action, a."textId", a.field, a.reason, a.actor, u.name AS "actorName",
          CASE WHEN a.action IN ('LINK', 'UNLINK') THEN substring(a.message from '«([^»]*)»') END AS "linkType",
          CASE WHEN a.action = 'MOVE' OR a.action LIKE 'NODE\\_%' THEN a."oldValue" END AS "_old",
          CASE WHEN a.action = 'MOVE' OR a.action LIKE 'NODE\\_%' THEN a."newValue" END AS "_new",
          CASE WHEN a.action IN ('LINK', 'UNLINK', 'MOVE', 'RESTORE', 'DELETE') OR a.action LIKE 'NODE\\_%' THEN NULL ELSE left(a.message, 400) END AS message
        FROM "AuditLog" a LEFT JOIN "User" u ON u.id = a.actor
        WHERE ${auditPublicationGate(Prisma.sql`a.id`, pid, getScopeValue('readerId'), L)} AND a."projectId" = ${pid} AND a.action = ANY(${arr(STRUCTURE_ACTIONS)}) AND a."entityType" IS DISTINCT FROM 'verificationActivity'
          AND (a."entityId" = ${id} OR (a.action IN ('LINK', 'UNLINK') AND (a."textId" LIKE ${`${code} -> %`} OR a."textId" LIKE ${`% -> ${code}`})))
        ORDER BY a."createdAt" DESC LIMIT ${SOURCE_CAP}`,
      documentEvents(pid, entityType, id, ctx),
    );
  }
  const lists = await Promise.all(q);
  const all = lists.flat();
  // Dokümandaki madde çöpe giderken iki satır yazılır: maddenin ve dokümanın satırı. Tek olay gösterilir.
  const trashed = all.filter((e) => e.visible && e.action === 'NODE_ITEM_TRASHED');
  const events = all.filter(
    (e) => !(e.visible && e.action === 'DELETE' && trashed.some((x) => Math.abs(x.at - e.at) < 5000)),
  );
  if (kinds.has('structure'))
    await rebuildStructure(
      pid,
      item,
      ctx,
      events.filter((e) => e.kind === 'structure' && e.visible),
      visReq,
    );
  // Baseline onayi ve imza durumu (toplu: onay kaniti, imzaci, imza, proje rol listesi).
  const versions = new Map(
    events.filter((e) => kinds.has('baseline') && e.kind === 'baseline' && e.visible).map((e) => [e.baselineId, e]),
  );
  const baselineIds = [...versions.keys()];
  if (baselineIds.length) {
    const [approvals, project, signatories, signatures] = await Promise.all([
      versionApprovals(
        req,
        [...versions.values()].map((e) => ({ id: e.baselineId, documentId: e.documentId })),
      ),
      prisma.project.findUnique({ where: { id: pid }, select: { baselineSignatureRoles: true } }),
      prisma.$queryRaw`SELECT "snapshotId", meaning, "userId", required FROM "BaselineSignatory" WHERE "snapshotId" = ANY(${arr(baselineIds)})`,
      prisma.$queryRaw`SELECT "snapshotId", meaning, "signerId", decision FROM "BaselineSignature" WHERE "snapshotId" = ANY(${arr(baselineIds)})`,
    ]);
    const roles = signatureRolesOf(project);
    for (const e of events)
      if (e.kind === 'baseline' && e.visible) {
        const sum = signatureSummary(
          roles,
          signatories.filter((x) => x.snapshotId === e.baselineId),
          signatures.filter((x) => x.snapshotId === e.baselineId),
        );
        e.approval = approvals.get(e.baselineId) ?? null;
        e.signatureStatus = sum.status;
        e.signed = sum.signed;
      }
  }
  return events;
}

/**
 * Maddenin dokümandan kaldırılması ve geri dönmesi. Adaylar maddenin durduğu dokümanlardan dizinle
 * bulunur, eşleşme kayıttaki kimlikle doğrulanır. Kapalı kayıt içeriksiz işaret olarak döner.
 */
async function documentEvents(pid, entityType, id, ctx) {
  const field = Prisma.raw(entityType === 'testcase' ? `'testCaseId'` : `'requirementId'`);
  const places = await prisma.$queryRaw`
    SELECT DISTINCT "itemId" AS "nodeId", data ->> 'documentId' AS "documentId" FROM "ItemVersion"
     WHERE "projectId" = ${pid} AND "itemKind" = 'documentNode' AND data ->> ${field} = ${id}`;
  const documents = [...new Set(places.map((p) => p.documentId).filter(Boolean))];
  if (!documents.length) return [];
  const nodes = new Set(places.map((p) => p.nodeId));
  const [rows, readable] = await Promise.all([
    prisma.$queryRaw`
      SELECT a.action, a."entityId", a."createdAt" AS at, a."clearanceLevel", a."textId", a.reason, a.actor,
             a."oldValue", a."newValue", u.name AS "actorName"
        FROM "AuditLog" a LEFT JOIN "User" u ON u.id = a.actor
       WHERE ${auditPublicationGate(Prisma.sql`a.id`, pid, getScopeValue('readerId'), ctx.level)}
         AND a."projectId" = ${pid} AND a."entityType" = 'spec-document'
         AND a."entityId" = ANY(${arr(documents)}) AND a.action = ANY(${arr(DOCUMENT_ACTIONS)})
       ORDER BY a."createdAt" DESC LIMIT ${SOURCE_CAP}`,
    ctx.readDocs
      ? prisma.$queryRaw`
          SELECT id FROM "Document" WHERE "projectId" = ${pid} AND id = ANY(${arr(documents)})
             AND "clearanceLevel" <= ${ctx.level}`
      : [],
  ]);
  const open = new Set(readable.map((d) => d.id));
  const out = [];
  for (const row of rows) {
    const old = parsed(row.oldValue);
    const back = parsed(row.newValue);
    const entry = Array.isArray(old)
      ? old.find((x) => x && (x.requirementId === id || x.testCaseId === id || (x.redacted && nodes.has(x.id))))
      : [old?.nodeId, ...(back?.moved ?? []), ...(back?.recreated ?? [])].some((x) => nodes.has(x)) && {};
    if (!entry) continue;
    if (row.clearanceLevel > ctx.level || (entry.clearanceLevel ?? 1) > ctx.level) {
      out.push({ visible: false });
      continue;
    }
    const seen = open.has(row.entityId);
    out.push({
      kind: 'structure',
      at: row.at,
      visible: true,
      action: row.action,
      textId: seen ? row.textId : null,
      field: null,
      reason: row.reason,
      actor: row.actor,
      actorName: row.actorName,
      message: null,
      ...(seen ? { documentId: row.entityId } : {}),
      _doc: seen ? row.textId : null,
    });
  }
  return out;
}

/** MOVE denetim satirinin eski / yeni ust kimligi (JSON { parentId } ya da duz kimlik). */
function parentIdOf(v) {
  if (v == null || v === '') return null;
  const t = String(v);
  if (!t.startsWith('{')) return t;
  try {
    const o = JSON.parse(t);
    return typeof o?.parentId === 'string' && o.parentId ? o.parentId : null;
  } catch {
    return null;
  }
}
const NODE_MESSAGES = {
  NODE_ADD: 'Dokümana eklendi.',
  NODE_MOVE: 'Dokümanda taşındı.',
};
const DOCUMENT_MESSAGES = {
  // Doküman okuyana kapalıysa kodu da varlığı da ayrıca söylenmez.
  NODE_DELETE: (doc) => (doc ? `${doc} dokümanından kaldırıldı.` : 'Dokümandan kaldırıldı.'),
  NODE_ITEM_TRASHED: (doc) => (doc ? `Çöp kutusuna taşındı (${doc}).` : 'Çöp kutusuna taşındı.'),
  NODE_RESTORE: (doc) => (doc ? `${doc} dokümanına geri yüklendi.` : 'Geri yüklendi.'),
  NODE_UNFILED_ON_RESTORE: () => 'Geri yüklendi, doküman dışında kaldı.',
};
const HIDDEN_ITEM = 'erişilemeyen öğe';
const HIDDEN_DOC = 'erişilemeyen doküman';

/**
 * Gorunur yapi olaylarinin iletisini gorunur kayitlardan yeniden kurar (ham denetim iletisi
 * donmez). Bagli ust gereksinimler ve belgeler en cok iki toplu sorguyla SQL'de cozulur
 * (gizlilik + cop + okuma izni); gorunmeyen kayit kodu yerine notr ifade yazilir.
 */
async function rebuildStructure(pid, item, ctx, rows, visReq) {
  if (!rows.length) return;
  const parentIds = new Set();
  const docCodes = new Set();
  for (const e of rows) {
    if (e.action === 'MOVE')
      for (const v of [e._old, e._new]) {
        const pidOf = parentIdOf(v);
        if (pidOf) parentIds.add(pidOf);
      }
    else if (e.action === 'NODE_TRANSFER')
      for (const v of [e._old, e._new]) if (v != null && v !== '') docCodes.add(String(v));
  }
  const [parents, docs] = await Promise.all([
    parentIds.size
      ? prisma.$queryRaw`SELECT x.id, x.text_id FROM "Requirement" x
          WHERE x."projectId" = ${pid} AND x.id = ANY(${arr([...parentIds])}) AND ${visReq('x')}`
      : [],
    docCodes.size && ctx.readDocs
      ? prisma.$queryRaw`SELECT d.code FROM "Document" d
          WHERE d."projectId" = ${pid} AND d.code = ANY(${arr([...docCodes])}) AND d."clearanceLevel" <= ${ctx.level}`
      : [],
  ]);
  const parentCode = new Map(parents.map((r) => [r.id, r.text_id]));
  const docVisible = new Set(docs.map((d) => d.code));
  const parentLabel = (id) => (id ? (parentCode.get(id) ?? HIDDEN_ITEM) : null);
  const docLabel = (c) => (c != null && c !== '' && docVisible.has(String(c)) ? String(c) : HIDDEN_DOC);
  for (const e of rows) {
    if (e.action === 'LINK' || e.action === 'UNLINK') {
      const [from, to] = String(e.textId ?? '').split(' -> ');
      const verb = e.action === 'LINK' ? 'Bağlantı kuruldu' : 'Bağlantı koparıldı';
      e.message = e.linkType ? `${verb}: ${from} «${e.linkType}» ${to}.` : `${verb}: ${from} -> ${to}.`;
    } else if (e.action === 'MOVE') {
      const o = parentLabel(parentIdOf(e._old));
      const n = parentLabel(parentIdOf(e._new));
      e.message = `Ağaçta taşındı: ${item.text_id} ${o ? `(eski üst: ${o})` : '(kökten)'} -> ${n ?? 'kök'}.`;
    } else if (e.action === 'NODE_TRANSFER') {
      e.message = `Öğe dokümanlar arasında taşındı: ${item.text_id} ${docLabel(e._old)} -> ${docLabel(e._new)}.`;
    } else if (DOCUMENT_MESSAGES[e.action]) {
      e.message = DOCUMENT_MESSAGES[e.action](e._doc);
    } else if (e.action.startsWith('NODE_')) {
      e.message = NODE_MESSAGES[e.action] || 'Dokümandaki yeri değişti.';
    } else if (e.action === 'RESTORE') {
      // Denetim iletisi geri kurulan / atlanan bag sayisini tasir; bu sayi okuyanin
      // goremedigi uclara giden baglari da icerir -> sabit ileti.
      e.message = 'Çöp kutusundan geri yüklendi.';
    } else if (e.action === 'DELETE') {
      // Ham ileti dokümanın kodunu taşıyabilir.
      e.message = 'Çöp kutusuna taşındı.';
    }
  }
}

function shape(e) {
  const { kind, at, visible: _visible, ...data } = e;
  const out = { kind, at };
  for (const [k, v] of Object.entries(data)) {
    if (k.startsWith('_')) continue;
    if (k === 'linkType' && kind === 'structure' && v == null) continue;
    out[k] = typeof v === 'bigint' ? Number(v) : v;
  }
  // Olay alt turu (arayuz ikonu / metni icin).
  if (kind === 'version') out.action = out.version === 1 ? 'created' : out.revertedFromVersion ? 'reverted' : 'changed';
  if (kind === 'review') out.action = out.closedAt ? 'closed' : out.removedAt ? 'removed' : 'opened';
  if (kind === 'suspect') out.action = out.status === 'open' ? 'marked' : 'cleared';
  if (kind === 'proposal') out.action = out.decidedAt ? out.status : 'created';
  if (kind === 'changeRequest') out.action = out.implementedAt ? 'implemented' : 'targeted';
  if (kind === 'thread') out.action = out.resolvedAt ? 'resolved' : 'opened';
  return out;
}

const encodeCursor = (o) => Buffer.from(JSON.stringify({ o })).toString('base64url');
function decodeCursor(c) {
  if (!c) return 0;
  let o;
  try {
    o = Number(JSON.parse(Buffer.from(String(c), 'base64url').toString('utf8')).o);
  } catch {
    o = NaN;
  }
  if (!Number.isInteger(o) || o < 0) throw bad('cursor geçersiz.', 400, 'INVALID_CURSOR');
  return o;
}

export async function itemTimeline(req, pid, entityType, id, query = {}) {
  if (!['requirement', 'testcase'].includes(entityType))
    throw bad('entityType requirement | testcase olmalı.', 400, 'INVALID_ENTITY_TYPE');
  const { row, perms } = await loadItem(req, pid, entityType, id);
  let kinds = new Set(TIMELINE_KINDS);
  if (query.types) {
    const given = String(query.types)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const unknown = given.filter((k) => !TIMELINE_KINDS.includes(k));
    if (unknown.length)
      throw bad(`Bilinmeyen olay türü: ${unknown.join(', ')}.`, 400, 'INVALID_FIELD', { allowed: TIMELINE_KINDS });
    kinds = new Set(given);
  }
  const ctx = {
    level: currentClearance() ?? 1,
    readDocs: permits(perms, 'read', null),
    reqTypes: allowedTypes(perms, 'read', 'requirement'),
    testTypes: allowedTypes(perms, 'read', 'testcase'),
    verificationTypes: currentModel().verificationLinkTypes,
  };
  const all = await collect(req, pid, entityType, row, ctx, kinds);
  // Gorunmeyen olaylar listelenmez; yalniz TUM turler uzerinden tek bir toplam doner
  // (turu / zamani / tur basina sayisi degil): `types` suzgeci `redacted`i degistirmez.
  const redacted = all.filter((e) => !e.visible).length;
  const events = all.filter((e) => e.visible && kinds.has(e.kind));
  const asc = query.order === 'asc';
  events.sort(
    (a, b) =>
      (asc ? a.at - b.at : b.at - a.at) ||
      String(a.kind).localeCompare(String(b.kind)) ||
      (a.kind === 'version' ? (asc ? a.version - b.version : b.version - a.version) : 0),
  );
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(query.limit, 10) || 50));
  const offset = decodeCursor(query.cursor);
  const page = events.slice(offset, offset + limit).map(shape);
  // Keep snapshots out of the common event query and load only this page's version pairs.
  await addVersionContentChanges(prisma, page, pid, entityType, row.id, ctx);
  const counts = {};
  for (const e of events) counts[e.kind] = (counts[e.kind] || 0) + 1;
  return {
    item: { entityType, id: row.id, code: row.text_id, title: row.title, version: row.version },
    events: page,
    total: events.length,
    counts,
    redacted,
    nextCursor: offset + limit < events.length ? encodeCursor(offset + limit) : null,
  };
}

export function itemTimelineRouter() {
  const r = express.Router({ mergeParams: true });
  r.get(
    '/items/:entityType/:id/timeline',
    wrap(async (req, res) => {
      const out = await itemTimeline(req, req.params.pid, req.params.entityType, req.params.id, req.query);
      res.set('Cache-Control', 'no-store').json(out);
    }),
  );
  return r;
}
