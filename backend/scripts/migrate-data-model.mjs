// ============================================================================
//  migrate-data-model.mjs — 1b (yapilandirilabilir veri modeli) veri gocu.
//  scripts/db-migrate.mjs tarafindan sema gocunden ve onceki veri goclerinden
//  SONRA calistirilir; elle de calistirilabilir:
//    node scripts/migrate-data-model.mjs
//  Idempotent: SystemMigration defterinde 'data-model-v1' varsa hicbir sey yapmaz.
//  Her proje icin: yerlesik madde tipleri / bag tipleri / kurallar (bugunku
//  sabitlerin birebir karsiligi) + profil ekleri (yalniz EKLEYICI: yeni tipler ve
//  bag tipleri aktif; ayristirma kurallari KAPALI). Requirement / TestCase /
//  TraceabilityLink satirlarina DOKUNULMAZ. Kurallar: src/dataModelMigration.js.
//  Rapor: stdout + SystemAuditLog (migration.data_model) + proje AuditLog
//  (MIGRATION_DATA_MODEL). manage_data_model izni ensureSystemRoles ile eklenir.
// ============================================================================
import '../src/env.js'; // backend/.env (uretimde yuklenmez) — pinUtcSession'dan ONCE
import { PrismaClient } from '@prisma/client';
import { pinUtcSession } from '../src/dbSession.js';
import { ensureSystemRoles } from '../src/systemRoles.js';
import { migrateDataModel } from '../src/dataModelMigration.js';

pinUtcSession(); // DB sessions in UTC (src/dbSession.js)

const prisma = new PrismaClient();

async function main() {
  await ensureSystemRoles(prisma);
  const r = await migrateDataModel(prisma, { log: (m) => console.log(m) });
  if (!r.skipped) {
    const t = r.report.reduce((s, p) => s + p.itemTypes.length, 0);
    const l = r.report.reduce((s, p) => s + p.linkTypes.length, 0);
    const k = r.report.reduce((s, p) => s + p.rules, 0);
    console.log(`[data-model] ${r.report.length} proje: ${t} madde tipi, ${l} bag tipi, ${k} kural eklendi.`);
  }
}

main()
  .catch((e) => {
    console.error('[data-model] HATA:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
