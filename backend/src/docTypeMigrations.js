// ============================================================================
//  docTypeMigrations.js — 2.4: sistem / alt sistem belge tipleri de içe alınır (hazır SGD / ASGD).
//  Yeni rol varsayılanı `acceptsIngestion: true`; ama var olan projelerde tip kayıtları varsayılanları
//  AÇIKÇA (false olarak) saklar. Bu tek seferlik, tekrar çalışması zararsız geçiş, YALNIZ eski
//  varsayılanı olduğu gibi taşıyan kayıtları açar; yöneticinin elle değiştirdiği (başka anahtarı
//  farklı olan) kayıta dokunmaz.
// ============================================================================
import { isDeepStrictEqual } from 'node:util';
import { roleDefaults } from './docTypeFeatures.js';

const LOWER = ['system', 'subsystem', 'test-description'];

export async function enableLowerLevelIngestion(prisma) {
  const rows = await prisma.documentType.findMany({
    where: { role: { in: LOWER } },
    select: { id: true, role: true, features: true },
  });
  let n = 0;
  for (const r of rows) {
    const f = r.features;
    if (!f || typeof f !== 'object' || f.acceptsIngestion !== false) continue;
    const want = { ...roleDefaults(r.role), acceptsIngestion: false };
    const same = Object.keys(want).every((k) => isDeepStrictEqual(f[k], want[k]));
    if (!same) continue;
    await prisma.documentType.update({ where: { id: r.id }, data: { features: { ...f, acceptsIngestion: true } } });
    n += 1;
  }
  return n;
}
