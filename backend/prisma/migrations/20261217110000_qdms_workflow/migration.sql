CREATE TABLE "QdmsProcess" (
  "documentId" TEXT PRIMARY KEY REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "projectId" TEXT NOT NULL,
  "stage" TEXT NOT NULL DEFAULT 'draft'
    CHECK ("stage" IN ('draft','review','control','preparing','approval','approved','publishing','published')),
  "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "reviewerIds" TEXT[] NOT NULL,
  "controllerIds" TEXT[] NOT NULL,
  "approverId" TEXT NOT NULL,
  "publisherId" TEXT NOT NULL,
  "deadlineAt" TIMESTAMP(3),
  "taskId" TEXT,
  "pending" JSONB,
  "sourceHash" TEXT,
  "verificationEvidence" JSONB,
  "fileHash" TEXT,
  "templateId" TEXT,
  "versionLabel" TEXT,
  "clearanceLevel" INTEGER NOT NULL DEFAULT 1 CHECK ("clearanceLevel" BETWEEN 1 AND 5),
  "approvedAt" TIMESTAMP(3),
  "approvedBy" TEXT,
  "signatureAt" TIMESTAMP(3),
  "baselineId" TEXT,
  "destination" TEXT,
  "storagePath" TEXT,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CHECK ("stage" NOT IN ('review','control') OR "deadlineAt" IS NOT NULL),
  CHECK ("stage" NOT IN ('approval','approved','publishing','published') OR ("fileHash" IS NOT NULL AND "sourceHash" IS NOT NULL)),
  CHECK ("stage" NOT IN ('approved','publishing','published') OR ("approvedBy" IS NOT NULL AND "approvedAt" IS NOT NULL)),
  CHECK ("stage" NOT IN ('publishing','published') OR ("baselineId" IS NOT NULL AND "destination" IS NOT NULL)),
  CHECK ("stage" <> 'published' OR ("publishedAt" IS NOT NULL AND "storagePath" IS NOT NULL))
);
CREATE UNIQUE INDEX "QdmsProcess_baselineId_key" ON "QdmsProcess"("baselineId");
CREATE INDEX "QdmsProcess_projectId_stage_idx" ON "QdmsProcess"("projectId", "stage");

CREATE TABLE "QdmsArtifact" (
  "documentId" TEXT PRIMARY KEY REFERENCES "QdmsProcess"("documentId") ON DELETE CASCADE ON UPDATE CASCADE,
  "fileName" TEXT NOT NULL,
  "bytes" BYTEA NOT NULL CHECK (octet_length("bytes") BETWEEN 1 AND 20971520),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "QdmsComment" (
  "id" TEXT PRIMARY KEY,
  "documentId" TEXT NOT NULL REFERENCES "QdmsProcess"("documentId") ON DELETE CASCADE ON UPDATE CASCADE,
  "stage" TEXT NOT NULL CHECK ("stage" IN ('review','control')),
  "nodeId" TEXT,
  "userId" TEXT NOT NULL,
  "authorName" TEXT NOT NULL,
  "body" TEXT NOT NULL CHECK (char_length("body") BETWEEN 1 AND 2000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "QdmsComment_documentId_createdAt_idx" ON "QdmsComment"("documentId","createdAt");
