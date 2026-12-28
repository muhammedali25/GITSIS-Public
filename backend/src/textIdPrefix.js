// ============================================================================
//  textIdPrefix.js — text_id onegini degistirme + mevcut kayitlari tasima.
//
//  Yapi: <codePrefix>-<TIP>-<NNN>   ornek: PROJ-USR-001
//  Numara KORUNUR; yalnizca onek degisir. Boylece bir kaydin sirasi/kimligi
//  degismis olmaz.
//
//  Denetim izi: her yeniden adlandirma icin AuditLog'a RENAME kaydi yazilir,
//  `textId` alaninda "eski -> yeni" birlikte tutulur. Bu sayede eski kodlar
//  hem gecmiste aranabilir kalir hem de idGen.js'in kara listesinde durur
//  (asla yeniden uretilmezler).
//
//  Snapshot'lara DOKUNULMAZ: onlar belirli bir andaki donmus kayitlardir.
// ============================================================================
import { getModel } from './dataModel.js';
import { currentClearance } from './access.js';
import { ensureIdentifierBackfill, insertUsedIdentifiers, raiseCounter, numericSuffix } from './idGen.js';
import { lockProject } from './baselines.js';

// REQ-22/PERF-04: tasima + proje oneki TEK transaction; buyuk projelerde 5 sn'lik
// varsayilan sinira takilmasin diye acik zaman asimi.
const TX_OPTIONS = { timeout: 120000, maxWait: 10000 };
const SQL_CHUNK = 2000;
const CODE_PREFIX_MAX = 40;
const TABLE_OF = { requirement: 'Requirement', testCase: 'TestCase', glossaryTerm: 'GlossaryTerm' };
const chunks = (list, n) => {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

// Bir text_id'nin SONUNDAKI numarayi alir: "REQ-USR-007" -> "007"
// Dogrusal tarama (eski /(\d+)\s*$/ regex'i uzun rakam dizilerinde karesel).
export const tailNumber = (textId) => {
  const s = String(textId || '').trimEnd();
  let start = s.length;
  while (start > 0 && s.charCodeAt(start - 1) >= 48 && s.charCodeAt(start - 1) <= 57) start--;
  return start < s.length ? s.slice(start) : null;
};

/** Tasima planini cikarir (yazmaz). Cakisma varsa 409. */
async function planMigration(db, project, log = () => {}) {
  const [requirements, testCases, glossary] = await Promise.all([
    db.requirement.findMany({ where: { projectId: project.id }, select: { id: true, type: true, text_id: true } }),
    db.testCase.findMany({ where: { projectId: project.id }, select: { id: true, type: true, text_id: true } }),
    db.glossaryTerm.findMany({ where: { projectId: project.id }, select: { id: true, text_id: true } }),
  ]);

  const stats = { renamed: 0, skipped: 0, unresolved: 0 };
  const plan = [];

  const dataModel = await getModel(db, project.id);
  const consider = (rows, model, entityType, typeOf) => {
    for (const row of rows) {
      const prefix = dataModel.prefixFor(project.codePrefix, typeOf(row));
      if (row.text_id?.startsWith(prefix + '-')) {
        stats.skipped++; // zaten hedef semada
        continue;
      }
      const n = tailNumber(row.text_id);
      if (!n) {
        stats.unresolved++;
        log(`  ! numara cozulemedi, atlandi: ${row.text_id}`);
        continue;
      }
      plan.push({ model, entityType, id: row.id, oldTextId: row.text_id, newTextId: `${prefix}-${n}` });
    }
  };

  consider(requirements, 'requirement', 'requirement', (r) => r.type);
  consider(testCases, 'testCase', 'testcase', (r) => r.type);
  consider(glossary, 'glossaryTerm', 'glossary', () => 'glossary');

  // Hedef kod cakismasi olmamali; olursa hicbir sey yazmadan dur.
  const targets = new Set();
  for (const p of plan) {
    if (targets.has(p.newTextId)) {
      throw Object.assign(new Error(`Çakışma: ${p.newTextId} birden fazla kayda denk geliyor.`), { status: 409 });
    }
    targets.add(p.newTextId);
  }
  // Ayrica tasinmayan (zaten hedef semada) bir kaydin kodu ile de cakismamali.
  const current = new Map();
  for (const rows of [requirements, testCases, glossary]) for (const r of rows) current.set(r.text_id, r.id);
  for (const p of plan) {
    const holder = current.get(p.newTextId);
    if (holder && holder !== p.id) {
      throw Object.assign(new Error(`Çakışma: ${p.newTextId} başka bir kayıtta zaten kullanılıyor.`), { status: 409 });
    }
  }
  await assertTargetsNotRetired(db, project.id, plan);
  return { stats, plan };
}

/**
 * REQ-02: yeni kod, baska bir kayda ait OLMUS (silinmis/emekli) bir kimlik olamaz.
 * UsedIdentifier ham SQL ile (gizlilikten bagimsiz) okunur. Kayit kendi ESKI kodunu
 * (RENAME audit'indeki oldValue) geri alabilir — onek gidis-donusu ayni kayda ayni
 * kodu verir, baskasina ait bir kimlik yeniden uretilmis olmaz.
 */
async function assertTargetsNotRetired(db, projectId, plan) {
  if (plan.length === 0) return;
  await ensureIdentifierBackfill(db, projectId);
  const targets = [...new Set(plan.map((p) => p.newTextId))];
  const used = new Set();
  for (const part of chunks(targets, SQL_CHUNK)) {
    const rows = await db.$queryRawUnsafe(
      'SELECT "value" FROM "UsedIdentifier" WHERE "projectId" = $1 AND "kind" = \'text_id\' AND "value" = ANY($2::text[])',
      projectId,
      part,
    );
    for (const r of rows) used.add(r.value);
  }
  if (used.size === 0) return;
  const ownBefore = new Set();
  const retired = [...used];
  for (const part of chunks(retired, SQL_CHUNK)) {
    const rows = await db.$queryRawUnsafe(
      'SELECT "entityId", "oldValue" FROM "AuditLog" WHERE "projectId" = $1 AND "action" = \'RENAME\' ' +
        'AND "field" = \'text_id\' AND "oldValue" = ANY($2::text[])',
      projectId,
      part,
    );
    for (const r of rows) ownBefore.add(`${r.entityId}|${r.oldValue}`);
  }
  for (const p of plan) {
    if (used.has(p.newTextId) && !ownBefore.has(`${p.id}|${p.newTextId}`)) {
      throw Object.assign(
        new Error(
          `Çakışma: ${p.newTextId} daha önce başka bir kayıtta kullanılmış (silinmiş olabilir). Yeniden üretilemez.`,
        ),
        { status: 409 },
      );
    }
  }
}

/** Plani toplu (kume bazli) uygular: tablo basina parca parca tek UPDATE ... FROM unnest. */
async function applyPlan(tx, project, plan, actor) {
  const level = currentClearance();
  // ESKI kodlar UPDATE'ten ONCE kalici kayda alinmali (canli satirdan okunur).
  await ensureIdentifierBackfill(tx, project.id);
  for (const model of Object.keys(TABLE_OF)) {
    const items = plan.filter((p) => p.model === model);
    for (const part of chunks(items, SQL_CHUNK)) {
      // Ham SQL istek-kapsamli suzgeci atlar: gizlilik kosulu burada acikca eklenir
      // (GlossaryTerm etiketsizdir).
      const clearance = model === 'glossaryTerm' || level == null ? '' : ` AND t."clearanceLevel" <= ${Number(level)}`;
      await tx.$executeRawUnsafe(
        `UPDATE "${TABLE_OF[model]}" AS t SET "text_id" = v.new_id, "updatedAt" = now() ` +
          `FROM unnest($1::text[], $2::text[]) AS v(id, new_id) ` +
          `WHERE t."id" = v.id AND t."projectId" = $3${clearance}`,
        part.map((p) => p.id),
        part.map((p) => p.newTextId),
        project.id,
      );
    }
  }
  // Yeni kimlikler kalici "kullanildi" kaydina (UsedIdentifier) yazilir ve ilgili
  // onek sayaclari ileri alinir; eski kodlar yukarida kayda alindi (kara liste).
  await insertUsedIdentifiers(
    tx,
    project.id,
    'text_id',
    plan.map((p) => p.newTextId),
  );
  const maxByScope = new Map();
  for (const p of plan) {
    const n = numericSuffix(p.newTextId);
    const cut = p.newTextId.lastIndexOf('-');
    if (n === null || cut <= 0) continue;
    const scope = p.newTextId.slice(0, cut);
    maxByScope.set(scope, Math.max(maxByScope.get(scope) || 0, n));
  }
  for (const [scope, n] of maxByScope) await raiseCounter(tx, project.id, scope, n);
  for (const part of chunks(plan, SQL_CHUNK)) {
    await tx.auditLog.createMany({
      data: part.map((p) => ({
        projectId: project.id,
        action: 'RENAME',
        entityType: p.entityType,
        entityId: p.id,
        // Eski kod kara listede kalsin diye ikisi birlikte yazilir.
        textId: `${p.oldTextId} -> ${p.newTextId}`,
        field: 'text_id',
        oldValue: p.oldTextId,
        newValue: p.newTextId,
        message: `Kod öneki güncellendi: ${p.oldTextId} -> ${p.newTextId}.`,
        actor,
      })),
    });
  }
}

/**
 * Tek bir projenin kayitlarini verilen onege tasir (tek transaction).
 * @param {object} prisma
 * @param {{id: string, name?: string, codePrefix: string}} project
 * @param {{dryRun?: boolean, log?: Function}} opts
 * @returns {Promise<{renamed:number, skipped:number, unresolved:number, plan:Array}>}
 */
export async function migrateProjectPrefix(prisma, project, { dryRun = false, log = () => {}, actor = null } = {}) {
  const run = async (db) => {
    if (!dryRun) await lockProject(db, project.id);
    const { stats, plan } = await planMigration(db, project, log);
    if (dryRun || plan.length === 0) return { ...stats, plan };
    await applyPlan(db, project, plan, actor);
    return { ...stats, renamed: plan.length, plan };
  };
  return dryRun ? run(prisma) : prisma.$transaction(run, TX_OPTIONS);
}

/**
 * Projenin onegini gunceller; istege bagli olarak mevcut kayitlari da tasir.
 * Onek guncellemesi ve tasima AYNI transaction'dadir: tasima basarisiz olursa
 * (cakisma, zaman asimi) onek de degismez.
 * @returns {Promise<{project: object, renamed: number, skipped: number}>}
 */
export async function setProjectCodePrefix(
  prisma,
  projectId,
  codePrefix,
  { migrateExisting = false, actor = null, authorizeMigration } = {},
) {
  const clean = String(codePrefix ?? '').trim();
  if (!clean) throw Object.assign(new Error('Kod öneki boş olamaz.'), { status: 400 });
  if (clean.length > CODE_PREFIX_MAX) {
    throw Object.assign(new Error(`Kod öneki en fazla ${CODE_PREFIX_MAX} karakter olabilir.`), { status: 400 });
  }
  // Kod uretiminde bosluk/karisik karakter istemiyoruz.
  if (!/^[A-Za-z0-9ĞÜŞİÖÇğüşıöç._-]+$/.test(clean)) {
    throw Object.assign(new Error('Kod öneki yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.'), {
      status: 400,
    });
  }

  return prisma.$transaction(async (tx) => {
    await lockProject(tx, projectId);
    if (migrateExisting) await authorizeMigration?.(tx);
    const project = await tx.project.update({ where: { id: projectId }, data: { codePrefix: clean } });
    if (!migrateExisting) return { project, renamed: 0, skipped: 0 };
    const { stats, plan } = await planMigration(tx, project);
    if (plan.length) await applyPlan(tx, project, plan, actor);
    return { project, renamed: plan.length, skipped: stats.skipped };
  }, TX_OPTIONS);
}
