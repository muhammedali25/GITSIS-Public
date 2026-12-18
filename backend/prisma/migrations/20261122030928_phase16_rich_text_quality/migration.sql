-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "approvalRequiresQuality" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "changeNoteRequired" TEXT NOT NULL DEFAULT 'never',
ADD COLUMN     "qualitySettings" JSONB;

-- AlterTable
ALTER TABLE "ReviewParticipant" ADD COLUMN     "removeReason" TEXT,
ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "removedBy" TEXT;

-- CreateTable
CREATE TABLE "QualityResult" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "itemVersion" INTEGER NOT NULL,
    "settingsHash" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "language" TEXT NOT NULL,
    "earsPattern" TEXT,
    "earsConforming" BOOLEAN,
    "findingCount" INTEGER NOT NULL DEFAULT 0,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "analyzedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityFinding" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "itemVersion" INTEGER NOT NULL,
    "ruleId" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "suggestion" TEXT NOT NULL DEFAULT '',
    "start" INTEGER NOT NULL DEFAULT 0,
    "end" INTEGER NOT NULL DEFAULT 0,
    "excerpt" TEXT NOT NULL DEFAULT '',
    "spanKey" TEXT NOT NULL,
    "data" JSONB,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityWaiver" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "spanKey" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL,
    "waivedBy" TEXT,
    "waivedByName" TEXT,
    "waivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "QualityWaiver_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QualityResult_projectId_idx" ON "QualityResult"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "QualityResult_projectId_entityType_entityId_key" ON "QualityResult"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "QualityFinding_projectId_entityType_entityId_idx" ON "QualityFinding"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "QualityFinding_projectId_ruleId_idx" ON "QualityFinding"("projectId", "ruleId");

-- CreateIndex
CREATE INDEX "QualityWaiver_projectId_idx" ON "QualityWaiver"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "QualityWaiver_projectId_entityType_entityId_spanKey_key" ON "QualityWaiver"("projectId", "entityType", "entityId", "spanKey");

-- AddForeignKey
ALTER TABLE "QualityResult" ADD CONSTRAINT "QualityResult_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityFinding" ADD CONSTRAINT "QualityFinding_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityWaiver" ADD CONSTRAINT "QualityWaiver_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

