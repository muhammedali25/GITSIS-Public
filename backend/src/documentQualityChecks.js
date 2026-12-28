import { assertPerm, prisma, wrap } from './chainCommon.js';
import { userPermissions } from './permissions.js';
import { collectRichRefs, loadRichContext, resolveFiles } from './richRefs.js';
import { richPlainText } from './richText.js';
import { itemRichHtml } from './tadRich.js';
import { missingFields } from './workflow.js';
import { readWordCover, wordCoverState } from './wordCover.js';
import { publicationFieldLabels, wordPublicationIssues } from './wordPublicationValidation.js';

function empty(text) {
  return !/<img\b/i.test(text || '') && !richPlainText(text || '').replace(/[\s\u200b-\u200d\ufeff]/gu, '');
}

// An advisory check over the same visible outline as the editor. A target
// that is gone and one the reader cannot access have identical output.
export function checkVisibleNodes(nodes, definitions, { items, docs, nodes: targets, files }) {
  const issues = [];
  let missing = 0,
    broken = 0;
  for (const [index, node] of nodes.entries()) {
    const item = node.requirement ?? node.testCase;
    const fields = [];
    const attributes = [];
    if (item) {
      if (!item.title?.trim()) fields.push('title');
      if (empty(item.description)) fields.push('description');
      if (node.testCase && !item.steps?.length) fields.push('steps');
      const type = node.requirement ? 'requirement' : 'testcase';
      for (const def of definitions) {
        if (
          def.required &&
          (def.entityType === 'both' || def.entityType === type) &&
          missingFields(['attr:' + def.key], item).length
        )
          attributes.push(def.label);
      }
    } else if (node.kind === 'heading' && !node.heading?.trim()) fields.push('heading');
    else if (['text', 'clause'].includes(node.kind) && empty(node.body)) fields.push('body');
    const refs = collectRichRefs([node.body, ...itemRichHtml(item)]);
    const unresolved = (ids, map) => [...ids].filter((id) => !map.has(id)).length;
    const links =
      unresolved(refs.itemIds, items) +
      unresolved(refs.docIds, docs) +
      unresolved(refs.nodeIds, targets) +
      unresolved(refs.fileIds, files);
    if (!fields.length && !attributes.length && !links) continue;
    missing += fields.length + attributes.length;
    broken += links;
    issues.push({
      nodeId: node.id,
      position: index + 1,
      code: item?.text_id || node.clauseNo || node.sectionNumber || '',
      fields,
      attributes,
      links,
    });
  }
  return { checked: nodes.length, clean: nodes.length - issues.length, missing, broken, issues };
}

async function coverChecks(req, doc, nodes, readableTypes) {
  const cover = await readWordCover(prisma, doc.id);
  if (!cover.format && !cover.purposeKey) return null;
  try {
    // Cover fields require whole-document clearance. A partial reader can
    // still check their own nodes without learning anything about the cover.
    const { row } = await wordCoverState(prisma, req, doc, await readableTypes(req));
    const selected = { ...row.wordCover };
    if (selected.language === 'tr') {
      const project = await prisma.project.findUniqueOrThrow({ where: { id: doc.projectId }, select: { name: true } });
      selected.projectName = project.name;
    }
    const keys = wordPublicationIssues(doc, selected, { nodes });
    return {
      tr: publicationFieldLabels(keys, 'tr'),
      en: publicationFieldLabels(keys, 'en'),
      abbreviations: keys.includes('abbreviations'),
      coverFields: keys.some((key) => key !== 'abbreviations'),
    };
  } catch (error) {
    if (error.status === 403) return null;
    throw error;
  }
}

export function mountDocumentQualityChecks(router, { loadDocument, loadDocumentNodes, buildOutline, readableTypes }) {
  router.get(
    '/spec-documents/:docId/quality-checks',
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const { pid, docId } = req.params;
      const doc = await loadDocument(pid, docId);
      res.set('Cache-Control', 'no-store');
      if (doc.cloudUrl || doc.euroOfficeHash || doc.euroOfficeFormat === 'xlsx') return res.json({ available: false });
      const perms = await userPermissions(prisma, req);
      // Use the unprojected attributes for required fields. No values leave this handler.
      const nodes = buildOutline(await loadDocumentNodes(req, docId, { forCopy: true }));
      const refs = collectRichRefs(nodes.flatMap((n) => [n.body, ...itemRichHtml(n.requirement ?? n.testCase)]));
      const [context, files, definitions, cover] = await Promise.all([
        loadRichContext(prisma, pid, refs, perms, { withFiles: false }),
        resolveFiles(prisma, pid, refs.fileIds),
        prisma.attributeDefinition.findMany({
          where: { projectId: pid, required: true },
          select: { entityType: true, key: true, label: true, required: true },
        }),
        coverChecks(req, doc, nodes, readableTypes),
      ]);
      res.json({ available: true, ...checkVisibleNodes(nodes, definitions, { ...context.refs, files }), cover });
    }),
  );
}
