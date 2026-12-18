-- CreateTable
CREATE TABLE "WhatIfAnalysis" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "planVersion" INTEGER NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "data" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatIfAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatIfAnalysisRef" (
    "projectId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT '',
    "sourceComponent" TEXT NOT NULL DEFAULT '',
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "WhatIfAnalysisRef_pkey" PRIMARY KEY ("analysisId","kind","entityId","sourceType","sourceComponent")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfAnalysis_projectId_id_key" ON "WhatIfAnalysis"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatIfAnalysis_scenarioId_seq_key" ON "WhatIfAnalysis"("scenarioId", "seq");

-- CreateIndex
CREATE INDEX "WhatIfAnalysisRef_projectId_kind_entityId_idx" ON "WhatIfAnalysisRef"("projectId", "kind", "entityId");

-- AddForeignKey
ALTER TABLE "WhatIfAnalysis" ADD CONSTRAINT "WhatIfAnalysis_projectId_scenarioId_fkey" FOREIGN KEY ("projectId", "scenarioId") REFERENCES "WhatIfScenario"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatIfAnalysisRef" ADD CONSTRAINT "WhatIfAnalysisRef_projectId_analysisId_fkey" FOREIGN KEY ("projectId", "analysisId") REFERENCES "WhatIfAnalysis"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
