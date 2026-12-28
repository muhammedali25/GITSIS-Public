// Belge haritası ek bir koşuldur. Çağıran ayrıca uçların okuma ve bağ
// izinlerini, kilitlerini ve etkin veri modeli kuralını denetler.
import { AsyncLocalStorage } from 'node:async_hooks';
import { currentClearance } from './access.js';
import { LINK_TYPE } from './constants.js';

const { SATISFIES, VERIFIES, ASSIGNED_TO } = LINK_TYPE;
const allowed = Object.freeze({ ok: true });
const denied = (code, error) => Object.freeze({ ok: false, code, error });
const missing = denied(
  'DOCUMENT_LINK_REQUIRED',
  'Bu bağlantı için iki maddenin dokümanları arasında doğrudan bir bağlantı gerekir.',
);
const reversed = denied(
  'DOCUMENT_LINK_DIRECTION',
  'Madde bağlantısının yönü doküman haritasındaki bağlantıya uymuyor.',
);
const ambiguous = denied('DOCUMENT_LINK_AMBIGUOUS', 'Doküman haritasında aynı iki doküman birbirinin üstü olamaz.');

/**
 * Her çağrı için en fazla iki sorgu. İki uç da aynı projede, canlı ve görünür
 * olmalı. Tekil Prisma ilişkilerine istek süzgeci kendiliğinden eklenmez.
 * Dönen işlev depolama yönünü denetler, sürükleme yönünü kullanmaz.
 */
export async function loadMapItemLinks(db, pid, ids) {
  const itemIds = [...new Set(ids)];
  const level = currentClearance();
  const scope = { projectId: pid, ...(level == null ? {} : { clearanceLevel: { lte: level } }) };
  const live = { ...scope, deletedAt: null };
  const nodes = itemIds.length
    ? await db.documentNode.findMany({
        where: {
          ...scope,
          document: scope,
          OR: [
            { kind: 'requirement', requirementId: { in: itemIds }, testCaseId: null, requirement: live },
            { kind: 'testItem', testCaseId: { in: itemIds }, requirementId: null, testCase: live },
          ],
        },
        select: { documentId: true, kind: true, requirementId: true, testCaseId: true },
      })
    : [];
  const byItem = new Map();
  for (const node of nodes) {
    const id = node.kind === 'requirement' ? node.requirementId : node.testCaseId;
    // Uç kimlikleri çok biçimli. İki farklı kayda çözülürse yön tahmin etme.
    if (id) byItem.set(id, byItem.has(id) ? null : node);
  }
  const docIds = [...new Set(nodes.map((n) => n.documentId))];
  const links =
    docIds.length > 1
      ? await db.documentLink.findMany({
          where: {
            projectId: pid,
            fromDocumentId: { in: docIds },
            toDocumentId: { in: docIds },
            kind: { in: ['satisfies', 'derived', 'verifies'] },
          },
          select: { fromDocumentId: true, toDocumentId: true, kind: true },
        })
      : [];

  // Doküman okunun ters yönü, veritabanındaki üst → alt madde yönüdür.
  const edges = new Set();
  const key = (from, to, type) => JSON.stringify([from, to, type]);
  for (const { fromDocumentId: from, toDocumentId: to, kind } of links) {
    if (kind === 'satisfies' || kind === 'derived') edges.add(key(to, from, SATISFIES));
    if (kind === 'verifies') edges.add(key(to, from, VERIFIES));
  }
  function matches(from, to, type) {
    return (
      from.kind === 'requirement' &&
      to.kind === (type === VERIFIES ? 'testItem' : 'requirement') &&
      edges.has(key(from.documentId, to.documentId, type))
    );
  }
  return (fromId, toId, type) => {
    if (type === ASSIGNED_TO) return allowed; // Terimler belgeye yerleştirilmez.
    const from = byItem.get(fromId);
    const to = byItem.get(toId);
    if (!from || !to || from.documentId === to.documentId) return missing;
    if (!matches(from, to, type)) return matches(to, from, type) ? reversed : missing;
    if (type === SATISFIES && matches(to, from, type)) return ambiguous;
    return allowed;
  };
}

// Yalnız aynı kilitli toplu yazma sırasında, belge yerleşimi değişmezken
// createTx ve hiyerarşi denetimleri de aynı dizini kullansın. İstekler,
// istemciler veya önizleme ile yazma arasında önbellek paylaşılmaz.
const batch = new AsyncLocalStorage();
export async function withMapItemLinks(db, pid, ids, run) {
  const check = await loadMapItemLinks(db, pid, ids);
  return batch.run({ db, pid, level: currentClearance(), check }, run);
}

export async function assertMapItemLink(db, pid, fromId, toId, type) {
  if (type === ASSIGNED_TO) return;
  const scope = batch.getStore();
  const check =
    scope?.db === db && scope.pid === pid && scope.level === currentClearance()
      ? scope.check
      : await loadMapItemLinks(db, pid, [fromId, toId]);
  const result = check(fromId, toId, type);
  if (!result.ok) throw Object.assign(new Error(result.error), { status: 400, code: result.code });
}
