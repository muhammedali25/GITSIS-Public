// ============================================================================
//  captureRuleRoutes.js — 7a: yakalama kural setleri (/api/projects/:pid altinda;
//  izin: ingest_document; okuma her uyeye acik).
//
//    GET    /capture-rule-sets/presets            hazir kaliplar + varsayilan (yerlesik) kural seti
//    GET    /capture-rule-sets                    liste (kurallar olmadan)
//    POST   /capture-rule-sets                    { name, description?, customer?, rules }
//    POST   /capture-rule-sets/import             { format:'gitsis-capture-rules', name, description?, customer?, rules }
//    GET    /capture-rule-sets/:id                kurallar + surum listesi
//    GET    /capture-rule-sets/:id/versions/:version
//    PUT    /capture-rule-sets/:id                { rules?, name?, description?, customer?, note?, expectedVersion? } -> yeni surum
//    DELETE /capture-rule-sets/:id                { reason }
//    GET    /capture-rule-sets/:id/export         JSON dosyasi (kapali ag icinde tasima)
//
//  Kural seti bir musteriye (customer) baglanabilir; belge kesinlestirildiginde
//  belge kural setini hatirlar (Document.captureRuleSetId) ve sonraki revizyon
//  onerisi verilmezse onu kullanir. Her degisiklik CAPTURE_RULES_* denetim satiri.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, projectTx, actorOf, audit, auditValue, assertPerm, reasonOf } from './chainCommon.js';
import {
  normalizeRules,
  DEFAULT_RULE_SET,
  CLAUSE_PRESETS,
  OBLIGATION_PRESETS,
  BUILTIN_FAMILIES,
  IGNORE_KINDS,
  CLASSES,
  RULE_EXPORT_FORMAT,
  RULE_SCHEMA,
} from './captureRules.js';

const view = (s, { withRules = true } = {}) => ({
  id: s.id,
  name: s.name,
  description: s.description,
  customer: s.customer,
  version: s.version,
  createdBy: s.createdBy,
  updatedBy: s.updatedBy,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
  ...(withRules ? { rules: s.rules } : {}),
});

function rulesOf(input) {
  try {
    return normalizeRules(input);
  } catch (e) {
    throw bad(e.message, 400, 'INVALID_RULES');
  }
}
function meta(b, partial) {
  const out = {};
  if (b.name !== undefined || !partial) {
    const n = typeof b.name === 'string' ? b.name.trim() : '';
    if (!n || n.length > 120) throw bad('name 1-120 karakter olmalı.', 400, 'INVALID_FIELD');
    out.name = n;
  }
  for (const k of ['description', 'customer']) {
    if (b[k] === undefined) continue;
    if (typeof b[k] !== 'string' || b[k].length > (k === 'customer' ? 200 : 2000))
      throw bad(`${k} metin olmalı.`, 400, 'INVALID_FIELD');
    out[k] = b[k].trim();
  }
  return out;
}

async function load(pid, id) {
  const s = await prisma.captureRuleSet.findFirst({ where: { id: String(id), projectId: pid } });
  if (!s) throw bad('Yakalama kural seti bulunamadı.', 404, 'RULE_SET_NOT_FOUND');
  return s;
}

async function createSet(req, pid, b, label) {
  await assertPerm(req, 'ingest_document');
  const m = meta(b, false);
  const rules = rulesOf(b.rules ?? {});
  const actor = actorOf(req);
  return projectTx(pid, async (tx) => {
    if (await tx.captureRuleSet.findFirst({ where: { projectId: pid, name: m.name } }))
      throw bad('Bu adla bir kural seti zaten var.', 409, 'RULE_SET_EXISTS');
    const s = await tx.captureRuleSet.create({
      data: { projectId: pid, ...m, rules, createdBy: actor, updatedBy: actor },
    });
    await tx.captureRuleSetVersion.create({
      data: { ruleSetId: s.id, version: 1, rules, note: label, createdBy: actor },
    });
    await audit(tx, pid, {
      action: 'CAPTURE_RULES_CREATE',
      entityType: 'capture-rule-set',
      entityId: s.id,
      textId: s.name,
      actor,
      newValue: auditValue(rules),
      message: `Yakalama kural seti ${label === 'import' ? 'içe alındı' : 'oluşturuldu'}: "${s.name}"${s.customer ? ` (${s.customer})` : ''}.`,
    });
    return s;
  });
}

export function captureRuleRouter() {
  const r = express.Router({ mergeParams: true });

  r.get('/capture-rule-sets/presets', (_req, res) =>
    res.json({
      schema: RULE_SCHEMA,
      defaultRuleSet: DEFAULT_RULE_SET,
      clauseNumbering: Object.entries(CLAUSE_PRESETS).map(([key, p]) => ({ key, label: p.label, regex: p.regex })),
      obligation: Object.entries(OBLIGATION_PRESETS).map(([key, words]) => ({ key, words })),
      builtinFamilies: BUILTIN_FAMILIES,
      ignoreKinds: IGNORE_KINDS,
      classes: CLASSES,
      targets: ['attribute:<anahtar>', 'plannedVerificationMethod'],
    }),
  );

  r.get(
    '/capture-rule-sets',
    wrap(async (req, res) => {
      const where = { projectId: req.params.pid };
      if (req.query.customer) where.customer = String(req.query.customer);
      const rows = await prisma.captureRuleSet.findMany({ where, orderBy: { name: 'asc' }, take: 500 });
      // usedBy: bagli belgeler (Document gizlilik suzgeci SQL'de; gorulemeyen belge listelenmez).
      const docs = rows.length
        ? await prisma.document.findMany({
            where: { projectId: req.params.pid, captureRuleSetId: { in: rows.map((x) => x.id) } },
            select: { id: true, code: true, title: true, captureRuleSetId: true },
            orderBy: { code: 'asc' },
            take: 5000,
          })
        : [];
      const usedBy = new Map();
      for (const d of docs) {
        if (!usedBy.has(d.captureRuleSetId)) usedBy.set(d.captureRuleSetId, []);
        usedBy.get(d.captureRuleSetId).push({ id: d.id, code: d.code, title: d.title });
      }
      res.json({ data: rows.map((x) => ({ ...view(x, { withRules: false }), usedBy: usedBy.get(x.id) || [] })) });
    }),
  );

  r.post(
    '/capture-rule-sets',
    wrap(async (req, res) => {
      res.status(201).json(view(await createSet(req, req.params.pid, req.body || {}, 'create')));
    }),
  );

  r.post(
    '/capture-rule-sets/import',
    wrap(async (req, res) => {
      const b = req.body || {};
      if (b.format !== RULE_EXPORT_FORMAT)
        throw bad(
          `Bu dosya bir GITSIS kural seti değil (format "${RULE_EXPORT_FORMAT}" olmalı).`,
          400,
          'INVALID_RULES',
        );
      if (b.schema !== undefined && b.schema > RULE_SCHEMA)
        throw bad('Kural seti daha yeni bir sürümden; önce uygulamayı güncelleyin.', 400, 'INVALID_RULES');
      res.status(201).json(view(await createSet(req, req.params.pid, b, 'import')));
    }),
  );

  r.get(
    '/capture-rule-sets/:id',
    wrap(async (req, res) => {
      const s = await load(req.params.pid, req.params.id);
      const versions = await prisma.captureRuleSetVersion.findMany({
        where: { ruleSetId: s.id },
        orderBy: { version: 'desc' },
        select: { version: true, note: true, createdBy: true, createdAt: true },
        take: 200,
      });
      const usedBy = await prisma.document.findMany({
        where: { projectId: req.params.pid, captureRuleSetId: s.id },
        select: { id: true, code: true, title: true },
        take: 100,
      });
      res.json({ ...view(s), versions, usedBy });
    }),
  );

  r.get(
    '/capture-rule-sets/:id/versions/:version',
    wrap(async (req, res) => {
      const s = await load(req.params.pid, req.params.id);
      const v = await prisma.captureRuleSetVersion.findFirst({
        where: { ruleSetId: s.id, version: Number(req.params.version) },
      });
      if (!v) throw bad('Sürüm bulunamadı.', 404, 'RULE_SET_NOT_FOUND');
      res.json({
        id: s.id,
        version: v.version,
        rules: v.rules,
        note: v.note,
        createdBy: v.createdBy,
        createdAt: v.createdAt,
      });
    }),
  );

  r.put(
    '/capture-rule-sets/:id',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const b = req.body || {};
      const m = meta(b, true);
      const rules = b.rules !== undefined ? rulesOf(b.rules) : undefined;
      const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) : '';
      const actor = actorOf(req);
      const out = await projectTx(pid, async (tx) => {
        const s = await tx.captureRuleSet.findFirst({ where: { id: String(req.params.id), projectId: pid } });
        if (!s) throw bad('Yakalama kural seti bulunamadı.', 404, 'RULE_SET_NOT_FOUND');
        if (b.expectedVersion !== undefined && b.expectedVersion !== s.version)
          throw bad('Kural seti başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT', {
            currentVersion: s.version,
          });
        if (
          m.name &&
          m.name !== s.name &&
          (await tx.captureRuleSet.findFirst({ where: { projectId: pid, name: m.name } }))
        )
          throw bad('Bu adla bir kural seti zaten var.', 409, 'RULE_SET_EXISTS');
        const changedRules = rules !== undefined && JSON.stringify(rules) !== JSON.stringify(s.rules);
        const version = changedRules ? s.version + 1 : s.version;
        const row = await tx.captureRuleSet.update({
          where: { id: s.id },
          data: { ...m, ...(changedRules ? { rules, version } : {}), updatedBy: actor },
        });
        if (changedRules)
          await tx.captureRuleSetVersion.create({ data: { ruleSetId: s.id, version, rules, note, createdBy: actor } });
        await audit(tx, pid, {
          action: 'CAPTURE_RULES_UPDATE',
          entityType: 'capture-rule-set',
          entityId: s.id,
          textId: row.name,
          actor,
          oldValue: changedRules ? auditValue(s.rules) : null,
          newValue: auditValue({ ...m, ...(changedRules ? { version, rules } : {}) }),
          message: `Yakalama kural seti güncellendi: "${row.name}"${changedRules ? ` v${version}` : ''}.`,
          ...(note ? { reason: note } : {}),
        });
        return row;
      });
      res.json(view(out));
    }),
  );

  r.delete(
    '/capture-rule-sets/:id',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const reason = reasonOf(req, 'Kural seti silme gerekcesi');
      const s = await load(pid, req.params.id);
      await projectTx(pid, async (tx) => {
        await tx.document.updateMany({
          where: { projectId: pid, captureRuleSetId: s.id },
          data: { captureRuleSetId: null },
        });
        await tx.captureRuleSet.delete({ where: { id: s.id } });
        await audit(tx, pid, {
          action: 'CAPTURE_RULES_DELETE',
          entityType: 'capture-rule-set',
          entityId: s.id,
          textId: s.name,
          actor: actorOf(req),
          reason,
          oldValue: auditValue(s.rules),
          message: `Yakalama kural seti silindi: "${s.name}".`,
        });
      });
      res.json({ ok: true });
    }),
  );

  r.get(
    '/capture-rule-sets/:id/export',
    wrap(async (req, res) => {
      const s = await load(req.params.pid, req.params.id);
      const body = {
        format: RULE_EXPORT_FORMAT,
        schema: RULE_SCHEMA,
        name: s.name,
        description: s.description,
        customer: s.customer,
        version: s.version,
        exportedAt: new Date().toISOString(),
        rules: s.rules,
      };
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${s.name.replace(/[^A-Za-z0-9._-]+/g, '_') || 'kurallar'}.json"`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json(body);
    }),
  );

  // Belgenin kural seti: musteri belgesi bir sonraki revizyonda bunu kullanir.
  r.put(
    '/spec-documents/:docId/capture-rule-set',
    wrap(async (req, res) => {
      await assertPerm(req, 'ingest_document');
      const pid = req.params.pid;
      const id = req.body?.ruleSetId ?? null;
      const doc = await prisma.document.findFirst({ where: { id: req.params.docId, projectId: pid } });
      if (!doc) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      if (id !== null) await load(pid, id);
      await projectTx(pid, async (tx) => {
        await tx.document.update({ where: { id: doc.id }, data: { captureRuleSetId: id } });
        await audit(tx, pid, {
          action: 'CAPTURE_RULES_ATTACH',
          entityType: 'spec-document',
          entityId: doc.id,
          textId: doc.code,
          actor: actorOf(req),
          oldValue: doc.captureRuleSetId,
          newValue: id,
          message: `Belgenin yakalama kural seti ${id ? 'bağlandı' : 'kaldırıldı'}: ${doc.code}.`,
        });
      });
      res.json({ documentId: doc.id, captureRuleSetId: id });
    }),
  );

  return r;
}
