-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "authProvider" TEXT NOT NULL DEFAULT 'local',
    "ldapId" TEXT,
    "ldapDn" TEXT,
    "ldapSyncedAt" TIMESTAMP(3),
    "name" TEXT NOT NULL,
    "initials" TEXT,
    "role" TEXT NOT NULL DEFAULT 'System Engineer',
    "roleKey" TEXT,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMember" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemRole" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" JSONB NOT NULL DEFAULT '{}',
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemAuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "codePrefix" TEXT NOT NULL DEFAULT 'PROJ',
    "partNoFormat" TEXT NOT NULL DEFAULT 'NNN.NN.NNN',
    "partNoBlockStep" INTEGER NOT NULL DEFAULT 10,
    "requireFourEyes" BOOLEAN NOT NULL DEFAULT false,
    "requireSignature" BOOLEAN NOT NULL DEFAULT false,
    "minApprovers" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDeletionLog" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "projectName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actor" TEXT,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectDeletionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectSnapshot" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 5,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "label" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "isBaseline" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT NOT NULL DEFAULT 'manual',
    "reason" TEXT,
    "restoredFromId" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'project',
    "modules" JSONB,
    "moduleKey" TEXT,
    "version" INTEGER,
    "setId" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BaselineSet" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "label" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "reason" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BaselineSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SnapshotItem" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SnapshotItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Comment" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorRole" TEXT,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDocument" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "ext" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "uploadedBy" TEXT,
    "content" BYTEA NOT NULL,
    "extractedText" TEXT,
    "textStatus" TEXT NOT NULL DEFAULT 'pending',
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Approval" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "voterId" TEXT NOT NULL,
    "voterName" TEXT NOT NULL,
    "decision" TEXT NOT NULL DEFAULT 'approve',
    "comment" TEXT,
    "invitedById" TEXT,
    "signedAt" TIMESTAMP(3),
    "signatureMeaning" TEXT,
    "signedContentVersion" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Approval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Component" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "partNo" TEXT,
    "partNoBlock" TEXT,
    "sortIndex" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Component_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectField" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "ProjectField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NavGroup" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NavGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NavItem" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "groupId" TEXT,
    "pageKey" TEXT NOT NULL,
    "label" TEXT,
    "fieldFilter" TEXT,
    "typeFilter" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "NavItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Requirement" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "parentId" TEXT,
    "text_id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL,
    "field" TEXT,
    "status" TEXT NOT NULL DEFAULT 'In Review',
    "version" INTEGER NOT NULL DEFAULT 1,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "author" TEXT,
    "approvalStatus" TEXT NOT NULL DEFAULT 'Pending',
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "relatedDocuments" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sourceDocumentId" TEXT,
    "sourceStart" INTEGER,
    "sourceEnd" INTEGER,
    "sourceQuote" TEXT,
    "sourceDocumentName" TEXT,
    "assigneeId" TEXT,
    "partNo" TEXT,
    "partNoBlock" TEXT,
    "componentId" TEXT,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "deleteReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequirementHistory" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "text_id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL,
    "field" TEXT,
    "status" TEXT NOT NULL,
    "approvalStatus" TEXT NOT NULL DEFAULT 'Pending',
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "author" TEXT,
    "relatedDocuments" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedBy" TEXT,
    "auditLogId" TEXT,

    CONSTRAINT "RequirementHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestCase" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "text_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL,
    "field" TEXT,
    "status" TEXT NOT NULL DEFAULT 'In Review',
    "verificationMethod" TEXT NOT NULL DEFAULT 'Test',
    "preconditions" TEXT NOT NULL DEFAULT '',
    "steps" JSONB NOT NULL DEFAULT '[]',
    "verificationStatus" TEXT NOT NULL DEFAULT 'Not Run',
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "author" TEXT,
    "approvalStatus" TEXT NOT NULL DEFAULT 'Pending',
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "assigneeId" TEXT,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "deleteReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestRun" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "projectId" TEXT NOT NULL,
    "testCaseId" TEXT NOT NULL,
    "testVersion" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "executedById" TEXT NOT NULL,
    "executedByName" TEXT NOT NULL,
    "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "environment" TEXT NOT NULL DEFAULT '',
    "build" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "stepResults" JSONB NOT NULL DEFAULT '[]',
    "evidence" TEXT NOT NULL DEFAULT '',
    "evidenceDocumentId" TEXT,
    "definitionApproved" BOOLEAN NOT NULL DEFAULT false,
    "definitionSnapshot" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequirementAssignee" (
    "requirementId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequirementAssignee_pkey" PRIMARY KEY ("requirementId","userId")
);

-- CreateTable
CREATE TABLE "TestCaseAssignee" (
    "testCaseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestCaseAssignee_pkey" PRIMARY KEY ("testCaseId","userId")
);

-- CreateTable
CREATE TABLE "AttributeDefinition" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "dataType" TEXT NOT NULL DEFAULT 'text',
    "options" JSONB,
    "multiple" BOOLEAN NOT NULL DEFAULT false,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "defaultValue" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttributeDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TraceabilityLink" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "isSuspect" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "TraceabilityLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GlossaryTerm" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "text_id" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "definition" TEXT NOT NULL DEFAULT '',
    "author" TEXT,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "deleteReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GlossaryTerm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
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
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedView" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT,
    "navKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'user',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "columns" JSONB NOT NULL DEFAULT '[]',
    "rowLayout" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemMigration" (
    "key" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemMigration_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "IdCounter" (
    "projectId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "IdCounter_pkey" PRIMARY KEY ("projectId","scope")
);

-- CreateTable
CREATE TABLE "UsedIdentifier" (
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsedIdentifier_pkey" PRIMARY KEY ("projectId","kind","value")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_ldapId_key" ON "User"("ldapId");

-- CreateIndex
CREATE INDEX "ProjectMember_projectId_idx" ON "ProjectMember"("projectId");

-- CreateIndex
CREATE INDEX "ProjectMember_userId_idx" ON "ProjectMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectMember_projectId_userId_key" ON "ProjectMember"("projectId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "SystemRole_key_key" ON "SystemRole"("key");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- CreateIndex
CREATE INDEX "SystemAuditLog_userId_idx" ON "SystemAuditLog"("userId");

-- CreateIndex
CREATE INDEX "SystemAuditLog_createdAt_idx" ON "SystemAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "ProjectSnapshot_projectId_idx" ON "ProjectSnapshot"("projectId");

-- CreateIndex
CREATE INDEX "ProjectSnapshot_projectId_createdAt_idx" ON "ProjectSnapshot"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ProjectSnapshot_projectId_isBaseline_idx" ON "ProjectSnapshot"("projectId", "isBaseline");

-- CreateIndex
CREATE INDEX "ProjectSnapshot_projectId_moduleKey_idx" ON "ProjectSnapshot"("projectId", "moduleKey");

-- CreateIndex
CREATE INDEX "ProjectSnapshot_setId_idx" ON "ProjectSnapshot"("setId");

-- CreateIndex
CREATE INDEX "ProjectSnapshot_projectId_clearanceLevel_idx" ON "ProjectSnapshot"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectSnapshot_projectId_name_key" ON "ProjectSnapshot"("projectId", "name");

-- CreateIndex
CREATE INDEX "BaselineSet_projectId_idx" ON "BaselineSet"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "BaselineSet_projectId_name_key" ON "BaselineSet"("projectId", "name");

-- CreateIndex
CREATE INDEX "SnapshotItem_snapshotId_idx" ON "SnapshotItem"("snapshotId");

-- CreateIndex
CREATE INDEX "SnapshotItem_snapshotId_entityType_idx" ON "SnapshotItem"("snapshotId", "entityType");

-- CreateIndex
CREATE INDEX "SnapshotItem_entityType_entityId_idx" ON "SnapshotItem"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "Comment_projectId_entityType_entityId_createdAt_idx" ON "Comment"("projectId", "entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "Comment_projectId_idx" ON "Comment"("projectId");

-- CreateIndex
CREATE INDEX "Comment_projectId_clearanceLevel_idx" ON "Comment"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "ProjectDocument_projectId_idx" ON "ProjectDocument"("projectId");

-- CreateIndex
CREATE INDEX "ProjectDocument_projectId_createdAt_idx" ON "ProjectDocument"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ProjectDocument_projectId_clearanceLevel_idx" ON "ProjectDocument"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "Approval_projectId_entityType_entityId_idx" ON "Approval"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "Approval_projectId_clearanceLevel_idx" ON "Approval"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "Approval_projectId_entityType_entityId_voterId_key" ON "Approval"("projectId", "entityType", "entityId", "voterId");

-- CreateIndex
CREATE INDEX "Component_projectId_parentId_idx" ON "Component"("projectId", "parentId");

-- CreateIndex
CREATE INDEX "Component_projectId_clearanceLevel_idx" ON "Component"("projectId", "clearanceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "Component_projectId_partNo_key" ON "Component"("projectId", "partNo");

-- CreateIndex
CREATE INDEX "ProjectField_projectId_idx" ON "ProjectField"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectField_projectId_name_key" ON "ProjectField"("projectId", "name");

-- CreateIndex
CREATE INDEX "NavGroup_projectId_idx" ON "NavGroup"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "NavGroup_projectId_name_key" ON "NavGroup"("projectId", "name");

-- CreateIndex
CREATE INDEX "NavItem_projectId_idx" ON "NavItem"("projectId");

-- CreateIndex
CREATE INDEX "Requirement_projectId_type_idx" ON "Requirement"("projectId", "type");

-- CreateIndex
CREATE INDEX "Requirement_projectId_parentId_idx" ON "Requirement"("projectId", "parentId");

-- CreateIndex
CREATE INDEX "Requirement_sourceDocumentId_idx" ON "Requirement"("sourceDocumentId");

-- CreateIndex
CREATE INDEX "Requirement_projectId_assigneeId_idx" ON "Requirement"("projectId", "assigneeId");

-- CreateIndex
CREATE INDEX "Requirement_projectId_componentId_idx" ON "Requirement"("projectId", "componentId");

-- CreateIndex
CREATE INDEX "Requirement_projectId_clearanceLevel_idx" ON "Requirement"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "Requirement_projectId_deletedAt_idx" ON "Requirement"("projectId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Requirement_projectId_text_id_key" ON "Requirement"("projectId", "text_id");

-- CreateIndex
CREATE UNIQUE INDEX "Requirement_projectId_partNo_key" ON "Requirement"("projectId", "partNo");

-- CreateIndex
CREATE UNIQUE INDEX "RequirementHistory_auditLogId_key" ON "RequirementHistory"("auditLogId");

-- CreateIndex
CREATE INDEX "RequirementHistory_projectId_idx" ON "RequirementHistory"("projectId");

-- CreateIndex
CREATE INDEX "RequirementHistory_requirementId_idx" ON "RequirementHistory"("requirementId");

-- CreateIndex
CREATE UNIQUE INDEX "RequirementHistory_requirementId_version_key" ON "RequirementHistory"("requirementId", "version");

-- CreateIndex
CREATE INDEX "TestCase_projectId_type_idx" ON "TestCase"("projectId", "type");

-- CreateIndex
CREATE INDEX "TestCase_projectId_assigneeId_idx" ON "TestCase"("projectId", "assigneeId");

-- CreateIndex
CREATE INDEX "TestCase_projectId_clearanceLevel_idx" ON "TestCase"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "TestCase_projectId_deletedAt_idx" ON "TestCase"("projectId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TestCase_projectId_text_id_key" ON "TestCase"("projectId", "text_id");

-- CreateIndex
CREATE UNIQUE INDEX "TestRun_seq_key" ON "TestRun"("seq");

-- CreateIndex
CREATE INDEX "TestRun_projectId_testCaseId_idx" ON "TestRun"("projectId", "testCaseId");

-- CreateIndex
CREATE INDEX "TestRun_testCaseId_seq_idx" ON "TestRun"("testCaseId", "seq");

-- CreateIndex
CREATE INDEX "RequirementAssignee_userId_idx" ON "RequirementAssignee"("userId");

-- CreateIndex
CREATE INDEX "RequirementAssignee_requirementId_order_idx" ON "RequirementAssignee"("requirementId", "order");

-- CreateIndex
CREATE INDEX "TestCaseAssignee_userId_idx" ON "TestCaseAssignee"("userId");

-- CreateIndex
CREATE INDEX "TestCaseAssignee_testCaseId_order_idx" ON "TestCaseAssignee"("testCaseId", "order");

-- CreateIndex
CREATE INDEX "AttributeDefinition_projectId_idx" ON "AttributeDefinition"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "AttributeDefinition_projectId_entityType_key_key" ON "AttributeDefinition"("projectId", "entityType", "key");

-- CreateIndex
CREATE INDEX "TraceabilityLink_projectId_type_idx" ON "TraceabilityLink"("projectId", "type");

-- CreateIndex
CREATE INDEX "TraceabilityLink_projectId_clearanceLevel_idx" ON "TraceabilityLink"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "TraceabilityLink_projectId_toId_idx" ON "TraceabilityLink"("projectId", "toId");

-- CreateIndex
CREATE INDEX "TraceabilityLink_projectId_fromId_idx" ON "TraceabilityLink"("projectId", "fromId");

-- CreateIndex
CREATE UNIQUE INDEX "TraceabilityLink_projectId_fromId_toId_type_key" ON "TraceabilityLink"("projectId", "fromId", "toId", "type");

-- CreateIndex
CREATE INDEX "GlossaryTerm_projectId_idx" ON "GlossaryTerm"("projectId");

-- CreateIndex
CREATE INDEX "GlossaryTerm_projectId_deletedAt_idx" ON "GlossaryTerm"("projectId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "GlossaryTerm_projectId_text_id_key" ON "GlossaryTerm"("projectId", "text_id");

-- CreateIndex
CREATE INDEX "AuditLog_projectId_idx" ON "AuditLog"("projectId");

-- CreateIndex
CREATE INDEX "AuditLog_projectId_clearanceLevel_idx" ON "AuditLog"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "AuditLog_projectId_createdAt_idx" ON "AuditLog"("projectId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AuditLog_projectId_entityId_idx" ON "AuditLog"("projectId", "entityId");

-- CreateIndex
CREATE INDEX "SavedView_projectId_navKey_idx" ON "SavedView"("projectId", "navKey");

-- CreateIndex
CREATE INDEX "SavedView_projectId_userId_navKey_idx" ON "SavedView"("projectId", "userId", "navKey");

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSnapshot" ADD CONSTRAINT "ProjectSnapshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSnapshot" ADD CONSTRAINT "ProjectSnapshot_setId_fkey" FOREIGN KEY ("setId") REFERENCES "BaselineSet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineSet" ADD CONSTRAINT "BaselineSet_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SnapshotItem" ADD CONSTRAINT "SnapshotItem_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "ProjectSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDocument" ADD CONSTRAINT "ProjectDocument_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Component" ADD CONSTRAINT "Component_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Component" ADD CONSTRAINT "Component_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Component"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectField" ADD CONSTRAINT "ProjectField_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NavGroup" ADD CONSTRAINT "NavGroup_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NavItem" ADD CONSTRAINT "NavItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NavItem" ADD CONSTRAINT "NavItem_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "NavGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "ProjectDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Requirement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Component"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementHistory" ADD CONSTRAINT "RequirementHistory_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "Requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementHistory" ADD CONSTRAINT "RequirementHistory_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementHistory" ADD CONSTRAINT "RequirementHistory_auditLogId_fkey" FOREIGN KEY ("auditLogId") REFERENCES "AuditLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestCase" ADD CONSTRAINT "TestCase_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestCase" ADD CONSTRAINT "TestCase_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestRun" ADD CONSTRAINT "TestRun_testCaseId_fkey" FOREIGN KEY ("testCaseId") REFERENCES "TestCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementAssignee" ADD CONSTRAINT "RequirementAssignee_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "Requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementAssignee" ADD CONSTRAINT "RequirementAssignee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestCaseAssignee" ADD CONSTRAINT "TestCaseAssignee_testCaseId_fkey" FOREIGN KEY ("testCaseId") REFERENCES "TestCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestCaseAssignee" ADD CONSTRAINT "TestCaseAssignee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttributeDefinition" ADD CONSTRAINT "AttributeDefinition_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TraceabilityLink" ADD CONSTRAINT "TraceabilityLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GlossaryTerm" ADD CONSTRAINT "GlossaryTerm_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdCounter" ADD CONSTRAINT "IdCounter_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsedIdentifier" ADD CONSTRAINT "UsedIdentifier_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

