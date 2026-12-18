-- CreateTable
CREATE TABLE "WhatIfScenario" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "ownerId" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "planVersion" INTEGER NOT NULL DEFAULT 1,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatIfScenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatIfOperation" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "planVersion" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "operationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "baseVersion" INTEGER NOT NULL,
    "field" TEXT NOT NULL,
    "proposedValue" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceComponent" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "WhatIfOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatIfEvent" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatIfEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatIfScenario_projectId_createdAt_id_idx" ON "WhatIfScenario"("projectId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfScenario_projectId_id_key" ON "WhatIfScenario"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfScenario_projectId_seq_key" ON "WhatIfScenario"("projectId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfScenario_projectId_code_key" ON "WhatIfScenario"("projectId", "code");

-- CreateIndex
CREATE INDEX "WhatIfOperation_projectId_entityType_entityId_idx" ON "WhatIfOperation"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfOperation_scenarioId_planVersion_position_key" ON "WhatIfOperation"("scenarioId", "planVersion", "position");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfOperation_scenarioId_planVersion_operationId_key" ON "WhatIfOperation"("scenarioId", "planVersion", "operationId");

-- CreateIndex
CREATE INDEX "WhatIfEvent_projectId_scenarioId_createdAt_idx" ON "WhatIfEvent"("projectId", "scenarioId", "createdAt");

-- AddForeignKey
ALTER TABLE "WhatIfScenario" ADD CONSTRAINT "WhatIfScenario_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfOperation" ADD CONSTRAINT "WhatIfOperation_projectId_scenarioId_fkey" FOREIGN KEY ("projectId", "scenarioId") REFERENCES "WhatIfScenario"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfEvent" ADD CONSTRAINT "WhatIfEvent_projectId_scenarioId_fkey" FOREIGN KEY ("projectId", "scenarioId") REFERENCES "WhatIfScenario"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
