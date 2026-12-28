import { bad } from './chainCommon.js';
import { purposeCatalog } from './purposeCatalog.js';
import { validPeriod } from './tdkExtensions.js';
import { collectTdkData } from './tdkData.js';
import { linkedDocuments } from './documentReferences.js';
import { documentItemRows, documentLevel } from './documentRounds.js';
import { assertClearance } from './access.js';

// Purpose is selected once. Neither section IDs nor catalog text are accepted
// from the client. Older documents may have a manually selected cover only.
export function requestedPurpose(body, custom) {
  const { purposeKey: key, purposeLanguage: language = 'tr', purposePeriod: period } = body;
  if (
    key === undefined &&
    period === undefined &&
    body.purposeLanguage === undefined &&
    body.tadNumbering === undefined
  )
    return null;
  const definition = typeof key === 'string' && Object.hasOwn(purposeCatalog, key) && purposeCatalog[key];
  if (!definition || !custom || definition.content !== custom.content || !['tr', 'en'].includes(language))
    throw bad('Seçilen amaç doküman türüne uygun değil.', 400, 'DOCUMENT_PURPOSE_INVALID');
  if (body.outline !== undefined || (body.status !== undefined && body.status !== 'draft'))
    throw bad('Hazır başlıklar yalnızca yeni bir taslakta kullanılabilir.', 400, 'DOCUMENT_PURPOSE_CONFLICT');
  const cover = { format: key, purposeKey: key, language };
  if (key === 'tdk21') {
    const mode = body.tadNumbering === undefined ? 'categorized' : body.tadNumbering;
    if (!['categorized', 'sequential'].includes(mode))
      throw bad('Test numaralandırma seçimi geçersiz.', 400, 'TAD_NUMBERING');
    // Old clients can still submit "sequential". New TADs always use category series.
    cover.tadNumbering = 'categorized';
  } else if (body.tadNumbering !== undefined)
    throw bad('Test numaralandırma yalnız TAD için kullanılabilir.', 400, 'TAD_NUMBERING');
  if (key === 'tdk38') {
    if (!period || !validPeriod(period))
      throw bad('Rapor döneminin başlangıç ve bitiş tarihlerini kontrol edin.', 400, 'WORD_COVER_PERIOD');
    cover.details = { periodStart: period.periodStart, periodEnd: period.periodEnd };
  } else if (period !== undefined) {
    throw bad('Rapor dönemi yalnızca TDK 38 için kullanılabilir.', 400, 'DOCUMENT_PURPOSE_INVALID');
  }
  const parents = [];
  const plan = definition.sections.map((s) => {
    const parent = s.depth === 1 ? null : parents[s.depth - 2];
    if (!s[language] || parent === undefined) throw new Error('Invalid document purpose outline');
    parents.length = s.depth - 1;
    parents.push(s.key);
    return { key: s.key, title: s[language], parent };
  });
  return { cover, plan };
}

// The immutable mapping is stored alongside the chosen template. It survives
// renaming and reordering a heading and participates in the approval fingerprint.
export async function storePurpose(tx, documentId, cover, ids) {
  const [schema] = await tx.$queryRaw`
    SELECT to_regclass('"DocumentWordCover"') IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM pg_attribute
       WHERE attrelid = to_regclass('"DocumentWordPublication"') AND attname = 'contextScope' AND NOT attisdropped
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conrelid = to_regclass('"DocumentWordCover"') AND conname = 'DocumentWordCover_valid'
         AND strpos(pg_get_constraintdef(oid), ${cover.format}) = 0
    ) AS ready`;
  if (!schema.ready) throw bad('Kurumsal çıktı şablonları için veritabanını güncelleyin.', 503, 'WORD_COVER_SETUP');
  const saved = { ...cover, purposeNodes: Object.fromEntries(ids) };
  await tx.$executeRaw`
    INSERT INTO "DocumentWordCover" ("documentId", "wordCover")
    VALUES (${documentId}, ${JSON.stringify(saved)}::jsonb)`;
  return saved;
}

export function purposeView(cover, nodes) {
  const { purposeKey, purposeNodes, language, details } = cover;
  if (!purposeKey || !Object.hasOwn(purposeCatalog, purposeKey)) return {};
  const visible = new Set(nodes.filter((n) => n.kind === 'heading').map((n) => n.id));
  const waitingForCategory = purposeKey === 'tdk21' && cover.tadNumbering === 'categorized' && !purposeNodes?.durumlar;
  const sections = purposeCatalog[purposeKey].sections;
  return {
    purposeKey,
    purposeLanguage: language,
    ...(purposeKey === 'tdk21' ? { tadNumbering: 'categorized' } : {}),
    purposeGuide: (waitingForCategory ? sections.filter((s) => s.key !== 'durumlar') : sections).map((s) => {
      const id = purposeNodes?.[s.key];
      return {
        ...s,
        nodeId: visible.has(id) ? id : null,
        hasDetail: Boolean(visible.has(id) && s.field && details?.[s.field]?.trim()),
      };
    }),
  };
}

// Called only after the same whole-document access checks as Word preview.
// Keep the large product tree and the history projection off the typing path.
export async function purposeSummary(db, doc, view, perms) {
  const { purposeKey: mode, wordCover: cover } = view;
  if (!mode || !view.formats.includes(mode) || !Object.hasOwn(purposeCatalog, mode))
    throw bad('Bu dokümana bağlı bir amaç bulunamadı.', 409, 'DOCUMENT_PURPOSE_INVALID');
  const level = await documentLevel(db, doc);
  assertClearance(level);
  const { data, scope } = await collectTdkData(db, {
    projectId: doc.projectId,
    documentId: doc.id,
    mode,
    cover,
    level,
    perms,
  });
  const counts = Object.fromEntries(
    Object.entries(data)
      .filter(([, value]) => Array.isArray(value))
      .map(([key, rows]) => [key, rows.length]),
  );
  counts.traces = scope.filter((row) => row.kind === 'link').length;
  if (data.interfaces) {
    for (const kind of ['mechanical', 'electrical', 'data'])
      counts[kind + 'Interfaces'] = data.interfaces.filter((r) => r.kind === kind).length;
  }
  if (['tdk04', 'tdk15', 'tdk21', 'tdk22'].includes(mode)) {
    const items = await documentItemRows(db, doc);
    const testIds = items.filter((item) => item.entityType === 'testcase').map((item) => item.id);
    counts.requirements = items.length - testIds.length;
    counts.tests = testIds.length;
    if (mode === 'tdk22')
      counts.runs = testIds.length
        ? await db.testRun.count({
            where: { projectId: doc.projectId, testCaseId: { in: testIds } },
          })
        : 0;
    counts.references = (
      await linkedDocuments(db, { projectId: doc.projectId, documentId: doc.id, level, perms, countOnly: true })
    ).length;
    // The basic templates produce per-item links, not a graph projection.
    delete counts.traces;
  }
  return {
    purposeKey: mode,
    counts: Object.fromEntries(
      purposeCatalog[mode].sections
        .filter((section) => section.auto && Number.isInteger(counts[section.auto]))
        .map((section) => [section.key, counts[section.auto]]),
    ),
  };
}

// A copy gets its own heading IDs. Do not copy a document number, signatures,
// contract details, or project-specific identifier counters to a new draft.
export async function copyPurpose(tx, source, targetId, nodeMap) {
  if (!source.purposeKey) return;
  const { purposeKey, language } = source;
  const cover = { format: purposeKey, purposeKey, language };
  if (purposeKey === 'tdk21') cover.tadNumbering = 'categorized';
  if (purposeKey === 'tdk38' && validPeriod(source.details))
    cover.details = { periodStart: source.details.periodStart, periodEnd: source.details.periodEnd };
  const ids = Object.entries(source.purposeNodes || {})
    .filter(([, id]) => nodeMap.has(id))
    .map(([key, id]) => [key, nodeMap.get(id)]);
  await storePurpose(tx, targetId, cover, ids);
}
