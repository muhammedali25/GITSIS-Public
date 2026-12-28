// ============================================================================
//  integrationRoutes.js — Adim 11 (sozlesme 18 §4–§6): proje duzeyinde dis sistem
//  baglamasi ve oge <-> dis kayit baglari. /api/projects/:pid altinda:
//
//    GET    /integrations/endpoints                 baglanabilir (etkin) uclar (kimlik bilgisi yok)
//    GET    /integrations/bindings                  projenin baglamalari
//    POST   /integrations/bindings                  { endpointId, externalProjectId, direction?, mapping?, reason }  (lider)
//    PATCH  /integrations/bindings/:id              { version, ..., reason }  (lider)
//    DELETE /integrations/bindings/:id              { reason }  (lider; dis bag varsa 409 BINDING_IN_USE)
//    POST   /integrations/bindings/:id/test         dis projeyi + tip / durum listesini getirir (TEK es zamanli cagri)
//    POST   /integrations/bindings/:id/work-packages  { entityType: requirement|defect, entityId } -> 202 (kuyruk)
//    POST   /integrations/bindings/:id/links        { entityType, entityId, externalId } -> 202 (varlik kuyrukta dogrulanir)
//    GET    /integrations/links?entityType=&entityIds=a,b   toplu onbellek okuma (dis cagri YOK, N+1 yok)
//    GET    /integrations/items/:entityType/:id     ogenin baglari + son isler
//    POST   /integrations/links/refresh             { linkIds? , bindingId? } -> 202 (durum cekme isi)
//    DELETE /integrations/links/:id                 { reason } (dis kayit silinmez)
//    GET    /integrations/jobs?status=              (lider) is kuyrugu
//    POST   /integrations/jobs/:id/retry            (lider) olu isi yeniden kuyruga al
//
//  Yetki (yeni izin anahtari YOK): baglama yonetimi = proje lideri; gereksinim icin is paketi
//  olusturma / baglama / kaldirma = o gereksinim tipinde `write`; kusur icin = kusur yazma
//  (verification.js kurali: execute_test ya da test write ya da lider); okuma = ogeyi okuma.
//  Gizlilik: oge etiketi > min(INTEGRATION_MAX_CLEARANCE, uc tavani) ise 403
//  INTEGRATION_CLEARANCE ve kuyruga HICBIR is yazilmaz (denetim satiri yazilir).
// ============================================================================
import express from 'express';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  reasonOf,
  isProjectLead,
  assertUuid,
} from './chainCommon.js';
import { userPermissions, permits, permitsExecuteTest } from './permissions.js';
import { componentKeyOf, currentModel } from './dataModel.js';
import { effectiveCeiling, openCredential } from './integrationEndpoints.js';
import { INTEGRATION_ADAPTERS, isExternalProjectId, isWorkPackageId } from './integrationOpenProject.js';
import { enqueueJobTx, pullJobPayload } from './integrationSync.js';
import { DEFECT_STATUSES } from './verification.js';

const DIRECTIONS = ['push', 'pull', 'both'];
const ENTITY_TYPES = ['requirement', 'defect'];
const MAPPING_KEYS = [
  'requirementTypes',
  'defaultTypeId',
  'defectTypeId',
  'severityPriority',
  'statusSuggestions',
  'commentOnChange',
  'pullIntervalMinutes',
];

// --- Hiz siniri ve es zamanlilik (sureç ici; kullanici / uc basina) --------------------
// Dis cagri yapan ya da is yazan uclar: elle yenileme (kullanici basina dakikada 30 istek),
// baglama sinamasi (kullanici basina 15 dakikada 10, uc basina TEK es zamanli sinama).
const REFRESH_WINDOW_MS = 60_000;
const REFRESH_LIMIT = 30;
const TEST_WINDOW_MS = 15 * 60_000;
const TEST_LIMIT = 10;
/** Son esitlemesi bu sureden yeni olan bag elle yenilemede atlanir. */
export const REFRESH_MIN_AGE_MS = 30_000;
const hitLog = new Map();
function takeHit(key, windowMs, limit) {
  const now = Date.now();
  const arr = (hitLog.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    hitLog.set(key, arr);
    return Math.ceil((windowMs - (now - arr[0])) / 1000);
  }
  arr.push(now);
  hitLog.set(key, arr);
  if (hitLog.size > 5000) for (const [k, v] of hitLog) if (!v.some((t) => now - t < windowMs)) hitLog.delete(k);
  return 0;
}
function assertRate(req, kind, windowMs, limit) {
  const wait = takeHit(`${kind}:${req.auth?.userId || req.ip || '?'}`, windowMs, limit);
  if (wait)
    throw bad('Çok fazla istek; biraz sonra yeniden deneyin.', 429, 'INTEGRATION_RATE_LIMITED', {
      retryAfterSec: wait,
    });
}
const testsInFlight = new Set();
/** Yalniz testler icin: sureç ici sayaclari sifirlar. */
export function resetIntegrationRateLimits() {
  hitLog.clear();
  testsInFlight.clear();
}

/** P2002 (bag benzersizligi, yaris) -> 409 EXTERNAL_LINK_EXISTS. */
async function linkExistsOnConflict(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e?.code === 'P2002') throw bad('Bu öğe bu bağlamada zaten bir dış kayda bağlı.', 409, 'EXTERNAL_LINK_EXISTS');
    throw e;
  }
}

/** Okuyanin gorebildigi (etiket SQL'de + tip okuma izni) baglarin sayisi. */
async function visibleLinkCount(db, req, pid, where) {
  const rows = await db.externalLink.findMany({
    where: { projectId: pid, ...where },
    select: { entityType: true, entityId: true },
  });
  if (!rows.length) return 0;
  const perms = await userPermissions(prisma, req);
  const reqIds = [...new Set(rows.filter((r) => r.entityType === 'requirement').map((r) => r.entityId))];
  const readableReq = new Set(
    reqIds.length
      ? (
          await db.requirement.findMany({
            where: { projectId: pid, id: { in: reqIds } },
            select: { id: true, type: true },
          })
        )
          .filter((r) => permits(perms, 'read', componentKeyOf('requirement', r.type)))
          .map((r) => r.id)
      : [],
  );
  const defIds = [...new Set(rows.filter((r) => r.entityType === 'defect').map((r) => r.entityId))];
  let readableDef = new Set();
  if (defIds.length) {
    const m = currentModel();
    const comps = [...new Set(m.typesOf('test').map((t) => m.componentKeyOf('testcase', t)))];
    if (comps.some((c) => permits(perms, 'read', c)))
      readableDef = new Set(
        (await db.defect.findMany({ where: { projectId: pid, id: { in: defIds } }, select: { id: true } })).map(
          (d) => d.id,
        ),
      );
  }
  return rows.filter((r) => (r.entityType === 'defect' ? readableDef : readableReq).has(r.entityId)).length;
}

function assertLead(req) {
  if (!isProjectLead(req))
    throw bad('Dış sistem bağlamalarını yalnız Proje Yürütücüsü yönetebilir.', 403, 'PERMISSION_DENIED');
}
const extId = (v, label) => {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) throw bad(`${label} geçersiz.`, 400, 'INVALID_MAPPING');
  return s;
};

/** Esleme dogrulama (bilinmeyen anahtar reddedilir). */
export function normalizeMapping(raw) {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('mapping nesne olmalı.', 400, 'INVALID_MAPPING');
  for (const k of Object.keys(raw))
    if (!MAPPING_KEYS.includes(k)) throw bad(`Bilinmeyen mapping anahtarı: ${k.slice(0, 40)}.`, 400, 'INVALID_MAPPING');
  const out = {};
  if (raw.requirementTypes !== undefined) {
    if (!raw.requirementTypes || typeof raw.requirementTypes !== 'object' || Array.isArray(raw.requirementTypes))
      throw bad('mapping.requirementTypes nesne olmalı.', 400, 'INVALID_MAPPING');
    const model = currentModel();
    out.requirementTypes = {};
    for (const [t, id] of Object.entries(raw.requirementTypes)) {
      if (!model.typesOf('requirement').includes(t))
        throw bad(`Bilinmeyen gereksinim türü: ${t.slice(0, 60)}.`, 400, 'INVALID_MAPPING');
      out.requirementTypes[t] = extId(id, 'Dış tip kimliği');
    }
  }
  for (const k of ['defaultTypeId', 'defectTypeId']) if (raw[k] !== undefined) out[k] = extId(raw[k], k);
  if (raw.severityPriority !== undefined) {
    if (!raw.severityPriority || typeof raw.severityPriority !== 'object')
      throw bad('mapping.severityPriority nesne olmalı.', 400, 'INVALID_MAPPING');
    out.severityPriority = {};
    for (const [sev, id] of Object.entries(raw.severityPriority)) {
      if (!['critical', 'major', 'minor', 'trivial'].includes(sev))
        throw bad(`Bilinmeyen önem: ${sev.slice(0, 20)}.`, 400, 'INVALID_MAPPING');
      out.severityPriority[sev] = extId(id, 'Öncelik kimliği');
    }
  }
  if (raw.statusSuggestions !== undefined) {
    if (!raw.statusSuggestions || typeof raw.statusSuggestions !== 'object' || Array.isArray(raw.statusSuggestions))
      throw bad('mapping.statusSuggestions nesne olmalı.', 400, 'INVALID_MAPPING');
    out.statusSuggestions = {};
    for (const [name, st] of Object.entries(raw.statusSuggestions).slice(0, 100)) {
      if (!DEFECT_STATUSES.includes(st))
        throw bad(`Öneri durumu ${DEFECT_STATUSES.join(' | ')} olmalı.`, 400, 'INVALID_MAPPING');
      out.statusSuggestions[String(name).slice(0, 120)] = st;
    }
  }
  if (raw.commentOnChange !== undefined) {
    if (typeof raw.commentOnChange !== 'boolean')
      throw bad('mapping.commentOnChange true/false olmalı.', 400, 'INVALID_MAPPING');
    out.commentOnChange = raw.commentOnChange;
  }
  if (raw.pullIntervalMinutes !== undefined) {
    if (!Number.isInteger(raw.pullIntervalMinutes) || raw.pullIntervalMinutes < 1 || raw.pullIntervalMinutes > 1440)
      throw bad('mapping.pullIntervalMinutes 1-1440 olmalı.', 400, 'INVALID_MAPPING');
    out.pullIntervalMinutes = raw.pullIntervalMinutes;
  }
  return out;
}

const bindingView = (b, ep) => ({
  id: b.id,
  endpointId: b.endpointId,
  endpoint: ep ? { id: ep.id, name: ep.name, kind: ep.kind, isActive: ep.isActive, baseUrl: ep.baseUrl } : null,
  externalProjectId: b.externalProjectId,
  externalProjectName: b.externalProjectName,
  direction: b.direction,
  mapping: b.mapping || {},
  isActive: b.isActive,
  version: b.version,
  lastPulledAt: b.lastPulledAt,
  createdAt: b.createdAt,
  updatedAt: b.updatedAt,
});
export const linkView = (l) => ({
  id: l.id,
  bindingId: l.bindingId,
  endpointId: l.endpointId,
  entityType: l.entityType,
  entityId: l.entityId,
  externalId: l.externalId,
  externalUrl: l.externalUrl,
  externalTitle: l.externalTitle,
  externalStatus: l.externalStatus,
  externalType: l.externalType,
  externalUpdatedAt: l.externalUpdatedAt,
  state: l.state,
  lastError: l.lastError,
  lastErrorCode: l.lastErrorCode,
  suggestion: l.suggestion,
  syncedVersion: l.syncedVersion,
  lastSyncedAt: l.lastSyncedAt,
  createdAt: l.createdAt,
});
const jobView = (j) => ({
  id: j.id,
  kind: j.kind,
  bindingId: j.bindingId,
  linkId: j.linkId,
  entityType: j.entityType,
  entityId: j.entityId,
  status: j.status,
  attempts: j.attempts,
  nextAttemptAt: j.nextAttemptAt,
  lastError: j.lastError,
  lastErrorCode: j.lastErrorCode,
  createdAt: j.createdAt,
  doneAt: j.doneAt,
});

/** İş başına sorgu yok: tüm kapsam kimlikleri okuyanın mevcut öğe görünürlüğüyle süzülür. */
async function jobViews(req, pid, jobs) {
  const refs = jobs.flatMap((j) => [
    ...(Array.isArray(j.payload?.itemRefs) ? j.payload.itemRefs : []),
    ...(ENTITY_TYPES.includes(j.entityType) && j.entityId ? [{ entityType: j.entityType, entityId: j.entityId }] : []),
  ]);
  const perms = await userPermissions(prisma, req);
  const visible = new Set();
  const readChunks = async (model, ids, select) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 1000)
      out.push(...(await model.findMany({ where: { projectId: pid, id: { in: ids.slice(i, i + 1000) } }, select })));
    return out;
  };
  const reqIds = [...new Set(refs.filter((r) => r.entityType === 'requirement').map((r) => r.entityId))];
  for (const row of await readChunks(prisma.requirement, reqIds, { id: true, type: true }))
    if (permits(perms, 'read', componentKeyOf('requirement', row.type))) visible.add(`requirement:${row.id}`);
  const defIds = [...new Set(refs.filter((r) => r.entityType === 'defect').map((r) => r.entityId))];
  const model = currentModel();
  if (defIds.length && model.typesOf('test').some((t) => permits(perms, 'read', model.componentKeyOf('testcase', t)))) {
    const rows = await readChunks(prisma.defect, defIds, { id: true, testCaseId: true });
    const testIds = [...new Set(rows.map((r) => r.testCaseId).filter(Boolean))];
    const tests = await readChunks(prisma.testCase, testIds, { id: true, type: true });
    const readableTests = new Set(
      tests.filter((t) => permits(perms, 'read', componentKeyOf('testcase', t.type))).map((t) => t.id),
    );
    for (const row of rows) if (!row.testCaseId || readableTests.has(row.testCaseId)) visible.add(`defect:${row.id}`);
  }
  return jobs.flatMap((j) => {
    const scoped = Array.isArray(j.payload?.itemRefs) ? j.payload.itemRefs : [];
    const itemRefs = scoped.filter((ref) => visible.has(`${ref.entityType}:${ref.entityId}`));
    // Eski kapsamı olmayan işler aynı biçimde kalır; gizli tekil ya da yalnız gizli kapsam dönmez.
    if (ENTITY_TYPES.includes(j.entityType) && j.entityId && !visible.has(`${j.entityType}:${j.entityId}`)) return [];
    if (scoped.length && !itemRefs.length) return [];
    const partial = itemRefs.length !== scoped.length || (!Array.isArray(j.payload?.itemRefs) && !j.entityId);
    return [{ ...jobView(j), ...(partial ? { lastError: null, lastErrorCode: null } : {}), itemRefs }];
  });
}

async function loadBinding(db, pid, id) {
  const b = await db.integrationBinding.findFirst({
    where: { id: String(id), projectId: pid },
    include: { endpoint: true },
  });
  if (!b) throw bad('Bağlama bulunamadı.', 404, 'NOT_FOUND');
  return b;
}

/** Oge gorunur + okunabilir mi; yazma isteniyorsa yazma yetkisi. Satiri doner. */
async function resolveEntity(req, pid, entityType, entityId, { write = false } = {}) {
  if (!ENTITY_TYPES.includes(entityType))
    throw bad('entityType requirement | defect olmalı.', 400, 'INVALID_ENTITY_TYPE');
  assertUuid(entityId, 'entityId');
  const perms = await userPermissions(prisma, req);
  if (entityType === 'requirement') {
    const r = await prisma.requirement.findFirst({ where: { id: entityId, projectId: pid } });
    const comp = r && componentKeyOf('requirement', r.type);
    if (!r || !permits(perms, 'read', comp)) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    if (write && !permits(perms, 'write', comp))
      throw bad('Bu gereksinimde yazma yetkiniz yok.', 403, 'PERMISSION_DENIED');
    return { row: r, code: r.text_id };
  }
  const d = await prisma.defect.findFirst({ where: { id: entityId, projectId: pid } });
  if (!d) throw bad('Kusur bulunamadı.', 404, 'NOT_FOUND');
  const m = currentModel();
  const comps = [...new Set(m.typesOf('test').map((t) => m.componentKeyOf('testcase', t)))];
  if (!comps.some((c) => permits(perms, 'read', c))) throw bad('Kusur bulunamadı.', 404, 'NOT_FOUND');
  if (write && !isProjectLead(req) && !comps.some((c) => permits(perms, 'write', c) || permitsExecuteTest(perms, c)))
    throw bad('Kusur kaydı değiştirme yetkiniz yok (execute_test).', 403, 'PERMISSION_DENIED');
  return { row: d, code: d.code };
}

/** Gizlilik tavani: asildiysa denetim satiri yazar ve 403 atar (kuyruga is yazilmaz). */
async function assertCeiling(req, pid, ep, entityType, ent) {
  const ceiling = effectiveCeiling(ep);
  const level = ent.row.clearanceLevel ?? 1;
  if (level <= ceiling) return;
  await projectTx(pid, (tx) =>
    audit(tx, pid, {
      action: 'INTEGRATION_BLOCKED',
      entityType,
      entityId: ent.row.id,
      textId: ent.code,
      actor: actorOf(req),
      newValue: auditValue({ endpointId: ep.id, clearance: level, ceiling }),
      message: `Dış sisteme gönderim engellendi (gizlilik tavanı ${ceiling}): ${ent.code}.`,
    }),
  );
  throw bad('Öğenin gizlilik seviyesi dış sisteme gönderim sınırını aşıyor.', 403, 'INTEGRATION_CLEARANCE', {
    ceiling,
  });
}

function assertPushable(b) {
  if (!b.isActive || !b.endpoint?.isActive) throw bad('Bağlama ya da uç pasif.', 409, 'INTEGRATION_INACTIVE');
  if (!['push', 'both'].includes(b.direction))
    throw bad('Bu bağlama dışarı gönderime kapalı (direction).', 409, 'INTEGRATION_DIRECTION');
}

/** Okunabilir ogelerin baglari (toplu). */
async function readableLinks(req, pid, entityType, ids) {
  if (!ENTITY_TYPES.includes(entityType))
    throw bad('entityType requirement | defect olmalı.', 400, 'INVALID_ENTITY_TYPE');
  const clean = [...new Set(ids.filter((x) => typeof x === 'string' && x))].slice(0, 1000);
  if (!clean.length) return [];
  const perms = await userPermissions(prisma, req);
  let visible;
  if (entityType === 'requirement') {
    const rows = await prisma.requirement.findMany({
      where: { projectId: pid, id: { in: clean } },
      select: { id: true, type: true },
    });
    visible = rows.filter((r) => permits(perms, 'read', componentKeyOf('requirement', r.type))).map((r) => r.id);
  } else {
    const m = currentModel();
    const comps = [...new Set(m.typesOf('test').map((t) => m.componentKeyOf('testcase', t)))];
    if (!comps.some((c) => permits(perms, 'read', c))) return [];
    visible = (
      await prisma.defect.findMany({ where: { projectId: pid, id: { in: clean } }, select: { id: true } })
    ).map((d) => d.id);
  }
  if (!visible.length) return [];
  return prisma.externalLink.findMany({
    where: { projectId: pid, entityType, entityId: { in: visible } },
    orderBy: { createdAt: 'asc' },
  });
}

export function integrationProjectRouter({ adapters = INTEGRATION_ADAPTERS } = {}) {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/integrations/endpoints',
    wrap(async (req, res) => {
      assertLead(req);
      const rows = await prisma.integrationEndpoint.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
      res.set('Cache-Control', 'no-store').json({
        data: rows.map((e) => ({
          id: e.id,
          name: e.name,
          kind: e.kind,
          baseUrl: e.baseUrl,
          effectiveMaxClearance: effectiveCeiling(e),
          hasCredential: Boolean(e.secretEnc),
        })),
      });
    }),
  );

  r.get(
    '/integrations/bindings',
    wrap(async (req, res) => {
      const rows = await prisma.integrationBinding.findMany({
        where: { projectId: req.params.pid },
        include: { endpoint: true },
        orderBy: { createdAt: 'asc' },
      });
      res.set('Cache-Control', 'no-store').json({ data: rows.map((b) => bindingView(b, b.endpoint)) });
    }),
  );

  r.post(
    '/integrations/bindings',
    wrap(async (req, res) => {
      assertLead(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const reason = reasonOf(req, 'Gerekçe');
      if (typeof b.endpointId !== 'string') throw bad('endpointId zorunlu.', 400, 'INVALID_FIELD');
      const ep = await prisma.integrationEndpoint.findUnique({ where: { id: b.endpointId } });
      if (!ep || !ep.isActive) throw bad('Uç bulunamadı ya da pasif.', 404, 'NOT_FOUND');
      if (!adapters[ep.kind]) throw bad('Bu uç türü için bağlayıcı yok.', 400, 'INTEGRATION_KIND');
      if (!isExternalProjectId(b.externalProjectId))
        throw bad('externalProjectId geçersiz (harf, rakam, - _).', 400, 'INVALID_FIELD');
      const direction = b.direction ?? 'both';
      if (!DIRECTIONS.includes(direction)) throw bad('direction push | pull | both olmalı.', 400, 'INVALID_FIELD');
      const mapping = normalizeMapping(b.mapping);
      const out = await projectTx(pid, async (tx) => {
        const row = await tx.integrationBinding.create({
          data: {
            projectId: pid,
            endpointId: ep.id,
            externalProjectId: b.externalProjectId,
            externalProjectName: typeof b.externalProjectName === 'string' ? b.externalProjectName.slice(0, 200) : '',
            direction,
            mapping,
            createdBy: actorOf(req),
          },
        });
        await audit(tx, pid, {
          action: 'INTEGRATION_BIND',
          entityType: 'project',
          entityId: row.id,
          actor: actorOf(req),
          reason,
          newValue: auditValue({
            endpointId: ep.id,
            endpoint: ep.name,
            externalProjectId: b.externalProjectId,
            direction,
            mapping,
          }),
          message: `Dış sistem bağlandı: ${ep.name} → ${b.externalProjectId} (${direction}).`,
        });
        return row;
      });
      res.status(201).json(bindingView(out, ep));
    }),
  );

  r.patch(
    '/integrations/bindings/:id',
    wrap(async (req, res) => {
      assertLead(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const reason = reasonOf(req, 'Gerekçe');
      const cur = await loadBinding(prisma, pid, req.params.id);
      if (!Number.isInteger(b.version)) throw bad('version zorunlu.', 400, 'INVALID_FIELD');
      const data = {};
      if (b.externalProjectId !== undefined) {
        if (!isExternalProjectId(b.externalProjectId)) throw bad('externalProjectId geçersiz.', 400, 'INVALID_FIELD');
        data.externalProjectId = b.externalProjectId;
      }
      if (b.externalProjectName !== undefined) data.externalProjectName = String(b.externalProjectName).slice(0, 200);
      if (b.direction !== undefined) {
        if (!DIRECTIONS.includes(b.direction)) throw bad('direction push | pull | both olmalı.', 400, 'INVALID_FIELD');
        data.direction = b.direction;
      }
      if (b.mapping !== undefined) data.mapping = normalizeMapping(b.mapping);
      if (b.isActive !== undefined) {
        if (typeof b.isActive !== 'boolean') throw bad('isActive true/false olmalı.', 400, 'INVALID_FIELD');
        data.isActive = b.isActive;
      }
      if (!Object.keys(data).length) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
      const out = await projectTx(pid, async (tx) => {
        const n = await tx.integrationBinding.updateMany({
          where: { id: cur.id, version: b.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (n.count !== 1)
          throw Object.assign(bad('Bağlama değişti. Ekranı yenileyin.', 409, 'VERSION_CONFLICT'), {
            currentVersion: cur.version,
          });
        await audit(tx, pid, {
          action: 'INTEGRATION_BIND_UPDATE',
          entityType: 'project',
          entityId: cur.id,
          actor: actorOf(req),
          reason,
          field: Object.keys(data).join(','),
          oldValue: auditValue(Object.fromEntries(Object.keys(data).map((k) => [k, cur[k]]))),
          newValue: auditValue(data),
          message: `Dış sistem bağlaması güncellendi: ${cur.endpoint.name} → ${data.externalProjectId || cur.externalProjectId}.`,
        });
        return tx.integrationBinding.findUnique({ where: { id: cur.id } });
      });
      res.json(bindingView(out, cur.endpoint));
    }),
  );

  r.delete(
    '/integrations/bindings/:id',
    wrap(async (req, res) => {
      assertLead(req);
      const pid = req.params.pid;
      const reason = reasonOf(req, 'Gerekçe');
      const cur = await loadBinding(prisma, pid, req.params.id);
      // Sayim ve silme AYNI proje kilidi altinda (bag olusturma yollari ayni kilidi alir):
      // arada olusan bag denetimsiz kaskadla silinemez. Karar tum satirlarla verilir; yanitta
      // yalniz okuyanin gorebildigi baglar sayilir, gizli bag varsa sayisiz `hiddenLinks: true`.
      await projectTx(pid, async (tx) => {
        const used = await tx.$queryRaw`SELECT COUNT(*)::int AS n FROM "ExternalLink" WHERE "bindingId" = ${cur.id}`;
        if (used[0].n) {
          const visible = await visibleLinkCount(tx, req, pid, { bindingId: cur.id });
          throw bad(
            'Bağlamanın dış bağlantıları var; önce bağlantıları kaldırın ya da bağlamayı pasifleştirin.',
            409,
            'BINDING_IN_USE',
            { links: visible, hiddenLinks: used[0].n > visible },
          );
        }
        await tx.integrationBinding.delete({ where: { id: cur.id } });
        await audit(tx, pid, {
          action: 'INTEGRATION_UNBIND',
          entityType: 'project',
          entityId: cur.id,
          actor: actorOf(req),
          reason,
          message: `Dış sistem bağlaması kaldırıldı: ${cur.endpoint.name} → ${cur.externalProjectId}.`,
        });
      });
      res.json({ ok: true });
    }),
  );

  r.post(
    '/integrations/bindings/:id/test',
    wrap(async (req, res) => {
      assertLead(req);
      const b = await loadBinding(prisma, req.params.pid, req.params.id);
      const adapter = adapters[b.endpoint.kind];
      if (!adapter) throw bad('Bu uç türü için bağlayıcı yok.', 400, 'INTEGRATION_KIND');
      if (!b.endpoint.isActive) throw bad('Uç pasif.', 409, 'INTEGRATION_INACTIVE');
      const credential = openCredential(b.endpoint);
      if (b.endpoint.secretEnc && !credential)
        throw bad('Uç kimlik bilgisi çözülemedi; yönetici yeniden girmeli.', 409, 'INTEGRATION_CREDENTIAL_UNREADABLE');
      // Uc basina tek es zamanli sinama + kullanici basina hiz siniri (dis sistemin anahtari
      // kilitlenmesin, arka uc soketleri baglanmasin).
      if (testsInFlight.has(b.endpointId))
        throw bad('Bu uç için bir sınama zaten sürüyor; bitince yeniden deneyin.', 409, 'INTEGRATION_TEST_BUSY');
      assertRate(req, 'binding-test', TEST_WINDOW_MS, TEST_LIMIT);
      testsInFlight.add(b.endpointId);
      try {
        res
          .set('Cache-Control', 'no-store')
          .json(await adapter.describeProject(b.endpoint, credential, b.externalProjectId));
      } finally {
        testsInFlight.delete(b.endpointId);
      }
    }),
  );

  r.post(
    '/integrations/bindings/:id/work-packages',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const body = req.body || {};
      const b = await loadBinding(prisma, pid, req.params.id);
      assertPushable(b);
      const ent = await resolveEntity(req, pid, body.entityType, body.entityId, { write: true });
      await assertCeiling(req, pid, b.endpoint, body.entityType, ent);
      const out = await linkExistsOnConflict(() =>
        projectTx(pid, async (tx) => {
          const exists = await tx.$queryRaw`SELECT 1 FROM "ExternalLink"
          WHERE "bindingId" = ${b.id} AND "entityType" = ${body.entityType} AND "entityId" = ${ent.row.id}`;
          if (exists.length) throw bad('Bu öğe bu bağlamada zaten bir dış kayda bağlı.', 409, 'EXTERNAL_LINK_EXISTS');
          const link = await tx.externalLink.create({
            data: {
              projectId: pid,
              bindingId: b.id,
              endpointId: b.endpointId,
              entityType: body.entityType,
              entityId: ent.row.id,
              state: 'pending_create',
              clearanceLevel: ent.row.clearanceLevel ?? 1,
              createdBy: actorOf(req),
            },
          });
          const job = await enqueueJobTx(tx, {
            projectId: pid,
            endpointId: b.endpointId,
            bindingId: b.id,
            linkId: link.id,
            kind: 'create_work_package',
            entityType: body.entityType,
            entityId: ent.row.id,
            clearanceLevel: ent.row.clearanceLevel ?? 1,
            createdBy: actorOf(req),
          });
          await audit(tx, pid, {
            action: 'INTEGRATION_WP_REQUESTED',
            entityType: body.entityType,
            entityId: ent.row.id,
            textId: ent.code,
            actor: actorOf(req),
            newValue: auditValue({ endpointId: b.endpointId, bindingId: b.id, jobId: job.id }),
            message: `Dış sistemde iş paketi oluşturma istendi: ${ent.code} (${b.endpoint.name}).`,
          });
          return { link, job };
        }),
      );
      res.status(202).json({ link: linkView(out.link), job: jobView(out.job) });
    }),
  );

  r.post(
    '/integrations/bindings/:id/links',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const body = req.body || {};
      const b = await loadBinding(prisma, pid, req.params.id);
      if (!b.isActive || !b.endpoint?.isActive) throw bad('Bağlama ya da uç pasif.', 409, 'INTEGRATION_INACTIVE');
      const externalId = typeof body.externalId === 'number' ? String(body.externalId) : body.externalId;
      if (!isWorkPackageId(externalId)) throw bad('externalId iş paketi numarası olmalı.', 400, 'INVALID_FIELD');
      const ent = await resolveEntity(req, pid, body.entityType, body.entityId, { write: true });
      await assertCeiling(req, pid, b.endpoint, body.entityType, ent);
      const out = await linkExistsOnConflict(() =>
        projectTx(pid, async (tx) => {
          const exists = await tx.$queryRaw`SELECT 1 FROM "ExternalLink"
          WHERE "bindingId" = ${b.id} AND "entityType" = ${body.entityType} AND "entityId" = ${ent.row.id}`;
          if (exists.length) throw bad('Bu öğe bu bağlamada zaten bir dış kayda bağlı.', 409, 'EXTERNAL_LINK_EXISTS');
          const link = await tx.externalLink.create({
            data: {
              projectId: pid,
              bindingId: b.id,
              endpointId: b.endpointId,
              entityType: body.entityType,
              entityId: ent.row.id,
              externalId,
              state: 'pending_verify',
              clearanceLevel: ent.row.clearanceLevel ?? 1,
              createdBy: actorOf(req),
            },
          });
          const job = await enqueueJobTx(tx, {
            projectId: pid,
            endpointId: b.endpointId,
            bindingId: b.id,
            linkId: link.id,
            kind: 'verify_link',
            entityType: body.entityType,
            entityId: ent.row.id,
            clearanceLevel: ent.row.clearanceLevel ?? 1,
            createdBy: actorOf(req),
          });
          await audit(tx, pid, {
            action: 'INTEGRATION_LINK_REQUESTED',
            entityType: body.entityType,
            entityId: ent.row.id,
            textId: ent.code,
            actor: actorOf(req),
            newValue: auditValue({ endpointId: b.endpointId, externalId, jobId: job.id }),
            message: `Dış iş paketine bağlama istendi: ${ent.code} ↔ #${externalId} (${b.endpoint.name}).`,
          });
          return { link, job };
        }),
      );
      res.status(202).json({ link: linkView(out.link), job: jobView(out.job) });
    }),
  );

  r.get(
    '/integrations/links',
    wrap(async (req, res) => {
      const ids = String(req.query.entityIds || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const rows = await readableLinks(req, req.params.pid, String(req.query.entityType || ''), ids);
      res.set('Cache-Control', 'no-store').json({ data: rows.map(linkView) });
    }),
  );

  r.get(
    '/integrations/items/:entityType/:id',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const ent = await resolveEntity(req, pid, req.params.entityType, req.params.id);
      const links = await prisma.externalLink.findMany({
        where: { projectId: pid, entityType: req.params.entityType, entityId: ent.row.id },
        orderBy: { createdAt: 'asc' },
      });
      const jobs = await prisma.integrationJob.findMany({
        where: {
          projectId: pid,
          OR: [
            { entityType: req.params.entityType, entityId: ent.row.id },
            {
              kind: 'pull_status',
              payload: {
                path: ['itemRefs'],
                array_contains: [{ entityType: req.params.entityType, entityId: ent.row.id }],
              },
            },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
      res.set('Cache-Control', 'no-store').json({ links: links.map(linkView), jobs: await jobViews(req, pid, jobs) });
    }),
  );

  r.post(
    '/integrations/links/refresh',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const body = req.body || {};
      let links;
      if (Array.isArray(body.linkIds)) {
        const all = await prisma.externalLink.findMany({
          where: { projectId: pid, id: { in: body.linkIds.map(String).slice(0, 1000) } },
        });
        // Okuma yetkisi: baglarin ogeleri okunabilir olmali.
        const ok = new Set();
        for (const t of ENTITY_TYPES) {
          const part = all.filter((l) => l.entityType === t);
          for (const l of await readableLinks(
            req,
            pid,
            t,
            part.map((x) => x.entityId),
          ))
            ok.add(l.id);
        }
        links = all.filter((l) => ok.has(l.id));
      } else if (typeof body.bindingId === 'string') {
        assertLead(req);
        await loadBinding(prisma, pid, body.bindingId);
        links = null;
      } else throw bad('linkIds ya da bindingId zorunlu.', 400, 'INVALID_FIELD');
      assertRate(req, 'refresh', REFRESH_WINDOW_MS, REFRESH_LIMIT);
      // Son esitlemesi esikten yeni olan baglar atlanir (dis sisteme gereksiz cagri yok).
      let skipped = 0;
      if (links) {
        const fresh = Date.now() - REFRESH_MIN_AGE_MS;
        const before = links.length;
        links = links.filter((l) => !l.lastSyncedAt || l.lastSyncedAt.getTime() < fresh);
        skipped = before - links.length;
      }
      const groups = new Map();
      if (links) for (const l of links) groups.set(l.bindingId, [...(groups.get(l.bindingId) || []), l.id]);
      else groups.set(body.bindingId, null);
      const jobs = [];
      let directionBlocked = 0;
      await projectTx(pid, async (tx) => {
        for (const [bindingId, ids] of groups) {
          const b = await tx.integrationBinding.findFirst({ where: { id: bindingId, projectId: pid } });
          if (!b || !b.isActive) continue;
          // Yalniz gonderim (push) baglamasinda iceri cekme yok.
          if (!['pull', 'both'].includes(b.direction)) {
            directionBlocked += 1;
            continue;
          }
          // Ayni baglama icin bekleyen / calisan cekme isi varken yenisi yazilmaz: bekleyen ise
          // kimlikler eklenir (ya da tum baglama), calisan is oldugu gibi doner.
          const open = await tx.integrationJob.findMany({
            where: { bindingId: b.id, kind: 'pull_status', status: { in: ['pending', 'running'] } },
            orderBy: { createdAt: 'asc' },
          });
          const full = open.find((j) => !Array.isArray(j.payload?.linkIds));
          if (full) {
            if (full.status === 'pending') {
              const payload = await pullJobPayload(tx, pid, b.id, full.payload || {});
              const changed = await tx.integrationJob.updateMany({
                where: { id: full.id, status: 'pending' },
                data: { payload, lastError: null, lastErrorCode: null },
              });
              if (changed.count) {
                jobs.push({ ...full, payload, lastError: null, lastErrorCode: null });
                continue;
              }
            }
            if (full.status === 'running' && Array.isArray(full.payload?.selectedLinkIds)) {
              const desired = ids || (await pullJobPayload(tx, pid, b.id, {})).selectedLinkIds;
              if (desired.every((id) => full.payload.selectedLinkIds.includes(id))) {
                jobs.push(full);
                continue;
              }
            }
            // Çalışan tam iş yalnız seçim anındaki bağları kapsar. Eski kapsamı
            // bilinmeyen ya da yeni bağları kapsamayan iş yeni isteği yutmamalı.
          }
          const pending = open.find((j) => j.status === 'pending' && j.id !== full?.id);
          if (pending) {
            const merged = ids ? [...new Set([...(pending.payload?.linkIds || []), ...ids])].slice(0, 5000) : null;
            const payload = await pullJobPayload(
              tx,
              pid,
              b.id,
              merged ? { ...(pending.payload || {}), linkIds: merged } : {},
            );
            // Kosullu birlestirme: isleyici isi okuma ile yazma arasinda sahiplendiyse (eski
            // yukle) bu kimlikler o iste cekilmez; yeni is yazilir (birlesen kimlik kaybolmaz).
            const n = await tx.integrationJob.updateMany({
              where: { id: pending.id, status: 'pending' },
              data: { payload, lastError: null, lastErrorCode: null },
            });
            if (n.count === 1) {
              jobs.push({ ...pending, payload, lastError: null, lastErrorCode: null });
              continue;
            }
          }
          const running = !pending && open.find((j) => j.status === 'running' && Array.isArray(j.payload?.linkIds));
          if (
            running &&
            ids &&
            ids.every((x) => (running.payload.selectedLinkIds || running.payload.linkIds).includes(x))
          ) {
            jobs.push(running);
            continue;
          }
          jobs.push(
            await enqueueJobTx(tx, {
              projectId: pid,
              endpointId: b.endpointId,
              bindingId: b.id,
              kind: 'pull_status',
              payload: ids ? { linkIds: ids } : {},
              createdBy: actorOf(req),
            }),
          );
        }
      });
      if (!jobs.length && directionBlocked)
        throw bad('Bu bağlama içeri çekmeye kapalı (yalnız gönderim).', 409, 'INTEGRATION_DIRECTION');
      res.status(202).json({ jobs: await jobViews(req, pid, jobs), ...(skipped ? { skipped } : {}) });
    }),
  );

  r.delete(
    '/integrations/links/:id',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const reason = reasonOf(req, 'Gerekçe');
      const l = await prisma.externalLink.findFirst({ where: { id: String(req.params.id), projectId: pid } });
      if (!l) throw bad('Dış bağlantı bulunamadı.', 404, 'NOT_FOUND');
      const ent = await resolveEntity(req, pid, l.entityType, l.entityId, { write: true });
      await projectTx(pid, async (tx) => {
        // Dis cagrisi suren (kirasi gecerli) is varken bag kaldirilmaz: olusan dis kayit yetim kalir.
        const now = new Date();
        const running = await tx.integrationJob.count({
          where: { linkId: l.id, status: 'running', lockedUntil: { gte: now } },
        });
        if (running)
          throw bad(
            'Bu bağlantı için dış sistemde süren bir iş var; iş bitince yeniden deneyin.',
            409,
            'INTEGRATION_JOB_RUNNING',
          );
        await tx.integrationJob.deleteMany({
          where: {
            linkId: l.id,
            OR: [{ status: 'pending' }, { status: 'running', lockedUntil: { lt: now } }],
          },
        });
        await tx.externalLink.delete({ where: { id: l.id } });
        await audit(tx, pid, {
          action: 'INTEGRATION_UNLINK',
          entityType: l.entityType,
          entityId: l.entityId,
          textId: ent.code,
          actor: actorOf(req),
          reason,
          oldValue: auditValue({ externalId: l.externalId, endpointId: l.endpointId }),
          message: `Dış bağlantı kaldırıldı: ${ent.code} ↔ #${l.externalId || '?'} (dış kayıt silinmedi).`,
        });
      });
      res.json({ ok: true });
    }),
  );

  r.get(
    '/integrations/jobs',
    wrap(async (req, res) => {
      assertLead(req);
      const where = { projectId: req.params.pid };
      if (['pending', 'running', 'done', 'dead'].includes(String(req.query.status)))
        where.status = String(req.query.status);
      const rows = await prisma.integrationJob.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 });
      res.set('Cache-Control', 'no-store').json({ data: await jobViews(req, req.params.pid, rows) });
    }),
  );

  r.post(
    '/integrations/jobs/:id/retry',
    wrap(async (req, res) => {
      assertLead(req);
      const pid = req.params.pid;
      const j = await prisma.integrationJob.findFirst({ where: { id: String(req.params.id), projectId: pid } });
      if (!j) throw bad('İş bulunamadı.', 404, 'NOT_FOUND');
      if (j.status !== 'dead') throw bad('Yalnız ölü (dead) iş yeniden denenebilir.', 409, 'JOB_NOT_DEAD');
      const out = await projectTx(pid, async (tx) => {
        const n = await tx.integrationJob.update({
          where: { id: j.id },
          data: { status: 'pending', attempts: 0, nextAttemptAt: new Date(), lastError: null, lastErrorCode: null },
        });
        if (j.linkId)
          await tx.externalLink.updateMany({
            where: { id: j.linkId, state: 'error' },
            data: { state: j.kind === 'verify_link' ? 'pending_verify' : 'pending_create' },
          });
        await audit(tx, pid, {
          action: 'INTEGRATION_JOB_RETRY',
          entityType: j.entityType || 'project',
          entityId: j.entityId || j.id,
          actor: actorOf(req),
          message: `Dış sistem işi yeniden kuyruğa alındı: ${j.kind}.`,
        });
        return n;
      });
      const views = await jobViews(req, pid, [out]);
      res.json(views[0] || { id: out.id, status: out.status, itemRefs: [] });
    }),
  );

  return r;
}
