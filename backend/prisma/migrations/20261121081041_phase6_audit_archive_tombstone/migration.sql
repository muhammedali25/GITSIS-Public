-- AlterTable
ALTER TABLE "ProjectDeletionLog" ADD COLUMN     "actorName" TEXT,
ADD COLUMN     "archivedAuditRows" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "UserTombstone" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "roleKey" TEXT,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedBy" TEXT,

    CONSTRAINT "UserTombstone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArchivedAuditLog" (
    "id" TEXT NOT NULL,
    "deletionId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "action" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "textId" TEXT,
    "field" TEXT,
    "oldValue" TEXT,
    "newValue" TEXT,
    "message" TEXT,
    "reason" TEXT,
    "actor" TEXT,
    "actorName" TEXT,
    "actorUsername" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArchivedAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserTombstone_username_idx" ON "UserTombstone"("username");

-- CreateIndex
CREATE INDEX "ArchivedAuditLog_deletionId_createdAt_idx" ON "ArchivedAuditLog"("deletionId", "createdAt");

-- CreateIndex
CREATE INDEX "ArchivedAuditLog_projectId_idx" ON "ArchivedAuditLog"("projectId");

-- AddForeignKey
ALTER TABLE "ArchivedAuditLog" ADD CONSTRAINT "ArchivedAuditLog_deletionId_fkey" FOREIGN KEY ("deletionId") REFERENCES "ProjectDeletionLog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

