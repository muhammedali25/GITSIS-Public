CREATE TABLE "ImportUndoBatch" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL CHECK ("clearanceLevel" BETWEEN 1 AND 5),
    "counts" JSONB NOT NULL,
    "manifest" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    CONSTRAINT "ImportUndoBatch_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ImportUndoBatch_projectId_fkey" FOREIGN KEY ("projectId")
        REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ImportUndoBatch_projectId_actorId_createdAt_id_idx"
    ON "ImportUndoBatch"("projectId", "actorId", "createdAt", "id");
