// ============================================================================
//  reviews.js — Faz 2 (IP-2.5 / IP-2.6): gozden gecirme kampanyasi, bulgu,
//  karara baglama, inceleyici karari, muafiyet, kapanis ve degistirilemez
//  gozden gecirme kaydi (yol haritasi Bolum 4).
//
//  Durum makineleri:
//    Kampanya: draft -> open -> in_disposition -> closed ; draft|open|in_disposition -> cancelled
//              (open -> closed da dogrudan mumkundur)
//    Bulgu:    open -> dispositioned -> closed (yazar dogrular)
//                         \-> reopened (yazar itiraz eder, gerekce) -> dispositioned ...
//              open|reopened -> withdrawn (yazar geri ceker)
//
//  Kurallar (ozet; ayrinti 07-asama2-api-sozlesmesi.md):
//   - Kapsam ACILISTA cozulur: her oge acilistaki surumu + icerik kopyasiyla
//     ReviewItem olur. Moderator kapsamin tamamini gorebilmelidir.
//   - Bulgu yalniz kampanya `open` iken, kampanyanin katilimcisi tarafindan,
//     kapsamdaki ogeye acilir. change_proposal bulgusu bir ChangeProposal'a
//     sahiptir; karar ("accepted") oneriyi normal guncelleme yolundan uygular.
//   - Karara baglama: ogenin sahibi (atanan; yoksa olusturan; belge dugumunde
//     belge sahibi), moderator ya da proje lideri. rejected / partially_accepted
//     gerekce ister.
//   - "Ret" kaydi tek basina reddetmez; inceleyici karari kampanyaya aittir.
//   - Kapanis: engelleyici/onemli acik (closed/withdrawn olmayan) bulgu varsa
//     ya da zorunlu katilimcinin karari yoksa (ve muaf tutulmadiysa) 409
//     CLOSE_BLOCKED. Kapanis degistirilemez ReviewRecord uretir (SHA-256).
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  reasonOf,
  authorNameOf,
  isProjectLead,
  assertPerm,
  hasPerm,
} from './chainCommon.js';
import {
  ITEM_TYPES,
  defaultRequiredRoles,
  loadItem,
  loadItemsBulk,
  assertItemReadable,
  itemSnapshot,
  itemOwners,
  projectMembers,
  memberCanSee,
  nextSeq,
  fieldDef,
  fieldValue,
  loadReadableItems,
} from './reviewCommon.js';
import { createProposalTx, decideProposal, setFindingSync, proposalCode } from './proposals.js';
import { notify } from './notifications.js';
import { getApprovalPolicy } from './approvals.js';
import { verifySignature } from './signature.js';
import { assertClearance, currentClearance } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { permits, userPermissions, allowedTypes } from './permissions.js';
import { normalizeReason, isMeaningfulReason } from './reason.js';
import { wordDiff } from './wordDiff.js';
import { richWordDiff } from './richDiff.js';
import { loadDocumentNodes, buildOutline } from './specDocuments.js';
import { liveLock } from './editLocks.js';
import { loadThread, applyThreadStateTx, mayResolveThread } from './threads.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { applyAutomationsTx } from './workflowRoutes.js';
import { SEVERITY_TR } from './trLabels.js';
import { ACTIVE_PROJECT } from './activeProjects.js';

export const CAMPAIGN_STATUSES = ['draft', 'open', 'in_disposition', 'closed', 'cancelled'];
export const FINDING_TYPES = ['comment', 'question', 'change_proposal'];
export const SEVERITIES = ['blocking', 'major', 'minor'];
export const FINDING_STATUSES = ['open', 'dispositioned', 'reopened', 'closed', 'withdrawn'];
export const DISPOSITIONS = ['accepted', 'partially_accepted', 'rejected'];
export const VERDICTS = ['acceptable', 'acceptable_with_findings', 'not_acceptable'];
export const SCOPE_TYPES = ['document', 'nodes', 'items'];
export const ACTIVE_CAMPAIGN = ['open', 'in_disposition'];
const FINDING_DONE = ['closed', 'withdrawn'];
const MAX_ITEMS = 5000;
const MAX_PARTICIPANTS = 100;
const DISPOSITION_TR = { accepted: 'kabul', partially_accepted: 'kısmen kabul', rejected: 'ret' };
export const campaignCode = (c) => `GG-${c.seq}`;
export const findingCode = (f) => `BLG-${f.seq}`;

const ldapSettings = createLdapSettingsService(prisma);
const signatureDirectory = () => ldapSettings.current();

const text = (v, label, max, { required = false } = {}) => {
  if (v === undefined || v === null) {
    if (required) throw bad(`${label} zorunlu.`, 400, 'INVALID_FIELD');
    return v;
  }
  if (typeof v !== 'string') throw bad(`${label} metin olmalı.`, 400, 'INVALID_FIELD');
  const t = v.trim();
  if (required && !t) throw bad(`${label} boş olamaz.`, 400, 'INVALID_FIELD');
  if (t.length > max) throw bad(`${label} en fazla ${max} karakter olabilir.`, 400, 'INVALID_FIELD');
  return t;
};
const requiredReason = (v, label) => {
  const t = normalizeReason(v);
  if (!isMeaningfulReason(t)) throw bad(`${label} zorunludur (en az 3 harf veya rakam).`, 400, 'REASON_REQUIRED');
  if (t.length > 2000) throw bad(`${label} en fazla 2000 karakter olabilir.`, 400, 'INVALID_FIELD');
  return t;
};
const parseDue = (v) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw bad('dueAt geçerli bir tarih olmalı (ISO).', 400, 'INVALID_FIELD');
  return d;
};

/** Kararli JSON (anahtarlar sirali) — kayit ozeti icin. */
export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  return `{${Object.keys(v)
    .filter((k) => v[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`)
    .join(',')}}`;
}
export const recordHash = (content) => createHash('sha256').update(stableStringify(content)).digest('hex');

// ---------------------------------------------------------------------------
//  Yukleme ve yetki
// ---------------------------------------------------------------------------
async function loadCampaign(pid, id, db = prisma) {
  const c = await db.reviewCampaign.findFirst({
    where: { id: String(id), projectId: pid },
    include: { participants: { orderBy: { createdAt: 'asc' } } },
  });
  if (!c) throw bad('Gözden geçirme kampanyası bulunamadı.', 404, 'CAMPAIGN_NOT_FOUND');
  return c;
}

const isModerator = (req, c) => c.moderatorId === actorOf(req) || isProjectLead(req);
async function assertModerator(req, c) {
  if (!isModerator(req, c))
    throw bad('Bu işlemi yalnızca kampanyanın moderatörü ya da Proje Yürütücüsü yapabilir.', 403, 'MODERATOR_REQUIRED');
  await assertPerm(req, 'manage_reviews');
}
function participantOf(req, c) {
  return c.participants.find((p) => p.userId === actorOf(req)) || null;
}
async function assertParticipant(req, c) {
  const p = participantOf(req, c);
  if (!p) throw bad('Bu kampanyada gözden geçiren olarak görevli değilsiniz.', 403, 'NOT_A_REVIEWER');
  // Asama 6: acik kampanyadan cikarilan gozden geciren yeni bulgu / karar veremez.
  if (p.removedAt) throw bad('Bu kampanyadan çıkarıldınız.', 403, 'REVIEWER_REMOVED');
  await assertPerm(req, 'review');
  return p;
}
const assertStatus = (c, list, msg) => {
  if (!list.includes(c.status))
    throw bad(msg || `Kampanya bu durumda bu işleme izin vermiyor (${c.status}).`, 409, 'INVALID_CAMPAIGN_STATE', {
      status: c.status,
    });
};

/** Katilimci ekleme dogrulamasi: aktif proje uyesi + review izni + gecerli rol. */
async function resolveParticipant(db, pid, input, requiredRoles) {
  const userId = typeof input?.userId === 'string' ? input.userId : null;
  if (!userId) throw bad('reviewers[].userId zorunlu.', 400, 'INVALID_FIELD');
  const m = (await projectMembers(db, pid, [userId])).get(userId);
  if (!m) throw bad('Gözden geçiren projenin aktif üyesi olmalı.', 400, 'REVIEWER_NOT_MEMBER', { userId });
  if (!permits(m.permissions, 'review'))
    throw bad('Bu kullanıcının rolünde gözden geçirme (review) izni yok.', 400, 'REVIEWER_NOT_ELIGIBLE', {
      userId,
    });
  let roleKey = m.roleKey;
  if (input.roleKey !== undefined && input.roleKey !== null) {
    if (typeof input.roleKey !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(input.roleKey) || input.roleKey === 'admin')
      throw bad('roleKey geçersiz.', 400, 'INVALID_PROJECT_ROLE');
    const role = await db.systemRole.findUnique({ where: { key: input.roleKey } });
    if (!role || !role.isActive) throw bad('roleKey geçersiz ya da pasif.', 400, 'INVALID_PROJECT_ROLE');
    roleKey = input.roleKey;
  }
  const required = typeof input.required === 'boolean' ? input.required : requiredRoles.includes(roleKey);
  return { userId, userName: m.name, roleKey, required, member: m };
}

function normalizeRoles(v, fallback) {
  if (v === undefined) return fallback;
  if (!Array.isArray(v) || v.length > 20 || !v.every((r) => typeof r === 'string' && /^[a-z0-9_-]{1,64}$/i.test(r)))
    throw bad('requiredRoles değeri rol anahtarlarından oluşan bir dizi olmalıdır.', 400, 'INVALID_FIELD');
  return [...new Set(v)];
}

function normalizeScope(b) {
  const s = b?.scope;
  if (!s || typeof s !== 'object') throw bad('Kapsam (scope) zorunludur.', 400, 'INVALID_SCOPE');
  if (!SCOPE_TYPES.includes(s.type))
    throw bad(`scope.type değeri şu seçeneklerden biri olmalıdır: ${SCOPE_TYPES.join(', ')}.`, 400, 'INVALID_SCOPE');
  if (s.type === 'document' || s.type === 'nodes') {
    if (typeof s.documentId !== 'string' || !s.documentId)
      throw bad('Belge kimliği (scope.documentId) zorunludur.', 400, 'INVALID_SCOPE');
  }
  if (s.type === 'nodes') {
    if (
      !Array.isArray(s.nodeIds) ||
      !s.nodeIds.length ||
      s.nodeIds.length > MAX_ITEMS ||
      !s.nodeIds.every((x) => typeof x === 'string')
    )
      throw bad('scope.nodeIds değeri düğüm kimliklerinden oluşan bir dizi olmalıdır.', 400, 'INVALID_SCOPE');
  }
  if (s.type === 'items') {
    if (!Array.isArray(s.items) || !s.items.length || s.items.length > MAX_ITEMS)
      throw bad(
        'scope.items değeri {entityType, entityId} nesnelerinden oluşan bir dizi olmalıdır.',
        400,
        'INVALID_SCOPE',
      );
    for (const it of s.items)
      if (!it || !ITEM_TYPES.includes(it.entityType) || typeof it.entityId !== 'string')
        throw bad(
          `scope.items[].entityType değeri şu seçeneklerden biri olmalıdır: ${ITEM_TYPES.join(', ')}.`,
          400,
          'INVALID_SCOPE',
        );
  }
  return {
    scopeType: s.type,
    documentId: s.type === 'items' ? null : s.documentId,
    scopeNodeIds: s.type === 'nodes' ? [...new Set(s.nodeIds)] : [],
    scopeItems: s.type === 'items' ? s.items.map((x) => ({ entityType: x.entityType, entityId: x.entityId })) : [],
  };
}

/**
 * Kapsami cozer (moderatorun istek kapsami). Moderatorun goremedigi kapsam
 * ogesi varsa 403 SCOPE_NOT_VISIBLE.
 * @returns {Promise<Array<{ item, sortIndex, sectionNumber }>>}
 */
async function resolveScope(req, pid, c) {
  const refs = [];
  if (c.scopeType === 'document' || c.scopeType === 'nodes') {
    const doc = await prisma.document.findFirst({ where: { id: c.documentId, projectId: pid } });
    if (!doc) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
    const nodes = buildOutline(await loadDocumentNodes(req, doc.id, { withItems: false }));
    const [{ total }] = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS total FROM "DocumentNode" n
      LEFT JOIN "Requirement" r ON r.id = n."requirementId" LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
      WHERE n."documentId" = ${doc.id} AND (n."requirementId" IS NULL OR r."deletedAt" IS NULL)
        AND (n."testCaseId" IS NULL OR t."deletedAt" IS NULL)`;
    if (total !== nodes.length)
      throw bad(
        'Kapsamdaki bazı düğümlere gizlilik seviyesi veya okuma izni nedeniyle erişemediğiniz için kampanya açılamıyor.',
        403,
        'SCOPE_NOT_VISIBLE',
      );
    let picked = nodes;
    if (c.scopeType === 'nodes') {
      const want = new Set(c.scopeNodeIds);
      const known = new Set(nodes.map((n) => n.id));
      const missing = c.scopeNodeIds.filter((id) => !known.has(id));
      if (missing.length) throw bad('scope.nodeIds bu belgede bulunamadı.', 400, 'INVALID_SCOPE', { nodeIds: missing });
      // Secilen dugumler + alt agaclari.
      const childrenOf = new Map();
      for (const n of nodes) {
        if (!childrenOf.has(n.parentNodeId)) childrenOf.set(n.parentNodeId, []);
        childrenOf.get(n.parentNodeId).push(n.id);
      }
      const keep = new Set();
      const stack = [...want];
      while (stack.length) {
        const id = stack.pop();
        if (keep.has(id)) continue;
        keep.add(id);
        for (const ch of childrenOf.get(id) || []) stack.push(ch);
      }
      picked = nodes.filter((n) => keep.has(n.id));
    }
    let i = 0;
    for (const n of picked) {
      if (n.kind === 'heading') continue;
      const ref =
        n.kind === 'requirement'
          ? { entityType: 'requirement', entityId: n.requirementId }
          : n.kind === 'testItem'
            ? { entityType: 'testcase', entityId: n.testCaseId }
            : { entityType: 'documentNode', entityId: n.id };
      refs.push({ ...ref, sortIndex: i++, sectionNumber: n.sectionNumber || null });
    }
  } else {
    c.scopeItems.forEach((x, i) => refs.push({ ...x, sortIndex: i, sectionNumber: null }));
  }
  if (!refs.length) throw bad('Kapsamda gözden geçirilecek öğe yok.', 400, 'EMPTY_SCOPE');
  if (refs.length > MAX_ITEMS) throw bad(`Kapsam en fazla ${MAX_ITEMS} öğe olabilir.`, 413, 'SCOPE_TOO_LARGE');
  const items = await loadItemsBulk(prisma, pid, refs);
  const missing = refs.filter((r) => !items.has(`${r.entityType}:${r.entityId}`));
  if (missing.length)
    throw bad('Kapsamdaki bazı öğeler bulunamadı ya da görünmüyor.', 403, 'SCOPE_NOT_VISIBLE', {
      items: missing.slice(0, 50).map((m) => ({ entityType: m.entityType, entityId: m.entityId })),
    });
  return refs.map((r) => ({
    item: items.get(`${r.entityType}:${r.entityId}`),
    sortIndex: r.sortIndex,
    sectionNumber: r.sectionNumber,
  }));
}

/** Ogelerin GUNCEL surumleri (ham SQL; icerik okunmaz). Map(`${t}:${id}` -> version|null). */
export async function currentVersions(db, refs) {
  const out = new Map();
  const ids = (t) => refs.filter((r) => r.entityType === t).map((r) => r.entityId);
  const put = (t, rows) => rows.forEach((r) => out.set(`${t}:${r.id}`, r.version));
  const r = ids('requirement');
  const t = ids('testcase');
  const n = ids('documentNode');
  if (r.length)
    put(
      'requirement',
      await db.$queryRaw`SELECT id, version FROM "Requirement" WHERE id = ANY(${r}) AND "deletedAt" IS NULL`,
    );
  if (t.length)
    put(
      'testcase',
      await db.$queryRaw`SELECT id, version FROM "TestCase" WHERE id = ANY(${t}) AND "deletedAt" IS NULL`,
    );
  if (n.length) put('documentNode', await db.$queryRaw`SELECT id, version FROM "DocumentNode" WHERE id = ANY(${n})`);
  return out;
}

/** Kapanis engelleri (ham SQL: gizlilikten bagimsiz sayim; yalniz kimlik + durum). */
function reviewItemVisible(pid, reader = null) {
  const level = currentClearance() ?? 5;
  const rt = reader
    ? Prisma.sql`AND r.type = ANY(${allowedTypes(reader, 'read', 'requirement')}::text[])`
    : Prisma.empty;
  const tt = reader ? Prisma.sql`AND t.type = ANY(${allowedTypes(reader, 'read', 'testcase')}::text[])` : Prisma.empty;
  return Prisma.sql`(i."projectId" = ${pid} AND i."clearanceLevel" <= ${level} AND (
    (i."entityType" = 'requirement' AND EXISTS (SELECT 1 FROM "Requirement" r WHERE r.id = i."entityId"
      AND r."projectId" = ${pid} AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${level} ${rt}))
    OR (i."entityType" = 'testcase' AND EXISTS (SELECT 1 FROM "TestCase" t WHERE t.id = i."entityId"
      AND t."projectId" = ${pid} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level} ${tt}))
    OR (i."entityType" = 'documentNode' AND ${!reader || permits(reader, 'read')} AND EXISTS (
      SELECT 1 FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
      WHERE n.id = i."entityId" AND n."projectId" = ${pid} AND n."clearanceLevel" <= ${level} AND d."clearanceLevel" <= ${level}
        AND (n."requirementId" IS NULL OR EXISTS (SELECT 1 FROM "Requirement" r WHERE r.id = n."requirementId"
          AND r."projectId" = ${pid} AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${level} ${rt}))
        AND (n."testCaseId" IS NULL OR EXISTS (SELECT 1 FROM "TestCase" t WHERE t.id = n."testCaseId"
          AND t."projectId" = ${pid} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level} ${tt}))
    ))))`;
}

export async function closeBlockers(db, campaignId, reader = null) {
  const level = currentClearance() ?? 5;
  const findings = await db.$queryRaw`
    WITH blockers AS (
      SELECT f.id, f.seq, f.severity, f.status,
        f."clearanceLevel" <= ${level} AND c."clearanceLevel" <= ${level} AND ${reviewItemVisible(Prisma.sql`c."projectId"`, reader)} AS visible
      FROM "ReviewFinding" f JOIN "ReviewCampaign" c ON c.id = f."campaignId" AND c."projectId" = f."projectId"
      JOIN "ReviewItem" i ON i.id = f."itemId" AND i."projectId" = f."projectId" AND i."campaignId" = c.id
      WHERE f."campaignId" = ${campaignId} AND f.severity IN ('blocking', 'major') AND f.status NOT IN ('closed', 'withdrawn')
    )
    SELECT id, seq, severity, status FROM blockers WHERE visible
    UNION ALL SELECT NULL, NULL, NULL, NULL WHERE EXISTS (SELECT 1 FROM blockers WHERE NOT visible)
    ORDER BY seq NULLS LAST`;
  const missing = await db.$queryRaw`
    SELECT "userId", "userName", "roleKey" FROM "ReviewParticipant"
    WHERE "campaignId" = ${campaignId} AND required = true AND verdict IS NULL AND waived = false
      AND "removedAt" IS NULL
    ORDER BY "createdAt"`;
  return [
    ...findings.map((f) =>
      f.id === null
        ? { code: 'OPEN_FINDING' }
        : {
            code: 'OPEN_FINDING',
            findingId: f.id,
            findingCode: `BLG-${f.seq}`,
            severity: f.severity,
            status: f.status,
          },
    ),
    ...missing.map((p) => ({ code: 'MISSING_VERDICT', userId: p.userId, name: p.userName, roleKey: p.roleKey })),
  ];
}

// ---------------------------------------------------------------------------
//  Gorunumler
// ---------------------------------------------------------------------------
function participantView(p, progress) {
  return {
    userId: p.userId,
    name: p.userName,
    roleKey: p.roleKey,
    required: p.required,
    verdict: p.verdict,
    verdictComment: p.verdictComment,
    verdictAt: p.verdictAt,
    signed: Boolean(p.signedAt),
    signedAt: p.signedAt,
    waived: p.waived,
    waivedBy: p.waivedBy,
    waivedAt: p.waivedAt,
    waiveReason: p.waiveReason,
    removed: Boolean(p.removedAt),
    removedAt: p.removedAt ?? null,
    removedBy: p.removedBy ?? null,
    removeReason: p.removeReason ?? null,
    progress: progress || null,
  };
}

function campaignSummaryView(c) {
  return {
    id: c.id,
    code: campaignCode(c),
    seq: c.seq,
    title: c.title,
    purpose: c.purpose,
    status: c.status,
    scope: { type: c.scopeType, documentId: c.documentId, nodeIds: c.scopeNodeIds, items: c.scopeItems },
    requiredRoles: c.requiredRoles,
    dueAt: c.dueAt,
    moderatorId: c.moderatorId,
    createdBy: c.createdBy,
    openedAt: c.openedAt,
    dispositionAt: c.dispositionAt,
    closedAt: c.closedAt,
    closedBy: c.closedBy,
    cancelledAt: c.cancelledAt,
    cancelReason: c.cancelReason,
    clearanceLevel: c.clearanceLevel,
    version: c.version,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

/** Kapsam gecmisinin son kaydinin gerekcesi ('add' | 'remove'). */
function lastScopeReason(i, action) {
  const log = Array.isArray(i.scopeLog) ? i.scopeLog : [];
  for (let k = log.length - 1; k >= 0; k -= 1) if (log[k]?.action === action) return log[k].reason ?? null;
  return null;
}

function anchorOf(b, item) {
  const a = b.anchor;
  if (a === undefined || a === null) return {};
  if (typeof a !== 'object') throw bad('anchor nesne olmalı.', 400, 'INVALID_ANCHOR');
  try {
    fieldDef(item, a.field);
  } catch {
    throw bad('anchor.field bu öğe için geçersiz.', 400, 'INVALID_ANCHOR');
  }
  if (!Number.isInteger(a.start) || !Number.isInteger(a.end) || a.start < 0 || a.end <= a.start)
    throw bad('anchor.start/end geçersiz.', 400, 'INVALID_ANCHOR');
  return {
    anchorField: a.field,
    anchorStart: a.start,
    anchorEnd: a.end,
    anchorQuote: typeof a.quote === 'string' ? a.quote.slice(0, 2000) : '',
    anchorVersion: item.version ?? null,
  };
}

const HAS_TABLE_TAG = /<table[\s>/]/i;

/** Acilistaki icerik ile guncel icerik arasindaki alan farklari (metinlerde kelime duzeyi). */
function itemDiffFields(before, after) {
  const fields = [];
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[k];
    const b2 = after[k];
    if (JSON.stringify(a ?? null) === JSON.stringify(b2 ?? null)) continue;
    const isText = typeof a === 'string' || typeof b2 === 'string';
    const rich = isText && ['description', 'body'].includes(k);
    const out = {
      field: k,
      from: a ?? null,
      to: b2 ?? null,
      diff: isText ? wordDiff(String(a ?? ''), String(b2 ?? ''), { html: rich }) : null,
    };
    // Zengin metinde tablo varsa surum farkindaki (itemVersions.contentDiff) ayni yardimciyla hucre duzeyi fark.
    if (rich && (HAS_TABLE_TAG.test(String(a ?? '')) || HAS_TABLE_TAG.test(String(b2 ?? '')))) {
      const d = richWordDiff(String(a ?? ''), String(b2 ?? ''));
      if (d.tables) out.tables = d.tables;
      if (d.tableComparisonIncomplete) out.tableComparisonIncomplete = true;
      if (d.formattingOnly) out.formattingOnly = true;
    }
    fields.push(out);
  }
  return fields;
}

function eventChanges(e) {
  if (e.action !== 'edit' || !e.text) return undefined;
  try {
    const j = JSON.parse(e.text);
    return j && typeof j === 'object' && j.changes ? j.changes : undefined;
  } catch {
    return undefined;
  }
}

function findingView(f, { item = null, proposal = null, events = null, thread = null, edits = 0 } = {}) {
  return {
    id: f.id,
    code: findingCode(f),
    seq: f.seq,
    campaignId: f.campaignId,
    itemId: f.itemId,
    entityType: f.entityType,
    entityId: f.entityId,
    itemCode: item?.code ?? null,
    type: f.type,
    severity: f.severity,
    text: f.text,
    anchor: f.anchorField
      ? {
          field: f.anchorField,
          start: f.anchorStart,
          end: f.anchorEnd,
          quote: f.anchorQuote,
          version: f.anchorVersion,
          outdated: item?.version != null && f.anchorVersion != null && item.version !== f.anchorVersion,
        }
      : null,
    author: { id: f.authorId, name: f.authorName, roleKey: f.authorRoleKey },
    status: f.status,
    disposition: f.disposition,
    dispositionRationale: f.dispositionRationale,
    dispositionedBy: f.dispositionedBy ? { id: f.dispositionedBy, name: f.dispositionedByName } : null,
    dispositionedAt: f.dispositionedAt,
    closedBy: f.closedBy,
    closedAt: f.closedAt,
    reopenCount: f.reopenCount,
    proposalId: f.proposalId,
    threadId: f.threadId ?? null,
    thread: thread ? { id: thread.id, status: thread.status } : null,
    edited: Boolean(edits),
    editCount: edits || 0,
    proposal: proposal
      ? {
          id: proposal.id,
          code: proposalCode(proposal),
          field: proposal.field,
          status: proposal.status,
          baseVersion: proposal.baseVersion,
          baseValue: proposal.baseValue,
          proposedValue: proposal.proposedValue,
          appliedValue: proposal.appliedValue,
          appliedVersion: proposal.appliedVersion,
          diff: proposal.diff && Array.isArray(proposal.diff.ops) ? proposal.diff : null,
        }
      : null,
    events: events
      ? events.map((e) => ({
          action: e.action,
          actorId: e.actorId,
          actorName: e.actorName,
          fromStatus: e.fromStatus,
          toStatus: e.toStatus,
          disposition: e.disposition,
          text: e.action === 'edit' ? null : e.text,
          changes: eventChanges(e),
          createdAt: e.createdAt,
        }))
      : undefined,
    clearanceLevel: f.clearanceLevel,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
  };
}

async function findingEvent(tx, f, action, actor, actorName, extra = {}) {
  await tx.reviewFindingEvent.create({
    data: { findingId: f.id, action, actorId: actor, actorName, ...extra },
  });
}

const campaignTarget = (pid, c, extra = {}) => ({ page: 'review', projectId: pid, campaignId: c.id, ...extra });

// ---------------------------------------------------------------------------
//  Ilerleme
// ---------------------------------------------------------------------------
/** Katilimci basina ilerleme: { reviewed, total, stale } (total = katilimcinin gorebildigi oge sayisi). */
async function progressOf(db, pid, c, reader) {
  const items =
    await db.$queryRaw`SELECT i.id, i."entityType", i."entityId", i."clearanceLevel", i.component, i."versionAtStart"
      FROM "ReviewItem" i WHERE i."campaignId" = ${c.id} AND i."removedAt" IS NULL AND ${reviewItemVisible(pid, reader)}`;
  const versions = await currentVersions(db, items);
  const marks =
    await db.$queryRaw`SELECT "itemId", "userId", "versionReviewed" FROM "ReviewItemMark" WHERE "campaignId" = ${c.id} AND "itemId" = ANY(${items.map((i) => i.id)}::text[])`;
  const itemById = new Map(items.map((i) => [i.id, i]));
  const members = await projectMembers(
    db,
    pid,
    c.participants.map((p) => p.userId),
  );
  const out = new Map();
  for (const p of c.participants) {
    const m = members.get(p.userId);
    const visible = items.filter((i) => memberCanSee(m, { clearanceLevel: i.clearanceLevel, component: i.component }));
    const vis = new Set(visible.map((i) => i.id));
    let reviewed = 0;
    let stale = 0;
    for (const mk of marks) {
      if (mk.userId !== p.userId || !vis.has(mk.itemId)) continue;
      const it = itemById.get(mk.itemId);
      const cur = versions.get(`${it.entityType}:${it.entityId}`);
      if (cur === mk.versionReviewed) reviewed += 1;
      else stale += 1;
    }
    out.set(p.userId, { reviewed, total: visible.length, stale, hiddenItems: items.length - visible.length });
  }
  return { progress: out, totalItems: items.length, versions, items };
}

// ---------------------------------------------------------------------------
//  Kayit (IP-2.6)
// ---------------------------------------------------------------------------
/** Kampanyanin kayit icerigi (canli). Kapanista dondurulur; acik kampanyada "taslak" raporu besler. */
export async function buildRecordContent(db, pid, c, { closing = false, closedBy = null, closeSigned = false } = {}) {
  const [items, findings, marks, policy, doc, users] = await Promise.all([
    db.reviewItem.findMany({ where: { campaignId: c.id }, orderBy: [{ sortIndex: 'asc' }, { id: 'asc' }] }),
    db.reviewFinding.findMany({
      where: { campaignId: c.id },
      orderBy: { seq: 'asc' },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    }),
    db.reviewItemMark.findMany({ where: { campaignId: c.id } }),
    getApprovalPolicy(db, pid),
    c.documentId
      ? db.document.findFirst({ where: { id: c.documentId }, select: { code: true, title: true, versionLabel: true } })
      : null,
    db.user.findMany({
      where: { id: { in: [c.moderatorId, c.createdBy, closedBy].filter(Boolean) } },
      select: { id: true, name: true },
    }),
  ]);
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const proposals = await db.changeProposal.findMany({ where: { findingId: { in: findings.map((f) => f.id) } } });
  const propOf = new Map(proposals.map((p) => [p.findingId, p]));
  const versions = await currentVersions(db, items);
  const marksByItem = new Map();
  for (const m of marks) {
    if (!marksByItem.has(m.itemId)) marksByItem.set(m.itemId, []);
    marksByItem.get(m.itemId).push(m);
  }
  const itemById = new Map(items.map((i) => [i.id, i]));
  const content = {
    schema: 'gitsis.review-record/1',
    draft: !closing,
    campaign: {
      id: c.id,
      code: campaignCode(c),
      title: c.title,
      purpose: c.purpose,
      scopeType: c.scopeType,
      document: c.documentId
        ? {
            id: c.documentId,
            code: doc?.code ?? null,
            title: doc?.title ?? null,
            versionLabel: doc?.versionLabel ?? null,
          }
        : null,
      requiredRoles: c.requiredRoles,
      dueAt: c.dueAt,
      moderator: { id: c.moderatorId, name: nameOf.get(c.moderatorId) || null },
      createdBy: { id: c.createdBy, name: nameOf.get(c.createdBy) || null },
      openedAt: c.openedAt,
      closedAt: closing ? new Date() : null,
      closedBy: closing ? { id: closedBy, name: nameOf.get(closedBy) || null } : null,
      closeSigned,
    },
    policy: { requireSignature: policy.requireSignature, requireFourEyes: policy.requireFourEyes },
    participants: c.participants.map((p) => {
      const mine = marks.filter((m) => m.userId === p.userId && !itemById.get(m.itemId)?.removedAt);
      return {
        userId: p.userId,
        name: p.userName,
        roleKey: p.roleKey,
        required: p.required,
        verdict: p.verdict,
        verdictComment: p.verdictComment,
        verdictAt: p.verdictAt,
        signed: Boolean(p.signedAt),
        signedAt: p.signedAt,
        waived: p.waived,
        waivedBy: p.waivedBy,
        waivedAt: p.waivedAt,
        waiveReason: p.waiveReason,
        // Asama 6: cikarilan katilimci kayitta isaretli (alan yalniz cikarilmissa yazilir).
        ...(p.removedAt ? { removed: true, removedAt: p.removedAt, removeReason: p.removeReason } : {}),
        reviewedItems: mine.filter((m) => {
          const it = itemById.get(m.itemId);
          return it && versions.get(`${it.entityType}:${it.entityId}`) === m.versionReviewed;
        }).length,
        staleMarks: mine.filter((m) => {
          const it = itemById.get(m.itemId);
          return it && versions.get(`${it.entityType}:${it.entityId}`) !== m.versionReviewed;
        }).length,
      };
    }),
    items: items.map((i) => {
      const cur = versions.get(`${i.entityType}:${i.entityId}`) ?? null;
      return {
        entityType: i.entityType,
        entityId: i.entityId,
        label: i.label,
        sectionNumber: i.sectionNumber,
        versionAtStart: i.versionAtStart,
        versionAtClose: cur,
        // Faz 11: kapsama giris / kapsamdan cikis (kayit dogru kalsin)
        inScope: !i.removedAt,
        addedAt: i.addedAt ?? null,
        removedAt: i.removedAt ?? null,
        scopeEvents: Array.isArray(i.scopeLog) ? i.scopeLog : [],
        changedDuringReview: cur !== i.versionAtStart,
        reviewedBy: (marksByItem.get(i.id) || []).map((m) => ({
          userId: m.userId,
          version: m.versionReviewed,
          at: m.reviewedAt,
        })),
        findings: findings.filter((f) => f.itemId === i.id).length,
      };
    }),
    findings: findings.map((f) => {
      const p = propOf.get(f.id);
      return {
        id: f.id,
        code: findingCode(f),
        item: itemById.get(f.itemId)?.label || null,
        entityType: f.entityType,
        entityId: f.entityId,
        type: f.type,
        severity: f.severity,
        text: f.text,
        anchor: f.anchorField
          ? {
              field: f.anchorField,
              start: f.anchorStart,
              end: f.anchorEnd,
              quote: f.anchorQuote,
              version: f.anchorVersion,
            }
          : null,
        author: { id: f.authorId, name: f.authorName, roleKey: f.authorRoleKey },
        status: f.status,
        disposition: f.disposition,
        dispositionRationale: f.dispositionRationale,
        dispositionedBy: f.dispositionedBy ? { id: f.dispositionedBy, name: f.dispositionedByName } : null,
        dispositionedAt: f.dispositionedAt,
        closedAt: f.closedAt,
        reopenCount: f.reopenCount,
        proposal: p
          ? {
              code: proposalCode(p),
              field: p.field,
              status: p.status,
              baseVersion: p.baseVersion,
              baseValue: p.baseValue,
              proposedValue: p.proposedValue,
              appliedValue: p.appliedValue,
              appliedVersion: p.appliedVersion,
            }
          : null,
        events: f.events.map((e) => ({
          action: e.action,
          actor: e.actorName,
          actorId: e.actorId,
          at: e.createdAt,
          text: e.text,
          disposition: e.disposition,
          toStatus: e.toStatus,
        })),
      };
    }),
  };
  const count = (list, k) => list.reduce((acc, x) => ((acc[x[k] ?? 'none'] = (acc[x[k] ?? 'none'] || 0) + 1), acc), {});
  content.summary = {
    items: content.items.filter((i) => i.inScope).length,
    itemsAdded: content.items.filter((i) => i.addedAt).length,
    itemsRemoved: content.items.filter((i) => !i.inScope).length,
    changedDuringReview: content.items.filter((i) => i.inScope && i.changedDuringReview).length,
    findings: {
      total: findings.length,
      bySeverity: count(findings, 'severity'),
      byStatus: count(findings, 'status'),
      byDisposition: count(findings, 'disposition'),
    },
    verdicts: count(
      c.participants.filter((p) => p.verdict),
      'verdict',
    ),
    waivers: c.participants.filter((p) => p.waived).length,
    openMinorFindings: findings.filter((f) => f.severity === 'minor' && !FINDING_DONE.includes(f.status)).length,
  };
  return JSON.parse(JSON.stringify(content));
}

// ---------------------------------------------------------------------------
//  Bulgu senkronu (oneri dogrudan karara baglandiginda)
// ---------------------------------------------------------------------------
setFindingSync(async (tx, req, pid, findingId, { status, reason, actor, actorName }) => {
  const f = await tx.reviewFinding.findFirst({ where: { id: findingId } });
  if (!f) return;
  if (status === 'withdrawn') {
    if (['open', 'reopened'].includes(f.status) && f.authorId === actor) {
      await tx.reviewFinding.update({
        where: { id: f.id },
        data: { status: 'withdrawn', closedAt: new Date(), closedBy: actor },
      });
      await findingEvent(tx, f, 'withdraw', actor, actorName, {
        fromStatus: f.status,
        toStatus: 'withdrawn',
        text: 'Öneri geri çekildi.',
      });
    }
    return;
  }
  if (!['open', 'reopened'].includes(f.status)) return;
  const disposition = { accepted: 'accepted', partially_accepted: 'partially_accepted', rejected: 'rejected' }[status];
  if (!disposition) return;
  await tx.reviewFinding.update({
    where: { id: f.id },
    data: {
      status: 'dispositioned',
      disposition,
      dispositionRationale: reason,
      dispositionedBy: actor,
      dispositionedByName: actorName,
      dispositionedAt: new Date(),
    },
  });
  await findingEvent(tx, f, 'disposition', actor, actorName, {
    fromStatus: f.status,
    toStatus: 'dispositioned',
    disposition,
    text: reason,
  });
  const item = await loadItem(tx, pid, f.entityType, f.entityId);
  await notify(tx, {
    projectId: pid,
    type: 'finding_dispositioned',
    recipients: [f.authorId],
    actorId: actor,
    actorName,
    item,
    title: `${findingCode(f)} karara bağlandı: ${DISPOSITION_TR[disposition] || disposition} (${item.code})`,
    body: reason || '',
    mailLine: `${findingCode(f)} bulgunuz karara bağlandı (${item.code}, ${actorName}).`,
    target: campaignTarget(
      pid,
      { id: f.campaignId },
      { findingId: f.id, entityType: f.entityType, entityId: f.entityId },
    ),
  });
});

// ---------------------------------------------------------------------------
//  Hatirlaticilar (arka plan; HTTP kapsami disi)
// ---------------------------------------------------------------------------
export async function runReviewReminders(db, now = new Date()) {
  const hours = Number(process.env.REVIEW_DUE_SOON_HOURS) > 0 ? Number(process.env.REVIEW_DUE_SOON_HOURS) : 24;
  const soon = new Date(now.getTime() + hours * 3600 * 1000);
  const rows = await db.reviewCampaign.findMany({
    where: {
      status: { in: ACTIVE_CAMPAIGN },
      // Yalniz GERCEKTEN bildirim bekleyenler (onay son tarihleriyle ayni bicim): "yaklasiyor"
      // bildirimi gitmis ama henuz gecmemis kampanyalar `take` kotasini doldurup gecmisleri
      // geciktirmesin; en eski son tarih once.
      OR: [
        { dueAt: { lte: now }, overdueNotifiedAt: null },
        { dueAt: { gt: now, lte: soon }, dueSoonNotifiedAt: null },
      ],
      // Arsivdeki projede karar verilemez: hatirlatma gitmez, damga atilmaz.
      project: ACTIVE_PROJECT,
    },
    include: { participants: true },
    orderBy: { dueAt: 'asc' },
    take: 200,
  });
  let sent = 0;
  for (const c of rows) {
    const overdue = c.dueAt <= now;
    const type = overdue ? 'campaign_overdue' : 'campaign_due_soon';
    if (overdue ? c.overdueNotifiedAt : c.dueSoonNotifiedAt) continue;
    const pending = c.participants.filter((p) => !p.verdict && !p.waived && !p.removedAt).map((p) => p.userId);
    await db.$transaction(async (tx) => {
      const claimed = await tx.reviewCampaign.updateMany({
        where: { id: c.id, ...(overdue ? { overdueNotifiedAt: null } : { dueSoonNotifiedAt: null }) },
        data: overdue
          ? { overdueNotifiedAt: now, ...(c.dueSoonNotifiedAt ? {} : { dueSoonNotifiedAt: now }) }
          : { dueSoonNotifiedAt: now },
      });
      if (!claimed.count || !pending.length) return;
      const r = await notify(tx, {
        projectId: c.projectId,
        type,
        recipients: pending,
        actorId: null,
        actorName: null,
        clearanceLevel: c.clearanceLevel,
        title: `${campaignCode(c)} ${overdue ? 'süresi geçti' : 'süresi yaklaşıyor'}: ${c.title}`.slice(0, 300),
        body: '',
        mailLine: `${campaignCode(c)} gözden geçirmesinin son tarihi ${overdue ? 'geçti' : 'yaklaşıyor'} (${c.dueAt.toISOString().slice(0, 10)}).`,
        target: campaignTarget(c.projectId, c, { dueAt: c.dueAt.toISOString() }),
      });
      sent += r.created + r.batched;
    });
  }
  return sent;
}

// ---------------------------------------------------------------------------
//  Yollar
// ---------------------------------------------------------------------------
/**
 * Tek bulgunun karara baglanmasi (rota ve toplu karar ortak yolu). Kendi transaction'ini acar;
 * kabul edilen degisiklik onerisi NORMAL guncelleme yolundan (decideProposal) uygulanir.
 * @returns {Promise<{ applied: boolean }>}
 */
async function applyDisposition(req, pid, c, f, item, b) {
  if (!['open', 'reopened'].includes(f.status))
    throw bad(`Bulgu karara bağlanamaz (${f.status}).`, 409, 'INVALID_FINDING_STATE', { status: f.status });
  const owners = await itemOwners(prisma, pid, item);
  const actor = actorOf(req);
  if (!owners.includes(actor) && !isModerator(req, c))
    throw bad('Bulguyu öğenin sahibi, moderatör ya da Proje Yürütücüsü karara bağlar.', 403, 'DISPOSITION_NOT_ALLOWED');
  if (!DISPOSITIONS.includes(b.disposition))
    throw bad(`disposition ${DISPOSITIONS.join(' | ')} olmalı.`, 400, 'INVALID_DISPOSITION');
  let rationale = typeof b.rationale === 'string' ? b.rationale.trim().slice(0, 2000) : null;
  if (b.disposition !== 'accepted') rationale = requiredReason(b.rationale, 'Gerekçe');
  const actorName = await authorNameOf(req);
  const proposal = f.proposalId ? await prisma.changeProposal.findFirst({ where: { id: f.proposalId } }) : null;
  let applied = false;
  let post = async () => {};
  await projectTx(pid, async (tx) => {
    if (proposal?.status === 'open') {
      const decision = { accepted: 'accept', partially_accepted: 'partial', rejected: 'reject' }[b.disposition];
      const out = await decideProposal(
        req,
        pid,
        proposal.id,
        decision,
        {
          appliedValue: b.appliedValue,
          reason: decision === 'accept' ? undefined : rationale,
          rationale: rationale ?? undefined,
          expectedVersion: b.expectedVersion,
          // Faz 3: onerinin uygulanmasi bir degisiklik talebine baglanabilir (changeRequestGateTx).
          ...(typeof b.changeRequestId === 'string' && b.changeRequestId ? { changeRequestId: b.changeRequestId } : {}),
          ...(b.extendScope === true ? { extendScope: true } : {}),
        },
        { tx, fromFinding: true },
      );
      applied = out.applied;
      post = out.post;
    } else if (b.disposition === 'partially_accepted' && b.appliedValue !== undefined) {
      throw bad('Öneri açık olmadığı için değişiklik bu bulgu üzerinden uygulanamaz.', 409, 'PROPOSAL_NOT_OPEN');
    }
    await tx.reviewFinding.update({
      where: { id: f.id },
      data: {
        status: 'dispositioned',
        disposition: b.disposition,
        dispositionRationale: rationale,
        dispositionedBy: actor,
        dispositionedByName: actorName,
        dispositionedAt: new Date(),
      },
    });
    await findingEvent(tx, f, 'disposition', actor, actorName, {
      fromStatus: f.status,
      toStatus: 'dispositioned',
      disposition: b.disposition,
      text: rationale,
    });
    await audit(tx, pid, {
      action: 'FINDING_DISPOSITION',
      entityType: 'review-finding',
      entityId: f.id,
      textId: item.code,
      actor,
      field: 'disposition',
      newValue: b.disposition,
      reason: rationale,
      message: `Bulgu ${findingCode(f)} karara bağlandı: ${b.disposition}${applied ? ' (öneri uygulandı)' : ''} — ${actorName}.`,
    });
    await notify(tx, {
      projectId: pid,
      type: 'finding_dispositioned',
      recipients: [f.authorId],
      actorId: actor,
      actorName,
      item,
      title: `${findingCode(f)} karara bağlandı: ${DISPOSITION_TR[b.disposition] || b.disposition} (${item.code})`,
      body: rationale || '',
      mailLine: `${findingCode(f)} bulgunuz karara bağlandı: ${DISPOSITION_TR[b.disposition] || b.disposition} (${item.code}, ${actorName}).`,
      target: campaignTarget(pid, c, { findingId: f.id, entityType: f.entityType, entityId: f.entityId }),
    });
  });
  await post();
  return { applied };
}

/** Bulgu + ogesi (okunabilir); toplu islemlerde kampanya disi kimlik 404. */
async function loadFindingOf(req, pid, c, fid) {
  const f = await prisma.reviewFinding.findFirst({ where: { id: String(fid), campaignId: c.id } });
  if (!f) throw bad('Bulgu bulunamadı.', 404, 'FINDING_NOT_FOUND');
  const item = await loadItem(prisma, pid, f.entityType, f.entityId);
  await assertItemReadable(req, item);
  return { f, item };
}

// Toplu sonuc durumlari: hata kodu -> okunur durum
const BULK_STATUS_OF = {
  PROPOSAL_STALE: 'stale',
  ITEM_APPROVAL_LOCKED: 'locked',
  ITEM_LOCKED: 'edit_locked',
  FOUR_EYES: 'four_eyes',
  DISPOSITION_NOT_ALLOWED: 'not_allowed',
  PERMISSION_DENIED: 'not_allowed',
  INVALID_FINDING_STATE: 'invalid_state',
  PROPOSAL_NOT_OPEN: 'proposal_closed',
  VERSION_CONFLICT: 'conflict',
  FINDING_NOT_FOUND: 'not_found',
  NOT_FOUND: 'not_found',
};
function bulkResult(f, item, status, err = null, extra = {}) {
  return {
    findingId: f?.id ?? null,
    code: f ? findingCode(f) : null,
    itemCode: item?.code ?? null,
    status,
    ...(err ? { error: { code: err.code || null, message: err.message || String(err) } } : {}),
    ...extra,
  };
}
const bulkSummary = (results) =>
  results.reduce((acc, r) => ((acc[r.status] = (acc[r.status] || 0) + 1), (acc.total += 1), acc), { total: 0 });

/**
 * Toplu karar / toplu uygulama: her bulgu KENDI transaction'inda; biri duserse digerleri geri
 * alinmaz. dryRun=true hicbir sey yazmaz; ayni onkosullari okuyarak "uygulanirdi" sonucu verir.
 * @param {'disposition'|'apply'} kind
 */
async function bulkFindings(req, pid, c, ids, kind, body, dryRun) {
  const policy = await getApprovalPolicy(prisma, pid);
  const actor = actorOf(req);
  const out = [];
  for (const fid of ids) {
    let f = null;
    let item = null;
    try {
      ({ f, item } = await loadFindingOf(req, pid, c, fid));
      if (!['open', 'reopened'].includes(f.status))
        throw bad(`Bulgu karara bağlanamaz (${f.status}).`, 409, 'INVALID_FINDING_STATE');
      const proposal = f.proposalId ? await prisma.changeProposal.findFirst({ where: { id: f.proposalId } }) : null;
      if (kind === 'apply' && !(f.type === 'change_proposal' && proposal?.status === 'open'))
        throw bad('Uygulanabilir açık öneri yok.', 409, 'PROPOSAL_NOT_OPEN');
      const owners = await itemOwners(prisma, pid, item);
      if (!owners.includes(actor) && !isModerator(req, c))
        throw bad(
          'Bulguyu öğenin sahibi, moderatör ya da Proje Yürütücüsü karara bağlar.',
          403,
          'DISPOSITION_NOT_ALLOWED',
        );
      const accepting = kind === 'apply' || body.disposition === 'accepted';
      if (dryRun) {
        if (accepting && proposal?.status === 'open') {
          if (policy.requireFourEyes && proposal.proposerId === actor)
            throw bad('Dört göz ilkesi gereği öneri sahibi kendi önerisini kabul edemez.', 403, 'FOUR_EYES');
          if (item.row.locked) throw bad('Öğe onaylanmış ve kilitli.', 403, 'ITEM_APPROVAL_LOCKED');
          const lock = await liveLock(prisma, f.entityType, f.entityId);
          if (lock && lock.userId !== actor) throw bad('Öğeyi başka biri düzenliyor.', 423, 'ITEM_LOCKED');
          if (fieldValue(item, proposal.field) !== proposal.baseValue)
            throw bad('Hedef alan değiştiği için öneri güncelliğini yitirdi.', 409, 'PROPOSAL_STALE');
        }
        out.push(bulkResult(f, item, 'would_apply', null, { proposalCode: proposal ? proposalCode(proposal) : null }));
        continue;
      }
      const r = await applyDisposition(req, pid, c, f, item, {
        disposition: kind === 'apply' ? 'accepted' : body.disposition,
        rationale: body.rationale,
        changeRequestId: body.changeRequestId,
        extendScope: body.extendScope === true,
      });
      out.push(bulkResult(f, item, 'applied', null, { proposalApplied: r.applied }));
    } catch (e) {
      if (!e || !e.status) throw e;
      out.push(bulkResult(f, item, BULK_STATUS_OF[e.code] || 'error', e));
    }
  }
  return out;
}

/**
 * Bulgunun baglanacagi zincir: ayni projede, ayni ogede ve cagiran icin okunabilir olmali.
 * @returns {Promise<string|null>} zincir kimligi (null = baglantisiz)
 */
async function validateThreadLink(req, pid, f, threadId) {
  if (threadId === null || threadId === '') return null;
  if (typeof threadId !== 'string') throw bad('threadId metin olmalı.', 400, 'INVALID_FIELD');
  const th = await prisma.commentThread.findFirst({ where: { id: threadId, projectId: pid } });
  if (!th || th.entityType !== f.entityType || th.entityId !== f.entityId)
    throw bad('Zincir bulunamadı ya da bu öğeye ait değil.', 404, 'THREAD_NOT_FOUND');
  return th.id;
}

/** Hatirlatma arasindaki en kisa sure (ms): REVIEW_REMIND_MIN_HOURS, varsayilan 4 saat. */
export function reminderMinMs(env = process.env) {
  const h = Number(env.REVIEW_REMIND_MIN_HOURS);
  return (Number.isFinite(h) && h >= 0 && h <= 24 * 14 ? h : 4) * 3600 * 1000;
}

export function reviewRouter() {
  const r = express.Router({ mergeParams: true });
  const base = '/review-campaigns';

  // --- Liste / olusturma ------------------------------------------------------
  r.get(
    base,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const q = req.query || {};
      const where = { projectId: pid };
      if (typeof q.status === 'string' && q.status) {
        const list = q.status.split(',').filter((s) => CAMPAIGN_STATUSES.includes(s));
        if (list.length) where.status = { in: list };
      }
      if (q.mine === '1')
        where.OR = [{ moderatorId: actorOf(req) }, { participants: { some: { userId: actorOf(req) } } }];
      if (typeof q.documentId === 'string') where.documentId = q.documentId;
      const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 200);
      const rows = await prisma.reviewCampaign.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        include: { participants: { select: { userId: true, verdict: true, waived: true, required: true } } },
      });
      const ids = rows.map((c) => c.id);
      const [itemCounts, findingCounts] = ids.length
        ? await Promise.all([
            prisma.reviewItem.groupBy({
              by: ['campaignId'],
              where: { campaignId: { in: ids }, removedAt: null },
              _count: { _all: true },
            }),
            prisma.reviewFinding.groupBy({
              by: ['campaignId', 'status'],
              where: { campaignId: { in: ids } },
              _count: { _all: true },
            }),
          ])
        : [[], []];
      const ic = new Map(itemCounts.map((g) => [g.campaignId, g._count._all]));
      res.json({
        data: rows.map((c) => {
          const fc = findingCounts.filter((g) => g.campaignId === c.id);
          return {
            ...campaignSummaryView(c),
            counts: {
              items: ic.get(c.id) || 0,
              reviewers: c.participants.length,
              verdicts: c.participants.filter((p) => p.verdict).length,
              findings: fc.reduce((s, g) => s + g._count._all, 0),
              openFindings: fc.filter((g) => !FINDING_DONE.includes(g.status)).reduce((s, g) => s + g._count._all, 0),
            },
            myRole:
              c.moderatorId === actorOf(req)
                ? 'moderator'
                : c.participants.some((p) => p.userId === actorOf(req))
                  ? 'reviewer'
                  : null,
          };
        }),
      });
    }),
  );

  r.post(
    base,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'manage_reviews');
      const b = req.body || {};
      const title = text(b.title, 'title', 300, { required: true });
      const purpose = text(b.purpose, 'purpose', 5000) ?? '';
      const scope = normalizeScope(b);
      const requiredRoles =
        b.requiredRoles === undefined
          ? defaultRequiredRoles([...(await projectMembers(prisma, pid)).values()].map((m) => m.roleKey))
          : normalizeRoles(b.requiredRoles, []);
      const dueAt = parseDue(b.dueAt) ?? null;
      let clearanceLevel = 1;
      if (scope.documentId) {
        const doc = await prisma.document.findFirst({
          where: { id: scope.documentId, projectId: pid },
          select: { clearanceLevel: true },
        });
        if (!doc) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
        clearanceLevel = doc.clearanceLevel;
      }
      if (b.clearanceLevel !== undefined && b.clearanceLevel !== null) {
        if (!isValidClearanceLevel(b.clearanceLevel))
          throw bad('Gizlilik seviyesi (clearanceLevel) 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
        assertClearance(b.clearanceLevel);
        clearanceLevel = Math.max(clearanceLevel, b.clearanceLevel);
      }
      const reviewers = b.reviewers === undefined ? [] : b.reviewers;
      if (!Array.isArray(reviewers) || reviewers.length > MAX_PARTICIPANTS)
        throw bad(`reviewers en fazla ${MAX_PARTICIPANTS} kişilik dizi olmalı.`, 400, 'INVALID_FIELD');
      const resolved = [];
      for (const rv of reviewers) resolved.push(await resolveParticipant(prisma, pid, rv, requiredRoles));
      if (new Set(resolved.map((x) => x.userId)).size !== resolved.length)
        throw bad('Aynı kullanıcı birden fazla kez eklenemez.', 400, 'DUPLICATE_REVIEWER');
      const actor = actorOf(req);
      const created = await projectTx(pid, async (tx) => {
        const seq = await nextSeq(tx, pid, 'review:campaign');
        const c = await tx.reviewCampaign.create({
          data: {
            projectId: pid,
            seq,
            title,
            purpose,
            status: 'draft',
            ...scope,
            requiredRoles,
            dueAt,
            moderatorId: actor,
            createdBy: actor,
            clearanceLevel,
          },
        });
        if (resolved.length)
          await tx.reviewParticipant.createMany({
            data: resolved.map((x) => ({
              projectId: pid,
              campaignId: c.id,
              userId: x.userId,
              userName: x.userName,
              roleKey: x.roleKey,
              required: x.required,
            })),
          });
        await audit(tx, pid, {
          action: 'REVIEW_CREATE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor,
          newValue: JSON.stringify({ title, scope: scope.scopeType, requiredRoles, reviewers: resolved.length }),
          message: `Gözden geçirme kampanyası oluşturuldu: ${campaignCode(c)} "${title}".`,
        });
        return c;
      });
      res.status(201).json(await campaignDetail(req, pid, created.id));
    }),
  );

  r.get(
    `${base}/:id`,
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.json(await campaignDetail(req, req.params.pid, req.params.id));
    }),
  );

  r.patch(
    `${base}/:id`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ['draft', 'open', 'in_disposition']);
      const b = req.body || {};
      if (b.expectedVersion !== undefined && b.expectedVersion !== c.version)
        throw Object.assign(bad('Kampanya değişti.', 409, 'VERSION_CONFLICT'), { currentVersion: c.version });
      const data = {};
      if (b.title !== undefined) data.title = text(b.title, 'title', 300, { required: true });
      if (b.purpose !== undefined) data.purpose = text(b.purpose, 'purpose', 5000) ?? '';
      let dueReason = null;
      if (b.dueAt !== undefined) {
        data.dueAt = parseDue(b.dueAt);
        const same = (data.dueAt?.getTime() ?? null) === (c.dueAt?.getTime() ?? null);
        if (same) delete data.dueAt;
        else {
          data.dueSoonNotifiedAt = null;
          data.overdueNotifiedAt = null;
          // Taslakta serbest; acilmis kampanyada son tarih degisikligi gerekce ister.
          if (c.status !== 'draft') dueReason = requiredReason(b.reason, 'Son tarih değişikliği gerekçesi');
        }
      }
      if (b.requiredRoles !== undefined || b.scope !== undefined) {
        assertStatus(c, ['draft'], 'Kapsam ve zorunlu roller yalnızca taslakta değişir.');
        if (b.requiredRoles !== undefined) data.requiredRoles = normalizeRoles(b.requiredRoles, c.requiredRoles);
        if (b.scope !== undefined) Object.assign(data, normalizeScope(b));
      }
      if (!Object.keys(data).length) return res.json(await campaignDetail(req, pid, c.id));
      await projectTx(pid, async (tx) => {
        // Durum/surum/taslak denetimleri kilit altinda yeniden: aradaki esz. degisiklik (acilis,
        // kapanis, baska guncelleme) eski okumaya dayali kararlari gecersiz kilar.
        const cur = await loadCampaign(pid, c.id, tx);
        assertStatus(cur, ['draft', 'open', 'in_disposition']);
        if (b.requiredRoles !== undefined || b.scope !== undefined)
          assertStatus(cur, ['draft'], 'Kapsam ve zorunlu roller yalnızca taslakta değişir.');
        if (cur.version !== c.version || cur.status !== c.status)
          throw Object.assign(bad('Kampanya değişti.', 409, 'VERSION_CONFLICT'), { currentVersion: cur.version });
        const claimed = await tx.reviewCampaign.updateMany({
          where: { id: c.id, version: c.version, status: c.status },
          data: { ...data, version: { increment: 1 } },
        });
        if (claimed.count !== 1)
          throw Object.assign(bad('Kampanya değişti.', 409, 'VERSION_CONFLICT'), { currentVersion: cur.version });
        if (data.requiredRoles)
          for (const p of cur.participants)
            await tx.reviewParticipant.update({
              where: { id: p.id },
              data: { required: data.requiredRoles.includes(p.roleKey) },
            });
        await audit(tx, pid, {
          action: 'REVIEW_UPDATE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          field: Object.keys(data).join(','),
          reason: dueReason,
          oldValue: data.dueAt !== undefined ? (c.dueAt ? c.dueAt.toISOString() : null) : undefined,
          newValue: JSON.stringify(data).slice(0, 2000),
          message: `Kampanya güncellendi: ${campaignCode(c)}.`,
        });
        if (dueReason)
          await notify(tx, {
            projectId: pid,
            type: 'campaign_due_changed',
            recipients: cur.participants.filter((p) => !p.verdict && !p.waived && !p.removedAt).map((p) => p.userId),
            actorId: actorOf(req),
            actorName: await authorNameOf(req),
            clearanceLevel: c.clearanceLevel,
            title: `${campaignCode(c)} son tarihi değişti: ${c.title}`.slice(0, 300),
            body: dueReason,
            mailLine: data.dueAt
              ? `${campaignCode(c)} gözden geçirmesinin son tarihi ${data.dueAt.toISOString().slice(0, 10)} olarak değişti.`
              : `${campaignCode(c)} gözden geçirmesinin son tarihi kaldırıldı.`,
            target: campaignTarget(pid, c, { dueAt: data.dueAt ? data.dueAt.toISOString() : null }),
          });
      });
      res.json(await campaignDetail(req, pid, c.id));
    }),
  );

  // --- Katilimcilar ---------------------------------------------------------
  r.post(
    `${base}/:id/reviewers`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ['draft', 'open', 'in_disposition']);
      if (c.participants.length >= MAX_PARTICIPANTS) throw bad('Katılımcı sınırı aşıldı.', 400, 'TOO_MANY_REVIEWERS');
      const x = await resolveParticipant(prisma, pid, req.body || {}, c.requiredRoles);
      const prior = c.participants.find((p) => p.userId === x.userId);
      if (prior && !prior.removedAt) throw bad('Kullanıcı zaten katılımcı.', 409, 'DUPLICATE_REVIEWER');
      await projectTx(pid, async (tx) => {
        // Asama 6: cikarilmis katilimci yeniden eklenirse geri alinir (bulgulari zaten korunur).
        if (prior)
          await tx.reviewParticipant.update({
            where: { id: prior.id },
            data: { removedAt: null, removedBy: null, removeReason: null, roleKey: x.roleKey, required: x.required },
          });
        else
          await tx.reviewParticipant.create({
            data: {
              projectId: pid,
              campaignId: c.id,
              userId: x.userId,
              userName: x.userName,
              roleKey: x.roleKey,
              required: x.required,
            },
          });
        await audit(tx, pid, {
          action: 'REVIEW_REVIEWER_ADD',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          newValue: JSON.stringify({ userId: x.userId, roleKey: x.roleKey, required: x.required }),
          message: `Gözden geçiren eklendi (${campaignCode(c)}): ${x.userName} (${x.roleKey}).`,
        });
        if (ACTIVE_CAMPAIGN.includes(c.status))
          await notify(tx, {
            projectId: pid,
            type: 'campaign_opened',
            recipients: [x.userId],
            actorId: actorOf(req),
            actorName: await authorNameOf(req),
            clearanceLevel: c.clearanceLevel,
            title: `Gözden geçirmeye davet: ${campaignCode(c)} ${c.title}`.slice(0, 300),
            body: c.purpose.slice(0, 500),
            mailLine: `${campaignCode(c)} gözden geçirmesine davet edildiniz.`,
            target: campaignTarget(pid, c, { dueAt: c.dueAt ? c.dueAt.toISOString() : null }),
          });
      });
      res.status(201).json(await campaignDetail(req, pid, c.id));
    }),
  );

  r.delete(
    `${base}/:id/reviewers/:userId`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(
        c,
        ['draft'],
        'Açık kampanyada katılımcıyı çıkarmak için gerekçe ile POST .../reviewers/:userId/remove veya muafiyet (waive) işlemini kullanın.',
      );
      const p = c.participants.find((x) => x.userId === req.params.userId);
      if (!p) throw bad('Katılımcı bulunamadı.', 404, 'REVIEWER_NOT_FOUND');
      await projectTx(pid, async (tx) => {
        await tx.reviewParticipant.delete({ where: { id: p.id } });
        await audit(tx, pid, {
          action: 'REVIEW_REVIEWER_REMOVE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          oldValue: JSON.stringify({ userId: p.userId, roleKey: p.roleKey }),
          message: `Gözden geçiren çıkarıldı (${campaignCode(c)}): ${p.userName}.`,
        });
      });
      res.json(await campaignDetail(req, pid, c.id));
    }),
  );

  // Asama 6 kalanlari (sozlesme 07 ek): ACIK kampanyadan gozden geciren cikarma.
  // Moderator ya da proje lideri; gerekce zorunlu. Bulgulari ve (varsa) karari
  // kayitta KORUNUR; katilimci 'removed' isaretlenir, kapanis engellerinde
  // (MISSING_VERDICT) sayilmaz, yeni bulgu / karar veremez. Denetim + bildirim.
  r.post(
    `${base}/:id/reviewers/:userId/remove`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      if (!isProjectLead(req)) await assertModerator(req, c);
      assertStatus(c, ACTIVE_CAMPAIGN, 'Yalnızca açık kampanyada gözden geçiren çıkarılır (taslakta DELETE).');
      const p = c.participants.find((x) => x.userId === req.params.userId);
      if (!p) throw bad('Katılımcı bulunamadı.', 404, 'REVIEWER_NOT_FOUND');
      if (p.removedAt) throw bad('Katılımcı zaten çıkarılmış.', 409, 'REVIEWER_REMOVED');
      const reason = reasonOf(req, 'Çıkarma gerekçesi');
      const findings = await prisma.reviewFinding.count({ where: { campaignId: c.id, authorId: p.userId } });
      await projectTx(pid, async (tx) => {
        await tx.reviewParticipant.update({
          where: { id: p.id },
          data: { removedAt: new Date(), removedBy: actorOf(req), removeReason: reason },
        });
        await audit(tx, pid, {
          action: 'REVIEW_REVIEWER_REMOVE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          reason,
          oldValue: JSON.stringify({
            userId: p.userId,
            roleKey: p.roleKey,
            required: p.required,
            verdict: p.verdict,
            findings,
          }),
          message: `Gözden geçiren açık kampanyadan çıkarıldı (${campaignCode(c)}): ${p.userName} (${p.roleKey}); ${findings} bulgusu korundu.`,
        });
        await notify(tx, {
          projectId: pid,
          type: 'review_reviewer_removed',
          recipients: [p.userId],
          actorId: actorOf(req),
          actorName: await authorNameOf(req),
          clearanceLevel: c.clearanceLevel,
          title: `Gözden geçirmeden çıkarıldınız: ${campaignCode(c)} ${c.title}`.slice(0, 300),
          body: reason.slice(0, 500),
          mailLine: `${campaignCode(c)} gözden geçirmesinden çıkarıldınız.`,
          target: campaignTarget(pid, c, {}),
        });
      });
      const detail = await campaignDetail(req, pid, c.id);
      const active = c.participants.filter((x) => x.id !== p.id && !x.removedAt && x.required);
      res.json({
        ...detail,
        removed: { userId: p.userId, findingsKept: findings, verdictKept: p.verdict ?? null },
        uncoveredRoles: c.requiredRoles.filter((role) => !active.some((x) => x.roleKey === role)),
      });
    }),
  );

  r.post(
    `${base}/:id/reviewers/:userId/waive`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const p = c.participants.find((x) => x.userId === req.params.userId);
      if (!p) throw bad('Katılımcı bulunamadı.', 404, 'REVIEWER_NOT_FOUND');
      if (p.removedAt) throw bad('Katılımcı kampanyadan çıkarılmış.', 409, 'REVIEWER_REMOVED');
      if (p.verdict) throw bad('Karar vermiş katılımcı muaf tutulamaz.', 409, 'VERDICT_ALREADY_GIVEN');
      if (p.waived) throw bad('Katılımcı zaten muaf.', 409, 'ALREADY_WAIVED');
      const reason = reasonOf(req, 'Muafiyet gerekçesi');
      await projectTx(pid, async (tx) => {
        await tx.reviewParticipant.update({
          where: { id: p.id },
          data: { waived: true, waivedBy: actorOf(req), waivedAt: new Date(), waiveReason: reason },
        });
        await audit(tx, pid, {
          action: 'REVIEW_WAIVE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          reason,
          oldValue: JSON.stringify({ userId: p.userId, roleKey: p.roleKey }),
          message: `Gözden geçiren muaf tutuldu (${campaignCode(c)}): ${p.userName} (${p.roleKey}).`,
        });
      });
      res.json(await campaignDetail(req, pid, c.id));
    }),
  );

  r.post(
    `${base}/:id/moderator`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      if (!isProjectLead(req))
        throw bad('Moderatörü yalnızca Proje Yürütücüsü değiştirebilir.', 403, 'PROJECT_LEAD_REQUIRED');
      assertStatus(c, ['draft', 'open', 'in_disposition']);
      const userId = req.body?.userId;
      const reason = reasonOf(req, 'Moderatör değişikliği gerekçesi');
      const m = (await projectMembers(prisma, pid, [String(userId || '')])).get(String(userId || ''));
      if (!m) throw bad('Yeni moderatör projenin aktif üyesi olmalı.', 400, 'INVALID_MODERATOR');
      if (!permits(m.permissions, 'manage_reviews'))
        throw bad('Yeni moderatörün manage_reviews izni yok.', 400, 'INVALID_MODERATOR');
      await projectTx(pid, async (tx) => {
        await tx.reviewCampaign.update({
          where: { id: c.id },
          data: { moderatorId: m.userId, version: { increment: 1 } },
        });
        await audit(tx, pid, {
          action: 'REVIEW_MODERATOR_CHANGE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          reason,
          oldValue: c.moderatorId,
          newValue: m.userId,
          message: `Moderatör değişti (${campaignCode(c)}): ${m.name}.`,
        });
      });
      res.json(await campaignDetail(req, pid, c.id));
    }),
  );

  // --- Durum gecisleri --------------------------------------------------------
  r.post(
    `${base}/:id/open`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ['draft']);
      if (!c.participants.length) throw bad('En az bir gözden geçiren gerekli.', 400, 'NO_REVIEWERS');
      const uncovered = c.requiredRoles.filter((role) => !c.participants.some((p) => p.roleKey === role && p.required));
      if (uncovered.length)
        throw bad('Her zorunlu role bir gözden geçiren atanmalıdır.', 400, 'REQUIRED_ROLE_UNASSIGNED', {
          roles: uncovered,
        });
      const scoped = await resolveScope(req, pid, c);
      const members = await projectMembers(
        prisma,
        pid,
        c.participants.map((p) => p.userId),
      );
      const warnings = [];
      for (const p of c.participants) {
        const m = members.get(p.userId);
        const hidden = scoped.filter((s) => !memberCanSee(m, s.item)).length;
        if (hidden)
          warnings.push({ code: 'REVIEWER_CANNOT_SEE_ITEMS', userId: p.userId, name: p.userName, hiddenItems: hidden });
      }
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        const cur = await tx.reviewCampaign.findFirst({ where: { id: c.id } });
        if (cur.status !== 'draft')
          throw bad('Kampanya zaten açılmış.', 409, 'INVALID_CAMPAIGN_STATE', { status: cur.status });
        for (let i = 0; i < scoped.length; i += 500) {
          await tx.reviewItem.createMany({
            data: scoped.slice(i, i + 500).map(({ item, sortIndex, sectionNumber }) => ({
              projectId: pid,
              campaignId: c.id,
              entityType: item.entityType,
              entityId: item.entityId,
              label: `${item.code}${item.title ? ` — ${item.title}` : ''}`.slice(0, 300),
              component: item.component,
              sortIndex,
              sectionNumber,
              versionAtStart: item.version ?? 1,
              contentAtStart: itemSnapshot(item),
              clearanceLevel: item.clearanceLevel ?? 1,
            })),
          });
        }
        await tx.reviewCampaign.update({
          where: { id: c.id },
          data: { status: 'open', openedAt: new Date(), openedBy: actor, version: { increment: 1 } },
        });
        await audit(tx, pid, {
          action: 'REVIEW_OPEN',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor,
          newValue: JSON.stringify({ items: scoped.length, reviewers: c.participants.length }),
          message: `Gözden geçirme açıldı: ${campaignCode(c)} (${scoped.length} öğe, ${c.participants.length} gözden geçiren).`,
        });
        await notify(tx, {
          projectId: pid,
          type: 'campaign_opened',
          recipients: c.participants.map((p) => p.userId),
          actorId: actor,
          actorName,
          clearanceLevel: c.clearanceLevel,
          title: `Gözden geçirmeye davet: ${campaignCode(c)} ${c.title}`.slice(0, 300),
          body: c.purpose.slice(0, 500),
          mailLine: `${campaignCode(c)} gözden geçirmesine davet edildiniz${c.dueAt ? ` (son tarih ${c.dueAt.toISOString().slice(0, 10)})` : ''}.`,
          target: campaignTarget(pid, c, { dueAt: c.dueAt ? c.dueAt.toISOString() : null }),
        });
      });
      res.json({ ...(await campaignDetail(req, pid, c.id)), warnings });
    }),
  );

  r.post(
    `${base}/:id/start-disposition`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ['open']);
      await projectTx(pid, async (tx) => {
        await tx.reviewCampaign.update({
          where: { id: c.id },
          data: { status: 'in_disposition', dispositionAt: new Date(), version: { increment: 1 } },
        });
        await audit(tx, pid, {
          action: 'REVIEW_DISPOSITION_START',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          message: `Gözden geçirme karara bağlama aşamasında: ${campaignCode(c)} (yeni bulgu açılmaz).`,
        });
      });
      res.json(await campaignDetail(req, pid, c.id));
    }),
  );

  r.post(
    `${base}/:id/cancel`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ['draft', 'open', 'in_disposition']);
      const reason = reasonOf(req, 'İptal gerekçesi');
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        await tx.reviewCampaign.update({
          where: { id: c.id },
          data: {
            status: 'cancelled',
            cancelledAt: new Date(),
            cancelledBy: actor,
            cancelReason: reason,
            version: { increment: 1 },
          },
        });
        await audit(tx, pid, {
          action: 'REVIEW_CANCEL',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor,
          reason,
          message: `Gözden geçirme iptal edildi: ${campaignCode(c)}.`,
        });
        if (c.status !== 'draft')
          await notify(tx, {
            projectId: pid,
            type: 'campaign_cancelled',
            recipients: c.participants.map((p) => p.userId),
            actorId: actor,
            actorName,
            clearanceLevel: c.clearanceLevel,
            title: `${campaignCode(c)} iptal edildi: ${c.title}`.slice(0, 300),
            body: reason,
            mailLine: `${campaignCode(c)} gözden geçirmesi iptal edildi (${actorName}).`,
            target: campaignTarget(pid, c),
          });
      });
      res.json(await campaignDetail(req, pid, c.id));
    }),
  );

  r.post(
    `${base}/:id/close`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      const reader = await userPermissions(prisma, req);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const blockers = await closeBlockers(prisma, c.id, reader);
      if (blockers.length)
        throw bad(
          'Açık engelleyici veya önemli bulgular ya da eksik kararlar nedeniyle kampanya kapatılamıyor.',
          409,
          'CLOSE_BLOCKED',
          {
            blockers,
          },
        );
      const policy = await getApprovalPolicy(prisma, pid);
      let closeSigned = false;
      if (policy.requireSignature) {
        await verifySignature(prisma, {
          userId: actorOf(req),
          password: req.body?.password,
          pid,
          getDirectory: signatureDirectory,
        });
        closeSigned = true;
      }
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const record = await projectTx(pid, async (tx) => {
        const cur = await loadCampaign(pid, c.id, tx);
        assertStatus(cur, ACTIVE_CAMPAIGN);
        if ((await closeBlockers(tx, c.id, reader)).length)
          throw bad('Kampanya kapatılamaz.', 409, 'CLOSE_BLOCKED', { blockers: await closeBlockers(tx, c.id, reader) });
        const content = await buildRecordContent(tx, pid, cur, { closing: true, closedBy: actor, closeSigned });
        const signed =
          policy.requireSignature && closeSigned && cur.participants.filter((p) => p.verdict).every((p) => p.signedAt);
        const [{ level }] = await tx.$queryRaw`
          SELECT GREATEST(${cur.clearanceLevel}::int,
            COALESCE((SELECT MAX("clearanceLevel") FROM "ReviewItem" WHERE "campaignId" = ${c.id}), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "ReviewFinding" WHERE "campaignId" = ${c.id}), 1))::int AS level`;
        for (const it of content.items) {
          await tx.reviewItem.updateMany({
            where: { campaignId: c.id, entityType: it.entityType, entityId: it.entityId },
            data: { versionAtClose: it.versionAtClose },
          });
        }
        const rec = await tx.reviewRecord.create({
          data: {
            projectId: pid,
            campaignId: c.id,
            content,
            contentHash: recordHash(content),
            entityIds: content.items.filter((i) => i.inScope).map((i) => i.entityId),
            signed,
            createdBy: actor,
            clearanceLevel: level,
          },
        });
        await tx.reviewCampaign.update({
          where: { id: c.id },
          data: {
            status: 'closed',
            closedAt: new Date(content.campaign.closedAt),
            closedBy: actor,
            closeSignedAt: closeSigned ? new Date() : null,
            version: { increment: 1 },
          },
        });
        // Adim 10: yasam dongusunun `review_closed` otomatik gecisleri (kural yoksa sorgu yok).
        await applyAutomationsTx(
          tx,
          pid,
          'review_closed',
          content.items
            .filter((i) => i.inScope !== false)
            .map((i) => ({ entityType: i.entityType, entityId: i.entityId, version: i.versionAtClose })),
          { actor, actorName, reason: `Gözden geçirme kapandı: ${campaignCode(c)}.` },
        );
        await audit(tx, pid, {
          action: 'REVIEW_CLOSE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor,
          newValue: JSON.stringify({ recordId: rec.id, contentHash: rec.contentHash, signed }),
          message: `Gözden geçirme kapandı: ${campaignCode(c)}. Kayıt özeti ${rec.contentHash.slice(0, 16)}…${closeSigned ? ' (elektronik imzalı)' : ''}.`,
        });
        await notify(tx, {
          projectId: pid,
          type: 'campaign_closed',
          recipients: cur.participants.map((p) => p.userId),
          actorId: actor,
          actorName,
          clearanceLevel: cur.clearanceLevel,
          title: `${campaignCode(c)} kapandı: ${c.title}`.slice(0, 300),
          body: '',
          mailLine: `${campaignCode(c)} gözden geçirmesi kapandı.`,
          target: campaignTarget(pid, c),
        });
        return rec;
      });
      res.json({ ...(await campaignDetail(req, pid, c.id)), record: recordView(record) });
    }),
  );

  // --- Ogeler -----------------------------------------------------------------
  r.get(
    `${base}/:id/items`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const c = await loadCampaign(pid, req.params.id);
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 200, 1), 500);
      const offset = Math.min(Math.max(Number.parseInt(req.query.offset, 10) || 0, 0), 2 ** 31 - 1);
      const rows = await prisma.reviewItem.findMany({
        where: { campaignId: c.id },
        orderBy: [{ sortIndex: 'asc' }, { id: 'asc' }],
        skip: offset,
        take: limit + 1,
      });
      const more = rows.length > limit;
      if (more) rows.length = limit;
      const perms = await userPermissions(prisma, req);
      const readable = rows.filter((i) => permits(perms, 'read', i.component ?? null));
      const ids = readable.map((i) => i.id);
      const [versions, marks, fCounts, mineMarks] = await Promise.all([
        currentVersions(prisma, readable),
        prisma.reviewItemMark.groupBy({ by: ['itemId'], where: { itemId: { in: ids } }, _count: { _all: true } }),
        prisma.reviewFinding.groupBy({
          by: ['itemId', 'status'],
          where: { itemId: { in: ids } },
          _count: { _all: true },
        }),
        prisma.reviewItemMark.findMany({ where: { itemId: { in: ids }, userId: actorOf(req) } }),
      ]);
      const markCount = new Map(marks.map((m) => [m.itemId, m._count._all]));
      const mine = new Map(mineMarks.map((m) => [m.itemId, m]));
      res.json({
        data: readable.map((i) => {
          const cur = versions.get(`${i.entityType}:${i.entityId}`) ?? null;
          const fc = fCounts.filter((g) => g.itemId === i.id);
          const m = mine.get(i.id);
          return {
            id: i.id,
            entityType: i.entityType,
            entityId: i.entityId,
            label: i.label,
            sectionNumber: i.sectionNumber,
            sortIndex: i.sortIndex,
            versionAtStart: i.versionAtStart,
            currentVersion: cur,
            versionAtClose: i.versionAtClose,
            changedSinceStart: cur !== i.versionAtStart,
            deleted: cur === null,
            removed: Boolean(i.removedAt),
            addedAt: i.addedAt,
            removedAt: i.removedAt,
            addedReason: lastScopeReason(i, 'add'),
            removedReason: lastScopeReason(i, 'remove'),
            reviewedByMe: Boolean(m && m.versionReviewed === cur && !i.removedAt),
            myMarkStale: Boolean(m && m.versionReviewed !== cur && !i.removedAt),
            reviewedCount: markCount.get(i.id) || 0,
            findings: {
              total: fc.reduce((s, g) => s + g._count._all, 0),
              open: fc.filter((g) => !FINDING_DONE.includes(g.status)).reduce((s, g) => s + g._count._all, 0),
            },
            clearanceLevel: i.clearanceLevel,
          };
        }),
        nextOffset: more ? offset + limit : null,
      });
    }),
  );

  r.get(
    `${base}/:id/items/:itemId/diff`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      const ri = await prisma.reviewItem.findFirst({ where: { id: String(req.params.itemId), campaignId: c.id } });
      if (!ri) throw bad('Kampanya öğesi bulunamadı.', 404, 'ITEM_NOT_IN_SCOPE');
      const item = await loadItem(prisma, pid, ri.entityType, ri.entityId);
      await assertItemReadable(req, item);
      const fields = itemDiffFields(ri.contentAtStart || {}, itemSnapshot(item));
      res.json({
        itemId: ri.id,
        entityType: ri.entityType,
        entityId: ri.entityId,
        versionAtStart: ri.versionAtStart,
        currentVersion: item.version,
        changed: fields.length > 0,
        fields,
      });
    }),
  );

  const mark = async (req, c, itemIds, reviewed) => {
    const pid = req.params.pid;
    await assertParticipant(req, c);
    assertStatus(c, ACTIVE_CAMPAIGN);
    const rows = await prisma.reviewItem.findMany({ where: { campaignId: c.id, id: { in: itemIds } } });
    if (rows.length !== new Set(itemIds).size) throw bad('Kampanya öğesi bulunamadı.', 404, 'ITEM_NOT_IN_SCOPE');
    if (rows.some((i) => i.removedAt)) throw bad('Öğe kampanya kapsamından çıkarılmış.', 400, 'ITEM_NOT_IN_SCOPE');
    const versions = await currentVersions(prisma, rows);
    const userId = actorOf(req);
    await projectTx(pid, async (tx) => {
      for (const i of rows) {
        if (!reviewed) {
          await tx.reviewItemMark.deleteMany({ where: { itemId: i.id, userId } });
          continue;
        }
        const v = versions.get(`${i.entityType}:${i.entityId}`) ?? i.versionAtStart;
        await tx.reviewItemMark.upsert({
          where: { itemId_userId: { itemId: i.id, userId } },
          create: { campaignId: c.id, itemId: i.id, userId, versionReviewed: v },
          update: { versionReviewed: v, reviewedAt: new Date() },
        });
      }
    });
    return rows.length;
  };
  r.put(
    `${base}/:id/items/:itemId/mark`,
    wrap(async (req, res) => {
      const c = await loadCampaign(req.params.pid, req.params.id);
      const reviewed = req.body?.reviewed !== false;
      await mark(req, c, [String(req.params.itemId)], reviewed);
      res.json({ ok: true, reviewed });
    }),
  );
  r.post(
    `${base}/:id/items/mark`,
    wrap(async (req, res) => {
      const c = await loadCampaign(req.params.pid, req.params.id);
      const ids = req.body?.itemIds;
      if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every((x) => typeof x === 'string'))
        throw bad('itemIds 1-1000 kimlik dizisi olmalı.', 400, 'INVALID_FIELD');
      const n = await mark(req, c, ids, req.body?.reviewed !== false);
      res.json({ ok: true, updated: n });
    }),
  );

  // --- Karar (verdict) --------------------------------------------------------
  r.put(
    `${base}/:id/verdict`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      const p = await assertParticipant(req, c);
      assertStatus(c, ACTIVE_CAMPAIGN);
      if (p.waived) throw bad('Muaf tutulan katılımcı karar veremez.', 409, 'ALREADY_WAIVED');
      const b = req.body || {};
      if (!VERDICTS.includes(b.verdict)) throw bad(`verdict ${VERDICTS.join(' | ')} olmalı.`, 400, 'INVALID_VERDICT');
      const comment = text(b.comment, 'comment', 5000) ?? null;
      if (b.verdict === 'not_acceptable' && !comment)
        throw bad('“Uygun değil” kararı için açıklama zorunludur.', 400, 'REASON_REQUIRED');
      const policy = await getApprovalPolicy(prisma, pid);
      let sig = { signedAt: null, signatureMeaning: null };
      if (policy.requireSignature) {
        await verifySignature(prisma, {
          userId: actorOf(req),
          password: b.password,
          pid,
          getDirectory: signatureDirectory,
        });
        sig = { signedAt: new Date(), signatureMeaning: `verdict:${b.verdict}` };
      }
      await projectTx(pid, async (tx) => {
        await tx.reviewParticipant.update({
          where: { id: p.id },
          data: { verdict: b.verdict, verdictComment: comment, verdictAt: new Date(), ...sig },
        });
        await audit(tx, pid, {
          action: 'REVIEW_VERDICT',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          field: 'verdict',
          oldValue: p.verdict,
          newValue: b.verdict,
          message: `Gözden geçiren kararı (${campaignCode(c)}, ${p.roleKey}): ${p.userName} -> ${b.verdict}${sig.signedAt ? ' (elektronik imzalı)' : ''}.`,
        });
      });
      res.json(await campaignDetail(req, pid, c.id));
    }),
  );

  // --- Bulgular ---------------------------------------------------------------
  r.get(
    `${base}/:id/findings`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const c = await loadCampaign(pid, req.params.id);
      const q = req.query || {};
      const where = { campaignId: c.id };
      if (typeof q.status === 'string' && q.status) {
        const list = q.status.split(',').filter((s) => FINDING_STATUSES.includes(s));
        if (list.length) where.status = { in: list };
      }
      if (typeof q.severity === 'string' && SEVERITIES.includes(q.severity)) where.severity = q.severity;
      if (typeof q.itemId === 'string') where.itemId = q.itemId;
      if (typeof q.authorId === 'string') where.authorId = q.authorId;
      if (typeof q.entityId === 'string') where.entityId = q.entityId;
      const limit = Math.min(Math.max(Number(q.limit) || 200, 1), 500);
      const offset = Math.max(Number(q.offset) || 0, 0);
      const rows = await prisma.reviewFinding.findMany({
        where,
        orderBy: { seq: 'asc' },
        skip: offset,
        take: limit + 1,
      });
      const more = rows.length > limit;
      if (more) rows.length = limit;
      const items = await loadReadableItems(req, pid, rows);
      const props = await prisma.changeProposal.findMany({ where: { findingId: { in: rows.map((f) => f.id) } } });
      const propOf = new Map(props.map((p) => [p.findingId, p]));
      const editRows = rows.length
        ? await prisma.reviewFindingEvent.groupBy({
            by: ['findingId'],
            where: { findingId: { in: rows.map((f) => f.id) }, action: 'edit' },
            _count: { _all: true },
          })
        : [];
      const editsOf = new Map(editRows.map((g) => [g.findingId, g._count._all]));
      const threadRows = rows.some((f) => f.threadId)
        ? await prisma.commentThread.findMany({
            where: { projectId: pid, id: { in: rows.map((f) => f.threadId).filter(Boolean) } },
            select: { id: true, status: true },
          })
        : [];
      const threadOf = new Map(threadRows.map((x) => [x.id, x]));
      res.json({
        data: rows
          .filter((f) => items.has(`${f.entityType}:${f.entityId}`))
          .map((f) =>
            findingView(f, {
              item: items.get(`${f.entityType}:${f.entityId}`),
              proposal: propOf.get(f.id) || null,
              thread: f.threadId ? threadOf.get(f.threadId) || null : null,
              edits: editsOf.get(f.id) || 0,
            }),
          ),
        nextOffset: more ? offset + limit : null,
      });
    }),
  );

  r.post(
    `${base}/:id/findings`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      const participant = await assertParticipant(req, c);
      assertStatus(c, ['open'], 'Bulgu yalnızca kampanya açıkken (open) açılır.');
      if (participant.waived) throw bad('Muaf tutulan katılımcı bulgu açamaz.', 409, 'ALREADY_WAIVED');
      const b = req.body || {};
      if (!FINDING_TYPES.includes(b.type))
        throw bad(`type ${FINDING_TYPES.join(' | ')} olmalı.`, 400, 'INVALID_FINDING_TYPE');
      if (!SEVERITIES.includes(b.severity))
        throw bad(`severity ${SEVERITIES.join(' | ')} olmalı.`, 400, 'INVALID_SEVERITY');
      const body = text(b.text, 'text', 10000, { required: true });
      const ri = await prisma.reviewItem.findFirst({
        where: b.itemId
          ? { id: String(b.itemId), campaignId: c.id }
          : { campaignId: c.id, entityType: String(b.entityType || ''), entityId: String(b.entityId || '') },
      });
      if (!ri || ri.removedAt) throw bad('Öğe bu kampanyanın kapsamında değil.', 400, 'ITEM_NOT_IN_SCOPE');
      const item0 = await loadItem(prisma, pid, ri.entityType, ri.entityId);
      await assertItemReadable(req, item0);
      const anchor = anchorOf(b, item0);
      const threadId = await validateThreadLink(req, pid, ri, b.threadId ?? null);
      if (b.type === 'change_proposal' && (!b.proposal || typeof b.proposal !== 'object'))
        throw bad(
          'change_proposal türünde bulgu için proposal { field, proposedValue, rationale? } bilgisi zorunludur.',
          400,
          'PROPOSAL_REQUIRED',
        );
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const f = await projectTx(pid, async (tx) => {
        const item = await loadItem(tx, pid, ri.entityType, ri.entityId);
        const seq = await nextSeq(tx, pid, 'review:finding');
        let row = await tx.reviewFinding.create({
          data: {
            projectId: pid,
            campaignId: c.id,
            itemId: ri.id,
            seq,
            entityType: ri.entityType,
            entityId: ri.entityId,
            type: b.type,
            severity: b.severity,
            text: body,
            ...anchor,
            authorId: actor,
            authorName: actorName,
            authorRoleKey: participant.roleKey,
            threadId,
            clearanceLevel: item.clearanceLevel ?? 1,
          },
        });
        if (b.type === 'change_proposal') {
          const p = await createProposalTx(tx, req, pid, item, {
            field: b.proposal.field,
            proposedValue: b.proposal.proposedValue,
            rationale: b.proposal.rationale ?? body,
            baseVersion: b.proposal.baseVersion,
            campaignId: c.id,
            findingId: row.id,
          });
          row = await tx.reviewFinding.update({ where: { id: row.id }, data: { proposalId: p.id } });
        }
        await findingEvent(tx, row, 'raise', actor, actorName, { toStatus: 'open', text: body.slice(0, 1000) });
        await audit(tx, pid, {
          action: 'FINDING_CREATE',
          entityType: 'review-finding',
          entityId: row.id,
          textId: item.code,
          actor,
          newValue: JSON.stringify({ campaign: campaignCode(c), type: b.type, severity: b.severity }),
          message: `Bulgu ${findingCode(row)} açıldı (${campaignCode(c)}, ${item.code}, ${b.type}/${b.severity}) — ${actorName}.`,
        });
        const owners = await itemOwners(tx, pid, item);
        const recipients = [...new Set([...owners, c.moderatorId])];
        await notify(tx, {
          projectId: pid,
          type: 'finding_raised',
          recipients,
          actorId: actor,
          actorName,
          item,
          title: `${item.code} için ${SEVERITY_TR[b.severity]} bulgu (${findingCode(row)})`,
          body: body.slice(0, 300),
          mailLine: `${item.code} için ${findingCode(row)} bulgusu açıldı (${campaignCode(c)}, ${actorName}).`,
          target: campaignTarget(pid, c, { findingId: row.id, entityType: ri.entityType, entityId: ri.entityId }),
          groupKey: `finding:${c.id}:${ri.entityType}:${ri.entityId}`,
        });
        return row;
      });
      res.status(201).json(await findingDetail(req, pid, c, f.id));
    }),
  );

  r.get(
    `${base}/:id/findings/:fid`,
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const c = await loadCampaign(req.params.pid, req.params.id);
      res.json(await findingDetail(req, req.params.pid, c, req.params.fid));
    }),
  );

  const loadFinding = async (req, c) => {
    const f = await prisma.reviewFinding.findFirst({ where: { id: String(req.params.fid), campaignId: c.id } });
    if (!f) throw bad('Bulgu bulunamadı.', 404, 'FINDING_NOT_FOUND');
    const item = await loadItem(prisma, req.params.pid, f.entityType, f.entityId);
    await assertItemReadable(req, item);
    return { f, item };
  };

  r.patch(
    `${base}/:id/findings/:fid`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const { f, item } = await loadFinding(req, c);
      if (f.authorId !== actorOf(req)) throw bad('Bulguyu yalnızca yazarı düzenler.', 403, 'PERMISSION_DENIED');
      // Tur 2 (A2-8): kampanyadan cikarilan / review izni kalmayan yazar bulguyu duzenleyemez (geri cekebilir).
      await assertParticipant(req, c);
      if (!['open', 'reopened'].includes(f.status))
        throw bad('Karara bağlanmış bulgu düzenlenemez.', 409, 'INVALID_FINDING_STATE', { status: f.status });
      const b = req.body || {};
      const data = {};
      if (b.type !== undefined && b.type !== f.type) {
        // Yalniz yorum <-> soru; degisiklik onerisi bir ChangeProposal'a baglidir.
        if (!FINDING_TYPES.includes(b.type) || b.type === 'change_proposal' || f.type === 'change_proposal')
          throw bad('Bulgu türü yalnızca yorum ile soru arasında değiştirilebilir.', 400, 'INVALID_FINDING_TYPE');
        data.type = b.type;
      }
      if (b.text !== undefined) data.text = text(b.text, 'text', 10000, { required: true });
      if (b.severity !== undefined) {
        if (!SEVERITIES.includes(b.severity)) throw bad('severity geçersiz.', 400, 'INVALID_SEVERITY');
        data.severity = b.severity;
      }
      if (b.anchor !== undefined)
        Object.assign(
          data,
          b.anchor === null
            ? { anchorField: null, anchorStart: null, anchorEnd: null, anchorQuote: null, anchorVersion: null }
            : anchorOf(b, item),
        );
      if (b.threadId !== undefined) data.threadId = await validateThreadLink(req, pid, f, b.threadId);
      // Gercek degisiklik yoksa sessizce ayni kayit (olay/denetim satiri yazilmaz).
      const changes = {};
      for (const k of Object.keys(data)) {
        const before = f[k] ?? null;
        const after = data[k] ?? null;
        if (before !== after) changes[k] = { from: before, to: after };
      }
      if (!Object.keys(changes).length) return res.json(await findingDetail(req, pid, c, f.id));
      for (const k of Object.keys(data)) if (!changes[k]) delete data[k];
      const raised = data.severity === 'blocking' && f.severity !== 'blocking';
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        await tx.reviewFinding.update({ where: { id: f.id }, data });
        await findingEvent(tx, f, 'edit', actor, actorName, {
          text: JSON.stringify({ changes }).slice(0, 8000),
        });
        await audit(tx, pid, {
          action: 'FINDING_UPDATE',
          entityType: 'review-finding',
          entityId: f.id,
          textId: item.code,
          actor,
          field: Object.keys(changes).join(','),
          oldValue: JSON.stringify(Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.from]))).slice(
            0,
            2000,
          ),
          newValue: JSON.stringify(Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.to]))).slice(
            0,
            2000,
          ),
          message: `Bulgu ${findingCode(f)} düzeltildi${raised ? ' (önem: engelleyici)' : ''}.`,
        });
        if (raised) {
          const owners = await itemOwners(tx, pid, item);
          await notify(tx, {
            projectId: pid,
            type: 'finding_escalated',
            recipients: [...new Set([...owners, c.moderatorId])],
            actorId: actor,
            actorName,
            item,
            title: `${findingCode(f)} engelleyici oldu (${item.code})`,
            body: (data.text ?? f.text).slice(0, 300),
            mailLine: `${findingCode(f)} bulgusunun önemi "engelleyici" olarak yükseltildi (${item.code}, ${actorName}).`,
            target: campaignTarget(pid, c, { findingId: f.id, entityType: f.entityType, entityId: f.entityId }),
          });
        }
      });
      res.json(await findingDetail(req, pid, c, f.id));
    }),
  );

  /** Bulgu <-> tartisma zinciri baglantisi (yazar ya da moderator). threadId null = baglantiyi kaldir. */
  r.put(
    `${base}/:id/findings/:fid/thread`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      const { f, item } = await loadFinding(req, c);
      if (f.authorId !== actorOf(req) && !isModerator(req, c))
        throw bad('Bağlantıyı yalnızca bulgunun yazarı ya da moderatör kurar.', 403, 'PERMISSION_DENIED');
      // Tur 2 (A2-8): moderator olmayan yazar etkin katilimci (review izni) olmali.
      if (!isModerator(req, c)) await assertParticipant(req, c);
      const threadId = await validateThreadLink(req, pid, f, req.body?.threadId ?? null);
      if ((f.threadId ?? null) !== threadId) {
        const actor = actorOf(req);
        await projectTx(pid, async (tx) => {
          await tx.reviewFinding.update({ where: { id: f.id }, data: { threadId } });
          await audit(tx, pid, {
            action: 'FINDING_UPDATE',
            entityType: 'review-finding',
            entityId: f.id,
            textId: item.code,
            actor,
            field: 'threadId',
            oldValue: f.threadId,
            newValue: threadId,
            message: `Bulgu ${findingCode(f)} ${threadId ? 'tartışma zincirine bağlandı' : 'ile tartışma zinciri arasındaki bağlantı kaldırıldı'}.`,
          });
        });
      }
      res.json(await findingDetail(req, pid, c, f.id));
    }),
  );

  r.post(
    `${base}/:id/findings/:fid/withdraw`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const { f, item } = await loadFinding(req, c);
      if (f.authorId !== actorOf(req)) throw bad('Bulguyu yalnızca yazarı geri çeker.', 403, 'PERMISSION_DENIED');
      if (!['open', 'reopened'].includes(f.status))
        throw bad('Bulgu geri çekilemez (durum).', 409, 'INVALID_FINDING_STATE');
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 1000) : null;
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        await tx.reviewFinding.update({
          where: { id: f.id },
          data: { status: 'withdrawn', closedAt: new Date(), closedBy: actorOf(req) },
        });
        await findingEvent(tx, f, 'withdraw', actorOf(req), actorName, {
          fromStatus: f.status,
          toStatus: 'withdrawn',
          text: reason,
        });
        if (f.proposalId) {
          const p = await tx.changeProposal.findFirst({ where: { id: f.proposalId } });
          if (p?.status === 'open')
            await decideProposal(req, pid, p.id, 'withdraw', { reason }, { tx, fromFinding: true });
        }
        await audit(tx, pid, {
          action: 'FINDING_WITHDRAW',
          entityType: 'review-finding',
          entityId: f.id,
          textId: item.code,
          actor: actorOf(req),
          reason,
          message: `Bulgu ${findingCode(f)} geri çekildi.`,
        });
      });
      res.json(await findingDetail(req, pid, c, f.id));
    }),
  );

  r.post(
    `${base}/:id/findings/:fid/disposition`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const { f, item } = await loadFinding(req, c);
      const out = await applyDisposition(req, pid, c, f, item, req.body || {});
      res.json({ ...(await findingDetail(req, pid, c, f.id)), proposalApplied: out.applied });
    }),
  );

  r.post(
    `${base}/:id/findings/:fid/verify`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const { f, item } = await loadFinding(req, c);
      if (f.authorId !== actorOf(req))
        throw bad('Bulguyu yalnızca yazarı doğrulayabilir ve kapatabilir.', 403, 'PERMISSION_DENIED');
      if (f.status !== 'dispositioned')
        throw bad('Yalnızca karara bağlanmış bulgu kapatılır.', 409, 'INVALID_FINDING_STATE', { status: f.status });
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : null;
      const actorName = await authorNameOf(req);
      // Bagli tartisma zinciri: istek "resolveThread: true" derse ve cagiran cozebiliyorsa ayni
      // islemde cozulur; cozemiyorsa dogrulama yine yapilir (threadResolved: false).
      let threadResolved = false;
      await projectTx(pid, async (tx) => {
        // QDMS etkinleştirmesiyle yarışmamak için zinciri proje kilidi altında oku.
        let linked = null;
        if (req.body?.resolveThread === true && f.threadId) {
          try {
            linked = await loadThread(req, pid, f.threadId, tx);
          } catch (error) {
            if (![403, 404].includes(error.status)) throw error;
          }
        }
        await tx.reviewFinding.update({
          where: { id: f.id },
          data: { status: 'closed', closedAt: new Date(), closedBy: actorOf(req) },
        });
        await findingEvent(tx, f, 'verify', actorOf(req), actorName, {
          fromStatus: 'dispositioned',
          toStatus: 'closed',
          text: note,
        });
        if (
          linked &&
          linked.thread.status !== 'resolved' &&
          (await mayResolveThread(req, linked.thread, linked.item, tx))
        ) {
          await applyThreadStateTx(
            tx,
            req,
            pid,
            linked.thread,
            linked.item,
            'resolved',
            `${findingCode(f)} dogrulandi ve kapatildi.`,
          );
          threadResolved = true;
        }
        await audit(tx, pid, {
          action: 'FINDING_VERIFY',
          entityType: 'review-finding',
          entityId: f.id,
          textId: item.code,
          actor: actorOf(req),
          message: `Bulgu ${findingCode(f)} yazarı tarafından doğrulandı ve kapatıldı (${f.disposition}).`,
        });
      });
      res.json({ ...(await findingDetail(req, pid, c, f.id)), threadResolved });
    }),
  );

  r.post(
    `${base}/:id/findings/:fid/reopen`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const { f, item } = await loadFinding(req, c);
      if (f.authorId !== actorOf(req)) throw bad('İtirazı yalnızca bulgunun yazarı yapar.', 403, 'PERMISSION_DENIED');
      if (f.status !== 'dispositioned')
        throw bad('Yalnızca karara bağlanmış bulguya itiraz edilir.', 409, 'INVALID_FINDING_STATE', {
          status: f.status,
        });
      const reason = reasonOf(req, 'İtiraz gerekçesi');
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        await tx.reviewFinding.update({
          where: { id: f.id },
          data: { status: 'reopened', disposition: null, reopenCount: { increment: 1 } },
        });
        await findingEvent(tx, f, 'reopen', actorOf(req), actorName, {
          fromStatus: 'dispositioned',
          toStatus: 'reopened',
          disposition: f.disposition,
          text: reason,
        });
        // Reddedilmis oneri itirazla yeniden acilir (alan degismediyse); degistiyse gecersizlesir.
        if (f.proposalId) {
          const p = await tx.changeProposal.findFirst({ where: { id: f.proposalId } });
          if (p?.status === 'rejected') {
            const cur = await loadItem(tx, pid, p.entityType, p.entityId);
            const same = fieldValue(cur, p.field) === p.baseValue;
            await tx.changeProposal.update({
              where: { id: p.id },
              data: same
                ? { status: 'open', decidedBy: null, decidedByName: null, decidedAt: null, decisionReason: null }
                : { status: 'superseded', decisionReason: 'Itiraz aninda hedef alan degismisti.' },
            });
            await audit(tx, pid, {
              action: same ? 'PROPOSAL_REOPEN' : 'PROPOSAL_SUPERSEDED',
              entityType: 'change-proposal',
              entityId: p.id,
              textId: cur.code,
              actor: actorOf(req),
              reason,
              message: `Öneri ${proposalCode(p)} ${same ? 'itirazla yeniden açıldı' : 'geçersizleşti (alan değişmiş)'} (${findingCode(f)}).`,
            });
          }
        }
        await audit(tx, pid, {
          action: 'FINDING_REOPEN',
          entityType: 'review-finding',
          entityId: f.id,
          textId: item.code,
          actor: actorOf(req),
          reason,
          oldValue: f.disposition,
          message: `Bulguya itiraz edildi: ${findingCode(f)} (önceki karar ${f.disposition}).`,
        });
        const owners = await itemOwners(tx, pid, item);
        await notify(tx, {
          projectId: pid,
          type: 'finding_reopened',
          recipients: [...new Set([...owners, f.dispositionedBy, c.moderatorId].filter(Boolean))],
          actorId: actorOf(req),
          actorName,
          item,
          title: `${findingCode(f)} bulgusuna itiraz (${item.code})`,
          body: reason,
          mailLine: `${findingCode(f)} bulgusuna itiraz edildi (${item.code}, ${actorName}).`,
          target: campaignTarget(pid, c, { findingId: f.id, entityType: f.entityType, entityId: f.entityId }),
        });
      });
      res.json(await findingDetail(req, pid, c, f.id));
    }),
  );

  // --- Faz 11: kapsam (acik kampanya), katilimci, gezinme, hatirlatma, toplu islemler ----------
  const itemRow = (pid, c, item, sortIndex, sectionNumber, extra = {}) => ({
    projectId: pid,
    campaignId: c.id,
    entityType: item.entityType,
    entityId: item.entityId,
    label: `${item.code}${item.title ? ` — ${item.title}` : ''}`.slice(0, 300),
    component: item.component,
    sortIndex,
    sectionNumber,
    versionAtStart: item.version ?? 1,
    contentAtStart: itemSnapshot(item),
    clearanceLevel: item.clearanceLevel ?? 1,
    ...extra,
  });

  r.post(
    `${base}/:id/items`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ['open'], 'Kapsama madde yalnızca açık (open) kampanyaya eklenir.');
      const reason = requiredReason(req.body?.reason, 'Ekleme gerekçesi');
      const scope = normalizeScope({ scope: req.body?.scope });
      const scoped = await resolveScope(req, pid, scope);
      const existing = await prisma.reviewItem.findMany({ where: { campaignId: c.id } });
      const byKey = new Map(existing.map((i) => [`${i.entityType}:${i.entityId}`, i]));
      const fresh = [];
      const revive = [];
      let skipped = 0;
      for (const s of scoped) {
        const cur = byKey.get(`${s.item.entityType}:${s.item.entityId}`);
        if (!cur) fresh.push(s);
        else if (cur.removedAt) revive.push({ s, cur });
        else skipped += 1;
      }
      if (!fresh.length && !revive.length)
        throw bad('Eklenecek yeni madde yok (hepsi zaten kapsamda).', 409, 'NOTHING_TO_ADD', { skipped });
      const members = await projectMembers(
        prisma,
        pid,
        c.participants.map((p) => p.userId),
      );
      const warnings = [];
      for (const p of c.participants) {
        const hidden = [...fresh, ...revive.map((x) => x.s)].filter(
          (s) => !memberCanSee(members.get(p.userId), s.item),
        ).length;
        if (hidden)
          warnings.push({ code: 'REVIEWER_CANNOT_SEE_ITEMS', userId: p.userId, name: p.userName, hiddenItems: hidden });
      }
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const now = new Date();
      const logEntry = (item) => ({
        action: 'add',
        at: now.toISOString(),
        by: actor,
        byName: actorName,
        reason,
        version: item.version ?? 1,
      });
      await projectTx(pid, async (tx) => {
        const cur = await tx.reviewCampaign.findFirst({ where: { id: c.id } });
        if (cur.status !== 'open')
          throw bad('Kampanya artık açık değil.', 409, 'INVALID_CAMPAIGN_STATE', { status: cur.status });
        const [{ top }] =
          await tx.$queryRaw`SELECT COALESCE(MAX("sortIndex"), -1)::int AS top FROM "ReviewItem" WHERE "campaignId" = ${c.id}`;
        let next = top + 1;
        for (let i = 0; i < fresh.length; i += 500)
          await tx.reviewItem.createMany({
            data: fresh
              .slice(i, i + 500)
              .map((s) =>
                itemRow(pid, c, s.item, next++, s.sectionNumber, { addedAt: now, scopeLog: [logEntry(s.item)] }),
              ),
          });
        for (const { s, cur: old } of revive) {
          await tx.reviewItemMark.deleteMany({ where: { itemId: old.id } });
          await tx.reviewItem.update({
            where: { id: old.id },
            data: {
              ...itemRow(pid, c, s.item, next++, s.sectionNumber),
              addedAt: now,
              removedAt: null,
              scopeLog: [...(Array.isArray(old.scopeLog) ? old.scopeLog : []), logEntry(s.item)],
            },
          });
        }
        await tx.reviewCampaign.update({ where: { id: c.id }, data: { version: { increment: 1 } } });
        const n = fresh.length + revive.length;
        await audit(tx, pid, {
          action: 'REVIEW_ITEMS_ADD',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor,
          reason,
          newValue: JSON.stringify({
            added: fresh.length,
            reactivated: revive.length,
            skipped,
            items: [...fresh, ...revive.map((x) => x.s)]
              .slice(0, 50)
              .map((s) => `${s.item.code}@v${s.item.version ?? 1}`),
          }),
          message: `Açık kampanyaya ${n} madde eklendi (${campaignCode(c)}): ${reason}`,
        });
        await notify(tx, {
          projectId: pid,
          type: 'campaign_scope_changed',
          recipients: c.participants.filter((p) => !p.waived).map((p) => p.userId),
          actorId: actor,
          actorName,
          clearanceLevel: c.clearanceLevel,
          title: `${campaignCode(c)} kapsamına ${n} madde eklendi`,
          body: reason,
          mailLine: `${campaignCode(c)} gözden geçirmesinin kapsamına ${n} madde eklendi (${actorName}).`,
          target: campaignTarget(pid, c),
        });
      });
      res.status(201).json({
        ...(await campaignDetail(req, pid, c.id)),
        added: fresh.length,
        reactivated: revive.length,
        skipped,
        warnings,
      });
    }),
  );

  r.post(
    `${base}/:id/items/remove`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ['open'], 'Kapsamdan madde yalnızca açık (open) kampanyada çıkarılır.');
      const ids = req.body?.itemIds;
      if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every((x) => typeof x === 'string'))
        throw bad('itemIds 1-1000 kimlik dizisi olmalı.', 400, 'INVALID_FIELD');
      const reason = requiredReason(req.body?.reason, 'Çıkarma gerekçesi');
      const rows = await prisma.reviewItem.findMany({ where: { campaignId: c.id, id: { in: ids } } });
      if (rows.length !== new Set(ids).size) throw bad('Kampanya öğesi bulunamadı.', 404, 'ITEM_NOT_IN_SCOPE');
      const active = rows.filter((i) => !i.removedAt);
      if (!active.length) throw bad('Madde zaten kapsam dışında.', 409, 'NOTHING_TO_REMOVE');
      // Acik engelleyici/onemli bulgusu olan madde cikarilamaz (kapanis kapisi atlatilmasin).
      const reader = await userPermissions(prisma, req);
      const level = currentClearance() ?? 5;
      const blocking = await prisma.$queryRaw`
        WITH blockers AS (
          SELECT f.id, f.seq, f."itemId", f.severity, f.status,
            f."clearanceLevel" <= ${level} AND ${reviewItemVisible(pid, reader)} AS visible
          FROM "ReviewFinding" f JOIN "ReviewItem" i ON i.id = f."itemId" AND i."projectId" = f."projectId"
          WHERE f."projectId" = ${pid} AND f."campaignId" = ${c.id} AND i."campaignId" = ${c.id}
            AND f."itemId" = ANY(${active.map((i) => i.id)})
            AND f.severity IN ('blocking', 'major') AND f.status NOT IN ('closed', 'withdrawn')
        )
        SELECT id, seq, "itemId", severity, status FROM blockers WHERE visible
        UNION ALL SELECT NULL, NULL, NULL, NULL, NULL WHERE EXISTS (SELECT 1 FROM blockers WHERE NOT visible)
        ORDER BY seq NULLS LAST`;
      if (blocking.length)
        throw bad(
          'Maddeyi kapsamdan çıkarmadan önce açık engelleyici veya önemli bulguları karara bağlayın.',
          409,
          'ITEM_HAS_OPEN_FINDINGS',
          {
            findings: blocking
              .filter((f) => f.id !== null)
              .map((f) => ({
                findingId: f.id,
                code: `BLG-${f.seq}`,
                itemId: f.itemId,
                severity: f.severity,
              })),
          },
        );
      const [{ n: remaining }] = await prisma.$queryRaw`
        SELECT COUNT(*)::int AS n FROM "ReviewItem" WHERE "campaignId" = ${c.id} AND "removedAt" IS NULL AND id <> ALL(${active.map((i) => i.id)})`;
      if (!remaining) throw bad('Kapsamda en az bir madde kalmalıdır.', 400, 'EMPTY_SCOPE');
      const versions = await currentVersions(prisma, active);
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const now = new Date();
      const [findingCounts] = [
        await prisma.reviewFinding.groupBy({
          by: ['itemId'],
          where: { campaignId: c.id, itemId: { in: active.map((i) => i.id) } },
          _count: { _all: true },
        }),
      ];
      const withFindings = new Set(findingCounts.map((g) => g.itemId));
      await projectTx(pid, async (tx) => {
        const cur = await tx.reviewCampaign.findFirst({ where: { id: c.id } });
        if (cur.status !== 'open')
          throw bad('Kampanya artık açık değil.', 409, 'INVALID_CAMPAIGN_STATE', { status: cur.status });
        for (const i of active)
          await tx.reviewItem.update({
            where: { id: i.id },
            data: {
              removedAt: now,
              scopeLog: [
                ...(Array.isArray(i.scopeLog) ? i.scopeLog : []),
                {
                  action: 'remove',
                  at: now.toISOString(),
                  by: actor,
                  byName: actorName,
                  reason,
                  version: versions.get(`${i.entityType}:${i.entityId}`) ?? i.versionAtStart,
                  hadFindings: withFindings.has(i.id),
                },
              ],
            },
          });
        await tx.reviewCampaign.update({ where: { id: c.id }, data: { version: { increment: 1 } } });
        await audit(tx, pid, {
          action: 'REVIEW_ITEMS_REMOVE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor,
          reason,
          oldValue: JSON.stringify(active.slice(0, 50).map((i) => i.label)),
          message: `Kapsamdan ${active.length} madde çıkarıldı (${campaignCode(c)}): ${reason}`,
        });
        await notify(tx, {
          projectId: pid,
          type: 'campaign_scope_changed',
          recipients: c.participants.filter((p) => !p.waived).map((p) => p.userId),
          actorId: actor,
          actorName,
          clearanceLevel: c.clearanceLevel,
          title: `${campaignCode(c)} kapsamından ${active.length} madde çıkarıldı`,
          body: reason,
          mailLine: `${campaignCode(c)} gözden geçirmesinin kapsamından ${active.length} madde çıkarıldı (${actorName}).`,
          target: campaignTarget(pid, c),
        });
      });
      res.json({ ...(await campaignDetail(req, pid, c.id)), removed: active.length });
    }),
  );

  // Taslakta katilimcinin rolu / zorunlulugu
  r.patch(
    `${base}/:id/reviewers/:userId`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ['draft'], 'Katılımcı rolü yalnızca taslakta değişir.');
      const p = c.participants.find((x) => x.userId === req.params.userId);
      if (!p) throw bad('Katılımcı bulunamadı.', 404, 'REVIEWER_NOT_FOUND');
      const x = await resolveParticipant(
        prisma,
        pid,
        {
          userId: p.userId,
          roleKey: req.body?.roleKey ?? p.roleKey,
          ...(typeof req.body?.required === 'boolean' ? { required: req.body.required } : {}),
        },
        c.requiredRoles,
      );
      const required =
        typeof req.body?.required === 'boolean' ? req.body.required : x.roleKey === p.roleKey ? p.required : x.required;
      if (x.roleKey === p.roleKey && required === p.required) return res.json(await campaignDetail(req, pid, c.id));
      await projectTx(pid, async (tx) => {
        await tx.reviewParticipant.update({ where: { id: p.id }, data: { roleKey: x.roleKey, required } });
        await audit(tx, pid, {
          action: 'REVIEW_UPDATE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor: actorOf(req),
          field: 'reviewer',
          oldValue: JSON.stringify({ userId: p.userId, roleKey: p.roleKey, required: p.required }),
          newValue: JSON.stringify({ userId: p.userId, roleKey: x.roleKey, required }),
          message: `Gözden geçiren güncellendi (${campaignCode(c)}): ${p.userName} -> ${x.roleKey}${required ? ' (zorunlu)' : ''}.`,
        });
      });
      res.json(await campaignDetail(req, pid, c.id));
    }),
  );

  // Acik kampanyada gozden geciren degistirme: eskisi gerekceyle muaf, yenisi ayni rolde eklenir.
  r.post(
    `${base}/:id/reviewers/:userId/replace`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const old = c.participants.find((x) => x.userId === req.params.userId);
      if (!old) throw bad('Katılımcı bulunamadı.', 404, 'REVIEWER_NOT_FOUND');
      if (old.verdict) throw bad('Karar vermiş katılımcı değiştirilemez.', 409, 'VERDICT_ALREADY_GIVEN');
      if (old.waived) throw bad('Katılımcı zaten muaf.', 409, 'ALREADY_WAIVED');
      const reason = requiredReason(req.body?.reason, 'Değiştirme gerekçesi');
      if (c.participants.some((p) => p.userId === req.body?.newUserId))
        throw bad('Kullanıcı zaten katılımcı.', 409, 'DUPLICATE_REVIEWER');
      const x = await resolveParticipant(
        prisma,
        pid,
        {
          userId: req.body?.newUserId,
          roleKey: req.body?.roleKey ?? old.roleKey,
          required: req.body?.required ?? old.required,
        },
        c.requiredRoles,
      );
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        await tx.reviewParticipant.update({
          where: { id: old.id },
          data: {
            waived: true,
            waivedBy: actor,
            waivedAt: new Date(),
            waiveReason: `Yerine ${x.userName} atandi: ${reason}`.slice(0, 2000),
          },
        });
        await tx.reviewParticipant.create({
          data: {
            projectId: pid,
            campaignId: c.id,
            userId: x.userId,
            userName: x.userName,
            roleKey: x.roleKey,
            required: x.required,
          },
        });
        await audit(tx, pid, {
          action: 'REVIEW_REVIEWER_REPLACE',
          entityType: 'review-campaign',
          entityId: c.id,
          textId: campaignCode(c),
          actor,
          reason,
          oldValue: JSON.stringify({ userId: old.userId, roleKey: old.roleKey }),
          newValue: JSON.stringify({ userId: x.userId, roleKey: x.roleKey, required: x.required }),
          message: `Gözden geçiren değişti (${campaignCode(c)}): ${old.userName} -> ${x.userName} (${x.roleKey}).`,
        });
        await notify(tx, {
          projectId: pid,
          type: 'campaign_opened',
          recipients: [x.userId],
          actorId: actor,
          actorName,
          clearanceLevel: c.clearanceLevel,
          title: `Gözden geçirmeye davet: ${campaignCode(c)} ${c.title}`.slice(0, 300),
          body: c.purpose.slice(0, 500),
          mailLine: `${campaignCode(c)} gözden geçirmesine davet edildiniz.`,
          target: campaignTarget(pid, c, { dueAt: c.dueAt ? c.dueAt.toISOString() : null }),
        });
      });
      res.status(201).json(await campaignDetail(req, pid, c.id));
    }),
  );

  // Tum kapsam boyunca "siradaki incelenmemis" (yuklenen parcaya bagli degil).
  r.get(
    `${base}/:id/next-unreviewed`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const c = await loadCampaign(pid, req.params.id);
      const dir = Number(req.query.dir) < 0 ? -1 : 1;
      const rows = await prisma.reviewItem.findMany({
        where: { campaignId: c.id, removedAt: null },
        orderBy: [{ sortIndex: 'asc' }, { id: 'asc' }],
      });
      const perms = await userPermissions(prisma, req);
      const readable = rows.filter((i) => permits(perms, 'read', i.component ?? null));
      const [versions, marks] = await Promise.all([
        currentVersions(prisma, readable),
        prisma.reviewItemMark.findMany({ where: { campaignId: c.id, userId: actorOf(req) } }),
      ]);
      const markOf = new Map(marks.map((m) => [m.itemId, m.versionReviewed]));
      const list = readable.filter((i) => versions.has(`${i.entityType}:${i.entityId}`));
      const pending = (i) => markOf.get(i.id) !== versions.get(`${i.entityType}:${i.entityId}`);
      const remaining = list.filter(pending).length;
      const after = typeof req.query.after === 'string' ? req.query.after : null;
      const start = after ? list.findIndex((i) => i.id === after || i.entityId === after) : -1;
      let found = null;
      for (let k = 1; k <= list.length && !found; k += 1) {
        const idx = ((((start < 0 ? (dir > 0 ? -1 : 0) : start) + dir * k) % list.length) + list.length) % list.length;
        if (pending(list[idx])) found = list[idx];
      }
      res.json({
        item: found
          ? {
              id: found.id,
              entityType: found.entityType,
              entityId: found.entityId,
              label: found.label,
              sectionNumber: found.sectionNumber,
              sortIndex: found.sortIndex,
              position: list.indexOf(found) + 1,
            }
          : null,
        remaining,
        total: list.length,
      });
    }),
  );

  // "Degisenler": baslangictan beri degisen her ogenin kirmizi cizgili farki.
  r.get(
    `${base}/:id/changes`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const c = await loadCampaign(pid, req.params.id);
      const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 300);
      const rows = await prisma.reviewItem.findMany({
        where: { campaignId: c.id, removedAt: null },
        orderBy: [{ sortIndex: 'asc' }, { id: 'asc' }],
      });
      const perms = await userPermissions(prisma, req);
      const readable = rows.filter((i) => permits(perms, 'read', i.component ?? null));
      const versions = await currentVersions(prisma, readable);
      const changed = readable.filter(
        (i) => (versions.get(`${i.entityType}:${i.entityId}`) ?? null) !== i.versionAtStart,
      );
      const page = changed.slice(0, limit);
      const items = await loadReadableItems(req, pid, page);
      const data = page.map((i) => {
        const cur = versions.get(`${i.entityType}:${i.entityId}`) ?? null;
        const item = items.get(`${i.entityType}:${i.entityId}`);
        return {
          itemId: i.id,
          entityType: i.entityType,
          entityId: i.entityId,
          label: i.label,
          sectionNumber: i.sectionNumber,
          versionAtStart: i.versionAtStart,
          currentVersion: cur,
          deleted: cur === null,
          fields: item ? itemDiffFields(i.contentAtStart || {}, itemSnapshot(item)) : [],
        };
      });
      res.json({ data, total: changed.length, truncated: changed.length > page.length });
    }),
  );

  // Hatirlatma: kararini vermemis katilimcilara bildirim (hiz sinirli).
  r.post(
    `${base}/:id/remind`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      await assertModerator(req, c);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const one = typeof req.body?.userId === 'string' ? req.body.userId : null;
      const targets = c.participants.filter((p) => (one ? p.userId === one : true));
      if (one && !targets.length) throw bad('Katılımcı bulunamadı.', 404, 'REVIEWER_NOT_FOUND');
      const minMs = reminderMinMs();
      const now = Date.now();
      const reminded = [];
      const skipped = [];
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        for (const p of targets) {
          if (p.verdict || p.waived) {
            skipped.push({ userId: p.userId, name: p.userName, reason: p.verdict ? 'HAS_VERDICT' : 'WAIVED' });
            continue;
          }
          if (p.lastRemindedAt && now - p.lastRemindedAt.getTime() < minMs) {
            skipped.push({
              userId: p.userId,
              name: p.userName,
              reason: 'REMINDER_TOO_SOON',
              retryAfterSeconds: Math.ceil((minMs - (now - p.lastRemindedAt.getTime())) / 1000),
            });
            continue;
          }
          await tx.reviewParticipant.update({ where: { id: p.id }, data: { lastRemindedAt: new Date(now) } });
          await notify(tx, {
            projectId: pid,
            type: 'review_reminder',
            recipients: [p.userId],
            actorId: actor,
            actorName,
            clearanceLevel: c.clearanceLevel,
            title: `Hatırlatma: ${campaignCode(c)} gözden geçirmesi sizi bekliyor`,
            body: c.title,
            mailLine: `${campaignCode(c)} gözden geçirmesinde kararınız bekleniyor (${actorName}).`,
            target: campaignTarget(pid, c, { dueAt: c.dueAt ? c.dueAt.toISOString() : null }),
          });
          reminded.push(p.userId);
        }
        if (reminded.length)
          await audit(tx, pid, {
            action: 'REVIEW_REMIND',
            entityType: 'review-campaign',
            entityId: c.id,
            textId: campaignCode(c),
            actor,
            newValue: JSON.stringify({ reminded }),
            message: `Gözden geçiren hatırlatması gönderildi (${campaignCode(c)}): ${reminded.length} kişi.`,
          });
      });
      if (one && skipped[0]?.reason === 'REMINDER_TOO_SOON')
        throw bad('Bu kişiye kısa süre önce hatırlatma gönderildi.', 429, 'REMINDER_TOO_SOON', {
          retryAfterSeconds: skipped[0].retryAfterSeconds,
        });
      if (one && skipped[0]) throw bad('Bu katılımcıya hatırlatma gerekmiyor.', 409, skipped[0].reason);
      res.json({ reminded, skipped });
    }),
  );

  const bulkIds = (b) => {
    const ids = b?.findingIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every((x) => typeof x === 'string'))
      throw bad('findingIds 1-200 bulgu kimliği olmalı.', 400, 'INVALID_FIELD');
    return [...new Set(ids)];
  };

  r.post(
    `${base}/:id/findings/bulk-disposition`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const b = req.body || {};
      const ids = bulkIds(b);
      if (b.disposition === 'partially_accepted')
        throw bad(
          'Her bulgu için ayrı bir metin gerektiğinden kısmi kabul toplu yapılamaz.',
          400,
          'BULK_PARTIAL_UNSUPPORTED',
        );
      if (!DISPOSITIONS.includes(b.disposition))
        throw bad(`disposition ${DISPOSITIONS.join(' | ')} olmalı.`, 400, 'INVALID_DISPOSITION');
      if (b.disposition !== 'accepted') requiredReason(b.rationale, 'Gerekçe');
      const dryRun = b.dryRun === true;
      const results = await bulkFindings(req, pid, c, ids, 'disposition', b, dryRun);
      res.json({ dryRun, results, summary: bulkSummary(results) });
    }),
  );

  r.post(
    `${base}/:id/apply-proposals`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const c = await loadCampaign(pid, req.params.id);
      assertStatus(c, ACTIVE_CAMPAIGN);
      const b = req.body || {};
      const dryRun = b.dryRun === true;
      let ids;
      if (b.findingIds !== undefined) ids = bulkIds(b);
      else {
        const cand = await prisma.reviewFinding.findMany({
          where: { campaignId: c.id, type: 'change_proposal', status: { in: ['open', 'reopened'] } },
          orderBy: { seq: 'asc' },
          select: { id: true, proposalId: true },
          take: 500,
        });
        const props = await prisma.changeProposal.findMany({
          where: { id: { in: cand.map((f) => f.proposalId).filter(Boolean) }, status: 'open' },
          select: { id: true },
        });
        const open = new Set(props.map((p) => p.id));
        ids = cand.filter((f) => open.has(f.proposalId)).map((f) => f.id);
      }
      if (!ids.length) return res.json({ dryRun, requiresSignature: false, results: [], summary: { total: 0 } });
      const policy = await getApprovalPolicy(prisma, pid);
      if (!dryRun && policy.requireSignature)
        await verifySignature(prisma, {
          userId: actorOf(req),
          password: b.password,
          pid,
          getDirectory: signatureDirectory,
        });
      const results = await bulkFindings(req, pid, c, ids, 'apply', b, dryRun);
      res.json({
        dryRun,
        requiresSignature: Boolean(policy.requireSignature),
        signed: !dryRun && Boolean(policy.requireSignature),
        results,
        summary: bulkSummary(results),
      });
    }),
  );

  // --- Kayit ve rapor ---------------------------------------------------------
  r.get(
    `${base}/:id/record`,
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const c = await loadCampaign(req.params.pid, req.params.id);
      const rec = await prisma.reviewRecord.findFirst({ where: { campaignId: c.id } });
      if (!rec) throw bad('Kampanya henüz kapanmadığı için gözden geçirme kaydı yok.', 404, 'RECORD_NOT_FOUND');
      res.json({
        ...recordView(rec),
        content: rec.content,
        integrity: { ok: recordHash(rec.content) === rec.contentHash },
      });
    }),
  );

  r.get(
    `${base}/:id/report`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const c = await loadCampaign(pid, req.params.id);
      const format = String(req.query.format || 'docx');
      if (!['docx', 'xlsx', 'json'].includes(format))
        throw bad('Çıktı biçimi (format) docx, xlsx veya json olmalıdır.', 400, 'INVALID_FORMAT');
      if (format !== 'json' && (c.scopeType === 'document' || c.scopeType === 'nodes')) {
        const { assertDocumentExport } = await import('./documentExportAccess.js');
        await assertDocumentExport(prisma, req, c.documentId);
      }
      const rec = await prisma.reviewRecord.findFirst({ where: { campaignId: c.id } });
      const content = rec ? rec.content : await buildRecordContent(prisma, pid, c);
      const meta = rec
        ? { draft: false, contentHash: rec.contentHash, signed: rec.signed, clearanceLevel: rec.clearanceLevel }
        : { draft: true, contentHash: recordHash(content), signed: false, clearanceLevel: c.clearanceLevel };
      const { writeReviewReport } = await import('./reviewReport.js');
      await audit(prisma, pid, {
        action: 'EXPORT',
        entityType: 'review-campaign',
        entityId: c.id,
        textId: campaignCode(c),
        actor: actorOf(req),
        newValue: JSON.stringify({ format, draft: meta.draft }),
        message: `Gözden geçirme raporu dışa aktarıldı (${campaignCode(c)}, ${format}${meta.draft ? ', taslak' : ''}).`,
      });
      await writeReviewReport(res, content, meta, { format, lang: req.query.lang === 'en' ? 'en' : 'tr' });
    }),
  );

  r.get(
    '/review-records',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const q = req.query || {};
      const where = { projectId: pid };
      if (typeof q.entityId === 'string' && q.entityId) where.entityIds = { has: q.entityId };
      const rows = await prisma.reviewRecord.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.min(Math.max(Number(q.limit) || 100, 1), 500),
        select: {
          id: true,
          campaignId: true,
          contentHash: true,
          signed: true,
          createdAt: true,
          createdBy: true,
          clearanceLevel: true,
          entityIds: true,
          campaign: { select: { seq: true, title: true } },
        },
      });
      res.json({
        data: rows.map((x) => ({
          id: x.id,
          campaignId: x.campaignId,
          campaignCode: `GG-${x.campaign.seq}`,
          title: x.campaign.title,
          contentHash: x.contentHash,
          signed: x.signed,
          items: x.entityIds.length,
          createdAt: x.createdAt,
          createdBy: x.createdBy,
          clearanceLevel: x.clearanceLevel,
        })),
      });
    }),
  );

  return r;
}

function recordView(rec) {
  return {
    id: rec.id,
    campaignId: rec.campaignId,
    contentHash: rec.contentHash,
    signed: rec.signed,
    createdAt: rec.createdAt,
    createdBy: rec.createdBy,
    clearanceLevel: rec.clearanceLevel,
  };
}

async function findingDetail(req, pid, c, fid) {
  const f = await prisma.reviewFinding.findFirst({
    where: { id: String(fid), campaignId: c.id },
    include: { events: { orderBy: { createdAt: 'asc' } } },
  });
  if (!f) throw bad('Bulgu bulunamadı.', 404, 'FINDING_NOT_FOUND');
  const item = await loadItem(prisma, pid, f.entityType, f.entityId);
  await assertItemReadable(req, item);
  const proposal = f.proposalId ? await prisma.changeProposal.findFirst({ where: { id: f.proposalId } }) : null;
  const thread = f.threadId
    ? await prisma.commentThread.findFirst({
        where: { id: f.threadId, projectId: pid },
        select: { id: true, status: true },
      })
    : null;
  return findingView(f, {
    item,
    proposal,
    events: f.events,
    thread,
    edits: f.events.filter((e) => e.action === 'edit').length,
  });
}

function myParticipantView(c, me, progress) {
  const p = c.participants.find((x) => x.userId === me);
  return p ? participantView(p, progress.get(p.userId)) : null;
}

/** Kampanya ayrintisi: katilimcilar + ilerleme, sayaclar, kapanis engelleri, cagiranin rolu. */
export async function campaignDetail(req, pid, id) {
  const c = await loadCampaign(pid, id);
  const reader = await userPermissions(prisma, req);
  const level = currentClearance() ?? 5;
  const { progress, totalItems, versions, items } = await progressOf(prisma, pid, c, reader);
  const findings = await prisma.$queryRaw`
    SELECT f.severity, f.status, COUNT(*)::int AS n FROM "ReviewFinding" f JOIN "ReviewItem" i ON i.id = f."itemId"
    WHERE f."projectId" = ${pid} AND f."campaignId" = ${c.id} AND i."campaignId" = ${c.id}
      AND f."clearanceLevel" <= ${level} AND ${reviewItemVisible(pid, reader)} GROUP BY f.severity, f.status`;
  const by = (k) => findings.reduce((acc, f) => ((acc[f[k]] = (acc[f[k]] || 0) + f.n), acc), {});
  const openBy = findings
    .filter((f) => !FINDING_DONE.includes(f.status))
    .reduce((acc, f) => ((acc[f.severity] = (acc[f.severity] || 0) + f.n), acc), {});
  const blockers = ACTIVE_CAMPAIGN.includes(c.status) ? await closeBlockers(prisma, c.id, reader) : [];
  const roleCoverage = c.requiredRoles.map((role) => {
    const ps = c.participants.filter((p) => p.roleKey === role && !p.removedAt);
    return {
      roleKey: role,
      reviewers: ps.map((p) => p.userId),
      verdicts: ps.filter((p) => p.verdict).length,
      waived: ps.filter((p) => p.waived).length,
      satisfied: ps.length > 0 && ps.filter((p) => p.required).every((p) => p.verdict || p.waived),
    };
  });
  const me = actorOf(req);
  const rec = c.status === 'closed' ? await prisma.reviewRecord.findFirst({ where: { campaignId: c.id } }) : null;
  return {
    ...campaignSummaryView(c),
    participants: c.participants.map((p) => participantView(p, progress.get(p.userId))),
    roleCoverage,
    counts: {
      items: totalItems,
      changedSinceStart: items.filter(
        (i) => (versions.get(`${i.entityType}:${i.entityId}`) ?? null) !== i.versionAtStart,
      ).length,
      findings: findings.reduce((s, f) => s + f.n, 0),
      findingsBySeverity: by('severity'),
      openFindingsBySeverity: openBy,
      findingsByStatus: by('status'),
      openBlockingOrMajor: findings
        .filter((f) => ['blocking', 'major'].includes(f.severity) && !FINDING_DONE.includes(f.status))
        .reduce((s, f) => s + f.n, 0),
    },
    closeBlockers: blockers,
    canClose: ACTIVE_CAMPAIGN.includes(c.status) && blockers.length === 0,
    // Asama 6: kapsamdaki ogelerin saklanmis kalite ozeti (yeniden hesaplamaz).
    quality: await (
      await import('./qualityRoutes.js')
    ).storedQualitySummary(
      prisma,
      pid,
      items.map((i) => ({
        entityType: i.entityType,
        entityId: i.entityId,
        version: versions.get(`${i.entityType}:${i.entityId}`) ?? null,
      })),
    ),
    my: {
      isModerator: c.moderatorId === me,
      isProjectLead: isProjectLead(req),
      // Sozlesme: katilimci NESNESI (yoksa null); mantiksal takma ad: isParticipant.
      participant: myParticipantView(c, me, progress),
      isParticipant: c.participants.some((p) => p.userId === me),
      canManage: (c.moderatorId === me || isProjectLead(req)) && (await hasPerm(req, 'manage_reviews')),
    },
    record: rec ? recordView(rec) : null,
  };
}
