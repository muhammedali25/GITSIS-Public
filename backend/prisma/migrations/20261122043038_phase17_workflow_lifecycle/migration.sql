-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "workflowVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Requirement" ADD COLUMN     "workflowState" TEXT;

-- AlterTable
ALTER TABLE "TestCase" ADD COLUMN     "workflowState" TEXT;

-- CreateTable
CREATE TABLE "Workflow" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "appliesTo" JSONB NOT NULL DEFAULT '[]',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "states" JSONB NOT NULL,
    "transitions" JSONB NOT NULL,
    "resetState" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Workflow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowTransition" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "itemCode" TEXT NOT NULL DEFAULT '',
    "itemVersion" INTEGER NOT NULL DEFAULT 1,
    "workflowKey" TEXT NOT NULL,
    "transitionKey" TEXT NOT NULL,
    "fromState" TEXT NOT NULL,
    "toState" TEXT NOT NULL,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "actorId" TEXT,
    "actorName" TEXT,
    "signed" BOOLEAN NOT NULL DEFAULT false,
    "signatureMeaning" TEXT,
    "signedAt" TIMESTAMP(3),
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowTransition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Workflow_projectId_idx" ON "Workflow"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "Workflow_projectId_key_key" ON "Workflow"("projectId", "key");

-- CreateIndex
CREATE INDEX "WorkflowTransition_projectId_entityType_entityId_createdAt_idx" ON "WorkflowTransition"("projectId", "entityType", "entityId", "createdAt");

-- AddForeignKey
ALTER TABLE "Workflow" ADD CONSTRAINT "Workflow_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowTransition" ADD CONSTRAINT "WorkflowTransition_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

