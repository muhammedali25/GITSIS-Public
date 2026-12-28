// Belge bağı proje genelinde izin vermez. Yerleşim değişince de model değişmez.
// Burada yalnız eksik veya kapatılmış kurallar raporlanır. Gerçek uçlar her yazmada
// mapItemLinks.js üzerinden doğrudan belge bağına göre yeniden denetlenir.
import { getModel, REQUIREMENT_TYPE_KEY, TEST_TYPE_KEY, TREE_LINK_TYPE, VERIFICATION_LINK_TYPE } from './dataModel.js';

const traceKinds = ['satisfies', 'derived', 'verifies'];

// The map runs from test document to requirements document. Only exclusive
// node kinds are conclusive. Never infer a direction from counts or labels.
function onlyItemKind(type, purpose, kind, other) {
  const kinds = type?.nodeKinds;
  return (
    (type?.authoringPurpose == null || type.authoringPurpose === purpose) &&
    Array.isArray(kinds) &&
    kinds.includes(kind) &&
    !kinds.includes(other)
  );
}

export async function reversedVerificationTx(tx, pid, from, to) {
  if (!from.typeKey || !to.typeKey || from.typeKey === to.typeKey || from.cloudUrl || to.cloudUrl) return false;
  const types = await tx.documentType.findMany({
    where: { projectId: pid, key: { in: [from.typeKey, to.typeKey] } },
    select: { key: true, nodeKinds: true, authoringPurpose: true },
  });
  return (
    onlyItemKind(
      types.find((t) => t.key === from.typeKey),
      'requirement',
      'requirement',
      'testItem',
    ) &&
    onlyItemKind(
      types.find((t) => t.key === to.typeKey),
      'test',
      'testItem',
      'requirement',
    )
  );
}

export function itemLinkTypeFor(model, kind) {
  if (kind === 'satisfies' || kind === 'derived')
    return model.linkType(TREE_LINK_TYPE)?.isActive && model.treeLinkType === TREE_LINK_TYPE ? TREE_LINK_TYPE : null;
  if (kind === 'verifies') {
    const t = model.linkType(VERIFICATION_LINK_TYPE);
    return t?.isActive && t.countsAsVerification ? t.key : null;
  }
  return null;
}

export function itemRuleEnds(kind) {
  if (kind === 'satisfies' || kind === 'derived')
    return { from: { doc: 'to', kind: 'requirement' }, to: { doc: 'from', kind: 'requirement' } };
  if (kind === 'verifies') return { from: { doc: 'to', kind: 'requirement' }, to: { doc: 'from', kind: 'test' } };
  return null;
}

export async function ensureItemLinkRulesTx(tx, pid, link) {
  const [result] = await ensureRulesForLinksTx(tx, pid, [link]);
  return result;
}

export async function ensureRulesForDocumentTx(tx, pid, documentId) {
  const links = await tx.documentLink.findMany({
    where: {
      projectId: pid,
      kind: { in: traceKinds },
      OR: [{ fromDocumentId: documentId }, { toDocumentId: documentId }],
    },
    select: { kind: true, fromDocumentId: true, toDocumentId: true },
  });
  const results = await ensureRulesForLinksTx(tx, pid, links);
  const missing = results.flatMap((r) => r.missingRules);
  return { added: [], missingRules: [...new Map(missing.map((r) => [r.linkTypeKey, r])).values()] };
}

export async function ensureRulesForLinksTx(tx, pid, links) {
  const results = links.map(() => ({ linkType: null, added: [], disabled: [], missingRules: [], version: null }));
  if (!links.some((l) => itemRuleEnds(l.kind))) return results;
  const model = await getModel(tx, pid);
  const ids = [...new Set(links.flatMap((l) => [l.fromDocumentId, l.toDocumentId]))];
  const visible = new Set(
    (await tx.document.findMany({ where: { projectId: pid, id: { in: ids } }, select: { id: true } })).map((d) => d.id),
  );
  links.forEach(({ kind, fromDocumentId, toDocumentId }, i) => {
    if (!visible.has(fromDocumentId) || !visible.has(toDocumentId) || fromDocumentId === toDocumentId) return;
    const linkTypeKey = itemLinkTypeFor(model, kind);
    if (!linkTypeKey) return;
    const result = results[i];
    result.linkType = linkTypeKey;
    const fromItemType = REQUIREMENT_TYPE_KEY;
    const toItemType = itemRuleEnds(kind).to.kind === 'test' ? TEST_TYPE_KEY : REQUIREMENT_TYPE_KEY;
    if (!model.itemType(fromItemType)?.isActive || !model.itemType(toItemType)?.isActive) return;
    if (model.ruleFor(linkTypeKey, fromItemType, toItemType)) return;
    const pair = { linkTypeKey, fromItemType, toItemType };
    result.missingRules.push(pair);
    const row = model.rules.find(
      (r) =>
        r.linkTypeKey === linkTypeKey && r.fromItemType === fromItemType && r.toItemType === toItemType && !r.allowed,
    );
    if (row)
      result.disabled.push({
        ...pair,
        id: row.id ?? null,
        allowed: false,
        isPrimaryParentRule: !!row.isPrimaryParentRule,
        rank: row.rank ?? 0,
        isSystem: !!row.isSystem,
      });
  });
  return results;
}
