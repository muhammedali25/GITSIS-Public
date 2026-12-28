// ============================================================================
//  dataModelRoutes.js — 1b: veri modeli uclari (/api/projects/:pid altinda).
//  Sozlesme: denetim/yol-haritasi/10-veri-modeli-api-sozlesmesi.md
//
//    GET    /data-model                         model + turetilmis grafik (her uye)
//    GET    /data-model/version                 { version } (onbellek denetimi)
//    GET    /data-model/usage                   tip / bag tipi / kural kullanim sayilari
//    GET    /data-model/allowed-links           izinli bag secenekleri (fromId|fromType, toId|toType)
//    POST   /data-model/check-link              { fromId, toId, type } -> izinli mi, hangi kural
//    GET    /data-model/check                   tutarlilik raporu (tip, bag, agac)
//    POST   /data-model/reconcile               belirsiz olmayan agac onarimlari (manage_data_model)
//    GET    /data-model/profile-diff            proje modeli <-> kurum profili farki
//    POST   /data-model/profile-diff/apply      profilde olup projede EKSIK olanlari ekler
//    PATCH  /data-model/item-types/:key         yerleşik madde türü ayarları
//    PATCH  /data-model/link-types/:key         yerleşik bağ ayarları
//    PATCH  /data-model/rules/:id               allowed / rank (+ force, reason)
//
//  Her degisiklik: proje kilidi altinda tek transaction; model surumu (Project.
//  dataModelVersion) artar; DATA_MODEL_* denetim satiri (eski -> yeni). Model
//  satiri olmayan (surum 0) projede ilk degisiklik modeli once profilinden
//  somutlastirir.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, projectTx, actorOf, audit, auditValue, assertPerm, reasonOf } from './chainCommon.js';
import { userPermissions, permits } from './permissions.js';
import { linkEndpointReadable, linkPermitted } from './linkOps.js';
import { loadMapItemLinks } from './mapItemLinks.js';
import {
  getModel,
  invalidateModel,
  setCurrentModel,
  BUILTIN_ITEM_TYPES,
  BUILTIN_LINK_TYPES,
  canonicalRule,
  endpointTypeKey,
} from './dataModel.js';
import { seedDataModel, profileModelRows, profileModelSummary } from './dataModelProfiles.js';
import { checkDataModel, reconcileDataModelTx, resolveEndpoint, describeModel } from './dataModelCheck.js';

export const PREFIX_RE = /^[A-ZÇĞİÖŞÜ0-9][A-ZÇĞİÖŞÜ0-9-]{0,11}$/u;
const COLOR_RE = /^[a-z][a-z0-9-]{0,30}$/;

const str = (b, k, max, { required = false } = {}) => {
  const v = b[k];
  if (v === undefined) {
    if (required) throw bad(`${k} zorunlu.`, 400, 'INVALID_FIELD');
    return undefined;
  }
  if (typeof v !== 'string') throw bad(`${k} metin olmalı.`, 400, 'INVALID_FIELD');
  const t = v.trim();
  if (required && !t) throw bad(`${k} zorunlu.`, 400, 'INVALID_FIELD');
  if (t.length > max) throw bad(`${k} en fazla ${max} karakter olabilir.`, 400, 'INVALID_FIELD');
  return t;
};
const bool = (b, k) => {
  if (b[k] === undefined) return undefined;
  if (typeof b[k] !== 'boolean') throw bad(`${k} true/false olmalı.`, 400, 'INVALID_FIELD');
  return b[k];
};
const int = (b, k, min = -100000, max = 100000) => {
  if (b[k] === undefined) return undefined;
  if (!Number.isInteger(b[k]) || b[k] < min || b[k] > max) throw bad(`${k} tam sayı olmalı.`, 400, 'INVALID_FIELD');
  return b[k];
};
const jsonObj = (b, k, maxBytes = 8192) => {
  if (b[k] === undefined) return undefined;
  const v = b[k];
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(`${k} bir nesne olmalı.`, 400, 'INVALID_FIELD');
  if (Buffer.byteLength(JSON.stringify(v), 'utf8') > maxBytes) throw bad(`${k} çok büyük.`, 400, 'INVALID_FIELD');
  return v;
};

const ITEM_VIEW_FIELDS = [
  'key',
  'kind',
  'nameTr',
  'nameEn',
  'description',
  'level',
  'rank',
  'prefix',
  'icon',
  'color',
  'defaultAttributes',
  'permissionComponent',
  'isSystem',
  'isActive',
];
const LINK_VIEW_FIELDS = [
  'key',
  'forwardNameTr',
  'forwardNameEn',
  'backwardNameTr',
  'backwardNameEn',
  'description',
  'category',
  'definesTree',
  'countsAsVerification',
  'suspectOnSourceChange',
  'suspectOnTargetChange',
  'permissionKey',
  'cardinality',
  'rank',
  'isSystem',
  'isActive',
];
const pick = (row, fields) => Object.fromEntries(fields.map((f) => [f, row[f] ?? null]));
export const itemTypeView = (t) => pick(t, ITEM_VIEW_FIELDS);
export const linkTypeView = (t) => pick(t, LINK_VIEW_FIELDS);
export const ruleView = (r) => ({
  id: r.id ?? null,
  linkTypeKey: r.linkTypeKey,
  fromItemType: r.fromItemType,
  toItemType: r.toItemType,
  allowed: r.allowed !== false,
  isPrimaryParentRule: !!r.isPrimaryParentRule,
  rank: r.rank ?? 0,
  isSystem: !!r.isSystem,
});

/** Model degisikligi: kilit + somutlastirma + surum artisi + denetim + onbellek. */
async function mutateModel(req, fn) {
  const pid = req.params.pid;
  const actor = actorOf(req);
  const result = await projectTx(pid, async (tx) => {
    const project = await tx.project.findUnique({
      where: { id: pid },
      select: { dataModelVersion: true, profile: true },
    });
    if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
    if (!project.dataModelVersion) await seedDataModel(tx, pid, project.profile, { existingProject: true });
    const out = await fn(tx, { pid, actor, project });
    const p = await tx.project.update({
      where: { id: pid },
      data: { dataModelVersion: { increment: 1 } },
      select: { dataModelVersion: true },
    });
    for (const entry of out.audit || []) {
      await audit(tx, pid, {
        actor,
        ...entry,
        oldValue: auditValue(entry.oldValue),
        newValue: auditValue(entry.newValue),
      });
    }
    return { ...out, version: p.dataModelVersion };
  });
  invalidateModel(pid);
  const model = await getModel(prisma, pid);
  setCurrentModel(model);
  req.dataModel = model;
  return result;
}

const notFound = (what) => bad(`${what} bulunamadı.`, 404, 'NOT_FOUND');

// The consistency report includes both endpoints and counts untyped links.
function requireModelRead(perms) {
  for (const t of BUILTIN_ITEM_TYPES) {
    if (t.kind !== 'glossary' && !permits(perms, 'read', t.permissionComponent))
      throw bad('Model denetimi için gereksinim ve test okuma izni gerekir.', 403, 'PERMISSION_DENIED');
  }
}

const endpointForType = (t) => ({ kind: t.kind, node: { type: t.key } });
const lockedEndpoint = (req, from, to) =>
  req.projectAccess?.roleKey !== 'pm' && [from, to].some((r) => r?.kind !== 'glossary' && r?.node.locked);

export function dataModelRouter() {
  const r = express.Router({ mergeParams: true });

  // ---- Okuma -------------------------------------------------------------
  r.get(
    '/data-model',
    wrap(async (req, res) => {
      const model = await getModel(prisma, req.params.pid);
      res.json(describeModel(model));
    }),
  );

  r.get(
    '/data-model/version',
    wrap(async (req, res) => {
      const model = await getModel(prisma, req.params.pid);
      res.json({ version: model.version, isBuiltin: model.isBuiltin });
    }),
  );

  r.get(
    '/data-model/usage',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const model = await getModel(prisma, pid);
      requireModelRead(await userPermissions(prisma, req));
      const [reqGroups, testGroups, linkGroups] = await Promise.all([
        prisma.requirement.groupBy({ by: ['type'], where: { projectId: pid }, _count: { _all: true } }),
        prisma.testCase.groupBy({ by: ['type'], where: { projectId: pid }, _count: { _all: true } }),
        prisma.traceabilityLink.groupBy({ by: ['type'], where: { projectId: pid }, _count: { _all: true } }),
      ]);
      const count = (groups, key) => groups.find((g) => g.type === key)?._count._all ?? 0;
      res.json({
        version: model.version,
        itemTypes: model.itemTypes.map((t) => ({
          key: t.key,
          count:
            t.kind === 'requirement' ? count(reqGroups, t.key) : t.kind === 'test' ? count(testGroups, t.key) : null,
        })),
        linkTypes: model.linkTypes.map((t) => ({ key: t.key, count: count(linkGroups, t.key) })),
        unknownItemTypes: [...reqGroups, ...testGroups]
          .filter((g) => !model.itemType(g.type))
          .map((g) => ({ key: g.type, count: g._count._all })),
        unknownLinkTypes: linkGroups
          .filter((g) => !model.linkType(g.type))
          .map((g) => ({ key: g.type, count: g._count._all })),
      });
    }),
  );

  r.get(
    '/data-model/allowed-links',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const model = await getModel(prisma, pid);
      const q = req.query || {};
      const one = (v, label) => {
        if (v === undefined || v === '') return undefined;
        if (typeof v !== 'string' || v.length > 200) throw bad(`${label} geçersiz.`, 400, 'INVALID_FIELD');
        return v;
      };
      const fromId = one(q.fromId, 'fromId');
      const toId = one(q.toId, 'toId');
      const perms = await userPermissions(prisma, req);
      const from = fromId && (await resolveEndpoint(prisma, pid, fromId));
      const to = toId && (await resolveEndpoint(prisma, pid, toId));
      if ((fromId && !linkEndpointReadable(perms, from)) || (toId && !linkEndpointReadable(perms, to)))
        throw notFound('Kayıt');
      const fromType = from ? endpointTypeKey(from.node, from.kind) : one(q.fromType, 'fromType');
      const toType = to ? endpointTypeKey(to.node, to.kind) : one(q.toType, 'toType');
      if (!fromType && !toType) throw bad('fromId/fromType ya da toId/toType gerekli.', 400, 'INVALID_FIELD');
      for (const key of [fromType, toType])
        if (key && !model.itemType(key)) throw bad('Bilinmeyen madde türü.', 400, 'UNKNOWN_ITEM_TYPE');
      const linkType = one(q.linkType, 'linkType');
      // One-sided queries supply the picker with type metadata only. For an actual
      // pair the same ordered edge, lock and role gates apply as in check-bulk.
      const checkMap = from && to ? await loadMapItemLinks(prisma, pid, [fromId, toId], model) : null;
      const rules = model.rules.filter(
        (x) =>
          x.allowed !== false &&
          canonicalRule(x.linkTypeKey, x.fromItemType, x.toItemType) &&
          (!fromType || x.fromItemType === fromType) &&
          (!toType || x.toItemType === toType) &&
          (!linkType || x.linkTypeKey === linkType),
      );
      res.json({
        version: model.version,
        fromType: fromType ?? null,
        toType: toType ?? null,
        options: rules
          .map((x) => {
            const lt = model.linkType(x.linkTypeKey);
            if (!lt) return null;
            const fromIt = model.itemType(x.fromItemType);
            const toIt = model.itemType(x.toItemType);
            const a = from || endpointForType(fromIt);
            const b = to || endpointForType(toIt);
            if (!linkEndpointReadable(perms, a) || !linkEndpointReadable(perms, b)) return null;
            if (
              checkMap &&
              (!checkMap(fromId, toId, lt.key).ok ||
                !model.validateLink(a.node, b.node, lt.key, b.kind, { fromKind: a.kind, forCreate: true }).ok)
            )
              return null;
            return {
              ...ruleView(x),
              linkType: linkTypeView(lt),
              active: lt.isActive && (fromIt?.isActive ?? false) && (toIt?.isActive ?? false),
              definesTree: !!lt.definesTree,
              permitted: linkPermitted(perms, lt, a, b) && !lockedEndpoint(req, a, b),
              pairChecked: !!checkMap,
            };
          })
          .filter(Boolean),
      });
    }),
  );

  r.post(
    '/data-model/check-link',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const { fromId, toId, type } = req.body || {};
      for (const [k, v] of Object.entries({ fromId, toId, type }))
        if (typeof v !== 'string' || !v || v.length > 200) throw bad(`${k} zorunlu.`, 400, 'INVALID_FIELD');
      const model = await getModel(prisma, pid);
      const from = await resolveEndpoint(prisma, pid, fromId);
      const to = await resolveEndpoint(prisma, pid, toId);
      const perms = await userPermissions(prisma, req);
      if (!linkEndpointReadable(perms, from) || !linkEndpointReadable(perms, to))
        throw bad('Bağlantı için geçersiz düğüm(ler).', 404, 'NOT_FOUND');
      const lt = model.linkType(type);
      const permitted = !!lt?.isActive && linkPermitted(perms, lt, from, to);
      let v = model.validateLink(from.node, to.node, type, to.kind, { fromKind: from.kind, forCreate: true });
      if (v.ok && !permitted) v = { ok: false, code: 'PERMISSION_DENIED', error: 'Bağlantı kurma yetkiniz yok.' };
      if (v.ok && lockedEndpoint(req, from, to))
        v = { ok: false, code: 'LOCKED_ENDPOINT', error: 'Kilitli maddeye bağlantı kurulamaz.' };
      if (v.ok) {
        const checkMap = await loadMapItemLinks(prisma, pid, [fromId, toId], model);
        v = checkMap(fromId, toId, type);
      }
      const duplicate = lt
        ? !!(await prisma.traceabilityLink.findFirst({ where: { projectId: pid, fromId, toId, type } }))
        : false;
      let treeEffect = null;
      if (v.ok && lt?.definesTree && from.kind === 'requirement' && to.kind === 'requirement') {
        treeEffect = to.node.parentId
          ? to.node.parentId === from.node.id
            ? 'already_primary'
            : 'secondary'
          : model.isPrimaryParentType(from.node.type, to.node.type) &&
              (from.node.clearanceLevel ?? 1) <= (to.node.clearanceLevel ?? 1)
            ? 'becomes_primary'
            : 'secondary';
      }
      res.json({
        allowed: v.ok,
        ...(v.ok ? {} : { code: v.code, error: v.error }),
        rule: v.ok
          ? model.ruleFor(type, endpointTypeKey(from.node, from.kind), endpointTypeKey(to.node, to.kind)) &&
            ruleView(model.ruleFor(type, endpointTypeKey(from.node, from.kind), endpointTypeKey(to.node, to.kind)))
          : (v.rule ?? null),
        linkType: lt ? linkTypeView(lt) : null,
        fromType: endpointTypeKey(from.node, from.kind),
        toType: endpointTypeKey(to.node, to.kind),
        permitted,
        duplicate,
        treeEffect,
        version: model.version,
      });
    }),
  );

  r.get(
    '/data-model/check',
    wrap(async (req, res) => {
      requireModelRead(await userPermissions(prisma, req));
      const out = await checkDataModel(prisma, req.params.pid);
      // Asama 6: ?include=references -> metin ici kirik atiflar (richRefs.brokenReferences).
      if (
        String(req.query.include || '')
          .split(',')
          .includes('references')
      ) {
        const { brokenReferences } = await import('./richRefs.js');
        out.brokenReferences = await brokenReferences(prisma, req.params.pid, await userPermissions(prisma, req));
      }
      res.json(out);
    }),
  );

  r.post(
    '/data-model/reconcile',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_data_model');
      const pid = req.params.pid;
      requireModelRead(await userPermissions(prisma, req));
      const out = await projectTx(pid, (tx) => reconcileDataModelTx(tx, pid, { actor: actorOf(req) }));
      res.json(out);
    }),
  );

  r.get(
    '/data-model/profile-diff',
    wrap(async (req, res) => {
      res.json(await profileDiff(req.params.pid));
    }),
  );

  r.post(
    '/data-model/profile-diff/apply',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_data_model');
      const pid = req.params.pid;
      const out = await mutateModel(req, async (tx, { project }) => {
        const added = await seedDataModel(tx, pid, project.profile);
        return {
          added,
          audit: [
            {
              action: 'DATA_MODEL_PROFILE_APPLY',
              entityType: 'dataModel',
              entityId: pid,
              newValue: added,
              message: `Veri modeli: kurum profilindeki eksik öğeler eklendi (${added.itemTypes.length} tip, ${added.linkTypes.length} bağlantı tipi, ${added.rules} kural).`,
            },
          ],
        };
      });
      res.json({ added: out.added, version: out.version, diff: await profileDiff(pid) });
    }),
  );

  // ---- Madde tipleri -----------------------------------------------------
  const fixedTypes = wrap(async (req) => {
    await assertPerm(req, 'manage_data_model');
    throw bad('Madde türleri sabittir. Yeni tür eklenemez veya mevcut tür silinemez.', 409, 'SYSTEM_TYPE');
  });
  r.post('/data-model/item-types', fixedTypes);
  r.delete('/data-model/item-types/:key', fixedTypes);

  r.patch(
    '/data-model/item-types/:key',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_data_model');
      const b = req.body || {};
      if (b.key !== undefined || b.kind !== undefined || b.isSystem !== undefined)
        throw bad('key, kind ve isSystem değiştirilemez.', 400, 'IMMUTABLE_FIELD');
      const out = await mutateModel(req, async (tx, { pid }) => {
        const before = await tx.itemType.findUnique({
          where: { projectId_key: { projectId: pid, key: req.params.key } },
        });
        if (!before) throw notFound('Madde türü');
        if (before.kind === 'glossary') throw bad('Sözlük terimi tipi değiştirilemez.', 400, 'IMMUTABLE_FIELD');
        if (!BUILTIN_ITEM_TYPES.some((t) => t.key === before.key && t.kind === before.kind))
          throw notFound('Madde türü');
        for (const field of ['nameTr', 'nameEn', 'level', 'permissionComponent']) {
          if (b[field] !== undefined && b[field] !== before[field])
            throw bad(`${field} değiştirilemez.`, 400, 'IMMUTABLE_FIELD');
        }
        const data = itemTypePatch(b);
        if (data.prefix !== undefined && data.prefix !== before.prefix) await assertUniquePrefix(tx, pid, data.prefix);
        const row = await tx.itemType.update({ where: { id: before.id }, data });
        const changed = Object.keys(data).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(row[k]));
        return {
          row,
          audit: changed.length
            ? [
                {
                  action: 'DATA_MODEL_ITEM_TYPE_UPDATE',
                  entityType: 'itemType',
                  entityId: row.id,
                  textId: row.key,
                  field: changed.join(','),
                  oldValue: Object.fromEntries(changed.map((k) => [k, before[k]])),
                  newValue: Object.fromEntries(changed.map((k) => [k, row[k]])),
                  message: `Madde tipi güncellendi: ${row.key} (${changed.join(', ')}).`,
                },
              ]
            : [],
        };
      });
      res.json({ itemType: itemTypeView(out.row), version: out.version });
    }),
  );

  // ---- Bag tipleri -------------------------------------------------------
  const fixedLinks = wrap(async (req) => {
    await assertPerm(req, 'manage_data_model');
    throw bad('Bağlantı türleri ve uçları sabittir.', 409, 'SYSTEM_TYPE');
  });
  r.post('/data-model/link-types', fixedLinks);
  r.delete('/data-model/link-types/:key', fixedLinks);
  r.post('/data-model/rules', fixedLinks);
  r.delete('/data-model/rules/:id', fixedLinks);

  r.patch(
    '/data-model/link-types/:key',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_data_model');
      const b = req.body || {};
      if (!BUILTIN_LINK_TYPES.some((t) => t.key === req.params.key)) throw notFound('Bağlantı tipi');
      for (const f of ['key', 'isSystem', 'definesTree', 'countsAsVerification'])
        if (b[f] !== undefined)
          throw bad(
            `${f} değiştirilemez (ağaç ve doğrulama anlamı profil tarafından sabitlenir).`,
            400,
            'IMMUTABLE_FIELD',
          );
      const out = await mutateModel(req, async (tx, { pid }) => {
        const before = await tx.linkType.findUnique({
          where: { projectId_key: { projectId: pid, key: req.params.key } },
        });
        if (!before) throw notFound('Bağlantı tipi');
        const data = linkTypePatch(b);
        if (before.definesTree && data.isActive === false)
          throw bad('Ağacı tanımlayan bağlantı türü pasifleştirilemez.', 409, 'TREE_LINK_TYPE');
        for (const field of ['category', 'permissionKey']) {
          if (b[field] !== undefined && b[field] !== before[field])
            throw bad(`${field} değiştirilemez.`, 400, 'IMMUTABLE_FIELD');
        }
        const row = await tx.linkType.update({ where: { id: before.id }, data });
        const changed = Object.keys(data).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(row[k]));
        return {
          row,
          audit: changed.length
            ? [
                {
                  action: 'DATA_MODEL_LINK_TYPE_UPDATE',
                  entityType: 'linkType',
                  entityId: row.id,
                  textId: row.key,
                  field: changed.join(','),
                  oldValue: Object.fromEntries(changed.map((k) => [k, before[k]])),
                  newValue: Object.fromEntries(changed.map((k) => [k, row[k]])),
                  message: `Bağlantı tipi güncellendi: ${row.key} (${changed.join(', ')}).`,
                },
              ]
            : [],
        };
      });
      res.json({ linkType: linkTypeView(out.row), version: out.version });
    }),
  );

  // ---- Kurallar ----------------------------------------------------------
  r.patch(
    '/data-model/rules/:id',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_data_model');
      const b = req.body || {};
      for (const f of ['linkTypeKey', 'fromItemType', 'toItemType', 'isSystem'])
        if (b[f] !== undefined) throw bad(`${f} değiştirilemez.`, 400, 'IMMUTABLE_FIELD');
      const data = {};
      const allowed = bool(b, 'allowed');
      const primary = bool(b, 'isPrimaryParentRule');
      const rank = int(b, 'rank');
      if (allowed !== undefined) data.allowed = allowed;
      if (rank !== undefined) data.rank = rank;
      const force = b.force === true;
      const out = await mutateModel(req, async (tx, { pid }) => {
        const before = await findRule(tx, pid, req.params.id);
        const rule = canonicalRule(before.linkTypeKey, before.fromItemType, before.toItemType);
        if (!rule) throw notFound('Kural');
        if (primary !== undefined && primary !== rule.isPrimaryParentRule)
          throw bad('Birincil üst kuralı değiştirilemez.', 400, 'IMMUTABLE_FIELD');
        const tightening = data.allowed === false && before.allowed;
        const reason = tightening ? await guardTightening(tx, req, pid, before, force) : null;
        const row = await tx.linkRule.update({ where: { id: before.id }, data });
        const changed = Object.keys(data).filter((k) => before[k] !== row[k]);
        return {
          row,
          violations: reason?.violations ?? null,
          audit: changed.length
            ? [
                {
                  action: 'DATA_MODEL_RULE_UPDATE',
                  entityType: 'linkRule',
                  entityId: row.id,
                  textId: `${row.linkTypeKey}: ${row.fromItemType} -> ${row.toItemType}`,
                  field: changed.join(','),
                  oldValue: Object.fromEntries(changed.map((k) => [k, before[k]])),
                  newValue: Object.fromEntries(changed.map((k) => [k, row[k]])),
                  reason: reason?.reason ?? null,
                  message: `Bağlantı kuralı güncellendi: ${row.linkTypeKey}: ${row.fromItemType} -> ${row.toItemType} (${changed
                    .map((k) => `${k}: ${before[k]} -> ${row[k]}`)
                    .join(
                      ', ',
                    )})${reason?.violations ? `; ${reason.violations.total} mevcut kayıt kurala aykırı kaldı (force)` : ''}.`,
                },
              ]
            : [],
        };
      });
      res.json({ rule: ruleView(out.row), version: out.version, violations: out.violations });
    }),
  );

  return r;
}

// ---------------------------------------------------------------------------
function itemTypePatch(b) {
  const out = {};
  const set = (k, v) => {
    if (v !== undefined) out[k] = v;
  };
  set('description', str(b, 'description', 2000));
  const prefix = str(b, 'prefix', 12);
  if (prefix !== undefined) {
    const p = prefix.toUpperCase();
    if (!PREFIX_RE.test(p))
      throw bad(
        'Önek (prefix) 1 ile 12 karakter uzunluğunda olmalı ve yalnızca büyük harf, rakam veya tire içermelidir. Önek yalnızca yeni kimliklerde kullanılır.',
        400,
        'INVALID_PREFIX',
      );
    out.prefix = p;
  }
  set('rank', int(b, 'rank', 0, 100000));
  const icon = str(b, 'icon', 32);
  if (icon !== undefined) out.icon = icon || null;
  const color = str(b, 'color', 31);
  if (color !== undefined) {
    if (color && !COLOR_RE.test(color))
      throw bad('color değeri bir renk anahtarı olmalıdır (örneğin teal).', 400, 'INVALID_FIELD');
    out.color = color || null;
  }
  set('defaultAttributes', jsonObj(b, 'defaultAttributes'));
  set('isActive', bool(b, 'isActive'));
  return out;
}

function linkTypePatch(b) {
  const out = {};
  const set = (k, v) => {
    if (v !== undefined) out[k] = v;
  };
  set('forwardNameTr', str(b, 'forwardNameTr', 120));
  set('forwardNameEn', str(b, 'forwardNameEn', 120));
  set('backwardNameTr', str(b, 'backwardNameTr', 120));
  set('backwardNameEn', str(b, 'backwardNameEn', 120));
  set('description', str(b, 'description', 2000));
  set('suspectOnSourceChange', bool(b, 'suspectOnSourceChange'));
  set('suspectOnTargetChange', bool(b, 'suspectOnTargetChange'));
  set('cardinality', jsonObj(b, 'cardinality', 2048));
  set('rank', int(b, 'rank', 0, 100000));
  set('isActive', bool(b, 'isActive'));
  return out;
}

async function assertUniquePrefix(tx, pid, prefix) {
  const p = await tx.itemType.findFirst({ where: { projectId: pid, prefix } });
  if (p) throw bad(`"${prefix}" öneki "${p.key}" tipinde kullanılıyor.`, 409, 'DUPLICATE_PREFIX');
}

async function findRule(tx, pid, id) {
  if (typeof id !== 'string' || id.length > 64) throw notFound('Kural');
  const row = await tx.linkRule.findFirst({ where: { id, projectId: pid } });
  if (!row) throw notFound('Kural');
  return row;
}

/**
 * Bir kuralı kapatmak:
 * mevcut baglar ya da agac ustleri ihlal edecekse force + gerekce olmadan 409
 * RULE_IN_USE. force ile: kural degisir, ihlaller tutarlilik raporunda listelenir
 * (veri SILINMEZ).
 */
async function guardTightening(tx, req, pid, rule, force) {
  const [row] = await tx.$queryRaw`
    SELECT
      (SELECT COUNT(*)::int FROM "TraceabilityLink" l
         JOIN "Requirement" f ON f."id" = l."fromId"
         LEFT JOIN "Requirement" tr ON tr."id" = l."toId"
         LEFT JOIN "TestCase" tt ON tt."id" = l."toId"
         LEFT JOIN "GlossaryTerm" tg ON tg."id" = l."toId"
       WHERE l."projectId" = ${pid} AND l."type" = ${rule.linkTypeKey}
         AND f."type" = ${rule.fromItemType}
         AND COALESCE(tr."type", tt."type", CASE WHEN tg."id" IS NOT NULL THEN 'glossary' END) = ${rule.toItemType}
      ) AS links,
      (SELECT COUNT(*)::int FROM "Requirement" c JOIN "Requirement" p ON p."id" = c."parentId"
       WHERE c."projectId" = ${pid} AND c."deletedAt" IS NULL AND c."type" = ${rule.toItemType}
         AND p."type" = ${rule.fromItemType}) AS parents`;
  const linkHits = row.links;
  const parentHits = rule.isPrimaryParentRule ? row.parents : 0;
  const total = linkHits + parentHits;
  if (total === 0) return null;
  if (!force)
    throw bad(
      `Kural sıkılaştırılırsa ${linkHits} mevcut bağlantı ve ${parentHits} üst düğüm ilişkisi yeni kurala aykırı kalır. ` +
        'Onaylamak için force: true ve gerekçe gönderin. Aykırı kayıtlar tutarlılık raporunda listelenir. Mevcut kayıtlar korunur.',
      409,
      'RULE_IN_USE',
      { violations: { links: linkHits, treeParents: parentHits, total } },
    );
  return {
    reason: reasonOf(req, 'Kural sıkılaştırma'),
    violations: { links: linkHits, treeParents: parentHits, total },
  };
}

/** Proje modeli <-> profil modeli farki (yalniz listeler). */
export async function profileDiff(pid) {
  const model = await getModel(prisma, pid);
  const project = await prisma.project.findUnique({ where: { id: pid }, select: { profile: true } });
  const profile = project?.profile ?? 'general';
  const ref = profileModelRows(profile, { existingProject: false });
  const diffFields = (a, b, fields) =>
    fields.filter((f) => JSON.stringify(a[f] ?? null) !== JSON.stringify(b[f] ?? null));
  const ITEM_CMP = ['nameTr', 'nameEn', 'level', 'rank', 'prefix', 'permissionComponent', 'isActive'];
  const LINK_CMP = [
    'forwardNameTr',
    'forwardNameEn',
    'backwardNameTr',
    'backwardNameEn',
    'category',
    'suspectOnSourceChange',
    'suspectOnTargetChange',
    'permissionKey',
    'isActive',
  ];
  const rk = (r) => `${r.linkTypeKey}|${r.fromItemType}|${r.toItemType}`;
  const projRules = new Map(model.rules.map((r) => [rk(r), r]));
  const refRules = new Map(ref.rules.map((r) => [rk(r), r]));
  const out = {
    profile,
    profileModel: profileModelSummary(profile),
    version: model.version,
    isBuiltin: model.isBuiltin,
    itemTypes: { missing: [], extra: [], changed: [] },
    linkTypes: { missing: [], extra: [], changed: [] },
    rules: { missing: [], extra: [], changed: [] },
  };
  for (const t of ref.itemTypes) {
    const p = model.itemType(t.key);
    if (!p) out.itemTypes.missing.push(itemTypeView(t));
    else {
      const f = diffFields(p, t, ITEM_CMP);
      if (f.length) out.itemTypes.changed.push({ key: t.key, fields: f, project: pick(p, f), profile: pick(t, f) });
    }
  }
  for (const p of model.itemTypes)
    if (!ref.itemTypes.some((t) => t.key === p.key)) out.itemTypes.extra.push(itemTypeView(p));
  for (const t of ref.linkTypes) {
    const p = model.linkType(t.key);
    if (!p) out.linkTypes.missing.push(linkTypeView(t));
    else {
      const f = diffFields(p, t, LINK_CMP);
      if (f.length) out.linkTypes.changed.push({ key: t.key, fields: f, project: pick(p, f), profile: pick(t, f) });
    }
  }
  for (const p of model.linkTypes)
    if (!ref.linkTypes.some((t) => t.key === p.key)) out.linkTypes.extra.push(linkTypeView(p));
  for (const [k, r] of refRules) {
    const p = projRules.get(k);
    if (!p) out.rules.missing.push(ruleView(r));
    else {
      const f = diffFields(
        { allowed: p.allowed !== false, isPrimaryParentRule: !!p.isPrimaryParentRule },
        { allowed: r.allowed !== false, isPrimaryParentRule: !!r.isPrimaryParentRule },
        ['allowed', 'isPrimaryParentRule'],
      );
      if (f.length)
        out.rules.changed.push({
          id: p.id ?? null,
          linkTypeKey: r.linkTypeKey,
          fromItemType: r.fromItemType,
          toItemType: r.toItemType,
          fields: f,
          project: { allowed: p.allowed !== false, isPrimaryParentRule: !!p.isPrimaryParentRule },
          profile: { allowed: r.allowed !== false, isPrimaryParentRule: !!r.isPrimaryParentRule },
        });
    }
  }
  for (const [k, p] of projRules) if (!refRules.has(k)) out.rules.extra.push(ruleView(p));
  out.identical = ['itemTypes', 'linkTypes', 'rules'].every((s) =>
    ['missing', 'extra', 'changed'].every((x) => out[s][x].length === 0),
  );
  return out;
}
