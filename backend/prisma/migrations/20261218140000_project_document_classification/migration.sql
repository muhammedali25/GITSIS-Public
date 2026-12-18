-- NULL preserves all existing project defaults. No user or document data rewrite.
ALTER TABLE "Project" ADD COLUMN "documentClassification" JSONB;
