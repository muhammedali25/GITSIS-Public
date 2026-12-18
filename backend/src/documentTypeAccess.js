// ============================================================================
//  documentTypeAccess.js — Belgeye OZEL belge tiplerinin gorunurlugu (Belge haritasi).
//
//  Sablonsuz belge (POST /spec-documents `custom`) ve tipsiz projede icerik alma,
//  YALNIZ o belgeye ait bir DocumentType kurar; tipin adi belgenin adidir. Bu yuzden
//  gizli bir belgenin adi tip listelerinden sizabilir. Kural: `dedicated` tip, cagiranin
//  OKUYABILDIGI (gizlilik + cop kutusu, istek kapsamli Prisma) bir belgesi yoksa
//  istemciye listelenmez. Karar her istekte belgelerden okunur: belgenin gizlilik
//  seviyesi sonradan yukseltilirse tip de kendiliginden gizlenir.
//  Ortak tipler (dedicated = false) her zaman listelenir (bugunku davranis).
// ============================================================================

/**
 * Verilen tip satirlarindan cagiranin gormemesi gereken belgeye ozel tipleri cikarir.
 * @param {object} db istek kapsamli Prisma ya da transaction istemcisi (Document suzulur)
 * @param {string} pid
 * @param {Array<{key:string, dedicated?:boolean}>} types `key` ve `dedicated` alanlarini tasimali
 * @returns {Promise<Array>} ayni sirada, suzulmus liste
 */
export async function filterReadableTypes(db, pid, types) {
  const list = Array.isArray(types) ? types : [];
  const dedicatedKeys = [...new Set(list.filter((t) => t?.dedicated === true).map((t) => t.key))];
  if (!dedicatedKeys.length) return list;
  const readable = await readableDedicatedKeys(db, pid, dedicatedKeys);
  return list.filter((t) => t?.dedicated !== true || readable.has(t.key));
}

/** Belgeye ozel tip anahtarlarindan, cagiranin okuyabildigi en az bir belgesi olanlar. */
export async function readableDedicatedKeys(db, pid, keys) {
  if (!keys.length) return new Set();
  const rows = await db.document.findMany({
    where: { projectId: pid, typeKey: { in: keys } },
    select: { typeKey: true },
    distinct: ['typeKey'],
  });
  return new Set(rows.map((r) => r.typeKey));
}
