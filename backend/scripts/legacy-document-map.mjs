export function legacyDocumentMapSql(documentFilter) {
  // Match the original backfill's type rule. Current structural links take precedence over legacy pointers.
  return `
WITH RECURSIVE candidates AS (
  SELECT d."projectId", d.id AS source, p.id AS target,
         CASE WHEN 'testItem' = ANY(COALESCE(t."nodeKinds", ARRAY[]::text[])) THEN 'verifies' ELSE 'satisfies' END AS kind
  FROM "Document" d
  JOIN "Document" p ON p.id = d."parentDocumentId" AND p."projectId" = d."projectId" AND p.id <> d.id
  LEFT JOIN "DocumentType" t ON t."projectId" = d."projectId" AND t.key = d."typeKey"
  WHERE NOT EXISTS (
    SELECT 1 FROM "DocumentLink" l
    WHERE l."projectId" = d."projectId" AND l."fromDocumentId" = d.id AND l.kind IN ('satisfies', 'verifies')
  )
  ${documentFilter}
), edges AS (
  SELECT "projectId", "fromDocumentId" AS source, "toDocumentId" AS target
  FROM "DocumentLink"
  WHERE kind IN ('satisfies', 'verifies')
  UNION ALL
  SELECT "projectId", source, target FROM candidates
), reachable AS (
  SELECT "projectId", source, target FROM candidates
  UNION
  SELECT r."projectId", r.source, e.target FROM reachable r
  JOIN edges e ON e."projectId" = r."projectId" AND e.source = r.target
)
INSERT INTO "DocumentLink" (id, "projectId", "fromDocumentId", "toDocumentId", kind, note, "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, c."projectId", c.source, c.target, c.kind, '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM candidates c
WHERE NOT EXISTS (
  SELECT 1 FROM reachable r WHERE r."projectId" = c."projectId" AND r.source = c.source AND r.target = c.source
)
ON CONFLICT ("projectId", "fromDocumentId", "toDocumentId", kind) DO NOTHING;`;
}
