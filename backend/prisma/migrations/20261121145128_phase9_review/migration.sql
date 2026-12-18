-- Faz 2 (gozden gecirme): zincirli yorumlar, degisiklik onerileri, gozden gecirme
-- kampanyasi / bulgu / kayit, bildirim + tercih + izleme, e-posta giden kutusu;
-- Project.approvalRequiresClosedReview, RequirementHistory.changeProposalId,
-- User.email. Yalniz EKLEME (veri kaybi yok). Eski duz Comment satirlarinin
-- zincirlere gocu semadan SONRA scripts/db-migrate.mjs ->
-- scripts/migrate-comment-threads.mjs (src/threads.js migrateCommentThreads,
-- SystemMigration defteri 'comment-threads-v1') ile yapilir. Gizlilik
-- tetikleyicileri ve gozden gecirme kaydinin degistirilemezligi prisma/ldap-abac.sql icindedir.

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "approvalRequiresClosedReview" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "RequirementHistory" ADD COLUMN     "changeProposalId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "email" TEXT;

-- CreateTable
CREATE TABLE "CommentThread" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "anchorField" TEXT,
    "anchorStart" INTEGER,
    "anchorEnd" INTEGER,
    "anchorQuote" TEXT,
    "anchorVersion" INTEGER,
    "createdBy" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "reopenedBy" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "commentCount" INTEGER NOT NULL DEFAULT 0,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyCommentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommentThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ThreadComment" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorRole" TEXT,
    "body" TEXT NOT NULL,
    "mentions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "editCount" INTEGER NOT NULL DEFAULT 0,
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "deleteReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ThreadComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ThreadCommentEdit" (
    "id" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "previousBody" TEXT NOT NULL,
    "previousMentions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "editedBy" TEXT NOT NULL,
    "editedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ThreadCommentEdit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeProposal" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "baseVersion" INTEGER NOT NULL,
    "baseValue" TEXT NOT NULL,
    "proposedValue" TEXT NOT NULL,
    "appliedValue" TEXT,
    "rationale" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "diff" JSONB NOT NULL DEFAULT '[]',
    "proposerId" TEXT NOT NULL,
    "proposerName" TEXT NOT NULL,
    "campaignId" TEXT,
    "findingId" TEXT,
    "decidedBy" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "appliedVersion" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewCampaign" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scopeType" TEXT NOT NULL,
    "documentId" TEXT,
    "scopeNodeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scopeItems" JSONB NOT NULL DEFAULT '[]',
    "requiredRoles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dueAt" TIMESTAMP(3),
    "moderatorId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3),
    "openedBy" TEXT,
    "dispositionAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "closeSignedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,
    "dueSoonNotifiedAt" TIMESTAMP(3),
    "overdueNotifiedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewParticipant" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "verdict" TEXT,
    "verdictComment" TEXT,
    "verdictAt" TIMESTAMP(3),
    "signedAt" TIMESTAMP(3),
    "signatureMeaning" TEXT,
    "waived" BOOLEAN NOT NULL DEFAULT false,
    "waivedBy" TEXT,
    "waivedAt" TIMESTAMP(3),
    "waiveReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewItem" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "component" TEXT,
    "sortIndex" INTEGER NOT NULL DEFAULT 0,
    "sectionNumber" TEXT,
    "versionAtStart" INTEGER NOT NULL,
    "contentAtStart" JSONB NOT NULL DEFAULT '{}',
    "versionAtClose" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewItemMark" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "versionReviewed" INTEGER NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewItemMark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewFinding" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "anchorField" TEXT,
    "anchorStart" INTEGER,
    "anchorEnd" INTEGER,
    "anchorQuote" TEXT,
    "anchorVersion" INTEGER,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorRoleKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "disposition" TEXT,
    "dispositionRationale" TEXT,
    "dispositionedBy" TEXT,
    "dispositionedByName" TEXT,
    "dispositionedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "closedAt" TIMESTAMP(3),
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "proposalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewFindingEvent" (
    "id" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "disposition" TEXT,
    "text" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewFindingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewRecord" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "contentHash" TEXT NOT NULL,
    "entityIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "signed" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "target" JSONB NOT NULL DEFAULT '{}',
    "actorId" TEXT,
    "actorName" TEXT,
    "groupKey" TEXT,
    "count" INTEGER NOT NULL DEFAULT 1,
    "redacted" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "userId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "inApp" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId","eventType")
);

-- CreateTable
CREATE TABLE "Watch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Watch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboundMail" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "notificationId" TEXT,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "textBody" TEXT NOT NULL,
    "htmlBody" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboundMail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CommentThread_legacyCommentId_key" ON "CommentThread"("legacyCommentId");

-- CreateIndex
CREATE INDEX "CommentThread_projectId_entityType_entityId_idx" ON "CommentThread"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "CommentThread_projectId_status_idx" ON "CommentThread"("projectId", "status");

-- CreateIndex
CREATE INDEX "CommentThread_projectId_clearanceLevel_idx" ON "CommentThread"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "ThreadComment_threadId_createdAt_idx" ON "ThreadComment"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "ThreadComment_projectId_authorId_idx" ON "ThreadComment"("projectId", "authorId");

-- CreateIndex
CREATE INDEX "ThreadCommentEdit_commentId_editedAt_idx" ON "ThreadCommentEdit"("commentId", "editedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeProposal_findingId_key" ON "ChangeProposal"("findingId");

-- CreateIndex
CREATE INDEX "ChangeProposal_projectId_entityType_entityId_status_idx" ON "ChangeProposal"("projectId", "entityType", "entityId", "status");

-- CreateIndex
CREATE INDEX "ChangeProposal_projectId_status_idx" ON "ChangeProposal"("projectId", "status");

-- CreateIndex
CREATE INDEX "ChangeProposal_projectId_proposerId_idx" ON "ChangeProposal"("projectId", "proposerId");

-- CreateIndex
CREATE INDEX "ChangeProposal_projectId_clearanceLevel_idx" ON "ChangeProposal"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeProposal_projectId_seq_key" ON "ChangeProposal"("projectId", "seq");

-- CreateIndex
CREATE INDEX "ReviewCampaign_projectId_status_idx" ON "ReviewCampaign"("projectId", "status");

-- CreateIndex
CREATE INDEX "ReviewCampaign_projectId_clearanceLevel_idx" ON "ReviewCampaign"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewCampaign_projectId_seq_key" ON "ReviewCampaign"("projectId", "seq");

-- CreateIndex
CREATE INDEX "ReviewParticipant_projectId_userId_idx" ON "ReviewParticipant"("projectId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewParticipant_campaignId_userId_key" ON "ReviewParticipant"("campaignId", "userId");

-- CreateIndex
CREATE INDEX "ReviewItem_projectId_entityType_entityId_idx" ON "ReviewItem"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "ReviewItem_campaignId_sortIndex_idx" ON "ReviewItem"("campaignId", "sortIndex");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewItem_campaignId_entityType_entityId_key" ON "ReviewItem"("campaignId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "ReviewItemMark_campaignId_userId_idx" ON "ReviewItemMark"("campaignId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewItemMark_itemId_userId_key" ON "ReviewItemMark"("itemId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewFinding_proposalId_key" ON "ReviewFinding"("proposalId");

-- CreateIndex
CREATE INDEX "ReviewFinding_campaignId_status_idx" ON "ReviewFinding"("campaignId", "status");

-- CreateIndex
CREATE INDEX "ReviewFinding_projectId_entityType_entityId_idx" ON "ReviewFinding"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "ReviewFinding_projectId_authorId_idx" ON "ReviewFinding"("projectId", "authorId");

-- CreateIndex
CREATE INDEX "ReviewFinding_projectId_clearanceLevel_idx" ON "ReviewFinding"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewFinding_projectId_seq_key" ON "ReviewFinding"("projectId", "seq");

-- CreateIndex
CREATE INDEX "ReviewFindingEvent_findingId_createdAt_idx" ON "ReviewFindingEvent"("findingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewRecord_campaignId_key" ON "ReviewRecord"("campaignId");

-- CreateIndex
CREATE INDEX "ReviewRecord_projectId_createdAt_idx" ON "ReviewRecord"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ReviewRecord_projectId_clearanceLevel_idx" ON "ReviewRecord"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_updatedAt_idx" ON "Notification"("userId", "readAt", "updatedAt");

-- CreateIndex
CREATE INDEX "Notification_userId_groupKey_readAt_idx" ON "Notification"("userId", "groupKey", "readAt");

-- CreateIndex
CREATE INDEX "Notification_userId_updatedAt_idx" ON "Notification"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "Watch_projectId_entityType_entityId_idx" ON "Watch"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "Watch_userId_entityType_entityId_key" ON "Watch"("userId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "OutboundMail_status_nextAttemptAt_idx" ON "OutboundMail"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboundMail_userId_idx" ON "OutboundMail"("userId");

-- AddForeignKey
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ThreadComment" ADD CONSTRAINT "ThreadComment_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "CommentThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ThreadCommentEdit" ADD CONSTRAINT "ThreadCommentEdit_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "ThreadComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeProposal" ADD CONSTRAINT "ChangeProposal_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewCampaign" ADD CONSTRAINT "ReviewCampaign_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewParticipant" ADD CONSTRAINT "ReviewParticipant_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ReviewCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewItem" ADD CONSTRAINT "ReviewItem_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ReviewCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewItemMark" ADD CONSTRAINT "ReviewItemMark_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ReviewItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewFinding" ADD CONSTRAINT "ReviewFinding_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ReviewCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewFinding" ADD CONSTRAINT "ReviewFinding_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ReviewItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewFindingEvent" ADD CONSTRAINT "ReviewFindingEvent_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "ReviewFinding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewRecord" ADD CONSTRAINT "ReviewRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewRecord" ADD CONSTRAINT "ReviewRecord_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ReviewCampaign"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watch" ADD CONSTRAINT "Watch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watch" ADD CONSTRAINT "Watch_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

