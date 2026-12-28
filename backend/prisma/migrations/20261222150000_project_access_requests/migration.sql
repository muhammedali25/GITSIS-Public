CREATE TABLE "ProjectAccessRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "requesterId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "roleKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectAccessRequest_decision" CHECK (
      ("status" = 'pending' AND "decidedAt" IS NULL AND "decidedBy" IS NULL AND "roleKey" IS NULL)
      OR ("status" IN ('approved','rejected') AND "decidedBy" IS NOT NULL AND "decidedAt" IS NOT NULL
          AND ("status" = 'approved') = ("roleKey" IS NOT NULL))
    )
);
CREATE UNIQUE INDEX "ProjectAccessRequest_pending" ON "ProjectAccessRequest"("projectId","requesterId")
  WHERE "status" = 'pending';
CREATE INDEX "ProjectAccessRequest_projectId_status_createdAt_idx" ON "ProjectAccessRequest"("projectId","status","createdAt");
CREATE INDEX "ProjectAccessRequest_requesterId_projectId_createdAt_idx" ON "ProjectAccessRequest"("requesterId","projectId","createdAt");
