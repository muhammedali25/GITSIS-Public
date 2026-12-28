// ============================================================================
//  text-id-editors.mjs — kimlik (text_id) duzenleyebilen hesaplar listesi.
//
//  Liste SystemSetting `text_id_editors` satirindadir: { "userIds": [...] }.
//  Izin proje uyeligi, rol ve duzenleme denetimlerinin YERINE gecmez; onlara eklenir
//  (src/permissions.js canChangeTextId).
//
//  CALISTIRMA (backend klasorunde; sunucunun ayakta olmasi gerekmez):
//    node scripts/text-id-editors.mjs list
//    node scripts/text-id-editors.mjs add <kullanici adi>
//    node scripts/text-id-editors.mjs remove <kullanici adi>
//  Tekrar calistirmak zararsizdir: degisiklik yoksa hicbir satir yazilmaz.
// ============================================================================
import '../src/env.js'; // backend/.env (uretimde yuklenmez) — pinUtcSession'dan ONCE
import { PrismaClient } from '@prisma/client';
import { pinUtcSession } from '../src/dbSession.js';
import { fileURLToPath } from 'node:url';
import { TEXT_ID_EDITORS_KEY as KEY, parseTextIdEditors } from '../src/permissions.js';

pinUtcSession(); // DB sessions in UTC (src/dbSession.js)

const readIds = async (db) => parseTextIdEditors((await db.systemSetting.findUnique({ where: { key: KEY } }))?.value);

/** Izinli hesaplar; silinmis hesabin kullanici adi null doner. */
export async function listTextIdEditors(prisma) {
  const ids = await readIds(prisma);
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } });
  const nameOf = new Map(users.map((u) => [u.id, u.username]));
  return ids.map((id) => ({ id, username: nameOf.get(id) ?? null }));
}

/**
 * Hesabi listeye ekler ya da listeden cikarir (idempotent; degisiklik ve denetim kaydi tek islemde).
 * @returns {Promise<{ changed: boolean, userIds: string[] }>}
 */
export async function updateTextIdEditors(prisma, action, username) {
  if (!['add', 'remove'].includes(action)) throw new Error(`Bilinmeyen işlem: ${action}`);
  if (!username) throw new Error('Kullanıcı adı zorunludur.');
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { username }, select: { id: true } });
    if (!user) throw new Error(`Kullanıcı bulunamadı: ${username}`);
    const before = await readIds(tx);
    if (before.includes(user.id) === (action === 'add')) return { changed: false, userIds: before };
    const userIds = action === 'add' ? [...before, user.id] : before.filter((id) => id !== user.id);
    const value = JSON.stringify({ userIds });
    await tx.systemSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
    await tx.systemAuditLog.create({
      data: {
        action: 'admin.text_id_editors.update',
        metadata: { operation: action, targetUserId: user.id, targetUsername: username, count: userIds.length },
      },
    });
    return { changed: true, userIds };
  });
}

// CLI giris noktasi
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [action, username] = process.argv.slice(2);
  const prisma = new PrismaClient();
  try {
    if (action === 'list') {
      const rows = await listTextIdEditors(prisma);
      console.log(rows.length ? rows.map((r) => r.username ?? `(silinmiş hesap ${r.id})`).join('\n') : 'Liste boş.');
    } else if (['add', 'remove'].includes(action) && username) {
      const { changed } = await updateTextIdEditors(prisma, action, username);
      console.log(changed ? 'Liste güncellendi.' : 'Değişiklik yok.');
    } else {
      console.error('Kullanım: node scripts/text-id-editors.mjs list | add <kullanıcı adı> | remove <kullanıcı adı>');
      process.exitCode = 2;
    }
  } catch (e) {
    console.error('[text-id-editors] HATA:', e.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
