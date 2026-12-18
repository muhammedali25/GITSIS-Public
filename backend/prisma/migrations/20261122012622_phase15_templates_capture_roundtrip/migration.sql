-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "captureRuleSetId" TEXT;

-- AlterTable
ALTER TABLE "DocumentType" ADD COLUMN     "exportProfile" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "IngestionProposal" ADD COLUMN     "captureRuleSetId" TEXT,
ADD COLUMN     "captureRuleSetVersion" INTEGER;

-- CreateTable
CREATE TABLE "DocumentTemplate" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "typeKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "fileId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "report" JSONB NOT NULL DEFAULT '{}',
    "placeholders" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "note" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaptureRuleSet" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "customer" TEXT NOT NULL DEFAULT '',
    "rules" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaptureRuleSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaptureRuleSetVersion" (
    "id" TEXT NOT NULL,
    "ruleSetId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "rules" JSONB NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaptureRuleSetVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoundTripExport" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "baselineId" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "imports" INTEGER NOT NULL DEFAULT 0,
    "lastImportAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoundTripExport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentTemplate_projectId_typeKey_idx" ON "DocumentTemplate"("projectId", "typeKey");

-- CreateIndex
CREATE INDEX "DocumentTemplate_projectId_clearanceLevel_idx" ON "DocumentTemplate"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentTemplate_projectId_typeKey_version_key" ON "DocumentTemplate"("projectId", "typeKey", "version");

-- CreateIndex
CREATE INDEX "CaptureRuleSet_projectId_idx" ON "CaptureRuleSet"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "CaptureRuleSet_projectId_name_key" ON "CaptureRuleSet"("projectId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CaptureRuleSetVersion_ruleSetId_version_key" ON "CaptureRuleSetVersion"("ruleSetId", "version");

-- CreateIndex
CREATE INDEX "RoundTripExport_projectId_documentId_idx" ON "RoundTripExport"("projectId", "documentId");

-- CreateIndex
CREATE INDEX "RoundTripExport_projectId_clearanceLevel_idx" ON "RoundTripExport"("projectId", "clearanceLevel");

-- AddForeignKey
ALTER TABLE "DocumentTemplate" ADD CONSTRAINT "DocumentTemplate_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTemplate" ADD CONSTRAINT "DocumentTemplate_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "ProjectDocument"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureRuleSet" ADD CONSTRAINT "CaptureRuleSet_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureRuleSetVersion" ADD CONSTRAINT "CaptureRuleSetVersion_ruleSetId_fkey" FOREIGN KEY ("ruleSetId") REFERENCES "CaptureRuleSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoundTripExport" ADD CONSTRAINT "RoundTripExport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

