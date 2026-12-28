import { createHash, randomUUID } from 'node:crypto';
import { assertClearance } from './access.js';

// Only the server's insert results identify the batch. Never infer membership from
// a timestamp, a file name, an audit message or client-supplied record IDs.
const ordered = { orderBy: { id: 'asc' } };
const idsOf = (rows) => rows.map((row) => row.id);
export const typesOf = (rows) => [...new Set(rows.map((row) => row.type))];
const byId = (projectId, ids) => ({ where: { projectId, id: { in: ids } }, ...ordered });

export function importDigest(value) {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_, item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
        return Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        );
      }),
    )
    .digest('hex');
}

// Yalniz icerik karsilastirilir: sonraki bir guncelleme yapilip geri alindiginda satir surumu, tarih ve surum
// etiketi ilerlemis olur ama icerik ayni kalir. Eski kayitlar (digestVersion yok) tam satir ozetini kullanir.
export function stateDigest(state, version) {
  if (version !== 2) return importDigest(state);
  // Temizlenen oznitelik `null` olarak kalir; hic yazilmamis olanla aynidir.
  const plain = ({ version: _version, updatedAt: _updatedAt, versionLabel: _versionLabel, ...row }) => ({
    ...row,
    ...(row.attributes && typeof row.attributes === 'object' && !Array.isArray(row.attributes)
      ? { attributes: Object.fromEntries(Object.entries(row.attributes).filter(([, value]) => value !== null)) }
      : {}),
  });
  return importDigest(
    Object.fromEntries(
      Object.entries(state).map(([key, rows]) => [
        key,
        Array.isArray(rows) ? rows.map(plain) : rows && key === 'document' ? plain(rows) : rows,
      ]),
    ),
  );
}

export const sourceNameOf = (name) => (name ? String(name).slice(0, 300) : null);

// A table update can change only these fields. Approval, workflow, identifiers
// and versions must never be restored by replaying an entire persisted row.
function originalFields({ id, title, description, field, attributes, plannedVerificationMethod }) {
  return { id, title, description, field, attributes, plannedVerificationMethod };
}

export async function readImportState(tx, pid, manifest, placedNodes) {
  const { documentId, nodeIds, requirementIds, testIds, restores } = manifest;
  const document = documentId ? await tx.document.findFirst({ where: { projectId: pid, id: documentId } }) : null;
  const type = document ? await tx.documentType.findFirst({ where: { projectId: pid, key: document.typeKey } }) : null;
  const nodes = placedNodes ?? (nodeIds.length ? await tx.documentNode.findMany(byId(pid, nodeIds)) : []);
  const parents = manifest.parentIds.length
    ? await tx.documentNode.findMany({
        ...byId(pid, manifest.parentIds),
        select: {
          id: true,
          documentId: true,
          parentNodeId: true,
          version: true,
          updatedAt: true,
          clearanceLevel: true,
        },
      })
    : [];
  const requirements = requirementIds.length ? await tx.requirement.findMany(byId(pid, requirementIds)) : [];
  const tests = testIds.length ? await tx.testCase.findMany(byId(pid, testIds)) : [];
  const links = manifest.parentsLinked
    ? await tx.traceabilityLink.findMany({
        where: { projectId: pid, fromId: { in: requirementIds }, toId: { in: requirementIds } },
        ...ordered,
      })
    : [];
  // Changes in definitions or field choices can make the original values invalid.
  const definitions = restores.length
    ? await tx.attributeDefinition.findMany({ where: { projectId: pid }, ...ordered })
    : [];
  const fields = restores.length ? await tx.projectField.findMany({ where: { projectId: pid }, ...ordered }) : [];
  return { document, type, nodes, parents, requirements, tests, links, definitions, fields };
}

export async function recordImportTx(
  tx,
  pid,
  actorId,
  {
    id = randomUUID(),
    kind,
    documentId = null,
    proposalId = null,
    nodeIds,
    createdIds = [],
    updates = [],
    protectedChanges = false,
    parentsLinked = 0,
    grant = null,
    createdTypeId = null,
    sourceName = null,
  },
) {
  const placements = nodeIds
    ? await tx.documentNode.findMany(byId(pid, nodeIds))
    : documentId
      ? await tx.documentNode.findMany({
          where: { projectId: pid, documentId, requirementId: { in: createdIds } },
          ...ordered,
        })
      : [];
  const newIds = nodeIds ? placements.map((n) => n.requirementId).filter(Boolean) : createdIds;
  const ownNodes = new Set(idsOf(placements));
  const parentIds = [...new Set(placements.map((n) => n.parentNodeId).filter((id) => id && !ownNodes.has(id)))];
  if (updates.length) {
    // Existing placements, links and votes may carry side effects (approval resets,
    // suspect flags). Removing a link after the import cannot make those reversible.
    const ids = idsOf(updates);
    const [existing] = await tx.$queryRaw`SELECT
      EXISTS (SELECT 1 FROM "DocumentNode" WHERE "requirementId"=ANY(${ids}::text[]))
      OR EXISTS (SELECT 1 FROM "TraceabilityLink" WHERE "projectId"=${pid}
        AND ("fromId"=ANY(${ids}::text[]) OR "toId"=ANY(${ids}::text[]))) AS linked`;
    if (existing.linked) protectedChanges = true;
  }
  const manifest = {
    version: 1,
    nonce: randomUUID(),
    documentId,
    proposalId,
    parentsLinked,
    grant,
    createdTypeId,
    parentIds,
    nodeIds: nodeIds ?? idsOf(placements),
    requirementIds: [...newIds, ...idsOf(updates)],
    testIds: placements.map((n) => n.testCaseId).filter(Boolean),
    restores: protectedChanges ? [] : updates.map(originalFields),
    protectedChanges,
    sourceName: sourceNameOf(sourceName),
    digestVersion: 2,
  };
  const state = await readImportState(tx, pid, manifest, placements);
  const { document, nodes, requirements, tests, links } = state;
  if (
    (documentId && !document) ||
    nodes.length !== manifest.nodeIds.length ||
    requirements.length !== manifest.requirementIds.length ||
    tests.length !== manifest.testIds.length ||
    nodes.some((n) => n.documentId !== documentId)
  ) {
    throw Object.assign(new Error('İçe aktarılan kayıtlar doğrulanamadı.'), {
      status: 409,
      code: 'IMPORT_SCOPE_CHANGED',
    });
  }
  const clearanceLevel = [...nodes, ...state.parents, ...requirements, ...tests, ...links].reduce(
    (max, row) => Math.max(max, row.clearanceLevel),
    document?.clearanceLevel ?? 1,
  );
  assertClearance(clearanceLevel);
  manifest.digest = stateDigest(state, manifest.digestVersion);
  manifest.requirementTypes = typesOf(requirements);
  manifest.testTypes = typesOf(tests);
  const counts = {
    documents: Number(kind === 'document'),
    nodes: nodes.length,
    requirements: newIds.length,
    tests: tests.length,
    updates: updates.length,
    links: parentsLinked,
  };
  await tx.importUndoBatch.create({
    data: { id, projectId: pid, actorId, kind, clearanceLevel, manifest, counts },
  });
  return id;
}
