// ============================================================================
//  db-migrate.mjs — OPS-01: surumlu sema gocu (prisma migrate deploy) + uyum.
//
//  Tek giris noktasi (Docker `migrate` servisi, uretim guncellemesi, yerel):
//    node scripts/db-migrate.mjs [--push-first] [--status] [--skip-ldap]
//    node scripts/db-migrate.mjs --reconcile-legacy-data --backup-confirmed
//
//  Durumu otomatik algilar:
//    empty   : hic tablo yok                      -> migrate deploy
//    managed : _prisma_migrations kayitli          -> migrate deploy
//    legacy  : tablolar var, _prisma_migrations yok -> (`db push` ile olusmus DB)
//              sema == guncel schema.prisma ise (ya da --push-first ile esitlendikten sonra)
//              belge onayi ve urun agaci verisini doldurur, sonra prisma/migrations altindaki
//              gocleri `migrate resolve --applied` ile isaretler (aksi halde sonraki `migrate deploy`
//              idempotent olmayan gocleri yeniden calistirip hata verirdi); degilse DURUR (veri kaybi riski). --push-first: once yedek aldiginizi
//              varsayarak, VERI KAYBETTIRMEYEN `prisma db push` ile esitler (kayip
//              gerektiriyorsa prisma reddeder; --accept-data-loss ASLA gecilmez).
//  Sonra: prisma/ldap-abac.sql (idempotent, SystemMigration defteri korunur).
//  Sonra: scripts/migrate-project-roles.mjs (Faz 0 veri gocu: uyelik rolu +
//         her projede proje lideri; idempotent, defter 'project-roles-v1').
//  Sonra: scripts/migrate-documents.mjs (Faz 1 veri gocu: belge tipleri +
//         mevcut modullerden varsayilan belgeler; idempotent, defter 'documents-v1').
//  Sonra: scripts/migrate-comment-threads.mjs (Faz 2 veri gocu: eski duz yorumlar
//         -> zincirli yorumlar; idempotent, defter 'comment-threads-v1').
//  Sonra: scripts/migrate-data-model.mjs (1b veri gocu: her projeye yerlesik madde/bag
//         tipleri + kurallar + profil ekleri, ayristirma kapali; idempotent, defter 'data-model-v1').
// ============================================================================
import { spawnSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../src/env.js'; // backend/.env (yalniz NODE_ENV!=production; uretimde degiskenler ortamdan gelir) — pinUtcSession'dan ONCE
import { PrismaClient } from '@prisma/client';
import { pinUtcSession } from '../src/dbSession.js';
import {
  adoptionPrefix,
  cmsChecksSql,
  cmsMigration,
  legacyAdoptionSql,
  legacyDataMigrations,
  legacyReconciliationSql,
  previousAdoptionBackfillsSql,
  previousAdoptionPrefix,
} from './legacy-adoption.mjs';

pinUtcSession(); // DB sessions in UTC (src/dbSession.js)

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = path.join(root, 'prisma', 'migrations');
const schema = 'prisma/schema.prisma';
const args = new Set(process.argv.slice(2));
const prismaBin = createRequire(import.meta.url).resolve('prisma/build/index.js');

function runNode(cmdArgs, { allow = [0], quiet = false, input } = {}) {
  const r = spawnSync(process.execPath, cmdArgs, {
    cwd: root,
    env: process.env,
    input,
    stdio: [input === undefined ? 'inherit' : 'pipe', quiet ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit'],
  });
  if (r.error) throw r.error;
  if (!allow.includes(r.status)) {
    const [script, ...args] = cmdArgs;
    throw new Error(`${path.basename(script)} ${args.slice(0, 2).join(' ')} -> cikis kodu ${r.status}`);
  }
  return r.status;
}
const prismaCli = (a, o) => runNode([prismaBin, ...a], o);

/** prisma/migrations altindaki goc klasorleri (ada gore sirali; ilki baseline). */
export function migrationNames(dir = migrationsDir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

async function detect(prisma) {
  const tables = await prisma.$queryRaw`
    SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()`;
  const names = new Set(tables.map((table) => table.table_name));
  const migrations = names.has('_prisma_migrations')
    ? await prisma.$queryRaw`
        SELECT migration_name, started_at, finished_at, rolled_back_at, applied_steps_count FROM "_prisma_migrations"`
    : [];
  const adoption = names.has('SystemMigration')
    ? await prisma.systemMigration.findFirst({
        where: { OR: [{ key: { startsWith: adoptionPrefix } }, { key: { startsWith: previousAdoptionPrefix } }] },
      })
    : null;
  const appTables = names.size - Number(names.has('_prisma_migrations'));
  let state = migrations.length ? 'managed' : 'empty';
  if (adoption || (state === 'empty' && appTables)) state = 'legacy';
  return { state, migrations, adoption, appTables, hasCmsTable: names.has('CmsNumberRequest') };
}

async function checkLock(tx) {
  // Interactive transactions are tied to one PostgreSQL session. This throws if it was killed or expired.
  await tx.$queryRaw`SELECT 1 AS alive`;
}

async function checkedPrismaCli(tx, command, options) {
  await checkLock(tx);
  const code = prismaCli(command, options);
  await checkLock(tx);
  return code;
}

function legacySchemaDrift(tx) {
  return checkedPrismaCli(
    tx,
    ['migrate', 'diff', '--from-url', process.env.DATABASE_URL, '--to-schema-datamodel', schema, '--exit-code'],
    { allow: [0, 2], quiet: true },
  );
}

async function matchLegacySchema(tx) {
  const drift = await legacySchemaDrift(tx);
  if (drift === 0) return;
  if (!args.has('--push-first')) {
    throw new Error(
      'Veritabani semasi baseline ile ayni degil (eski surum). ONCE YEDEK ALIN (scripts/backup.sh), ' +
        'sonra `node scripts/db-migrate.mjs --push-first` calistirin (veri kaybettirecek degisiklikte prisma reddeder).',
    );
  }
  console.log('[db-migrate] --push-first: prisma db push (--accept-data-loss YOK)');
  await checkedPrismaCli(tx, ['db', 'push', '--skip-generate']);
}

async function withAdoptionLock(work) {
  // The lock session must not hold table locks while the Prisma CLI updates the schema and catalog.
  const lockClient = new PrismaClient();
  try {
    await lockClient.$transaction(
      async (tx) => {
        // The CLI uses a separate session. Its work is not activity on the transaction holding the lock.
        await tx.$executeRaw`SET LOCAL idle_in_transaction_session_timeout = 0`;
        const [lock] = await tx.$queryRaw`
          SELECT pg_try_advisory_xact_lock(hashtext(current_schema()), hashtext('legacy-db-adoption')) AS held`;
        if (!lock.held) throw new Error('Baska bir eski veritabani benimsemesi calisiyor. Bitince yeniden deneyin.');
        await work(tx);
      },
      { timeout: 30 * 60_000 },
    );
  } finally {
    await lockClient.$disconnect();
  }
}

function executeBackfill(tx, input) {
  return checkedPrismaCli(tx, ['db', 'execute', '--stdin', '--schema', schema], { input });
}

async function finishAdoption(tx, pending, key) {
  for (const name of pending) {
    await checkedPrismaCli(tx, ['migrate', 'resolve', '--applied', name]);
  }
  // Deletion must commit on the session that still holds the advisory lock.
  await tx.systemMigration.delete({ where: { key } });
}

async function adoptLegacy(prisma) {
  await withAdoptionLock(async (tx) => {
    // Another invocation may have finished since the first detection.
    const { state, migrations, adoption } = await detect(prisma);
    if (state !== 'legacy') return;

    if (!adoption) {
      console.log('[db-migrate] `db push` ile olusmus veritabani: baseline benimseniyor.');
      await matchLegacySchema(tx);
      const lastMigration = migrationNames().at(-1);
      await executeBackfill(tx, legacyAdoptionSql(migrationsDir, lastMigration));
      for (const name of migrationNames()) {
        prismaCli(['migrate', 'resolve', '--applied', name]);
        await checkLock(tx);
      }
      await tx.systemMigration.delete({ where: { key: adoptionPrefix + lastMigration } });
      return;
    }

    const previous = adoption.key.startsWith(previousAdoptionPrefix);
    const prefix = previous ? previousAdoptionPrefix : adoptionPrefix;
    const lastMigration = adoption.key.slice(prefix.length);
    const names = migrationNames();
    const boundary = names.indexOf(lastMigration);
    if (boundary === -1) throw new Error('Yarim kalan benimsemenin goc dizini eksik: ' + lastMigration);
    if (previous) await executeBackfill(tx, previousAdoptionBackfillsSql(migrationsDir));
    const checks = cmsChecksSql(migrationsDir, lastMigration);
    if (checks) await executeBackfill(tx, checks);
    const applied = new Set(
      migrations.filter((row) => row.finished_at && !row.rolled_back_at).map((row) => row.migration_name),
    );
    const pending = names.slice(0, boundary + 1).filter((name) => !applied.has(name));
    await finishAdoption(tx, pending, adoption.key);
  });
}

async function reconcileLegacyData() {
  console.warn(
    '[db-migrate] ONCE YEDEK ALIN ve uygulamanin veritabanina yazmasini durdurun. ' +
      'Yedegi dogruladiktan sonra --reconcile-legacy-data --backup-confirmed ile calistirin.',
  );
  if (!args.has('--backup-confirmed') || args.size !== 2) {
    throw new Error('Veri onarimi icin --reconcile-legacy-data ve --backup-confirmed birlikte gerekli.');
  }

  const prisma = new PrismaClient();
  try {
    await withAdoptionLock(async (tx) => {
      const { state, migrations, hasCmsTable } = await detect(prisma);
      const names = migrationNames();
      const applied = new Set(
        migrations.filter((row) => row.finished_at && !row.rolled_back_at).map((row) => row.migration_name),
      );
      const prefix = names.slice(0, migrations.length);
      if (
        state !== 'managed' ||
        migrations.length > names.length ||
        applied.size !== migrations.length ||
        !prefix.every((name) => applied.has(name))
      ) {
        throw new Error('Veri onarimi icin goc gecmisi bilinen, basarili ve kesintisiz bir baslangic dizisi olmali.');
      }

      const pending = names.slice(prefix.length);
      if (pending.length) {
        if (migrations.some((row) => row.applied_steps_count !== 0)) {
          throw new Error('Yarim benimseme onarimi yalniz elle uygulanmis isaretlenen goc kayitlarini kabul eder.');
        }
        if ((await legacySchemaDrift(tx)) !== 0) {
          throw new Error('Yarim benimseme onarimi icin veritabani semasi guncel semayla ayni olmali.');
        }
        const cutoff = new Date(Math.min(...migrations.map((row) => row.started_at.getTime())));
        const lastMigration = names.at(-1);
        await executeBackfill(tx, legacyReconciliationSql(migrationsDir, cutoff, lastMigration));
        await finishAdoption(tx, pending, adoptionPrefix + lastMigration);
        return;
      }

      const stamps = migrations.filter(
        (row) => row.applied_steps_count === 0 && legacyDataMigrations.includes(row.migration_name),
      );
      if (stamps.length !== legacyDataMigrations.length) {
        throw new Error('Veri onarimi icin bes goc de eski benimsemede uygulanmis isaretlenmis olmali.');
      }
      const cutoff = new Date(Math.min(...stamps.map((row) => row.started_at.getTime())));
      console.log(`[db-migrate] Eski veri onarimi. Benimseme esigi: ${cutoff.toISOString()}`);
      // This repair does not adopt any pending migration. Use only the verified
      // history of this schema, even when the package includes newer SQL files.
      const boundary = hasCmsTable && applied.has(cmsMigration) ? prefix.at(-1) : undefined;
      await executeBackfill(tx, legacyReconciliationSql(migrationsDir, cutoff, boundary, { recordAdoption: false }));
    });
    console.log('[db-migrate] Eski veri onarimi tamamlandi.');
  } finally {
    await prisma.$disconnect();
  }
}

// 2.6.3 has separate grants for the historical item kinds. The type
// migration checks read access. Check mutating grants before deploying it,
// without changing an already released SQL migration or editing any role.
export async function checkLegacyWriteGrants(db) {
  const conflicts = await db.$queryRaw`
    WITH used AS (
      SELECT DISTINCT "projectId", type AS key, 'req-system' AS target FROM "Requirement"
      UNION ALL
      SELECT DISTINCT "projectId", type, 'test-system' FROM "TestCase"
    ), binding AS (
      SELECT used.*, COALESCE(i."permissionComponent", CASE
        WHEN used.key = 'User Requirement' THEN 'req-user'
        WHEN used.key IN ('System Requirement','Requirement','Interface Requirement','interface-requirement') THEN 'req-system'
        WHEN used.key IN ('Software Requirement','Hardware Requirement','Subsystem Requirement',
          'Sub-system Requirement','subsystem-requirement') THEN 'req-subsystem'
        WHEN used.key IN ('System Test','Test') THEN 'test-system'
        WHEN used.key = 'Acceptance Test' THEN 'test-acceptance'
        WHEN used.key IN ('Sub-system Test','Subsystem Test') THEN 'test-subsystem' END) AS component
      FROM used LEFT JOIN "ItemType" i ON i."projectId"=used."projectId" AND i.key=used.key
    ), members AS (
      SELECT m."projectId", COALESCE(m."roleKey",u."roleKey") AS role
      FROM "ProjectMember" m JOIN "User" u ON u.id=m."userId"
      WHERE u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin'
      UNION
      SELECT p.id, 'yonetici' FROM "Project" p WHERE EXISTS (
        SELECT FROM "User" u WHERE u."roleKey"='yonetici' AND u."isActive" AND NOT EXISTS (
          SELECT FROM "ProjectMember" m WHERE m."userId"=u.id AND m."projectId"=p.id))
    )
    SELECT DISTINCT r.key, op.name FROM binding b JOIN members m USING ("projectId")
    JOIN "SystemRole" r ON r.key=m.role AND r."isActive"
    CROSS JOIN (VALUES ('write'),('delete'),('execute_test')) AS op(name)
    WHERE r.permissions->op.name->>'enabled'='true' AND (r.permissions->op.name->'components') ? b.target
      AND NOT COALESCE((r.permissions->op.name->'components') ? b.component,
        (r.permissions->op.name->'components') ?& CASE WHEN b.target='req-system'
          THEN ARRAY['req-user','req-system','req-subsystem']
          ELSE ARRAY['test-acceptance','test-system','test-subsystem'] END,false)
    ORDER BY r.key,op.name LIMIT 20`;
  if (conflicts.length) {
    throw new Error(
      'Review split write grants before migration. Mevcut rollerin yetkileri genişleyebilir. ' +
        conflicts.map(({ key, name }) => key + ' (' + name + ')').join(', '),
    );
  }
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL tanimli degil.');
  if (args.has('--reconcile-legacy-data')) {
    await reconcileLegacyData();
    return;
  }
  if (args.has('--backup-confirmed')) throw new Error('--backup-confirmed yalniz veri onarimi ile kullanilir.');
  if (args.has('--status')) {
    prismaCli(['migrate', 'status'], { allow: [0, 1] });
    return;
  }
  if (!migrationNames().length)
    throw new Error('prisma/migrations altinda baseline goc yok (OPERATIONS.md: regen-baseline).');

  const prisma = new PrismaClient();
  try {
    const st = await detect(prisma);
    console.log(`[db-migrate] durum: ${st.state} (tablo=${st.appTables}, goc kaydi=${st.migrations.length})`);
    const done = new Set(st.migrations.filter((r) => r.finished_at && !r.rolled_back_at).map((r) => r.migration_name));
    if (
      st.state === 'managed' &&
      done.has('20261214150000_pending_content_returns') &&
      !done.has('20261219120000_document_driven_types')
    )
      await checkLegacyWriteGrants(prisma);
    runNode(['scripts/migrate-system-role.mjs']);
    if (st.state === 'legacy') await adoptLegacy(prisma);
    // Earlier db push adoptions may already have stamped CMS without its checks.
    if (
      st.state === 'managed' &&
      st.hasCmsTable &&
      st.migrations.some(
        (row) =>
          row.migration_name === cmsMigration &&
          row.finished_at &&
          !row.rolled_back_at &&
          row.applied_steps_count === 0,
      )
    ) {
      await prisma.$executeRawUnsafe(cmsChecksSql(migrationsDir, cmsMigration));
    }
  } finally {
    await prisma.$disconnect();
  }

  prismaCli(['migrate', 'deploy']);

  if (!args.has('--skip-ldap')) {
    // ldap-abac.sql idempotent; SystemMigration defteri (ldap-abac-v1) korunur.
    prismaCli(['db', 'execute', '--file', 'prisma/ldap-abac.sql', '--schema', schema]);
  }
  // Faz 0: proje bazli rol veri gocu (sema hazir olduktan SONRA; idempotent).
  runNode(['scripts/migrate-project-roles.mjs']);
  // Faz 1: belge zinciri veri gocu (idempotent).
  runNode(['scripts/migrate-documents.mjs']);
  // Faz 2: eski duz yorumlar -> zincirli yorumlar (idempotent, defter 'comment-threads-v1').
  runNode(['scripts/migrate-comment-threads.mjs']);
  // 1b: yapilandirilabilir veri modeli (idempotent, defter 'data-model-v1').
  runNode(['scripts/migrate-data-model.mjs']);
  console.log('[db-migrate] tamam.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('[db-migrate] HATA:', e.message);
    process.exit(1);
  });
}
