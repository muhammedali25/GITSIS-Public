-- Migration 51 can leave a pending edit whose author returned to the new
-- accepted value. Only repair complete, attributable sequences of revisions.
-- Use version order even when transaction timestamps are out of order.
WITH history AS (
  SELECT p.id, p."baseVersion", p."baseValue", p."authorIds", p."lastAt",
         v.version, v."changedBy", v."changedAt", v.data -> p.field AS value,
         lag(v.data -> p.field) OVER (PARTITION BY p.id ORDER BY v.version) AS previous,
         count(*) OVER w AS versions, max(v.version) OVER w AS latest,
         bool_and((v.data ? p.field) AND
                  (v.version <> p."baseVersion" OR v.data -> p.field = p."baseValue")) OVER w AS complete
    FROM "DocumentPendingChange" p
    JOIN "ItemVersion" v ON v."projectId" = p."projectId" AND v."itemKind" = p."itemType"
      AND v."itemId" = p."itemId" AND v.version >= p."baseVersion"
   WHERE p.status = 'pending' AND p.kind = 'content' AND p."baseValue" IS NOT NULL
  WINDOW w AS (PARTITION BY p.id)
), changes AS (
  SELECT id, version, "changedBy", "changedAt",
         max(version) FILTER (WHERE value = "baseValue") OVER w AS returned,
         max(version) FILTER (WHERE "changedAt" = "lastAt") OVER w AS tracked,
         max(version) OVER w AS last_edit,
         bool_and(("changedBy" = ANY("authorIds")) IS TRUE) OVER w AS known_authors
    FROM history
   WHERE complete AND versions = latest - "baseVersion" + 1
     AND version > "baseVersion" AND previous IS DISTINCT FROM value
  WINDOW w AS (PARTITION BY id)
), authors AS (
  SELECT id, "changedBy", min(version) AS first_edit
    FROM changes WHERE version > returned
   GROUP BY id, "changedBy"
), resumed AS (
  SELECT id, min(first_edit) AS first_edit, array_agg("changedBy" ORDER BY first_edit) AS authors
    FROM authors GROUP BY id
)
UPDATE "DocumentPendingChange" p
   SET status = CASE WHEN s.id IS NULL THEN 'withdrawn' ELSE 'pending' END,
       "decidedAt" = CASE WHEN s.id IS NULL THEN r."changedAt" END,
       "decidedById" = CASE WHEN s.id IS NULL THEN r."changedBy" END,
       note = CASE WHEN s.id IS NULL THEN 'reverted' ELSE p.note END,
       "baseVersion" = COALESCE(s.first_edit - 1, p."baseVersion"),
       "firstAt" = COALESCE(f."changedAt", p."firstAt"),
       "authorIds" = COALESCE(s.authors, p."authorIds")
  FROM changes r
  LEFT JOIN resumed s ON s.id = r.id
  LEFT JOIN changes f ON f.id = s.id AND f.version = s.first_edit
 WHERE p.id = r.id AND p.status = 'pending' AND r.version = r.returned
   AND r.known_authors AND r.tracked = r.last_edit;
