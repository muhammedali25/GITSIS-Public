// ============================================================================
//  glossaryRoutes.js — Asama 6 (IP-6.7): sozluk entegrasyonu.
//    GET /api/projects/:pid/glossary-usage/occurrences?entityType=&id=   tek oge
//    GET /api/projects/:pid/glossary-usage/occurrences?documentId=       belge (oge basina)
//    GET /api/projects/:pid/glossary-usage/terms/:termId                 "kullanildigi yerler"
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
import { compileTerms, matchTerms, undefinedCandidates, abbreviationOf } from './glossaryMatch.js';
import { loadScopeItems } from './qualityRoutes.js';

const SCAN_MAX = 20_000;

async function readPerms(req) {
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, 'read')) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return perms;
}

async function loadTerms(pid) {
  const rows = await prisma.glossaryTerm.findMany({
    where: { projectId: pid },
    select: { id: true, text_id: true, term: true, definition: true },
    orderBy: { term: 'asc' },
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
  const text = richPlainText(it.row.description || '');
  return { text, occ: matchTerms(text, compiled) };
}

/** Belgenin kisaltma listesi: belgede gecen ve sozlukte tanimli kisaltmalar (alfabetik). */
export async function documentAbbreviations(pid, perms, documentId) {
  const terms = await loadTerms(pid);
  const compiled = compileTerms(terms);
  const items = await loadScopeItems(prisma, pid, perms, { documentId });
  const nodes = await prisma.documentNode.findMany({
    where: { projectId: pid, documentId, kind: { in: ['text', 'clause'] } },
    select: { body: true },
  });
  const used = new Map();
  const scan = (text) => {
    for (const o of matchTerms(text, compiled)) used.set(o.termId, (used.get(o.termId) || 0) + 1);
  };
  for (const it of items) scan(richPlainText(it.row.description || ''));
  for (const n of nodes) scan(richPlainText(n.body || ''));
  const byId = new Map(terms.map((t) => [t.id, t]));
  const glossary = [...used.keys()]
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((t) => ({ ...termView(t), count: used.get(t.id) }))
    .sort((a, b) => a.term.localeCompare(b.term, 'tr'));
  const abbreviations = glossary
    .filter((t) => t.abbreviation)
    .map((t) => ({ abbreviation: t.abbreviation, expansion: t.expansion || t.definition, count: t.count }))
    .sort((a, b) => a.abbreviation.localeCompare(b.abbreviation, 'tr'));
  return { abbreviations, glossary };
}

export function glossaryUsageRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/glossary-usage/occurrences',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const terms = await loadTerms(pid);
      const compiled = compileTerms(terms);
      const byId = new Map(terms.map((t) => [t.id, t]));
      let items;
      if (req.query.documentId) {
        const documentId = String(req.query.documentId);
        assertUuid(documentId, 'documentId');
        items = await loadScopeItems(prisma, pid, perms, { documentId });
      } else {
        const entityType = String(req.query.entityType || '');
        const id = String(req.query.id || '');
        if (!['requirement', 'testcase'].includes(entityType))
          throw bad('entityType requirement | testcase ya da documentId gerekli.', 400, 'VALIDATION');
        assertUuid(id, 'id');
        items = await loadScopeItems(prisma, pid, perms, { items: [{ entityType, id }] });
        if (!items.length) throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
      }
      const usedTerms = new Set();
      const out = items.map((it) => {
        const { occ } = occurrencesOf(it, compiled);
        for (const o of occ) usedTerms.add(o.termId);
        return {
          entityType: it.entityType,
          entityId: it.row.id,
          code: it.row.text_id,
          version: it.row.version,
          occurrences: occ.map((o) => ({
            termId: o.termId,
            start: o.start,
            end: o.end,
            matched: o.matched,
            kind: o.kind,
          })),
        };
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
      const compiled = compileTerms([t]);
      const items = await loadScopeItems(prisma, pid, perms, { limit: SCAN_MAX });
      const usedIn = [];
      for (const it of items) {
        const { occ } = occurrencesOf(it, compiled);
        if (occ.length)
          usedIn.push({
            entityType: it.entityType,
            entityId: it.row.id,
            code: it.row.text_id,
            title: it.row.title || '',
            count: occ.length,
          });
      }
      res.json({ term: termView(t), usedIn, total: usedIn.length });
    }),
  );

  r.get(
    '/glossary-usage/unused',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const terms = await loadTerms(pid);
      const compiled = compileTerms(terms);
      const items = await loadScopeItems(prisma, pid, perms, { limit: SCAN_MAX });
      const used = new Set();
      for (const it of items) for (const o of occurrencesOf(it, compiled).occ) used.add(o.termId);
      const unused = terms.filter((t) => !used.has(t.id)).map(termView);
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
      const items = await loadScopeItems(prisma, pid, perms, { limit: SCAN_MAX });
      const codeOf = new Map(items.map((it) => [it.row.id, it.row.text_id]));
      const list = undefinedCandidates(
        items.map((it) => ({ id: it.row.id, text: richPlainText(it.row.description || '') })),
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
      res.json(await documentAbbreviations(pid, perms, documentId));
    }),
  );

  return r;
}
