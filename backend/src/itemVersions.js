import { maskVersionSources } from './whatIfPublication.js';
// ============================================================================
//  itemVersions.js — 5a (IP-5.2): oge surum gecmisi, iki surum farki ve
//  "eski surume don".
//
//  Yollar (/api/projects/:pid altinda):
//    GET  /requirements/:id/versions                 surum listesi (+ eski kismi gecmis)
//    GET  /requirements/:id/versions/diff?from=&to=  kelime duzeyi fark
//    GET  /requirements/:id/versions/:version        o surumun tam icerigi
//    POST /requirements/:id/revert                   { toVersion, reason, expectedVersion? }
//    (ayni dortlu /testcases/:id/... ve /spec-documents/:docId/nodes/:nodeId/... icin)
//
//  Surum kaydini (ItemVersion) veritabani tetikleyicisi yazar (versionMeta.js).
//  "Eski surume don" gecmisi YENIDEN YAZMAZ: eski icerik NORMAL guncelleme yolundan
//  (itemUpdaters.js: dogrulama, onay kilidi 403, duzenleme kilidi 423, iyimser
//  surum 409, gecmis, oy sifirlama, supheli isaretleme, denetim) YENI bir surum
//  olarak yazilir; surum kaydinda `revertedFromVersion` ve `source:'revert'` olur.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, projectTx, actorOf, audit, assertPerm, reasonOf } from './chainCommon.js';
import { componentKeyOf } from './dataModel.js';
import { listDefs } from './attributes.js';
import { itemUpdater } from './itemUpdaters.js';
import { contentOf, sameValue, stable, CONTENT_FIELDS, TEXT_FIELDS } from './docBaselineCapture.js';
import { richWordDiff } from './richDiff.js';
import { wordDiff } from './wordDiff.js';

export const VERSION_KINDS = ['requirement', 'testcase', 'documentNode'];
// Eski (5a oncesi) RequirementHistory satirinda OLMAYAN alanlar.
export const LEGACY_MISSING_FIELDS = [
  'plannedVerificationMethod',
  'componentId',
  'parentId',
  'clearanceLevel',
  'partNo',
  'sourceDocumentId',
  'sourceQuote',
  'assignees',
];
const LIST_MAX = 500;

async function actorNames(ids) {
  const wanted = [...new Set(ids.filter((x) => typeof x === 'string' && x))];
  const out = new Map();
  if (!wanted.length) return out;
  for (const u of await prisma.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } }))
    out.set(u.id, u.name);
  const missing = wanted.filter((id) => !out.has(id));
  if (missing.length)
    for (const t of await prisma.userTombstone.findMany({
      where: { id: { in: missing } },
      select: { id: true, name: true },
    }))
      out.set(t.id, t.name);
  return out;
}

/** Ogeyi yukler + okuma iznini denetler. */
export async function loadVersionedItem(req, pid, kind, id, { documentId } = {}) {
  if (kind === 'requirement') {
    const row = await prisma.requirement.findFirst({ where: { id: String(id), projectId: pid } });
    if (!row) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    await assertPerm(req, 'read', componentKeyOf('requirement', row.type));
    return row;
  }
  if (kind === 'testcase') {
    const row = await prisma.testCase.findFirst({ where: { id: String(id), projectId: pid } });
    if (!row) throw bad('Test senaryosu bulunamadı.', 404, 'NOT_FOUND');
    await assertPerm(req, 'read', componentKeyOf('testcase', row.type));
    return row;
  }
  const row = await prisma.documentNode.findFirst({
    where: { id: String(id), projectId: pid, ...(documentId ? { documentId } : {}) },
  });
  if (!row) throw bad('Belge düğümü bulunamadı.', 404, 'NODE_NOT_FOUND');
  await assertPerm(req, 'read');
  return row;
}

const codeOfRow = (kind, row) => (kind === 'documentNode' ? row.heading || row.clauseNo || row.id : row.text_id);

/** Surum satirindan yanit sekli (veri haric). */
function versionMeta(v, names, extra = {}) {
  return {
    version: v.version,
    changedAt: v.changedAt,
    changedBy: v.changedBy,
    changedByName: v.changedBy ? (names.get(v.changedBy) ?? null) : null,
    changeNote: v.changeNote,
    changeProposalId: v.changeProposalId,
    revertedFromVersion: v.revertedFromVersion,
    source: v.source,
    contentHash: v.contentHash,
    clearanceLevel: v.clearanceLevel,
    // Faz 3: degisiklik talebi baglantisi ve "anlami degistirmeyen duzeltme".
    changeRequestId: v.changeRequestId ?? null,
    cosmetic: Boolean(v.cosmetic),
    ...extra,
  };
}

/**
 * Ust verisi tetikleyiciye iletilmemis surumler (olusturma ve eski yazma yollari) icin
 * ayni andaki (±3 sn) denetim satirindan aktor ve not tamamlanir.
 */
async function fillFromAudit(pid, itemId, rows) {
  const need = rows.filter((r) => !r.changedBy);
  if (!need.length) return;
  const times = need.map((r) => new Date(r.changedAt).getTime());
  const audits = await prisma.auditLog.findMany({
    where: {
      projectId: pid,
      entityId: itemId,
      createdAt: { gte: new Date(Math.min(...times) - 3000), lte: new Date(Math.max(...times) + 3000) },
    },
    select: { actor: true, reason: true, createdAt: true, action: true },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  for (const r of need) {
    const t = new Date(r.changedAt).getTime();
    let best = null;
    for (const a of audits) {
      const d = Math.abs(new Date(a.createdAt).getTime() - t);
      if (d <= 3000 && (!best || d < best.d)) best = { d, a };
    }
    if (best) {
      r.changedBy = best.a.actor ?? null;
      if (!r.changeNote && best.a.reason && best.a.action !== 'DELETE') r.changeNote = best.a.reason;
    }
  }
}

async function reviewRefs(pid, itemId) {
  const rows = await prisma.reviewItem.findMany({
    where: { projectId: pid, entityId: itemId },
    select: {
      campaignId: true,
      versionAtStart: true,
      versionAtClose: true,
      campaign: { select: { seq: true, status: true } },
    },
    take: 200,
  });
  return rows.map((r) => ({
    campaignId: r.campaignId,
    campaignCode: `GG-${r.campaign.seq}`,
    status: r.campaign.status,
    versionAtStart: r.versionAtStart,
    versionAtClose: r.versionAtClose,
  }));
}

/** Surum listesi. */
export async function listVersions(req, pid, kind, row) {
  const rows = await prisma.itemVersion.findMany({
    where: { projectId: pid, itemKind: kind, itemId: row.id },
    orderBy: { version: 'desc' },
    take: LIST_MAX,
    select: {
      version: true,
      changedAt: true,
      changedBy: true,
      changeNote: true,
      changeProposalId: true,
      revertedFromVersion: true,
      source: true,
      contentHash: true,
      clearanceLevel: true,
      changeRequestId: true,
      cosmetic: true,
    },
  });
  await fillFromAudit(pid, row.id, rows);
  const reviews = kind === 'documentNode' ? [] : await reviewRefs(pid, row.id);
  let legacy = [];
  if (kind === 'requirement') {
    legacy = await prisma.requirementHistory.findMany({
      where: { projectId: pid, requirementId: row.id },
      orderBy: { version: 'desc' },
      take: LIST_MAX,
    });
  }
  await maskVersionSources(prisma, pid, [...rows, ...legacy]);
  const names = await actorNames([...rows.map((r) => r.changedBy), ...legacy.map((h) => h.changedBy)]);
  const proposalIds = rows.map((r) => r.changeProposalId).filter(Boolean);
  const proposals = proposalIds.length
    ? await prisma.changeProposal.findMany({ where: { id: { in: proposalIds } }, select: { id: true, seq: true } })
    : [];
  const pcode = new Map(proposals.map((p) => [p.id, `ONR-${p.seq}`]));
  const crIds = [...new Set(rows.map((r) => r.changeRequestId).filter(Boolean))];
  const crs = crIds.length
    ? await prisma.changeRequest.findMany({ where: { id: { in: crIds } }, select: { id: true, code: true } })
    : [];
  const crCode = new Map(crs.map((c) => [c.id, c.code]));
  const versions = rows.map((v, i) => {
    const prev = rows[i + 1];
    return versionMeta(v, names, {
      proposalCode: v.changeProposalId ? (pcode.get(v.changeProposalId) ?? null) : null,
      changeRequestCode: v.changeRequestId ? (crCode.get(v.changeRequestId) ?? null) : null,
      contentChanged: prev ? prev.contentHash !== v.contentHash : null,
      current: v.version === row.version,
      reviews: reviews
        .filter((r) => r.versionAtStart === v.version || r.versionAtClose === v.version)
        .map((r) => ({ campaignId: r.campaignId, campaignCode: r.campaignCode, status: r.status })),
    });
  });
  return {
    itemKind: kind,
    itemId: row.id,
    code: codeOfRow(kind, row),
    currentVersion: row.version,
    currentRecorded: rows.some((r) => r.version === row.version),
    versions,
    reviews,
    legacyHistory: legacy.map((h) => ({
      ref: `h${h.version}`,
      historyVersion: h.version,
      changedAt: h.changedAt,
      changedBy: h.changedBy,
      changedByName: h.changedBy ? (names.get(h.changedBy) ?? null) : null,
      changeProposalId: h.changeProposalId,
      complete: false,
      missingFields: LEGACY_MISSING_FIELDS,
    })),
  };
}

const LEGACY_RE = /^h(\d+)$/;

/** Bir surumun tam verisi: 'current' | <sayi> | 'h<n>' (eski kismi gecmis). */
export async function versionData(pid, kind, row, ref) {
  const s = String(ref ?? '').trim();
  if (s === 'current' || s === '')
    return { version: row.version, current: true, data: liveData(kind, row), complete: true };
  const m = LEGACY_RE.exec(s);
  if (m) {
    if (kind !== 'requirement') throw bad('Eski sürüm geçmişi yalnızca gereksinimlerde var.', 404, 'VERSION_NOT_FOUND');
    const h = await prisma.requirementHistory.findFirst({
      where: { projectId: pid, requirementId: row.id, version: Number(m[1]) },
    });
    if (!h) throw bad('Sürüm bulunamadı.', 404, 'VERSION_NOT_FOUND');
    return {
      ref: s,
      version: null,
      historyVersion: h.version,
      legacy: true,
      complete: false,
      missingFields: LEGACY_MISSING_FIELDS,
      changedAt: h.changedAt,
      changedBy: h.changedBy,
      data: {
        text_id: h.text_id,
        title: h.title,
        description: h.description,
        type: h.type,
        field: h.field,
        status: h.status,
        approvalStatus: h.approvalStatus,
        locked: h.locked,
        attributes: h.attributes,
        author: h.author,
        relatedDocuments: h.relatedDocuments,
      },
    };
  }
  const v = Number(s);
  if (!Number.isInteger(v) || v < 1) throw bad('Sürüm numarası geçersiz.', 400, 'INVALID_VERSION');
  const iv = await prisma.itemVersion.findFirst({
    where: { projectId: pid, itemKind: kind, itemId: row.id, version: v },
  });
  if (!iv) {
    if (v === row.version) return { version: v, current: true, data: liveData(kind, row), complete: true };
    throw bad('Sürüm bulunamadı.', 404, 'VERSION_NOT_FOUND');
  }
  await fillFromAudit(pid, row.id, [iv]);
  await maskVersionSources(prisma, pid, [iv]);
  return {
    version: iv.version,
    current: iv.version === row.version,
    complete: true,
    changedAt: iv.changedAt,
    changedBy: iv.changedBy,
    changeNote: iv.changeNote,
    changeProposalId: iv.changeProposalId,
    revertedFromVersion: iv.revertedFromVersion,
    source: iv.source,
    contentHash: iv.contentHash,
    data: iv.data,
  };
}

function liveData(kind, row) {
  const { updatedAt: _u, deletedAt: _d, deletedBy: _b, deleteReason: _r, ...rest } = row;
  return JSON.parse(JSON.stringify(rest));
}

/** Iki icerigin alan duzeyi farki (kelime duzeyi metin farki dahil). */
export function contentDiff(kind, a, b) {
  const ca = contentOf(kind, a);
  const cb = contentOf(kind, b);
  const fields = [];
  for (const f of CONTENT_FIELDS[kind]) {
    if (f === 'attributes') continue;
    if (sameValue(ca[f], cb[f])) continue;
    const from = f === 'steps' ? stable(ca[f]) : ca[f];
    const to = f === 'steps' ? stable(cb[f]) : cb[f];
    const out = { field: f, from, to };
    if (TEXT_FIELDS.has(f) || f === 'steps') {
      const rich = f === 'description' || f === 'body';
      const d = rich ? richWordDiff(from, to) : wordDiff(from ?? '', to ?? '');
      out.diff = d.ops;
      out.stats = d.stats;
      if (d.tables) out.tables = d.tables;
      if (d.tableComparisonIncomplete) out.tableComparisonIncomplete = true;
      if (rich && typeof from === 'string' && typeof to === 'string' && d.formattingOnly) out.formattingOnly = true;
    }
    fields.push(out);
  }
  const attributes = [];
  if (kind !== 'documentNode') {
    const aa = ca.attributes || {};
    const ab = cb.attributes || {};
    for (const key of [...new Set([...Object.keys(aa), ...Object.keys(ab)])].sort())
      if (!sameValue(aa[key], ab[key])) attributes.push({ key, from: aa[key] ?? null, to: ab[key] ?? null });
  }
  const approval =
    kind === 'documentNode' ||
    sameValue(
      { s: a?.approvalStatus ?? null, l: Boolean(a?.locked) },
      { s: b?.approvalStatus ?? null, l: Boolean(b?.locked) },
    )
      ? null
      : {
          from: { approvalStatus: a?.approvalStatus ?? null, locked: Boolean(a?.locked) },
          to: { approvalStatus: b?.approvalStatus ?? null, locked: Boolean(b?.locked) },
        };
  return { fields, attributes, approval };
}

/**
 * Eski icerikten normal guncelleme yolunun govdesi. Geri alinamayan alanlar
 * `notReverted` listesinde gerekcesiyle doner (govdeye girmez).
 */
export async function revertBodyFor(db, pid, kind, oldData, current) {
  const notReverted = [];
  const body = {};
  const old = oldData || {};
  if (kind === 'documentNode') {
    if (current.kind === 'heading') {
      if (!sameValue(old.heading, current.heading)) {
        if (typeof old.heading === 'string' && old.heading.trim()) body.heading = old.heading;
        else notReverted.push({ field: 'heading', reason: 'EMPTY_HEADING' });
      }
    } else if (['text', 'clause'].includes(current.kind)) {
      if (!sameValue(old.body, current.body)) body.body = old.body ?? null;
      if (old.kind && old.kind !== current.kind) {
        if (['text', 'clause'].includes(old.kind)) body.kind = old.kind;
        else notReverted.push({ field: 'kind', reason: 'KIND_CHANGE_NOT_ALLOWED' });
      }
    }
    if (!sameValue(old.clauseNo, current.clauseNo)) body.clauseNo = old.clauseNo ?? null;
    return { body, notReverted };
  }
  const textFields =
    kind === 'requirement' ? ['title', 'description', 'field'] : ['title', 'description', 'field', 'preconditions'];
  for (const f of textFields)
    if (!sameValue(old[f] ?? null, current[f] ?? null)) body[f] = old[f] ?? (f === 'field' ? null : '');
  if (kind === 'requirement') {
    if (!sameValue(old.relatedDocuments ?? [], current.relatedDocuments ?? []))
      body.relatedDocuments = old.relatedDocuments ?? [];
    if (!sameValue(old.plannedVerificationMethod ?? null, current.plannedVerificationMethod ?? null))
      body.plannedVerificationMethod = old.plannedVerificationMethod ?? null;
    if (!sameValue(old.componentId ?? null, current.componentId ?? null)) {
      if (old.componentId) {
        const c = await db.component.findFirst({
          where: { id: old.componentId, projectId: pid },
          select: { id: true },
        });
        if (c) body.componentId = old.componentId;
        else notReverted.push({ field: 'componentId', reason: 'COMPONENT_MISSING' });
      } else body.componentId = null;
    }
  } else {
    if (!sameValue(old.verificationMethod ?? null, current.verificationMethod ?? null) && old.verificationMethod)
      body.verificationMethod = old.verificationMethod;
    if (!sameValue(old.steps ?? [], current.steps ?? [])) body.steps = old.steps ?? [];
  }
  const defs = await listDefs(db, pid, kind);
  const known = new Set(defs.map((d) => d.key));
  const oa = old.attributes || {};
  const ca = current.attributes || {};
  const attrs = {};
  for (const key of new Set([...Object.keys(oa), ...Object.keys(ca)])) {
    if (sameValue(oa[key], ca[key])) continue;
    if (known.has(key)) attrs[key] = oa[key] ?? null;
    else notReverted.push({ field: `attributes.${key}`, reason: 'ATTRIBUTE_UNDEFINED' });
  }
  if (Object.keys(attrs).length) body.attributes = attrs;
  return { body, notReverted };
}

/** Eski surume donus: normal guncelleme yolundan YENI surum (cagiranin transaction'inda). */
export async function revertItemTx(tx, req, pid, kind, current, oldData, opts) {
  const { body, notReverted } = await revertBodyFor(tx, pid, kind, oldData, current);
  if (!Object.keys(body).length) return { changed: false, notReverted, result: null };
  const payload = { ...body, changeNote: opts.reason };
  if (opts.expectedVersion !== undefined) payload.expectedVersion = opts.expectedVersion;
  const updater = itemUpdater(kind);
  const result = await updater(req, pid, current.id, payload, {
    tx,
    revertedFromVersion: opts.revertedFromVersion ?? null,
    versionSource: 'revert',
    ...(opts.changeRequestId ? { changeRequestId: opts.changeRequestId } : {}),
    ...(kind === 'documentNode' && opts.documentId ? { documentId: opts.documentId } : {}),
  });
  return { changed: Boolean(result.changed), notReverted, result };
}

function parseExpected(b) {
  if (b?.expectedVersion === undefined || b.expectedVersion === null) return undefined;
  if (!Number.isInteger(b.expectedVersion)) throw bad('expectedVersion tam sayı olmalıdır.', 400, 'INVALID_FIELD');
  return b.expectedVersion;
}

function mount(r, base, kind, docParam = false) {
  const idOf = (req) => (kind === 'documentNode' ? req.params.nodeId : req.params.id);
  const load = (req) =>
    loadVersionedItem(req, req.params.pid, kind, idOf(req), docParam ? { documentId: req.params.docId } : {});

  r.get(
    `${base}/versions`,
    wrap(async (req, res) => {
      const row = await load(req);
      res.json(await listVersions(req, req.params.pid, kind, row));
    }),
  );
  r.get(
    `${base}/versions/diff`,
    wrap(async (req, res) => {
      const row = await load(req);
      const from = await versionData(req.params.pid, kind, row, req.query.from);
      const to = await versionData(req.params.pid, kind, row, req.query.to ?? 'current');
      const strip = ({ data: _d, ...rest }) => rest;
      res.json({
        itemKind: kind,
        itemId: row.id,
        code: codeOfRow(kind, row),
        from: strip(from),
        to: strip(to),
        partial: from.complete === false || to.complete === false,
        ...contentDiff(kind, from.data, to.data),
      });
    }),
  );
  r.get(
    `${base}/versions/:version`,
    wrap(async (req, res) => {
      const row = await load(req);
      const v = await versionData(req.params.pid, kind, row, req.params.version);
      const names = await actorNames([v.changedBy]);
      res.json({
        itemKind: kind,
        itemId: row.id,
        code: codeOfRow(kind, row),
        ...v,
        changedByName: v.changedBy ? (names.get(v.changedBy) ?? null) : null,
        content: contentOf(kind, v.data),
      });
    }),
  );
  r.post(
    `${base}/revert`,
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const reason = reasonOf(req, 'Eski surume donus gerekcesi');
      const row = await load(req);
      if (!Number.isInteger(b.toVersion) || b.toVersion < 1)
        throw bad('toVersion tam sayı olmalıdır.', 400, 'INVALID_VERSION');
      if (b.toVersion === row.version) throw bad('Öğe zaten bu sürümde.', 400, 'NO_CHANGE');
      const target = await versionData(pid, kind, row, String(b.toVersion));
      if (sameValue(contentOf(kind, target.data), contentOf(kind, row)))
        throw bad('Seçilen sürümün içeriği güncel içerikle aynı.', 400, 'NO_CHANGE');
      const expectedVersion = parseExpected(b);
      const out = await projectTx(pid, async (tx) => {
        const cur =
          kind === 'requirement'
            ? await tx.requirement.findFirst({ where: { id: row.id, projectId: pid } })
            : kind === 'testcase'
              ? await tx.testCase.findFirst({ where: { id: row.id, projectId: pid } })
              : await tx.documentNode.findFirst({ where: { id: row.id, projectId: pid } });
        const r1 = await revertItemTx(tx, req, pid, kind, cur, target.data, {
          reason,
          expectedVersion,
          revertedFromVersion: b.toVersion,
          documentId: row.documentId,
          ...(typeof b.changeRequestId === 'string' ? { changeRequestId: b.changeRequestId } : {}),
        });
        if (!r1.changed) throw bad('Geri alınabilecek bir alan kalmadı.', 400, 'NO_CHANGE');
        const fresh = r1.result.row;
        await audit(tx, pid, {
          action: 'ITEM_REVERT',
          entityType: kind === 'documentNode' ? 'document-node' : kind,
          entityId: row.id,
          textId: codeOfRow(kind, fresh),
          actor: actorOf(req),
          reason,
          field: 'version',
          oldValue: String(row.version),
          newValue: String(fresh.version),
          message: `Eski sürüme dönüldü: v${b.toVersion} içeriği v${fresh.version} olarak yazıldı.`,
        });
        return { r1, fresh };
      });
      await out.r1.result.post();
      res.json({
        itemKind: kind,
        itemId: row.id,
        version: out.fresh.version,
        revertedFromVersion: b.toVersion,
        notReverted: out.r1.notReverted,
        approvalStatus: out.fresh.approvalStatus ?? null,
        locked: out.fresh.locked ?? null,
      });
    }),
  );
}

export function itemVersionRouter() {
  const r = express.Router({ mergeParams: true });
  mount(r, '/requirements/:id', 'requirement');
  mount(r, '/testcases/:id', 'testcase');
  mount(r, '/spec-documents/:docId/nodes/:nodeId', 'documentNode', true);
  return r;
}
