CREATE TABLE "FileIntentLink" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "fileId" TEXT NOT NULL,
  "headingId" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileIntentLink_documentId_fkey" FOREIGN KEY ("documentId")
    REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FileIntentLink_fileId_fkey" FOREIGN KEY ("fileId")
    REFERENCES "ProjectDocument"("id") ON DELETE NO ACTION ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT "FileIntentLink_headingId_fkey" FOREIGN KEY ("headingId")
    REFERENCES "DocumentNode"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "FileIntentLink_documentId_fileId_key" ON "FileIntentLink"("documentId", "fileId");
CREATE INDEX "FileIntentLink_projectId_fileId_idx" ON "FileIntentLink"("projectId", "fileId");
CREATE INDEX "FileIntentLink_headingId_idx" ON "FileIntentLink"("headingId");

-- Başlık taşınır veya metne çevrilirse dosya asıl dokümanın genel eki olarak kalır.
CREATE OR REPLACE FUNCTION gitsis_unanchor_file_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "FileIntentLink" SET "headingId" = NULL WHERE "headingId" = OLD.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gitsis_unanchor_file_link ON "DocumentNode";
CREATE TRIGGER gitsis_unanchor_file_link AFTER UPDATE OF "documentId", kind ON "DocumentNode"
FOR EACH ROW WHEN (OLD."documentId" IS DISTINCT FROM NEW."documentId" OR NEW.kind <> 'heading')
EXECUTE FUNCTION gitsis_unanchor_file_link();
