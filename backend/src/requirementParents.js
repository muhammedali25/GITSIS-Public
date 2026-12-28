// Kişisel kapsam yalnız satırları sınırlar. Okunabilir üstler başka belgelerde olabilir.
export function myDocuments(projectId, actor) {
  return {
    projectId,
    OR: [
      { ownerId: actor },
      { approverIds: { has: actor } },
      { approvalRounds: { some: { projectId, status: 'open', approverIds: { has: actor } } } },
      // publisherId eklenmez. Yoksa konfigürasyon yöneticisinin kapsamına bütün yayımlanan dokümanlar girer.
      {
        qdmsProcess: {
          is: {
            projectId,
            OR: [{ reviewerIds: { has: actor } }, { controllerIds: { has: actor } }, { approverId: actor }],
          },
        },
      },
    ],
  };
}

export function canBeRoot(model, type) {
  if (!model?.treeLinkType || typeof model.primaryParentTypesOf !== 'function') return true;
  return model.primaryParentTypesOf(type).length === 0;
}

// Yalnız okunabilir belge uçları. Harita alt → üst, madde bağı üst → alt yönündedir.
// mapItemLinks gibi öz bağlantı ve iki yönde de tanımlanmış belirsiz çiftleri dışla.
export const PARENT_KINDS = ['satisfies', 'derived'];
export function parentDocuments(links) {
  const parents = new Map();
  for (const { fromDocumentId: child, toDocumentId: parent, kind } of links) {
    if (child === parent || !PARENT_KINDS.includes(kind)) continue;
    if (!parents.has(child)) parents.set(child, new Set());
    parents.get(child).add(parent);
  }
  for (const [child, targets] of parents) {
    for (const parent of targets) {
      if (!parents.get(parent)?.has(child)) continue;
      targets.delete(parent);
      parents.get(parent).delete(child);
    }
    if (!targets.size) parents.delete(child);
  }
  return parents;
}
