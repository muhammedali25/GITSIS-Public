-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "hazardSettings" JSONB,
ADD COLUMN     "hazardSettingsVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "hazardsEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Hazard" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "causes" JSONB NOT NULL DEFAULT '[]',
    "effects" JSONB NOT NULL DEFAULT '[]',
    "phase" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT '',
    "safetyLevel" TEXT,
    "ownerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "initialAssessmentId" TEXT,
    "initialSeverity" TEXT,
    "initialProbability" TEXT,
    "initialRiskClass" TEXT,
    "residualAssessmentId" TEXT,
    "residualSeverity" TEXT,
    "residualProbability" TEXT,
    "residualRiskClass" TEXT,
    "acceptanceId" TEXT,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "createdByName" TEXT NOT NULL DEFAULT '',
    "closedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "deleteReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Hazard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HazardLink" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "hazardId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'mitigation',
    "rationale" TEXT NOT NULL DEFAULT '',
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HazardLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HazardAssessment" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "hazardId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "severityLabel" TEXT NOT NULL DEFAULT '',
    "probability" TEXT NOT NULL,
    "probabilityLabel" TEXT NOT NULL DEFAULT '',
    "riskClass" TEXT NOT NULL,
    "riskClassLabel" TEXT NOT NULL DEFAULT '',
    "acceptability" TEXT NOT NULL,
    "settingsVersion" INTEGER NOT NULL DEFAULT 0,
    "rationale" TEXT NOT NULL DEFAULT '',
    "assessedBy" TEXT,
    "assessedByName" TEXT NOT NULL DEFAULT '',
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HazardAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HazardAcceptance" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "hazardId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "riskClass" TEXT NOT NULL,
    "riskClassLabel" TEXT NOT NULL DEFAULT '',
    "rationale" TEXT NOT NULL,
    "acceptedBy" TEXT NOT NULL,
    "acceptedByName" TEXT NOT NULL DEFAULT '',
    "roleKey" TEXT NOT NULL DEFAULT '',
    "signed" BOOLEAN NOT NULL DEFAULT false,
    "signedAt" TIMESTAMP(3),
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HazardAcceptance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Hazard_projectId_status_idx" ON "Hazard"("projectId", "status");

-- CreateIndex
CREATE INDEX "Hazard_projectId_ownerId_idx" ON "Hazard"("projectId", "ownerId");

-- CreateIndex
CREATE INDEX "Hazard_projectId_clearanceLevel_idx" ON "Hazard"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "Hazard_projectId_code_key" ON "Hazard"("projectId", "code");

-- CreateIndex
CREATE INDEX "HazardLink_projectId_entityType_entityId_idx" ON "HazardLink"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "HazardLink_hazardId_entityType_entityId_kind_key" ON "HazardLink"("hazardId", "entityType", "entityId", "kind");

-- CreateIndex
CREATE INDEX "HazardAssessment_projectId_kind_idx" ON "HazardAssessment"("projectId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "HazardAssessment_hazardId_seq_key" ON "HazardAssessment"("hazardId", "seq");

-- CreateIndex
CREATE INDEX "HazardAcceptance_projectId_hazardId_idx" ON "HazardAcceptance"("projectId", "hazardId");

-- AddForeignKey
ALTER TABLE "Hazard" ADD CONSTRAINT "Hazard_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HazardLink" ADD CONSTRAINT "HazardLink_hazardId_fkey" FOREIGN KEY ("hazardId") REFERENCES "Hazard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HazardLink" ADD CONSTRAINT "HazardLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HazardAssessment" ADD CONSTRAINT "HazardAssessment_hazardId_fkey" FOREIGN KEY ("hazardId") REFERENCES "Hazard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HazardAssessment" ADD CONSTRAINT "HazardAssessment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HazardAcceptance" ADD CONSTRAINT "HazardAcceptance_hazardId_fkey" FOREIGN KEY ("hazardId") REFERENCES "Hazard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HazardAcceptance" ADD CONSTRAINT "HazardAcceptance_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

