import { actorOf, audit, bad } from './chainCommon.js';
import { assertEditableMany } from './editLocks.js';
import { registerTextId, ensureIdentifierBackfill, validateClientTextId } from './idGen.js';
import { readWordCover, writeCoverRevision } from './wordCover.js';
import { keyAfter, sequentialKeys, isValidSortKey } from './sortKey.js';
import { purposeCatalog } from './purposeCatalog.js';
import { setVersionMeta } from './versionMeta.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { tadCategoryPairs } from './tadCategoryPairs.js';

const problem = (message) => bad(message, 409, 'TAD_CATEGORY');
const parts = ['donanim', 'yazilim', 'diger'];
const cat = (row) => row?.attributes?.tadCategory;
const roles = (number, code, role) => (role === 'prep' ? { number, role } : { number, code, role });
const missing = () => problem('Test Tanımları ve Test Hazırlıkları başlıklarını kontrol edin.');

export function tadPrefix(projectCode, documentCode) {
  const project = String(projectCode || '')
    .trim()
    .toUpperCase()
    .replace(/^EH-/, '');
  const doc = String(documentCode || 'TAD')
    .trim()
    .toUpperCase();
  const prefix = doc.startsWith('EH-') ? doc : ['EH', project, doc].filter(Boolean).join('-');
  validateClientTextId(prefix + '-100');
  return prefix;
}

// Test IDs are permanent. A block has 99 case slots, even after a move or
// deletion. The project transaction and the global registry also cover imports.
export async function nextTadId(tx, doc, parentNodeId) {
  const cover = await readWordCover(tx, doc.id);
  if (cover.purposeKey !== 'tdk21') return null;
  const parent =
    parentNodeId &&
    (await tx.documentNode.findFirst({
      where: { documentId: doc.id, projectId: doc.projectId, id: parentNodeId, kind: 'heading' },
    }));
  const group = cat(parent);
  if (group?.role !== 'cases') throw problem('Önce testin ekleneceği kategoriyi seçin.');
  return reserveTadCase(tx, doc, group);
}

async function reserveTadCase(tx, doc, group) {
  const prefix = group.code.slice(0, group.code.lastIndexOf('-'));
  const ids = Array.from({ length: 99 }, (_, i) => prefix + '-' + (group.number + i + 1));
  await ensureIdentifierBackfill(tx, doc.projectId);
  const used = await tx.usedIdentifier.findMany({
    where: { projectId: doc.projectId, kind: 'text_id', value: { in: ids } },
    select: { value: true },
  });
  const taken = new Set(used.map((r) => r.value));
  for (const id of ids) if (!taken.has(id) && (await registerTextId(tx, doc.projectId, id))) return id;
  throw bad('Bu kategoride 99 test numarası kullanıldı. Yeni bir kategori ekleyin.', 409, 'TAD_CATEGORY_FULL');
}

// A duplicate has a new document code. Do not let its categories allocate
// identifiers in the source document's series. Pair by category, not title.
export async function copyTadGroups(tx, doc, nodes, ids) {
  const pairs = tadCategoryPairs(nodes);
  if (!pairs) throw missing();
  const result = new Map();
  if (!pairs.size && ids?.durumlar && ids.ortak) {
    const cases = nodes.find((n) => n.id === ids.durumlar && n.parentNodeId === ids.tanimlar);
    const prep = nodes.find((n) => n.id === ids.ortak && n.parentNodeId === ids.hazirlik);
    if (cases && prep) pairs.set(100, { cases, prep });
  }
  if (!pairs.size) return result;
  const project = await tx.project.findUnique({ where: { id: doc.projectId }, select: { codePrefix: true } });
  const prefix = tadPrefix(project.codePrefix, doc.code);
  for (const [number, pair] of pairs) {
    const code = validateClientTextId(prefix + '-' + number);
    if (!(await registerTextId(tx, doc.projectId, code))) throw problem('Kopyanın kategori kodu kullanımda.');
    for (const role of ['prep', 'cases']) result.set(pair[role].id, { tadCategory: roles(number, code, role) });
  }
  for (const n of nodes) {
    if (!n.testCase) continue;
    const parent = result.get(n.parentNodeId)?.tadCategory;
    if (parent?.role !== 'cases') throw missing();
    result.set(n.id, { textId: await reserveTadCase(tx, doc, parent) });
  }
  return result;
}

async function afterLast(tx, doc, parentNodeId) {
  const [row] = await tx.$queryRaw`SELECT MAX("sortKey" COLLATE "C") AS last FROM "DocumentNode"
      WHERE "documentId" = ${doc.id} AND "parentNodeId" = ${parentNodeId}`;
  const key = keyAfter(row.last);
  if (!isValidSortKey(key)) throw problem('Bu başlık altında yeni bir konum açılamadı.');
  return key;
}

export async function createTadCategoryTx(tx, req, doc, input) {
  // Preserve untranslated cover fields when binding the first author-created category.
  const stored = await tx.documentWordCover.findUnique({ where: { documentId: doc.id } });
  const cover = stored?.wordCover;
  const ids = cover?.purposeNodes;
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  if (cover?.purposeKey !== 'tdk21' || !ids?.ortak || !ids.hazirlik || !ids.tanimlar) throw missing();
  const awaitingFirst = input.append && !Object.hasOwn(ids, 'durumlar');
  if (!title || title.length > 450 || /\p{Cc}/u.test(title))
    throw bad('Kategori adı 1–450 karakter olmalıdır.', 400, 'INVALID_FIELD');
  const pid = doc.projectId;
  const actor = actorOf(req);
  const headings = await tx.documentNode.findMany({
    where: { projectId: pid, documentId: doc.id, kind: 'heading', parentNodeId: { in: [ids.tanimlar, ids.hazirlik] } },
  });
  const cases = headings.find((n) => n.id === ids.durumlar && n.parentNodeId === ids.tanimlar);
  const prep = headings.find((n) => n.id === ids.ortak && n.parentNodeId === ids.hazirlik);
  if (!prep || (!cases && !awaitingFirst)) throw missing();
  const pairs = tadCategoryPairs(headings);
  if (!pairs || (pairs.size && pairs.get(cat(cases)?.number)?.prep.id !== prep.id)) throw missing();
  if (awaitingFirst) {
    const parent = await tx.documentNode.findFirst({
      where: { id: ids.tanimlar, projectId: pid, documentId: doc.id, kind: 'heading' },
      select: { id: true },
    });
    if (!parent) throw missing();
  }
  // A pre-existing, untagged 4.1 keeps its heading and its own 100 series.
  const keepOriginal = input.append && Boolean(cases) && !cat(cases);
  const number = input.number ?? Math.max(keepOriginal ? 100 : 0, ...pairs.keys()) + 100;
  if (!Number.isSafeInteger(number) || number < 100 || number > 99900 || number % 100)
    throw problem('Kategori numarası 100’ün pozitif katı olmalıdır.');
  if (pairs.has(number)) {
    const { cases: match, prep: preparation } = pairs.get(number);
    if (input.code && cat(match).code !== input.code) throw problem('Kategori kimlikleri uyuşmuyor.');
    const children = await tx.documentNode.findMany({
      where: { documentId: doc.id, parentNodeId: preparation.id, kind: 'heading' },
      orderBy: { sortKey: 'asc' },
    });
    return {
      id: match.id,
      prepId: preparation.id,
      number,
      code: cat(match).code,
      childIds: children.map((c) => c.id),
      nodeIds: [],
    };
  }
  const first = !cat(cases);
  const project = await tx.project.findUnique({ where: { id: pid }, select: { codePrefix: true } });
  const base = first ? tadPrefix(project.codePrefix, doc.code) : cat(cases).code.split('-').slice(0, -1).join('-');
  async function reserveCategory(value, explicitCode) {
    const id = validateClientTextId(explicitCode || base + '-' + value);
    if (!id?.endsWith('-' + value)) throw problem('Kategori kimliği ile numarası uyuşmuyor.');
    if (!(await registerTextId(tx, pid, id))) throw problem('Kategori numarası projede daha önce kullanılmış.');
    return id;
  }
  const code = await reserveCategory(number, input.code);
  const nodeIds = [];
  const newHeading = async (parentNodeId, sortKey, heading, group) => {
    const row = await tx.documentNode.create({
      data: {
        projectId: pid,
        documentId: doc.id,
        clearanceLevel: doc.clearanceLevel,
        kind: 'heading',
        parentNodeId,
        sortKey,
        heading,
        createdBy: actor,
        ...(group && { attributes: { tadCategory: group } }),
      },
    });
    nodeIds.push(row.id);
    return row.id;
  };
  const en = cover.language === 'en';
  const defaultPrep = purposeCatalog.tdk21.sections.find((s) => s.key === 'ortak')[en ? 'en' : 'tr'];
  const prepTitle = input.prepTitle?.trim() || (en ? title + ' – Preparations' : title + ' için Hazırlıklar');
  if (prepTitle.length > 500) throw problem('Hazırlık başlığı çok uzun.');
  let id, prepId, childIds;
  if (first) {
    const affected = [cases?.id ?? ids.tanimlar, prep.id];
    await assertEditableMany(tx, 'documentNode', affected, actor);
    if ((await changeRequestBlockedIds(tx, pid, 'documentNode', affected)).size)
      throw problem('İmzalanmış başlıklar için önce değişiklik talebi açın.');
    // Only the untouched preparation placeholder follows a newly authored first category.
    // The project transaction rolls back both reservations if the append fails.
    const originalNumber = keepOriginal ? 100 : number;
    const originalCode = keepOriginal ? await reserveCategory(originalNumber) : code;
    for (const [n, role, heading] of [
      [cases, 'cases', title],
      [prep, 'prep', prepTitle],
    ]) {
      if (!n) continue;
      await setVersionMeta(tx, { itemId: n.id, actor, note: 'TAD test kategorisi oluşturuldu.' });
      await tx.documentNode.update({
        where: { id: n.id },
        data: {
          ...(((!input.append && !input.preserveHeadings) ||
            (awaitingFirst && role === 'prep' && n.heading === defaultPrep)) && { heading }),
          attributes: { ...n.attributes, tadCategory: roles(originalNumber, originalCode, role) },
          version: { increment: 1 },
        },
      });
    }
  }
  if (first && !keepOriginal) {
    if (awaitingFirst) {
      id = await newHeading(ids.tanimlar, await afterLast(tx, doc, ids.tanimlar), title, roles(number, code, 'cases'));
      await writeCoverRevision(tx, doc.id, stored.revision, {
        ...cover,
        purposeNodes: { ...ids, durumlar: id },
      });
    } else id = cases.id;
    prepId = prep.id;
    childIds = parts.map((k) => ids[k]);
  } else {
    id = await newHeading(ids.tanimlar, await afterLast(tx, doc, ids.tanimlar), title, roles(number, code, 'cases'));
    prepId = await newHeading(
      ids.hazirlik,
      await afterLast(tx, doc, ids.hazirlik),
      prepTitle,
      roles(number, code, 'prep'),
    );
    const keys = sequentialKeys(parts.length);
    childIds = [];
    for (const [i, key] of parts.entries()) {
      const s = purposeCatalog.tdk21.sections.find((s) => s.key === key);
      childIds.push(await newHeading(prepId, keys[i], en ? s.en : s.tr));
    }
  }
  await audit(tx, pid, {
    actor,
    entityType: 'spec-document',
    entityId: doc.id,
    action: 'DOCUMENT_OUTLINE_APPEND',
    clearanceLevel: doc.clearanceLevel,
    textId: doc.code,
    newValue: JSON.stringify({ id, prepId, number, code }),
    message: 'Test kategorisi ve hazırlık başlıkları oluşturuldu (' + code + ').',
  });
  return { id, prepId, code, number, nodeIds, childIds };
}

// Opening a legacy document never changes its tree. An existing test can
// change position without changing the ID used in requirements or test runs.
export async function tadParentTx(tx, req, doc, requested, { create = false } = {}) {
  const cover = await readWordCover(tx, doc.id);
  if (cover.purposeKey !== 'tdk21') return requested;
  if (!cover.purposeNodes?.durumlar) throw problem('Önce Test Tanımları altında kategori ekleyin.');
  const id = requested || cover.purposeNodes?.durumlar;
  const parent = id && (await tx.documentNode.findFirst({ where: { id, documentId: doc.id, kind: 'heading' } }));
  if (!parent || parent.parentNodeId !== cover.purposeNodes?.tanimlar) throw problem('Bir test kategorisi seçin.');
  if (cat(parent)?.role === 'cases') return id;
  if (id !== cover.purposeNodes.durumlar) throw problem('Önce Test Tanımları altında kategori ekleyin.');
  if (create) await createTadCategoryTx(tx, req, doc, { title: parent.heading, preserveHeadings: true });
  return id;
}
