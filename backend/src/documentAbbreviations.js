import { createHash } from 'node:crypto';
import { actorOf, assertPerm, audit, authorNameOf, bad, prisma, projectTx, wrap } from './chainCommon.js';
import { readOfficeBytes } from './euroOfficeStorage.js';
import { decodeEntities } from './richText.js';
import { readZipEntries } from './zipUtil.js';
import { readWordCover, wordCoverState, writeCoverRevision } from './wordCover.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { assertReviewReasonTx } from './changeNotePolicy.js';
import { scopeReason } from './reason.js';
import { keyAfter, isValidSortKey } from './sortKey.js';
import { cleanRichText } from './sanitize.js';
import { assertDocumentEdit, documentLevel } from './documentRounds.js';
import { permits, userPermissions } from './permissions.js';
import { nextTextIdBatch } from './idGen.js';
import { abbreviationKey } from './glossaryMatch.js';
import { createGlossaryTermTx } from './glossaryWrite.js';
import { xmlEscape } from './xlsxStream.js';

import {
  abbreviationHeading,
  findAbbreviations,
  glossaryIndex,
  isDefinition,
  liveGlossary,
  normalizeMeaning,
  reviewAbbreviations,
} from './abbreviationReview.js';
export { findAbbreviations };
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const invalid = () => bad('Kısaltma ve açılımları kontrol edin.', 400, 'ABBREVIATIONS_INVALID');
const stale = () => bad('Doküman değişti. Kısaltmaları yeniden tarayın.', 409, 'VERSION_CONFLICT');

// Read only the saved body. No revisions, comments, deleted runs, URLs, formula
// expressions, author metadata or arbitrary files are included in the scan.
export function* officeAbbreviationParts(bytes, spreadsheet) {
  for (const entry of readZipEntries(bytes, { maxEntries: 4096 })) {
    if (!(spreadsheet ? /^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/ : /^word\/document\.xml$/).test(entry.name))
      continue;
    const xml = entry.read().toString('utf8');
    let text = '';
    for (const [, value] of xml.matchAll(/<(?:\w+:)?t\b[^>]*>([^<]*)<\/(?:\w+:)?t>|<\/(?:\w+:)?(?:p|si|is|c)>/g)) {
      if (value !== undefined) text += decodeEntities(value);
      else if (text) {
        yield text;
        text = '';
      }
    }
    if (text) yield text;
  }
}

export function abbreviationBody(entries) {
  if (!Array.isArray(entries) || entries.length > 500) throw invalid();
  const seen = new Set();
  const clean = entries
    .map((row) => {
      const term = typeof row?.term === 'string' && row.term.trim().normalize('NFC');
      const meaning = typeof row?.meaning === 'string' && row.meaning.trim();
      if (
        !term ||
        !/^[\p{L}\p{N}][\p{L}\p{N}+._&/-]{0,31}$/u.test(term) ||
        !meaning ||
        meaning.length > 300 ||
        /\p{Cc}/u.test(meaning) ||
        seen.has(term)
      )
        throw invalid();
      seen.add(term);
      return { term, meaning };
    })
    .sort((a, b) => a.term.localeCompare(b.term, 'tr'));
  const body = cleanRichText(
    clean
      .map(({ term, meaning }) => '<p><strong>' + xmlEscape(term) + '</strong> — ' + xmlEscape(meaning) + '</p>')
      .join(''),
  );
  return { clean, body };
}

export function readEntries(node) {
  if (!node?.body) return [];
  // Read the exact text runs before the HTML reader collapses repeated spaces.
  const entries = Array.from(node.body.matchAll(/<p><strong>([^<]+)<\/strong> — ([^<]+)<\/p>/gu), (match) => ({
    term: decodeEntities(match[1]),
    meaning: decodeEntities(match[2]),
  }));
  // A custom paragraph or table now belongs to the writer. Leave it alone,
  // including its formatting, and append new terms in a separate block.
  try {
    return abbreviationBody(entries).body === node.body ? entries : null;
  } catch (error) {
    if (error.code !== 'ABBREVIATIONS_INVALID') throw error;
    return null;
  }
}

const assertOwner = (req, doc) => {
  if (!doc.ownerId || doc.ownerId !== actorOf(req))
    throw bad('Yalnızca doküman sahibi kısaltmaları yönetebilir.', 403, 'DOCUMENT_OWNER_ONLY');
  if (doc.cloudUrl) throw bad('Harici bağlantının içeriği GİTSİS’te saklanmıyor.', 409, 'CLOUD_LINK_ONLY');
};

// Project glossary rows have no document access label. A document grant alone
// is never a project write grant, even when the owner may edit this document.
async function glossaryBlock(db, req, doc) {
  if (!permits(await userPermissions(db, req), 'write')) return 'permission';
  if ((await documentLevel(db, doc)) !== 1) return 'classification';
  const flow = await db.qdmsProcess.findUnique({
    where: { documentId: doc.id },
    select: { projectId: true, clearanceLevel: true },
  });
  if (flow && (flow.projectId !== doc.projectId || flow.clearanceLevel !== 1)) return 'classification';
  return null;
}

// Called only in the document writer's locked project transaction. Re-read the
// catalogue here: two owners may have scanned before either of them saved.
async function syncGlossary(tx, req, doc, entries, expected) {
  const pid = doc.projectId;
  const result = { added: 0, matched: 0, conflicts: [], localOnly: 0, blocked: null };
  if (!entries.length) return result;
  const wanted = new Set(entries.map((entry) => abbreviationKey(entry.term)));
  const index = glossaryIndex(await liveGlossary(tx, pid), wanted);
  // A deleted or renamed suggestion must not be silently recreated from an open dialog.
  if (expected.some((term) => wanted.has(abbreviationKey(term)) && !index.has(abbreviationKey(term))))
    throw bad('Sözlük değişti. Kısaltmaları yeniden tarayın.', 409, 'GLOSSARY_CHANGED');
  const missing = [];
  for (const entry of entries) {
    const choices = index.get(abbreviationKey(entry.term));
    if (!choices) missing.push(entry);
    else if (choices.size === 1 && choices.has(normalizeMeaning(entry.meaning))) result.matched++;
    else result.conflicts.push(entry.term);
  }
  if (!missing.length) return result;
  result.blocked = await glossaryBlock(tx, req, doc);
  if (result.blocked) {
    result.localOnly = missing.length;
    return result;
  }
  const author = await authorNameOf(req, tx);
  const ids = await nextTextIdBatch(tx, pid, 'glossary', false, missing.length);
  for (const [i, entry] of missing.entries()) {
    try {
      await createGlossaryTermTx(tx, req, pid, {
        text_id: ids[i],
        term: entry.term,
        definition: xmlEscape(entry.meaning),
        author,
      });
      result.added++;
    } catch (error) {
      // The catalogue ignores letter case, abbreviations do not: "Bit" and "BIT" are
      // two entries here but one name there. Keep the second in the document only.
      if (error.code !== 'GLOSSARY_TERM_EXISTS') throw error;
      result.conflicts.push(entry.term);
    }
  }
  return result;
}

export function mountAbbreviations(
  r,
  {
    loadDocument,
    loadDocumentForWrite,
    loadDocumentNodes,
    readableTypes,
    assertNarrativeEditable,
    withDocumentWriter,
    updateDocumentNode,
    maxNodes,
  },
) {
  const path = '/spec-documents/:docId/abbreviations';
  async function source(db, req, doc) {
    assertOwner(req, doc);
    await assertPerm(req, 'read');
    const cover = await readWordCover(db, doc.id);
    if (doc.euroOfficeHash || doc.euroOfficeFormat === 'xlsx') {
      const entries = cover.officeAbbreviations || [];
      return {
        native: true,
        entries,
        stamp: hash([doc.id, doc.ownerId, doc.clearanceLevel, doc.euroOfficeFormat, doc.euroOfficeHash, entries]),
      };
    }
    const nodes = await loadDocumentNodes(req, doc.id, { db });
    if (!nodes.length) {
      const type = await db.documentType.findUnique({
        where: { projectId_key: { projectId: doc.projectId, key: doc.typeKey } },
        select: { authoringPurpose: true },
      });
      if (type?.authoringPurpose === 'text') {
        const entries = cover.officeAbbreviations || [];
        return { native: true, entries, stamp: hash([doc.id, doc.ownerId, doc.clearanceLevel, null, entries]) };
      }
    }
    const heading = abbreviationHeading(nodes, cover);
    let block;
    let entries = [];
    for (const n of nodes) {
      if (!heading || n.kind !== 'text' || n.parentNodeId !== heading.id) continue;
      const parsed = n.attributes?.abbreviationList === true && readEntries(n);
      if (parsed && !block) {
        block = n;
        entries = parsed;
      }
    }
    // An empty free-text document stores its first definitions in the cover.
    // Once prose exists, keep them editable until the next explicit owner save.
    const fromCover = !block && !!cover.officeAbbreviations?.length;
    if (fromCover) entries = cover.officeAbbreviations;
    const stamp = hash([
      doc.id,
      doc.ownerId,
      doc.clearanceLevel,
      heading?.id,
      entries,
      nodes
        .map((n) => [n.id, n.version, n.parentNodeId, n.requirement?.version, n.testCase?.version])
        .sort((a, b) => a[0].localeCompare(b[0])),
    ]);
    return { nodes, heading, block, cover, entries, stamp, fromCover };
  }
  r.get(
    path,
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const doc = await loadDocument(pid, docId);
      const state = await source(prisma, req, doc);
      const binding = { purposeNodes: state.cover?.purposeNodes };
      // Match saved template definitions only for readers of the full cover.
      // Do not send any of the other fields or account for hidden values.
      if (state.cover?.details?.kisaltmalar || state.cover?.details?.abbreviations) {
        try {
          const { row } = await wordCoverState(prisma, req, doc, await readableTypes(req));
          binding.details = row.wordCover.details;
        } catch (error) {
          if (error.status !== 403) throw error;
        }
      }
      const officeParts = doc.euroOfficeHash
        ? officeAbbreviationParts(
            await readOfficeBytes(prisma, pid, docId, doc.euroOfficeHash),
            doc.euroOfficeFormat === 'xlsx',
          )
        : null;
      const review = await reviewAbbreviations(prisma, pid, {
        nodes: state.nodes,
        entries: state.entries,
        cover: binding,
        officeParts,
      });
      res.set('Cache-Control', 'no-store').json({
        stamp: state.stamp,
        native: !!state.native,
        entries: state.entries,
        glossaryBlocked: await glossaryBlock(prisma, req, doc),
        ...review,
      });
    }),
  );
  r.put(
    path,
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const { clean, body } = abbreviationBody(req.body?.entries);
      const expected = req.body?.knownTerms ?? [];
      // Do not reinterpret legacy blocks as custom prose when reading them.
      // Require a single, meaningful definition per key on new writes only.
      if (
        !Array.isArray(expected) ||
        expected.length > 500 ||
        expected.some((term) => typeof term !== 'string' || term.length > 64) ||
        clean.some(({ term, meaning }) => !isDefinition(term, meaning)) ||
        new Set(clean.map(({ term }) => abbreviationKey(term))).size !== clean.length
      )
        throw invalid();
      const glossary = await projectTx(pid, (tx) =>
        withDocumentWriter(tx, req, pid, async (_, fresh) => {
          const doc = await loadDocumentForWrite(pid, docId, fresh, tx);
          await assertDocumentEdit(fresh, pid, doc, { db: tx });
          await assertNarrativeEditable(tx, pid, doc);
          const state = await source(tx, fresh, doc);
          if (state.stamp !== req.body.stamp) throw stale();
          const changed = state.fromCover || hash(clean) !== hash(state.entries);
          if ((await changeRequestBlockedIds(tx, pid, 'document', [doc.id])).size)
            throw bad('İmzalı doküman için değişiklik talebi gerekiyor.', 409, 'CHANGE_REQUEST_REQUIRED');
          // Yalnız sözlüğe eklemek dokümanı değiştirmez, gerekçe istemez.
          if (changed) await assertReviewReasonTx(tx, docId);
          const sync = await syncGlossary(tx, fresh, doc, clean, expected);
          if (!changed) return sync;
          const actor = actorOf(fresh);
          if (state.native || state.fromCover) {
            const row = await tx.documentWordCover.findUnique({ where: { documentId: docId } });
            const next = { language: 'tr', format: '', ...row?.wordCover };
            if (state.native) next.officeAbbreviations = clean;
            else delete next.officeAbbreviations;
            await writeCoverRevision(tx, docId, row?.revision ?? 0, next);
          }
          if (state.block) {
            await updateDocumentNode(
              fresh,
              pid,
              state.block.id,
              {
                body,
                expectedVersion: state.block.version,
                changeNote: scopeReason() ?? 'Kısaltmalar güncellendi.',
              },
              { tx, documentId: docId },
            );
          } else if (!state.native && clean.length) {
            const [total] =
              await tx.$queryRaw`SELECT count(*)::int AS n FROM "DocumentNode" WHERE "documentId" = ${docId}`;
            if (total.n + (state.heading ? 1 : 2) > maxNodes) throw invalid();
            async function append(parentNodeId, data) {
              const [end] = await tx.$queryRaw`SELECT MAX("sortKey" COLLATE "C") AS last FROM "DocumentNode"
            WHERE "documentId" = ${docId} AND "parentNodeId" IS NOT DISTINCT FROM ${parentNodeId}::text`;
              const sortKey = keyAfter(end.last);
              if (!isValidSortKey(sortKey)) throw invalid();
              return tx.documentNode.create({
                data: {
                  projectId: pid,
                  documentId: docId,
                  parentNodeId,
                  sortKey,
                  createdBy: actor,
                  clearanceLevel: doc.clearanceLevel,
                  ...data,
                },
              });
            }
            const notes = state.nodes.find((n) => n.id === state.cover.purposeNodes?.notlar && n.kind === 'heading');
            const parent =
              state.heading ??
              (await append(notes?.id ?? null, {
                kind: 'heading',
                heading: state.cover.language === 'en' ? 'Abbreviations' : 'Kısaltmalar',
              }));
            await append(parent.id, { kind: 'text', body, attributes: { abbreviationList: true } });
          }
          await audit(tx, pid, {
            actor,
            action: 'DOCUMENT_UPDATE',
            entityType: 'spec-document',
            entityId: docId,
            textId: doc.code,
            field: 'abbreviations',
            clearanceLevel: doc.clearanceLevel,
            message: 'Kısaltmalar güncellendi (' + clean.length + ').',
          });
          return sync;
        }),
      );
      res.json({ saved: clean.length, glossary });
    }),
  );
}
