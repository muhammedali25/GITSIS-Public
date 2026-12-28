// ============================================================================
//  dataModelMigration.js — 1b veri gocu 'data-model-v1' (scripts/migrate-data-model.mjs).
//
//  Karar (gorevdeki talimat): mevcut projeler
//    - yerlesik 7 madde tipi + sozluk terimi, 3 yerlesik bag tipi ve bugunku
//      sabit kurallarin BIREBIR karsiligini alir (davranis degismez);
//    - profilin EKLERINI (yeni madde tipleri, yeni bag tipleri ve kurallari)
//      AKTIF alir: hicbir mevcut kayit bu tipleri kullanmadigi icin yalniz
//      eklemedir, hicbir seyi bozamaz;
//    - sistemden sisteme (ve profile gore alt sistemden alt sisteme, yazilimdan
//      yazilima) ayristirma kurallarini KAPALI (allowed=false) alir. Yeni
//      `general` projelerde acik tohumlanir (dataModelProfiles.js).
//  Requirement / TestCase / TraceabilityLink satirlarina YAZILMAZ. Model satiri
//  zaten olan (dataModelVersion > 0) projeye dokunulmaz.
// ============================================================================
import { seedDataModel } from './dataModelProfiles.js';

export const DATA_MODEL_MIGRATION_KEY = 'data-model-v1';

export async function migrateDataModel(client, { log = () => {} } = {}) {
  const done = await client.systemMigration.findUnique({ where: { key: DATA_MODEL_MIGRATION_KEY } });
  if (done) {
    log(`[data-model] defterde '${DATA_MODEL_MIGRATION_KEY}' var — atlandi.`);
    return { skipped: true, report: [] };
  }
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('migration:data-model-v1'))`;
      if (await tx.systemMigration.findUnique({ where: { key: DATA_MODEL_MIGRATION_KEY } }))
        return { skipped: true, report: [] };
      const projects = await tx.project.findMany({
        select: { id: true, name: true, profile: true, dataModelVersion: true },
        orderBy: { createdAt: 'asc' },
      });
      const report = [];
      for (const p of projects) {
        if (p.dataModelVersion > 0) {
          log(`[data-model] ${p.name}: model zaten var (surum ${p.dataModelVersion}) — atlandi.`);
          continue;
        }
        const r = await seedDataModel(tx, p.id, p.profile, { existingProject: true });
        const entry = {
          projectId: p.id,
          projectName: p.name,
          profile: p.profile,
          itemTypes: r.itemTypes,
          linkTypes: r.linkTypes,
          rules: r.rules,
          version: r.version,
        };
        report.push(entry);
        await tx.auditLog.create({
          data: {
            projectId: p.id,
            action: 'MIGRATION_DATA_MODEL',
            entityType: 'project',
            entityId: p.id,
            actor: null,
            clearanceLevel: 1,
            newValue: JSON.stringify({ itemTypes: r.itemTypes, linkTypes: r.linkTypes, rules: r.rules }).slice(0, 2000),
            message: `Göç (data-model-v1): ${r.itemTypes.length} madde tipi, ${r.linkTypes.length} bağlantı tipi, ${r.rules} kural (ayrıştırma kuralları kapalı).`,
          },
        });
        await tx.systemAuditLog.create({ data: { userId: null, action: 'migration.data_model', metadata: entry } });
      }
      await tx.systemMigration.create({ data: { key: DATA_MODEL_MIGRATION_KEY } });
      for (const r of report)
        log(
          `[data-model] ${r.projectName} (${r.profile}): +${r.itemTypes.length} tip, +${r.linkTypes.length} bag tipi, +${r.rules} kural`,
        );
      return { skipped: false, report };
    },
    { maxWait: 10000, timeout: 600000 },
  );
}
