// ============================================================================
//  migrate-system-role.mjs — Issue #101: systemRole -> roleKey backfill.
//  `prisma db push` User.systemRole kolonunu dusurmeden ONCE calistirilir
//  (predb:push). Idempotent: kolon yoksa atlar, varsa ADMIN kayitlarini
//  roleKey='admin' / role='Admin' yapar.
//  Faz 3: `execute_test` izni olmayan rollere, `write` izninin kapsadigi test
//  bilesenleri execute_test olarak eklenir (idempotent; anahtar varsa dokunulmaz).
//  Ayni gecis backend acilisinda ensureSystemRoles icinde de calisir.
// ============================================================================
import '../src/env.js'; // backend/.env (uretimde yuklenmez) — pinUtcSession'dan ONCE
import { PrismaClient } from '@prisma/client';
import { pinUtcSession } from '../src/dbSession.js';
import { migrateExecuteTestPermission } from '../src/systemRoles.js';

pinUtcSession(); // DB sessions in UTC (src/dbSession.js)

const prisma = new PrismaClient();

async function migrateExecuteTest() {
  const table = await prisma.$queryRawUnsafe(`SELECT 1 FROM information_schema.tables WHERE table_name = 'SystemRole'`);
  if (table.length === 0) {
    console.log('[migrate-system-role] SystemRole tablosu yok; execute_test gecisi atlaniyor.');
    return;
  }
  const n = await migrateExecuteTestPermission(prisma);
  console.log(`[migrate-system-role] execute_test: ${n} rol guncellendi.`);
}

async function main() {
  await migrateExecuteTest();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT 1 FROM information_schema.columns WHERE table_name = 'User' AND column_name = 'systemRole'`,
  );
  if (rows.length === 0) {
    console.log('[migrate-system-role] systemRole kolonu yok; atlaniyor.');
    return;
  }
  const updated = await prisma.$executeRawUnsafe(
    `UPDATE "User" SET "roleKey" = 'admin', "role" = 'Admin'
     WHERE "systemRole" = 'ADMIN' AND ("roleKey" IS NULL OR "roleKey" <> 'admin')`,
  );
  console.log(`[migrate-system-role] ${updated} ADMIN hesabi roleKey='admin' yapildi.`);
}

main()
  .catch((e) => {
    console.error('[migrate-system-role] HATA:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
