// ============================================================================
//  migrate-project-roles.mjs — Faz 0 (Karar 4; Y-1, Y-6) veri gocu.
//  scripts/db-migrate.mjs tarafindan sema gocunden (migrate deploy) SONRA
//  calistirilir; elle de calistirilabilir:  node scripts/migrate-project-roles.mjs
//  Idempotent: SystemMigration defterinde 'project-roles-v1' varsa hicbir sey
//  yapmaz. Ayrintili kurallar: src/projectRoles.js migrateProjectRoles.
//  Rapor: stdout + SystemAuditLog (action = migration.project_roles[.summary]).
// ============================================================================
import '../src/env.js'; // backend/.env (uretimde yuklenmez) — pinUtcSession'dan ONCE
import { PrismaClient } from '@prisma/client';
import { pinUtcSession } from '../src/dbSession.js';
import { ensureSystemRoles } from '../src/systemRoles.js';
import { migrateProjectRoles } from '../src/projectRoles.js';

pinUtcSession(); // DB sessions in UTC (src/dbSession.js)

const prisma = new PrismaClient();

async function main() {
  // Rol sablonlari (designer/test_engineer) ve create_project izni hazir olsun.
  await ensureSystemRoles(prisma);
  const r = await migrateProjectRoles(prisma, { log: (m) => console.log(m) });
  if (!r.skipped) {
    const orphaned = r.report.filter((x) => x.rule === 'none_orphaned');
    if (orphaned.length) {
      console.warn(
        `[project-roles] UYARI: ${orphaned.length} proje lidersiz kaldi (aktif PM yok). Admin konsolundan ` +
          'POST /api/admin/projects/:projectId/lead ile lider atayin.',
      );
    }
  }
}

main()
  .catch((e) => {
    console.error('[project-roles] HATA:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
