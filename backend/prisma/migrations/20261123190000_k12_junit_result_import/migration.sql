CREATE TABLE "TestResultImportBatch" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "sourceDocumentId" TEXT NOT NULL,
    "testCaseIds" TEXT[],
    "applied" JSONB NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TestResultImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TestResultImportBatch_projectId_cycleId_actorId_requestId_key"
  ON "TestResultImportBatch"("projectId", "cycleId", "actorId", "requestId");
CREATE INDEX "TestResultImportBatch_projectId_clearanceLevel_idx"
  ON "TestResultImportBatch"("projectId", "clearanceLevel");
CREATE INDEX "TestResultImportBatch_testCaseIds_idx"
  ON "TestResultImportBatch" USING GIN ("testCaseIds");
ALTER TABLE "TestResultImportBatch" ADD CONSTRAINT "TestResultImportBatch_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
