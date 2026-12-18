-- AlterTable
ALTER TABLE "ItemVersion" ADD COLUMN     "changeRequestId" TEXT,
ADD COLUMN     "cosmetic" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "changeRequestCloseRequiresApproval" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "changeRequiresRequest" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "suspectMaxDepth" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "suspectPropagation" TEXT NOT NULL DEFAULT 'direct';

-- CreateTable
CREATE TABLE "SuspectCause" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "originType" TEXT NOT NULL,
    "originId" TEXT NOT NULL,
    "originCode" TEXT,
    "fromVersion" INTEGER,
    "toVersion" INTEGER,
    "depth" INTEGER NOT NULL DEFAULT 1,
    "viaLinkId" TEXT,
    "path" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mode" TEXT NOT NULL DEFAULT 'direct',
    "changeRequestId" TEXT,
    "changedBy" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'open',
    "clearedAt" TIMESTAMP(3),
    "clearedBy" TEXT,
    "clearResolution" TEXT,
    "clearReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SuspectCause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequest" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "justification" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'other',
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "originKind" TEXT NOT NULL DEFAULT 'internal',
    "originRef" TEXT NOT NULL DEFAULT '',
    "originFindingId" TEXT,
    "originTestRunId" TEXT,
    "requesterId" TEXT NOT NULL,
    "requesterName" TEXT NOT NULL,
    "ownerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "effortNotes" TEXT NOT NULL DEFAULT '',
    "riskNotes" TEXT NOT NULL DEFAULT '',
    "decision" TEXT,
    "decisionRationale" TEXT,
    "decisionBoard" JSONB NOT NULL DEFAULT '[]',
    "decidedBy" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionSignedAt" TIMESTAMP(3),
    "decisionSignatureMeaning" TEXT,
    "raisedAgainstBaselineId" TEXT,
    "incorporatedInBaselineId" TEXT,
    "attachmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "threadId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "submittedAt" TIMESTAMP(3),
    "analysisStartedAt" TIMESTAMP(3),
    "implementationStartedAt" TIMESTAMP(3),
    "implementedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "waivers" JSONB NOT NULL DEFAULT '[]',
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "deleteReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequestTarget" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "changeRequestId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "code" TEXT NOT NULL DEFAULT '',
    "label" TEXT NOT NULL DEFAULT '',
    "intendedChange" TEXT NOT NULL DEFAULT '',
    "proposalId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "scopeExtension" BOOLEAN NOT NULL DEFAULT false,
    "baseVersion" INTEGER,
    "implementedVersion" INTEGER,
    "implementedAt" TIMESTAMP(3),
    "implementedBy" TEXT,
    "waivedReason" TEXT,
    "waivedBy" TEXT,
    "waivedAt" TIMESTAMP(3),
    "addedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeRequestTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequestEvent" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "changeRequestId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "reason" TEXT,
    "actorId" TEXT,
    "actorName" TEXT,
    "data" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeRequestEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequestImpact" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "changeRequestId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "itemIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "summary" JSONB NOT NULL DEFAULT '{}',
    "createdBy" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeRequestImpact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SuspectCause_projectId_linkId_status_idx" ON "SuspectCause"("projectId", "linkId", "status");

-- CreateIndex
CREATE INDEX "SuspectCause_projectId_originId_idx" ON "SuspectCause"("projectId", "originId");

-- CreateIndex
CREATE INDEX "SuspectCause_projectId_status_idx" ON "SuspectCause"("projectId", "status");

-- CreateIndex
CREATE INDEX "SuspectCause_projectId_clearanceLevel_idx" ON "SuspectCause"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "ChangeRequest_projectId_status_idx" ON "ChangeRequest"("projectId", "status");

-- CreateIndex
CREATE INDEX "ChangeRequest_projectId_ownerId_idx" ON "ChangeRequest"("projectId", "ownerId");

-- CreateIndex
CREATE INDEX "ChangeRequest_projectId_requesterId_idx" ON "ChangeRequest"("projectId", "requesterId");

-- CreateIndex
CREATE INDEX "ChangeRequest_projectId_clearanceLevel_idx" ON "ChangeRequest"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "ChangeRequest_projectId_deletedAt_idx" ON "ChangeRequest"("projectId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeRequest_projectId_seq_key" ON "ChangeRequest"("projectId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeRequest_projectId_code_key" ON "ChangeRequest"("projectId", "code");

-- CreateIndex
CREATE INDEX "ChangeRequestTarget_projectId_entityType_entityId_idx" ON "ChangeRequestTarget"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "ChangeRequestTarget_projectId_clearanceLevel_idx" ON "ChangeRequestTarget"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeRequestTarget_changeRequestId_entityType_entityId_key" ON "ChangeRequestTarget"("changeRequestId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "ChangeRequestEvent_changeRequestId_createdAt_idx" ON "ChangeRequestEvent"("changeRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeRequestImpact_projectId_clearanceLevel_idx" ON "ChangeRequestImpact"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeRequestImpact_changeRequestId_seq_key" ON "ChangeRequestImpact"("changeRequestId", "seq");

-- CreateIndex
CREATE INDEX "ItemVersion_projectId_changeRequestId_idx" ON "ItemVersion"("projectId", "changeRequestId");

-- AddForeignKey
ALTER TABLE "SuspectCause" ADD CONSTRAINT "SuspectCause_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuspectCause" ADD CONSTRAINT "SuspectCause_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "TraceabilityLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequestTarget" ADD CONSTRAINT "ChangeRequestTarget_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequestTarget" ADD CONSTRAINT "ChangeRequestTarget_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "ChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequestEvent" ADD CONSTRAINT "ChangeRequestEvent_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "ChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequestImpact" ADD CONSTRAINT "ChangeRequestImpact_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequestImpact" ADD CONSTRAINT "ChangeRequestImpact_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "ChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

