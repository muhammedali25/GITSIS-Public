-- CreateTable
CREATE TABLE "ProjectVisit" (
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "lastVisitAt" TIMESTAMP(3) NOT NULL,
    "previousVisitAt" TIMESTAMP(3),
    "workCounts" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectVisit_pkey" PRIMARY KEY ("userId","projectId")
);

-- CreateIndex
CREATE INDEX "ProjectVisit_projectId_idx" ON "ProjectVisit"("projectId");

