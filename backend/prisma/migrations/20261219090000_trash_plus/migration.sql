CREATE TABLE "TrashArchive" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "originalId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "code" TEXT,
    "clearanceLevel" INTEGER NOT NULL CHECK ("clearanceLevel" BETWEEN 1 AND 5),
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedBy" TEXT NOT NULL,
    "deletedByName" TEXT NOT NULL,
    "deleteReason" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "content" BYTEA,
    CONSTRAINT "TrashArchive_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TrashArchive_kind_check" CHECK (
      ("kind" = 'file' AND "content" IS NOT NULL) OR
      ("kind" = 'document' AND "content" IS NULL)
    ),
    CONSTRAINT "TrashArchive_projectId_fkey" FOREIGN KEY ("projectId")
      REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TrashArchive_projectId_kind_originalId_key" ON "TrashArchive"("projectId", "kind", "originalId");
CREATE INDEX "TrashArchive_projectId_kind_deletedAt_id_idx" ON "TrashArchive"("projectId", "kind", "deletedAt", "id");
