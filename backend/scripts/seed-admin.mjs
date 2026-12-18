import '../src/env.js';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { pinUtcSession } from '../src/dbSession.js';
import { hashPassword, validatePassword } from '../src/auth.js';
import { ensureSystemRoles } from '../src/systemRoles.js';

pinUtcSession();

// Bootstrap an empty installation only. Never promote or reset an existing account.
export async function upsertAdmin(clientOverride) {
  const db = clientOverride || new PrismaClient();
  const username = process.env.ADMIN_USERNAME?.trim() || 'admin';
  const skipped = { username: null, created: false };
  try {
    if (await db.user.count()) return skipped;
    const password = process.env.ADMIN_DEFAULT_PASSWORD;
    if (!password?.trim()) throw new Error('ADMIN_DEFAULT_PASSWORD is required');
    validatePassword(password, username);
    const passwordHash = await hashPassword(password);
    const name = process.env.ADMIN_NAME?.trim() || 'Yönetici';
    const initials = process.env.ADMIN_INITIALS?.trim() ||
      name.split(/\s+/).map((word) => word[0]).join('').slice(0, 2).toUpperCase();
    await ensureSystemRoles(db);
    return await db.$transaction(async (tx) => {
      if (await tx.user.count()) return skipped;
      await tx.user.create({
        data: {
          username, passwordHash, name, initials,
          role: 'Admin', roleKey: 'admin', isActive: true, mustChangePassword: true,
        },
      });
      return { username, created: true };
    }, { isolationLevel: 'Serializable' });
  } finally {
    if (!clientOverride) await db.$disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  upsertAdmin().then(({ created }) => {
    console.log(created ? 'İlk yönetici oluşturuldu.' : 'Mevcut hesaplar korundu.');
  }).catch(() => {
    console.error('İlk yönetici oluşturulamadı. ADMIN_DEFAULT_PASSWORD ve veritabanı ayarlarını kontrol edin.');
    process.exitCode = 1;
  });
}
