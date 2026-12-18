// ============================================================================
//  meShell.js — Kabuk+ (50 madde: 23, 30): kullanici basina kucuk tercihler.
//    GET    /api/me/favorites[?projectId=]              -> sik kullanilanlar (okunabilenler)
//    PUT    /api/me/favorites { projectId, entityType, entityId }   -> ekle (idempotent)
//    DELETE /api/me/favorites/:entityType/:entityId     -> kaldir (idempotent)
//    PUT    /api/me/language { language: 'tr' | 'en' | null }       -> kullanici dili
//  Sik kullanilanlar: yalniz kullanicinin O AN okuyabildigi ogeler eklenir (proje rolu izni +
//  istek kapsamli Prisma: gizlilik seviyesi, cop kutusu). Liste, artik okunamayan kayitlari
//  SESSIZCE atar (kayit silinmez: yetki geri gelirse yeniden gorunur). Ayri proje ayrimi yok:
//  baska projenin ogesi proje uyeligi olmadan eklenemez.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap } from './chainCommon.js';
import { resolveProjectRole } from './projectRoles.js';
import { permits } from './permissions.js';
import { loadItemsBulk } from './reviewCommon.js';

export const FAVORITE_TYPES = ['document', 'requirement', 'testcase'];
export const LANGUAGES = ['tr', 'en'];
const LIST_CAP = 200;

const idOf = (v, name) => {
  if (typeof v !== 'string' || !v.trim() || v.length > 100)
    throw bad(`${name} alanı zorunludur.`, 400, 'INVALID_FIELD');
  return v.trim();
};

/**
 * Bir projedeki kayitlari cagirana gore cozer: okunabilen ogeler icin `id -> { code, title }`.
 * Rol yok / okuma izni yok / gizlilik disi / cop kutusunda -> harita bos ya da eksik.
 */
async function readableMap(userId, projectId, entries, roleCache) {
  if (!roleCache.has(projectId)) roleCache.set(projectId, await resolveProjectRole(prisma, projectId, userId));
  const role = roleCache.get(projectId);
  const out = new Map();
  if (!role || !permits(role.permissions, 'read')) return out;
  const docIds = entries.filter((e) => e.entityType === 'document').map((e) => e.entityId);
  if (docIds.length) {
    const rows = await prisma.document.findMany({
      where: { id: { in: docIds }, projectId },
      select: { id: true, code: true, title: true },
    });
    for (const d of rows) out.set(`document:${d.id}`, { code: d.code, title: d.title });
  }
  const itemRefs = entries.filter((e) => e.entityType !== 'document');
  if (itemRefs.length) {
    const items = await loadItemsBulk(prisma, projectId, itemRefs);
    for (const [key, it] of items)
      if (permits(role.permissions, 'read', it.component ?? null)) out.set(key, { code: it.code, title: it.title });
  }
  return out;
}

export function meShellRouter() {
  const r = express.Router();

  r.get(
    '/favorites',
    wrap(async (req, res) => {
      const userId = req.auth.userId;
      const where = { userId };
      if (typeof req.query.projectId === 'string' && req.query.projectId) where.projectId = req.query.projectId;
      const rows = await prisma.userFavorite.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: LIST_CAP,
      });
      const byProject = new Map();
      for (const f of rows) {
        if (!byProject.has(f.projectId)) byProject.set(f.projectId, []);
        byProject.get(f.projectId).push(f);
      }
      const roleCache = new Map();
      const names = new Map(
        (
          await prisma.project.findMany({
            where: { id: { in: [...byProject.keys()] } },
            select: { id: true, name: true },
          })
        ).map((p) => [p.id, p.name]),
      );
      const readable = new Map();
      for (const [pid, list] of byProject) {
        const m = await readableMap(userId, pid, list, roleCache);
        for (const [k, v] of m) readable.set(`${pid}|${k}`, v);
      }
      const data = rows
        .filter((f) => readable.has(`${f.projectId}|${f.entityType}:${f.entityId}`))
        .map((f) => {
          const info = readable.get(`${f.projectId}|${f.entityType}:${f.entityId}`);
          return {
            id: f.id,
            projectId: f.projectId,
            projectName: names.get(f.projectId) ?? '',
            entityType: f.entityType,
            entityId: f.entityId,
            code: info.code,
            title: info.title,
            createdAt: f.createdAt,
          };
        });
      res.set('Cache-Control', 'no-store').json({ data });
    }),
  );

  r.put(
    '/favorites',
    wrap(async (req, res) => {
      const userId = req.auth.userId;
      const b = req.body || {};
      const projectId = idOf(b.projectId, 'projectId');
      const entityId = idOf(b.entityId, 'entityId');
      if (!FAVORITE_TYPES.includes(b.entityType))
        throw bad(
          `entityType değeri şunlardan biri olmalıdır: ${FAVORITE_TYPES.join(' | ')}.`,
          400,
          'INVALID_ENTITY_TYPE',
        );
      const entityType = b.entityType;
      const found = await readableMap(userId, projectId, [{ entityType, entityId }], new Map());
      // Okunamayan ile olmayan ayirt edilmez (varlik sizmasin).
      if (!found.has(`${entityType}:${entityId}`)) throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
      const row = await prisma.userFavorite.upsert({
        where: { userId_entityType_entityId: { userId, entityType, entityId } },
        create: { userId, projectId, entityType, entityId },
        update: {},
      });
      res.json({ favorite: true, id: row.id, projectId: row.projectId, entityType, entityId });
    }),
  );

  r.delete(
    '/favorites/:entityType/:entityId',
    wrap(async (req, res) => {
      const out = await prisma.userFavorite.deleteMany({
        where: { userId: req.auth.userId, entityType: req.params.entityType, entityId: req.params.entityId },
      });
      res.json({ favorite: false, removed: out.count });
    }),
  );

  // Kullanici dili (30): oturum yanitlarinda `user.language` doner; null = secim yapilmamis.
  r.put(
    '/language',
    wrap(async (req, res) => {
      const language = req.body?.language ?? null;
      if (language !== null && !LANGUAGES.includes(language))
        throw bad(`language değeri ${LANGUAGES.join(' | ')} olmalıdır.`, 400, 'INVALID_LANGUAGE');
      await prisma.user.update({ where: { id: req.auth.userId }, data: { language } });
      res.json({ language });
    }),
  );

  return r;
}
