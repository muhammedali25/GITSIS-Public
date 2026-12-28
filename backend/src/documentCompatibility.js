import { createHash } from 'node:crypto';
import { actorOf, assertPerm, audit, auditValue, bad, projectTx, wrap } from './chainCommon.js';
import { currentClearance } from './access.js';
import { analyseCompatibility } from './compatibilityAnalysis.js';
import { wordCoverState, writeCoverRevision } from './wordCover.js';
import { publicationFieldLabels, wordPublicationIssues } from './wordPublicationValidation.js';
import { purposeCatalog } from './purposeCatalog.js';
import { formatsForKinds, validPeriod } from './tdkExtensions.js';

const root = '/document-compatibility';
const stale = () => bad('Doküman veya eşleme değişti. Önizlemeyi yenileyin.', 409, 'COMPATIBILITY_STALE');
const invalid = () => bad('Şablon, dil veya başlık eşlemesi geçersiz.', 400, 'COMPATIBILITY_INVALID');
const forbidden = () => bad('Yalnızca doküman sahibi dönüşümü onaylayabilir.', 403, 'COMPATIBILITY_OWNER');
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('base64url');
const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

function choicesFor(type, doc, counts) {
  if (!type || doc.cloudUrl || doc.euroOfficeHash || ['text', 'cloud'].includes(type.authoringPurpose)) return [];
  const { requirements, tests } = counts;
  if (requirements || tests) return formatsForKinds(requirements > 0, tests > 0);
  // A prose-only design or analysis can use a structured template. An empty
  // requirements/test draft must not be classified as prose because it is empty.
  if (
    ['requirement', 'test', 'mixed'].includes(type.authoringPurpose) ||
    (!type.authoringPurpose && type.nodeKinds.some((k) => ['requirement', 'testItem'].includes(k)))
  )
    return [];
  return formatsForKinds(false, false);
}

// One project snapshot. Never present a visible subset as the whole document.
// Count inaccessible nodes before projecting any item codes, headings or owners.
async function inventory(db, req, docs, types, maxNodes, withTitles = false) {
  if (!docs.length) return [];
  const pid = req.params.pid;
  const ids = docs.map((d) => d.id);
  const level = currentClearance() ?? 1;
  const meta = await db.$queryRaw`
    SELECT d.id, u.name AS "ownerName", p."archivedAt", p.name AS "projectName", c."wordCover" AS cover,
      q.stage, (q.pending IS NOT NULL OR q."approvedAt" IS NOT NULL OR q."publishedAt" IS NOT NULL OR
        q."baselineId" IS NOT NULL OR q."sourceHash" IS NOT NULL) AS frozen,
      EXISTS (SELECT FROM "DocumentPendingChange" pc WHERE pc."documentId"=d.id AND pc.status='pending') AS pending,
      (SELECT ar.id FROM "DocumentApprovalRound" ar WHERE ar."documentId"=d.id AND ar.status='open'
        ORDER BY ar.no DESC LIMIT 1) AS "openRoundId"
    FROM "Document" d JOIN "Project" p ON d."projectId"=p.id
    LEFT JOIN "User" u ON u.id=d."ownerId"
    LEFT JOIN "DocumentWordCover" c ON c."documentId"=d.id
    LEFT JOIN "QdmsProcess" q ON q."documentId"=d.id
    WHERE d."projectId"=${pid} AND d.id=ANY(${ids}::text[]) AND d."clearanceLevel"<=${level}
      AND (q."documentId" IS NULL OR (q."projectId"=${pid} AND q."clearanceLevel"<=${level}))
      AND NOT EXISTS (
        SELECT FROM "DocumentNode" n
        LEFT JOIN "Requirement" r ON r.id=n."requirementId"
        LEFT JOIN "TestCase" t ON t.id=n."testCaseId"
        WHERE n."documentId"=d.id AND (
          n."clearanceLevel">${level} OR n."projectId"<>d."projectId" OR
          (n."requirementId" IS NOT NULL AND (r."projectId" IS DISTINCT FROM d."projectId" OR
            (r."deletedAt" IS NULL AND (r."clearanceLevel">${level} OR NOT (r.type=ANY(${types.req}::text[])))))) OR
          (n."testCaseId" IS NOT NULL AND (t."projectId" IS DISTINCT FROM d."projectId" OR
            (t."deletedAt" IS NULL AND (t."clearanceLevel">${level} OR NOT (t.type=ANY(${types.test}::text[]))))))
        )
      )`;
  const byId = new Map(meta.map((m) => [m.id, m]));
  const visible = docs.filter((d) => !d.cloudUrl && byId.has(d.id));
  const kinds = await db.documentType.findMany({
    where: { projectId: pid, key: { in: [...new Set(visible.map((d) => d.typeKey))] } },
    select: {
      key: true,
      shortCode: true,
      name: true,
      role: true,
      authoringPurpose: true,
      nodeKinds: true,
      idPrefix: true,
    },
  });
  const typeByKey = new Map(kinds.map((t) => [t.key, t]));
  const item = {
    select: {
      id: true,
      clearanceLevel: true,
      text_id: true,
      type: true,
      version: true,
      updatedAt: true,
      ...(withTitles && { title: true }),
    },
  };
  const groups = new Map(visible.map((d) => [d.id, []]));
  const rows = await db.documentNode.findMany({
    where: {
      projectId: pid,
      documentId: { in: [...groups.keys()] },
      AND: [
        { OR: [{ requirementId: null }, { requirement: { type: { in: types.req }, deletedAt: null } }] },
        { OR: [{ testCaseId: null }, { testCase: { type: { in: types.test }, deletedAt: null } }] },
      ],
    },
    select: {
      id: true,
      documentId: true,
      parentNodeId: true,
      sortKey: true,
      kind: true,
      clearanceLevel: true,
      heading: true,
      updatedAt: true,
      version: true,
      requirementId: true,
      testCaseId: true,
      requirement: { select: { ...item.select, plannedVerificationMethod: true } },
      testCase: item,
    },
    orderBy: [{ sortKey: 'asc' }, { id: 'asc' }],
  });
  for (const n of rows) groups.get(n.documentId).push(n);
  return visible.map((doc) => {
    const nodes = groups.get(doc.id);
    const type = typeByKey.get(doc.typeKey);
    const m = byId.get(doc.id);
    const cover = m.cover || { format: '', language: 'tr' };
    const counts = { requirements: 0, tests: 0, headings: 0 };
    for (const n of nodes) {
      if (n.requirement) counts.requirements++;
      if (n.testCase) counts.tests++;
      if (n.kind === 'heading') counts.headings++;
    }
    const isOwner = Boolean(doc.ownerId && doc.ownerId === actorOf(req) && req.projectAccess?.memberId);
    const formats = choicesFor(type, doc, counts);
    const freeDocument = Boolean(doc.euroOfficeHash || type?.authoringPurpose === 'text');
    let reason = null;
    if (cover.purposeKey) reason = 'Dokümanın amacı zaten belirlenmiş.';
    else if (freeDocument)
      reason = 'Serbest dokümanlara burada şablon uygulanmaz. İçeriği Doküman Haritası’ndan açabilirsiniz.';
    else if (m.archivedAt) reason = 'Arşivdeki proje değiştirilemez.';
    else if (
      doc.approvalCompletedAt ||
      doc.status === 'approved' ||
      ['approved', 'publishing', 'published'].includes(m.stage)
    )
      reason = 'Onaylı sürüm korunur. Değişiklik için yeni taslak sürümü açın.';
    else if (doc.status !== 'draft' || m.frozen || (m.stage && m.stage !== 'draft'))
      reason = 'Doküman işlemde veya kilitli. Süreci dokümandan inceleyin ve düzenlenebilir taslakla devam edin.';
    else if (m.pending) reason = 'Önce bekleyen değişiklikler karara bağlanmalı.';
    else if (nodes.length > maxNodes) reason = 'Doküman boyutu güvenli önizleme sınırını aşıyor.';
    else if (counts.requirements && counts.tests)
      reason = 'Gereksinimler ve testler aynı dokümanda. Uygun tek bir şablon yok.';
    else if (!formats.length) reason = 'Bu içerik için uygun bir şablon belirlenemedi.';
    else if (!doc.ownerId) reason = 'Önce bir doküman sahibi atanmalı.';
    else if (!isOwner) reason = 'Yalnızca doküman sahibi onaylayabilir.';
    // For a legacy draft the owner may inspect the template first. No write
    // token is issued until the original round has been explicitly withdrawn.
    const canPrepare = !reason && !!m.openRoundId && !m.stage;
    if (!reason && m.openRoundId) reason = 'Açık onay turu var. Şablonu uygulamak için önce turu geri çekin.';
    const document = {
      id: doc.id,
      code: doc.code,
      title: doc.title,
      status: m.stage || doc.status,
      ownerName: m.ownerName,
      isOwner,
      versionLabel: doc.versionLabel,
      purposeKey: cover.purposeKey || null,
      format: cover.format || '',
      language: cover.language || 'tr',
      ...counts,
      blockedReason: reason,
      ...(freeDocument && !cover.purposeKey && { freeDocument }),
      canApply: !reason,
      ...(canPrepare && { prepareRoundId: m.openRoundId }),
    };
    return { doc, type, nodes, cover, formats, document, projectName: m.projectName };
  });
}

// Use only visible, live endpoints. In storage Verifies runs from the
// requirement to its verifying test, Satisfies from parent to child.
async function evidence(db, pid, nodes, types) {
  const ids = nodes.flatMap((n) => (n.requirementId ? [n.requirementId] : n.testCaseId ? [n.testCaseId] : []));
  const links = ids.length
    ? await db.traceabilityLink.findMany({
        where: { projectId: pid, OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] },
        select: { id: true, fromId: true, toId: true, type: true, isSuspect: true },
        orderBy: { id: 'asc' },
      })
    : [];
  const endpoints = [...new Set(links.flatMap((l) => [l.fromId, l.toId]))];
  const visible = async (model, allowed) =>
    new Set(
      endpoints.length
        ? (
            await model.findMany({
              where: { projectId: pid, id: { in: endpoints }, type: { in: allowed }, deletedAt: null },
              select: { id: true },
            })
          ).map((x) => x.id)
        : [],
    );
  const requirements = await visible(db.requirement, types.req);
  const tests = await visible(db.testCase, types.test);
  const linkedRequirementIds = new Set(),
    verifiedRequirementIds = new Set(),
    linkedTestIds = new Set();
  const included = [];
  for (const l of links) {
    if (!requirements.has(l.fromId)) continue;
    if (l.type === 'Verifies' && tests.has(l.toId)) {
      verifiedRequirementIds.add(l.fromId);
      linkedTestIds.add(l.toId);
    } else if (l.type === 'Satisfies' && requirements.has(l.toId)) {
      linkedRequirementIds.add(l.fromId);
      linkedRequirementIds.add(l.toId);
    } else continue;
    included.push(l);
  }
  return { linkedRequirementIds, verifiedRequirementIds, linkedTestIds, links: included };
}

function checkRequest(body, apply) {
  const keys = ['format', 'language', 'mapping'];
  if (apply) keys.push('token', 'confirm');
  if (
    !record(body) ||
    Object.keys(body).some((k) => !keys.includes(k)) ||
    typeof body.format !== 'string' ||
    !Object.hasOwn(purposeCatalog, body.format) ||
    !['tr', 'en'].includes(body.language) ||
    (body.mapping !== undefined && !record(body.mapping))
  )
    throw invalid();
  if (apply && body.confirm !== true)
    throw bad('Doküman sahibinin açık onayı gerekiyor.', 400, 'COMPATIBILITY_CONFIRM');
  if (apply && typeof body.token !== 'string') throw stale();
}

function validateMapping(mapping, format, nodes) {
  const keys = new Set(purposeCatalog[format].sections.map((s) => s.key));
  const ids = new Set(nodes.filter((n) => n.kind === 'heading').map((n) => n.id));
  const used = new Set();
  for (const [key, id] of Object.entries(mapping || {})) {
    if (!keys.has(key) || (id !== null && (!ids.has(id) || used.has(id)))) throw invalid();
    if (id !== null) used.add(id);
  }
}

function projectRow(entry) {
  const { document, doc, type, nodes, cover, formats } = entry;
  if (document.purposeKey) {
    // Check only the template and cover, with the same live Turkish name as publicationCover.
    // Project field labels only after whole-document access has been checked in inventory.
    const selected = { ...cover, language: document.language };
    if (selected.language === 'tr') selected.projectName = entry.projectName;
    const issues = wordPublicationIssues(doc, selected);
    return {
      ...document,
      recommendation: null,
      choices: [],
      warnings: [],
      missingCover: publicationFieldLabels(issues, 'tr'),
    };
  }
  const { recommendation, choices, warnings } = analyseCompatibility({
    doc,
    type,
    nodes,
    cover,
    formats,
    language: document.language,
  });
  return { ...document, recommendation, choices, warnings };
}

// Follow the same outline and nearest linked ancestor as tdkPurpose.purposeBody.
// An unlinked subheading is retained under its mapped parent. Root items have
// no section assignment. Never infer a destination from an item's text or ID.
async function rehearsalRows(nodes, sections) {
  // The document router mounts these routes, so resolve its outline helper at request time.
  const { buildOutline } = await import('./specDocuments.js');
  const linked = new Map(sections.filter((s) => s.nodeId).map((s) => [s.nodeId, s.key]));
  const path = [];
  const rows = [];
  for (const node of buildOutline(nodes)) {
    path.length = node.depth;
    const parent = path.at(-1);
    const headingId = node.kind === 'heading' ? node.id : (parent?.headingId ?? null);
    const sectionKey = linked.get(node.id) ?? parent?.sectionKey ?? null;
    path.push({ headingId, sectionKey });
    const item = node.kind === 'requirement' ? node.requirement : node.kind === 'testItem' ? node.testCase : null;
    if (item) rows.push({ nodeId: node.id, code: item.text_id, title: item.title, headingId, sectionKey });
  }
  return rows;
}

async function preview(db, req, api, apply) {
  const { pid, docId } = req.params;
  const { format, language, mapping } = req.body;
  await assertPerm(req, 'read');
  const doc = await api.loadDocument(pid, docId, db);
  if (!doc.ownerId || actorOf(req) !== doc.ownerId || !req.projectAccess?.memberId) throw forbidden();
  const types = await api.readableTypes(req, db);
  const state = await wordCoverState(db, req, doc, types);
  const [entry] = await inventory(db, req, [doc], types, api.maxNodes, true);
  if (!entry) throw bad('Dokümana erişilemiyor.', 403, 'COMPATIBILITY_DENIED');
  const row = projectRow(entry);
  const { nodes, formats, type } = entry;
  const { wordCover: cover, revision } = state.row;
  if (!row.canApply && (apply || !row.prepareRoundId)) throw bad(row.blockedReason, 409, 'COMPATIBILITY_LOCKED');
  if (!formats.includes(format) || !state.view.formats.includes(format)) throw invalid();
  validateMapping(mapping, format, nodes);
  const scope = await evidence(db, pid, nodes, types);
  const analysis = analyseCompatibility({ doc, type, nodes, cover, formats, language, format, mapping, ...scope });
  const { sections, headings, missingCover, numberingWarnings, linkWarnings, warnings } = analysis;
  const purposeNodes = Object.fromEntries(sections.filter((s) => s.nodeId != null).map((s) => [s.key, s.nodeId]));
  validateMapping(purposeNodes, format, nodes);
  // Report template conflicts before the owner decides whether to close a round.
  // This exception is restricted to the read-only preview. The token stays null.
  const roundPreview = !!row.prepareRoundId && !apply;
  let blockedReason = roundPreview && state.row.ready ? null : state.blocked?.message || row.blockedReason || null;
  if (!blockedReason && cover.format && cover.format !== format && Object.keys(cover.details || {}).length)
    blockedReason =
      'Önceki şablona ait dolu alanlar var. Mevcut şablonu seçin veya Kapak Bilgileri’nde alanları inceleyin.';
  if (!blockedReason && format === 'tdk38' && !validPeriod(cover.details || {}))
    blockedReason = 'Önce Kapak Bilgileri’nde TDK 38 rapor dönemini belirleyin.';
  if (
    !blockedReason &&
    cover.language !== language &&
    (cover.documentTitle || cover.projectName || Object.keys(cover.details || {}).length)
  )
    blockedReason = 'Kapak bilgileri başka bir dilde kayıtlı. Önce kayıtlı dili ve içeriği inceleyin.';
  const canWithdraw = roundPreview && !blockedReason;
  if (roundPreview) blockedReason ||= row.blockedReason;
  const canApply = !roundPreview && !blockedReason;
  // Recomputed inside the lock. A token is tied to the actor, data versions,
  // selected language, catalog, inspected links and every resulting heading ID.
  const token = canApply
    ? digest([
        pid,
        docId,
        actorOf(req),
        state.view.revision,
        revision,
        type,
        doc.typeKey,
        doc.title,
        nodes,
        scope.links,
        format,
        language,
        sections,
        missingCover,
        numberingWarnings,
        linkWarnings,
        warnings,
      ])
    : null;
  if (!apply)
    return {
      document: row,
      token,
      format,
      language,
      sections,
      headings,
      rehearsalRows: await rehearsalRows(nodes, sections),
      missingCover,
      numberingWarnings,
      linkWarnings,
      warnings,
      canApply,
      ...(roundPreview && { canWithdraw }),
      blockedReason,
    };
  if (!canApply) throw bad(blockedReason, 409, 'COMPATIBILITY_LOCKED');
  if (req.body.token !== token) throw stale();
  await api.loadDocumentForWrite(pid, docId, req, db);
  await api.assertNarrativeEditable(db, pid, doc);

  // This is the only write to the source model. Never move or create a node,
  // rewrite its text/ID or touch links, published copies or comment anchors.
  const next = { ...cover, format, language, purposeKey: format, purposeNodes };
  await writeCoverRevision(db, docId, revision, next);
  const linkedHeadings = Object.keys(purposeNodes).length;
  await audit(db, pid, {
    action: 'DOCUMENT_UPDATE',
    entityType: 'spec-document',
    entityId: docId,
    textId: doc.code,
    actor: actorOf(req),
    field: 'purposeKey',
    clearanceLevel: Math.max(
      doc.clearanceLevel,
      ...nodes.map((n) =>
        Math.max(n.clearanceLevel, n.requirement?.clearanceLevel || 1, n.testCase?.clearanceLevel || 1),
      ),
    ),
    oldValue: auditValue({ format: cover.format, language: cover.language, revision }),
    newValue: auditValue({ purposeKey: format, language, linkedHeadings, revision: revision + 1, preview: token }),
    message: 'Doküman sahibi şablon eşlemesini onayladı. ' + format.toUpperCase() + ' · ' + linkedHeadings + ' başlık.',
  });
  return { documentId: docId, purposeKey: format, linkedHeadings };
}

export function mountCompatibilityRoutes(router, api) {
  router.get(
    root,
    wrap(async (req, res) => {
      const { pid } = req.params;
      await assertPerm(req, 'read');
      const documents = await projectTx(
        pid,
        async (db) => {
          const types = await api.readableTypes(req, db);
          const docs = await db.document.findMany({
            where: { projectId: pid },
            orderBy: [{ code: 'asc' }, { id: 'asc' }],
          });
          const entries = await inventory(db, req, docs, types, api.maxNodes);
          return entries.map(projectRow);
        },
        'RepeatableRead',
      );
      res.set('Cache-Control', 'no-store').json({ documents });
    }),
  );
  router.post(
    root + '/:docId/preview',
    wrap(async (req, res) => {
      checkRequest(req.body, false);
      const result = await projectTx(req.params.pid, (db) => preview(db, req, api, false), 'RepeatableRead');
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );
  router.post(
    root + '/:docId/apply',
    wrap(async (req, res) => {
      checkRequest(req.body, true);
      const { pid } = req.params;
      const result = await projectTx(pid, (tx) =>
        api.withDocumentWriter(tx, req, pid, (db, fresh) => preview(db, fresh, api, true)),
      );
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );
}
