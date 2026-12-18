-- CreateTable
CREATE TABLE "WhatIfPublication" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,

    CONSTRAINT "WhatIfPublication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatIfPublicationRef" (
    "projectId" TEXT NOT NULL,
    "publicationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT '',
    "sourceComponent" TEXT NOT NULL DEFAULT '',
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "WhatIfPublicationRef_pkey" PRIMARY KEY ("publicationId","kind","entityId","sourceType","sourceComponent")
);

-- CreateTable
CREATE TABLE "WhatIfPublishedArtifact" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "publicationId" TEXT NOT NULL,
    "changeRequestId" TEXT,
    "targetId" TEXT,
    "eventId" TEXT,
    "impactId" TEXT,
    "proposalId" TEXT,
    "auditId" TEXT,
    "notificationId" TEXT,
    "mailId" TEXT,

    CONSTRAINT "WhatIfPublishedArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatIfConversion" (
    "scenarioId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "publicationId" TEXT NOT NULL,
    "changeRequestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "receipt" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatIfConversion_pkey" PRIMARY KEY ("scenarioId")
);

-- CreateTable
CREATE TABLE "WhatIfTargetProposal" (
    "targetId" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "WhatIfTargetProposal_pkey" PRIMARY KEY ("targetId","proposalId")
);

-- CreateTable
CREATE TABLE "WhatIfOperationRef" (
    "rowId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT '',
    "sourceComponent" TEXT NOT NULL DEFAULT '',
    "clearanceLevel" INTEGER NOT NULL,

    CONSTRAINT "WhatIfOperationRef_pkey" PRIMARY KEY ("rowId","kind","entityId","sourceType","sourceComponent")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublication_projectId_id_key" ON "WhatIfPublication"("projectId", "id");

-- CreateIndex
CREATE INDEX "WhatIfPublicationRef_projectId_kind_entityId_idx" ON "WhatIfPublicationRef"("projectId", "kind", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublishedArtifact_changeRequestId_key" ON "WhatIfPublishedArtifact"("changeRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublishedArtifact_targetId_key" ON "WhatIfPublishedArtifact"("targetId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublishedArtifact_eventId_key" ON "WhatIfPublishedArtifact"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublishedArtifact_impactId_key" ON "WhatIfPublishedArtifact"("impactId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublishedArtifact_proposalId_key" ON "WhatIfPublishedArtifact"("proposalId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublishedArtifact_auditId_key" ON "WhatIfPublishedArtifact"("auditId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublishedArtifact_notificationId_key" ON "WhatIfPublishedArtifact"("notificationId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfPublishedArtifact_mailId_key" ON "WhatIfPublishedArtifact"("mailId");

-- CreateIndex
CREATE INDEX "WhatIfPublishedArtifact_projectId_publicationId_idx" ON "WhatIfPublishedArtifact"("projectId", "publicationId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfConversion_analysisId_key" ON "WhatIfConversion"("analysisId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfConversion_publicationId_key" ON "WhatIfConversion"("publicationId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfConversion_changeRequestId_key" ON "WhatIfConversion"("changeRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfConversion_projectId_scenarioId_key" ON "WhatIfConversion"("projectId", "scenarioId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfConversion_projectId_analysisId_key" ON "WhatIfConversion"("projectId", "analysisId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfConversion_projectId_publicationId_key" ON "WhatIfConversion"("projectId", "publicationId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfTargetProposal_proposalId_key" ON "WhatIfTargetProposal"("proposalId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfTargetProposal_targetId_position_key" ON "WhatIfTargetProposal"("targetId", "position");

-- AddForeignKey
ALTER TABLE "WhatIfPublication" ADD CONSTRAINT "WhatIfPublication_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublicationRef" ADD CONSTRAINT "WhatIfPublicationRef_projectId_publicationId_fkey" FOREIGN KEY ("projectId", "publicationId") REFERENCES "WhatIfPublication"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_projectId_publicationId_fkey" FOREIGN KEY ("projectId", "publicationId") REFERENCES "WhatIfPublication"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "ChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "ChangeRequestTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "ChangeRequestEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_impactId_fkey" FOREIGN KEY ("impactId") REFERENCES "ChangeRequestImpact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "ChangeProposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "AuditLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfPublishedArtifact" ADD CONSTRAINT "WhatIfPublishedArtifact_mailId_fkey" FOREIGN KEY ("mailId") REFERENCES "OutboundMail"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfConversion" ADD CONSTRAINT "WhatIfConversion_projectId_scenarioId_fkey" FOREIGN KEY ("projectId", "scenarioId") REFERENCES "WhatIfScenario"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfConversion" ADD CONSTRAINT "WhatIfConversion_projectId_analysisId_fkey" FOREIGN KEY ("projectId", "analysisId") REFERENCES "WhatIfAnalysis"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfConversion" ADD CONSTRAINT "WhatIfConversion_projectId_publicationId_fkey" FOREIGN KEY ("projectId", "publicationId") REFERENCES "WhatIfPublication"("projectId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfTargetProposal" ADD CONSTRAINT "WhatIfTargetProposal_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "ChangeRequestTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfTargetProposal" ADD CONSTRAINT "WhatIfTargetProposal_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "ChangeProposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfOperationRef" ADD CONSTRAINT "WhatIfOperationRef_rowId_fkey" FOREIGN KEY ("rowId") REFERENCES "WhatIfOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
