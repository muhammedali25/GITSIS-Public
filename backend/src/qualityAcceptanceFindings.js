import { acceptanceComparison } from './qualityAcceptance.js';
import { detectLanguage, RULE_BY_ID } from './quality.js';
import { currentClearance } from './access.js';
import { currentModel } from './dataModel.js';

const rule = RULE_BY_ID.get('QA-TEST-CRITERIA');

function messages(data) {
  const { requirement, testcase, required, expected, step, isSuspect } = data;
  return {
    tr:
      `${requirement} (${required}) ve ${testcase} (${step}. adım, ${expected}) uyuşmuyor. ${rule.explanation.tr}` +
      (isSuspect ? ' Bağlantı şüpheli, güncelliğini kontrol edin.' : ''),
    en:
      `${requirement} (${required}) and ${testcase} (step ${step}, ${expected}) disagree. ${rule.explanation.en}` +
      (isSuspect ? ' The link is suspect and may be out of date.' : ''),
  };
}

// Read-time only. A stored finding on one endpoint could expose its peer to
// another reader, and would not expire when only that peer or the link changed.
export async function linkedAcceptanceFindings(db, pid, types, items, settings, query = {}) {
  const config = settings.rules[rule.id];
  const severity = config?.severity || rule.severity;
  const linkTypes = currentModel().verificationLinkTypes;
  if (
    !settings.enabled ||
    config?.enabled === false ||
    !items.length ||
    !linkTypes.length ||
    !types.requirement.size ||
    !types.testcase.size ||
    query.status === 'waived' ||
    (query.entityType && !['requirement', 'testcase'].includes(query.entityType)) ||
    (query.ruleId && query.ruleId !== rule.id) ||
    (query.severity && query.severity !== severity)
  )
    return [];

  const scoped = { requirement: new Map(), testcase: new Map() };
  for (const { entityType, row } of items) scoped[entityType].set(row.id, row);
  const reqIds = query.entityType === 'testcase' ? [] : [...scoped.requirement.keys()];
  const testIds = query.entityType === 'requirement' ? [] : [...scoped.testcase.keys()];
  const level = currentClearance() ?? 1;
  const documentId = query.documentId || null;
  // Both endpoints and the edge must still be readable. Only the anchor
  // belongs to the requested document, since tests often live in another one.
  const links = await db.$queryRaw`
    SELECT l.id, l."fromId", l."toId", l."isSuspect", r.version AS rv, t.version AS tv
    FROM "TraceabilityLink" l
    JOIN "Requirement" r ON r.id = l."fromId" AND r."projectId" = l."projectId"
    JOIN "TestCase" t ON t.id = l."toId" AND t."projectId" = l."projectId"
    WHERE l."projectId" = ${pid} AND l.type = ANY(${linkTypes}::text[])
      AND l."clearanceLevel" <= ${level} AND r."clearanceLevel" <= ${level} AND t."clearanceLevel" <= ${level}
      AND r."deletedAt" IS NULL AND t."deletedAt" IS NULL
      AND r.type = ANY(${[...types.requirement]}::text[]) AND t.type = ANY(${[...types.testcase]}::text[])
      AND (r.id = ANY(${reqIds}::text[]) OR t.id = ANY(${testIds}::text[]))
      AND (${documentId}::text IS NULL OR EXISTS (
        SELECT 1 FROM "DocumentNode" n
        JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
        WHERE n."documentId" = ${documentId} AND n."projectId" = l."projectId"
          AND n."clearanceLevel" <= ${level} AND d."clearanceLevel" <= ${level}
          AND ((n."requirementId" = r.id AND r.id = ANY(${reqIds}::text[]))
            OR (n."testCaseId" = t.id AND t.id = ANY(${testIds}::text[])))))
    ORDER BY l.id`;

  async function peers(model, kind, ids, field) {
    const missing = [...new Set(ids.filter((id) => !scoped[kind].has(id)))];
    if (!missing.length) return scoped[kind];
    const rows = await model.findMany({
      where: { projectId: pid, id: { in: missing }, type: { in: [...types[kind]] }, clearanceLevel: { lte: level } },
      select: { id: true, version: true, text_id: true, title: true, [field]: true },
    });
    const all = new Map(scoped[kind]);
    for (const row of rows) all.set(row.id, row);
    return all;
  }
  const [requirements, tests] = await Promise.all([
    peers(
      db.requirement,
      'requirement',
      links.map((l) => l.fromId),
      'description',
    ),
    peers(
      db.testCase,
      'testcase',
      links.map((l) => l.toId),
      'steps',
    ),
  ]);
  const compare = acceptanceComparison();
  const findings = [];
  for (const link of links) {
    const req = requirements.get(link.fromId);
    const test = tests.get(link.toId);
    if (req?.version !== link.rv || test?.version !== link.tv) continue;
    const entityType = query.entityType || (scoped.requirement.has(req.id) ? 'requirement' : 'testcase');
    const row = entityType === 'requirement' ? req : test;
    if (!scoped[entityType].has(row.id)) continue;
    const conflict = compare(req, test);
    if (!conflict) continue;
    const data = { ...conflict, requirement: req.text_id, testcase: test.text_id, isSuspect: link.isSuspect };
    const localized = messages(data);
    const lang = settings.language === 'auto' ? detectLanguage(req.description) : settings.language;
    findings.push({
      id: `criteria:${link.id}`,
      ruleId: rule.id,
      severity,
      advisory: true,
      waived: false,
      entityType,
      entityId: row.id,
      code: row.text_id,
      title: row.title,
      itemVersion: row.version,
      start: 0,
      end: 0,
      excerpt: `${data.required} / ${data.expected}`,
      data,
      message: localized[lang],
      suggestion: rule.suggestion[lang],
      messages: localized,
      suggestions: rule.suggestion,
    });
  }
  return findings;
}
