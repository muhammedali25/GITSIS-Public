import { outlineSource } from './whatIfOutline.js';
import { Prisma } from '@prisma/client';
import { bad } from './chainCommon.js';
import { editSource, currentScope } from './whatIfFields.js';
import { pageArgs } from './reviewCommon.js';

// Candidate rows use precisely the source predicate enforced by the plan writer.
export async function whatIfTargets(tx, pid, access, query) {
  if (!access.write) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
  const entity = query.entity;
  if (!['requirement', 'testcase', 'documentNode'].includes(entity))
    throw bad('Geçersiz hedef türü.', 400, 'INVALID_FIELD');
  const { limit, cursor } = pageArgs(query, { def: 25, max: 100 });
  const q = query.q ?? '';
  if (typeof q !== 'string' || q.length > 150 || q.includes('\0')) throw bad('Geçersiz arama.', 400, 'INVALID_FIELD');
  let after = Prisma.empty;
  if (cursor) {
    if (!cursor.every((v) => typeof v === 'string' && v.length <= 128 && !v.includes('\0')))
      throw bad('Geçersiz imleç.', 400, 'INVALID_PAGINATION');
    after = Prisma.sql`AND (code,id) > (${cursor[0]},${cursor[1]})`;
  }

  const search = q.trim()
    ? Prisma.sql`AND (strpos(lower(code),lower(${q.trim()}))>0 OR strpos(lower(title),lower(${q.trim()}))>0)`
    : Prisma.empty;
  const rows =
    await tx.$queryRaw`SELECT x.id,x.code,x.title,x.version,x.kind FROM (${entity === 'documentNode' && query.purpose === 'delete' ? outlineSource(pid) : editSource(entity, pid)}) x WHERE ${currentScope(pid, entity, access)} ${search} ${after} ORDER BY code,id LIMIT ${limit + 1}`;
  const data = rows.slice(0, limit);
  const last = data.at(-1);
  const nextCursor =
    rows.length > limit ? Buffer.from(JSON.stringify([last.code, last.id])).toString('base64url') : null;
  return { data, nextCursor };
}
