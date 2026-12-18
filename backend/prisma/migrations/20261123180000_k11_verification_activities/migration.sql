-- CreateTable
CREATE TABLE "VerificationActivityType" (
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "nameTr" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "VerificationActivityType_pkey" PRIMARY KEY ("projectId","key")
);

-- CreateTable
CREATE TABLE "RequirementVerificationActivity" (
    "id" TEXT NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "projectId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "requirementType" TEXT NOT NULL,
    "permissionComponent" TEXT NOT NULL,
    "activityTypeKey" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "typeNameTr" TEXT NOT NULL,
    "typeNameEn" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "notes" TEXT,
    "evidenceDocumentId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requirementVersion" INTEGER NOT NULL,
    "hashVersion" INTEGER NOT NULL DEFAULT 1,
    "contentHash" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "requestId" TEXT NOT NULL,
    "requestFingerprint" TEXT NOT NULL,

    CONSTRAINT "RequirementVerificationActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationActivityAuditScope" (
    "projectId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,

    CONSTRAINT "VerificationActivityAuditScope_pkey" PRIMARY KEY ("projectId","auditId")
);

-- CreateIndex
CREATE UNIQUE INDEX "RequirementVerificationActivity_seq_key" ON "RequirementVerificationActivity"("seq");

-- CreateIndex
CREATE INDEX "verification_activity_requirement_seq" ON "RequirementVerificationActivity"("projectId", "requirementId", "seq" DESC);

-- CreateIndex
CREATE INDEX "verification_activity_evidence" ON "RequirementVerificationActivity"("projectId", "evidenceDocumentId");

-- CreateIndex
CREATE UNIQUE INDEX "RequirementVerificationActivity_projectId_id_key" ON "RequirementVerificationActivity"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "verification_activity_request_key" ON "RequirementVerificationActivity"("projectId", "requirementId", "actorId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "VerificationActivityAuditScope_projectId_activityId_key" ON "VerificationActivityAuditScope"("projectId", "activityId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectDocument_projectId_id_key" ON "ProjectDocument"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_projectId_id_key" ON "AuditLog"("projectId", "id");

-- AddForeignKey
ALTER TABLE "VerificationActivityType" ADD CONSTRAINT "VerificationActivityType_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementVerificationActivity" ADD CONSTRAINT "RequirementVerificationActivity_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementVerificationActivity" ADD CONSTRAINT "RequirementVerificationActivity_projectId_activityTypeKey_fkey" FOREIGN KEY ("projectId", "activityTypeKey") REFERENCES "VerificationActivityType"("projectId", "key") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementVerificationActivity" ADD CONSTRAINT "RequirementVerificationActivity_projectId_evidenceDocument_fkey" FOREIGN KEY ("projectId", "evidenceDocumentId") REFERENCES "ProjectDocument"("projectId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationActivityAuditScope" ADD CONSTRAINT "VerificationActivityAuditScope_projectId_auditId_fkey" FOREIGN KEY ("projectId", "auditId") REFERENCES "AuditLog"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationActivityAuditScope" ADD CONSTRAINT "VerificationActivityAuditScope_projectId_activityId_fkey" FOREIGN KEY ("projectId", "activityId") REFERENCES "RequirementVerificationActivity"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
