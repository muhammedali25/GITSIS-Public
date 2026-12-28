// ============================================================================
//  cmsBridge.js — GITSIS ↔ CMS köprüsü (2026-12).
//
//  1) Kullanıcı rotaları  /api/projects/:pid/cms/...   (oturum + proje erişim guard'ı arkasında)
//     CMS parça / doküman / ürün ağacı okuma ve ürün ağacı değişiklik talebi gönderme. CMS'e giden
//     her istekte "requester" oturumdaki kullanıcıdır; anahtar (CMS_TOKEN) tarayıcıya hiç gitmez.
//  2) Servis API'si       /api/ext/v1/...              (requireAuth'tan ÖNCE bağlanır)
//     CMS'in GITSIS'ten veri çekmesi için: bir CMS dokümanına referans veren gereksinimler.
//     Kimlik: "Authorization: Bearer <belirteç>", sunucuda yalnız SHA-256 özeti tutulur
//     (CMS_INBOUND_TOKEN_SHA256, virgülle birden çok — döndürme için).
//  3) Giden kuyruk (CmsOutbox)
//     Gereksinim içeriği değişince (anlamı değiştirmeyen düzeltme hariç) ilgili her CMS dokümanı
//     için "doküman güncellenmeli" olayı AYNI transaction'da kuyruğa yazılır; çalışan yeniden
//     denemeli gönderir. CMS 404 (doküman CMS'te yok) → ignored; diğer 4xx → failed.
//     Aynı kuyruk "document-status" olaylarını da taşır: CMS numaralı belgeler periyodik taranır
//     (CMS_DOC_SCAN_INTERVAL_MS, varsayılan 60 sn); görüşe/onaya sunulma, onay, taslağa dönüş CMS'e
//     bildirilir (scanCmsDocumentStates). CMS verisini değiştirmez, yalnız uyarı gösterir.
//  4) Ürün ağacı aktarımı  /api/projects/:pid/cms/tree-import/...
//     CMS'ten okunan ağaç bileşen ağacına KALICI yazılır (cmsPartNo ile eşlenir, silme yapılmaz).
//  5) CMS'ten gelen olaylar  POST /api/ext/v1/cms-events → CmsInboundEvent
//     İzlenen CMS dokümanında yeni sürüm / pasife alma; kullanıcı rotası /cms/inbound-events.
// ============================================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import { prisma, wrap, bad, assertPerm, actorOf, fail } from './chainCommon.js';
import { cmsAllowHttp, cmsAscii, cmsConfig, cmsProjectCode, NUMBER_RE } from './cmsAdapter.js';
import { integrationRequest } from './integrationHttp.js';
import { logger } from './logger.js';
import { componentWrite } from './componentRecovery.js';
import { currentClearance, assertFullProjectClearance } from './access.js';

import { bridgeProjects } from './cmsAdapter.js';

export function appBaseUrl(env = process.env) {
  const raw = String(env.PUBLIC_APP_URL || env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')[0]
    .trim();
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return 'http://localhost:5173';
  }
}

// --- CMS'e giden çağrı ------------------------------------------------------------------------
let caCache;
function caPem(env) {
  if (!env.CMS_CA_FILE) return undefined;
  if (caCache === undefined) {
    try {
      caCache = fs.readFileSync(env.CMS_CA_FILE, 'utf8');
    } catch {
      caCache = null;
      logger.warn('cms.ca_unreadable', {});
    }
  }
  return caCache || undefined;
}

export { bridgeProjects };
export const bridgeReady = (env = process.env) =>
  bridgeProjects(env).length > 0 && cmsConfig({ id: '', codePrefix: '' }, env).ready;

const treePaths = new Set(['/projects/search', '/boms/search', '/boms/read']);
const isTreeRoute = (req) =>
  (req.method === 'POST' &&
    (treePaths.has(req.path) ||
      ['/tree-import/source', '/tree-import/preview', '/tree-import/apply'].includes(req.path))) ||
  (req.method === 'GET' && ['/tree-imports', '/tree-alerts'].includes(req.path));
const treeReady = (env = process.env) => cmsConfig({ id: '', codePrefix: '' }, env).treeReady;

const unavailable = () => bad('CMS yanıt vermedi. Biraz sonra tekrar deneyin.', 502, 'CMS_UNAVAILABLE');

/**
 * CMS /api/v1 çağrısı. Başarılı yanıtta JSON döner; CMS'in 4xx hatası kod/ileti korunarak
 * (`CMS_<KOD>`) iletilir, ağ / 5xx hataları CMS_UNAVAILABLE olur. `raw: true` durum kodunu da döndürür.
 */
export async function cmsCall(
  { method = 'GET', path, query, body, idempotencyKey, raw = false, timeoutMs = 20000, maxBytes = 2 * 1024 * 1024 },
  { env = process.env, transport = integrationRequest } = {},
) {
  if (!(method === 'POST' && treePaths.has(path) ? treeReady(env) : bridgeReady(env)))
    throw bad('CMS bağlantısı yapılandırılmamış.', 409, 'CMS_NOT_READY');
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  const headers = { Accept: 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  let res;
  try {
    res = await transport(
      {
        baseUrl: env.CMS_BASE_URL,
        allowHttp: cmsAllowHttp(env),
        caPem: caPem(env),
        timeoutMs,
        maxResponseBytes: maxBytes,
      },
      {
        method,
        path: '/v1' + path + (qs ? '?' + qs : ''),
        headers,
        body,
        secretHeader: { name: 'Authorization', value: 'Bearer ' + env.CMS_TOKEN },
      },
    );
  } catch (e) {
    logger.warn('cms.call_failed', { path, code: e?.code });
    if (raw) return { status: 0, json: null, error: e?.code || 'INTEGRATION_UNREACHABLE' };
    throw unavailable();
  }
  if (raw) return { status: res.status, json: res.json };
  if (res.status >= 200 && res.status < 300) return res.json;
  const j = res.json && typeof res.json === 'object' ? res.json : {};
  if (res.status >= 400 && res.status < 500 && typeof j.code === 'string') {
    const code = 'CMS_' + j.code.replace(/[^A-Z0-9_]/g, '').slice(0, 60);
    const status = [401, 403].includes(res.status) && j.code !== 'REQUESTER_UNKNOWN' ? 502 : res.status;
    throw bad(
      String(j.message || 'CMS isteği reddetti.').slice(0, 300),
      status,
      code,
      j.traceId ? { traceId: String(j.traceId).slice(0, 40) } : undefined,
    );
  }
  throw unavailable();
}

// --- Kullanıcı rotaları -----------------------------------------------------------------------
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const enc = encodeURIComponent;

async function requesterOf(req) {
  const id = actorOf(req);
  const u = id
    ? await prisma.user.findUnique({ where: { id }, select: { id: true, username: true, name: true } })
    : null;
  if (!u) throw bad('Oturum kullanıcısı bulunamadı.', 401, 'UNAUTHENTICATED');
  return { id: u.id, username: u.username, name: u.name };
}

async function projectOf(pid) {
  const p = await prisma.project.findUnique({ where: { id: pid }, select: { id: true, name: true, codePrefix: true } });
  if (!p) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  return p;
}

async function visibleNumbers(pid) {
  const max = Math.min(currentClearance() ?? 1, cmsConfig({ id: '', codePrefix: '' }).maxClearance);
  const rows = await prisma.$queryRaw`
    SELECT d AS no FROM "Requirement" r, unnest(r."relatedDocuments") d
      WHERE r."projectId" = ${pid} AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${max}
    UNION SELECT "documentNumber" FROM "Document"
      WHERE "projectId" = ${pid} AND "clearanceLevel" <= ${max} AND btrim("documentNumber") <> ''`;
  return documentNumbersOf(
    rows.map((x) => x.no),
    10000,
  );
}

export function cmsBridgeRouter({ call = cmsCall } = {}) {
  const r = express.Router({ mergeParams: true });
  r.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const active = isTreeRoute(req) ? treeReady() : bridgeReady() && bridgeProjects().includes(req.params.pid);
    if (!active && req.method === 'GET' && ['/inbound-events', '/tree-alerts'].includes(req.path))
      return res.json({ items: [] });
    if (!active && req.path !== '/status') return res.status(404).json({ code: 'CMS_NOT_READY' });
    next();
  });

  r.get(
    '/status',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const project = await projectOf(req.params.pid);
      const cfg = cmsConfig(project);
      const enabled = cfg.enabled && bridgeProjects().includes(req.params.pid);
      res.json({
        enabled,
        treeReady: cfg.treeReady && (currentClearance() ?? 1) >= cfg.maxClearance,
        treeReason: !cfg.treeReady ? 'unconfigured' : (currentClearance() ?? 1) < cfg.maxClearance ? 'clearance' : null,
        ready: enabled && cfg.ready && (currentClearance() ?? 1) >= cfg.maxClearance,
        projectCode: enabled ? cfg.projectCode : null,
      });
    }),
  );

  r.use((req, res, next) => {
    const { maxClearance } = cmsConfig({ id: '', codePrefix: '' });
    if (
      (!isTreeRoute(req) && (!bridgeReady() || !bridgeProjects().includes(req.params.pid))) ||
      (currentClearance() ?? 1) < maxClearance
    )
      return res.status(403).json({ code: 'CMS_FORBIDDEN' });
    next();
  });

  // Doküman arama — gereksinimin "İlgili dokümanlar" alanı için öneri listesi.
  r.get(
    '/documents',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.json(
        await call({
          path: '/documents',
          query: {
            q: str(req.query.q, 100),
            project: cmsProjectCode(await projectOf(req.params.pid)),
            partNo: str(req.query.partNo, 60),
            limit: Math.min(Number(req.query.limit) || 20, 100),
            cursor: str(req.query.cursor, 400),
          },
        }),
      );
    }),
  );
  r.get(
    '/documents/:no',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.json(await call({ path: '/documents/' + enc(str(req.params.no, 120)) }));
    }),
  );
  r.get(
    '/parts',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.json(
        await call({
          path: '/parts',
          query: {
            q: str(req.query.q, 100),
            project: cmsProjectCode(await projectOf(req.params.pid)),
            limit: Math.min(Number(req.query.limit) || 20, 100),
            cursor: str(req.query.cursor, 400),
          },
        }),
      );
    }),
  );
  r.get(
    '/parts/:no',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.json(await call({ path: '/parts/' + enc(str(req.params.no, 60)) }));
    }),
  );

  // Ürün ağacı (CMS/IFS kaynaklı) — arama ve okuma CMS'e aynen iletilir.
  r.post(
    '/projects/search',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      await assertFullProjectClearance(prisma, req.params.pid);
      res.json(await projectPage(call, req.body));
    }),
  );
  r.post(
    '/tree-import/source',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      await assertFullProjectClearance(prisma, req.params.pid);
      res.json(await sourceTrees(call, req.params.pid, req.body, false));
    }),
  );
  const bomBody = async (req) => {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const project = await projectOf(req.params.pid);
    return { ...b, projectId: cmsProjectCode(project) || 'GENEL' };
  };
  r.post(
    '/boms/search',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.json(await call({ method: 'POST', path: '/boms/search', body: await bomBody(req), timeoutMs: 60000 }));
    }),
  );
  r.post(
    '/boms/read',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.json(
        await call({
          method: 'POST',
          path: '/boms/read',
          body: await bomBody(req),
          timeoutMs: 120000,
          maxBytes: 8 * 1024 * 1024,
        }),
      );
    }),
  );

  // Ürün ağacı değişiklik talebi → CMS'te "GITSIS'ten geldi" işaretli Değişiklik Yönetimi taslağı.
  r.post(
    '/bom-change-requests',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const requestId = /^[A-Za-z0-9._:-]{8,100}$/.test(b.requestId || '') ? b.requestId : crypto.randomUUID();
      const changes = Array.isArray(b.changes) ? b.changes.slice(0, 200) : [];
      if (!changes.length) throw bad('En az bir değişiklik satırı gerekli.', 400, 'INVALID_FIELD');
      const body = {
        requestId,
        requester: await requesterOf(req),
        title: str(b.title, 200),
        description: str(b.description, 4000),
        externalUrl: appBaseUrl(),
        changes,
        ...(b.revisionId
          ? { revisionId: str(b.revisionId, 120) }
          : { partNo: str(b.partNo, 60), bomType: str(b.bomType, 20) || 'M' }),
        ...(b.changeType ? { changeType: str(b.changeType, 40) } : {}),
      };
      const out = await call({
        method: 'POST',
        path: '/bom-change-requests',
        body,
        idempotencyKey: requestId,
        timeoutMs: 120000,
      });
      res.status(201).json(out);
    }),
  );
  r.get(
    '/bom-change-requests/:requestId',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.json(await call({ path: '/bom-change-requests/' + enc(str(req.params.requestId, 100)) }));
    }),
  );

  // Bu projeden CMS'e giden "doküman güncellenmeli" olayları (durum takibi).
  r.get(
    '/document-updates',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      await assertFullProjectClearance(prisma, req.params.pid);
      const rows = await prisma.$queryRaw`
        SELECT id, kind, status, attempts, "lastError", "createdAt", "updatedAt",
               payload->>'documentNo' AS "documentNo", payload->'requirement'->>'code' AS "requirementCode",
               result->>'status' AS "cmsStatus"
          FROM "CmsOutbox" WHERE "projectId" = ${req.params.pid}
         ORDER BY "createdAt" DESC LIMIT 100`;
      res.json({ items: rows });
    }),
  );

  // --- Ürün ağacı aktarımı ("CMS · Beta" paneli) -------------------------------------------------
  // Ağaç bir kez CMS'ten okunur ve GITSIS bileşen ağacına KALICI yazılır; sonraki gösterimler GITSIS'in
  // kendi kopyasından yapılır (IFS–CMS–GITSIS zinciri yalnız kullanıcı istediğinde çalışır). Ön izleme
  // CMS'in anlık görüntüsünü (snapshotId, 60 dk) döndürür; aktarım aynı görüntüyü kullanır, IFS'e ikinci
  // kez gidilmez.
  r.get(
    '/tree-imports',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const rows = await prisma.cmsTreeImport.findMany({
        where: { projectId: req.params.pid },
        orderBy: { importedAt: 'desc' },
        take: 10,
      });
      const users = await prisma.user.findMany({
        where: { id: { in: rows.map((x) => x.importedById).filter(Boolean) } },
        select: { id: true, name: true, username: true },
      });
      const byId = new Map(users.map((u) => [u.id, u.name || u.username]));
      res.json({ items: rows.map((x) => ({ ...x, importedBy: byId.get(x.importedById) || null })) });
    }),
  );
  r.post(
    '/tree-import/preview',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      await assertFullProjectClearance(prisma, req.params.pid);
      const { b, tree } = await importPlanSource(call, req.params.pid, req.body);
      const plan = await planTreeImport(prisma, req.params.pid, b, tree.nodes, tree.skipped);
      const inGitsis = new Set(
        (
          await prisma.component.findMany({
            where: { projectId: req.params.pid, cmsPartNo: { in: tree.leafParts.map((x) => x.partNo) } },
            select: { cmsPartNo: true },
          })
        ).map((c) => c.cmsPartNo),
      );
      res.json({
        previewKey: planKey(req.params.pid, tree, plan),
        snapshotId: tree.snapshotId,
        expiresAt: tree.expiresAt,
        ...planView(plan),
        leafParts: tree.leafParts.map((x) => ({ ...x, inGitsis: inGitsis.has(x.partNo) })),
      });
    }),
  );
  r.post(
    '/tree-import/apply',
    wrap(async (req, res) => {
      await assertPerm(req, 'write');
      await assertFullProjectClearance(prisma, req.params.pid);
      const { b, tree } = await importPlanSource(call, req.params.pid, req.body);
      const pid = req.params.pid;
      const actor = actorOf(req);
      const out = await componentWrite(req, async (tx, ctx) => {
        await assertFullProjectClearance(tx, pid);
        const plan = await planTreeImport(tx, pid, b, tree.nodes, tree.skipped);
        if (!b.snapshotId || tree.snapshotId !== b.snapshotId || req.body?.previewKey !== planKey(pid, tree, plan))
          throw bad('Ağaç veya seçimler değişti. Farkları tekrar ön izleyin.', 409, 'CMS_PREVIEW_STALE');
        if (!ctx.pilot && plan.update.some((row) => row.moved))
          throw bad('Bu işlem mevcut bileşenlerin yerini değiştiriyor.', 403, 'PERMISSION_DENIED');
        const applied = await applyTreeImport(tx, pid, b, plan);
        const view = planView(plan);
        const summary = {
          added: view.add.length,
          updated: view.update.length,
          missing: view.missing.length,
          duplicates: view.duplicates.length,
          skipped: view.skipped,
          onlyAssemblies: b.onlyAssemblies,
          includeParts: b.onlyAssemblies ? b.includeParts || [] : [],
          nodes: tree.nodes.length,
        };
        for (const root of b.roots || [b]) {
          const belongs = (x) => x.cmsBomId === root.bomId;
          await tx.cmsTreeImport.create({
            data: {
              projectId: pid,
              bomId: root.bomId,
              revisionId: root.revisionId,
              startPartNo: b.roots
                ? tree.nodes.find((x) => x.sourceRoot.bomId === root.bomId)?.partNo
                : plan.startPartNo,
              levels: b.levels,
              summary: b.roots
                ? {
                    ...summary,
                    sourceProjectId: b.sourceProjectId,
                    partial: true,
                    added: plan.add.filter(belongs).length,
                    updated: plan.update.filter(belongs).length,
                    nodes: root.occurrenceIds.length,
                    duplicates: root.occurrenceIds.length - plan.kept.filter(belongs).length,
                  }
                : summary,
              importedById: actor || null,
            },
          });
        }
        if (actor)
          await tx.auditLog.create({
            data: {
              projectId: pid,
              action: 'UPDATE',
              entityType: 'component',
              entityId: applied.rootId || pid,
              actor,
              message:
                `CMS'ten ürün ağacı aktarıldı: ${b.sourceProjectId || b.revisionId}` +
                ` (${summary.added} yeni, ${summary.updated} güncellendi, ${summary.missing} CMS'te yok).`,
            },
          });
        return { ...view, summary, rootId: applied.rootId };
      });
      res.json(out);
    }),
  );

  // --- CMS'ten gelen uyarılar ("bu CMS dokümanının yeni sürümü yayınlandı") ---------------------
  // Yalnız bu projede referans verilen numaralar (gereksinimlerin ilgili dokümanları + belgelerin CMS numarası).
  r.get(
    '/inbound-events',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const wanted = req.query.documentNo ? documentNumbersOf([str(req.query.documentNo, 120)]) : null;
      const status = req.query.status === 'all' ? null : 'open';
      let nos = await visibleNumbers(pid);
      if (wanted) nos = nos.filter((n) => wanted.includes(n));
      if (!nos.length) return res.json({ items: [] });
      const rows = await prisma.cmsInboundEvent.findMany({
        where: {
          documentNo: { in: nos },
          event: { not: 'bom_revision' },
          ...(status ? { status, acknowledgements: { none: { projectId: pid } } } : {}),
        },
        orderBy: { receivedAt: 'desc' },
        include: { acknowledgements: { where: { projectId: pid } } },
        take: 200,
      });
      res.json({
        items: rows.map(({ acknowledgements, ...event }) =>
          acknowledgements.length ? { ...event, status: 'acknowledged', ackAt: acknowledgements[0].ackAt } : event,
        ),
      });
    }),
  );
  // Bu projeye aktarılmış ağaçlardan CMS'te daha yeni revizyonu olanlar. Proje yeni revizyonu aktarınca
  // uyarı bu projede kendiliğinden düşer (projenin son aktardığı revizyon olaydakiyle aynı olur).
  r.get(
    '/tree-alerts',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const imports = await prisma.$queryRaw`
        SELECT DISTINCT ON ("bomId") "bomId", "revisionId", levels, summary, "importedAt"
          FROM "CmsTreeImport" WHERE "projectId" = ${req.params.pid}
         ORDER BY "bomId", "importedAt" DESC`;
      if (!imports.length) return res.json({ items: [] });
      const byBom = new Map(imports.map((x) => [x.bomId, x]));
      const events = await prisma.cmsInboundEvent.findMany({
        where: {
          event: 'bom_revision',
          status: 'open',
          acknowledgements: { none: { projectId: req.params.pid } },
          bomId: { in: [...byBom.keys()] },
        },
        orderBy: { receivedAt: 'desc' },
      });
      res.json({
        items: events
          .filter((e) => byBom.get(e.bomId)?.revisionId !== e.revisionId)
          .map((e) => ({
            ...e,
            importedRevisionId: byBom.get(e.bomId).revisionId,
            importedLevels: byBom.get(e.bomId).levels,
            importedOnlyAssemblies: byBom.get(e.bomId).summary?.onlyAssemblies === true,
          })),
      });
    }),
  );
  r.post(
    '/inbound-events/:id/ack',
    wrap(async (req, res) => {
      await assertPerm(req, 'write');
      const actor = actorOf(req);
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const nos = await visibleNumbers(pid);
      const n = await prisma.$executeRaw`
        INSERT INTO "CmsEventAck" ("projectId","eventId","ackById","ackNote")
        SELECT ${pid}, id, ${actor}, ${str(req.body?.note, 500) || null} FROM "CmsInboundEvent"
        WHERE id = ${str(req.params.id, 60)} AND status = 'open' AND (
            (event <> 'bom_revision' AND "documentNo" = ANY(${nos}::text[])) OR
            (event = 'bom_revision' AND "bomId" IN (SELECT "bomId" FROM "CmsTreeImport" WHERE "projectId" = ${pid}))
          )
        ON CONFLICT DO NOTHING`;
      if (!n) throw bad('Uyarı bulunamadı ya da zaten kapatılmış.', 404, 'NOT_FOUND');
      res.json({ ok: true });
    }),
  );
  return r;
}

// --- Ürün ağacı aktarımı: yardımcılar -------------------------------------------------------------
const COMPONENT_NAME_MAX = 200;

// Only the CMS service supplies the catalogue and tree. Clients submit occurrence IDs, never component data.
const invalidSelection = () => bad('CMS projesini ve aktarılacak kalemleri seçin.', 400, 'INVALID_FIELD');
const staleSelection = () =>
  bad('CMS kaynağı değişti. Projeyi yeniden yükleyip seçimi kontrol edin.', 409, 'CMS_PREVIEW_STALE');
const cmsId = (value, limit = 200) =>
  typeof value === 'string' &&
  value.trim() &&
  value.length <= limit &&
  !Array.from(value).some((char) => char.charCodeAt(0) < 32)
    ? value.trim()
    : '';

async function cmsPage(call, path, body) {
  const result = await call({ method: 'POST', path, body: { ...body, limit: 100 }, timeoutMs: 60000 });
  if (!Array.isArray(result?.items) || (result.nextCursor && !cmsId(result.nextCursor, 4096))) throw unavailable();
  return { items: result.items, nextCursor: result.nextCursor || null };
}
async function projectPage(call, input) {
  const query = str(input?.query, 200);
  const cursor = cmsId(input?.cursor, 4096);
  const page = await cmsPage(call, '/projects/search', { ...(query && { query }), ...(cursor && { cursor }) });
  return {
    ...page,
    items: page.items
      .filter((x) => cmsId(x?.projectId))
      .map((x) => ({ projectId: cmsId(x.projectId), name: str(x.name || x.projectName, 250) })),
  };
}
async function currentRoots(call, sourceProjectId) {
  let cursor;
  let found = false;
  for (let page = 0; page < 200; page++) {
    const out = await projectPage(call, { query: sourceProjectId, cursor });
    found = out.items.some((x) => x.projectId === sourceProjectId);
    if (found || !out.nextCursor) break;
    if (out.nextCursor === cursor) throw unavailable();
    cursor = out.nextCursor;
  }
  if (!found) throw bad('CMS projesi bulunamadı veya erişim yok.', 404, 'CMS_PROJECT_NOT_FOUND');
  const roots = new Map();
  cursor = null;
  for (let page = 0; page < 200; page++) {
    const out = await cmsPage(call, '/boms/search', { projectId: sourceProjectId, ...(cursor && { cursor }) });
    for (const x of out.items) {
      const bomId = cmsId(x?.bomId),
        revisionId = cmsId(x?.revisionId);
      if (!bomId || !revisionId.startsWith(bomId + '~') || (x.projectId && x.projectId !== sourceProjectId))
        throw unavailable();
      if (roots.has(bomId) && roots.get(bomId).revisionId !== revisionId) throw staleSelection();
      roots.set(bomId, { bomId, revisionId });
    }
    if (!out.nextCursor) return roots;
    if (out.nextCursor === cursor) throw unavailable();
    cursor = out.nextCursor;
  }
  throw unavailable();
}

async function sourceTrees(call, pid, body, select) {
  const sourceProjectId = cmsId(body?.sourceProjectId);
  if (!sourceProjectId || (select && (!Array.isArray(body.roots) || !body.roots.length))) throw invalidSelection();
  const catalog = await currentRoots(call, sourceProjectId);
  const requested = select ? body.roots : [...catalog.values()];
  const seen = new Set();
  const roots = [];
  const nodes = [];
  let expiresAt = null;
  for (const entry of requested) {
    const root = catalog.get(entry?.bomId);
    if (!root || root.revisionId !== entry.revisionId || seen.has(root.bomId)) throw staleSelection();
    seen.add(root.bomId);
    const snapshotId = select ? cmsId(entry.snapshotId) : null;
    const selected = new Set(select && Array.isArray(entry.occurrenceIds) ? entry.occurrenceIds : []);
    if (
      select &&
      (!snapshotId ||
        !selected.size ||
        selected.size !== entry.occurrenceIds.length ||
        [...selected].some((id) => !cmsId(id, 1024)))
    )
      throw invalidSelection();
    const tree = await readCmsTree(call, pid, { ...root, sourceProjectId, levels: 20, startDepth: 0, snapshotId });
    if (!cmsId(tree.snapshotId) || (tree.expiresAt && Date.parse(tree.expiresAt) <= Date.now())) throw staleSelection();
    if (tree.expiresAt && (!expiresAt || Date.parse(tree.expiresAt) < Date.parse(expiresAt)))
      expiresAt = tree.expiresAt;
    // CMS is pre-order. Keep a pointer to the nearest explicitly checked ancestor in this root only.
    const nearest = new Map();
    const items = [];
    for (const x of tree.nodes) {
      const id = cmsId(x.occurrenceId, 1024);
      const parent = x.parentOccurrenceId;
      if (!id || nearest.has(id) || (parent && !nearest.has(parent)) || !cmsId(x.partNo, 60)) throw unavailable();
      const inherited = nearest.get(parent) ?? null;
      const picked = selected.delete(id);
      const key = JSON.stringify([root.bomId, id]);
      nearest.set(id, picked ? key : inherited);
      if (!select)
        items.push({
          occurrenceId: id,
          parentOccurrenceId: parent || null,
          partNo: x.partNo,
          name: str(x.name || x.nameEn, 250),
          depth: x.depth,
          hasChildren: Boolean(x.hasChildren),
          quantity: x.quantity ?? null,
        });
      else if (picked) nodes.push({ ...x, occurrenceId: key, parentOccurrenceId: inherited, sourceRoot: root });
    }
    if (selected.size) throw staleSelection();
    roots.push({
      ...root,
      snapshotId: tree.snapshotId,
      ...(select ? { occurrenceIds: entry.occurrenceIds } : { expiresAt: tree.expiresAt, items }),
    });
  }
  if (!select) return { sourceProjectId, roots };
  const b = { ...roots[0], sourceProjectId, roots, levels: 20, onlyAssemblies: false };
  return {
    b,
    tree: { nodes, leafParts: [], snapshotId: b.snapshotId, expiresAt, selection: [sourceProjectId, roots] },
  };
}
async function importPlanSource(call, pid, body) {
  if (body && (Object.hasOwn(body, 'sourceProjectId') || Object.hasOwn(body, 'roots')))
    return sourceTrees(call, pid, body, true);
  const b = treeBody(body);
  await resolveIncludes(prisma, pid, b);
  return { b, tree: await readCmsTree(call, pid, b) };
}

function treeBody(input) {
  const b = input && typeof input === 'object' ? input : {};
  const bomId = str(b.bomId, 200);
  const revisionId = str(b.revisionId, 200);
  if (!bomId || !revisionId || !revisionId.startsWith(bomId + '~'))
    throw bad('Revizyon seçilmeli (bomId / revisionId).', 400, 'INVALID_FIELD');
  const levels = Number(b.levels);
  if (!Number.isInteger(levels) || levels < 1 || levels > 19)
    throw bad('Seviye sayısı 1 ile 19 arasında olmalı.', 400, 'INVALID_FIELD');
  const startDepth = Number(b.startDepth || 0);
  if (!Number.isInteger(startDepth) || startDepth < 0 || startDepth > 18)
    throw bad('Başlangıç dalı geçersiz.', 400, 'INVALID_FIELD');
  return {
    bomId,
    revisionId,
    levels,
    startDepth,
    startOccurrenceId: str(b.startOccurrenceId, 120) || null,
    snapshotId: /^[A-Za-z0-9-]{4,80}$/.test(b.snapshotId || '') ? b.snapshotId : null,
    // true: yalnız kendi ürün ağacı olan kalemler (montajlar) aktarılır; en alttaki tek parçalar atlanır.
    onlyAssemblies: b.onlyAssemblies === true,
    // Montaj modunda ayrıca aktarılacak tek parçalar ("önemli parçalar"). null: bu ağaç için son aktarımda
    // seçilenler kullanılır (hatırlanan seçim).
    includeParts: Array.isArray(b.includeParts)
      ? [...new Set(b.includeParts.map((x) => cmsAscii(String(x || '')).slice(0, 60)).filter(Boolean))].slice(0, 5000)
      : null,
  };
}

/** Bu ağaç için projede son aktarımda seçilmiş tek parçalar (montaj modunda hatırlanan seçim). */
async function rememberedIncludes(db, pid, bomId) {
  const last = await db.cmsTreeImport.findFirst({
    where: { projectId: pid, bomId },
    orderBy: { importedAt: 'desc' },
    select: { summary: true },
  });
  const v = last?.summary?.includeParts;
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
}

async function resolveIncludes(db, pid, b) {
  if (b.onlyAssemblies && b.includeParts === null) b.includeParts = await rememberedIncludes(db, pid, b.bomId);
}

/**
 * CMS ağacını (sayfalayarak) okur; başlangıç dalı verilmişse o dal KENDİSİ DAHİL süzülür.
 * onlyAssemblies: başlangıç kalemi + alt kırılımı olan kalemler + includeParts'taki tek parçalar kalır (CMS'in
 * hasChildren'ı tam ağaçtan hesaplanır, seviye sınırından etkilenmez). `leafParts`: aralıktaki tüm tek parçalar
 * (seçim listesi için, `included` işaretiyle); `skipped`: aktarılmayanların numaraları.
 */
async function readCmsTree(call, pid, b) {
  const projectId = b.sourceProjectId || cmsProjectCode(await projectOf(pid)) || 'GENEL';
  const maxClearance = cmsConfig({ id: '', codePrefix: '' }).maxClearance;
  const items = [];
  let snapshotId = b.snapshotId;
  let expiresAt = null;
  let cursor = null;
  for (let page = 0; page < 200; page += 1) {
    const out = await call({
      method: 'POST',
      path: '/boms/read',
      body: {
        projectId,
        bomId: b.bomId,
        revisionId: b.revisionId,
        levels: Math.min(b.startDepth + b.levels, 20),
        limit: 200,
        ...(snapshotId ? { snapshotId } : {}),
        ...(cursor ? { cursor } : {}),
      },
      timeoutMs: 120000,
      maxBytes: 8 * 1024 * 1024,
    });
    if (!Array.isArray(out?.items)) throw unavailable();
    if (
      (out.snapshotId && snapshotId && snapshotId !== out.snapshotId) ||
      (out.projectId && out.projectId !== projectId) ||
      (out.bomId && out.bomId !== b.bomId) ||
      (out.revisionId && out.revisionId !== b.revisionId)
    )
      throw staleSelection();
    if (
      out.items.some(
        (item) =>
          item.clearanceLevel != null &&
          (!Number.isInteger(item.clearanceLevel) || item.clearanceLevel < 1 || item.clearanceLevel > maxClearance),
      )
    )
      throw bad('CMS erişim sınırı aşıldı.', 403, 'CMS_FORBIDDEN');
    snapshotId = out?.snapshotId || snapshotId;
    expiresAt = out?.expiresAt || expiresAt;
    if (out.nextCursor && (!snapshotId || page === 199 || cursor === out.nextCursor)) throw unavailable();
    items.push(...out.items);
    cursor = out?.nextCursor || null;
    if (!cursor) break;
  }
  let nodes = items;
  if (b.startOccurrenceId) {
    const start = items.find((x) => x.occurrenceId === b.startOccurrenceId);
    if (!start) throw bad('Başlangıç dalı bu revizyonda bulunamadı.', 404, 'BRANCH_NOT_FOUND');
    const inside = new Set([start.occurrenceId]);
    nodes = [];
    for (const x of items) {
      // pre-order: ebeveyn her zaman çocuktan önce gelir
      if (x.occurrenceId === start.occurrenceId || inside.has(x.parentOccurrenceId)) {
        inside.add(x.occurrenceId);
        if (x.depth - start.depth < b.levels) nodes.push(x);
      }
    }
  }
  const skipped = new Set();
  const leaves = new Map();
  if (b.onlyAssemblies && nodes.length) {
    const first = nodes[0].occurrenceId;
    const include = new Set(b.includeParts || []);
    const partOf = new Map(nodes.map((x) => [x.occurrenceId, cmsAscii(String(x.partNo || '')).slice(0, 60)]));
    nodes = nodes.filter((x) => {
      if (x.occurrenceId === first || x.hasChildren) return true;
      const partNo = partOf.get(x.occurrenceId);
      const leaf = leaves.get(partNo) || {
        partNo,
        name: x.name || x.nameEn || '',
        parents: [],
        count: 0,
        included: include.has(partNo),
      };
      leaf.count += 1;
      const parent = partOf.get(x.parentOccurrenceId);
      if (parent && !leaf.parents.includes(parent) && leaf.parents.length < 5) leaf.parents.push(parent);
      leaves.set(partNo, leaf);
      if (leaf.included) return true;
      skipped.add(partNo);
      return false;
    });
  }
  const leafParts = [...leaves.values()].sort((a, c) => a.partNo.localeCompare(c.partNo));
  return { snapshotId, expiresAt, nodes, skipped, leafParts };
}

const componentName = (x) =>
  `${str(x.partNo, 60)} — ${str(x.name, 150) || str(x.nameEn, 150) || '(adsız)'}`.slice(0, COMPONENT_NAME_MAX);

/**
 * Aktarım planı. Projede bir CMS parçası TEK kalemdir (GITSIS kuralı): aynı parça ağaçta birden çok
 * yerde geçiyorsa ilk konumu alınır, diğerleri `duplicates` olarak raporlanır (alt kırılımı ilk kaleme
 * bağlanır). Daha önce aktarılmış ama CMS'te artık bulunmayan kalemler SİLİNMEZ (gereksinim bağları
 * olabilir), `missing` olarak raporlanır.
 */
async function planTreeImport(db, pid, b, nodes, skipped = new Set()) {
  const existing = await db.component.findMany({
    where: { projectId: pid },
    select: { id: true, parentId: true, name: true, cmsPartNo: true, cmsBomId: true, cmsRevision: true },
  });
  const byCms = new Map(existing.filter((c) => c.cmsPartNo).map((c) => [c.cmsPartNo, c]));
  const byId = new Map(existing.map((c) => [c.id, c]));
  const keptOcc = new Map(); // occurrenceId → partNo (tekrarlar ilk kaleme eşlenir)
  const kept = [];
  const duplicates = [];
  const seen = new Set();
  for (const x of nodes) {
    const partNo = cmsAscii(String(x.partNo || '')).slice(0, 60);
    if (!partNo) continue;
    const parentPartNo = keptOcc.get(x.parentOccurrenceId) ?? null;
    keptOcc.set(x.occurrenceId, partNo);
    if (seen.has(partNo)) {
      duplicates.push({ partNo, name: x.name, parentPartNo });
      continue;
    }
    seen.add(partNo);
    kept.push({
      partNo,
      cmsBomId: b.roots ? x.sourceRoot.bomId : b.bomId,
      cmsRevision: b.roots ? x.sourceRoot.revisionId : b.revisionId,
      name: componentName(x),
      parentPartNo,
      quantity: x.quantity ?? null,
      depth: x.depth,
    });
  }
  const add = [];
  const update = [];
  for (const k of kept) {
    const c = byCms.get(k.partNo);
    if (!c) {
      add.push(k);
      continue;
    }
    const parentNow = c.parentId ? (byId.get(c.parentId)?.cmsPartNo ?? '(GITSIS kalemi)') : null;
    // Kök: GITSIS'teki yeri korunur (kullanıcı başka bir kalemin altına almış olabilir).
    const moved = k.parentPartNo !== null && parentNow !== k.parentPartNo;
    const renamed = c.name !== k.name;
    if (moved || renamed || c.cmsRevision !== k.cmsRevision || c.cmsBomId !== k.cmsBomId)
      update.push({ ...k, id: c.id, moved, oldName: renamed ? c.name : null, oldParent: moved ? parentNow : null });
  }
  // Bu dalın daha önce aktarılmış alt kalemlerinden CMS'te artık olmayanlar (dal dışına bakılmaz).
  const startPartNo = kept[0]?.partNo || null;
  const missing = [];
  const root = startPartNo ? byCms.get(startPartNo) : null;
  if (root && !b.roots) {
    const kids = new Map();
    for (const c of existing) {
      if (!kids.has(c.parentId)) kids.set(c.parentId, []);
      kids.get(c.parentId).push(c);
    }
    const stack = [...(kids.get(root.id) || [])];
    while (stack.length) {
      const c = stack.pop();
      // Seçimle atlanan tek parça CMS'te hâlâ var: "CMS'te yok" sayılmaz, GITSIS'teki kopyası olduğu gibi kalır.
      if (c.cmsPartNo && c.cmsBomId === b.bomId && !seen.has(c.cmsPartNo) && !skipped.has(c.cmsPartNo))
        missing.push({ id: c.id, partNo: c.cmsPartNo, name: c.name });
      stack.push(...(kids.get(c.id) || []));
    }
  }
  return {
    kept,
    add,
    update,
    missing,
    duplicates,
    startPartNo,
    skipped: [...skipped].filter((n) => n && !seen.has(n)).length,
  };
}

const planKey = (pid, tree, plan) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify([pid, tree.selection ?? tree.snapshotId, plan.kept, plan.update, plan.add, plan.missing]))
    .digest('hex');
const planView = (p) => ({
  total: p.kept.length,
  startPartNo: p.startPartNo,
  add: p.add.map(({ partNo, name, parentPartNo, quantity }) => ({ partNo, name, parentPartNo, quantity })),
  update: p.update.map(({ partNo, name, parentPartNo, oldName, oldParent }) => ({
    partNo,
    name,
    parentPartNo,
    oldName,
    oldParent,
  })),
  missing: p.missing.map(({ partNo, name }) => ({ partNo, name })),
  duplicates: p.duplicates,
  skipped: p.skipped || 0,
});

async function applyTreeImport(tx, pid, b, plan) {
  const idOf = new Map(
    (
      await tx.component.findMany({
        where: { projectId: pid, cmsPartNo: { not: null } },
        select: { id: true, cmsPartNo: true },
      })
    ).map((c) => [c.cmsPartNo, c.id]),
  );
  const sortOf = new Map();
  const nextSort = async (parentId) => {
    if (!sortOf.has(parentId ?? null)) {
      const last = await tx.component.findFirst({
        where: { projectId: pid, parentId: parentId ?? null },
        orderBy: { sortIndex: 'desc' },
        select: { sortIndex: true },
      });
      sortOf.set(parentId ?? null, (last?.sortIndex ?? -1) + 1);
    }
    const v = sortOf.get(parentId ?? null);
    sortOf.set(parentId ?? null, v + 1);
    return v;
  };
  const updates = new Map(plan.update.map((u) => [u.partNo, u]));
  const adds = new Set(plan.add.map((a) => a.partNo));
  let rootId = null;
  // pre-order: üst kalem her zaman önce yazılır
  for (const k of plan.kept) {
    const parentId = k.parentPartNo ? (idOf.get(k.parentPartNo) ?? null) : null;
    if (adds.has(k.partNo)) {
      const row = await tx.component.create({
        data: {
          projectId: pid,
          parentId,
          name: k.name,
          description: k.quantity ? `CMS: ${k.partNo} · miktar ${k.quantity}` : `CMS: ${k.partNo}`,
          cmsPartNo: k.partNo,
          cmsBomId: k.cmsBomId,
          cmsRevision: k.cmsRevision,
          sortIndex: await nextSort(parentId),
        },
      });
      idOf.set(k.partNo, row.id);
    } else if (updates.has(k.partNo)) {
      const u = updates.get(k.partNo);
      const data = { name: k.name, cmsBomId: k.cmsBomId, cmsRevision: k.cmsRevision };
      if (u.moved) {
        data.parentId = parentId;
        data.sortIndex = await nextSort(parentId);
      }
      await tx.component.update({ where: { id: u.id }, data });
    }
    if (!rootId) rootId = idOf.get(k.partNo) || null;
  }
  return { rootId };
}

// --- Servis API'si (CMS → GITSIS) -------------------------------------------------------------
const extHits = new Map();
function extRateLimited(key, limit = 300) {
  const now = Date.now();
  const w = extHits.get(key);
  if (!w || now - w.t > 60000) {
    extHits.set(key, { t: now, n: 1 });
    return false;
  }
  w.n += 1;
  return w.n > limit;
}

function extAuth(env = process.env) {
  return (req, res, next) => {
    const allowed = String(env.CMS_INBOUND_TOKEN_SHA256 || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[0-9a-f]{64}$/.test(s));
    if (!allowed.length || !bridgeReady(env))
      return res.status(503).json({ code: 'EXT_DISABLED', message: 'Servis API kapalı.' });
    const m = /^Bearer ([!-~]{16,256})$/.exec(req.get('authorization') || '');
    const digest = m ? crypto.createHash('sha256').update(m[1]).digest() : null;
    const ok =
      digest &&
      allowed.some((h) => {
        const b = Buffer.from(h, 'hex');
        return b.length === digest.length && crypto.timingSafeEqual(b, digest);
      });
    if (!ok) return res.status(401).json({ code: 'UNAUTHENTICATED', message: 'Geçersiz servis anahtarı.' });
    if (extRateLimited(digest.toString('hex').slice(0, 16)))
      return res.status(429).json({ code: 'RATE_LIMITED', message: 'Çok fazla istek.' });
    res.set('Cache-Control', 'no-store');
    next();
  };
}

export function cmsExtRouter({ env = process.env, db = prisma } = {}) {
  const r = express.Router();
  r.use(extAuth(env));
  r.get('/ping', (req, res) => res.json({ ok: true, system: 'GITSIS', api: 'ext/v1' }));

  // Bir CMS dokümanına referans veren gereksinimler. Eşleşme: "İlgili dokümanlar" girdisi numaranın
  // kendisi ya da "<numara> <açıklama>" biçiminde (büyük/küçük harf ve Türkçe karakter duyarsız).
  // Yalnız CMS_MAX_CLEARANCE ve altındaki gizlilikteki, silinmemiş gereksinimler döner.
  r.get('/document-references', async (req, res) => {
    try {
      const no = cmsAscii(String(req.query.documentNo || ''));
      if (!NUMBER_RE.test(no))
        return res.status(422).json({ code: 'INVALID_DOCUMENT_NO', message: 'documentNo geçersiz.' });
      const max = cmsConfig({ id: '', codePrefix: '' }, env).maxClearance;
      if (!max) return res.json({ documentNo: no, items: [] });
      const rows = await db.$queryRaw`
        SELECT r.id, r."projectId", p.name AS "projectName", p."codePrefix", r.text_id AS code, r.title, r.type,
               r.status, r."approvalStatus", r.version, r."updatedAt", r."relatedDocuments"
          FROM "Requirement" r JOIN "Project" p ON p.id = r."projectId"
         WHERE r."deletedAt" IS NULL
           AND r."projectId" IN (SELECT id FROM "Project" WHERE id = ANY(${bridgeProjects(env)}::text[]) AND "archivedAt" IS NULL) AND r."clearanceLevel" <= ${max}
           AND EXISTS (SELECT 1 FROM unnest(r."relatedDocuments") d
                        WHERE upper(btrim(d)) = ${no}
                           OR left(upper(btrim(d)), ${no.length + 1}::int) = ${no + ' '})
         ORDER BY p.name, r.text_id
         LIMIT 300`;
      const base = appBaseUrl(env);
      const items = [];
      for (const x of rows) {
        // SQL upper() Türkçe "i/ı" eşlemesini cmsAscii gibi yapmaz: son karar JS tarafında.
        const hit = (x.relatedDocuments || []).some((d) => {
          const v = cmsAscii(d);
          return v === no || v.startsWith(no + ' ');
        });
        if (!hit) continue;
        items.push({
          projectId: x.projectId,
          projectCode: cmsProjectCode({ id: x.projectId, codePrefix: x.codePrefix }, env) || x.codePrefix,
          projectName: x.projectName,
          code: x.code,
          title: x.title,
          type: x.type,
          status: x.status,
          approvalStatus: x.approvalStatus,
          version: x.version,
          updatedAt: x.updatedAt,
          url: base,
          documentCode: null,
          documentTitle: null,
        });
      }
      res.json({ documentNo: no, items });
    } catch (e) {
      fail(res, e);
    }
  });

  // CMS'in izleyeceği numaralar: gereksinimlerin "İlgili dokümanlar"ı + belgelerin CMS numarası.
  // CMS yalnız bu numaralardaki değişiklikleri (yeni sürüm, pasife alma) GITSIS'e bildirir.
  r.get('/referenced-documents', async (req, res) => {
    try {
      const max = cmsConfig({ id: '', codePrefix: '' }, env).maxClearance;
      if (!max) return res.json({ items: [] });
      const rows = await db.$queryRaw`
        SELECT DISTINCT d AS no FROM "Requirement" r, unnest(r."relatedDocuments") d
         WHERE r."deletedAt" IS NULL AND r."projectId" IN (SELECT id FROM "Project" WHERE id = ANY(${bridgeProjects(env)}::text[]) AND "archivedAt" IS NULL) AND r."clearanceLevel" <= ${max}
        UNION
        SELECT DISTINCT "documentNumber" FROM "Document"
         WHERE btrim("documentNumber") <> '' AND "projectId" IN (SELECT id FROM "Project" WHERE id = ANY(${bridgeProjects(env)}::text[]) AND "archivedAt" IS NULL) AND "clearanceLevel" <= ${max}
        LIMIT 20000`;
      res.json({
        items: documentNumbersOf(
          rows.map((x) => x.no),
          10000,
        ),
      });
    } catch (e) {
      fail(res, e);
    }
  });

  // GITSIS'e aktarılmış ürün ağaçları: her projenin her ağaç için SON aktardığı revizyon. CMS bu ağaçların
  // güncel revizyonunu kontrol eder, daha yenisi varsa "bom_revision" olayı gönderir.
  r.get('/imported-boms', async (req, res) => {
    try {
      const rows = await db.$queryRaw`
        SELECT DISTINCT x."bomId", x."revisionId" FROM (
          SELECT DISTINCT ON ("projectId", "bomId") "bomId", "revisionId"
            FROM "CmsTreeImport" WHERE "projectId" IN (SELECT id FROM "Project" WHERE id = ANY(${bridgeProjects(env)}::text[]) AND "archivedAt" IS NULL) ORDER BY "projectId", "bomId", "importedAt" DESC) x
         ORDER BY x."bomId" LIMIT 2000`;
      res.json({ items: rows.map((x) => ({ bomId: x.bomId, revisionId: x.revisionId })) });
    } catch (e) {
      fail(res, e);
    }
  });

  // Belge numarasıyla GITSIS belgeleri (CMS doküman penceresindeki "GITSIS'teki durumu" bölümü için).
  r.get('/documents/:no', async (req, res) => {
    try {
      const no = cmsAscii(String(req.params.no || ''));
      if (!NUMBER_RE.test(no))
        return res.status(422).json({ code: 'INVALID_DOCUMENT_NO', message: 'Numara geçersiz.' });
      const max = cmsConfig({ id: '', codePrefix: '' }, env).maxClearance;
      if (!max) return res.json({ documentNo: no, items: [] });
      const rows = await db.$queryRaw`
        SELECT d.id, d."projectId", d.code, d.title, d.status, d."versionLabel", d."documentNumber", d."updatedAt",
               p.name AS "projectName", p."codePrefix", r.no AS "roundNo", r."sentAt", r."dueAt"
          FROM "Document" d JOIN "Project" p ON p.id = d."projectId"
          LEFT JOIN LATERAL (SELECT no, "sentAt", "dueAt" FROM "DocumentApprovalRound"
                              WHERE "documentId" = d.id AND status = 'open' ORDER BY no DESC LIMIT 1) r ON true
         WHERE upper(btrim(d."documentNumber")) = ${no} AND p."archivedAt" IS NULL AND p.id = ANY(${bridgeProjects(env)}::text[]) AND d."clearanceLevel" <= ${max}
         ORDER BY p.name, d.code LIMIT 50`;
      const base = appBaseUrl(env);
      res.json({
        documentNo: no,
        items: rows
          .filter((x) => cmsAscii(x.documentNumber) === no)
          .map((x) => ({
            projectCode: cmsProjectCode({ id: x.projectId, codePrefix: x.codePrefix }, env) || x.codePrefix,
            projectName: x.projectName,
            code: x.code,
            title: x.title,
            status: x.status,
            versionLabel: x.versionLabel || null,
            round: x.roundNo ? { no: x.roundNo, sentAt: x.sentAt, dueAt: x.dueAt } : null,
            updatedAt: x.updatedAt,
            url: base,
          })),
      });
    } catch (e) {
      fail(res, e);
    }
  });

  // CMS'ten gelen olay: izlenen bir dokümanın yeni sürümü yayınlandı / doküman pasife alındı.
  // eventId ile tekrar güvenli; aynı dokümanın eski açık olayları "yerini yenisi aldı" diye kapanır.
  r.post('/cms-events', async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const eventId = /^[A-Za-z0-9._:-]{8,128}$/.test(b.eventId || '') ? b.eventId : '';
      if (!eventId)
        return res.status(422).json({ code: 'INVALID_EVENT_ID', message: 'eventId 8–128 karakter olmalı.' });
      const no = cmsAscii(String(b.documentNo || ''));
      if (!NUMBER_RE.test(no))
        return res.status(422).json({ code: 'INVALID_DOCUMENT_NO', message: 'documentNo geçersiz.' });
      if (!['new_version', 'inactive', 'active', 'bom_revision'].includes(b.event))
        return res
          .status(422)
          .json({ code: 'INVALID_EVENT', message: 'event: new_version | inactive | active | bom_revision' });
      // Ürün ağacı olayı: documentNo = parça no; bomId/revisionId CMS boms/* kimlikleriyle aynı biçimde.
      const bom = b.event === 'bom_revision';
      const bomId = bom ? str(b.bomId, 200) : null;
      const revisionId = bom ? str(b.revisionId, 200) : null;
      const previousRevisionId = bom ? str(b.previousRevisionId, 200) || null : null;
      if (
        bom &&
        (!bomId ||
          !revisionId?.startsWith(bomId + '~') ||
          (previousRevisionId && !previousRevisionId.startsWith(bomId + '~')))
      )
        return res.status(422).json({ code: 'INVALID_REVISION', message: 'bomId ve revisionId (bomId~…) gerekli.' });
      const occurredAt = b.occurredAt && !Number.isNaN(Date.parse(b.occurredAt)) ? new Date(b.occurredAt) : null;
      let url = null;
      try {
        const target = new URL(b.url);
        if (
          target.origin === new URL(env.CMS_BASE_URL).origin &&
          !target.username &&
          !target.password &&
          target.href.length <= 1000
        )
          url = target.href;
      } catch {
        /* Optional link is absent or invalid. */
      }
      const created = await db.$transaction(async (tx) => {
        const n = await tx.$executeRaw`
          INSERT INTO "CmsInboundEvent" (id, "eventId", "documentNo", event, title, version, "previousVersion", summary, url, "occurredAt",
                                         "bomId", "revisionId", "previousRevisionId")
          VALUES (${crypto.randomUUID()}, ${eventId}, ${no}, ${b.event}, ${str(b.title, 300) || null}, ${str(b.version, 50) || null},
                  ${str(b.previousVersion, 50) || null}, ${str(b.summary, 2000) || null}, ${url}, ${occurredAt},
                  ${bomId}, ${revisionId}, ${previousRevisionId})
          ON CONFLICT ("eventId") DO NOTHING`;
        if (n && bom)
          await tx.$executeRaw`
            UPDATE "CmsInboundEvent" SET status = 'acknowledged', "ackAt" = now(), "ackNote" = 'Yerini yeni olay aldı.'
             WHERE "bomId" = ${bomId} AND event = 'bom_revision' AND status = 'open' AND "eventId" <> ${eventId}`;
        else if (n)
          await tx.$executeRaw`
            UPDATE "CmsInboundEvent" SET status = 'acknowledged', "ackAt" = now(), "ackNote" = 'Yerini yeni olay aldı.'
             WHERE "documentNo" = ${no} AND event <> 'bom_revision' AND status = 'open' AND "eventId" <> ${eventId}`;
        return n;
      });
      res.status(created ? 201 : 200).json({ ok: true, eventId, created: Boolean(created) });
    } catch (e) {
      fail(res, e);
    }
  });
  return r;
}

// --- Giden kuyruk -----------------------------------------------------------------------------
/** İlgili doküman girdisinden CMS numarasını çıkarır ("PRJ-SYS-DOC-018 Rev 2" → "PRJ-SYS-DOC-018"). */
export function documentNumbersOf(list, max = 50) {
  const out = new Set();
  for (const d of Array.isArray(list) ? list : []) {
    const first = cmsAscii(String(d || '')).split(/\s+/)[0] || '';
    if (NUMBER_RE.test(first) && /\d/.test(first)) out.add(first);
    if (out.size >= max) break;
  }
  return [...out];
}

/**
 * Gereksinim içeriği değiştiğinde çağrılır (server.js updateRequirement, aynı transaction).
 * Anlamı değiştirmeyen düzeltme, köprü kapalıyken ya da CMS sınırının üstündeki gizlilikte hiçbir şey yazmaz.
 */
export async function enqueueDocumentUpdatesTx(
  tx,
  { pid, before, updated, actor, changeNote, fields, cosmetic },
  env = process.env,
) {
  if (cosmetic || !bridgeReady(env) || !bridgeProjects(env).includes(pid)) return 0;
  const project = await tx.project.findUnique({
    where: { id: pid },
    select: { id: true, name: true, codePrefix: true },
  });
  if (!project) return 0;
  const cfg = cmsConfig(project, env);
  if (
    !cfg.enabled ||
    !cfg.maxClearance ||
    !Number.isInteger(updated.clearanceLevel) ||
    updated.clearanceLevel < 1 ||
    updated.clearanceLevel > cfg.maxClearance
  )
    return 0;
  const docs = documentNumbersOf(updated.relatedDocuments);
  if (!docs.length) return 0;
  const user = actor ? await tx.user.findUnique({ where: { id: actor }, select: { username: true } }) : null;
  const summary =
    str(changeNote, 2000) ||
    `Gereksinim içeriği değişti${Array.isArray(fields) && fields.length ? ` (${fields.join(', ')})` : ''}.`;
  let n = 0;
  for (const documentNo of docs) {
    const key = `gitsis-${updated.id}-v${updated.version}-${crypto.createHash('sha1').update(documentNo).digest('hex').slice(0, 10)}`;
    const payload = {
      requestId: key,
      requester: { id: actor, username: user?.username || null },
      documentNo,
      project: cfg.projectCode || project.name,
      requirement: {
        code: updated.text_id,
        title: str(updated.title, 300) || str(updated.description, 300),
        fromVersion: before?.version ?? null,
        toVersion: updated.version,
        url: appBaseUrl(env),
      },
      changeSummary: summary,
      reason: 'GITSIS gereksinimi güncellendi; ilgili doküman gözden geçirilmeli.',
    };
    n += await tx.$executeRaw`
      INSERT INTO "CmsOutbox" (id, "projectId", kind, "idempotencyKey", payload)
      VALUES (${crypto.randomUUID()}, ${pid}, 'document-update', ${key}, ${JSON.stringify(payload)}::jsonb)
      ON CONFLICT ("idempotencyKey") DO NOTHING`;
  }
  return n;
}

// --- Doküman yaşam döngüsü → CMS ("görüşe sunuldu / onaylandı" uyarısı) ---------------------------
// CMS numarası taşıyan GITSIS belgeleri periyodik taranır; durum (status + açık onay turu) değişince
// CMS'e "document-status" olayı kuyruğa yazılır. GITSIS'in onay/iş akışı kodlarına dokunulmaz; tarama
// yalnız okur ve CmsDocumentState'te son görülen durumu tutar. CMS bu olayla verisini DEĞİŞTİRMEZ,
// yalnız doküman sahibine "GITSIS'te değişiklik var, güncelleme gelecek" uyarısı gösterir.
const docEvent = (d) =>
  d.roundNo ? 'approval' : ['in_review', 'approved', 'obsolete'].includes(d.status) ? d.status : 'draft';
const NOTIFY_FIRST = new Set(['approval', 'in_review']);

export async function scanCmsDocumentStates({ db = prisma, env = process.env } = {}) {
  const cfg = cmsConfig({ id: '', codePrefix: '' }, env);
  if (!bridgeReady(env)) return 0;
  const rows = await db.$queryRaw`
    SELECT d.id, d."projectId", d.code, d.title, d."documentNumber", d.status, d."versionLabel",
           p.name AS "projectName", p."codePrefix",
           r.no AS "roundNo", r."sentAt", r."dueAt",
           s."stateKey", s."documentNo" AS "prevNo"
      FROM "Document" d
      JOIN "Project" p ON p.id = d."projectId"
      LEFT JOIN LATERAL (SELECT no, "sentAt", "dueAt" FROM "DocumentApprovalRound"
                          WHERE "documentId" = d.id AND status = 'open' ORDER BY no DESC LIMIT 1) r ON true
      LEFT JOIN "CmsDocumentState" s ON s."documentId" = d.id
     WHERE btrim(d."documentNumber") <> '' AND p."archivedAt" IS NULL AND p.id = ANY(${bridgeProjects(env)}::text[]) AND d."clearanceLevel" <= ${cfg.maxClearance}
     LIMIT 5000`;
  const base = appBaseUrl(env);
  let n = 0;
  for (const d of rows) {
    const documentNo = documentNumbersOf([d.documentNumber])[0];
    if (!documentNo) continue;
    const event = docEvent(d);
    const stateKey = `${event}|${d.roundNo || ''}|${d.versionLabel || ''}`;
    if (d.prevNo === documentNo && d.stateKey === stateKey) continue;
    const [prevEvent, prevRound, prevVersion] = d.prevNo === documentNo ? String(d.stateKey || '').split('|') : [];
    const first = prevEvent === undefined;
    const notify = first
      ? NOTIFY_FIRST.has(event)
      : prevEvent !== event ||
        prevRound !== String(d.roundNo || '') ||
        (event === 'approved' && prevVersion !== (d.versionLabel || ''));
    await db.$transaction(async (tx) => {
      // Koşullu yazım: aynı değişikliği eşzamanlı iki tarama görürse yalnız biri bildirir.
      const changed = await tx.$executeRaw`
        INSERT INTO "CmsDocumentState" ("documentId", "documentNo", "stateKey", "updatedAt")
        VALUES (${d.id}, ${documentNo}, ${stateKey}, now())
        ON CONFLICT ("documentId") DO UPDATE SET "documentNo" = EXCLUDED."documentNo", "stateKey" = EXCLUDED."stateKey", "updatedAt" = now()
         WHERE "CmsDocumentState"."stateKey" IS DISTINCT FROM EXCLUDED."stateKey"
            OR "CmsDocumentState"."documentNo" IS DISTINCT FROM EXCLUDED."documentNo"`;
      if (changed && notify) {
        const key = `gitsis-ds-${d.id}-${Date.now().toString(36)}`;
        const payload = {
          requestId: key,
          documentNo,
          event,
          previousEvent: first ? null : prevEvent,
          project: cmsProjectCode({ id: d.projectId, codePrefix: d.codePrefix }, env) || d.projectName,
          document: {
            id: d.id,
            code: d.code,
            title: str(d.title, 300),
            versionLabel: d.versionLabel || null,
            status: d.status,
            url: base,
          },
          round: d.roundNo ? { no: d.roundNo, sentAt: d.sentAt, dueAt: d.dueAt } : null,
          occurredAt: new Date().toISOString(),
        };
        await tx.$executeRaw`
          INSERT INTO "CmsOutbox" (id, "projectId", kind, "idempotencyKey", payload)
          VALUES (${crypto.randomUUID()}, ${d.projectId}, 'document-status', ${key}, ${JSON.stringify(payload)}::jsonb)
          ON CONFLICT ("idempotencyKey") DO NOTHING`;
        n += 1;
      }
    });
  }
  return n;
}

const OUTBOX_PATHS = { 'document-update': '/document-update-requests', 'document-status': '/document-status-events' };
const backoffMs = (attempts) => Math.min(30000 * 2 ** Math.max(attempts - 1, 0), 6 * 3600 * 1000);
const MAX_ATTEMPTS = 20;

/** Kuyruktan bir parti gönderir. Testlerde doğrudan çağrılabilir; dönen değer işlenen kayıt sayısıdır. */
export async function processCmsOutbox({ db = prisma, call = cmsCall, env = process.env, batch = 20 } = {}) {
  if (!bridgeReady(env)) return 0;
  // Yarıda kalan gönderimler (süreç düştü) 5 dk sonra yeniden kuyruğa döner.
  await db.$executeRaw`UPDATE "CmsOutbox" SET status = 'pending', "updatedAt" = now()
                        WHERE "projectId" = ANY(${bridgeProjects(env)}::text[]) AND status = 'sending' AND "updatedAt" < now() - interval '5 minutes'`;
  const rows = await db.$queryRaw`
    UPDATE "CmsOutbox" SET status = 'sending', attempts = attempts + 1, "updatedAt" = now()
     WHERE id IN (SELECT id FROM "CmsOutbox" WHERE "projectId" IN (SELECT id FROM "Project" WHERE id = ANY(${bridgeProjects(env)}::text[]) AND "archivedAt" IS NULL) AND status = 'pending' AND "nextAttemptAt" <= now()
                   ORDER BY "createdAt" LIMIT ${batch} FOR UPDATE SKIP LOCKED)
    RETURNING id, "projectId", kind, "idempotencyKey", payload, attempts`;
  for (const row of rows) {
    let status = 'pending';
    let lastError = null;
    let result = null;
    const limit = cmsConfig({ id: row.projectId, codePrefix: '' }, env).maxClearance;
    const where = { projectId: row.projectId, clearanceLevel: { lte: limit } };
    const visible =
      row.kind === 'document-status'
        ? await db.document.count({
            where: {
              ...where,
              id: row.payload.document.id,
              documentNumber: { equals: row.payload.documentNo, mode: 'insensitive' },
            },
          })
        : await db.requirement
            .findFirst({
              where: { ...where, deletedAt: null, text_id: row.payload.requirement.code },
              select: { relatedDocuments: true },
            })
            .then((item) => item && documentNumbersOf(item.relatedDocuments).includes(row.payload.documentNo));
    const r = !visible
      ? { status: 404, json: { code: 'SOURCE_NO_LONGER_VISIBLE' } }
      : await call(
          {
            method: 'POST',
            path: OUTBOX_PATHS[row.kind] || OUTBOX_PATHS['document-update'],
            body: row.payload,
            idempotencyKey: row.idempotencyKey,
            raw: true,
          },
          { env },
        );
    if (r.status === 200 || r.status === 201) {
      status = 'sent';
      result = { id: r.json?.id ?? null, status: r.json?.status ?? null };
    } else if (r.status === 404) {
      status = 'ignored';
      lastError = String(r.json?.code || 'NOT_FOUND').slice(0, 60);
    } else if (r.status >= 400 && r.status < 500 && ![408, 425, 429].includes(r.status)) {
      status = 'failed';
      lastError = `${r.status} ${String(r.json?.code || '').slice(0, 60)}`.trim();
    } else {
      lastError = r.status ? `HTTP ${r.status}` : r.error || 'UNREACHABLE';
      if (row.attempts >= MAX_ATTEMPTS) status = 'failed';
    }
    const next = new Date(Date.now() + backoffMs(row.attempts));
    await db.$executeRaw`
      UPDATE "CmsOutbox" SET status = ${status}, "lastError" = ${lastError},
             result = ${result ? JSON.stringify(result) : null}::jsonb,
             "nextAttemptAt" = ${next}, "updatedAt" = now()
       WHERE id = ${row.id}`;
  }
  return rows.length;
}

let timer = null;
export function startCmsOutboxWorker({ intervalMs = Number(process.env.CMS_OUTBOX_INTERVAL_MS) || 15000 } = {}) {
  if (!bridgeReady() || timer || process.env.NODE_ENV === 'test') return;
  let busy = false;
  let lastScan = 0;
  const scanEvery = Math.max(Number(process.env.CMS_DOC_SCAN_INTERVAL_MS) || 60000, 10000);
  timer = setInterval(
    async () => {
      if (busy) return;
      busy = true;
      try {
        if (Date.now() - lastScan >= scanEvery) {
          lastScan = Date.now();
          await scanCmsDocumentStates();
        }
        await processCmsOutbox();
      } catch (e) {
        logger.warn('cms.outbox_error', { err: e?.code || e?.message });
      } finally {
        busy = false;
      }
    },
    Math.max(intervalMs, 2000),
  );
  timer.unref?.();
}
export function stopCmsOutboxWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}
