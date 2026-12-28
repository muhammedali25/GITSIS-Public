import { currentClearance, MAX_DATA_LEVEL } from './access.js';
// ============================================================================
//  reviewCommon.js — Faz 2 (gozden gecirme) modullerinin ortak yardimcilari:
//  oge cozumleme (gereksinim / test / belge dugumu / sozluk terimi), gorunurluk
//  + okuma izni, alan degerleri, oge sahipleri, proje rolleri ve sira numarasi.
//  Tum okumalar istek kapsamli Prisma (db.js) ile yapilir: gizli ya da cop
//  kutusundaki oge 404'tur.
// ============================================================================
import { prisma, bad, assertPerm, normalizePlannedMethod } from './chainCommon.js';
import { componentKeyOf } from './dataModel.js';
import { userPermissions, permits, isProjectLead } from './permissions.js';
import { activeRoleMap, effectiveRoleKey, projectRolePermissions, PROJECT_LEAD_ROLE } from './projectRoles.js';
import { OVERSIGHT_ROLE } from './systemRoles.js';
import { createCounter, bumpCounter } from './idGen.js';
import { htmlToText } from './wordDiff.js';
import { TAD_RICH, tadHtml, tadTextKeys } from './tadRich.js';
import { canReadHazards, hazardLevel } from './hazardScope.js';

export const ITEM_TYPES = ['requirement', 'testcase', 'documentNode'];
// Faz 3: degisiklik talebinin tartismasi da ayni zincir altyapisini kullanir.
export const THREAD_ENTITY_TYPES = ['requirement', 'testcase', 'documentNode', 'glossary', 'changeRequest', 'hazard'];

/** Proje rolleri (Faz 2 varsayilani: urun sahibinin dort gozden gecirme rolu). */
export const DEFAULT_REQUIRED_ROLES = ['system_engineer', 'designer', 'test_engineer', 'pm'];
/** V4 (sahip karari 5): gorevli listesiyle kurulan projede varsayilan zorunlu gorevler. */
export const DUTY_REQUIRED_ROLES = ['project_technical_lead', 'quality_assurance_lead'];

/**
 * Kampanyanin VARSAYILAN zorunlu rolleri (istek `requiredRoles` vermediginde). Kural projenin
 * aktif uyelerinin rollerine bakar; boylece uyesi olmayan bir rol zorunlu olup kampanyayi
 * acilamaz birakmaz:
 *   - yeni gorevlerden (Proje Teknik Yurutucusu, Kalite Guvence Sorumlusu) uyesi olan varsa: onlar;
 *   - yoksa eski dort rolden uyesi olanlar (dort rol de varsa bugunku liste aynen);
 *   - hicbiri yoksa bos (zorunlu rol yok).
 * @param {Iterable<string|null>} presentRoleKeys aktif uyelerin etkin rol anahtarlari
 */
export function defaultRequiredRoles(presentRoleKeys) {
  const present = new Set([...(presentRoleKeys || [])].filter(Boolean));
  const duties = DUTY_REQUIRED_ROLES.filter((k) => present.has(k));
  return duties.length ? duties : DEFAULT_REQUIRED_ROLES.filter((k) => present.has(k));
}

const REQ_SELECT = {
  id: true,
  projectId: true,
  text_id: true,
  title: true,
  description: true,
  type: true,
  version: true,
  clearanceLevel: true,
  plannedVerificationMethod: true,
  attributes: true,
  locked: true,
  approvalStatus: true,
};
const TEST_SELECT = {
  id: true,
  projectId: true,
  text_id: true,
  title: true,
  description: true,
  type: true,
  version: true,
  clearanceLevel: true,
  verificationMethod: true,
  preconditions: true,
  steps: true,
  attributes: true,
  locked: true,
  approvalStatus: true,
};

/** Duz metin kisaltmasi (bildirim / liste etiketleri). */
export function shortText(html, max = 80) {
  const t = htmlToText(html).replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const NODE_INCLUDE = {
  document: { select: { id: true, code: true, title: true, ownerId: true, createdBy: true } },
  requirement: { select: { type: true, text_id: true } },
  testCase: { select: { type: true, text_id: true } },
};

/** Satir -> oge bicimi. */
function toItem(entityType, row) {
  if (entityType === 'requirement' || entityType === 'testcase')
    return {
      entityType,
      entityId: row.id,
      row,
      version: row.version,
      clearanceLevel: row.clearanceLevel,
      component: componentKeyOf(entityType, row.type),
      code: row.text_id,
      title: shortText(row.title || row.description),
      documentId: null,
      kind: null,
    };
  if (entityType === 'documentNode') {
    const component = row.requirement
      ? componentKeyOf('requirement', row.requirement.type)
      : row.testCase
        ? componentKeyOf('testcase', row.testCase.type)
        : null;
    return {
      entityType,
      entityId: row.id,
      row,
      version: row.version,
      clearanceLevel: row.clearanceLevel,
      component,
      code: `${row.document.code}${row.clauseNo ? ` ${row.clauseNo}` : ''}`,
      title: shortText(row.heading || row.body || row.requirement?.text_id || row.testCase?.text_id || row.kind),
      documentId: row.documentId,
      kind: row.kind,
    };
  }
  if (entityType === 'changeRequest' || entityType === 'hazard')
    return {
      entityType,
      entityId: row.id,
      row,
      version: row.version,
      clearanceLevel: row.clearanceLevel,
      component: null,
      code: row.code,
      title: shortText(row.title),
      documentId: null,
      kind: null,
    };
  return {
    entityType,
    entityId: row.id,
    row,
    version: null,
    clearanceLevel: 1,
    component: null,
    code: row.text_id,
    title: shortText(row.term),
    documentId: null,
    kind: null,
  };
}

const NOT_FOUND = {
  requirement: ['Gereksinim bulunamadı.', 'NOT_FOUND'],
  testcase: ['Test bulunamadı.', 'NOT_FOUND'],
  documentNode: ['Belge düğümü bulunamadı.', 'NODE_NOT_FOUND'],
  glossary: ['Sözlük terimi bulunamadı.', 'NOT_FOUND'],
  changeRequest: ['Değişiklik talebi bulunamadı.', 'CHANGE_REQUEST_NOT_FOUND'],
  hazard: ['Tehlike kaydı bulunamadı.', 'NOT_FOUND'],
};

async function findItems(db, pid, entityType, where) {
  if (entityType === 'requirement')
    return db.requirement.findMany({ where: { ...where, projectId: pid }, select: REQ_SELECT });
  if (entityType === 'testcase')
    return db.testCase.findMany({ where: { ...where, projectId: pid }, select: TEST_SELECT });
  if (entityType === 'documentNode')
    return db.documentNode.findMany({ where: { ...where, projectId: pid }, include: NODE_INCLUDE });
  if (entityType === 'glossary') return db.glossaryTerm.findMany({ where: { ...where, projectId: pid } });
  if (entityType === 'changeRequest')
    return db.changeRequest.findMany({
      where: { ...where, projectId: pid },
      select: { id: true, code: true, title: true, version: true, clearanceLevel: true, status: true },
    });
  if (entityType === 'hazard')
    return db.hazard.findMany({
      where: {
        ...where,
        projectId: pid,
        deletedAt: null,
        project: { hazardsEnabled: true },
        clearanceLevel: { lte: hazardLevel() },
      },
      select: { id: true, code: true, title: true, version: true, clearanceLevel: true, status: true },
    });
  throw bad(`entityType geçersiz (${THREAD_ENTITY_TYPES.join(' | ')}).`, 400, 'INVALID_ENTITY_TYPE');
}

/**
 * Ogeyi cozer (istek kapsami: gizlilik + cop kutusu SQL'de). Bulunamazsa 404.
 * @returns {Promise<{entityType, entityId, row, version, clearanceLevel, component:string|null,
 *   code:string, title:string, documentId:string|null, kind:string|null}>}
 */
export async function loadItem(db, pid, entityType, entityId) {
  if (!THREAD_ENTITY_TYPES.includes(entityType))
    throw bad(`entityType geçersiz (${THREAD_ENTITY_TYPES.join(' | ')}).`, 400, 'INVALID_ENTITY_TYPE');
  if (typeof entityId !== 'string' || !entityId) throw bad('entityId zorunlu.', 400, 'INVALID_ID');
  const [row] = await findItems(db, pid, entityType, { id: entityId });
  if (!row) throw bad(NOT_FOUND[entityType][0], 404, NOT_FOUND[entityType][1]);
  return toItem(entityType, row);
}

/**
 * Toplu oge cozumu: tip basina TEK sorgu. Gorunmeyenler haritada yoktur.
 * @param {Array<{entityType:string, entityId:string}>} refs
 * @returns {Promise<Map<string, object>>} `${entityType}:${entityId}` -> oge
 */
export async function loadItemsBulk(db, pid, refs) {
  const byType = new Map();
  for (const r of refs) {
    if (!THREAD_ENTITY_TYPES.includes(r.entityType)) continue;
    if (!byType.has(r.entityType)) byType.set(r.entityType, new Set());
    byType.get(r.entityType).add(r.entityId);
  }
  const out = new Map();
  for (const [t, set] of byType) {
    const ids = [...set];
    for (let i = 0; i < ids.length; i += 5000) {
      const rows = await findItems(db, pid, t, { id: { in: ids.slice(i, i + 5000) } });
      for (const row of rows) out.set(`${t}:${row.id}`, toItem(t, row));
    }
  }
  return out;
}

/** Toplu cozum + okuma izni suzgeci (oturum kullanicisinin bilesen izinleri). */
export async function loadReadableItems(req, pid, refs) {
  const items = await loadItemsBulk(prisma, pid, refs);
  const perms = await userPermissions(prisma, req);
  for (const [k, it] of items) {
    const readable =
      it.entityType === 'hazard'
        ? canReadHazards(perms, isProjectLead(req))
        : permits(perms, 'read', it.component ?? null);
    if (!readable) items.delete(k);
  }
  return items;
}

/** Okuma izni: bilesenli ogede o bilesende `read`; bilesensizde `read` acik. */
export async function assertItemReadable(req, item, db = prisma) {
  if (item.entityType === 'hazard') {
    const perms = await userPermissions(db, req);
    if (!canReadHazards(perms, isProjectLead(req))) throw bad('Tehlike kaydı bulunamadı.', 404, 'NOT_FOUND');
    return;
  }
  await assertPerm(req, 'read', item.component ?? null, 'Bu ogeyi okuma yetkiniz yok.');
}

/** Yazma izni (oge degisikligi): bilesenli ogede `write`; belge dugumunde `manage_documents`. */
export async function assertItemWritable(req, item) {
  if (item.entityType === 'documentNode' && !item.component) return assertPerm(req, 'manage_documents');
  return assertPerm(req, 'write', item.component, 'Bu ogeyi degistirme yetkiniz yok.');
}

/** Oturum kullanicisinin okuyabildigi bilesenler (liste suzgecleri icin). */
export async function readableComponents(req) {
  const perms = await userPermissions(prisma, req);
  return { perms, can: (component) => permits(perms, 'read', component ?? null) };
}

// --- Alanlar (oneri / capa) -----------------------------------------------------
//  kind: 'text' (duz) | 'html' (zengin) | 'enum' | 'json' (ozel oznitelik).
export const FIELD_DEFS = {
  requirement: {
    title: { kind: 'text', max: 500 },
    description: { kind: 'html', max: 1_000_000 },
    plannedVerificationMethod: { kind: 'enum', multi: true },
  },
  testcase: {
    title: { kind: 'text', max: 500 },
    description: { kind: 'html', max: 1_000_000 },
    preconditions: { kind: 'text', max: 10_000 },
    verificationMethod: { kind: 'enum', values: ['Test', 'Analysis', 'Demonstration', 'Inspection'] },
  },
  documentNode: {
    heading: { kind: 'text', max: 500, nodeKinds: ['heading'] },
    body: { kind: 'html', max: 1_000_000, nodeKinds: ['text', 'clause'] },
  },
};

/** Alan tanimi (ozel oznitelikler: 'attributes.<anahtar>'). Gecersizse 400 INVALID_FIELD. */
export function fieldDef(item, field) {
  if (typeof field !== 'string' || !field) throw bad('field zorunlu.', 400, 'INVALID_FIELD');
  if (field.startsWith('attributes.') && (item.entityType === 'requirement' || item.entityType === 'testcase')) {
    const key = field.slice('attributes.'.length);
    if (!/^[a-z0-9_]{1,64}$/i.test(key)) throw bad('Öznitelik anahtarı geçersiz.', 400, 'INVALID_FIELD');
    return { kind: 'json', key };
  }
  const def = FIELD_DEFS[item.entityType]?.[field];
  if (!def) throw bad(`Bu öğe için önerilebilir alan değil: ${field.slice(0, 60)}.`, 400, 'INVALID_FIELD');
  if (def.nodeKinds && !def.nodeKinds.includes(item.kind))
    throw bad(`"${field}" bu düğüm türünde (${item.kind}) yok.`, 400, 'INVALID_FIELD');
  return def;
}

/** Ogenin alan degerini saklama bicimine (metin) cevirir. */
export function fieldValue(item, field) {
  const def = fieldDef(item, field);
  if (def.kind === 'json') {
    const v = (item.row.attributes || {})[def.key];
    return JSON.stringify(v === undefined ? null : v);
  }
  const v = item.row[field];
  return v === null || v === undefined ? '' : String(v);
}

/** Onerilen degeri dogrular ve saklama bicimine cevirir. */
export function normalizeProposedValue(item, field, value, cleanHtml) {
  const def = fieldDef(item, field);
  // Formatted test text is cleaned like the editor's own save. Literal text stays literal.
  const formatted =
    item.entityType === 'testcase' && (field === 'preconditions' || tadTextKeys.includes(def.key))
      ? tadHtml(value)
      : null;
  if (formatted !== null) value = TAD_RICH + cleanHtml(formatted);
  if (def.kind === 'json') {
    try {
      return JSON.stringify(value === undefined ? null : value);
    } catch {
      throw bad('Öznitelik değeri JSON olmalıdır.', 400, 'INVALID_FIELD');
    }
  }
  if (value === null || value === undefined) value = '';
  if (typeof value !== 'string') throw bad(`"${field}" metin olmalı.`, 400, 'INVALID_FIELD');
  if (def.kind === 'enum') {
    // Cok degerli yontem alani: kanonik bicime cevrilir ("A,T" -> "T,A").
    if (def.multi) {
      try {
        return normalizePlannedMethod(value) ?? '';
      } catch {
        throw bad(`"${field}" T, D, A, C, I, E anahtarlarından biri ya da birkaçı olmalı.`, 400, 'INVALID_FIELD');
      }
    }
    if (value !== '' && !def.values.includes(value))
      throw bad(`"${field}" ${def.values.join(', ')} olmalı.`, 400, 'INVALID_FIELD');
    return value;
  }
  const v = def.kind === 'html' ? cleanHtml(value) : value.trim();
  if (v.length > def.max) throw bad(`"${field}" en fazla ${def.max} karakter olabilir.`, 400, 'INVALID_FIELD');
  if (field === 'heading' && !v) throw bad('Başlık boş olamaz.', 400, 'INVALID_FIELD');
  return v;
}

/** Saklanan deger -> guncelleme govdesi (normal guncelleme yolu icin). */
export function updateBodyFor(item, field, stored) {
  const def = fieldDef(item, field);
  // The update path merges `attributes`. At the top level it reads only the two legacy keys.
  if (def.kind === 'json') return { attributes: { [def.key]: JSON.parse(stored) } };
  if (def.kind === 'enum') return { [field]: stored === '' ? null : stored };
  return { [field]: stored };
}

export const isTextField = (item, field) => ['text', 'html'].includes(fieldDef(item, field).kind);

/** Gozden gecirilen icerigin kopyasi (kampanya acilisinda dondurulur). */
export function itemSnapshot(item) {
  const r = item.row;
  if (item.entityType === 'requirement')
    return {
      text_id: r.text_id,
      title: r.title,
      description: r.description,
      plannedVerificationMethod: r.plannedVerificationMethod ?? null,
      attributes: r.attributes || {},
    };
  if (item.entityType === 'testcase')
    return {
      text_id: r.text_id,
      title: r.title,
      description: r.description,
      verificationMethod: r.verificationMethod,
      preconditions: r.preconditions,
      steps: r.steps,
      attributes: r.attributes || {},
    };
  return { kind: r.kind, heading: r.heading ?? null, body: r.body ?? null, clauseNo: r.clauseNo ?? null };
}

// --- Oge sahipleri ----------------------------------------------------------------
//  Gereksinim / test: atanan kisiler; atanan yoksa kaydi olusturan (CREATE /
//  IMPORT / SPLIT / MERGE denetim satirinin aktoru). Belge dugumu (baslik/metin):
//  belgenin sahibi, yoksa belgeyi olusturan. Ham SQL: sahiplik gizlilikten bagimsizdir.
/** @returns {Promise<Map<string, string[]>>} `${entityType}:${entityId}` -> kullanici kimlikleri */
export async function itemOwnersBulk(db, pid, items) {
  const out = new Map();
  const key = (t, id) => `${t}:${id}`;
  const reqIds = items.filter((i) => i.entityType === 'requirement').map((i) => i.entityId);
  const testIds = items.filter((i) => i.entityType === 'testcase').map((i) => i.entityId);
  const nodeIds = items.filter((i) => i.entityType === 'documentNode').map((i) => i.entityId);
  for (const i of items) out.set(key(i.entityType, i.entityId), []);
  if (reqIds.length) {
    const rows = await db.$queryRaw`SELECT "requirementId" AS id, "userId" FROM "RequirementAssignee"
      WHERE "requirementId" = ANY(${reqIds}) ORDER BY "order" ASC`;
    for (const r of rows) out.get(key('requirement', r.id))?.push(r.userId);
  }
  if (testIds.length) {
    const rows = await db.$queryRaw`SELECT "testCaseId" AS id, "userId" FROM "TestCaseAssignee"
      WHERE "testCaseId" = ANY(${testIds}) ORDER BY "order" ASC`;
    for (const r of rows) out.get(key('testcase', r.id))?.push(r.userId);
  }
  const orphan = [...reqIds.map((id) => ['requirement', id]), ...testIds.map((id) => ['testcase', id])].filter(
    ([t, id]) => !out.get(key(t, id))?.length,
  );
  if (orphan.length) {
    const ids = orphan.map(([, id]) => id);
    const rows = await db.$queryRaw`SELECT DISTINCT ON ("entityId") "entityId" AS id, "entityType" AS t, actor
      FROM "AuditLog" WHERE "projectId" = ${pid} AND "entityId" = ANY(${ids})
        AND action IN ('CREATE', 'IMPORT', 'SPLIT', 'MERGE') AND actor IS NOT NULL
      ORDER BY "entityId", "createdAt" ASC`;
    for (const r of rows) {
      const list = out.get(key(r.t, r.id));
      if (list && !list.length) list.push(r.actor);
    }
  }
  if (nodeIds.length) {
    const rows = await db.$queryRaw`SELECT n.id, n."requirementId", n."testCaseId", d."ownerId", d."createdBy"
      FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId" WHERE n.id = ANY(${nodeIds})`;
    for (const r of rows) {
      const owner = r.ownerId || r.createdBy;
      if (owner) out.get(key('documentNode', r.id))?.push(owner);
    }
  }
  return out;
}

export async function itemOwners(db, pid, item) {
  return (await itemOwnersBulk(db, pid, [item])).get(`${item.entityType}:${item.entityId}`) || [];
}

/**
 * Ogelerin yer aldigi dokumanlar ve sahipleri. Yerlesmis ogeyi yalniz dokuman sahibi
 * degistirebilir (qdmsGuard.assertPlacementEdit); atanan kisi icin itemOwnersBulk kullanilir.
 * Dugum ve dokuman ayri ust duzey sorgularla okunur: gorunmeyen dokuman haritada yoktur.
 * itemKind / itemType: dugumdeki maddenin turu (sahibin okuma izni icin); baslik ve metinde null.
 * @returns {Promise<Map<string, { id, code, title, ownerId, native: boolean, nodeId, itemKind, itemType }>>}
 *   `${entityType}:${entityId}` -> dokuman
 */
export async function itemDocumentsBulk(db, refs) {
  const KEYS = { documentNode: 'id', requirement: 'requirementId', testcase: 'testCaseId' };
  const nodes = [];
  for (let i = 0; i < refs.length; i += 5000) {
    const part = refs.slice(i, i + 5000);
    const OR = Object.entries(KEYS)
      .map(([type, key]) => [key, part.filter((r) => r.entityType === type).map((r) => r.entityId)])
      .filter(([, ids]) => ids.length)
      .map(([key, ids]) => ({ [key]: { in: ids } }));
    if (!OR.length) continue;
    nodes.push(
      ...(await db.documentNode.findMany({
        where: { OR },
        select: {
          id: true,
          documentId: true,
          requirementId: true,
          testCaseId: true,
          requirement: { select: { type: true } },
          testCase: { select: { type: true } },
        },
      })),
    );
  }
  const out = new Map();
  if (!nodes.length) return out;
  const docs = await db.document.findMany({
    where: { id: { in: [...new Set(nodes.map((n) => n.documentId))] } },
    select: { id: true, code: true, title: true, ownerId: true, euroOfficeHash: true },
  });
  const docOf = new Map(docs.map(({ euroOfficeHash, ...d }) => [d.id, { ...d, native: Boolean(euroOfficeHash) }]));
  for (const n of nodes) {
    const doc = docOf.get(n.documentId);
    if (!doc) continue;
    const item = {
      nodeId: n.id,
      itemKind: n.requirement ? 'requirement' : n.testCase ? 'testcase' : null,
      itemType: (n.requirement ?? n.testCase)?.type ?? null,
    };
    for (const [type, key] of Object.entries(KEYS)) if (n[key]) out.set(`${type}:${n[key]}`, { ...doc, ...item });
  }
  return out;
}

// --- Proje uyeleri ve rolleri -------------------------------------------------------
/**
 * Projenin aktif (admin olmayan) uyeleri: { userId, name, roleKey, roleName,
 * permissions, email }. Tek sorgu + rol haritasi.
 */
export async function projectMembers(db, pid, userIds = null) {
  const [members, roleByKey] = await Promise.all([
    db.projectMember.findMany({
      where: { projectId: pid, ...(userIds ? { userId: { in: userIds } } : {}) },
      include: {
        user: {
          select: { id: true, name: true, roleKey: true, isActive: true, email: true },
        },
      },
    }),
    activeRoleMap(db),
  ]);
  // 2.3: istenen kullanicilar arasinda uye OLMAYAN aktif Yonetici, projeye erisim
  // denetimindeki (oversightMember) kuralla 'yonetici' rolunun izinleriyle sayilir.
  // Tum uyelerin listesi (userIds yok) degismez: Yonetici proje uyesi degildir.
  if (userIds?.length) {
    const have = new Set(members.map((m) => m.userId));
    const missing = [...new Set(userIds.map(String))].filter((id) => !have.has(id));
    if (missing.length) {
      const [overseers, exists] = await Promise.all([
        db.user.findMany({
          where: { id: { in: missing }, roleKey: OVERSIGHT_ROLE, isActive: true },
          select: { id: true, name: true, roleKey: true, isActive: true, email: true },
        }),
        db.project.count({ where: { id: pid } }),
      ]);
      if (exists)
        for (const u of overseers) members.push({ userId: u.id, projectId: pid, roleKey: OVERSIGHT_ROLE, user: u });
    }
  }
  const out = new Map();
  for (const m of members) {
    if (!m.user || m.user.isActive === false || m.user.roleKey === 'admin') continue;
    const key = effectiveRoleKey(m, m.user);
    out.set(m.userId, {
      userId: m.userId,
      name: m.user.name,
      roleKey: key,
      roleName: roleByKey.get(key)?.name || key,
      permissions: projectRolePermissions(roleByKey, key),
      email: m.user.email || null,
    });
  }
  return out;
}

/**
 * Kullanicinin "benim projelerim" kumesi (gelen kutusu, /api/me/search, son ziyaret):
 * uyelikler (katilma sirasiyla) + aktif Yonetici icin uye olmadigi projeler
 * ('yonetici' rolu; proje erisim denetimiyle ayni kural). Genel listede arsivli
 * projeler Yonetici'ye eklenmez (onlyPid ile acikca istenen proje haric). Iki sorgu.
 * @returns {Promise<Array<{projectId, project:{id,name}, roleKey, member:boolean}>>}
 */
export async function myProjectRows(db, user, { onlyPid = null, take = null } = {}) {
  const members = await db.projectMember.findMany({
    where: { userId: user.id, ...(onlyPid ? { projectId: onlyPid } : {}) },
    include: { project: { select: { id: true, name: true } } },
    orderBy: { joinedAt: 'asc' },
    ...(take ? { take } : {}),
  });
  const rows = members.map((m) => ({
    projectId: m.projectId,
    project: m.project,
    roleKey: effectiveRoleKey(m, user),
    member: true,
  }));
  if (user.roleKey !== OVERSIGHT_ROLE || user.isActive === false) return rows;
  if (take && rows.length >= take) return rows;
  const extra = await db.project.findMany({
    where: {
      AND: [{ id: { notIn: rows.map((r) => r.projectId) } }, onlyPid ? { id: onlyPid } : { archivedAt: null }],
    },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
    ...(take ? { take: take - rows.length } : {}),
  });
  for (const p of extra) rows.push({ projectId: p.id, project: p, roleKey: OVERSIGHT_ROLE, member: false });
  return rows;
}

/** Proje rolünü ve varsa işlem için daraltılmış veri kapsamını uygula. */
export function memberCanSee(member, item) {
  if (!member || (item.clearanceLevel ?? 1) > (currentClearance() ?? MAX_DATA_LEVEL)) return false;
  if (item.entityType === 'hazard') return canReadHazards(member.permissions, member.roleKey === PROJECT_LEAD_ROLE);
  return permits(member.permissions, 'read', item.component ?? null);
}

// --- Sira numarasi (proje basina, atomik) ---------------------------------------------
export async function nextSeq(tx, pid, scope) {
  await createCounter(tx, pid, scope, 0);
  return bumpCounter(tx, pid, scope, 1);
}

export async function userName(db, id) {
  if (!id) return null;
  const u = await db.user.findUnique({ where: { id }, select: { name: true, username: true } });
  return (u?.name || '').trim() || u?.username || id;
}

/** Sayfalama: limit (1..max, varsayilan def) + opak cursor (base64url JSON [createdAt, id]). */
export function pageArgs(q, { def = 50, max = 200 } = {}) {
  let limit = def;
  if (q.limit !== undefined) {
    limit = Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > max)
      throw bad(`limit 1-${max} arasında bir tam sayı olmalıdır.`, 400, 'INVALID_PAGINATION');
  }
  let cursor = null;
  if (q.cursor) {
    try {
      cursor = JSON.parse(Buffer.from(String(q.cursor), 'base64url').toString('utf8'));
    } catch {
      cursor = null;
    }
    if (!Array.isArray(cursor) || cursor.length !== 2)
      throw bad('Sayfalama imleci (cursor) geçersiz.', 400, 'INVALID_PAGINATION');
  }
  return { limit, cursor };
}
export const encodeCursor = (date, id) =>
  Buffer.from(JSON.stringify([new Date(date).toISOString(), id])).toString('base64url');
/** createdAt DESC, id DESC keyset kosulu. */
export function keysetDesc(cursor, field = 'createdAt') {
  if (!cursor) return null;
  const d = new Date(cursor[0]);
  if (Number.isNaN(d.getTime())) throw bad('Sayfalama imleci (cursor) geçersiz.', 400, 'INVALID_PAGINATION');
  return { OR: [{ [field]: { lt: d } }, { [field]: d, id: { lt: String(cursor[1]) } }] };
}
export function keysetAsc(cursor, field = 'createdAt') {
  if (!cursor) return null;
  const d = new Date(cursor[0]);
  if (Number.isNaN(d.getTime())) throw bad('Sayfalama imleci (cursor) geçersiz.', 400, 'INVALID_PAGINATION');
  return { OR: [{ [field]: { gt: d } }, { [field]: d, id: { gt: String(cursor[1]) } }] };
}
