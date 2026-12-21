-- No backfill or changes to live items. Keep a placement, never the deleted
-- content. No requirement/node FK: emptying the trash must not erase the number.
CREATE TABLE IF NOT EXISTS "Tdk28DeletedRequirement" (
    "documentId" TEXT NOT NULL REFERENCES "Document"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "requirementId" TEXT NOT NULL,
    "text_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL,
    "parentNodeId" TEXT,
    "sortKey" TEXT NOT NULL,
    PRIMARY KEY ("documentId", "requirementId")
);
CREATE INDEX IF NOT EXISTS "Tdk28DeletedRequirement_requirementId_idx" ON "Tdk28DeletedRequirement" ("requirementId");

CREATE FUNCTION gitsis_tdk28_remember(rid TEXT) RETURNS void LANGUAGE sql AS $$
  WITH marked AS (
    INSERT INTO "Tdk28DeletedRequirement"
      ("documentId", "requirementId", text_id, type, "clearanceLevel", "parentNodeId", "sortKey")
    SELECT d.id, r.id, r.text_id, r.type, greatest(d."clearanceLevel", n."clearanceLevel", r."clearanceLevel"),
           n."parentNodeId", n."sortKey"
      FROM "Requirement" r
      JOIN "DocumentNode" n ON n."requirementId" = r.id AND n."projectId" = r."projectId"
      JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = r."projectId"
      JOIN "DocumentWordCover" c ON c."documentId" = d.id
     WHERE r.id = rid AND n.kind = 'requirement' AND c."wordCover" #>> '{numbering,mode}' = 'tdk28'
    ON CONFLICT DO NOTHING
    RETURNING "documentId", text_id
  )
  INSERT INTO "UsedIdentifier" ("projectId", kind, value)
  SELECT d."projectId", 'text_id', m.text_id FROM marked m JOIN "Document" d ON d.id = m."documentId"
  ON CONFLICT DO NOTHING;
$$;

CREATE FUNCTION gitsis_tdk28_trash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."deletedAt" IS NULL THEN
    DELETE FROM "Tdk28DeletedRequirement" WHERE "requirementId" = NEW.id;
  ELSE
    PERFORM gitsis_tdk28_remember(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER gitsis_tdk28_trash AFTER UPDATE OF "deletedAt" ON "Requirement"
FOR EACH ROW WHEN (OLD."deletedAt" IS DISTINCT FROM NEW."deletedAt")
EXECUTE FUNCTION gitsis_tdk28_trash();
