-- Faz 1 (belge zinciri): belge tipi, belge kabi + dugumleri, uyum kaydi,
-- madde duzenleme kilidi, musteri belgesi madde cikarma onerisi; Project.profile,
-- Requirement.plannedVerificationMethod. Yalniz EKLEME (veri kaybi yok).
-- Mevcut projelerin varsayilan belgeleri semadan SONRA scripts/db-migrate.mjs ->
-- scripts/migrate-documents.mjs (src/specDocuments.js migrateDocuments,
-- SystemMigration defteri 'documents-v1') ile olusturulur. Gizlilik
-- tetikleyicileri prisma/ldap-abac.sql icindedir.

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "profile" TEXT NOT NULL DEFAULT 'general';

-- AlterTable
ALTER TABLE "Requirement" ADD COLUMN     "plannedVerificationMethod" TEXT;

-- CreateTable
CREATE TABLE "DocumentType" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortCode" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'generic',
    "description" TEXT NOT NULL DEFAULT '',
    "nodeKinds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reqTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "testTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "idPrefix" TEXT,
    "repeatable" BOOLEAN NOT NULL DEFAULT false,
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "generated" BOOLEAN NOT NULL DEFAULT false,
    "sortIndex" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "typeKey" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "versionLabel" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "description" TEXT NOT NULL DEFAULT '',
    "ownerId" TEXT,
    "parentDocumentId" TEXT,
    "sourceDocumentId" TEXT,
    "componentId" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentNode" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "parentNodeId" TEXT,
    "sortKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "requirementId" TEXT,
    "testCaseId" TEXT,
    "heading" TEXT,
    "body" TEXT,
    "clauseNo" TEXT,
    "sourcePage" INTEGER,
    "sourceStart" INTEGER,
    "sourceEnd" INTEGER,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentNode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceRecord" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'not_assessed',
    "justification" TEXT NOT NULL DEFAULT '',
    "remark" TEXT NOT NULL DEFAULT '',
    "responsibleId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComplianceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EditLock" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "tokenVersion" INTEGER NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EditLock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestionProposal" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sourceDocumentId" TEXT,
    "sourceFileName" TEXT NOT NULL,
    "previousDocumentId" TEXT,
    "targetDocumentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "textSource" TEXT NOT NULL DEFAULT 'text-layer',
    "candidates" JSONB NOT NULL DEFAULT '[]',
    "summary" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "committedBy" TEXT,
    "committedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IngestionProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentType_projectId_idx" ON "DocumentType"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentType_projectId_key_key" ON "DocumentType"("projectId", "key");

-- CreateIndex
CREATE INDEX "Document_projectId_idx" ON "Document"("projectId");

-- CreateIndex
CREATE INDEX "Document_projectId_typeKey_idx" ON "Document"("projectId", "typeKey");

-- CreateIndex
CREATE INDEX "Document_projectId_clearanceLevel_idx" ON "Document"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "Document_projectId_code_key" ON "Document"("projectId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentNode_requirementId_key" ON "DocumentNode"("requirementId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentNode_testCaseId_key" ON "DocumentNode"("testCaseId");

-- CreateIndex
CREATE INDEX "DocumentNode_documentId_parentNodeId_idx" ON "DocumentNode"("documentId", "parentNodeId");

-- CreateIndex
CREATE INDEX "DocumentNode_projectId_idx" ON "DocumentNode"("projectId");

-- CreateIndex
CREATE INDEX "DocumentNode_projectId_clearanceLevel_idx" ON "DocumentNode"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "ComplianceRecord_requirementId_key" ON "ComplianceRecord"("requirementId");

-- CreateIndex
CREATE INDEX "ComplianceRecord_projectId_idx" ON "ComplianceRecord"("projectId");

-- CreateIndex
CREATE INDEX "ComplianceRecord_projectId_clearanceLevel_idx" ON "ComplianceRecord"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "EditLock_projectId_idx" ON "EditLock"("projectId");

-- CreateIndex
CREATE INDEX "EditLock_userId_idx" ON "EditLock"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EditLock_entityType_entityId_key" ON "EditLock"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "IngestionProposal_projectId_createdAt_idx" ON "IngestionProposal"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "IngestionProposal_projectId_clearanceLevel_idx" ON "IngestionProposal"("projectId", "clearanceLevel");

-- AddForeignKey
ALTER TABLE "DocumentType" ADD CONSTRAINT "DocumentType_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_parentDocumentId_fkey" FOREIGN KEY ("parentDocumentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "ProjectDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Component"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentNode" ADD CONSTRAINT "DocumentNode_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentNode" ADD CONSTRAINT "DocumentNode_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentNode" ADD CONSTRAINT "DocumentNode_parentNodeId_fkey" FOREIGN KEY ("parentNodeId") REFERENCES "DocumentNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentNode" ADD CONSTRAINT "DocumentNode_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "Requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentNode" ADD CONSTRAINT "DocumentNode_testCaseId_fkey" FOREIGN KEY ("testCaseId") REFERENCES "TestCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceRecord" ADD CONSTRAINT "ComplianceRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceRecord" ADD CONSTRAINT "ComplianceRecord_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "Requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditLock" ADD CONSTRAINT "EditLock_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditLock" ADD CONSTRAINT "EditLock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionProposal" ADD CONSTRAINT "IngestionProposal_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionProposal" ADD CONSTRAINT "IngestionProposal_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "ProjectDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

