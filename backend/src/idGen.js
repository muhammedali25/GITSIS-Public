// ============================================================================
//  idGen.js — text_id ureteci (server.js'ten cikarildi, Issue #9 / Adim 3).
//  OMUR BOYU BENZERSIZLIK (kara liste): bir text_id bir kez uretildiyse, ilgili
//  kayit SILINSE BILE numarasi asla yeniden kullanilmaz. Bunun icin sadece
//  CANLI kayitlara degil, AuditLog'daki tum textId izlerine de bakariz
//  (silme kayitlari audit'te kalir). Boylece "en yuksek numarali kaydi silip
//  ayni kodu tekrar uretme" acigi kapanir.
//  `prisma` parametre olarak alinir ki interaktif $transaction(tx => ...)
//  icinden de (split/merge, Adim 3) ayni garantiyle cagrilabilsin.
//
//  FAZ 1 (REQ-02/03/08, BSL-20/21, PERF-06): "max+1 taramasi" yerine
//    * IdCounter  : (proje, onek) basina ATOMIK sayac (UPDATE ... RETURNING;
//                   eszamanli olusturmada cakisma/409 yok, istek basi O(1)).
//    * UsedIdentifier: uretilen/kaydedilen her kimlik silinse de kalir.
//  Bu iki tablo `classified` degildir ve HAM SQL ile okunur/yazilir; yani
//  aktorun gizlilik seviyesinden BAGIMSIZDIR (db.js suzgeci devreye girmez).
//  Mevcut veritabanlari icin gecis yok: bir projenin ilk cagrisinda canli
//  kayitlar + AuditLog izleri UsedIdentifier'a bir kez yedeklenir (lazy) ve
//  sayac o noktadan tohumlanir.
// ============================================================================
import { getModel } from './dataModel.js';
import { DEFAULT_CODE_PREFIX, REQ_TYPE, TYPE_SUFFIX } from './constants.js';

// --- Istemci text_id dogrulamasi + dogrusal ayristirma (Asama 0) -----------
//  Istemcinin verdigi text_id: harf/rakam ile baslar, harf/rakam/._- icerir,
//  en fazla 64 karakter; sondaki sayisal parca guvenli tamsayi sinirindadir.
export const TEXT_ID_MAX_LENGTH = 64;
const TEXT_ID_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

const isDigit = (c) => c >= 48 && c <= 57;

/** Sondaki '-' sonrasi parcayi sayi olarak dondurur (guvenli tamsayi degilse null). */
export function numericSuffix(token) {
  const tail = String(token).slice(String(token).lastIndexOf('-') + 1);
  if (tail === '') return null;
  // Eski davranisla uyumlu: parseInt gibi bastaki rakamlari okur.
  let end = 0;
  while (end < tail.length && isDigit(tail.charCodeAt(end))) end++;
  if (end === 0) return null;
  const n = Number(tail.slice(0, end));
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * Audit textId'si "A-001 -> B-002" gibi birlesik olabilir. Bosluk ve "->"
 * ayiricilarina gore DOGRUSAL zamanda parcalar (eski regex karesel geri
 * izlemeye aciktir). Parcalarin basindaki/sonundaki '>' ve '-' atilir.
 */
export function textIdTokens(raw) {
  const out = [];
  for (const part of String(raw).split('->')) {
    for (const piece of part.split(/\s+/)) {
      let a = 0;
      let b = piece.length;
      while (a < b && (piece[a] === '>' || piece[a] === '-')) a++;
      while (b > a && (piece[b - 1] === '>' || piece[b - 1] === '-')) b--;
      if (b > a) out.push(piece.slice(a, b));
    }
  }
  return out;
}

/**
 * POST ile istemciden gelen text_id'yi dogrular. Bos/eksik -> null (sunucu
 * uretir). Gecersizse 400.
 */
export function validateClientTextId(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw bad('text_id metin olmalıdır.');
  const id = value.trim();
  if (id === '') return null;
  if (id.length > TEXT_ID_MAX_LENGTH) throw bad(`text_id en fazla ${TEXT_ID_MAX_LENGTH} karakter olabilir.`);
  if (!TEXT_ID_PATTERN.test(id)) {
    throw bad('text_id harf veya rakamla başlamalıdır. Yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.');
  }
  const m = id.match(/(\d+)$/);
  if (m && !Number.isSafeInteger(Number(m[1]))) throw bad('text_id sayısal son eki çok büyük.');
  return id;
}

// --- Kalici "kullanildi" kaydi + atomik sayac (ham SQL, clearance-bagimsiz) ---
const BACKFILL_SCOPE = '__backfill:v1';
// IdCounter.value Int (int4): bundan buyuk sonekler sayaci zehirleyemez.
const COUNTER_SUFFIX_CAP = 1_000_000_000;
const CHUNK = 5000;

const rows = (db, sql, ...params) => db.$queryRawUnsafe(sql, ...params);

/** UsedIdentifier'a toplu (ve sirali — kilit sirasi sabit) ekler. */
export async function insertUsedIdentifiers(db, projectId, kind, values) {
  const list = [...new Set(values)].sort();
  for (let i = 0; i < list.length; i += CHUNK) {
    await db.$executeRawUnsafe(
      'INSERT INTO "UsedIdentifier" ("projectId", "kind", "value") ' +
        'SELECT $1, $2, v FROM unnest($3::text[]) AS v ORDER BY v ON CONFLICT DO NOTHING',
      projectId,
      kind,
      list.slice(i, i + CHUNK),
    );
  }
}

/** Sayaci atomik olarak `count` artirir; satir yoksa null doner. */
export async function bumpCounter(db, projectId, scope, count) {
  const r = await rows(
    db,
    'UPDATE "IdCounter" SET "value" = "value" + $3::int WHERE "projectId" = $1 AND "scope" = $2 RETURNING "value"',
    projectId,
    scope,
    count,
  );
  return r.length ? Number(r[0].value) : null;
}

/** Sayac satirini (yoksa) `seed` ile olusturur; eszamanli tohumlama zararsizdir. */
export async function createCounter(db, projectId, scope, seed) {
  await db.$executeRawUnsafe(
    'INSERT INTO "IdCounter" ("projectId", "scope", "value") VALUES ($1, $2, $3::int) ON CONFLICT DO NOTHING',
    projectId,
    scope,
    seed,
  );
}

/** Sayaci en az `n` yapar (satir yoksa dokunmaz; ilk kullanimda tohumlanir). */
export async function raiseCounter(db, projectId, scope, n) {
  if (!Number.isSafeInteger(n) || n < 0 || n > COUNTER_SUFFIX_CAP) return;
  await db.$executeRawUnsafe(
    'UPDATE "IdCounter" SET "value" = GREATEST("value", $3::int) WHERE "projectId" = $1 AND "scope" = $2',
    projectId,
    scope,
    n,
  );
}

/**
 * Projenin mevcut kimliklerini (canli kayitlar + AuditLog izleri) UsedIdentifier'a
 * BIR KEZ yedekler. Isaretci: IdCounter(scope='__backfill:v1'). Okumalar ham
 * SQL oldugundan clearance'tan bagimsizdir (gizli kayitlarin kimlikleri de
 * dahildir). Idempotent; eszamanli iki cagri zararsizdir.
 */
export async function ensureIdentifierBackfill(db, projectId) {
  const marker = await rows(
    db,
    'SELECT 1 AS x FROM "IdCounter" WHERE "projectId" = $1 AND "scope" = $2',
    projectId,
    BACKFILL_SCOPE,
  );
  if (marker.length) return;
  const textIds = new Set();
  const partNos = new Set();
  const addText = (raw) => {
    if (!raw) return;
    for (const t of textIdTokens(raw)) if (t.length <= 200) textIds.add(t);
  };
  const addPart = (raw) => {
    if (!raw) return;
    for (const t of String(raw).split(/\s*->\s*|\s+|,/)) {
      const c = t.trim();
      if (c && c.length <= 200) partNos.add(c);
    }
  };
  const live = await rows(
    db,
    'SELECT "text_id" AS v FROM "Requirement" WHERE "projectId" = $1 UNION ' +
      'SELECT "text_id" FROM "TestCase" WHERE "projectId" = $1 UNION ' +
      'SELECT "text_id" FROM "GlossaryTerm" WHERE "projectId" = $1',
    projectId,
  );
  for (const r of live) addText(r.v);
  const livePart = await rows(
    db,
    'SELECT "partNo" AS v FROM "Requirement" WHERE "projectId" = $1 AND "partNo" IS NOT NULL UNION ' +
      'SELECT "partNo" FROM "Component" WHERE "projectId" = $1 AND "partNo" IS NOT NULL',
    projectId,
  );
  for (const r of livePart) addPart(r.v);
  const audit = await rows(
    db,
    'SELECT "field", "textId", "oldValue", "newValue" FROM "AuditLog" WHERE "projectId" = $1 AND ' +
      '("textId" IS NOT NULL OR "field" = \'partNo\')',
    projectId,
  );
  for (const a of audit) {
    if (a.field === 'partNo') {
      addPart(a.textId);
      addPart(a.oldValue);
      addPart(a.newValue);
    } else {
      addText(a.textId);
    }
  }
  await insertUsedIdentifiers(db, projectId, 'text_id', textIds);
  await insertUsedIdentifiers(db, projectId, 'partNo', partNos);
  await createCounter(db, projectId, BACKFILL_SCOPE, 1);
}

/** Onek icin en buyuk kullanilmis (guvenli) sonek: UsedIdentifier + canli kayitlar. */
export async function seedForPrefix(db, projectId, prefix, { exactThreeDigits = false } = {}) {
  const head = prefix + '-';
  const found = await rows(
    db,
    'SELECT "value" AS v FROM "UsedIdentifier" WHERE "projectId" = $1 AND "kind" = \'text_id\' AND left("value", $2::int) = $3 UNION ' +
      'SELECT "text_id" FROM "Requirement" WHERE "projectId" = $1 AND left("text_id", $2::int) = $3 UNION ' +
      'SELECT "text_id" FROM "TestCase" WHERE "projectId" = $1 AND left("text_id", $2::int) = $3 UNION ' +
      'SELECT "text_id" FROM "GlossaryTerm" WHERE "projectId" = $1 AND left("text_id", $2::int) = $3',
    projectId,
    Array.from(head).length,
    head,
  );
  let max = 0;
  for (const { v } of found) {
    if (exactThreeDigits && !/^\d{3}$/.test(v.slice(head.length))) continue;
    const n = numericSuffix(v);
    if (n !== null && n <= COUNTER_SUFFIX_CAP && n > max) max = n;
  }
  return max;
}

/**
 * Istemcinin verdigi (ya da baska yoldan olusan) text_id'yi kalici "kullanildi"
 * kaydina yazar ve ayni onekli sayaci gerekirse ileri alir; boylece sayac bu
 * numaranin gerisinde kalip cakisma uretmez. Yeni kayitsa true doner.
 */
export async function registerTextId(db, projectId, textId) {
  const id = String(textId ?? '').trim();
  if (!id) return false;
  await ensureIdentifierBackfill(db, projectId);
  const inserted = await db.$executeRawUnsafe(
    'INSERT INTO "UsedIdentifier" ("projectId", "kind", "value") VALUES ($1, \'text_id\', $2) ON CONFLICT DO NOTHING',
    projectId,
    id,
  );
  const n = numericSuffix(id);
  const cut = id.lastIndexOf('-');
  if (n !== null && cut > 0) await raiseCounter(db, projectId, id.slice(0, cut), n);
  return inserted > 0;
}

/** text_id bu projede hic kullanilmis mi (canli ya da silinmis, gizlilikten bagimsiz)? */
export async function isTextIdUsed(db, projectId, textId) {
  const id = String(textId ?? '').trim();
  if (!id) return false;
  await ensureIdentifierBackfill(db, projectId);
  const r = await rows(
    db,
    'SELECT 1 AS x FROM "UsedIdentifier" WHERE "projectId" = $1 AND "kind" = \'text_id\' AND "value" = $2 UNION ALL ' +
      'SELECT 1 FROM "Requirement" WHERE "projectId" = $1 AND "text_id" = $2 UNION ALL ' +
      'SELECT 1 FROM "TestCase" WHERE "projectId" = $1 AND "text_id" = $2 UNION ALL ' +
      'SELECT 1 FROM "GlossaryTerm" WHERE "projectId" = $1 AND "text_id" = $2 LIMIT 1',
    projectId,
    id,
  );
  return r.length > 0;
}

// Bir kerede N adet ardisik text_id ayirir: tek atomik sayac artisi (O(1),
// eszamanli cagrilarda cakismaz). Toplu ice aktarmada da kullanilir. `isTest`
// imzada kalir (geriye uyum); onek tipten turedigi icin artik tablo secmez.
export async function nextTextIdBatch(prisma, projectId, type, _isTest, count) {
  if (count <= 0) return [];
  // Onek PROJE bazlidir: <codePrefix>-<TIP>  (orn. PROJ-USR)
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { codePrefix: true },
  });
  // 1b: tip on eki (ItemType.prefix) projenin modelinden; yalniz YENI kimlikler.
  const prefix = (await getModel(prisma, projectId)).prefixFor(project?.codePrefix, type);
  return allocateSeries(prisma, projectId, prefix, count);
}

// A document's number series does not create a separate requirement type.
// Only use server-side document metadata and IDs belonging to the same project.
export function documentRequirementPrefix(projectPrefix, configured, existing, code) {
  const base = projectPrefix || DEFAULT_CODE_PREFIX;
  const valid = (value) =>
    typeof value === 'string' &&
    base.length + value.length + 12 <= TEXT_ID_MAX_LENGTH &&
    /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(value);
  const previous =
    existing?.startsWith(base + '-') && /-\d+$/.test(existing)
      ? existing.slice(base.length + 1, existing.lastIndexOf('-'))
      : null;
  const suffix = [configured, previous === TYPE_SUFFIX[REQ_TYPE.GENERIC] ? null : previous, code].find(valid);
  return suffix ? `${base}-${suffix}` : null;
}

export async function nextDocumentRequirementIds(tx, pid, doc, docType, count = 1) {
  if (count <= 0) return [];
  if (doc.sourceDocumentId) {
    // Imported SGD identifiers may start with a customer prefix unrelated
    // to the project. Use it only when this document proves a single series.
    const rows = await tx.documentNode.findMany({
      where: { projectId: pid, documentId: doc.id, clauseNo: { not: null } },
      select: { clauseNo: true, requirement: { select: { text_id: true } } },
    });
    const families = new Set();
    for (const row of rows) {
      if (row.clauseNo !== row.requirement?.text_id) continue;
      const match = /^(.+)-\d+$/u.exec(row.clauseNo);
      if (match && match[1].length + 12 <= TEXT_ID_MAX_LENGTH) families.add(match[1]);
    }
    if (families.size === 1) {
      const [prefix] = families;
      let max = 0;
      for (const row of rows) {
        if (row.clauseNo.slice(0, row.clauseNo.lastIndexOf('-')) !== prefix) continue;
        max = Math.max(max, numericSuffix(row.clauseNo) || 0);
      }
      await ensureIdentifierBackfill(tx, pid);
      await createCounter(tx, pid, prefix, await seedForPrefix(tx, pid, prefix));
      await raiseCounter(tx, pid, prefix, max);
      return allocateSeries(tx, pid, prefix, count);
    }
  }
  const { codePrefix } = await tx.project.findUniqueOrThrow({ where: { id: pid }, select: { codePrefix: true } });
  const configured = docType?.idPrefix?.trim();
  const base = codePrefix || DEFAULT_CODE_PREFIX;
  // A generic REQ accidentally added beside an established series must not
  // become the model for subsequent rows. Do not read other documents.
  const first = configured
    ? null
    : await tx.requirement.findFirst({
        where: {
          projectId: pid,
          deletedAt: null,
          documentNode: { is: { documentId: doc.id, kind: 'requirement' } },
          text_id: { startsWith: base + '-', not: { startsWith: `${base}-${TYPE_SUFFIX[REQ_TYPE.GENERIC]}-` } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { text_id: true },
      });
  // After opting out, never infer a legacy document prefix from an ID that
  // was generated by TDK 28. Leave pre-existing customer series untouched.
  let previous = first?.text_id;
  if (previous?.startsWith('EH-')) {
    const generated = await tx.usedIdentifier.findFirst({
      where: { projectId: pid, kind: 'tdk28_requirement', value: previous },
      select: { value: true },
    });
    if (generated) previous = null;
  }
  const prefix = documentRequirementPrefix(base, configured, previous, doc.code);
  if (!prefix) return nextTextIdBatch(tx, pid, REQ_TYPE.GENERIC, false, count);
  return allocateSeries(tx, pid, prefix, count);
}

async function allocateSeries(prisma, projectId, prefix, count) {
  let last = await bumpCounter(prisma, projectId, prefix, count);
  if (last === null) {
    await ensureIdentifierBackfill(prisma, projectId);
    await createCounter(prisma, projectId, prefix, await seedForPrefix(prisma, projectId, prefix));
    last = await bumpCounter(prisma, projectId, prefix, count);
  }
  const ids = [];
  for (let i = count - 1; i >= 0; i--) ids.push(`${prefix}-${String(last - i).padStart(3, '0')}`);
  await insertUsedIdentifiers(prisma, projectId, 'text_id', ids);
  return ids;
}

export async function nextTextId(prisma, projectId, type, isTest) {
  const [id] = await nextTextIdBatch(prisma, projectId, type, isTest, 1);
  return id;
}
