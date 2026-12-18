// ============================================================================
//  db-push-guard.mjs — OPS-01: `prisma db push` URETIMDE yasak.
//  `db push` surumlu degildir, veri kaybi riski tasir ve geri alinamaz.
//  `predb:push` icinden cagrilir; NODE_ENV=production ise cikis kodu 1.
//  Uretim/Docker icin: `pnpm run db:migrate` (prisma migrate deploy).
// ============================================================================
if ((process.env.NODE_ENV || '').toLowerCase() === 'production') {
  console.error(
    '[db-push-guard] REDDEDILDI: NODE_ENV=production iken `prisma db push` calistirilmaz.\n' +
      '  Surumlu gocu kullanin:  pnpm run db:migrate   (bkz. OPERATIONS.md)\n' +
      '  Yerel gelistirme/test icin NODE_ENV=production OLMADAN calistirin.',
  );
  process.exit(1);
}
