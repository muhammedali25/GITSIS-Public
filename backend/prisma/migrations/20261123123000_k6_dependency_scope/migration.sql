-- CreateTable
CREATE TABLE "WhatIfDependency" (
    "projectId" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT '',
    "sourceComponent" TEXT NOT NULL DEFAULT '',
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "WhatIfDependency_pkey" PRIMARY KEY ("scenarioId","kind","entityId","sourceType","sourceComponent")
);

-- CreateIndex
CREATE INDEX "WhatIfDependency_projectId_kind_entityId_idx" ON "WhatIfDependency"("projectId", "kind", "entityId");

-- AddForeignKey
ALTER TABLE "WhatIfDependency" ADD CONSTRAINT "WhatIfDependency_projectId_scenarioId_fkey" FOREIGN KEY ("projectId", "scenarioId") REFERENCES "WhatIfScenario"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
