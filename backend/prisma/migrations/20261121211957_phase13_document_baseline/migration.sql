-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "baselineRequiresApproved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "baselineSignatureRoles" JSONB;

-- AlterTable
ALTER TABLE "ProjectSnapshot" ADD COLUMN     "contentHash" TEXT,
ADD COLUMN     "documentId" TEXT,
ADD COLUMN     "documentIds" JSONB,
ADD COLUMN     "documentVersionLabel" TEXT;

-- CreateTable
CREATE TABLE "ItemVersion" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "itemKind" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "contentHash" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedBy" TEXT,
    "changeNote" TEXT,
    "changeProposalId" TEXT,
    "revertedFromVersion" INTEGER,
    "source" TEXT NOT NULL DEFAULT 'system',

    CONSTRAINT "ItemVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BaselineSignatory" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "meaning" TEXT NOT NULL,
    "meaningLabel" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "sortIndex" INTEGER NOT NULL DEFAULT 0,
    "invitedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BaselineSignatory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BaselineSignature" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "signatoryId" TEXT,
    "meaning" TEXT NOT NULL,
    "meaningLabel" TEXT NOT NULL,
    "decision" TEXT NOT NULL DEFAULT 'approved',
    "comment" TEXT,
    "signerId" TEXT NOT NULL,
    "signerName" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'password',
    "integrityHash" TEXT NOT NULL,
    "contentHash" TEXT,
    "documentVersionLabel" TEXT,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BaselineSignature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ItemVersion_projectId_itemKind_itemId_idx" ON "ItemVersion"("projectId", "itemKind", "itemId");

-- CreateIndex
CREATE INDEX "ItemVersion_projectId_clearanceLevel_idx" ON "ItemVersion"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "ItemVersion_itemKind_itemId_version_key" ON "ItemVersion"("itemKind", "itemId", "version");

-- CreateIndex
CREATE INDEX "BaselineSignatory_projectId_userId_idx" ON "BaselineSignatory"("projectId", "userId");

-- CreateIndex
CREATE INDEX "BaselineSignatory_snapshotId_idx" ON "BaselineSignatory"("snapshotId");

-- CreateIndex
CREATE UNIQUE INDEX "BaselineSignatory_snapshotId_meaning_userId_key" ON "BaselineSignatory"("snapshotId", "meaning", "userId");

-- CreateIndex
CREATE INDEX "BaselineSignature_projectId_signerId_idx" ON "BaselineSignature"("projectId", "signerId");

-- CreateIndex
CREATE INDEX "BaselineSignature_snapshotId_idx" ON "BaselineSignature"("snapshotId");

-- CreateIndex
CREATE UNIQUE INDEX "BaselineSignature_snapshotId_meaning_signerId_key" ON "BaselineSignature"("snapshotId", "meaning", "signerId");

-- CreateIndex
CREATE INDEX "ProjectSnapshot_projectId_documentId_idx" ON "ProjectSnapshot"("projectId", "documentId");

-- AddForeignKey
ALTER TABLE "ItemVersion" ADD CONSTRAINT "ItemVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineSignatory" ADD CONSTRAINT "BaselineSignatory_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineSignatory" ADD CONSTRAINT "BaselineSignatory_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "ProjectSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineSignature" ADD CONSTRAINT "BaselineSignature_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineSignature" ADD CONSTRAINT "BaselineSignature_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "ProjectSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

