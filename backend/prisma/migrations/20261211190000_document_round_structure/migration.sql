CREATE OR REPLACE FUNCTION gitsis_doc_track_node() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE actor text; live boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM gitsis_doc_round_invalidate(OLD."documentId", 'block_removed');
    UPDATE "DocumentPendingChange" SET status = 'withdrawn', "decidedAt" = now(), note = COALESCE(note, 'block removed')
     WHERE "documentId" = OLD."documentId" AND "nodeId" = OLD.id AND status = 'pending';
    RETURN NULL;
  END IF;
  IF NEW."documentId" IS DISTINCT FROM OLD."documentId" THEN
    IF EXISTS (SELECT 1 FROM "Document" WHERE id IN (OLD."documentId", NEW."documentId")
                AND (status = 'approved' OR "approvalCompletedAt" IS NOT NULL)) THEN
      RAISE EXCEPTION 'DOCUMENT_APPROVED' USING ERRCODE = '23514';
    END IF;
    PERFORM gitsis_doc_round_invalidate(OLD."documentId", 'block_removed');
    PERFORM gitsis_doc_round_invalidate(NEW."documentId", 'block_added');
    UPDATE "DocumentPendingChange" SET status = 'withdrawn', "decidedAt" = now(), note = COALESCE(note, 'block transferred')
     WHERE "documentId" = OLD."documentId" AND "nodeId" = OLD.id AND status = 'pending';
    actor := NULLIF(current_setting('gitsis.actor', true), '');
    IF actor IS NOT NULL AND current_setting('gitsis.pending_skip', true) IS DISTINCT FROM 'on'
       AND NOT gitsis_document_manager(NEW."projectId", NEW."documentId", actor) THEN
      PERFORM gitsis_doc_pending(NEW."projectId", NEW."documentId", NEW.id, 'documentNode', NEW.id,
        'structure', 'added', NEW.version, NULL, NULL, actor, NULL);
    END IF;
    RETURN NULL;
  END IF;
  IF NEW."parentNodeId" IS NOT DISTINCT FROM OLD."parentNodeId" AND NEW."sortKey" IS NOT DISTINCT FROM OLD."sortKey" THEN
    RETURN NULL;
  END IF;
  PERFORM gitsis_doc_round_invalidate(NEW."documentId", 'block_moved');
  actor := NULLIF(current_setting('gitsis.actor', true), '');
  IF actor IS NULL OR current_setting('gitsis.pending_skip', true) = 'on' THEN RETURN NULL; END IF;
  SELECT (d."approvalCompletedAt" IS NULL AND d.status <> 'approved') INTO live FROM "Document" d WHERE d.id = NEW."documentId";
  IF live IS NOT TRUE OR gitsis_document_manager(NEW."projectId", NEW."documentId", actor) THEN RETURN NULL; END IF;
  PERFORM gitsis_doc_pending(NEW."projectId", NEW."documentId", NEW.id, 'documentNode', NEW.id, 'structure', 'moved',
    NEW.version, NULL, jsonb_build_object('parentNodeId', OLD."parentNodeId", 'sortKey', OLD."sortKey"), actor,
    jsonb_build_object('parentNodeId', NEW."parentNodeId", 'sortKey', NEW."sortKey"));
  RETURN NULL;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_doc_track_node ON "DocumentNode";
CREATE TRIGGER gitsis_doc_track_node AFTER UPDATE OF "documentId", "parentNodeId", "sortKey" OR DELETE ON "DocumentNode"
  FOR EACH ROW EXECUTE FUNCTION gitsis_doc_track_node();
