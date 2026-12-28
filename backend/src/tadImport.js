import { bad, textToHtml } from './chainCommon.js';
import { normalizeTestDefinition, LIMITS } from './testRuns.js';
import { requestedPurpose } from './documentPurpose.js';
import { applyPurposeTx } from './outlineStart.js';
import { tadDefs, tadHeadings } from './tadFields.js';
import { createTadCategoryTx } from './tadCategories.js';
import { syncTadLinksTx } from './tadLinks.js';
import { isTextIdUsed, registerTextId, validateClientTextId } from './idGen.js';
import { assertNodeKindAllowed } from './specDocuments.js';
import { isValidSortKey, keyBefore } from './sortKey.js';

const columns = {
  inputs: 'test_inputs',
  constraints: 'assumptions_constraints',
  criteria: 'evaluation_criteria',
  expected: 'tad_expected',
  refs: 'tad_refs',
  addressed: 'tad_addressed',
  procedure: 'tad_procedure',
  groups: 'tad_groups',
  stepRefs: 'tad_steprefs',
  ...Object.fromEntries(tadHeadings.map(({ key }) => [key, key])),
};
export function tadAttributes(tad) {
  const attributes = {},
    attributeLabels = {};
  if (tad)
    for (const [k, name] of Object.entries(columns)) {
      let v = tad[k];
      if (k === 'addressed') v = v.join(', ');
      if (k === 'groups' || k === 'stepRefs') v = v.map((r) => r.step + '. ' + (r.ref ?? r.title)).join('\n');
      if (!v) continue;
      attributes[name] = v;
      attributeLabels[name] = tadDefs.find((d) => d.key === name).label;
    }
  return { attributes, attributeLabels };
}

// Blank results are never filled with a fabricated pass criterion. The operator
// may supply missing cells or explicitly confirm a non-numeric source ordinal.
export function repairTad(c, repair) {
  if (
    !c?.tad ||
    !['TEST_STEP_SEQUENCE', 'TAD_INCOMPLETE_STEP', 'TAD_REFERENCE_REVIEW'].includes(c.issue) ||
    !c.steps?.length ||
    !Array.isArray(repair?.cells) ||
    repair.cells.length > LIMITS.steps * 2
  )
    throw bad('Yalnızca eksik TAD alanları tamamlanabilir.', 400, 'INVALID_OP');
  const steps = c.steps.map((s) => ({ ...s }));
  for (const cell of repair.cells) {
    const { step, field, value } = cell ?? {};
    const s = Number.isInteger(step) && steps[step - 1];
    if (
      !Number.isInteger(step) ||
      !s ||
      !['action', 'expected'].includes(field) ||
      s[field] ||
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > LIMITS.stepText ||
      value.includes('\0')
    )
      throw bad('Eksik adım veya sonuç alanını kontrol edin.', 400, 'INVALID_OP');
    s[field] = value.trim();
  }
  if (c.tad.notes.length && repair.useOrder !== true) throw bad('Kaynak sırasını doğrulayın.', 400, 'INVALID_OP');
  if (c.tad.referenceSteps?.length && repair.acceptReferences !== true)
    throw bad('Çapraz başvuruların sabit metin olarak aktarılmasını onaylayın.', 400, 'INVALID_OP');
  if (steps.some((s) => !s.action || !s.expected)) throw bad('Eksik alanların tamamını doldurun.', 400, 'INVALID_OP');
  c.steps = normalizeTestDefinition({ steps }).steps;
  c.tad = { ...c.tad, reviewed: true };
  delete c.issue;
}

export function newTadCandidates(candidates) {
  const seen = new Set(),
    duplicates = new Set();
  for (const { textId } of candidates)
    if (textId) {
      if (seen.has(textId)) duplicates.add(textId);
      seen.add(textId);
    }
  for (const c of candidates) {
    try {
      validateClientTextId(c.textId);
      validateClientTextId(c.tad?.category?.code);
    } catch {
      c.issue = 'TAD_INVALID_ID';
    }
    if (duplicates.has(c.textId)) c.issue = 'REVISION_AMBIGUOUS';
    if (!c.steps.length) c.issue = 'TAD_NO_PROCEDURE';
    if (!c.tad && c.steps.some((s) => !s.action || !s.expected)) c.issue = 'INVALID_TEST_DEFINITION';
    if (c.steps.length > LIMITS.steps) c.issue = 'INVALID_TEST_DEFINITION';
    if (c.title.length > 500 || c.text.length > 20000 || c.textId.length > 120) c.issue = 'INVALID_FIELD';
    if (!c.issue) {
      try {
        normalizeTestDefinition(c);
      } catch {
        c.issue = 'INVALID_TEST_DEFINITION';
      }
    }
    Object.assign(c, tadAttributes(c.tad));
    c.decision = c.issue ? 'reject' : 'requirement';
  }
  return candidates;
}

export const tadPosition = (c) => c.tad?.category?.position ?? 1;
export const tadOutline = (candidates) => candidates[0]?.tad?.outline;

export function syncImportedTadTx(tx, req, pid, testCaseId, candidate, attributes, previousAttributes) {
  if (candidate.tad?.sourceOnly) return { added: [], removed: [] };
  return syncTadLinksTx(tx, req, pid, {
    testCaseId,
    attributes,
    previousAttributes,
    linkCodes: candidate.tad?.links,
    imported: true,
  });
}

export function tadGroup(c, language) {
  const category = c.tad?.category;
  const title = category?.title || (language === 'en' ? 'Test Cases' : 'Test Durumları');
  return { ...category, title };
}

// A source can explicitly label its cases but only give a title to 4.1.
// Infer that missing code once, before allocating any IDs. Never reinterpret
// a saved ID as a move when importing a revision into an existing outline.
export function importedTadGroups(selected, language, categorized) {
  const groups = new Map();
  const prefixes = new Set();
  const blocks = new Map();
  for (const c of selected) {
    const pos = tadPosition(c);
    if (!groups.has(pos)) groups.set(pos, tadGroup(c, language));
    if (!categorized) continue;
    for (const value of [c.tad?.category?.code, c.textId]) {
      const match = /^(.+)-([1-9]\d{2,4})$/.exec(value?.trim() || '');
      if (!match) continue;
      prefixes.add(match[1]);
      const number = Number(match[2]);
      if (number % 100 === 0) continue;
      if (!blocks.has(pos)) blocks.set(pos, new Set());
      blocks.get(pos).add(number - (number % 100));
    }
  }
  if (prefixes.size !== 1) return groups;
  const [prefix] = prefixes;
  const reserved = new Set([...groups.values()].map((group) => group.number).filter(Boolean));
  const counts = new Map();
  for (const values of blocks.values()) for (const n of values) counts.set(n, (counts.get(n) ?? 0) + 1);
  for (const [pos, group] of groups) {
    const values = blocks.get(pos);
    if (group.number || values?.size !== 1) continue;
    const [n] = values;
    if (!reserved.has(n) && counts.get(n) === 1) {
      group.number = n;
      reserved.add(n);
    }
  }
  let next = 100;
  for (const group of groups.values()) {
    if (!group.number) {
      while (reserved.has(next)) next += 100;
      group.number = next;
      next += 100;
    }
    group.code ??= prefix + '-' + group.number;
  }
  return groups;
}

export function tadPrepParents(pair) {
  const [donanim, yazilim, diger] = pair.childIds;
  return { ortak: pair.prepId, donanim, yazilim, diger };
}

// Only add plain source paragraphs below the mapped heading. Never replace
// an authored node (including an empty rich block) or flatten its children.
export async function addTadTextsTx(tx, doc, type, actor, parents, texts, nodes) {
  const added = [];
  for (const [key, value] of Object.entries(texts ?? {})) {
    const parentNodeId = parents[key];
    if (!parentNodeId || !value?.trim()) continue;
    const children = nodes.filter((n) => n.parentNodeId === parentNodeId);
    if (children.some((n) => n.kind !== 'heading')) continue;
    assertNodeKindAllowed(type, 'text');
    const first = children.map((n) => n.sortKey).sort()[0];
    const sortKey = keyBefore(first);
    if (!isValidSortKey(sortKey)) throw bad('Başlık altında yeni bir konum açılamadı.', 409, 'TAD_CATEGORY');
    const node = await tx.documentNode.create({
      data: {
        documentId: doc.id,
        projectId: doc.projectId,
        parentNodeId,
        sortKey,
        kind: 'text',
        body: textToHtml(value),
        createdBy: actor,
        clearanceLevel: doc.clearanceLevel,
      },
    });
    nodes.push(node);
    added.push(node.id);
  }
  return added;
}

export function matchesTadSeries(id, pair, sequentialPrefix) {
  const boundary = id.lastIndexOf('-');
  if (boundary < 1) return false;
  const suffix = id.slice(boundary + 1);
  const prefix = id.slice(0, boundary);
  if (sequentialPrefix) return prefix === sequentialPrefix && /^(?:0[1-9]|[1-9]\d+)$/.test(suffix);
  const n = Number(suffix);
  return (
    /^[1-9]\d{2,4}$/.test(suffix) &&
    pair.code === prefix + '-' + pair.number &&
    n > pair.number &&
    n < pair.number + 100
  );
}

export async function prepareTadOutline(tx, req, doc, type, ctx, candidates, tadNumbering, purposeLanguage) {
  const outline = tadOutline(candidates);
  const language = purposeLanguage === undefined ? (outline?.language ?? 'tr') : purposeLanguage;
  const purpose = requestedPurpose(
    { purposeKey: 'tdk21', purposeLanguage: language, tadNumbering },
    { content: 'test' },
  );
  if (ctx.importCover) Object.assign(purpose.cover, ctx.importCover);
  const ids = new Map();
  for (const row of purpose.plan) {
    const text = outline?.common?.[row.key];
    if (text) row.body = textToHtml(text);
  }
  // The same path as manual creation fills only empty common sections.
  await applyPurposeTx(tx, req, doc, type, purpose, ids);
  const selected = candidates.filter((c) => c.decision === 'requirement');
  const groups = importedTadGroups(selected, language, true);
  const pairs = new Map();
  const reserved = new Set([...groups.values()].map((g) => g.number).filter(Boolean));
  let next = 100;
  for (const [pos, group] of groups) {
    let number = group.number;
    if (!number) {
      while (reserved.has(next)) next += 100;
      number = next;
      next += 100;
    }
    const pair = await createTadCategoryTx(tx, req, doc, { ...group, number });
    pairs.set(pos, pair);
  }
  // Reserve conforming IDs before allocating replacements, irrespective of source order.
  const retained = new Set();
  for (const c of selected) {
    const id = validateClientTextId(c.textId);
    if (!id || !matchesTadSeries(id, pairs.get(tadPosition(c)))) continue;
    if ((await isTextIdUsed(tx, doc.projectId, id)) || !(await registerTextId(tx, doc.projectId, id)))
      throw bad('Test kimliği projede daha önce kullanılmış.', 409, 'TAD_ID_USED');
    retained.add(c.textId);
  }
  // This is a new document. Include generated common paragraphs and paired
  // headings in the same undo manifest and capacity accounting as the tests.
  const nodes = await tx.documentNode.findMany({
    where: { projectId: doc.projectId, documentId: doc.id },
    select: { id: true, parentNodeId: true, kind: true, sortKey: true },
  });
  for (const [pos, pair] of pairs)
    await addTadTextsTx(tx, doc, type, ctx.actor, tadPrepParents(pair), outline?.preparations?.[pos], nodes);
  ctx.nodeIds.push(...nodes.map((n) => n.id));
  return {
    pairs,
    retained,
    headings: nodes.filter((n) => n.kind === 'heading').length,
    texts: nodes.filter((n) => n.kind === 'text').length,
  };
}
