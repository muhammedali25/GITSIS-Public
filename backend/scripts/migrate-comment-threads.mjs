// ============================================================================
//  migrate-comment-threads.mjs — Faz 2 (IP-2.2) veri gocu: eski duz yorumlar
//  (Comment) -> zincirli yorumlar (CommentThread + ThreadComment).
//  scripts/db-migrate.mjs tarafindan sema gocu, ldap-abac.sql ve belge gocunden
//  SONRA calistirilir; elle de calistirilabilir:
//    node scripts/migrate-comment-threads.mjs
//  Kayipsiz ve idempotent: her eski satir tek yorumlu bir zincire, AYNI
//  kimlikle tasinir (yazar, rol, metin, tarih, gizlilik etiketi korunur);
//  tasinmis satirlar atlanir. Ilk kosuda SystemMigration defterine
//  'comment-threads-v1' ve SystemAuditLog'a (migration.comment_threads) rapor
//  yazilir. Eski Comment tablosu silinmez. Gozden gecirme izinleri
//  (manage_reviews, review) ensureSystemRoles ile rollere eklenir.
// ============================================================================
import '../src/env.js'; // backend/.env (uretimde yuklenmez) — pinUtcSession'dan ONCE
import { PrismaClient } from '@prisma/client';
import { pinUtcSession } from '../src/dbSession.js';
import { ensureSystemRoles } from '../src/systemRoles.js';
import { migrateCommentThreads } from '../src/threads.js';

pinUtcSession(); // DB sessions in UTC (src/dbSession.js)

const prisma = new PrismaClient();

async function main() {
  await ensureSystemRoles(prisma);
  const r = await migrateCommentThreads(prisma, { log: (m) => console.log(m) });
  console.log(`[comment-threads] tamam (yeni zincir ${r.threads}, kopyalanan yorum ${r.comments}).`);
}

main()
  .catch((e) => {
    console.error('[comment-threads] HATA:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
