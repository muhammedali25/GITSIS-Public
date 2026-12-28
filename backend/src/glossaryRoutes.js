// ============================================================================
//  glossaryRoutes.js — Asama 6 (IP-6.7): sozluk entegrasyonu.
//    GET /api/projects/:pid/glossary-usage/occurrences?entityType=&id=   tek oge
//    GET /api/projects/:pid/glossary-usage/occurrences?documentId=       belge (oge basina)
//    GET /api/projects/:pid/glossary-usage/terms/:termId                 "kullanildigi yerler"
//    GET /api/projects/:pid/glossary-usage/counts                        her terimin gectigi oge sayisi
//    GET /api/projects/:pid/glossary-usage/unused                        hic gecmeyen terimler
//    GET /api/projects/:pid/glossary-usage/candidates?minCount=3         sozlukte olmayan aday terimler
//    GET /api/projects/:pid/glossary-usage/abbreviations?documentId=     belgenin kisaltma listesi
//  Konumlar ogenin DUZ METNINDEDIR (richText.richPlainText; arayuz ayni duz
//  metin uzerinden vurgular). Yalniz gorunur + okunabilir ogeler taranir
//  (gizlilik SQL'de, tip izni loadScopeItems ile).
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, assertUuid } from './chainCommon.js';
import { userPermissions, permits } from './permissions.js';
import { richPlainText } from './richText.js';
import { abbreviationKey, compileTerms, matchTerms, undefinedCandidates, abbreviationOf } from './glossaryMatch.js';
import { loadScopeItems } from './qualityRoutes.js';
import { currentClearance } from './access.js';
import {
  abbreviationHeading,
  abbreviationPlainText,
  definedTerms,
  glossaryIndex,
  isDefinition,
} from './abbreviationReview.js';
import { readWordCover } from './wordCover.js';
import { readEntries } from './documentAbbreviations.js';

const SCAN_MAX = 20_000;
const SCAN_STEP = 200;

async function readPerms(req) {
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, 'read')) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return perms;
}

async function loadTerms(pid) {
  const rows = await prisma.glossaryTerm.findMany({
    where: { projectId: pid, deletedAt: null },
    select: { id: true, text_id: true, term: true, definition: true },
    orderBy: [{ term: 'asc' }, { id: 'asc' }],
  });
  return rows;
}

const termView = (t) => {
  const { abbreviation, expansion } = abbreviationOf(t.term);
  return {
    id: t.id,
    code: t.text_id,
    term: t.term,
    abbreviation,
    expansion,
    definition: richPlainText(t.definition || '').slice(0, 2000),
  };
};

function occurrencesOf(it, compiled) {
  const text = glossaryText(it);
  return { text, occ: matchTerms(text, compiled) };
}

function glossaryText(it) {
  return it.entityType === 'documentNode'
    ? abbreviationPlainText(it.row.body || '')
    : richPlainText(it.row.description || '');
}

// The counts, the usage window and the unused list share this rule: of overlapping terms the longest wins.
// The glossary page asks for the counts on every visit, so other requests run between the steps.
async function scanItems(items, terms, visit) {
  const compiled = compileTerms(terms);
  for (const [i, it] of items.entries()) {
    if (i && i % SCAN_STEP === 0) await new Promise((resolve) => setImmediate(resolve));
    visit(it, occurrencesOf(it, compiled).occ);
  }
}

async function usageCounts(items, terms) {
  const counts = {};
  await scanItems(items, terms, (_it, occ) => {
    for (const id of new Set(occ.map((o) => o.termId))) counts[id] = (counts[id] || 0) + 1;
  });
  return counts;
}

// Only independent prose blocks. Linked items are already counted by loadScopeItems.
async function glossaryItems(pid, perms, documentId, local, declared, generated) {
  const limit = documentId ? 50_000 : SCAN_MAX;
  const items = await loadScopeItems(prisma, pid, perms, { documentId, limit });
  const level = currentClearance() ?? 1;
  const nodes = await prisma.documentNode.findMany({
    where: {
      projectId: pid,
      ...(documentId && { documentId }),
      document: { projectId: pid, clearanceLevel: { lte: level } },
      clearanceLevel: { lte: level },
      kind: { in: documentId ? ['text', 'clause', 'heading'] : ['text', 'clause'] },
      requirementId: null,
      testCaseId: null,
    },
    select: {
      id: true,
      documentId: true,
      kind: true,
      parentNodeId: true,
      heading: true,
      body: true,
      attributes: true,
      document: { select: { code: true, title: true } },
    },
    orderBy: [{ documentId: 'asc' }, { sortKey: 'asc' }, { id: 'asc' }],
    take: limit,
  });
  const heading = documentId && abbreviationHeading(nodes, await readWordCover(prisma, documentId));
  for (const { document, attributes, ...row } of nodes) {
    // A generated definition is not a use of itself. Respect the exact same
    // visibility filter as prose, and never parse an author's custom block as ours.
    if (attributes?.abbreviationList === true) {
      const entries = readEntries(row);
      if (entries) {
        if (generated && entries.length) generated.set(row.id, { body: row.body, entries });
        for (const { term, meaning } of entries)
          if (local && isDefinition(term, meaning)) local.set(abbreviationKey(term), { term, meaning });
        continue;
      }
    }
    if (heading && (row.id === heading.id || row.parentNodeId === heading.id)) {
      for (const key of definedTerms(row.body)) declared.add(abbreviationKey(key));
      continue;
    }
    items.push({
      entityType: 'documentNode',
      row: { ...row, body: row.heading || row.body, text_id: document.code, title: document.title },
    });
  }
  return items;
}

/** Belgenin kisaltma listesi: belgede gecen ve sozlukte tanimli kisaltmalar (alfabetik). */
export async function documentAbbreviations(
  pid,
  perms,
  documentId,
  { review = false, automaticOnly = false, occurrences = false, renderedBlocks } = {},
) {
  const terms = await loadTerms(pid);
  const local = new Map();
  const declared = new Set();
  const generated = renderedBlocks && new Map();
  const items = await glossaryItems(pid, perms, documentId, local, declared, generated);
  // Count document-only definitions without inserting them into the project
  // glossary result. Shared terms have priority for overlapping matches.
  const compiled = compileTerms([
    ...terms,
    ...Array.from(local, ([key, row]) => ({ id: 'local:' + key, term: row.term })),
  ]);
  const used = new Map();
  const byId = new Map(terms.map((t) => [t.id, t]));
  const highlights = [];
  const sources = new Map();
  const scan = (text, id) => {
    const hits = matchTerms(text, compiled);
    for (const o of hits) {
      used.set(o.termId, (used.get(o.termId) || 0) + 1);
      if (occurrences && byId.has(o.termId)) {
        const abbr = abbreviationOf(o.term).abbreviation;
        if (!abbr) continue;
        const key = abbreviationKey(abbr);
        if (!sources.has(key)) sources.set(key, new Set());
        sources.get(key).add(id);
      }
    }
    return hits;
  };
  for (const it of items) {
    const hits = scan(glossaryText(it), it.row.id);
    if (it.entityType === 'documentNode') continue;
    if (it.row.title) scan(it.row.title, it.row.id);
    if (occurrences)
      highlights.push(
        occurrenceItem(
          it,
          hits.filter((o) => byId.has(o.termId)),
        ),
      );
  }
  const glossary = [...used.keys()]
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((t) => ({ ...termView(t), count: used.get(t.id) }))
    .sort((a, b) => a.term.localeCompare(b.term, 'tr'));
  // The live Word placeholder and the usage panel share this projection. Keep
  // ordinary glossary rows unchanged; only the abbreviation table uses overrides.
  const definitions = glossaryIndex(terms, new Set(glossary.map((t) => abbreviationKey(t.abbreviation || t.term))));
  const byKey = new Map();
  for (const t of glossary) {
    const key = abbreviationKey(t.abbreviation || t.term);
    if (!t.abbreviation && !local.has(key)) continue;
    const meanings = definitions.get(key);
    const expansion = meanings?.size === 1 ? [...meanings][0] : '';
    const count = (byKey.get(key)?.count ?? 0) + t.count;
    byKey.set(key, { abbreviation: t.abbreviation || t.term, expansion, count });
  }
  for (const [key, { term, meaning }] of local) {
    const count = (byKey.get(key)?.count ?? 0) + (used.get('local:' + key) ?? 0);
    byKey.set(key, { abbreviation: term, expansion: meaning, count });
  }
  const abbreviations = [...byKey.values()].sort((a, b) => a.abbreviation.localeCompare(b.abbreviation, 'tr'));
  if (generated) {
    for (const [id, block] of generated) {
      const complete = block.entries.every(({ term, meaning }) => {
        const row = byKey.get(abbreviationKey(term));
        return row?.abbreviation === term && row.expansion === meaning;
      });
      if (complete) renderedBlocks.set(id, block.body);
    }
  }
  if (automaticOnly || occurrences) {
    // The original paragraph/table already displays local entries. Only add
    // unambiguous new rows; never repeat or replace the author's prose.
    const automatic = abbreviations.filter((a) => {
      const key = abbreviationKey(a.abbreviation);
      return a.expansion && !declared.has(key) && !local.has(key);
    });
    if (occurrences)
      return {
        items: highlights,
        terms: glossary,
        automaticAbbreviations: automatic.map((a) => ({
          ...a,
          sources: [...sources.get(abbreviationKey(a.abbreviation))],
        })),
        definedAbbreviations: [...new Set([...declared, ...local.keys()])],
      };
    return { abbreviations: automatic };
  }
  if (!review) return { abbreviations, glossary };
  const reviewCandidates = undefinedCandidates(
    items.map((it) => ({ id: it.row.id, text: glossaryText(it) })),
    terms,
    { singleAbbreviations: true },
  )
    .filter(({ candidate }) => !local.has(abbreviationKey(candidate)))
    .map(({ candidate, count }) => ({ candidate, count }));
  return { abbreviations, glossary, reviewCandidates };
}

function occurrenceItem(it, hits) {
  return {
    entityType: it.entityType,
    entityId: it.row.id,
    code: it.row.text_id,
    version: it.row.version,
    occurrences: hits.map(({ termId, start, end, matched, kind }) => ({ termId, start, end, matched, kind })),
  };
}

export function glossaryUsageRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/glossary-usage/occurrences',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      if (req.query.documentId) {
        const id = String(req.query.documentId);
        assertUuid(id, 'documentId');
        const doc = await prisma.document.findFirst({
          where: { id, projectId: pid, clearanceLevel: { lte: currentClearance() ?? 1 } },
          select: { id: true },
        });
        if (!doc) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
        return res
          .set('Cache-Control', 'no-store')
          .json(await documentAbbreviations(pid, perms, id, { occurrences: true }));
      }
      const terms = await loadTerms(pid);
      const compiled = compileTerms(terms);
      const byId = new Map(terms.map((t) => [t.id, t]));
      const entityType = String(req.query.entityType || '');
      const id = String(req.query.id || '');
      if (!['requirement', 'testcase'].includes(entityType))
        throw bad('entityType requirement | testcase ya da documentId gerekli.', 400, 'VALIDATION');
      assertUuid(id, 'id');
      const items = await loadScopeItems(prisma, pid, perms, { items: [{ entityType, id }] });
      if (!items.length) throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
      const usedTerms = new Set();
      const out = items.map((it) => {
        const { occ } = occurrencesOf(it, compiled);
        for (const o of occ) usedTerms.add(o.termId);
        return occurrenceItem(it, occ);
      });
      res.json({
        items: out,
        terms: [...usedTerms].map((id) => termView(byId.get(id))),
      });
    }),
  );

  r.get(
    '/glossary-usage/terms/:termId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const t = await prisma.glossaryTerm.findFirst({ where: { id: String(req.params.termId), projectId: pid } });
      if (!t) throw bad('Terim bulunamadı.', 404, 'NOT_FOUND');
      const terms = await loadTerms(pid);
      const usedIn = [];
      await scanItems(await glossaryItems(pid, perms), terms, (it, occ) => {
        const count = occ.filter((o) => o.termId === t.id).length;
        if (count)
          usedIn.push({
            entityType: it.entityType,
            ...(it.entityType === 'documentNode' && { documentId: it.row.documentId }),
            entityId: it.row.id,
            code: it.row.text_id,
            title: it.row.title || '',
            count,
          });
      });
      res.json({ term: termView(t), usedIn, total: usedIn.length });
    }),
  );

  r.get(
    '/glossary-usage/counts',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const items = await glossaryItems(pid, perms);
      const counts = await usageCounts(items, await loadTerms(pid));
      res.set('Cache-Control', 'no-store').json({ counts, scannedItems: items.length });
    }),
  );

  r.get(
    '/glossary-usage/unused',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const terms = await loadTerms(pid);
      const items = await glossaryItems(pid, perms);
      const counts = await usageCounts(items, terms);
      const unused = terms.filter((t) => !counts[t.id]).map(termView);
      res.json({ unused, total: unused.length, scannedItems: items.length });
    }),
  );

  r.get(
    '/glossary-usage/candidates',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const minCount = Math.min(Math.max(Number.parseInt(req.query.minCount, 10) || 3, 2), 100);
      const terms = await loadTerms(pid);
      const items = await glossaryItems(pid, perms);
      const codeOf = new Map(items.map((it) => [it.row.id, it.row.text_id]));
      const list = undefinedCandidates(
        items.map((it) => ({ id: it.row.id, text: glossaryText(it) })),
        terms,
        { minCount },
      ).map((c) => ({ ...c, items: c.items.map((id) => ({ id, code: codeOf.get(id) })) }));
      res.json({ candidates: list, minCount, scannedItems: items.length });
    }),
  );

  r.get(
    '/glossary-usage/abbreviations',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const documentId = String(req.query.documentId || '');
      assertUuid(documentId, 'documentId');
      const doc = await prisma.document.findFirst({ where: { id: documentId, projectId: pid }, select: { id: true } });
      if (!doc) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      res.json(await documentAbbreviations(pid, perms, documentId, { review: true }));
    }),
  );

  return r;
}
