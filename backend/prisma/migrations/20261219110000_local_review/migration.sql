-- Existing remote tasks keep their original deadline, file and identity invariants.
ALTER TABLE "QdmsProcess" ADD COLUMN "localReview" JSONB,
  ALTER COLUMN "approverId" DROP NOT NULL, ALTER COLUMN "publisherId" DROP NOT NULL;
DO $$
DECLARE rule record;
BEGIN
  FOR rule IN
    SELECT conname, pg_get_expr(conbin, conrelid) AS expression
      FROM pg_constraint WHERE conrelid = '"QdmsProcess"'::regclass AND contype = 'c'
        AND (pg_get_expr(conbin, conrelid) LIKE '%"deadlineAt"%' OR pg_get_expr(conbin, conrelid) LIKE '%"fileHash"%')
  LOOP
    EXECUTE format('ALTER TABLE "QdmsProcess" DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK ("localReview" IS NOT NULL OR (%s))', rule.conname, rule.conname, rule.expression);
  END LOOP;
END $$;
ALTER TABLE "QdmsProcess" ADD CONSTRAINT "review_mode" CHECK (
  ("localReview" IS NULL AND "approverId" IS NOT NULL AND "publisherId" IS NOT NULL)
  OR ("localReview" IS NOT NULL AND jsonb_typeof("localReview") = 'object' AND pending IS NULL AND "taskId" IS NULL
      AND stage IN ('draft','review','control','approval','approved','published')
      AND (stage NOT IN ('approval','approved','published') OR ("approverId" IS NOT NULL AND "sourceHash" IS NOT NULL))
      AND (stage <> 'published' OR "publisherId" IS NOT NULL))
);
CREATE TABLE "DocumentReviewNote" (
  id TEXT PRIMARY KEY,
  "documentId" TEXT NOT NULL REFERENCES "QdmsProcess"("documentId") ON DELETE CASCADE ON UPDATE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('review','control')),
  round INTEGER NOT NULL CHECK (round > 0),
  "nodeId" TEXT, "parentId" TEXT, "userId" TEXT NOT NULL, "authorName" TEXT NOT NULL,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3), "resolvedBy" TEXT, resolution TEXT,
  CHECK (("resolvedAt" IS NULL AND "resolvedBy" IS NULL AND resolution IS NULL)
      OR ("parentId" IS NULL AND "resolvedAt" IS NOT NULL AND "resolvedBy" IS NOT NULL AND resolution IS NOT NULL))
);
CREATE INDEX "DocumentReviewNote_documentId_createdAt_idx" ON "DocumentReviewNote"("documentId","createdAt");

