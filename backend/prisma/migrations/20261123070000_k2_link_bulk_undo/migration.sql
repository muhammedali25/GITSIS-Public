-- CreateTable
CREATE TABLE "LinkBulkBatch" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "endpointIds" TEXT[],
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "LinkBulkBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LinkBulkBatch_projectId_actorId_idx" ON "LinkBulkBatch"("projectId", "actorId");

-- CreateIndex
CREATE INDEX "LinkBulkBatch_projectId_clearanceLevel_idx" ON "LinkBulkBatch"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "LinkBulkBatch_endpointIds_idx" ON "LinkBulkBatch" USING GIN ("endpointIds");

-- AddForeignKey
ALTER TABLE "LinkBulkBatch" ADD CONSTRAINT "LinkBulkBatch_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
