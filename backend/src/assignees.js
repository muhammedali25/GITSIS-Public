// ============================================================================
//  assignees.js  —  COKLU sorumlu personel atamasi (is atama).
//
//  DIKKAT: Sozlukteki "Assigned To" izlenebilirlik BAGI (terim <-> gereksinim)
//  ile ilgisi YOKTUR; burasi isin KIMDE oldugunu tutar.
//
//  Veri modeli
//  -----------
//  Tek dogruluk kaynagi RequirementAssignee / TestCaseAssignee ara
//  tablolaridir (bkz. prisma/schema.prisma). Sira ONEMLIDIR: atamalar
//  kullanicinin verdigi sirayla `order` alaninda saklanir, UI de bu sirayla
//  gosterir.
//
//  Requirement.assigneeId / TestCase.assigneeId kolonlari KORUNUR ve daima
//  listenin ILK elemanina esitlenir. Boylece:
//    - eski istemciler / raporlar / disa aktarimlar tek atamayi okumaya
//      devam eder,
//    - `@@index([projectId, assigneeId])` uzerinden kurulu sorgular calisir,
//    - bu surumden once girilmis atamalar veri kaybi olmadan tasinir
//      (bkz. backfillAssignees).
//
//  Istek govdesi iki sekli de kabul eder:
//    { assigneeIds: ['p1','p2'] }  -> coklu atama (yeni istemciler)
//    { assigneeId: 'p1' }          -> tek atama (eski istemciler)
//  Ikisi de gonderilmezse mevcut atama KORUNUR; bos gonderilirse
//  ([] / null / '') tum atamalar kaldirilir.
//
//  Atanan kişiye bildirim atamayla aynı transaction'da yazılır (notifyAssigned).
//
//  Maddeyi değiştiremeyen kişi (ör. Okuyucu) yeni atanamaz. Denetim yazma işlevlerindedir
//  (assertAssignable): tekil, toplu ve devir yollarının hepsi oradan geçer. Listede zaten olan kişi
//  sorulmaz, böylece eski ataması maddenin düzenlenmesini engellemez.
// ============================================================================
import { getScopeValue } from './access.js';
import { componentKeyOf } from './dataModel.js';
import { batchWindowMs, notify } from './notifications.js';
import { permits, permitsExecuteTest } from './permissions.js';
import { activeRoleMap, effectiveRoleKey, projectRolePermissions } from './projectRoles.js';
import { loadItemsBulk, memberCanSee, projectMembers } from './reviewCommon.js';

const bad = (msg, status = 400, code) => Object.assign(new Error(msg), { status, ...(code ? { code } : {}) });

// Ara tablo adlari tek yerden: gereksinim ve test icin ayni mantik, farkli
// tablo/kolon adlari. `entity` = 'requirement' | 'testcase'.
const CONFIG = {
  requirement: {
    delegate: 'requirementAssignee',
    fk: 'requirementId',
    label: 'Gereksinim',
    auditEntityType: 'requirement',
  },
  testcase: {
    delegate: 'testCaseAssignee',
    fk: 'testCaseId',
    label: 'Test senaryosu',
    auditEntityType: 'testcase',
  },
};

const cfgOf = (entity) => {
  const c = CONFIG[entity];
  if (!c) throw new Error(`assignees: bilinmeyen varlik turu "${entity}"`);
  return c;
};

/**
 * Istek govdesinden atanacak personel id listesini cozer ve DOGRULAR.
 *
 * @returns {Promise<string[]|undefined>} `undefined` = alan gonderilmedi
 *   (mevcut atama korunur), `[]` = tum atamalari kaldir.
 */
export async function resolveAssigneeIds(prisma, pid, body) {
  const b = body || {};
  const hasMulti = b.assigneeIds !== undefined;
  const hasSingle = b.assigneeId !== undefined;
  if (!hasMulti && !hasSingle) return undefined;

  // Coklu alan gonderildiyse o kazanir; tek alan yalnizca eski istemciler icin.
  const raw = hasMulti ? b.assigneeIds : b.assigneeId;
  if (raw === null || raw === '' || raw === undefined) return [];

  const list = Array.isArray(raw) ? raw : [raw];
  // Tekrarlari at, sirayi koru (ilk gorulen kazanir).
  const ids = [...new Set(list.map((v) => String(v ?? '').trim()).filter(Boolean))];
  if (ids.length === 0) return [];

  // Proje sinirini asma korumasi: atama YALNIZCA ayni projenin UYELERINE
  // yapilabilir. Issue #97/A: Personnel kaldirildi — uyelik ProjectMember
  // uzerinden dogrulanir (tek sorgu, N+1 yok).
  const members = await prisma.projectMember.findMany({
    where: { projectId: pid, userId: { in: ids } },
    select: { userId: true },
  });
  if (members.length !== ids.length) {
    throw bad('Bu projenin üyesi olmayan bir kullanıcıya atama yapılamaz.');
  }
  return ids;
}

// Kullanıcı kararı K2: madde yalnız okuyabilen kişiye (Okuyucu) atanamaz. Değiştiren, test koşan,
// gözden geçiren ya da onaylayan kişinin o maddede yapacağı bir iş vardır.
const canTake = (permissions, component) =>
  permits(permissions, 'write', component) ||
  permits(permissions, 'approve', component) ||
  permits(permissions, 'review') ||
  (component.startsWith('test-') && permitsExecuteTest(permissions, component));

/** Bu izinlerle atanabilecek madde türleri (bileşen anahtarları). Kişi seçici bu listeye göre süzer. */
export const assignableComponents = (permissions) =>
  ['req-system', 'test-system'].filter((component) => canTake(permissions, component));

/**
 * Yeni atanan her kişinin projedeki rolü, maddede okumaktan fazlasına izin vermeli.
 * @param {Map<string,string[]>} added rowId -> yeni atanan kullanıcı id'leri
 */
async function assertAssignable(tx, entity, added) {
  const wanted = [...added].filter(([, people]) => people.length > 0);
  if (wanted.length === 0) return;
  const rows = await tx[entity === 'requirement' ? 'requirement' : 'testCase'].findMany({
    where: { id: { in: wanted.map(([rowId]) => rowId) } },
    select: { id: true, type: true, projectId: true },
  });
  const [members, roleByKey] = await Promise.all([
    tx.projectMember.findMany({
      where: { projectId: rows[0]?.projectId, userId: { in: [...new Set(wanted.flatMap(([, people]) => people))] } },
      select: { userId: true, roleKey: true, user: { select: { name: true, roleKey: true } } },
    }),
    activeRoleMap(tx),
  ]);
  const componentOf = new Map(rows.map((row) => [row.id, componentKeyOf(entity, row.type)]));
  const refused = members.filter((m) => {
    const permissions = projectRolePermissions(roleByKey, effectiveRoleKey(m, m.user));
    return wanted.some(([rowId, people]) => people.includes(m.userId) && !canTake(permissions, componentOf.get(rowId)));
  });
  if (refused.length === 0) return;
  const names = refused.map((m) => (m.user.name || '').trim() || 'Seçilen kişi').join(', ');
  throw bad(
    `${names} bu maddeye atanamaz. Projedeki rolü bu maddeyi yalnız okumaya izin veriyor.`,
    400,
    'ASSIGNEE_CANNOT_EDIT',
  );
}

/**
 * Bir kaydin atama listesini istenen hale getirir (ara tablo + legacy
 * assigneeId kolonu). Cagiran bir transaction (tx) gecebilir.
 *
 * @param {string} entity 'requirement' | 'testcase'
 * @param {string} rowId
 * @param {string[]} ids  sirali personel id listesi ([] = atamayi kaldir)
 * @returns {Promise<object>} guncel kayit (assigneeId yenilenmis haliyle)
 */
export async function setAssignees(tx, entity, rowId, ids) {
  const cfg = cfgOf(entity);
  const before = ids.length > 0 ? await getAssigneeIds(tx, entity, rowId) : [];
  const added = new Map([[rowId, ids.filter((id) => !before.includes(id))]]);
  await assertAssignable(tx, entity, added);
  await tx[cfg.delegate].deleteMany({ where: { [cfg.fk]: rowId } });
  if (ids.length > 0) {
    await tx[cfg.delegate].createMany({
      data: ids.map((userId, order) => ({ [cfg.fk]: rowId, userId, order })),
      skipDuplicates: true,
    });
  }
  // Legacy tek-atama kolonu daima listenin ILK elemanini yansitir.
  const delegate = entity === 'requirement' ? 'requirement' : 'testCase';
  const row = await tx[delegate].update({ where: { id: rowId }, data: { assigneeId: ids[0] ?? null } });
  await notifyAssigned(tx, row.projectId, entity, added);
  return row;
}

// Bildirimde tutulan madde kimliği sayısı. Yalnız aynı maddeyi iki kez saymamak için okunur.
const REMEMBERED_ITEMS = 200;

/**
 * Yeni atanan kişilere bildirim. Kendine atayan kişiye gitmez. Aynı kişinin yaptığı atamalar okunana
 * kadar (kısa sürede) tek satırda toplanır ve aynı madde yeniden sayılmaz. Alıcının göremediği madde
 * sayıya ve ada girmez, onun yerine içeriksiz tek satır yazılır.
 * @param {Map<string,string[]>} added rowId -> yeni atanan kullanıcı id'leri
 */
async function notifyAssigned(tx, projectId, entityType, added) {
  const actorId = getScopeValue('readerId') ?? null;
  const byPerson = new Map();
  for (const [entityId, people] of added)
    for (const userId of people) {
      if (userId === actorId) continue;
      if (!byPerson.has(userId)) byPerson.set(userId, []);
      byPerson.get(userId).push(`${entityType}:${entityId}`);
    }
  if (byPerson.size === 0) return;
  const keys = new Set([...byPerson.values()].flat());
  const items = await loadItemsBulk(
    tx,
    projectId,
    [...keys].map((key) => ({ entityType, entityId: key.slice(entityType.length + 1) })),
  );
  const members = await projectMembers(tx, projectId, [...byPerson.keys()]);
  const actor = actorId ? await tx.user.findUnique({ where: { id: actorId }, select: { name: true } }) : null;
  const groupKey = `item-assigned:${projectId}:${actorId ?? 'system'}`;
  const send = (userId, item, title, body, target) =>
    notify(tx, {
      projectId,
      type: 'item_assigned',
      recipients: [userId],
      actorId,
      actorName: actor?.name ?? null,
      item,
      title,
      body,
      mailLine: title,
      groupKey,
      target: { projectId, ...target },
    });
  for (const [userId, list] of byPerson) {
    const member = members.get(userId);
    if (!member) continue;
    const known = list.filter((key) => items.has(key));
    const seen = known.filter((key) => memberCanSee(member, items.get(key)));
    const recent = { userId, readAt: null, updatedAt: { gte: new Date(Date.now() - batchWindowMs()) } };
    if (seen.length < known.length) {
      const told = await tx.notification.count({
        where: { ...recent, groupKey: `redacted:item_assigned:${projectId}` },
      });
      // Adsız satır için başlık ve hedefi notify() kendisi kısıtlar.
      if (!told) await send(userId, items.get(known.find((key) => !seen.includes(key))), 'Size madde atandı', '', {});
    }
    const open = await tx.notification.findFirst({
      where: { ...recent, groupKey },
      select: { target: true, clearanceLevel: true },
    });
    const old = open?.target?.items ?? [];
    const fresh = seen.filter((key) => !old.includes(key));
    if (fresh.length === 0) continue;
    const count = (open?.target?.params?.count ?? 0) + fresh.length;
    const first = items.get(fresh[0]);
    const clearanceLevel = Math.max(
      open?.clearanceLevel ?? 1,
      ...fresh.map((key) => items.get(key).clearanceLevel ?? 1),
    );
    const one = count === 1;
    await send(
      userId,
      { ...first, clearanceLevel },
      one ? `${first.code} size atandı` : `Size ${count} madde atandı`,
      one ? first.title : '',
      {
        ...(one ? { page: 'item', entityType, entityId: first.entityId } : { page: 'review' }),
        notice: 'assigned',
        params: one ? { count, code: first.code } : { count },
        items: [...old, ...fresh].slice(-REMEMBERED_ITEMS),
      },
    );
  }
}

/** Bir kaydin atanan personel id'leri, atama SIRASIYLA. */
export async function getAssigneeIds(prisma, entity, rowId) {
  const cfg = cfgOf(entity);
  const rows = await prisma[cfg.delegate].findMany({
    where: { [cfg.fk]: rowId },
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

/**
 * Cok sayida kayit icin atama listelerini TEK sorguda cikarir (N+1 yok).
 * @returns {Promise<Map<string, string[]>>} rowId -> sirali personel id'leri
 */
export async function getAssigneeIdsMap(prisma, entity, rowIds) {
  const cfg = cfgOf(entity);
  const map = new Map(rowIds.map((id) => [id, []]));
  if (rowIds.length === 0) return map;
  const rows = await prisma[cfg.delegate].findMany({
    where: { [cfg.fk]: { in: rowIds } },
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    select: { [cfg.fk]: true, userId: true },
  });
  for (const r of rows) {
    const bucket = map.get(r[cfg.fk]);
    if (bucket) bucket.push(r.userId);
  }
  return map;
}

/**
 * API yanitina `assigneeIds` ekler. `assigneeId` yanittan KALDIRILMAZ —
 * eski istemciler icin listenin ILK elemani olarak yeniden turetilir
 * (kolonun kendisi degil ara tablo dogruluk kaynagidir).
 */
export function withAssigneeIds(row, ids) {
  if (!row) return row;
  const list = ids || [];
  return { ...row, assigneeIds: list, assigneeId: list[0] ?? null };
}

/** Bir listenin tamamini tek sorguda zenginlestirir. */
export async function withAssigneeIdsAll(prisma, entity, rows) {
  const map = await getAssigneeIdsMap(
    prisma,
    entity,
    rows.map((r) => r.id),
  );
  return rows.map((r) => withAssigneeIds(r, map.get(r.id)));
}

/** Audit mesajlari icin okunabilir adlar; silinmis kullanici listeye girmez. */
async function labelsOf(prisma, ids) {
  if (!ids || ids.length === 0) return [];
  const people = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  const byId = new Map(people.map((p) => [p.id, (p.name || '').trim() || p.id]));
  return ids.map((id) => byId.get(id) || 'silinmiş kullanıcı');
}

/**
 * Atama DEGISTIYSE ayri bir ASSIGN audit kaydi yazar (guncelleme kaydindan
 * bagimsiz): "kim neyi kime verdi" sorusu tek bir action ile filtrelenebilsin.
 * Sira degisimi de degisiklik sayilir (gosterim sirasi anlamlidir).
 */
export async function auditAssignment(prisma, audit, pid, { entity, row, before, after, actor }) {
  const cfg = cfgOf(entity);
  const b = before || [];
  const a = after || [];
  if (b.length === a.length && b.every((id, i) => id === a[i])) return;

  const [fromNames, toNames] = await Promise.all([labelsOf(prisma, b), labelsOf(prisma, a)]);
  const fromText = fromNames.join(', ');
  const toText = toNames.join(', ');
  let message;
  if (b.length === 0) message = `${cfg.label} atandı: "${row.title}" -> ${toText}.`;
  else if (a.length === 0) message = `${cfg.label} ataması kaldırıldı: "${row.title}" (önceki: ${fromText}).`;
  else message = `${cfg.label} ataması değişti: "${row.title}": ${fromText} -> ${toText}.`;

  await audit(pid, {
    action: 'ASSIGN',
    entityType: cfg.auditEntityType,
    entityId: row.id,
    textId: row.text_id,
    actor,
    message,
  });
}

/**
 * Tek seferlik gecis: bu surumden ONCE girilmis tek atamalari (assigneeId)
 * ara tabloya tasir. Idempotenttir — zaten satiri olan kayitlara dokunmaz,
 * her acilista guvenle calistirilabilir.
 * @returns {Promise<{requirements:number, testCases:number}>} eklenen satirlar
 */
export async function backfillAssignees(prisma) {
  const counts = { requirements: 0, testCases: 0 };
  for (const [entity, delegate] of [
    ['requirement', 'requirement'],
    ['testcase', 'testCase'],
  ]) {
    const cfg = cfgOf(entity);
    const rows = await prisma[delegate].findMany({
      where: { assigneeId: { not: null }, assignees: { none: {} } },
      select: { id: true, assigneeId: true },
    });
    if (rows.length === 0) continue;
    const res = await prisma[cfg.delegate].createMany({
      data: rows.map((r) => ({ [cfg.fk]: r.id, userId: r.assigneeId, order: 0 })),
      skipDuplicates: true,
    });
    counts[entity === 'requirement' ? 'requirements' : 'testCases'] = res.count;
  }
  return counts;
}

/**
 * Personel silindikten SONRA legacy `assigneeId` kolonunu tazeler.
 *
 * Ara tablo satiri Cascade ile silinir, ama kolonun FK'si SetNull oldugu icin
 * coklu atamada SIRADAKI kisi otomatik yerine gecmez (kolon null'a duser).
 * Burada kolon yeniden listenin ILK elemanina esitlenir. Atamasi kalmayan
 * kayitlara DOKUNULMAZ (onlari SetNull zaten null yapmistir).
 */
export async function resyncLegacyAssignee(prisma, projectId) {
  await prisma.$executeRaw`
    UPDATE "Requirement" r
       SET "assigneeId" = sub."userId"
      FROM (
        SELECT DISTINCT ON ("requirementId") "requirementId", "userId"
          FROM "RequirementAssignee"
         ORDER BY "requirementId", "order" ASC, "createdAt" ASC
      ) sub
     WHERE r.id = sub."requirementId"
       AND r."projectId" = ${projectId}::text
       AND r."assigneeId" IS DISTINCT FROM sub."userId";
  `;
  await prisma.$executeRaw`
    UPDATE "TestCase" t
       SET "assigneeId" = sub."userId"
      FROM (
        SELECT DISTINCT ON ("testCaseId") "testCaseId", "userId"
          FROM "TestCaseAssignee"
         ORDER BY "testCaseId", "order" ASC, "createdAt" ASC
      ) sub
     WHERE t.id = sub."testCaseId"
       AND t."projectId" = ${projectId}::text
       AND t."assigneeId" IS DISTINCT FROM sub."userId";
  `;
}

// ===========================================================================
//  TOPLU ATAMA (Issue #120)
//  Listeden coklu secimle secilen kayitlara tek istekte atama yapilir.
//  Kayit basina ayri PUT atilmaz: asagidaki yardimcilar TUM secim icin sabit
//  sayida sorgu calistirir (bkz. setAssigneesBulk / auditAssignmentsBulk).
// ===========================================================================

/** Toplu atamanin mevcut atamalara ne yapacagi. */
export const ASSIGN_MODES = ['add', 'replace', 'remove'];

/**
 * Bir kaydin YENI atama listesini hesaplar (saf fonksiyon).
 *
 *   add     -> secilenler mevcutlarin SONUNA eklenir (zaten varsa yinelenmez;
 *              boylece birincil sorumlu — listenin ilki — korunur)
 *   replace -> mevcutlar silinir, yalnizca secilenler kalir (sira aynen)
 *   remove  -> secilenler listeden cikarilir, kalanlarin sirasi korunur
 *
 * @param {string[]} current mevcut atamalar (sirali)
 * @param {string[]} ids     islem uygulanacak kullanici id'leri (sirali)
 * @param {'add'|'replace'|'remove'} mode
 * @returns {string[]} yeni atama listesi
 */
export function applyAssignMode(current, ids, mode) {
  const cur = current || [];
  const sel = ids || [];
  if (mode === 'replace') return [...new Set(sel)];
  if (mode === 'remove') {
    const drop = new Set(sel);
    return cur.filter((id) => !drop.has(id));
  }
  // 'add': mevcut sira korunur, yeni olanlar sona eklenir.
  const have = new Set(cur);
  return [...cur, ...sel.filter((id) => !have.has(id))];
}

/** Iki atama listesi (sira dahil) ayni mi? Sira degisimi de degisikliktir. */
export function sameAssignees(a, b) {
  const x = a || [];
  const y = b || [];
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

/**
 * Cok sayida kaydin atamasini SABIT sayida sorguyla yazar (N+1 yok):
 *   1 deleteMany + 1 createMany + birincil sorumlu basina 1 updateMany.
 * Legacy `assigneeId` kolonu yine listenin ILK elemanina esitlenir.
 *
 * @param {object} tx    prisma veya transaction istemcisi
 * @param {string} entity 'requirement' | 'testcase'
 * @param {Map<string,string[]>} plan rowId -> yeni sirali id listesi
 */
export async function setAssigneesBulk(tx, entity, plan) {
  const cfg = cfgOf(entity);
  const rowIds = [...plan.keys()];
  if (rowIds.length === 0) return;

  const before = await getAssigneeIdsMap(tx, entity, rowIds);
  const added = new Map([...plan].map(([rowId, ids]) => [rowId, ids.filter((id) => !before.get(rowId).includes(id))]));
  await assertAssignable(tx, entity, added);
  await tx[cfg.delegate].deleteMany({ where: { [cfg.fk]: { in: rowIds } } });

  const pairs = [];
  // Birincil sorumluya (liste ilk elemani) gore grupla: ayni degeri alan tum
  // satirlar TEK updateMany ile yazilir (cogu toplu islemde bu 1-2 sorgudur).
  const byPrimary = new Map();
  for (const [rowId, ids] of plan) {
    ids.forEach((userId, order) => pairs.push({ [cfg.fk]: rowId, userId, order }));
    const primary = ids[0] ?? null;
    if (!byPrimary.has(primary)) byPrimary.set(primary, []);
    byPrimary.get(primary).push(rowId);
  }
  if (pairs.length > 0) await tx[cfg.delegate].createMany({ data: pairs, skipDuplicates: true });

  const delegate = entity === 'requirement' ? 'requirement' : 'testCase';
  for (const [primary, ids] of byPrimary) {
    await tx[delegate].updateMany({ where: { id: { in: ids } }, data: { assigneeId: primary } });
  }

  // Bütün kayıtlar aynı projededir (toplu atama tek proje içinde çalışır).
  const { projectId } = await tx[delegate].findUniqueOrThrow({
    where: { id: rowIds[0] },
    select: { projectId: true },
  });
  await notifyAssigned(tx, projectId, entity, added);
}

/**
 * Toplu atama icin ASSIGN denetim kayitlarini TEK createMany ile yazar.
 * Adlar tek sorguda cozulur (tek tek auditAssignment cagirmak kayit basina
 * iki sorgu demek olurdu).
 *
 * @param {Array<{row, before, after}>} changes yalnizca DEGISEN kayitlar
 */
export async function auditAssignmentsBulk(prisma, pid, entity, changes, actor) {
  if (!changes || changes.length === 0) return;
  const cfg = cfgOf(entity);
  const everyId = [...new Set(changes.flatMap((c) => [...(c.before || []), ...(c.after || [])]))];
  const names = new Map();
  if (everyId.length > 0) {
    const people = await prisma.user.findMany({
      where: { id: { in: everyId } },
      select: { id: true, name: true },
    });
    for (const p of people) names.set(p.id, (p.name || '').trim() || p.id);
  }
  const label = (ids) => (ids || []).map((id) => names.get(id) || 'silinmiş kullanıcı').join(', ');

  await prisma.auditLog.createMany({
    data: changes.map(({ row, before, after }) => {
      const fromText = label(before);
      const toText = label(after);
      let message;
      if ((before || []).length === 0) message = `Toplu atama: "${row.title}" -> ${toText}.`;
      else if ((after || []).length === 0) message = `Toplu atama kaldırıldı: "${row.title}" (önceki: ${fromText}).`;
      else message = `Toplu atama değişti: "${row.title}": ${fromText} -> ${toText}.`;
      return {
        projectId: pid,
        action: 'ASSIGN',
        entityType: cfg.auditEntityType,
        entityId: row.id,
        textId: row.text_id,
        actor,
        message,
      };
    }),
  });
}
