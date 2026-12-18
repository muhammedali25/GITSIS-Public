// Çoktan bire eşleşmeyi kaybetmeden kaydet. Alan yoksa undefined, belirsizse null.
export function indexIdentity(map, key, row) {
  if (!key) return;
  const old = map.get(key);
  map.set(key, old === undefined || old?.id === row.id ? row : null);
}

export function identityConflict() {
  return Object.assign(new Error('Kimlikler birbiriyle uyuşmuyor. Kaynak modülü ve nesne kimliklerini denetleyin.'), {
    code: 'REQIF_IDENTITY_CONFLICT',
    status: 409,
  });
}

// Aynı modül içinde numara veya SPEC-OBJECT tekrarlanırsa ilk satır da belirsizdir.
export function markDuplicateDoorsObjects(rows) {
  for (const key of ['absNo', 'specObjectId']) {
    const first = new Map();
    for (const row of rows) {
      const value = row[key];
      if (!value) continue;
      if (first.has(value)) {
        first.get(value).duplicate = true;
        row.duplicate = true;
      } else first.set(value, row);
    }
  }
}

export function uniqueMatch(...hits) {
  let match;
  for (const hit of hits) {
    if (hit === undefined) continue;
    if (!hit || (match && hit.id !== match.id)) throw identityConflict();
    match = hit;
  }
  return match;
}

// Diğer modüle uzanan bağ korunur. Seçilen modülün dışındaki iki nesnenin bağı bu işe ait değildir.
export function relationInScope(rel, selected, accepted) {
  const ends = [rel.sourceExternalId, rel.targetExternalId];
  return ends.some((id) => selected.has(id)) && ends.every((id) => !selected.has(id) || accepted.has(id));
}
