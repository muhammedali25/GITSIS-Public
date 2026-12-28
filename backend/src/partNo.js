// ============================================================================
//  partNo.js — Parca No (Part No) bicimi + otomatik numara uretimi (Issue #135).
//
//  NEDEN AYRI BIR URETEC (idGen.js yerine)?
//    text_id bir GEREKSINIM kodudur (<codePrefix>-<TIP>-<NNN>) ve tip bazli
//    tek bir sayacla ilerler. Parca No ise URUN AGACININ DALINA baglidir:
//    MODA dali 320.*, MODB dali 340.* bloklarini kullanir; ayni ada sahip iki
//    bilesen (MODA/ALT1 ve MODB/ALT1) farkli bloklardan numara aldigi icin
//    birbirinden ayirt edilir. Yani sayac "proje geneli" degil "blok basi"dir.
//
//  ORTAK OLAN: OMUR BOYU BENZERSIZLIK (kara liste). idGen.js ile birebir ayni
//  mantik — silinen bir parcanin numarasi ASLA yeniden kullanilmaz. Canli
//  kayitlara ek olarak AuditLog'daki Parca No izleri de taranir (silme /
//  yeniden numaralandirma kayitlari audit'te kalir). Boylece "son parcayi
//  silip ayni numarayi tekrar uretme" acigi kapanir.
//
//  BICIM (Project.partNoFormat): 'N' = rakam, geri kalan her karakter AYIRAC
//  olarak aynen korunur.  "NNN.NN.NNN" -> 320.00.001
//    * ILK rakam grubu  -> BLOK (dalin onegi, orn. "320")
//    * SON rakam grubu  -> SIRA NUMARASI (blok icinde artan)
//    * ARADAKI gruplar  -> sifirla doldurulur (ileride ara seviye icin yer)
//
//  Bicim fonksiyonlari SAFTIR; DB'ye dokunanlar (Faz 1: ham SQL, clearance-bagimsiz)
//  prisma parametre olarak alinir (interaktif transaction
//  icinden de cagrilabilsin) ve bicim fonksiyonlari DB'ye hic dokunmaz.
// ============================================================================

import { bumpCounter, createCounter, ensureIdentifierBackfill, raiseCounter } from './idGen.js';
import { lockProject } from './baselines.js';

export const DEFAULT_PART_NO_FORMAT = 'NNN.NN.NNN';
export const DEFAULT_PART_NO_BLOCK_STEP = 10;

// Parca No degisiklikleri AuditLog'a bu `field` ile yazilir; kara liste
// (usedPartNos) taramasi da ayni degeri kullanir — tek dogruluk kaynagi.
export const PART_NO_AUDIT_FIELD = 'partNo';

// Ayirac olarak kabul edilen karakterler. Harf/rakam ayirac OLAMAZ: 'N'
// disinda bir harf gorulurse bicim reddedilir (yazim hatasini sessizce
// ayirac saymak, format kontrolunu anlamsiz kilardi).
const SEPARATOR_RE = /^[.\-_/]$/;

/**
 * Bicim sablonunu rakam gruplarina + ayiraclara ayirir.
 * "NNN.NN.NNN" -> { groups: [3, 2, 3], separators: ['.', '.'] }
 * @throws {Error} gecersiz bicimde (status=400)
 */
export function parsePartNoFormat(format) {
  const raw = String(format ?? '').trim();
  if (!raw) throw bad('INVALID_PART_NO_FORMAT', 'Parça No biçimi boş olamaz.');
  const groups = [];
  const separators = [];
  let run = 0;
  for (const ch of raw) {
    if (ch === 'N') {
      run += 1;
      continue;
    }
    if (!SEPARATOR_RE.test(ch)) {
      throw bad(
        'INVALID_PART_NO_FORMAT',
        `Parça No biçimi yalnızca “N” ve ayıraç (. - _ /) içerebilir. “${ch}” geçersiz.`,
      );
    }
    if (run === 0)
      throw bad('INVALID_PART_NO_FORMAT', 'Parça No biçimi ayıraçla başlayamaz veya iki ayıraç yan yana gelemez.');
    groups.push(run);
    separators.push(ch);
    run = 0;
  }
  if (run === 0) throw bad('INVALID_PART_NO_FORMAT', 'Parça No biçimi ayıraçla bitemez.');
  groups.push(run);
  if (groups.length < 2) {
    // Blok (ilk grup) ve sira (son grup) AYRI olmali; tek gruplu bicimde
    // "dalin blogu" diye bir sey olmaz, dallanma numaraya yansiyamaz.
    throw bad('INVALID_PART_NO_FORMAT', 'Parça No biçimi en az iki rakam grubu içermelidir (ör. NNN.NNN).');
  }
  return { format: raw, groups, separators };
}

/** Bicime uyan, bastan sona sabitlenmis bir RegExp uretir. */
export function partNoRegex(format) {
  const { groups, separators } = parsePartNoFormat(format);
  const body = groups.map((len, i) => `\\d{${len}}` + (i < separators.length ? escapeRe(separators[i]) : '')).join('');
  return new RegExp(`^${body}$`);
}

/** Parca No verilen bicime uyuyor mu? */
export function isValidPartNo(partNo, format) {
  if (typeof partNo !== 'string' || !partNo) return false;
  return partNoRegex(format).test(partNo);
}

// Optional manual formats in addition to the project format.
const EXTRA_FORMATS = (process.env.EXTRA_PART_NO_FORMATS || '')
  .split(',').map((value) => value.trim()).filter(Boolean);
const EXTRA_RES = EXTRA_FORMATS.map(partNoRegex);
const isExtraNumber = (partNo) => typeof partNo === 'string' && EXTRA_RES.some((re) => re.test(partNo));

/** Elle girilen / dosyadan gelen numara kabul edilir mi: proje bicimi ya da ek bicimler. */
export function isAcceptedPartNo(partNo, format) {
  return isValidPartNo(partNo, format) || isExtraNumber(partNo);
}

/** Hata iletisinde gosterilen kabul edilen bicimler. */
export const acceptedFormatsText = (format) => [...new Set([format, ...EXTRA_FORMATS])].join(', ');

/**
 * Parca No'nun BLOK bolumu (ilk rakam grubu). Bicime uymayan degerde null.
 * "320.00.001" -> "320"
 */
export function blockOf(partNo, format) {
  if (!isValidPartNo(partNo, format)) return null;
  const { groups } = parsePartNoFormat(format);
  return String(partNo).slice(0, groups[0]);
}

/** Parca No'nun SIRA bolumu (son rakam grubu) sayi olarak; uymuyorsa null. */
export function sequenceOf(partNo, format) {
  if (!isValidPartNo(partNo, format)) return null;
  const { groups } = parsePartNoFormat(format);
  const tail = String(partNo).slice(-groups[groups.length - 1]);
  return parseInt(tail, 10);
}

/**
 * Blok + sira numarasindan tam Parca No uretir.
 * ("320", 1, "NNN.NN.NNN") -> "320.00.001"
 * @throws {Error} blok veya sira, bicime sigmiyorsa (status=409)
 */
export function buildPartNo(block, sequence, format) {
  const { groups, separators } = parsePartNoFormat(format);
  const headLen = groups[0];
  const tailLen = groups[groups.length - 1];
  const head = String(block ?? '').trim();
  if (!/^\d+$/.test(head) || head.length > headLen) {
    throw bad('INVALID_PART_NO_BLOCK', `Blok “${block}” ${headLen} haneye sığmıyor (biçim: ${format}).`, 409);
  }
  if (!Number.isInteger(sequence) || sequence < 0 || String(sequence).length > tailLen) {
    throw bad('PART_NO_EXHAUSTED', `Blok ${head} içindeki numaralar tükendi (biçim: ${format}).`, 409);
  }
  const parts = groups.map((len, i) => {
    if (i === 0) return head.padStart(len, '0');
    if (i === groups.length - 1) return String(sequence).padStart(len, '0');
    return '0'.repeat(len); // ara gruplar simdilik rezerve
  });
  return parts.reduce((acc, part, i) => acc + (i > 0 ? separators[i - 1] : '') + part, '');
}

/** Proje kaydindan bicim ayarlarini (varsayilanlariyla) okur. */
export function configOf(project) {
  const format = project?.partNoFormat || DEFAULT_PART_NO_FORMAT;
  const step =
    Number.isInteger(project?.partNoBlockStep) && project.partNoBlockStep > 0
      ? project.partNoBlockStep
      : DEFAULT_PART_NO_BLOCK_STEP;
  parsePartNoFormat(format); // gecersiz bicimi burada yakala
  return { format, blockStep: step };
}

/**
 * KULLANILMIS (canli + silinmis) tum Parca No'lari toplar — kara liste.
 * Kaynak (Faz 1): kalici UsedIdentifier(kind='partNo') kaydi + canli
 * Requirement/Component.partNo. Okuma HAM SQL oldugundan aktorun gizlilik
 * seviyesinden BAGIMSIZDIR (gizli/silinmis numaralar da gorunur). Ilk cagrida
 * mevcut canli kayitlar + AuditLog izleri (PARTNO action'lari) bir kez
 * UsedIdentifier'a yedeklenir (bkz. idGen.js ensureIdentifierBackfill).
 * @returns {Promise<Set<string>>}
 */
export async function usedPartNos(prisma, projectId) {
  await ensureIdentifierBackfill(prisma, projectId);
  const found = await prisma.$queryRawUnsafe(
    'SELECT "value" AS v FROM "UsedIdentifier" WHERE "projectId" = $1 AND "kind" = \'partNo\' UNION ' +
      'SELECT "partNo" FROM "Requirement" WHERE "projectId" = $1 AND "partNo" IS NOT NULL UNION ' +
      'SELECT "partNo" FROM "Component" WHERE "projectId" = $1 AND "partNo" IS NOT NULL',
    projectId,
  );
  return new Set(found.map((r) => r.v));
}

/**
 * Elle verilen/atanan Parca No'yu kalici "kullanildi" kaydina yazar (idempotent).
 * Numarayi BU CAGRI ilk kez kaydettiyse true, zaten kayitliysa false doner —
 * eszamanli iki istek ayni numarayi alirsa yalniz biri true gorur (REQ-35).
 */
export async function registerPartNo(prisma, projectId, partNo) {
  const v = String(partNo ?? '').trim();
  if (!v) return false;
  await ensureIdentifierBackfill(prisma, projectId);
  const got = await prisma.$queryRawUnsafe(
    'INSERT INTO "UsedIdentifier" ("projectId", "kind", "value") VALUES ($1, \'partNo\', $2) ' +
      'ON CONFLICT DO NOTHING RETURNING "value"',
    projectId,
    v,
  );
  return got.length > 0;
}

/**
 * `fn(tx)`'i proje advisory kilidi altinda, TEK transaction'da calistirir
 * (baseline restore ve diger yapisal islemlerle siralanir). `prisma` zaten bir
 * transaction istemcisiyse ($transaction yok) kilit dogrudan alinir ve ayni
 * istemci kullanilir. Parca No ayirma/kontrol-sonra-yaz yarislarini kapatir.
 */
export async function withProjectLock(prisma, projectId, fn, options = { maxWait: 10000, timeout: 60000 }) {
  if (typeof prisma.$transaction !== 'function') {
    await lockProject(prisma, projectId);
    return fn(prisma);
  }
  return prisma.$transaction(async (tx) => {
    await lockProject(tx, projectId);
    return fn(tx);
  }, options);
}

/** Parca No blogu: yalnizca rakam, bicimin ilk rakam grubunu asmaz (REQ-34). */
export function assertValidBlock(block, format) {
  const clean = String(block ?? '').trim();
  if (!clean) return null;
  const { groups } = parsePartNoFormat(format);
  if (!/^\d+$/.test(clean)) throw bad('INVALID_PART_NO_BLOCK', 'Blok yalnızca rakam içerebilir (ör. 320).');
  if (clean.length > groups[0])
    throw bad('INVALID_PART_NO_BLOCK', `Blok en fazla ${groups[0]} hane olabilir (biçim: ${format}).`);
  return clean;
}

/**
 * Numarayi SU AN tutan kayit (gizlilikten bagimsiz): 'live', cop kutusundaki gereksinim icin 'trash', yoksa null.
 * Numaralari ERP yonetir. Elle yazilan numara daha once kullanilmis olsa da verilir, yalniz iki kayitta duramaz.
 */
export async function partNoHolder(prisma, projectId, partNo) {
  const [row] = await prisma.$queryRawUnsafe(
    'SELECT "deletedAt" IS NOT NULL AS trashed FROM "Requirement" WHERE "projectId" = $1 AND "partNo" = $2 UNION ALL ' +
      'SELECT false FROM "Component" WHERE "projectId" = $1 AND "partNo" = $2 ORDER BY trashed LIMIT 1',
    projectId,
    String(partNo ?? '').trim(),
  );
  return row ? (row.trashed ? 'trash' : 'live') : null;
}

/** Elle yazilan numara baska kayitta duruyorsa firlatilacak hata, bossa null. */
export async function partNoConflict(prisma, projectId, partNo) {
  const holder = await partNoHolder(prisma, projectId, partNo);
  if (!holder) return null;
  return holder === 'live'
    ? bad('DUPLICATE_PART_NO', `Parça numarası zaten kullanımda: ${partNo}.`, 409)
    : bad('PART_NO_RETIRED', `Parça numarası çöp kutusundaki bir maddede duruyor: ${partNo}.`, 409);
}

/**
 * Bir dugumun cocuklarinin kullanacagi blogu belirler.
 * Once dugumun ELLE verdigi blok (partNoBlock), yoksa KENDI Parca No'sunun
 * blok bolumu. Ikisi de yoksa null (cagiran yeni blok ayirir).
 */
export function childBlockOf(parent, format) {
  if (!parent) return null;
  const explicit = String(parent.partNoBlock ?? '').trim();
  if (explicit) return explicit;
  return blockOf(parent.partNo, format);
}

// Ek biçimdeki numara, projenin numaralandırma bloğunu değiştirmez. Elle belirlenmiş
// bir blok veya proje biçiminde bir numara bulana dek yalnız bu ara kayıtları geç.
export async function inheritedChildBlock(parent, format, getParent) {
  const seen = new Set();
  while (parent) {
    const block = childBlockOf(parent, format);
    if (block || !isExtraNumber(parent.partNo) || !parent.parentId) return block;
    if (seen.has(parent.parentId)) return null;
    seen.add(parent.parentId);
    parent = await getParent(parent.parentId);
  }
  return null;
}

/**
 * KOK seviyede yeni bir dal icin bir sonraki bos blogu ayirir.
 * Adim (blockStep) proje bazlidir: 10 -> 010, 020, 030...
 * Kullanilmis bloklar canli kayitlarin BLOK bolumunden turetilir (kara liste
 * burada gerekmez: blok cakismasi zaten numara cakismasi olarak yakalanir).
 */
export function nextRootBlock(existingBlocks, { format, blockStep }) {
  const { groups } = parsePartNoFormat(format);
  const headLen = groups[0];
  const taken = new Set(
    existingBlocks
      .filter(Boolean)
      .map((b) => parseInt(b, 10))
      .filter((n) => !Number.isNaN(n)),
  );
  const max = 10 ** headLen - 1;
  for (let n = blockStep; n <= max; n += blockStep) {
    if (!taken.has(n)) return String(n).padStart(headLen, '0');
  }
  // REQ-33: adim-katlari (010, 020, ...) tukendi; bos kalan HERHANGI bir blok verilir.
  // Yalniz blok uzayi gercekten doluysa 409 (eskiden 99 kok sonrasi sessizce numarasiz kaliyordu).
  for (let n = 1; n <= max; n += 1) {
    if (!taken.has(n)) return String(n).padStart(headLen, '0');
  }
  throw bad('PART_NO_EXHAUSTED', `Kök seviyede boş blok kalmadı (biçim: ${format}).`, 409);
}

/**
 * Verilen blok icinde, kara listeyi de dikkate alarak bir sonraki BOS Parca
 * No'yu uretir. Silinen numaralar atlanir (asla yeniden kullanilmaz).
 */
export function nextPartNoInBlock(block, used, format) {
  const { groups } = parsePartNoFormat(format);
  const tailLen = groups[groups.length - 1];
  const max = 10 ** tailLen - 1;
  for (let seq = 1; seq <= max; seq += 1) {
    const candidate = buildPartNo(block, seq, format);
    if (!used.has(candidate)) return candidate;
  }
  throw bad('PART_NO_EXHAUSTED', `Blok ${block} içindeki numaralar tükendi (biçim: ${format}).`, 409);
}

/**
 * Blok icin sayac tohumu: UsedIdentifier + canli kayitlardaki en buyuk SIRA.
 */
async function seedForBlock(prisma, projectId, block, format) {
  const { groups } = parsePartNoFormat(format);
  const head = groups[0];
  const found = await prisma.$queryRawUnsafe(
    'SELECT "value" AS v FROM "UsedIdentifier" WHERE "projectId" = $1 AND "kind" = \'partNo\' AND left("value", $2::int) = $3 UNION ' +
      'SELECT "partNo" FROM "Requirement" WHERE "projectId" = $1 AND left("partNo", $2::int) = $3 UNION ' +
      'SELECT "partNo" FROM "Component" WHERE "projectId" = $1 AND left("partNo", $2::int) = $3',
    projectId,
    head,
    String(block).padStart(head, '0'),
  );
  let max = 0;
  for (const { v } of found) {
    const n = sequenceOf(v, format);
    if (n !== null && n > max) max = n;
  }
  return max;
}

const COUNTER_ATTEMPTS = 50;

/**
 * Tek bir dugum icin Parca No ayirir (ust dugumun blogundan siradaki bos
 * numara; ust yoksa yeni bir kok blok) ve kalici "kullanildi" kaydina yazar.
 * Blok basina ATOMIK sayac (IdCounter, scope "pn:<bicim>|<blok>") kullanir:
 * eszamanli tahsiste ayni numara iki kez verilmez, istek basi O(1). Sayacin
 * uretti numara yine de kara listede/canli kayitlarda aranir (elle girilmis
 * numaralar); sayac gerideyse sinirli denemeden sonra tarama ile ilerler.
 * Toplu atama icin partNumbers.js `ensurePartNumbers` kullanilir.
 * @returns {Promise<string>}
 */
export async function allocatePartNo(prisma, projectId, parentId, project) {
  const cfg = configOf(project);
  const getParent = (id) =>
    prisma.requirement.findFirst({
      where: { id, projectId },
      select: { parentId: true, partNo: true, partNoBlock: true },
    });
  const parent = parentId ? await getParent(parentId) : null;
  let block = await inheritedChildBlock(parent, cfg.format, getParent);
  if (!block) {
    // Kok bloklari clearance'tan bagimsiz oku: gizli bir kokun blogu yeniden verilmesin.
    const roots = await prisma.$queryRawUnsafe(
      'SELECT "partNo", "partNoBlock" FROM "Requirement" WHERE "projectId" = $1 AND "parentId" IS NULL',
      projectId,
    );
    const existing = roots.map((r) => String(r.partNoBlock || '').trim() || blockOf(r.partNo, cfg.format));
    block = nextRootBlock(existing, cfg);
  }
  const scope = `pn:${cfg.format}|${block}`;
  await ensureIdentifierBackfill(prisma, projectId);
  const claim = async (candidate) => {
    const got = await prisma.$queryRawUnsafe(
      'INSERT INTO "UsedIdentifier" ("projectId", "kind", "value") VALUES ($1, \'partNo\', $2) ' +
        'ON CONFLICT DO NOTHING RETURNING "value"',
      projectId,
      candidate,
    );
    if (!got.length) return false;
    const live = await prisma.$queryRawUnsafe(
      'SELECT 1 AS x FROM "Requirement" WHERE "projectId" = $1 AND "partNo" = $2 UNION ALL ' +
        'SELECT 1 FROM "Component" WHERE "projectId" = $1 AND "partNo" = $2 LIMIT 1',
      projectId,
      candidate,
    );
    return live.length === 0;
  };
  for (let i = 0; i < COUNTER_ATTEMPTS; i += 1) {
    let seq = await bumpCounter(prisma, projectId, scope, 1);
    if (seq === null) {
      await createCounter(prisma, projectId, scope, await seedForBlock(prisma, projectId, block, cfg.format));
      seq = await bumpCounter(prisma, projectId, scope, 1);
    }
    const candidate = buildPartNo(block, seq, cfg.format); // tukenmede 409
    if (await claim(candidate)) return candidate;
  }
  // Sayac, elle girilmis numaralarin gerisinde kaldi: taramayla ilerle.
  const used = await usedPartNos(prisma, projectId);
  const candidate = nextPartNoInBlock(block, used, cfg.format);
  if (!(await claim(candidate))) throw bad('PART_NO_ASSIGN_CONFLICT', 'Parça No ayrılamadı. Tekrar deneyin.', 409);
  await raiseCounter(prisma, projectId, scope, sequenceOf(candidate, cfg.format));
  return candidate;
}

// --- yardimcilar ------------------------------------------------------------
function escapeRe(ch) {
  return ch.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}

function bad(code, message, status = 400) {
  return Object.assign(new Error(message), { status, code });
}
