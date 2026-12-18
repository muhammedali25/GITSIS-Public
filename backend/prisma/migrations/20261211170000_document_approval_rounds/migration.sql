-- Belge onayi (ANALIZ-2026-12-11/07-belge-onayi-tasarimi): onayin birimi belge.
-- Yalniz ekleyici + geri doldurma. Tetikleyiciler ve kismi tekil dizinler prisma/ldap-abac.sql'dedir.
-- Idempotent yazildi (IF NOT EXISTS / NOT EXISTS): test, dosyayi db push edilmis semada da calistirir.
ALTER TABLE "Document" ADD COLUMN IF NOT EXISTS "editorIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "DocumentApprovalRound" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "no" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "sentById" TEXT,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueAt" TIMESTAMP(3),
  "note" TEXT,
  "completedAt" TIMESTAMP(3),
  "closedById" TEXT,
  "closedAt" TIMESTAMP(3),
  "closeReason" TEXT,
  "startVersions" JSONB NOT NULL DEFAULT '{}',
  "endVersions" JSONB,
  "approverIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentApprovalRound_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentApprovalRound_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DocumentApprovalRound_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "DocumentApprovalRound_documentId_no_key" ON "DocumentApprovalRound"("documentId", "no");
CREATE INDEX IF NOT EXISTS "DocumentApprovalRound_projectId_status_idx" ON "DocumentApprovalRound"("projectId", "status");

CREATE TABLE IF NOT EXISTS "DocumentApprovalDecision" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "roundId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "comment" TEXT,
  "signedAt" TIMESTAMP(3),
  "signatureMeaning" TEXT,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "invalidatedAt" TIMESTAMP(3),
  "invalidatedReason" TEXT,
  "invalidationNotified" BOOLEAN NOT NULL DEFAULT false,
  "answeredAt" TIMESTAMP(3),
  "versionSummary" JSONB,
  CONSTRAINT "DocumentApprovalDecision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentApprovalDecision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DocumentApprovalDecision_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "DocumentApprovalRound"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "DocumentApprovalDecision_roundId_userId_key" ON "DocumentApprovalDecision"("roundId", "userId");
CREATE INDEX IF NOT EXISTS "DocumentApprovalDecision_projectId_userId_idx" ON "DocumentApprovalDecision"("projectId", "userId");

CREATE TABLE IF NOT EXISTS "DocumentVisit" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "visitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "previousAt" TIMESTAMP(3),
  CONSTRAINT "DocumentVisit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentVisit_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DocumentVisit_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "DocumentVisit_documentId_userId_key" ON "DocumentVisit"("documentId", "userId");

CREATE TABLE IF NOT EXISTS "DocumentPendingChange" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "nodeId" TEXT NOT NULL,
  "itemType" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "baseVersion" INTEGER,
  "baseValue" JSONB,
  "basePosition" JSONB,
  "authorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "firstAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "note" TEXT,
  CONSTRAINT "DocumentPendingChange_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentPendingChange_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DocumentPendingChange_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "DocumentPendingChange_documentId_status_idx" ON "DocumentPendingChange"("documentId", "status");
CREATE INDEX IF NOT EXISTS "DocumentPendingChange_projectId_status_idx" ON "DocumentPendingChange"("projectId", "status");

-- ---------------------------------------------------------------------------
-- Geri doldurma (tasarim 4): onaya gonderilmis ve tamamlanmamis belge -> acik tur; tamamlanmis
-- belge -> tamamlanmis tur. Baslangic noktasi = goc anindaki bloklar. Turu olan belge atlanir.
-- ---------------------------------------------------------------------------
WITH items AS (
  SELECT n."documentId", n."projectId", COALESCE(n."requirementId", n."testCaseId") AS item_id
    FROM "DocumentNode" n
    LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
    LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
   WHERE n."kind" IN ('requirement', 'testItem') AND (r.id IS NOT NULL OR t.id IS NOT NULL)
),
totals AS (SELECT "documentId", COUNT(*)::int AS n FROM items GROUP BY "documentId"),
full_voters AS (
  SELECT i."documentId", array_agg(DISTINCT x."voterId") AS ids
    FROM (SELECT i."documentId", a."voterId", COUNT(DISTINCT a."entityId")::int AS c
            FROM items i
            JOIN "Approval" a ON a."projectId" = i."projectId" AND a."entityId" = i.item_id
           WHERE COALESCE(a."decision", 'approve') = 'approve'
           GROUP BY i."documentId", a."voterId") x
    JOIN totals tt ON tt."documentId" = x."documentId" AND tt.n = x.c
    JOIN items i ON i."documentId" = x."documentId"
   GROUP BY i."documentId"
)
INSERT INTO "DocumentApprovalRound" ("id", "projectId", "documentId", "no", "status", "sentById", "sentAt", "dueAt",
       "completedAt", "startVersions", "endVersions", "approverIds", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."projectId", d.id, 1,
       CASE WHEN d."approvalCompletedAt" IS NOT NULL OR d."status" = 'approved' THEN 'completed' ELSE 'open' END,
       d."approvalSentById", COALESCE(d."approvalSentAt", d."approvalCompletedAt", CURRENT_TIMESTAMP),
       (SELECT a."dueAt" FROM "ApprovalDeadline" a
         WHERE a."projectId" = d."projectId" AND a."scope" = 'document' AND a."targetId" = d.id),
       CASE WHEN d."approvalCompletedAt" IS NOT NULL OR d."status" = 'approved'
            THEN COALESCE(d."approvalCompletedAt", CURRENT_TIMESTAMP) END,
       COALESCE(snap.v, '{}'::jsonb),
       CASE WHEN d."approvalCompletedAt" IS NOT NULL OR d."status" = 'approved' THEN COALESCE(snap.v, '{}'::jsonb) END,
       CASE WHEN cardinality(d."approverIds") > 0 THEN d."approverIds"
            ELSE COALESCE((SELECT f.ids FROM full_voters f WHERE f."documentId" = d.id), ARRAY[]::TEXT[]) END,
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "Document" d
  LEFT JOIN LATERAL (
    SELECT jsonb_object_agg(n.id, jsonb_build_object(
             'version', n.version, 'parentNodeId', n."parentNodeId", 'sortKey', n."sortKey", 'kind', n."kind",
             'itemId', COALESCE(n."requirementId", n."testCaseId"), 'itemVersion', COALESCE(r.version, t.version))) AS v
      FROM "DocumentNode" n
      LEFT JOIN "Requirement" r ON r.id = n."requirementId"
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
     WHERE n."documentId" = d.id) snap ON true
 WHERE (d."approvalSentAt" IS NOT NULL OR d."approvalCompletedAt" IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM "DocumentApprovalRound" x WHERE x."documentId" = d.id);

-- Eski madde oylari karara: kisinin belgedeki TUM maddeleri onayliysa 'approve'; aksi halde bir
-- duzenleme istegi / reddi varsa 'changes' (son gerekcesiyle). Yalniz karari hic olmayan turlere.
WITH items AS (
  SELECT n."documentId", n."projectId", COALESCE(n."requirementId", n."testCaseId") AS item_id
    FROM "DocumentNode" n
    LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
    LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
   WHERE n."kind" IN ('requirement', 'testItem') AND (r.id IS NOT NULL OR t.id IS NOT NULL)
),
totals AS (SELECT "documentId", COUNT(*)::int AS n FROM items GROUP BY "documentId"),
rounds AS (
  SELECT r.* FROM "DocumentApprovalRound" r
   WHERE NOT EXISTS (SELECT 1 FROM "DocumentApprovalDecision" x WHERE x."roundId" = r.id)
),
votes AS (
  SELECT r.id AS round_id, r."projectId", r."documentId", u.uid AS user_id,
         COUNT(DISTINCT a."entityId") FILTER (WHERE COALESCE(a."decision", 'approve') = 'approve')::int AS approved,
         COUNT(*) FILTER (WHERE a."decision" IN ('changes', 'reject'))::int AS returned,
         MAX(a."updatedAt") AS at,
         (array_agg(a."comment" ORDER BY a."updatedAt" DESC)
            FILTER (WHERE a."decision" IN ('changes', 'reject') AND a."comment" IS NOT NULL))[1] AS comment,
         MAX(a."signedAt") AS signed_at
    FROM rounds r
    CROSS JOIN LATERAL unnest(r."approverIds") AS u(uid)
    JOIN items i ON i."documentId" = r."documentId"
    LEFT JOIN "Approval" a ON a."projectId" = r."projectId" AND a."entityId" = i.item_id AND a."voterId" = u.uid
   GROUP BY r.id, r."projectId", r."documentId", u.uid
)
INSERT INTO "DocumentApprovalDecision" ("id", "projectId", "documentId", "roundId", "userId", "decision", "comment",
       "signedAt", "signatureMeaning", "decidedAt")
SELECT gen_random_uuid()::text, v."projectId", v."documentId", v.round_id, v.user_id,
       CASE WHEN v.approved = tt.n THEN 'approve' ELSE 'changes' END,
       CASE WHEN v.approved = tt.n THEN NULL ELSE COALESCE(v.comment, 'Eski madde oylarından aktarıldı.') END,
       CASE WHEN v.approved = tt.n THEN v.signed_at END,
       CASE WHEN v.approved = tt.n AND v.signed_at IS NOT NULL THEN 'approve' END,
       COALESCE(v.at, CURRENT_TIMESTAMP)
  FROM votes v JOIN totals tt ON tt."documentId" = v."documentId"
 WHERE v.approved = tt.n OR v.returned > 0;
