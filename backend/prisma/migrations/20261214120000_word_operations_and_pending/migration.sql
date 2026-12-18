-- The operation digest scopes a retry to a project, document, actor, file, mode and opId.
-- No file contents or cached response. Resolve the result under live access on replay.
CREATE TABLE IF NOT EXISTS "RoundTripOperation" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "resultId" TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS "RoundTripOperation_projectId_idx" ON "RoundTripOperation"("projectId");

-- Older manager edits did not touch the pending row. Reconstruct only field
-- transitions, in version order (transaction timestamps can be out of order).
-- A non-author after the tracked edit establishes a new accepted base. If a
-- further tracked edit followed it, keep that edit pending against the new base.
WITH changes AS (
  SELECT p.id, v.version, v.data -> p.field AS value, v."changedBy", v."changedAt",
         v."changedBy" = ANY(p."authorIds") AS author,
         max(v.version) FILTER (WHERE v."changedAt" = p."lastAt") OVER (PARTITION BY p.id) AS last_tracked
    FROM "DocumentPendingChange" p
    JOIN "ItemVersion" v ON v."itemKind" = p."itemType" AND v."itemId" = p."itemId"
      AND v."projectId" = p."projectId" AND v.version > p."baseVersion"
    JOIN "ItemVersion" prev ON prev."itemKind" = v."itemKind" AND prev."itemId" = v."itemId"
      AND prev.version = v.version - 1
   WHERE p.status = 'pending' AND p.kind = 'content'
     AND (prev.data -> p.field) IS DISTINCT FROM (v.data -> p.field)
), edits AS (
  -- When an editor became the owner, the author id alone is ambiguous.
  -- The version and pending timestamps came from now() in the same transaction.
  SELECT c.*, c.author AND (c.last_tracked IS NULL OR c.version <= c.last_tracked) AS tracked
    FROM changes c
), superseding AS (
  SELECT DISTINCT ON (e.id) e.*
    FROM edits e
   WHERE NOT e.tracked AND EXISTS (
     SELECT 1 FROM edits earlier WHERE earlier.id = e.id AND earlier.tracked AND earlier.version < e.version
   )
   ORDER BY e.id, e.version DESC
), decision AS (
  SELECT s.*, ARRAY(SELECT e."changedBy" FROM edits e
                   WHERE e.id = s.id AND e.tracked AND e.version > s.version
                   GROUP BY e."changedBy" ORDER BY min(e.version)) AS authors
    FROM superseding s
)
UPDATE "DocumentPendingChange" p
   SET status = CASE WHEN cardinality(d.authors) = 0 THEN 'withdrawn' ELSE 'pending' END,
       "decidedAt" = CASE WHEN cardinality(d.authors) = 0 THEN d."changedAt" END,
       "decidedById" = CASE WHEN cardinality(d.authors) = 0 THEN d."changedBy" END,
       note = CASE WHEN cardinality(d.authors) = 0 THEN 'superseded' ELSE p.note END,
       "baseValue" = CASE WHEN cardinality(d.authors) > 0 THEN d.value ELSE p."baseValue" END,
       "baseVersion" = CASE WHEN cardinality(d.authors) > 0 THEN d.version ELSE p."baseVersion" END,
       "authorIds" = CASE WHEN cardinality(d.authors) > 0 THEN d.authors ELSE p."authorIds" END
  FROM decision d
 WHERE p.id = d.id AND p.status = 'pending';

CREATE OR REPLACE FUNCTION gitsis_doc_track_version() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE did text; nid text; prev "ItemVersion"%ROWTYPE; has_prev boolean; actor text; f text; fields text[];
        live boolean;
BEGIN
  IF NEW."itemKind" = 'documentNode' THEN
    did := NEW.data->>'documentId'; nid := NEW."itemId";
  ELSIF NEW."itemKind" = 'requirement' THEN
    SELECT n."documentId", n.id INTO did, nid FROM "DocumentNode" n WHERE n."requirementId" = NEW."itemId" LIMIT 1;
  ELSE
    SELECT n."documentId", n.id INTO did, nid FROM "DocumentNode" n WHERE n."testCaseId" = NEW."itemId" LIMIT 1;
  END IF;
  IF did IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO prev FROM "ItemVersion" v
   WHERE v."itemKind" = NEW."itemKind" AND v."itemId" = NEW."itemId" AND v.version < NEW.version
   ORDER BY v.version DESC LIMIT 1;
  has_prev := FOUND;
  IF has_prev AND prev."contentHash" IS NOT DISTINCT FROM NEW."contentHash" THEN RETURN NULL; END IF;
  IF NOT NEW.cosmetic THEN
    PERFORM gitsis_doc_round_invalidate(did, CASE WHEN has_prev THEN 'content_changed' ELSE 'block_added' END);
  END IF;
  actor := NEW."changedBy";
  IF actor IS NULL OR current_setting('gitsis.pending_skip', true) = 'on' THEN RETURN NULL; END IF;
  SELECT (d."approvalCompletedAt" IS NULL AND d.status <> 'approved') INTO live FROM "Document" d WHERE d.id = did;
  IF live IS NOT TRUE THEN RETURN NULL; END IF;
  IF gitsis_document_manager(NEW."projectId", did, actor) THEN
    -- A direct manager revision is the new accepted value of each changed field.
    -- Never let an older pending decision restore a value from before that revision.
    IF has_prev THEN
      UPDATE "DocumentPendingChange" p
         SET status = 'withdrawn', "decidedAt" = now(), "decidedById" = actor, note = 'superseded'
       WHERE p."documentId" = did AND p."itemId" = NEW."itemId" AND p."itemType" = NEW."itemKind"
         AND p.kind = 'content' AND p.status = 'pending'
         AND (prev.data -> p.field) IS DISTINCT FROM (NEW.data -> p.field);
    END IF;
    RETURN NULL;
  END IF;
  IF NOT has_prev THEN
    IF NEW."itemKind" = 'documentNode' THEN
      PERFORM gitsis_doc_pending(NEW."projectId", did, nid, 'documentNode', nid, 'structure', 'added',
                                 NEW.version, NULL, NULL, actor, NULL);
    END IF;
    RETURN NULL;
  END IF;
  fields := CASE NEW."itemKind"
    WHEN 'requirement' THEN ARRAY['title','description','field','attributes','plannedVerificationMethod','componentId','relatedDocuments']
    WHEN 'testcase' THEN ARRAY['title','description','field','attributes','preconditions','verificationMethod','steps']
    ELSE ARRAY['heading','body','clauseNo','kind'] END;
  FOREACH f IN ARRAY fields LOOP
    IF (prev.data->f) IS DISTINCT FROM (NEW.data->f) THEN
      PERFORM gitsis_doc_pending(NEW."projectId", did, nid, NEW."itemKind", NEW."itemId", f, 'content',
        prev.version, COALESCE(prev.data->f, 'null'::jsonb), NULL, actor, COALESCE(NEW.data->f, 'null'::jsonb));
    END IF;
  END LOOP;
  RETURN NULL;
END
$body$;
-- Existing triggers use the replaced function immediately. On first install,
-- ldap-abac.sql attaches it after version backfill and approval helper setup.
