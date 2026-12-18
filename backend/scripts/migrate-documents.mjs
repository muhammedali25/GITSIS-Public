// ============================================================================
//  migrate-documents.mjs — Faz 1 (belge zinciri) veri gocu.
//  scripts/db-migrate.mjs tarafindan sema gocunden (migrate deploy), ldap-abac.sql
//  ve proje rolu gocunden SONRA calistirilir; elle de calistirilabilir:
//    node scripts/migrate-documents.mjs
//  Idempotent: SystemMigration defterinde 'documents-v1' varsa hicbir sey yapmaz.
//  Her proje icin: profil belge tipleri + mevcut modul sayfalarindan varsayilan
//  belgeler (satiri olan her gereksinim ve test seviyesi icin bir belge, dugumler
//  bugunku agac sirasinda). Kurallar: src/specDocuments.js migrateDocuments.
//  Rapor: stdout + SystemAuditLog (migration.documents) + proje AuditLog
//  (MIGRATION_DOCUMENTS). Belge zinciri izinleri (manage_documents,
//  ingest_document, edit_compliance) ensureSystemRoles ile rollere eklenir.
// ============================================================================
import '../src/env.js'; // backend/.env (uretimde yuklenmez) — pinUtcSession'dan ONCE
import { PrismaClient } from '@prisma/client';
import { pinUtcSession } from '../src/dbSession.js';
import { ensureSystemRoles } from '../src/systemRoles.js';
import {
  migrateDocuments,
  renameLegacyDefaultDocumentTitles,
  deactivateGeneratedDocumentTypes,
} from '../src/specDocuments.js';

pinUtcSession(); // DB sessions in UTC (src/dbSession.js)

const prisma = new PrismaClient();

async function main() {
  await ensureSystemRoles(prisma);
  const r = await migrateDocuments(prisma, { log: (m) => console.log(m) });
  if (!r.skipped) {
    const docs = r.report.reduce((s, p) => s + p.documents.length, 0);
    const nodes = r.report.reduce((s, p) => s + p.documents.reduce((a, d) => a + d.nodes, 0), 0);
    console.log(`[documents] ${r.report.length} proje, ${docs} belge, ${nodes} dugum olusturuldu.`);
  }
  // Eski varsayilan baslik "Kullanici Gereksinimleri" -> "Musteri Gereksinimleri" (yalniz degistirilmemis).
  await renameLegacyDefaultDocumentTitles(prisma, { log: (m) => console.log(m) });
  // V6: üretilen rapor belge tipleri (DM / GIM) pasifleştirilir (defter 'doctype-generated-inactive-v1').
  await deactivateGeneratedDocumentTypes(prisma, { log: (m) => console.log(m) });
}

main()
  .catch((e) => {
    console.error('[documents] HATA:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
