// AUTH-19: aktor UUID'lerini ad / kullanici adina cozer; silinmis kullanici
// mezar tasindan (UserTombstone) okunur ve `deleted: true` isaretlenir.
export async function resolveActorNames(client, ids) {
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string' && id))];
  const out = new Map();
  if (wanted.length === 0) return out;
  const users = await client.user.findMany({
    where: { id: { in: wanted } },
    select: { id: true, name: true, username: true },
  });
  for (const u of users) out.set(u.id, { name: u.name, username: u.username, deleted: false });
  const missing = wanted.filter((id) => !out.has(id));
  if (missing.length) {
    const gone = await client.userTombstone.findMany({
      where: { id: { in: missing } },
      select: { id: true, name: true, username: true },
    });
    for (const t of gone) out.set(t.id, { name: t.name, username: t.username, deleted: true });
  }
  return out;
}
