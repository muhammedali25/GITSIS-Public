// ============================================================================
//  testRuns.js  —  K7 (TRC-07/08/22, DOM-01): test TANIMI ile test KOSUMU ayrimi.
//
//  Iki eksen:
//   - INCELEME/ONAY : approvalStatus/locked — test tanimini (adimlar, beklenen
//                     sonuclar, on kosullar, dogrulama yontemi) onaylar. Oylar
//                     ASLA dogrulama hukmu uretmez.
//   - DOGRULAMA     : TestCase.verificationStatus — en son GECERLI kosumdan
//                     (TestRun) turetilir. Gecerli = kosumun contentHash'i testin
//                     SU ANKI icerik parmak izine esit. Icerik degisince eski
//                     kosumlar bayatlar ('Stale') ve hukme sayilmaz.
//  TestCase.status (eski alan) verificationStatus'un aynasidir; gereksinim
//  durumu (cascade.js) bu hukumden turer.
//
//  TestRun APPEND-ONLY'dir: guncelleme/silme ucu yoktur, db.js istemcisi
//  TestRun update/delete islemlerini reddeder. Kosumu yapan HER ZAMAN oturum
//  kullanicisidir; istemcinin gonderdigi executedBy yok sayilir.
// ============================================================================
import { Prisma } from '@prisma/client';
import { currentClearance } from './access.js';
// BSL-14: kosum kaydi baseline restore ile ayni proje kilidi altinda siralanir.
import { lockProject } from './baselines.js';
import {
  VERIFICATION_METHOD,
  VERIFICATION_METHODS,
  RUN_RESULT,
  RUN_RESULTS,
  STEP_RESULTS,
  VERIFICATION_STATUS,
  LEGACY_TEST_STATUS_OF,
} from './constants.js';

const bad = (msg, status = 400, extra = {}) => Object.assign(new Error(msg), { status, ...extra });
const TEST_RUN_ERROR_CODE = Symbol('testRunErrorCode');
const nativeRunError = (msg, status, code) => bad(msg, status, { [TEST_RUN_ERROR_CODE]: code });
const invalidRunInput = (msg, code = 'INVALID_FIELD') => nativeRunError(msg, 400, code);
export const testRunErrorCode = (error) => error?.[TEST_RUN_ERROR_CODE];

// Test ICERIGI: degisimi oylari sifirlar, surumu artirir, kosumlari bayatlatir.
export const TEST_CONTENT_FIELDS = ['title', 'description', 'preconditions', 'verificationMethod', 'steps'];
export const TEST_DEFINITION_FIELDS = ['preconditions', 'verificationMethod', 'steps'];

export const LIMITS = {
  steps: 200,
  stepText: 4000,
  preconditions: 10000,
  notes: 10000,
  evidence: 2000,
  short: 500,
  listDefault: 500,
  listMax: 2000,
};

// Icerik parmak izi — TEK tanim; hem kosum aninda hem kaskadda SQL'de hesaplanir
// (jsonb::text kanonik oldugu icin anahtar sirasi/bosluk farki iz degistirmez).
// Bu sayede icerigi degistiren HER yol (PUT, ReqIF ice aktarma, baseline geri
// yukleme, dogrudan SQL) kosumlari kendiliginden bayatlatir.
// Asama 6 (sozlesme 14 §2.6): aciklama, ICERIK BICIMIYLE (gitsis_rich_content:
// bicimlendirme etiketleri ve stil atilir; metin, tablo yapisi, alt/ust simge,
// baglanti hedefi ve gorsel kalir) parmak izine girer — yalniz bicim degisikligi
// kosumu bayatlatmaz. Asama 6 oncesi kosumlar ESKI parmak izini (ham aciklama)
// tasir; gecerlilik iki izden biriyle eslesmeye bakar, kayitli kosum degismez.
export const contentHashSql = (alias = 't') =>
  Prisma.raw(
    `md5(concat_ws(chr(31), ${alias}."title", gitsis_rich_content(${alias}."description"), ${alias}."preconditions", ` +
      `${alias}."verificationMethod", ${alias}."steps"::text))`,
  );
/** Asama 6 oncesi parmak izi (ham aciklama); yalniz eski kosumlari eslemek icin. */
export const legacyContentHashSql = (alias = 't') =>
  Prisma.raw(
    `md5(concat_ws(chr(31), ${alias}."title", ${alias}."description", ${alias}."preconditions", ` +
      `${alias}."verificationMethod", ${alias}."steps"::text))`,
  );

// --- Tanim alanlari dogrulamasi ---------------------------------------------
function cleanText(value, label, max, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw invalidRunInput(`${label} alanı zorunludur.`);
    return '';
  }
  if (typeof value !== 'string') throw invalidRunInput(`${label} alanı metin olmalıdır.`);
  const text = value.trim();
  if (required && !text) throw invalidRunInput(`${label} alanı zorunludur.`);
  if (text.length > max) throw invalidRunInput(`${label} en fazla ${max} karakter olabilir.`);
  return text;
}

/** steps: [{ action, expected }] — sirali; her adimda eylem ve beklenen sonuc zorunlu. */
export function normalizeSteps(value) {
  if (value === null) return [];
  if (!Array.isArray(value)) throw invalidRunInput('steps alanı bir dizi olmalıdır: [{ action, expected }].');
  if (value.length > LIMITS.steps) throw invalidRunInput(`En fazla ${LIMITS.steps} adım tanımlanabilir.`);
  return value.map((s, i) => {
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw invalidRunInput(`steps[${i}] bir nesne olmalıdır.`);
    return {
      action: cleanText(s.action, `steps[${i}].action`, LIMITS.stepText, {
        required: true,
      }),
      expected: cleanText(s.expected, `steps[${i}].expected`, LIMITS.stepText, {
        required: true,
      }),
    };
  });
}

/**
 * Govdeden test TANIM alanlarini dogrular. Yalnizca GONDERILEN alanlar doner
 * (PUT'ta kismi guncelleme). null: steps -> [], preconditions -> '',
 * verificationMethod -> 'Test'.
 */
export function normalizeTestDefinition(body) {
  const b = body || {};
  const out = {};
  if (b.verificationMethod !== undefined) {
    const m = b.verificationMethod === null ? VERIFICATION_METHOD.TEST : b.verificationMethod;
    if (!VERIFICATION_METHODS.includes(m))
      throw invalidRunInput(`Geçersiz verificationMethod (${VERIFICATION_METHODS.join(' | ')}).`);
    out.verificationMethod = m;
  }
  if (b.preconditions !== undefined)
    out.preconditions = cleanText(b.preconditions, 'preconditions', LIMITS.preconditions);
  if (b.steps !== undefined) out.steps = normalizeSteps(b.steps);
  return out;
}

// --- Kosum girdisi dogrulamasi ----------------------------------------------
function normalizeStepResults(value, stepCount) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value))
    throw invalidRunInput('stepResults alanı bir dizi olmalıdır: [{ index, result, actual }].');
  const seen = new Set();
  const out = value.map((s, i) => {
    if (!s || typeof s !== 'object' || Array.isArray(s))
      throw invalidRunInput(`stepResults[${i}] bir nesne olmalıdır.`);
    if (!Number.isInteger(s.index) || s.index < 0 || s.index >= stepCount)
      throw invalidRunInput(`stepResults[${i}].index testin adımlarından birini göstermelidir (0..${stepCount - 1}).`);
    if (seen.has(s.index)) throw invalidRunInput(`stepResults: ${s.index}. adım birden fazla kez verildi.`);
    seen.add(s.index);
    if (!STEP_RESULTS.includes(s.result))
      throw invalidRunInput(`stepResults[${i}].result değeri geçersiz (${STEP_RESULTS.join(' | ')}).`);
    return {
      index: s.index,
      result: s.result,
      actual: cleanText(s.actual, `stepResults[${i}].actual`, LIMITS.stepText),
    };
  });
  return out.sort((a, b) => a.index - b.index);
}

function normalizeExecutedAt(value) {
  if (value === undefined || value === null || value === '') return new Date();
  if (typeof value !== 'string') throw invalidRunInput('executedAt alanı ISO-8601 tarih metni olmalıdır.');
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw invalidRunInput('executedAt geçerli bir tarih değil.');
  if (d.getTime() > Date.now() + 5 * 60 * 1000) throw invalidRunInput('executedAt gelecekte olamaz.');
  return d;
}

/** Kosum govdesini (sonuc + metinler) dogrular; adim/surum kontrolu kilitli satirla yapilir. */
export function validateRunInput(body) {
  const b = body || {};
  if (!RUN_RESULTS.includes(b.result)) throw invalidRunInput(`result alanı zorunludur (${RUN_RESULTS.join(' | ')}).`);
  const notes = cleanText(b.notes, 'notes', LIMITS.notes);
  // Basarisiz/engellenen kosum gerekcesiz kaydedilmez (TRC-08: gerekcesiz "Reddet").
  if (b.result !== RUN_RESULT.PASSED && !notes)
    throw invalidRunInput('Failed veya Blocked koşumlarda notes (gerekçe) alanı zorunludur.', 'REASON_REQUIRED');
  let expectedVersion;
  if (b.expectedVersion !== undefined && b.expectedVersion !== null) {
    if (!Number.isInteger(b.expectedVersion) || b.expectedVersion < 1)
      throw invalidRunInput('expectedVersion pozitif bir tam sayı olmalıdır.');
    expectedVersion = b.expectedVersion;
  }
  if (b.evidenceDocumentId !== undefined && b.evidenceDocumentId !== null && typeof b.evidenceDocumentId !== 'string')
    throw invalidRunInput('evidenceDocumentId alanı metin olmalıdır.');
  if (b.cycleId !== undefined && b.cycleId !== null && typeof b.cycleId !== 'string')
    throw invalidRunInput('cycleId alanı metin olmalıdır.');
  return {
    result: b.result,
    notes,
    environment: cleanText(b.environment, 'environment', LIMITS.short),
    build: cleanText(b.build, 'build', LIMITS.short),
    evidence: cleanText(b.evidence, 'evidence', LIMITS.evidence),
    evidenceDocumentId: b.evidenceDocumentId || null,
    executedAt: normalizeExecutedAt(b.executedAt),
    rawStepResults: b.stepResults,
    expectedVersion,
    // Adim 10 (IP-4.4): kosum test dongusune bagli olabilir (ortam ve yapi donguden gelir).
    cycleId: b.cycleId || null,
    environmentGiven: b.environment !== undefined && b.environment !== null && b.environment !== '',
    buildGiven: b.build !== undefined && b.build !== null && b.build !== '',
  };
}

// --- Cikti ------------------------------------------------------------------
/** API'ye donen kosum nesnesi; `stale` = testin su anki icerigine ait degil. */
export function serializeRun(run, currentHash) {
  const { testCase: _tc, ...rest } = run;
  if (currentHash == null) return { ...rest, stale: null };
  const h = typeof currentHash === 'string' ? { h: currentHash, lh: null } : currentHash;
  return {
    ...rest,
    stale: run.contentHash !== h.h && run.contentHash !== h.lh,
  };
}

/** Gorunur testlerin su anki icerik parmak izleri (tek sorgu, clearance SQL'de). */
async function currentHashes(client, pid, ids = null) {
  const level = currentClearance() ?? 5;
  const filter = ids ? Prisma.sql`AND t."id" = ANY(${ids}::text[])` : Prisma.empty;
  const rows = await client.$queryRaw`
    SELECT t."id", ${contentHashSql('t')} AS h, ${legacyContentHashSql('t')} AS lh FROM "TestCase" t
    WHERE t."projectId" = ${pid} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level} ${filter}`;
  return new Map(rows.map((r) => [r.id, { h: r.h, lh: r.lh }]));
}

/**
 * Testlerin en son GECERLI (guncel parmak izli) kosumu. `testIds` istek kapsamli
 * bir sorgudan gelmelidir (ham SQL gizlilik suzmez).
 * @returns {Promise<Map<string, {result: string, createdAt: Date}>>} createdAt: kayit
 *   ani (executedAt istemciden geriye tarihlenebilir).
 */
export async function latestValidRuns(client, pid, testIds) {
  if (!testIds.length) return new Map();
  const rows = await client.$queryRaw`
    SELECT DISTINCT ON (r."testCaseId") r."testCaseId" AS id, r."result", r."createdAt"
    FROM "TestRun" r JOIN "TestCase" t ON t."id" = r."testCaseId"
      AND r."contentHash" IN (${contentHashSql('t')}, ${legacyContentHashSql('t')})
    WHERE t."projectId" = ${pid} AND t."id" = ANY(${testIds}::text[])
    ORDER BY r."testCaseId", r."seq" DESC`;
  return new Map(rows.map((r) => [r.id, { result: r.result, createdAt: r.createdAt }]));
}

// ===========================================================================
//  Hukum yeniden hesabi (toplu SQL, N+1 yok)
// ===========================================================================
/**
 * Projedeki (gorunur) testlerin verificationStatus + eski status aynasini en
 * son GECERLI kosumdan yeniden hesaplar; yalniz DEGISENLER yazilir ve her
 * hukum degisimi icin AUTO_VERDICT audit satiri ayni transaction'da yazilir.
 * @returns {Promise<Array<{id,text_id,from,to}>>}
 */
export async function recomputeTestVerdicts(prisma, pid, { actor = null, inTransaction = false } = {}) {
  const level = currentClearance() ?? 5;
  const run = async (tx) => {
    const rows = await tx.$queryRaw`
      WITH fp AS (
        SELECT t."id", ${contentHashSql('t')} AS h, ${legacyContentHashSql('t')} AS lh
        FROM "TestCase" t
        WHERE t."projectId" = ${pid} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level}
      ),
      latest AS (
        SELECT DISTINCT ON (r."testCaseId") r."testCaseId" AS id, r."result"
        FROM "TestRun" r JOIN fp ON fp."id" = r."testCaseId" AND r."contentHash" IN (fp.h, fp.lh)
        ORDER BY r."testCaseId", r."seq" DESC
      ),
      anyrun AS (
        SELECT DISTINCT r."testCaseId" AS id FROM "TestRun" r JOIN fp ON fp."id" = r."testCaseId"
      ),
      verdict AS (
        SELECT fp."id",
               CASE WHEN l."result" IS NOT NULL THEN l."result"
                    WHEN a.id IS NOT NULL THEN ${VERIFICATION_STATUS.STALE}
                    ELSE ${VERIFICATION_STATUS.NOT_RUN} END AS v
        FROM fp LEFT JOIN latest l ON l.id = fp."id" LEFT JOIN anyrun a ON a.id = fp."id"
      ),
      mapped AS (
        SELECT v."id", v.v,
               CASE v.v WHEN 'Passed' THEN 'Approved' WHEN 'Failed' THEN 'Rejected' ELSE 'In Review' END AS s
        FROM verdict v
      ),
      changed AS (
        SELECT t."id", t."verificationStatus" AS old_v, m.v AS new_v, m.s AS new_s
        FROM "TestCase" t JOIN mapped m ON m."id" = t."id"
        WHERE t."verificationStatus" IS DISTINCT FROM m.v OR t."status" IS DISTINCT FROM m.s
      )
      UPDATE "TestCase" t SET "verificationStatus" = c.new_v, "status" = c.new_s
      FROM changed c WHERE t."id" = c."id"
      RETURNING t."id", t."text_id", t."clearanceLevel", c.old_v, c.new_v`;
    const changes = rows.filter((r) => r.old_v !== r.new_v);
    if (changes.length) {
      await tx.auditLog.createMany({
        data: changes.map((c) => ({
          projectId: pid,
          action: 'AUTO_VERDICT',
          entityType: 'testcase',
          entityId: c.id,
          textId: c.text_id,
          field: 'verificationStatus',
          oldValue: c.old_v,
          newValue: c.new_v,
          clearanceLevel: c.clearanceLevel,
          message:
            c.new_v === VERIFICATION_STATUS.STALE
              ? `Test içeriği değişti. Koşumlar güncelliğini yitirdi: ${c.old_v} -> ${c.new_v}.`
              : `Doğrulama hükmü otomatik güncellendi: ${c.old_v} -> ${c.new_v}.`,
          actor,
        })),
      });
    }
    return changes.map((c) => ({
      id: c.id,
      text_id: c.text_id,
      from: c.old_v,
      to: c.new_v,
    }));
  };
  // Cagiran zaten bir interaktif transaction (kaskad kilidi) icindeyse onu kullan.
  return inTransaction ? run(prisma) : prisma.$transaction(run);
}

// ===========================================================================
//  Kosum olusturma
// ===========================================================================
/**
 * Append-only kosum kaydi. Kilitli satir (FOR UPDATE) uzerinden: surum
 * kontrolu, adim sonuclari dogrulamasi, kosum + hukum aynasi + TEST_RUN audit
 * TEK transaction'da yazilir.
 * @param {object} p
 * @param {*} p.prisma  istek kapsamli istemci (db.js)
 * @param {string} p.pid
 * @param {string} p.testCaseId
 * @param {object} p.body   istemci govdesi
 * @param {{id:string,name:string}} p.actor  oturum kullanicisi
 * @param {(pid, entry, tx) => Promise} p.audit  server.js audit yardimcisi
 * @param {string} [p.source]  audit mesajina eklenecek kaynak notu
 */
export async function createTestRun({ prisma, ...options }) {
  const input = validateRunInput(options.body);
  return prisma.$transaction(
    async (tx) => {
      await lockProject(tx, options.pid);
      return appendTestRun(tx, options, input);
    },
    { maxWait: 10000, timeout: 60000 },
  );
}

/** Same append path for callers already holding the project lock in a transaction. */
export function createTestRunTx({ tx, ...options }) {
  return appendTestRun(tx, options, validateRunInput(options.body));
}

async function appendTestRun(tx, { pid, testCaseId, actor, audit, source = null }, input) {
  const level = currentClearance() ?? 5;
  const hit = await tx.$queryRaw`
      SELECT t."id", ${contentHashSql('t')} AS h FROM "TestCase" t
      WHERE t."id" = ${testCaseId} AND t."projectId" = ${pid}
        AND t."clearanceLevel" <= ${level} AND t."deletedAt" IS NULL
      FOR UPDATE`;
  if (!hit.length) throw nativeRunError('Test bulunamadı.', 404, 'NOT_FOUND');
  const cur = await tx.testCase.findUnique({ where: { id: testCaseId } });
  if (!cur) throw nativeRunError('Test bulunamadı.', 404, 'NOT_FOUND');
  if (input.expectedVersion !== undefined && input.expectedVersion !== cur.version)
    throw bad('Test tanımı koşumdan sonra değişti. Güncel sürümle yeniden koşun.', 409, {
      code: 'VERSION_CONFLICT',
      currentVersion: cur.version,
    });
  const steps = Array.isArray(cur.steps) ? cur.steps : [];
  const stepResults = normalizeStepResults(input.rawStepResults, steps.length);
  if (input.result === RUN_RESULT.PASSED && stepResults.some((s) => s.result !== RUN_RESULT.PASSED))
    throw invalidRunInput('Başarılı (Passed) koşumda tüm adım sonuçları Passed olmalıdır.');
  if (input.evidenceDocumentId) {
    const doc = await tx.projectDocument.findFirst({
      where: { id: input.evidenceDocumentId, projectId: pid },
      select: { id: true, clearanceLevel: true },
    });
    if (!doc) throw nativeRunError('Kanıt belgesi bulunamadı.', 400, 'EVIDENCE_DOCUMENT_NOT_FOUND');
    // Kosum testin etiketini tasir: daha gizli bir dokumana atif sizinti olurdu.
    if ((doc.clearanceLevel ?? 1) > cur.clearanceLevel)
      throw nativeRunError('Kanıt belgesinin gizlilik seviyesi testinkinden yüksek.', 400, 'ATTACHMENT_CLEARANCE');
  }
  // Adim 10 (IP-4.4): dongu kosumu — dongu acik olmali ve test dongunun planinda olmali;
  // ortam / yapi verilmediyse donguden devralinir; ilk kosum donguyu "suruyor" yapar.
  let cycle = null;
  let environmentId = null;
  if (input.cycleId) {
    cycle = await tx.testCycle.findFirst({
      where: { id: input.cycleId, projectId: pid },
      include: { environment: true },
    });
    // Eski satir: dongu etiketi planinin altinda kalmis olabilir; plan okunamiyorsa dongu de yok (T2-E, belge 25 bulgu 5).
    if (
      !cycle ||
      !(await tx.testPlan.findFirst({
        where: { id: cycle.planId, projectId: pid, clearanceLevel: { lte: currentClearance() ?? 5 } },
        select: { id: true },
      }))
    )
      throw bad('Test döngüsü bulunamadı.', 404, { code: 'CYCLE_NOT_FOUND' });
    if (!['planned', 'in_progress'].includes(cycle.status))
      throw bad('Test döngüsü kapalı (tamamlandı veya iptal edildi). Koşum eklenemez.', 409, { code: 'CYCLE_CLOSED' });
    const inPlan = await tx.testPlanItem.findFirst({
      where: { planId: cycle.planId, testCaseId: cur.id },
      select: { id: true },
    });
    if (!inPlan)
      throw bad('Test bu döngünün planında değil.', 409, {
        code: 'NOT_IN_PLAN',
      });
    environmentId = cycle.environmentId;
    if (!input.environmentGiven && cycle.environment) input.environment = cycle.environment.name.slice(0, 500);
    if (!input.buildGiven && cycle.build) input.build = cycle.build.slice(0, 500);
    if (cycle.status === 'planned')
      await tx.testCycle.update({
        where: { id: cycle.id },
        data: {
          status: 'in_progress',
          startedAt: new Date(),
          version: { increment: 1 },
        },
      });
  }
  const previous = cur.verificationStatus;
  const run = await tx.testRun.create({
    data: {
      projectId: pid,
      testCaseId: cur.id,
      testVersion: cur.version,
      contentHash: hit[0].h,
      result: input.result,
      executedById: actor.id,
      executedByName: actor.name || actor.id,
      executedAt: input.executedAt,
      environment: input.environment,
      build: input.build,
      notes: input.notes,
      stepResults,
      evidence: input.evidence,
      evidenceDocumentId: input.evidenceDocumentId,
      definitionApproved: cur.approvalStatus === 'Approved',
      definitionSnapshot: {
        version: cur.version,
        title: cur.title,
        description: cur.description,
        preconditions: cur.preconditions,
        verificationMethod: cur.verificationMethod,
        steps,
        approvalStatus: cur.approvalStatus,
      },
      cycleId: cycle?.id ?? null,
      environmentId,
    },
  });
  // Yeni kosum gecerli (parmak izi su anki icerik) -> hukum = kosum sonucu.
  // updateMany: surum ARTMAZ (kosum tanimi degistirmez; kendini bayatlatmaz).
  await tx.testCase.updateMany({
    where: { id: cur.id },
    data: {
      verificationStatus: input.result,
      status: LEGACY_TEST_STATUS_OF(input.result),
    },
  });
  await audit(
    pid,
    {
      action: 'TEST_RUN',
      entityType: 'testcase',
      entityId: cur.id,
      textId: cur.text_id,
      actor: actor.id,
      field: 'verificationStatus',
      oldValue: previous,
      newValue: input.result,
      message:
        `Test koşumu kaydedildi (${input.result}, sürüm v${cur.version}, koşum ${run.id})` +
        `${cycle ? ` [döngü ${cycle.name}]` : ''}${source ? ` [${source}]` : ''}.`,
    },
    tx,
  );
  const testCase = await tx.testCase.findUnique({ where: { id: cur.id } });
  return { run: serializeRun(run, hit[0].h), testCase };
}

// ===========================================================================
//  Okuma
// ===========================================================================
/** Bir testin kosumlari (yeniden eskiye) + guncel hukum ozeti. */
export async function listRunsOfTest(prisma, pid, test) {
  const [runs, hashes] = await Promise.all([
    prisma.testRun.findMany({
      where: { projectId: pid, testCaseId: test.id },
      orderBy: { seq: 'desc' },
    }),
    currentHashes(prisma, pid, [test.id]),
  ]);
  const h = hashes.get(test.id) ?? null;
  const out = runs.map((r) => serializeRun(r, h));
  return {
    testCaseId: test.id,
    textId: test.text_id,
    testVersion: test.version,
    verificationStatus: test.verificationStatus,
    approvalStatus: test.approvalStatus,
    latestValidRunId: out.find((r) => r.stale === false)?.id ?? null,
    runs: out,
  };
}

/** Proje genelinde kosumlar (gorunur + okunabilir tipteki testler). */
// D17: proje capinda kosum gecmisi en yeniden eskiye (seq azalan). Sayfalama: bir onceki
// sayfanin son satirinin `seq` degeri `beforeSeq` olarak verilir (dizi yaniti degismez).
export async function listProjectRuns(prisma, pid, { typeWhere = {}, testCaseId, limit, beforeSeq } = {}) {
  const take = Math.min(Math.max(Number.parseInt(limit, 10) || LIMITS.listDefault, 1), LIMITS.listMax);
  const before = beforeSeq === undefined || beforeSeq === '' ? null : Number(beforeSeq);
  if (before !== null && (!Number.isSafeInteger(before) || before < 1))
    throw nativeRunError('beforeSeq pozitif bir tamsayı olmalıdır.', 400, 'INVALID_FIELD');
  const where = {
    projectId: pid,
    ...(testCaseId ? { testCaseId: String(testCaseId) } : {}),
    ...(before !== null ? { seq: { lt: before } } : {}),
  };
  if (typeWhere.type) where.testCase = { type: typeWhere.type };
  const runs = await prisma.testRun.findMany({
    where,
    orderBy: { seq: 'desc' },
    take,
    include: { testCase: { select: { text_id: true } } },
  });
  const hashes = await currentHashes(prisma, pid, [...new Set(runs.map((r) => r.testCaseId))]);
  return runs.map((r) => ({
    ...serializeRun(r, hashes.get(r.testCaseId) ?? null),
    testTextId: r.testCase?.text_id,
  }));
}

/** Tek kosum. */
export async function getRun(prisma, pid, testCaseId, runId) {
  const run = await prisma.testRun.findFirst({
    where: { id: String(runId), projectId: pid, testCaseId },
  });
  if (!run) throw nativeRunError('Koşum bulunamadı.', 404, 'NOT_FOUND');
  const hashes = await currentHashes(prisma, pid, [testCaseId]);
  return serializeRun(run, hashes.get(testCaseId) ?? null);
}
