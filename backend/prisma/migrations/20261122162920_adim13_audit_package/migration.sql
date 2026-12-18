-- CreateTable
CREATE TABLE "AuditPackage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "baselineIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "documentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "options" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "progress" JSONB NOT NULL DEFAULT '{}',
    "manifest" JSONB,
    "objectives" JSONB,
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "contentTypes" JSONB NOT NULL DEFAULT '{}',
    "contentHash" TEXT,
    "manifestHash" TEXT,
    "size" INTEGER NOT NULL DEFAULT 0,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "fileName" TEXT NOT NULL DEFAULT '',
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "errorCode" TEXT,
    "error" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditPackageChunk" (
    "packageId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "AuditPackageChunk_pkey" PRIMARY KEY ("packageId","seq")
);

-- CreateTable
CREATE TABLE "AuditObjectiveCatalog" (
    "projectId" TEXT NOT NULL,
    "levels" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL DEFAULT 'custom',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditObjectiveCatalog_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "AuditObjective" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "tableRef" TEXT NOT NULL,
    "rowRef" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL,
    "levels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "checks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "evidence" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortIndex" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditObjective_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditObjectiveAssessment" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "objectiveKey" TEXT NOT NULL,
    "packageId" TEXT,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "assessedBy" TEXT NOT NULL,
    "assessedByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditObjectiveAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditPackage_projectId_createdAt_idx" ON "AuditPackage"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditPackage_projectId_clearanceLevel_idx" ON "AuditPackage"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "AuditPackage_projectId_seq_key" ON "AuditPackage"("projectId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "AuditPackage_projectId_code_key" ON "AuditPackage"("projectId", "code");

-- CreateIndex
CREATE INDEX "AuditObjective_projectId_sortIndex_idx" ON "AuditObjective"("projectId", "sortIndex");

-- CreateIndex
CREATE UNIQUE INDEX "AuditObjective_projectId_key_key" ON "AuditObjective"("projectId", "key");

-- CreateIndex
CREATE INDEX "AuditObjectiveAssessment_projectId_objectiveKey_createdAt_idx" ON "AuditObjectiveAssessment"("projectId", "objectiveKey", "createdAt");

-- CreateIndex
CREATE INDEX "AuditObjectiveAssessment_packageId_idx" ON "AuditObjectiveAssessment"("packageId");

-- AddForeignKey
ALTER TABLE "AuditPackageChunk" ADD CONSTRAINT "AuditPackageChunk_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "AuditPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

