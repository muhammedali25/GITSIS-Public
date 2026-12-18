-- 50 madde (31, 32): onay son tarihi ve onay devri. Yalniz ekleyici.
CREATE TABLE "ApprovalDeadline" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "setById" TEXT,
  "dueSoonNotifiedAt" TIMESTAMP(3),
  "overdueNotifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApprovalDeadline_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ApprovalDeadline_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ApprovalDeadline_projectId_scope_targetId_key" ON "ApprovalDeadline"("projectId", "scope", "targetId");
CREATE INDEX IF NOT EXISTS "ApprovalDeadline_dueAt_idx" ON "ApprovalDeadline"("dueAt");

CREATE TABLE "ApprovalDelegation" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "fromUserId" TEXT NOT NULL,
  "toUserId" TEXT NOT NULL,
  "byUserId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApprovalDelegation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ApprovalDelegation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ApprovalDelegation_projectId_documentId_idx" ON "ApprovalDelegation"("projectId", "documentId");
