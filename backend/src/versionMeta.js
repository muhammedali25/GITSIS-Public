// ============================================================================
//  versionMeta.js — 5a (IP-5.2): oge surum kaydinin (ItemVersion) ust verisi.
//
//  Surum satirini veritabani tetikleyicisi yazar (ldap-abac.sql
//  gitsis_capture_item_version): Requirement / TestCase / DocumentNode
//  satirinin `version` degeri degistiginde, ayni transaction'da. Kim degistirdi,
//  degisiklik notu, kabul edilen oneri ve "eski surume donus" bilgisi
//  tetikleyiciye `gitsis.version_meta` oturum ayariyla (transaction-yerel,
//  set_config(..., true)) iletilir. Ayar `itemId` tasir; tetikleyici yalniz
//  ayni ogenin satirinda kullanir (ayni transaction'daki baska bir oge yanlis
//  ust veri almaz). Cagiran, guncellemeden HEMEN ONCE ve ayni transaction
//  icinde cagirir.
// ============================================================================

export const VERSION_SOURCES = [
  'create',
  'update',
  'revert',
  'restore',
  'proposal',
  'import',
  'backfill',
  'system',
  // 07-belge-onayi: bekleyen degisikligin reddi (onceki icerik geri yuklenir).
  'reject',
];

/**
 * @param {object} tx Prisma transaction istemcisi (interaktif)
 * @param {{ itemId:string, actor?:string|null, note?:string|null, proposalId?:string|null,
 *           revertedFromVersion?:number|null, source?:string, changeRequestId?:string|null,
 *           cosmetic?:boolean }} meta
 */
export async function setVersionMeta(tx, meta) {
  const payload = JSON.stringify({
    itemId: meta.itemId,
    actor: meta.actor ?? null,
    note: meta.note ?? null,
    proposalId: meta.proposalId ?? null,
    revertedFromVersion: Number.isInteger(meta.revertedFromVersion) ? meta.revertedFromVersion : null,
    source: VERSION_SOURCES.includes(meta.source) ? meta.source : 'update',
    // Faz 3: degisiklik talebi baglantisi ve "anlami degistirmeyen duzeltme".
    changeRequestId: typeof meta.changeRequestId === 'string' ? meta.changeRequestId : null,
    cosmetic: meta.cosmetic === true,
  });
  await tx.$queryRaw`SELECT set_config('gitsis.version_meta', ${payload}, true)`;
}

/** Guncelleme yolunun `opts`'undan surum kaynagi. */
export function versionSourceOf(opts = {}) {
  if (opts.versionSource) return opts.versionSource;
  return opts.proposalId ? 'proposal' : 'update';
}
