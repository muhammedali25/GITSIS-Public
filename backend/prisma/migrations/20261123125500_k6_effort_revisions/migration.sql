-- CreateTable
CREATE TABLE "WhatIfEffortRevision" (
    "action" TEXT NOT NULL DEFAULT 'WHAT_IF_EFFORT_MODEL_UPDATE',
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "coefficients" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatIfEffortRevision_pkey" PRIMARY KEY ("projectId","version")
);

-- AddForeignKey
ALTER TABLE "WhatIfEffortRevision" ADD CONSTRAINT "WhatIfEffortRevision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
