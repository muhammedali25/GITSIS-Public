// ============================================================================
//  queryRoutes.js — Adim 12: gelismis sorgu dilinin uclari (sozlesme 19 §2–§3).
//    POST /api/projects/:pid/query            { entity, q, sort, limit, cursor, columns }
//    POST /api/projects/:pid/query/validate   { entity, q }  -> agac + hata + normallestirilmis metin
//    GET  /api/projects/:pid/query/schema?entity=
//    GET  /api/projects/:pid/query/suggest?entity=&field=&prefix=
//    GET  /api/projects/:pid/resolve-codes?codes=A,B
//
//  Ayristirma / derleme saf queryLang.js'te. Bu modul: okuma izni + gizlilik
//  temel kosulu (HAM SQL, kendi proje kapsami, `clearanceLevel <= L`, cop kutusu),
//  degerlerin DB'den cozumu (kullanici, belge, bolum, bilesen, kod, baseline, bag
//  tipi, yasam dongusu durumu), yerel `statement_timeout`, sayfalama ve liste
//  ucuyla AYNI bicimde satir (GET /requirements | /testcases | /defects | /spec-documents).
// ============================================================================
import express from 'express';
import os from 'node:os';
import { Prisma } from '@prisma/client';
import { prisma, bad, wrap } from './chainCommon.js';
import { currentClearance } from './access.js';
import { userPermissions, permits, allowedTypes } from './permissions.js';
import { currentModel, TREE_LINK_TYPE } from './dataModel.js';
import { listDefs, flattenAll } from './attributes.js';
import { withAssigneeIdsAll } from './assignees.js';
import { suspectDirection } from './versioning.js';
import { buildOutline, documentView } from './specDocuments.js';
import { getWorkflowModel } from './workflowRoutes.js';
import { effectiveState } from './workflow.js';
import { STATUS, VERIFICATION_STATUSES } from './constants.js';
import { fold } from './textFold.js';
import { documentStatusOf, documentStatusSql } from './documentStatus.js';
import { qdmsGuardsFor } from './qdmsGuard.js';
import { TAD_RICH } from './tadRich.js';
import { filterReadableTypes } from './documentTypeAccess.js';
import {
  QueryError,
  QUERY_LIMITS,
  QUERY_ENTITIES,
  FIELDS,
  PREDICATES,
  prepareQuery,
  compile,
  publicTree,
  textTerms,
  sqlFold,
  lookupField,
  CONTROL_CHARS,
  visibleLinkEnd,
} from './queryLang.js';

const S = Prisma.sql;
const R = Prisma.raw;
const arr = (list) => (list.length ? S`ARRAY[${Prisma.join(list)}]::text[]` : S`ARRAY[]::text[]`);

// ---------------------------------------------------------------------------
//  Eszamanlilik siniri (/query, /query/validate). Her sorgu paylasilan Prisma havuzundan bir
//  baglantiyi en cok QUERY_LIMITS.timeoutMs tutar; bir uyenin paralel isteklerle havuzu
//  tuketip diger istekleri (giris, kayit, onay) bekletmesini onlemek icin kullanici basina en
//  cok `perUser`, surec genelinde en cok havuzun yarisi kadar sorgu ayni anda calisir; fazlasi
//  429 QUERY_BUSY (Retry-After). Surec ici sayac yeterli: her surecin kendi havuzu vardir.
//  Kullanici basina sinir tur basinadir (`query` ve `validate` ayri sayilir; genel sinir
//  ortak): calisan bir sorgu yazarken gonderilen dogrulamalari 429'a dusurmez.
// ---------------------------------------------------------------------------
function poolSizeOf(env = process.env) {
  try {
    const c = Number(new URL(env.DATABASE_URL).searchParams.get('connection_limit'));
    if (Number.isInteger(c) && c >= 1) return c;
  } catch {
    /* URL yoksa / bozuksa varsayilan */
  }
  const n = Number(env.DATABASE_POOL_SIZE);
  if (env.DATABASE_POOL_SIZE && Number.isInteger(n) && n >= 1 && n <= 200) return n;
  // Prisma varsayilani: num_cpus * 2 + 1.
  return os.cpus().length * 2 + 1;
}
export const QUERY_CONCURRENCY = Object.freeze({
  perUser: 2,
  global: Math.max(1, Math.floor(poolSizeOf() / 2)),
  retryAfterSeconds: 1,
});
const slots = { total: 0, byUser: new Map() };
/** Yuva al; dolu ise 429 QUERY_BUSY. Donen islev yuvayi birakir (bir kez). kind: query | validate */
export function acquireQuerySlot(userId, kind = 'query') {
  const key = `${kind === 'validate' ? 'validate' : 'query'}:${String(userId ?? 'anon')}`;
  const mine = slots.byUser.get(key) || 0;
  if (mine >= QUERY_CONCURRENCY.perUser || slots.total >= QUERY_CONCURRENCY.global)
    throw bad(
      mine >= QUERY_CONCURRENCY.perUser
        ? `Aynı anda en fazla ${QUERY_CONCURRENCY.perUser} sorgu çalıştırabilirsiniz; biraz sonra tekrar deneyin.`
        : 'Sunucu şu anda çok sayıda sorgu çalıştırıyor; biraz sonra tekrar deneyin.',
      429,
      'QUERY_BUSY',
      { retryAfter: QUERY_CONCURRENCY.retryAfterSeconds },
    );
  slots.total += 1;
  slots.byUser.set(key, mine + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    slots.total -= 1;
    const left = (slots.byUser.get(key) || 1) - 1;
    if (left > 0) slots.byUser.set(key, left);
    else slots.byUser.delete(key);
  };
}
/** Islemi bir sorgu yuvasinda calistirir (429'da Retry-After basligi). */
async function withQuerySlot(req, res, fn, kind = 'query') {
  let release;
  try {
    release = acquireQuerySlot(req.auth?.userId, kind);
  } catch (e) {
    if (e?.code === 'QUERY_BUSY') res.set('Retry-After', String(QUERY_CONCURRENCY.retryAfterSeconds));
    throw e;
  }
  try {
    return await fn();
  } finally {
    release();
  }
}
/** Denetim karakteri (bos bayt vb.) iceren kullanici metni -> 400 (PostgreSQL 0x00 tasiyamaz). */
function assertNoControlChars(v, label) {
  if (CONTROL_CHARS.test(String(v ?? '')))
    throw bad(`${label} denetim karakteri (ör. boş bayt) içeremez.`, 400, 'QUERY_SYNTAX');
}
/** LIKE kalibi icin %, _ ve \ kacisi (ESCAPE '\\' ile kullanilir). */
const likeEscape = (v) => String(v).replace(/[\\%_]/g, (c) => `\\${c}`);
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;
const MAX_CODES = 200;

const DEFECT_STATUSES = ['open', 'in_progress', 'resolved', 'verified', 'closed', 'rejected'];
const DEFECT_SEVERITIES = ['critical', 'major', 'minor', 'trivial'];

// Turkce / Ingilizce deger es adlari (katlanmis) -> saklanan deger.
const ENUM_ALIASES = {
  status: {
    taslak: STATUS.DRAFT,
    draft: STATUS.DRAFT,
    incelemede: STATUS.IN_REVIEW,
    inceleniyor: STATUS.IN_REVIEW,
    'in review': STATUS.IN_REVIEW,
    inreview: STATUS.IN_REVIEW,
    onayli: STATUS.APPROVED,
    onaylandi: STATUS.APPROVED,
    dogrulandi: STATUS.APPROVED,
    reddedildi: STATUS.REJECTED,
    acik: 'open',
    kapali: 'closed',
    cozuldu: 'resolved',
    'devam ediyor': 'in_progress',
    'in progress': 'in_progress',
  },
  approval: {
    onayli: 'Approved',
    onaylandi: 'Approved',
    approved: 'Approved',
    bekliyor: 'Pending',
    beklemede: 'Pending',
    pending: 'Pending',
  },
  verdict: {
    gecti: 'Passed',
    basarili: 'Passed',
    kaldi: 'Failed',
    basarisiz: 'Failed',
    engellendi: 'Blocked',
    kosulmadi: 'Not Run',
    notrun: 'Not Run',
    eskimis: 'Stale',
    eski: 'Stale',
  },
  severity: { kritik: 'critical', buyuk: 'major', onemli: 'major', kucuk: 'minor', onemsiz: 'trivial' },
};

const TABLE = {
  requirement: 'Requirement',
  testcase: 'TestCase',
  defect: 'Defect',
  document: 'Document',
  glossary: 'GlossaryTerm',
};
// Deger cozumleyicilerinin ust sinirlari (belge / dugum sayisi).
const RESOLVE_DOC_CAP = 5000;
const RESOLVE_NODE_CAP = 50000;

function queryError(res, e) {
  if (e instanceof QueryError) return res.status(400).json({ error: e.message, code: e.code, ...e.toJSON() });
  return null;
}
const qwrap = (fn) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (queryError(res, e)) return;
      throw e;
    }
  });

function entityOf(v) {
  const e = String(v ?? 'requirement').toLowerCase();
  const alias = {
    test: 'testcase',
    tests: 'testcase',
    requirements: 'requirement',
    defects: 'defect',
    documents: 'document',
  };
  const out = alias[e] || e;
  if (!QUERY_ENTITIES.includes(out)) throw bad(`entity ${QUERY_ENTITIES.join(' | ')} olmalı.`, 400, 'QUERY_BAD_ENTITY');
  return out;
}

// ---------------------------------------------------------------------------
//  Baglam: izinler, seviye, veri modeli, yasam dongusu
// ---------------------------------------------------------------------------
export async function queryContext(req, entity) {
  const pid = req.params.pid;
  const perms = await userPermissions(prisma, req);
  const level = currentClearance() ?? 1;
  const model = currentModel();
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  const readGeneral = permits(perms, 'read', null);
  if (entity === 'requirement' && !reqTypes.length)
    throw bad('Gereksinimleri okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  if ((entity === 'testcase' || entity === 'defect') && !testTypes.length)
    throw bad('Testleri okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  if (['document', 'glossary'].includes(entity) && !readGeneral)
    throw bad('Belgeleri okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  const attrDefs = entity === 'requirement' || entity === 'testcase' ? await listDefs(prisma, pid, entity) : [];
  return {
    pid,
    entity,
    perms,
    level,
    model,
    reqTypes,
    testTypes,
    readGeneral,
    attrDefs,
    userId: req.auth?.userId ?? null,
    verificationTypes: model.verificationLinkTypes,
  };
}

/** Temel kosul: proje + gizlilik + cop kutusu + tip basina okuma izni (HAM SQL). */
function baseWhere(ctx) {
  const { pid, level } = ctx;
  switch (ctx.entity) {
    case 'requirement':
      return S`e."projectId" = ${pid} AND e."deletedAt" IS NULL AND e."clearanceLevel" <= ${level} AND e.type = ANY(${arr(ctx.reqTypes)})`;
    case 'testcase':
      return S`e."projectId" = ${pid} AND e."deletedAt" IS NULL AND e."clearanceLevel" <= ${level} AND e.type = ANY(${arr(ctx.testTypes)})`;
    case 'glossary':
      // GlossaryTerm is project-wide (no clearance column); same as GET /glossary.
      return S`e."projectId" = ${pid} AND e."deletedAt" IS NULL`;
    case 'defect':
      // GET /defects ile ayni: kusurun testi okunamiyorsa (izin, gizlilik, cop) satir yok.
      return S`e."projectId" = ${pid} AND e."clearanceLevel" <= ${level}
        AND (e."testCaseId" IS NULL OR EXISTS (SELECT 1 FROM "TestCase" dt WHERE dt.id = e."testCaseId"
          AND dt."deletedAt" IS NULL AND dt."clearanceLevel" <= ${level} AND dt.type = ANY(${arr(ctx.testTypes)})))`;
    default:
      return S`e."projectId" = ${pid} AND e."clearanceLevel" <= ${level}`;
  }
}

// ---------------------------------------------------------------------------
//  Deger cozumu (DB). Her sorgu kendi gizlilik kosulunu tasir (db.js istemcisi).
// ---------------------------------------------------------------------------
async function projectUsers(pid) {
  const members = await prisma.projectMember.findMany({
    where: { projectId: pid },
    select: { user: { select: { id: true, username: true, name: true, isActive: true } } },
    take: 2000,
  });
  return members.map((m) => m.user).filter(Boolean);
}
const userNames = (u) => [...new Set([(u.name || '').trim() || u.username, u.username].filter(Boolean))];

async function resolveUsers(ctx, raws) {
  const out = new Map();
  if (!raws.size) return out;
  const users = await projectUsers(ctx.pid);
  const me = ctx.userId
    ? await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, username: true, name: true } })
    : null;
  for (const raw of raws) {
    const f = fold(String(raw)).trim();
    let hits;
    if (['me', 'ben', '@me'].includes(f)) hits = me ? [me] : [];
    else
      hits = users.filter(
        (u) =>
          u.id === raw || fold(u.username) === f || fold((u.name || '').trim()) === f || `@${fold(u.username)}` === f,
      );
    out.set(raw, { ids: hits.map((u) => u.id), names: hits.flatMap(userNames) });
  }
  return out;
}

async function resolveDocuments(ctx, raws) {
  const out = new Map();
  if (!raws.size) return out;
  const docs = await prisma.document.findMany({
    where: { projectId: ctx.pid, clearanceLevel: { lte: ctx.level } },
    select: { id: true, code: true, title: true },
    take: RESOLVE_DOC_CAP,
  });
  for (const raw of raws) {
    const f = fold(String(raw)).trim();
    out.set(
      raw,
      docs.filter((d) => d.id === raw || fold(d.code) === f || fold(d.title).trim() === f).map((d) => d.id),
    );
  }
  return out;
}

/** Bolum: "2.1" (alt bolumleriyle), "SSS-001 2.1" / "SSS-001:2.1" (belge kisitli) ya da baslik metni. */
async function resolveSections(ctx, raws) {
  const out = new Map();
  if (!raws.size) return out;
  // Sinirli ve gizlilik suzgecli (db.js de ayni kosulu ekler; burada acikca): gorunmeyen belge /
  // dugum cozumlemeye girmez, buyuk projede bellek ve sure sinirli kalir.
  const docs = await prisma.document.findMany({
    where: { projectId: ctx.pid, clearanceLevel: { lte: ctx.level } },
    select: { id: true, code: true },
    take: RESOLVE_DOC_CAP,
  });
  const nodes = await prisma.documentNode.findMany({
    where: { projectId: ctx.pid, documentId: { in: docs.map((d) => d.id) }, clearanceLevel: { lte: ctx.level } },
    take: RESOLVE_NODE_CAP,
    select: {
      id: true,
      documentId: true,
      parentNodeId: true,
      sortKey: true,
      kind: true,
      heading: true,
      requirementId: true,
      testCaseId: true,
    },
  });
  const byDoc = new Map();
  for (const n of nodes) {
    if (!byDoc.has(n.documentId)) byDoc.set(n.documentId, []);
    byDoc.get(n.documentId).push(n);
  }
  const outlines = new Map([...byDoc].map(([id, list]) => [id, buildOutline(list)]));
  const codeOf = new Map(docs.map((d) => [d.id, fold(d.code)]));
  for (const raw of raws) {
    let text = String(raw).trim();
    let docFilter = null;
    const m = /^(\S+?)[\s:]+(.+)$/.exec(text);
    if (m && docs.some((d) => fold(d.code) === fold(m[1]))) {
      docFilter = fold(m[1]);
      text = m[2].trim();
    }
    const f = fold(text);
    const isNumber = /^\d+(\.\d+)*$/.test(text);
    const ids = new Set();
    for (const [docId, outline] of outlines) {
      if (docFilter && codeOf.get(docId) !== docFilter) continue;
      for (const n of outline) {
        const id = ctx.entity === 'testcase' ? n.testCaseId : n.requirementId;
        if (!id) continue;
        const sec = n.sectionNumber || '';
        const hit = isNumber ? sec === text || sec.startsWith(`${text}.`) : false;
        if (hit) ids.add(id);
      }
      if (!isNumber) {
        // Baslik metni: eslesen basligin alt agacindaki ogeler.
        const kids = new Map();
        for (const n of outline) {
          if (!kids.has(n.parentNodeId)) kids.set(n.parentNodeId, []);
          kids.get(n.parentNodeId).push(n);
        }
        const collect = (n, guard = 0) => {
          const id = ctx.entity === 'testcase' ? n.testCaseId : n.requirementId;
          if (id) ids.add(id);
          if (guard < 50) for (const c of kids.get(n.id) || []) collect(c, guard + 1);
        };
        for (const n of outline) if (n.kind === 'heading' && fold(n.heading || '').includes(f)) collect(n);
      }
    }
    out.set(raw, [...ids]);
  }
  return out;
}

async function resolveComponents(ctx, raws) {
  const out = new Map();
  if (!raws.size) return out;
  const comps = await prisma.component.findMany({
    where: { projectId: ctx.pid },
    select: { id: true, name: true, partNo: true },
    take: 5000,
  });
  for (const raw of raws) {
    const f = fold(String(raw)).trim();
    out.set(
      raw,
      comps
        .filter((c) => c.id === raw || fold(c.name).trim() === f || (c.partNo && fold(c.partNo) === f))
        .map((c) => c.id),
    );
  }
  return out;
}

/** Kod -> gorunur gereksinim/test kimlikleri (izin + gizlilik + cop SQL'de). */
async function resolveItemCodes(ctx, raws) {
  const out = new Map();
  if (!raws.size) return out;
  const folded = [...raws].map((r) => fold(String(r)).trim());
  const rows = await prisma.$queryRaw`
    SELECT id, text_id FROM "Requirement" WHERE "projectId" = ${ctx.pid} AND "deletedAt" IS NULL
      AND "clearanceLevel" <= ${ctx.level} AND type = ANY(${arr(ctx.reqTypes)}) AND ${sqlFold(R('text_id'))} = ANY(${arr(folded)})
    UNION ALL
    SELECT id, text_id FROM "TestCase" WHERE "projectId" = ${ctx.pid} AND "deletedAt" IS NULL
      AND "clearanceLevel" <= ${ctx.level} AND type = ANY(${arr(ctx.testTypes)}) AND ${sqlFold(R('text_id'))} = ANY(${arr(folded)})`;
  for (const raw of raws) {
    const f = fold(String(raw)).trim();
    out.set(
      raw,
      rows.filter((r) => fold(r.text_id) === f).map((r) => r.id),
    );
  }
  return out;
}

/** Baseline / anlik goruntu adi (ya da etiketi) -> kimlikler (en yeni once; gizlilik db.js). */
async function resolveBaselines(ctx, raws) {
  const out = new Map();
  if (!raws.size) return out;
  const snaps = await prisma.projectSnapshot.findMany({
    where: { projectId: ctx.pid },
    select: { id: true, name: true, label: true, documentVersionLabel: true },
    orderBy: { createdAt: 'desc' },
    take: 2000,
  });
  for (const raw of raws) {
    const f = fold(String(raw)).trim();
    out.set(
      raw,
      snaps
        .filter((s) => s.id === raw || fold(s.name).trim() === f || (s.label && fold(s.label).trim() === f))
        .map((s) => s.id),
    );
  }
  return out;
}

function resolveLinkTypes(ctx, raws) {
  const out = new Map();
  for (const raw of raws) {
    const f = fold(String(raw)).trim();
    const lt = ctx.model.linkTypes.find((t) =>
      [t.key, t.forwardNameTr, t.forwardNameEn, t.backwardNameTr, t.backwardNameEn]
        .filter(Boolean)
        .some((n) => fold(n).trim() === f),
    );
    out.set(raw, lt ? lt.key : null);
  }
  return out;
}

function typeResolver(ctx, docTypes) {
  if (ctx.entity === 'document')
    return (raw) => {
      const f = fold(String(raw)).trim();
      return docTypes
        .filter((t) => [t.key, t.name, t.shortCode].filter(Boolean).some((n) => fold(n) === f))
        .map((t) => t.key);
    };
  const kind = ctx.entity === 'testcase' ? 'test' : 'requirement';
  const types = ctx.model.itemTypes.filter((t) => t.kind === kind);
  return (raw) => {
    const f = fold(String(raw)).trim();
    return types
      .filter((t) => [t.key, t.nameTr, t.nameEn, t.prefix].filter(Boolean).some((n) => fold(n).trim() === f))
      .map((t) => t.key);
  };
}

function enumResolver() {
  return (key, raw) => {
    const f = fold(String(raw)).trim();
    const aliases = ENUM_ALIASES[key === 'verification' ? 'status' : key];
    return aliases?.[f] ?? aliases?.[f.replace(/\s+/g, '')] ?? String(raw);
  };
}

/** Yasam dongusu etkin durumu -> SQL: (tip, saklanan durum, onay) birlesimlerinden. */
function lifecycleCompiler(ctx, wfm) {
  const kind = ctx.entity === 'testcase' ? 'test' : 'requirement';
  const types = ctx.model.typesOf(kind);
  const groups = new Map();
  for (const t of types) {
    const wf = wfm.workflowFor(t);
    if (!wf) continue;
    if (!groups.has(wf.key)) groups.set(wf.key, { wf, types: [] });
    groups.get(wf.key).types.push(t);
  }
  return (raw) => {
    const f = fold(String(raw)).trim();
    const parts = [];
    for (const { wf, types: ts } of groups.values()) {
      const target = wf.states.filter((s) =>
        [s.key, s.name, s.nameEn].filter(Boolean).some((n) => fold(n).trim() === f),
      );
      if (!target.length) continue;
      const keys = new Set(target.map((s) => s.key));
      const all = wf.states.map((s) => s.key);
      const side = (approved) => {
        const status = approved ? 'Approved' : 'Pending';
        const stored = all.filter((k) =>
          keys.has(effectiveState(wf, { workflowState: k, approvalStatus: status })?.key),
        );
        const nullHit = keys.has(effectiveState(wf, { workflowState: null, approvalStatus: status })?.key);
        const c = [];
        if (stored.length) c.push(S`e."workflowState" = ANY(${arr(stored)})`);
        if (nullHit) c.push(S`(e."workflowState" IS NULL OR NOT (e."workflowState" = ANY(${arr(all)})))`);
        if (!c.length) return S`FALSE`;
        const a = approved ? S`e."approvalStatus" = 'Approved'` : S`e."approvalStatus" IS DISTINCT FROM 'Approved'`;
        return S`(${a} AND (${Prisma.join(c, ' OR ')}))`;
      };
      parts.push(S`(e.type = ANY(${arr(ts)}) AND (${side(true)} OR ${side(false)}))`);
    }
    return parts.length ? S`(${Prisma.join(parts, ' OR ')})` : S`FALSE`;
  };
}

/** Cozulemeyen bag tipi -> konumlu hata; tip / durum degeri cozulemezse uyari. */
function checkResolved(node, ctx, resolved, warnings) {
  if (!node) return;
  for (const c of node.items || []) checkResolved(c, ctx, resolved, warnings);
  if (node.item) checkResolved(node.item, ctx, resolved, warnings);
  if (node.kind === 'pred') {
    const lt = node.p.key === 'linked' ? node.args[0] : node.p.key === 'linkedTo' ? node.args[1] : null;
    if (lt && !resolved.linkTypes.get(lt.value))
      throw new QueryError('QUERY_BAD_VALUE', `Bilinmeyen bağlantı türü: "${lt.value}".`, {
        position: lt.pos,
        length: lt.end - lt.pos,
        found: lt.value,
        expected: ctx.model.linkTypes.map((t) => t.key),
      });
    if (node.p.key === 'linkedTo' && !(resolved.codes.get(node.args[0].value) || []).length)
      warnings.push({
        code: 'QUERY_UNKNOWN_VALUE',
        message: `"${node.args[0].value}" kodlu görünür bir öğe yok.`,
        position: node.args[0].pos,
      });
    const bl = node.p.key === 'inBaseline' || (node.p.key === 'changedSince' && !node.since) ? node.args[0] : null;
    if (bl && !(resolved.baselines.get(bl.value) || []).length)
      warnings.push({ code: 'QUERY_UNKNOWN_VALUE', message: `"${bl.value}" adlı baseline yok.`, position: bl.pos });
  }
  const values = node.kind === 'cmp' ? [node.value] : node.kind === 'in' ? node.values : [];
  if (values.length && ['=', '!='].includes(node.op ?? '=')) {
    for (const v of values) {
      const k = node.f.key;
      let missing = false;
      if (k === 'type') missing = !ctx.resolveType(v.value).length;
      else if (node.f.kind === 'user') missing = !resolved.users.get(v.value)?.ids.length;
      else if (k === 'document') missing = !(resolved.documents.get(v.value) || []).length;
      else if (k === 'component') missing = !(resolved.components.get(v.value) || []).length;
      if (missing)
        warnings.push({
          code: 'QUERY_UNKNOWN_VALUE',
          message: `"${v.value}" değeri bu alan için bilinmiyor; eşleşen kayıt yok.`,
          position: v.pos,
        });
    }
  }
}

/** Ayristir + cozumle + derle. */
export async function buildQuery(req, entity, text) {
  const ctx = await queryContext(req, entity);
  const attrKeys = ctx.attrDefs.map((d) => d.key);
  const { node, needs, warnings, normalized } = prepareQuery(text, entity, { attrKeys: ['priority', ...attrKeys] });
  const docTypes = entity === 'document' ? await prisma.documentType.findMany({ where: { projectId: ctx.pid } }) : [];
  const resolved = {
    users: await resolveUsers(ctx, needs.users),
    documents: await resolveDocuments(ctx, needs.documents),
    sections: await resolveSections(ctx, needs.sections),
    components: await resolveComponents(ctx, needs.components),
    codes: await resolveItemCodes(ctx, needs.codes),
    baselines: await resolveBaselines(ctx, needs.baselines),
    linkTypes: resolveLinkTypes(ctx, needs.linkTypes),
  };
  ctx.resolved = resolved;
  ctx.resolveType = typeResolver(ctx, docTypes);
  ctx.resolveEnum = enumResolver();
  ctx.lifecycleSql =
    entity === 'requirement' || entity === 'testcase'
      ? lifecycleCompiler(ctx, await getWorkflowModel(prisma, ctx.pid))
      : () => S`FALSE`;
  checkResolved(node, ctx, resolved, warnings);
  const where = compile(node, ctx);
  return { ctx, node, where, warnings, normalized };
}

// ---------------------------------------------------------------------------
//  Siralama (beyaz liste) ve sayfalama
// ---------------------------------------------------------------------------
function orderSql(ctx, sortRaw) {
  let field = 'code';
  let dir = 'asc';
  if (typeof sortRaw === 'string' && sortRaw) {
    dir = sortRaw.startsWith('-') ? 'desc' : 'asc';
    field = sortRaw.replace(/^[-+]/, '');
  } else if (sortRaw && typeof sortRaw === 'object') {
    field = String(sortRaw.field || 'code');
    dir = sortRaw.dir === 'desc' ? 'desc' : 'asc';
  }
  const D = R(dir === 'desc' ? 'DESC' : 'ASC');
  const N = R(dir === 'desc' ? 'NULLS LAST' : 'NULLS FIRST');
  const f = lookupField(field);
  if (!f || !f.entities.includes(ctx.entity)) throw bad(`Bu alana göre sıralanamaz: ${field}.`, 400, 'QUERY_BAD_SORT');
  const codeCol = ctx.entity === 'defect' || ctx.entity === 'document' ? R('e.code') : R('e.text_id');
  let expr;
  switch (f.key) {
    case 'code':
      return {
        sql: S`regexp_replace(${codeCol}, '[0-9]+$', '') ${D}, NULLIF(substring(${codeCol} from '([0-9]+)$'), '')::numeric ${D} ${N}, ${codeCol} ${D}, e.id ASC`,
        sort: { field: 'code', dir },
      };
    case 'title':
      expr = sqlFold(ctx.entity === 'glossary' ? R('e.term') : R('e.title'));
      break;
    case 'type':
      expr = ctx.entity === 'document' ? R('e."typeKey"') : R('e.type');
      break;
    case 'field':
      expr = sqlFold(R('e.field'));
      break;
    case 'verification':
    case 'status':
      expr = ctx.entity === 'document' ? documentStatusSql(R('e')) : R('e.status');
      break;
    case 'approval':
      expr = R('e."approvalStatus"');
      break;
    case 'verdict':
      expr = R('e."verificationStatus"');
      break;
    case 'severity':
      expr = S`array_position(ARRAY['critical','major','minor','trivial']::text[], e.severity)`;
      break;
    case 'created':
      expr = R('e."createdAt"');
      break;
    case 'updated':
      expr = R('e."updatedAt"');
      break;
    case 'version':
      expr = R('e.version');
      break;
    case 'clearance':
      expr = R('e."clearanceLevel"');
      break;
    case 'priority':
    case 'attr':
      expr = S`(e.attributes ->> ${f.attrKey})`;
      break;
    case 'quality.score':
      expr = S`(SELECT q.score FROM "QualityResult" q WHERE q."projectId" = ${ctx.pid} AND q."entityType" = ${ctx.entity} AND q."entityId" = e.id AND q."clearanceLevel" <= ${ctx.level})`;
      break;
    default:
      throw bad(`Bu alana göre sıralanamaz: ${field}.`, 400, 'QUERY_BAD_SORT');
  }
  return {
    sql: S`${expr} ${D} ${N}, e.id ASC`,
    sort: { field: f.key === 'attr' ? `attr.${f.attrKey}` : f.key, dir },
  };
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
  if (!Number.isInteger(o) || o < 0 || o > 1_000_000) throw bad('cursor geçersiz.', 400, 'QUERY_BAD_CURSOR');
  return o;
}

/** Yerel statement_timeout ile salt okunur calistirma; asim -> QUERY_TIMEOUT. */
export async function runTimed(fn, timeoutMs = QUERY_LIMITS.timeoutMs) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${Math.max(100, Math.floor(timeoutMs))}`);
        return fn(tx);
      },
      { maxWait: 10000, timeout: timeoutMs + 10000 },
    );
  } catch (e) {
    if (e?.code === 'QUERY_TIMEOUT') throw e;
    const text = `${e?.message || ''} ${e?.meta?.code || ''} ${e?.meta?.message || ''}`;
    if (/57014|statement timeout|canceling statement/i.test(text))
      throw bad(
        `Sorgu ${Math.round(timeoutMs / 1000)} saniyede tamamlanamadı; koşulları daraltın.`,
        422,
        'QUERY_TIMEOUT',
      );
    // Gecersiz tarih / zaman (22007, 22008) ya da karakter (22021): kullanici degeri -> 400.
    if (
      /\b(22007|22008|22021)\b/.test(text) ||
      /invalid input syntax for type (timestamp|date)|date\/time field value out of range|invalid byte sequence/i.test(
        text,
      )
    )
      throw bad('Sorgudaki bir değer işlenemedi (geçersiz tarih ya da karakter).', 400, 'QUERY_BAD_VALUE');
    throw e;
  }
}

// ---------------------------------------------------------------------------
//  Satir bicimi (liste uclariyla ayni)
// ---------------------------------------------------------------------------
/**
 * Satir supheli sayaclari: GET /requirements, GET /requirements/:id (server.js
 * withSuspectCounts bunu cagirir), /query satirlari ve GET /suspects?itemId= `counts` ile AYNI
 * kural. Yalniz okuyanin gorebildigi supheli baglar sayilir: bag etiketi <= seviye ve iki ucu
 * da gorunur (ayni proje, cop disi, etiket <= seviye, tipi okunabilir; sozluk terimi cop
 * disi). Okunamayan / gizli / copteki uca giden bag ne sayida ne `needsReview`de gorunur.
 * Yalniz bu satirlarin baglari, tek toplu ham SQL (kendi gizlilik kosullariyla).
 */
export async function visibleSuspectCounts(req, pid, ids) {
  const counts = new Map();
  if (!ids?.length) return counts;
  const perms = await userPermissions(prisma, req);
  const ctx = {
    pid,
    level: currentClearance() ?? 1,
    reqTypes: allowedTypes(perms, 'read', 'requirement'),
    testTypes: allowedTypes(perms, 'read', 'testcase'),
  };
  // Tek dizi parametresi (satir sayisindan bagimsiz; on binlerce satirda parametre siniri yok).
  const I = S`${ids.map(String)}::text[]`;
  const links =
    await prisma.$queryRaw`SELECT l."fromId", l."toId", l.type, l."isSuspect", l."suspectFromSource", l."suspectFromTarget"
    FROM "TraceabilityLink" l
    WHERE l."projectId" = ${pid} AND l."isSuspect" = TRUE AND l."clearanceLevel" <= ${ctx.level}
      AND (l."fromId" = ANY(${I}) OR l."toId" = ANY(${I}))
      AND ${visibleLinkEnd(R('l."fromId"'), ctx)} AND ${visibleLinkEnd(R('l."toId"'), ctx)}`;
  const verification = currentModel().verificationLinkTypes;
  const bump = (id, k) => {
    if (!counts.has(id)) counts.set(id, { fromChildren: 0, fromParent: 0, verifies: 0, linked: 0 });
    counts.get(id)[k] += 1;
  };
  for (const l of links) {
    const dir = suspectDirection(l);
    if (l.type === TREE_LINK_TYPE) {
      if (dir === 'target' || dir === 'both') bump(l.fromId, 'fromChildren');
      if (dir === 'source' || dir === 'both') bump(l.toId, 'fromParent');
    } else if (verification.includes(l.type)) {
      bump(l.fromId, 'verifies');
    } else {
      // Ozel bag tiplerinin supheliligi de satira sayilir: degismeyen (incelemesi gereken) uc sayar.
      if (dir === 'target' || dir === 'both') bump(l.fromId, 'linked');
      if (dir === 'source' || dir === 'both') bump(l.toId, 'linked');
    }
  }
  return counts;
}

export async function shapeRows(entity, pid, ids, req) {
  if (!ids.length) return [];
  const order = new Map(ids.map((id, i) => [id, i]));
  const sortBy = (rows) => rows.sort((a, b) => order.get(a.id) - order.get(b.id));
  if (entity === 'requirement') {
    const rows = sortBy(await prisma.requirement.findMany({ where: { projectId: pid, id: { in: ids } } }));
    const shaped = await withAssigneeIdsAll(prisma, 'requirement', flattenAll(rows));
    const counts = await visibleSuspectCounts(req, pid, ids);
    return shaped.map((r) => {
      const c = counts.get(r.id) || { fromChildren: 0, fromParent: 0, verifies: 0, linked: 0 };
      return { ...r, suspect: c, suspectUp: c.fromChildren, needsReview: c.fromChildren + c.fromParent + c.linked > 0 };
    });
  }
  if (entity === 'testcase') {
    const rows = sortBy(await prisma.testCase.findMany({ where: { projectId: pid, id: { in: ids } } }));
    return withAssigneeIdsAll(prisma, 'testcase', flattenAll(rows));
  }
  if (entity === 'defect') {
    const rows = sortBy(
      await prisma.defect.findMany({ where: { projectId: pid, id: { in: ids } }, include: { links: true } }),
    );
    return rows.map((d) => ({
      id: d.id,
      code: d.code,
      title: d.title,
      description: d.description,
      severity: d.severity,
      status: d.status,
      resolution: d.resolution,
      externalRef: d.externalRef,
      testRunId: d.testRunId,
      testCaseId: d.testCaseId,
      cycleId: d.cycleId,
      stepIndex: d.stepIndex,
      assigneeId: d.assigneeId,
      clearanceLevel: d.clearanceLevel,
      version: d.version,
      createdBy: d.createdBy,
      createdByName: d.createdByName,
      closedAt: d.closedAt,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      links: (d.links || []).map((l) => ({ id: l.id, entityType: l.entityType, entityId: l.entityId, kind: l.kind })),
    }));
  }
  if (entity === 'glossary')
    return sortBy(await prisma.glossaryTerm.findMany({ where: { projectId: pid, deletedAt: null, id: { in: ids } } }));
  const docs = sortBy(
    await prisma.document.findMany({
      where: { projectId: pid, id: { in: ids } },
      include: { component: { select: { id: true, name: true } } },
    }),
  );
  const guards = await qdmsGuardsFor(prisma, ids);
  return docs.map((d) =>
    documentView(d, {
      componentName: d.component?.name ?? null,
      displayStatus: documentStatusOf(d, guards.get(d.id)),
    }),
  );
}

/** columns: ['text_id','title','attr:priority', ...] -> satirlar bu anahtarlara indirgenir (id her zaman). */
function project(rows, columns) {
  if (!Array.isArray(columns) || !columns.length) return rows;
  const keys = columns.map((c) => String(c)).slice(0, 80);
  return rows.map((r) => {
    const o = { id: r.id };
    for (const k of keys) {
      if (k.startsWith('attr:') || k.startsWith('attr.')) o[k] = r.attributes?.[k.slice(5)] ?? null;
      else if (k in r) o[k] = r[k];
    }
    return o;
  });
}

// ---------------------------------------------------------------------------
//  Sema (otomatik tamamlama)
// ---------------------------------------------------------------------------
const OPERATORS = {
  text: ['=', '!=', '~', '!~', 'in', 'is empty', 'is not empty'],
  enum: ['=', '!=', '~', 'in'],
  number: ['=', '!=', '>', '>=', '<', '<=', 'in'],
  date: ['=', '!=', '>', '>=', '<', '<='],
  user: ['=', '!=', '~', 'in', 'is empty', 'is not empty'],
  ref: ['=', '!=', '~', 'in', 'is empty', 'is not empty'],
  attr: ['=', '!=', '~', '!~', '>', '>=', '<', '<=', 'in', 'is empty', 'is not empty'],
};

async function schemaValues(ctx) {
  const pid = ctx.pid;
  const kind = ctx.entity === 'testcase' ? 'test' : 'requirement';
  const values = {};
  if (ctx.entity === 'requirement' || ctx.entity === 'testcase') {
    values.type = ctx.model.itemTypes
      .filter((t) => t.kind === kind && (ctx.entity === 'requirement' ? ctx.reqTypes : ctx.testTypes).includes(t.key))
      .map((t) => ({
        value: t.key,
        label: { tr: t.nameTr, en: t.nameEn },
        prefix: t.prefix || null,
        active: t.isActive,
      }));
    values.status = Object.values(STATUS).map((v) => ({ value: v }));
    if (ctx.entity === 'requirement') values.verification = values.status;
    const fields =
      await prisma.$queryRaw`SELECT DISTINCT e.field AS v FROM ${R(`"${TABLE[ctx.entity]}"`)} e WHERE ${baseWhere(ctx)} AND btrim(COALESCE(e.field, '')) <> '' ORDER BY e.field LIMIT 200`;
    values.field = fields.map((x) => ({ value: x.v }));
    values.approval = [
      { value: 'Pending', label: { tr: 'Bekliyor', en: 'Pending' } },
      { value: 'Approved', label: { tr: 'Onaylı', en: 'Approved' } },
    ];
    if (ctx.entity === 'testcase') values.verdict = VERIFICATION_STATUSES.map((v) => ({ value: v }));
    const wfm = await getWorkflowModel(prisma, pid);
    const seen = new Map();
    for (const w of wfm.workflows)
      for (const s of w.states || [])
        if (!seen.has(s.key)) seen.set(s.key, { value: s.key, label: { tr: s.name, en: s.nameEn || s.name } });
    values.lifecycle = [...seen.values()];
    values.priority = optionsOf(ctx.attrDefs.find((d) => d.key === 'priority'));
  }
  if (ctx.entity === 'defect') {
    values.status = DEFECT_STATUSES.map((v) => ({ value: v }));
    values.severity = DEFECT_SEVERITIES.map((v) => ({ value: v }));
    values.cycle = (
      await prisma.testCycle.findMany({
        where: { projectId: pid, clearanceLevel: { lte: ctx.level }, plan: { clearanceLevel: { lte: ctx.level } } },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 500,
      })
    ).map((c) => ({ value: c.id, id: c.id, label: c.name }));
  }
  if (ctx.entity === 'document') {
    const types = await filterReadableTypes(
      prisma,
      pid,
      await prisma.documentType.findMany({ where: { projectId: pid }, orderBy: { sortIndex: 'asc' } }),
    );
    values.type = types.map((t) => ({ value: t.key, label: { tr: t.name, en: t.name } }));
    values.status = ['draft', 'in_review', 'approved', 'released', 'obsolete'].map((v) => ({ value: v }));
  }
  if (ctx.entity !== 'glossary') values.clearance = Array.from({ length: ctx.level }, (_, i) => ({ value: i + 1 }));
  values.assignee = (await projectUsers(pid))
    .filter((u) => u.isActive !== false)
    .map((u) => ({ value: u.username, id: u.id, label: (u.name || '').trim() || u.username }));
  values.assignee.unshift({ value: 'me', label: { tr: 'ben', en: 'me' } });
  values.author = values.assignee;
  if (ctx.entity === 'glossary') delete values.assignee;
  if (ctx.entity === 'requirement' || ctx.entity === 'testcase') {
    values.document = (
      await prisma.document.findMany({
        where: { projectId: pid },
        select: { id: true, code: true, title: true },
        take: 500,
      })
    ).map((d) => ({ value: d.code, id: d.id, label: d.title }));
    values.linkTypes = ctx.model.linkTypes.map((t) => ({
      value: t.key,
      label: { tr: t.forwardNameTr || t.key, en: t.forwardNameEn || t.key },
      active: t.isActive,
    }));
    values.baselines = (
      await prisma.projectSnapshot.findMany({
        where: { projectId: pid, isBaseline: true },
        select: { id: true, name: true, label: true, scope: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      })
    ).map((s) => ({ value: s.name, id: s.id, label: s.label || s.name, scope: s.scope, createdAt: s.createdAt }));
  }
  if (ctx.entity === 'requirement' || ctx.entity === 'document')
    values.component = (
      await prisma.component.findMany({ where: { projectId: pid }, select: { id: true, name: true }, take: 500 })
    ).map((c) => ({ value: c.name, id: c.id }));
  return values;
}
function optionsOf(def) {
  const opts = def?.options;
  if (!Array.isArray(opts)) return [];
  return opts.map((o) =>
    typeof o === 'object' && o ? { value: o.value ?? o.label, label: o.label ?? o.value } : { value: o },
  );
}

// ---------------------------------------------------------------------------
//  Yonlendirici
// ---------------------------------------------------------------------------
async function runQuery(req, b) {
  const t0 = Date.now();
  const entity = entityOf(b.entity);
  const text = typeof b.q === 'string' ? b.q : b.q == null ? '' : null;
  if (text === null) throw bad('q metin olmalı.', 400, 'QUERY_SYNTAX');
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(b.limit, 10) || DEFAULT_LIMIT));
  const offset = decodeCursor(b.cursor);
  const { ctx, node, where, warnings, normalized } = await buildQuery(req, entity, text);
  const order = orderSql(ctx, b.sort);
  const table = R(`"${TABLE[entity]}"`);
  const timeoutMs = QUERY_LIMITS.timeoutMs;
  // Sayfa + (bos sayfada) toplam AYNI transaction ve AYNI sure butcesi icinde: sayim
  // baglantiyi ayrica bir sure daha tutmaz; butce biterse QUERY_TIMEOUT.
  const { rows, total } = await runTimed(async (tx) => {
    const page = await tx.$queryRaw`SELECT e.id, count(*) OVER () AS total FROM ${table} e
          WHERE ${baseWhere(ctx)} AND ${where}
          ORDER BY ${order.sql} LIMIT ${limit} OFFSET ${offset}`;
    if (page.length || offset === 0) return { rows: page, total: page.length ? Number(page[0].total) : 0 };
    const left = timeoutMs - (Date.now() - t0);
    if (left < 100)
      throw bad(
        `Sorgu ${Math.round(timeoutMs / 1000)} saniyede tamamlanamadı; koşulları daraltın.`,
        422,
        'QUERY_TIMEOUT',
      );
    await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${Math.max(100, Math.floor(left))}`);
    const [c] = await tx.$queryRaw`SELECT count(*)::int AS n FROM ${table} e WHERE ${baseWhere(ctx)} AND ${where}`;
    return { rows: page, total: c?.n ?? 0 };
  }, timeoutMs);
  const ms = Date.now() - t0;
  const shaped = await shapeRows(
    entity,
    ctx.pid,
    rows.map((x) => x.id),
    req,
  );
  return {
    entity,
    query: { text, normalized, tree: publicTree(node) },
    warnings,
    rows: project(shaped, b.columns),
    total,
    limit,
    nextCursor: offset + rows.length < total ? encodeCursor(offset + limit) : null,
    sort: order.sort,
    highlight: { terms: textTerms(node) },
    stats: { ms, queryMs: ms, totalMs: Date.now() - t0 },
  };
}

/** Same authorization, query slots, compiler, deadline and row shape for every query caller. */
export const executeQuery = (req, res, body = {}) => withQuerySlot(req, res, () => runQuery(req, body));

function schemaFields(entity, attrDefs) {
  const fields = FIELDS.filter((f) => f.entities.includes(entity)).map((f) => ({
    key: f.key,
    aliases: f.aliases,
    kind: f.kind,
    label: f.label,
    operators: OPERATORS[f.kind],
    sortable: !['description', 'assignee', 'author', 'document', 'section', 'component', 'cycle'].includes(f.key),
  }));
  for (const d of attrDefs)
    fields.push({
      key: `attr.${d.key}`,
      aliases: [`öznitelik.${d.key}`],
      kind: 'attr',
      label: { tr: d.label || d.key, en: d.label || d.key },
      operators: OPERATORS.attr,
      attributeType: d.dataType,
      sortable: true,
    });
  return fields;
}

function schemaPredicates(entity) {
  return PREDICATES.filter((p) => p.entities.includes(entity)).map((p) => ({
    key: p.key,
    aliases: p.aliases,
    args: p.args,
    label: p.label,
    negatable: p.key.startsWith('has:') ? `no:${p.key.slice(4)}` : null,
  }));
}

/** Schema descriptors for translation. The interactive schema's project values stay in GITSIS. */
export async function queryPromptSchema(req, subject) {
  const entity = entityOf(subject);
  const ctx = await queryContext(req, entity);
  return {
    entity,
    fields: schemaFields(entity, ctx.attrDefs.slice(0, 50)).map(({ key, kind, operators, attributeType }) => ({
      key,
      kind,
      operators,
      ...(attributeType ? { attributeType } : {}),
    })),
    predicates: schemaPredicates(entity).map(({ key, args, negatable }) => ({ key, args, negatable })),
  };
}

export function queryRouter() {
  const r = express.Router({ mergeParams: true });

  r.post(
    '/query',
    qwrap(async (req, res) => {
      const result = await executeQuery(req, res, req.body || {});
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );

  r.post(
    '/query/validate',
    wrap((req, res) =>
      withQuerySlot(
        req,
        res,
        async () => {
          const b = req.body || {};
          const entity = entityOf(b.entity);
          const text = typeof b.q === 'string' ? b.q : '';
          try {
            const { node, warnings, normalized } = await buildQuery(req, entity, text);
            res.json({ valid: true, entity, normalized, tree: publicTree(node), warnings, error: null });
          } catch (e) {
            if (!(e instanceof QueryError)) throw e;
            res.json({ valid: false, entity, normalized: null, tree: null, warnings: [], error: e.toJSON() });
          }
        },
        'validate',
      ),
    ),
  );

  r.get(
    '/query/schema',
    wrap(async (req, res) => {
      const entity = entityOf(req.query.entity);
      const ctx = await queryContext(req, entity);
      res.json({
        entity,
        fields: schemaFields(entity, ctx.attrDefs),
        predicates: schemaPredicates(entity),
        keywords: {
          and: ['AND', 'VE'],
          or: ['OR', 'VEYA'],
          not: ['NOT', 'DEĞİL', '-<sözcük>'],
          in: ['in', 'içinde'],
          contains: ['~', 'contains', 'içerir'],
          empty: ['is empty', 'is not empty', 'boş', 'boş değil'],
          dates: [
            'YYYY-MM-DD',
            'YYYY-MM-DDTHH:MM:SSZ',
            '-7d',
            '-2w',
            '-3m',
            '-1y',
            '-12h',
            'today',
            'bugün',
            'yesterday',
            'dün',
            'now',
          ],
          users: ['me', 'ben', '<kullanıcı adı>', '"<ad soyad>"'],
        },
        values: await schemaValues(ctx),
        limits: QUERY_LIMITS,
        examples:
          entity === 'glossary'
            ? [
                { tr: 'terim ~ katalog VE tanım IS NOT EMPTY', en: 'term ~ catalog AND definition IS NOT EMPTY' },
                { tr: 'yazar = ben VE güncelleme >= -7d', en: 'author = me AND updated >= -7d' },
              ]
            : [
                {
                  tr: 'güncelleme >= -7d',
                  en: 'updated >= -7d',
                },
                {
                  tr: 'atanan = ben VE değişiklik >= -7d VE no:tests',
                  en: 'assignee = me AND updated >= -7d AND no:tests',
                },
                { tr: 'attr.priority = High VEYA şüpheli', en: 'attr.priority = High OR suspect' },
                { tr: 'linkedTo(SYS-012) VE kalite.puan < 60', en: 'linkedTo(SYS-012) AND quality.score < 60' },
                { tr: 'belge = SSS-001 VE bölüm = 2.1', en: 'document = SSS-001 AND section = 2.1' },
                { tr: '"sıcaklık kontrolü" -taslak', en: '"temperature control" -draft' },
              ],
      });
    }),
  );

  r.get(
    '/query/suggest',
    qwrap(async (req, res) => {
      const entity = entityOf(req.query.entity);
      const ctx = await queryContext(req, entity);
      const fieldName = String(req.query.field || '');
      assertNoControlChars(fieldName, 'field');
      assertNoControlChars(req.query.prefix, 'prefix');
      const prefix = fold(String(req.query.prefix || ''))
        .trim()
        .slice(0, 100);
      const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
      const f = lookupField(fieldName);
      const special = ['linked', 'linkedTo', 'inBaseline', 'changedSince', 'inComponent'].includes(fieldName)
        ? fieldName
        : null;
      if (
        (!f && !special) ||
        (f && !f.entities.includes(entity)) ||
        (special && !PREDICATES.find((p) => p.key === special)?.entities.includes(entity))
      )
        throw new QueryError('QUERY_UNKNOWN_FIELD', `Bilinmeyen alan: "${fieldName}".`, {
          position: 0,
          found: fieldName,
        });
      const starts = (s) => !prefix || fold(String(s ?? '')).includes(prefix);
      let values;
      if (special === 'linkedTo' || (f && f.key === 'code')) {
        const like = `${likeEscape(prefix)}%`;
        const table = R(`"${TABLE[entity === 'defect' || entity === 'document' ? 'requirement' : entity]}"`);
        const codeRows =
          special === 'linkedTo'
            ? await prisma.$queryRaw`
              (SELECT text_id AS code, title, 'requirement' AS "entityType", id FROM "Requirement" WHERE "projectId" = ${ctx.pid}
                AND "deletedAt" IS NULL AND "clearanceLevel" <= ${ctx.level} AND type = ANY(${arr(ctx.reqTypes)})
                AND ${sqlFold(R('text_id'))} LIKE ${like} ESCAPE '\\' ORDER BY text_id LIMIT ${limit})
              UNION ALL
              (SELECT text_id, title, 'testcase', id FROM "TestCase" WHERE "projectId" = ${ctx.pid}
                AND "deletedAt" IS NULL AND "clearanceLevel" <= ${ctx.level} AND type = ANY(${arr(ctx.testTypes)})
                AND ${sqlFold(R('text_id'))} LIKE ${like} ESCAPE '\\' ORDER BY text_id LIMIT ${limit})`
            : entity === 'defect' || entity === 'document'
              ? await prisma.$queryRaw`SELECT e.code, e.title, ${entity} AS "entityType", e.id FROM ${R(`"${TABLE[entity]}"`)} e
                  WHERE ${baseWhere(ctx)} AND ${sqlFold(R('e.code'))} LIKE ${like} ESCAPE '\\' ORDER BY e.code LIMIT ${limit}`
              : entity === 'glossary'
                ? await prisma.$queryRaw`SELECT e.text_id AS code, e.term AS title, ${entity} AS "entityType", e.id FROM ${table} e
                    WHERE ${baseWhere(ctx)} AND ${sqlFold(R('e.text_id'))} LIKE ${like} ESCAPE '\\' ORDER BY e.text_id LIMIT ${limit}`
                : await prisma.$queryRaw`SELECT e.text_id AS code, e.title, ${entity} AS "entityType", e.id FROM ${table} e
                  WHERE ${baseWhere(ctx)} AND ${sqlFold(R('e.text_id'))} LIKE ${like} ESCAPE '\\' ORDER BY e.text_id LIMIT ${limit}`;
        values = codeRows
          .slice(0, limit)
          .map((x) => ({ value: x.code, label: x.title, id: x.id, entityType: x.entityType }));
      } else {
        const all = await schemaValues(ctx);
        const key =
          special === 'linked'
            ? 'linkTypes'
            : special === 'inBaseline' || special === 'changedSince'
              ? 'baselines'
              : special === 'inComponent'
                ? 'component'
                : f.key;
        if (f && (f.kind === 'attr' || key === 'priority')) {
          const attrKey = f.attrKey;
          const def = ctx.attrDefs.find((d) => d.key === attrKey);
          values = optionsOf(def);
          if (!values.length) {
            const table = R(`"${TABLE[entity]}"`);
            const rows = await prisma.$queryRaw`SELECT DISTINCT (e.attributes ->> ${attrKey}) AS v FROM ${table} e
              WHERE ${baseWhere(ctx)} AND e.attributes ? ${attrKey} AND jsonb_typeof(e.attributes -> ${attrKey}) IN ('string','number','boolean')
                AND NOT starts_with(e.attributes ->> ${attrKey}, ${TAD_RICH})
              LIMIT 200`;
            values = rows.filter((x) => x.v != null && x.v !== '').map((x) => ({ value: x.v }));
          }
        } else values = all[key] || [];
        values = values
          .filter(
            (v) =>
              starts(v.value) || starts(typeof v.label === 'object' ? v.label?.tr : v.label) || starts(v.label?.en),
          )
          .slice(0, limit);
      }
      res.json({ entity, field: special || (f.kind === 'attr' ? `attr.${f.attrKey}` : f.key), prefix, values });
    }),
  );

  // Komut paleti: kod -> kimlik, tur, baslik (toplu; gizlilik + okuma izni + cop SQL'de).
  r.get(
    '/resolve-codes',
    wrap(async (req, res) => {
      const raw = Array.isArray(req.query.codes) ? req.query.codes.join(',') : String(req.query.codes ?? '');
      const codes = [
        ...new Set(
          raw
            .split(/[,\s]+/)
            .map((c) => c.trim())
            .filter(Boolean),
        ),
      ];
      if (!codes.length) throw bad('codes zorunlu.', 400, 'INVALID_FIELD');
      assertNoControlChars(raw, 'codes');
      if (codes.length > MAX_CODES) throw bad(`En fazla ${MAX_CODES} kod çözülebilir.`, 400, 'TOO_MANY_CODES');
      const pid = req.params.pid;
      const perms = await userPermissions(prisma, req);
      const level = currentClearance() ?? 1;
      const reqTypes = allowedTypes(perms, 'read', 'requirement');
      const testTypes = allowedTypes(perms, 'read', 'testcase');
      const general = permits(perms, 'read', null);
      const folded = codes.map((c) => fold(c));
      const F = arr(folded);
      const rows = await prisma.$queryRaw`
        SELECT 'requirement' AS "entityType", id, text_id AS code, title, type, "clearanceLevel" FROM "Requirement"
          WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "clearanceLevel" <= ${level} AND type = ANY(${arr(reqTypes)})
            AND ${sqlFold(R('text_id'))} = ANY(${F})
        UNION ALL
        SELECT 'testcase', id, text_id, title, type, "clearanceLevel" FROM "TestCase"
          WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "clearanceLevel" <= ${level} AND type = ANY(${arr(testTypes)})
            AND ${sqlFold(R('text_id'))} = ANY(${F})
        UNION ALL
        SELECT 'glossary', id, text_id, term, 'glossary', 1 FROM "GlossaryTerm"
          WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND ${general} AND ${sqlFold(R('text_id'))} = ANY(${F})
        UNION ALL
        SELECT 'document', id, code, title, "typeKey", "clearanceLevel" FROM "Document"
          WHERE "projectId" = ${pid} AND "clearanceLevel" <= ${level} AND ${general} AND ${sqlFold(R('code'))} = ANY(${F})
        UNION ALL
        SELECT 'defect', d.id, d.code, d.title, d.severity, d."clearanceLevel" FROM "Defect" d
          WHERE d."projectId" = ${pid} AND d."clearanceLevel" <= ${level} AND ${testTypes.length > 0}
            AND (d."testCaseId" IS NULL OR EXISTS (SELECT 1 FROM "TestCase" dt WHERE dt.id = d."testCaseId" AND dt."deletedAt" IS NULL
              AND dt."clearanceLevel" <= ${level} AND dt.type = ANY(${arr(testTypes)})))
            AND ${sqlFold(R('d.code'))} = ANY(${F})
        UNION ALL
        SELECT 'changeRequest', c.id, c.code, c.title, c.status, c."clearanceLevel" FROM "ChangeRequest" c
          WHERE c."projectId" = ${pid} AND c."clearanceLevel" <= ${level} AND c."deletedAt" IS NULL AND ${general}
            AND gitsis_revision_header_visible(${pid},c.id,${req.auth.userId},${level}::int)
            AND ${sqlFold(R('c.code'))} = ANY(${F})`;
      const items = [];
      const found = new Set();
      for (const c of codes) {
        const f = fold(c);
        for (const x of rows.filter((y) => fold(y.code) === f)) {
          items.push({ code: x.code, query: c, id: x.id, entityType: x.entityType, title: x.title, type: x.type });
          found.add(c);
        }
      }
      res.set('Cache-Control', 'no-store').json({ items, missing: codes.filter((c) => !found.has(c)) });
    }),
  );

  return r;
}
