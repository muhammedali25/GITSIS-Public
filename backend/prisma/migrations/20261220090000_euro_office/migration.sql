-- Native DOCX is opt-in. No document is converted during migration.
ALTER TABLE "Document" ADD COLUMN "euroOfficeHash" TEXT, ADD COLUMN "euroOfficeSize" INTEGER;
CREATE TABLE "EuroOfficeFile" (
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "documentId" TEXT NOT NULL, "hash" TEXT NOT NULL, "content" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("projectId","documentId","hash")
);
CREATE TABLE "EuroOfficeSession" (
  "id" TEXT PRIMARY KEY, "projectId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL, "tv" INTEGER NOT NULL, "level" INTEGER NOT NULL,
  "key" TEXT NOT NULL, "sourceHash" TEXT NOT NULL, "editable" BOOLEAN NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'editing', "initial" BYTEA, "draft" BYTEA,
  "revision" INTEGER NOT NULL DEFAULT 0, "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "EuroOfficeSession_key_key" ON "EuroOfficeSession"("key");
CREATE INDEX "EuroOfficeSession_documentId_userId_idx" ON "EuroOfficeSession"("documentId","userId");
CREATE INDEX "EuroOfficeSession_expiresAt_idx" ON "EuroOfficeSession"("expiresAt");

-- A stale tab, import or move must never create a second writable outline.
CREATE OR REPLACE FUNCTION gitsis_office_freeze_outline() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE','UPDATE') THEN
    IF EXISTS (SELECT 1 FROM "Document" WHERE id=OLD."documentId" AND "euroOfficeHash" IS NOT NULL) THEN
      RAISE EXCEPTION 'EURO_OFFICE_NATIVE' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    IF EXISTS (SELECT 1 FROM "Document" WHERE id=NEW."documentId" AND "euroOfficeHash" IS NOT NULL) THEN
      RAISE EXCEPTION 'EURO_OFFICE_NATIVE' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gitsis_office_outline_guard ON "DocumentNode";
CREATE TRIGGER gitsis_office_outline_guard BEFORE INSERT OR DELETE OR UPDATE OF
"documentId","parentNodeId","sortKey","kind","requirementId","testCaseId","heading","body","attributes"
ON "DocumentNode" FOR EACH ROW EXECUTE FUNCTION gitsis_office_freeze_outline();
