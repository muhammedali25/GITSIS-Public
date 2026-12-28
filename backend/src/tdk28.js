import { currentClearance } from './access.js';
import {
  bumpCounter,
  createCounter,
  ensureIdentifierBackfill,
  insertUsedIdentifiers,
  nextDocumentRequirementIds,
  seedForPrefix,
  TEXT_ID_MAX_LENGTH,
} from './idGen.js';

// EH-TDK-28, Tablo 1 ve 2. 0201/0202 örnek yeteneklerdir, adları projeye aittir.
function groups(component) {
  const tr = component ? 'KE' : 'Sistem';
  const en = component ? 'Configuration item' : 'System';
  return [
    [
      '0100',
      component ? 'Gerekli Durum ve Modları' : 'Gerekli Sistem Durumları ve Modları',
      component ? 'Required states and modes' : 'Required system states and modes',
    ],
    ['0200', `${tr} Yetenek Gereksinimleri`, `${en} capability requirements`],
    ['0201', `${tr} Yetenek Gereksinimleri (1)`, `${en} capability requirements (1)`],
    ['0202', `${tr} Yetenek Gereksinimleri (2)`, `${en} capability requirements (2)`],
    ['0300', `${tr} Dış Arayüz Gereksinimleri`, `${en} external interface requirements`],
    ['0400', `${tr} İç Arayüz Gereksinimleri`, `${en} internal interface requirements`],
    ['0500', `${tr} İç Veri Gereksinimleri`, `${en} internal data requirements`],
    ['0600', 'Uyarlama Gereksinimleri', 'Adaptation requirements'],
    ['0700', 'Emniyet Gereksinimleri', 'Safety requirements'],
    ['0800', 'Güvenlik ve Gizlilik Gereksinimleri', 'Security and privacy requirements'],
    ['0900', component ? 'KE Ortam Gereksinimleri' : 'Sistem Çevre Gereksinimleri', `${en} environmental requirements`],
    ['1000', 'Bilgisayar Kaynak Gereksinimleri', 'Computer resource requirements'],
    ['1001', 'Bilgisayar Donanım Gereksinimleri', 'Computer hardware requirements'],
    [
      '1002',
      'Bilgisayar Donanımı Kaynak Kullanım Gereksinimleri',
      'Computer hardware resource utilization requirements',
    ],
    ['1003', 'Bilgisayar Yazılım Gereksinimleri', 'Computer software requirements'],
    ['1004', 'Bilgisayar İletişim Gereksinimleri', 'Computer communications requirements'],
    [
      '1100',
      component ? 'Yazılım Kalite Faktörleri' : 'Sistem Kalite Faktörleri',
      component ? 'Software quality factors' : 'System quality factors',
    ],
    ['1200', 'Tasarım ve Yapılandırma Kısıtları', 'Design and construction constraints'],
    ['1300', 'Personel ile İlgili Gereksinimler', 'Personnel requirements'],
    ['1400', 'Eğitim ile İlgili Gereksinimler', 'Training requirements'],
    ['1500', 'Yasal ve Mevzuatla İlgili Gereksinimler', 'Legal and regulatory requirements'],
    ['1600', 'Lojistik Destek ile İlgili Gereksinimler', 'Logistics support requirements'],
    ['1700', 'Diğer Gereksinimler', 'Other requirements'],
    ['1800', 'Paketleme Gereksinimleri', 'Packaging requirements'],
  ].map(([code, tr, en]) => ({ code, tr, en }));
}

export const numberingGroups = { system: groups(false), component: groups(true) };

const invalid = (message = 'Geçersiz numaralandırma ayarı.') =>
  Object.assign(new Error(message), { status: 400, code: 'TDK28_INVALID' });
const defaults = { mode: 'existing', level: 'system', componentCode: '', group: '0200' };
const codePattern = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;

function groupCode(level, value) {
  const code = typeof value === 'string' && value.trim();
  if (!code || (!numberingGroups[level].some((g) => g.code === code) && !/^02\d{2}$/.test(code)))
    throw invalid('Geçersiz TDK 28 gereksinim grubu.');
  return code;
}

export function normalizeNumbering(value) {
  if (value === undefined) return { ...defaults };
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Object.hasOwn(value, 'mode') ||
    Object.keys(value).some((k) => !Object.hasOwn(defaults, k))
  )
    throw invalid();
  const { mode, level = 'system', componentCode = '', group = '0200' } = value;
  if (
    !['existing', 'tdk28'].includes(mode) ||
    !['system', 'component'].includes(level) ||
    typeof componentCode !== 'string'
  )
    throw invalid();
  const code = componentCode.trim().toUpperCase();
  if ((code || (mode === 'tdk28' && level === 'component')) && !/^[A-Z0-9]{1,16}$/.test(code))
    throw invalid('KE kodu A–Z ve 0–9 kullanılarak 1–16 karakter olmalıdır.');
  return { mode, level, componentCode: level === 'component' ? code : '', group: groupCode(level, group) };
}

export function tdk28Prefix(projectCode, numbering, { test = false, group } = {}) {
  const policy = normalizeNumbering(numbering);
  if (group !== undefined && (test || policy.mode !== 'tdk28'))
    throw invalid('Grup yalnızca TDK 28 ile oluşturulan yeni gereksinimler için seçilebilir.');
  if (policy.mode !== 'tdk28') return null;
  const project = typeof projectCode === 'string' && projectCode.trim().replace(/^EH-/i, '');
  if (!project || !codePattern.test(project)) throw invalid('Geçerli bir proje kodu gerekir.');
  const parts = ['EH', project];
  if (policy.level === 'component') parts.push(policy.componentCode);
  if (!test) parts.push(group === undefined ? policy.group : groupCode(policy.level, group));
  const prefix = parts.join('-');
  if (prefix.length + 4 > TEXT_ID_MAX_LENGTH) throw invalid('TDK 28 kimliği çok uzun.');
  return prefix;
}

// Caller has already checked write access. Read only the policy of that document
// inside the project transaction, including on deployments without a cover row.
export async function nextTdk28Ids(tx, pid, doc, { count = 1, test = false, group } = {}) {
  if (!Number.isSafeInteger(count) || count < 0) throw invalid();
  if (!count) return [];
  const [schema] = await tx.$queryRaw`SELECT to_regclass('"DocumentWordCover"') IS NOT NULL AS ready`;
  const [row] = schema.ready
    ? await tx.$queryRaw`
        SELECT c."wordCover"->'numbering' AS numbering, p."codePrefix"
        FROM "DocumentWordCover" c JOIN "Document" d ON d.id = c."documentId"
        JOIN "Project" p ON p.id = d."projectId"
        WHERE d.id = ${doc.id} AND d."projectId" = ${pid} AND c."wordCover" ? 'numbering'`
    : [];
  const prefix = tdk28Prefix(row?.codePrefix, row?.numbering, { test, group });
  if (!prefix) return null;

  // Use the same atomic counter as manual registrations and legacy writers.
  // PRJ-P-0300-035 must never seed PRJ-P. Scan only on first use or a collision.
  const ids = await reserveSeries(tx, pid, prefix, count);
  if (!test) await insertUsedIdentifiers(tx, pid, 'tdk28_requirement', ids);
  return ids;
}

async function reserveSeries(tx, pid, prefix, count, retry = true) {
  let last = await bumpCounter(tx, pid, prefix, count);
  if (last === null) {
    await ensureIdentifierBackfill(tx, pid);
    const seed = await seedForPrefix(tx, pid, prefix, { exactThreeDigits: true });
    await createCounter(tx, pid, prefix, seed);
    last = await bumpCounter(tx, pid, prefix, count);
  }
  if (last === null || last > 999)
    throw Object.assign(new Error('TDK 28 numara serisi doldu.'), { status: 409, code: 'TDK28_EXHAUSTED' });
  const ids = Array.from({ length: count }, (_, i) => prefix + '-' + String(last - count + 1 + i).padStart(3, '0'));
  // A restore or external import can leave an existing counter behind. Check
  // the entire batch before claiming anything, then repair that counter once.
  const inserted = await tx.$executeRaw`
    WITH wanted(v) AS (SELECT unnest(${ids}::text[])), occupied AS (
      SELECT 1 FROM "UsedIdentifier" JOIN wanted ON value = v WHERE "projectId" = ${pid} AND kind = 'text_id'
      UNION ALL SELECT 1 FROM "Requirement" JOIN wanted ON text_id = v WHERE "projectId" = ${pid}
      UNION ALL SELECT 1 FROM "TestCase" JOIN wanted ON text_id = v WHERE "projectId" = ${pid}
      UNION ALL SELECT 1 FROM "GlossaryTerm" JOIN wanted ON text_id = v WHERE "projectId" = ${pid}
    )
    INSERT INTO "UsedIdentifier" ("projectId", kind, value)
    SELECT ${pid}, 'text_id', v FROM wanted WHERE NOT EXISTS (SELECT 1 FROM occupied)
    ORDER BY v ON CONFLICT DO NOTHING`;
  if (inserted === 0 && retry) {
    const seed = await seedForPrefix(tx, pid, prefix, { exactThreeDigits: true });
    // Still holding the counter lock. Discard only this unclaimed range,
    // never a number from the pre-transaction counter.
    if (seed > last - count) {
      await tx.$executeRaw`
        UPDATE "IdCounter" SET value = ${seed}::int
         WHERE "projectId" = ${pid} AND scope = ${prefix} AND value = ${last}::int`;
      return reserveSeries(tx, pid, prefix, count, false);
    }
  }
  if (inserted !== count)
    throw Object.assign(new Error('Numara daha önce kullanılmış.'), { status: 409, code: 'TDK28_CONFLICT' });
  return ids;
}

export async function documentRequirementIds(tx, pid, doc, docType, count = 1, group) {
  return (
    (await nextTdk28Ids(tx, pid, doc, { count, group })) ?? nextDocumentRequirementIds(tx, pid, doc, docType, count)
  );
}

async function hasDeletionTable(db) {
  const [schema] = await db.$queryRaw`SELECT to_regclass('"Tdk28DeletedRequirement"') IS NOT NULL AS ready`;
  return schema.ready;
}

export async function rememberRequirement(tx, id) {
  if (await hasDeletionTable(tx)) await tx.$executeRaw`SELECT gitsis_tdk28_remember(${id})`;
}

// Read only after document authorization. Keep these rows out of live node,
// approval, copy and coverage queries. Never fetch the old item body or title.
export async function readDeletedRequirements(db, doc, reqTypes, clearance, visibleNodes = []) {
  if (!reqTypes?.length || !(await hasDeletionTable(db))) return [];
  const level = Math.min(clearance ?? 1, currentClearance() ?? 1);
  const rows = await db.$queryRaw`
    SELECT m.text_id, m."parentNodeId", m."sortKey", 'Silindi' AS label
      FROM "Tdk28DeletedRequirement" m
      JOIN "Document" d ON d.id = m."documentId"
      LEFT JOIN "Requirement" r ON r.id = m."requirementId"
     WHERE d.id = ${doc.id} AND d."projectId" = ${doc.projectId}
       AND d."clearanceLevel" <= ${level} AND m."clearanceLevel" <= ${level}
       AND m.type = ANY(${reqTypes}::text[])
       AND (r.id IS NULL OR (r."projectId" = d."projectId" AND r."deletedAt" IS NOT NULL
            AND r."clearanceLevel" <= ${level} AND r.type = ANY(${reqTypes}::text[])))
     ORDER BY m."parentNodeId" NULLS FIRST, m."sortKey" COLLATE "C", m.text_id`;
  if (!rows.length) return [];
  const visible = new Set(visibleNodes.filter((n) => n.documentId === doc.id).map((n) => n.id));
  return rows.map((row) => ({ ...row, parentNodeId: visible.has(row.parentNodeId) ? row.parentNodeId : null }));
}
