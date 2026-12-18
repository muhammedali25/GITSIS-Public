-- CreateTable
CREATE TABLE "IntegrationEndpoint" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "allowHttp" BOOLEAN NOT NULL DEFAULT false,
    "maxClearance" INTEGER NOT NULL DEFAULT 1,
    "caPem" TEXT NOT NULL DEFAULT '',
    "timeoutMs" INTEGER NOT NULL DEFAULT 15000,
    "maxResponseBytes" INTEGER NOT NULL DEFAULT 2097152,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "secretEnc" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "lastTestAt" TIMESTAMP(3),
    "lastTestOk" BOOLEAN,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationBinding" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "externalProjectId" TEXT NOT NULL,
    "externalProjectName" TEXT NOT NULL DEFAULT '',
    "direction" TEXT NOT NULL DEFAULT 'both',
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "lastPulledAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalLink" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "bindingId" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL DEFAULT '',
    "externalUrl" TEXT NOT NULL DEFAULT '',
    "externalTitle" TEXT NOT NULL DEFAULT '',
    "externalStatus" TEXT NOT NULL DEFAULT '',
    "externalType" TEXT NOT NULL DEFAULT '',
    "externalUpdatedAt" TIMESTAMP(3),
    "lockVersion" INTEGER,
    "state" TEXT NOT NULL DEFAULT 'pending_create',
    "lastError" TEXT NOT NULL DEFAULT '',
    "lastErrorCode" TEXT NOT NULL DEFAULT '',
    "syncedVersion" INTEGER,
    "suggestion" TEXT NOT NULL DEFAULT '',
    "lastSyncedAt" TIMESTAMP(3),
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationJob" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "bindingId" TEXT NOT NULL,
    "linkId" TEXT,
    "kind" TEXT NOT NULL,
    "entityType" TEXT NOT NULL DEFAULT '',
    "entityId" TEXT NOT NULL DEFAULT '',
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "lastErrorCode" TEXT,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "IntegrationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalIdentity" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "profileId" TEXT,
    "sourceKey" TEXT NOT NULL,
    "externalKey" TEXT NOT NULL,
    "specObjectId" TEXT NOT NULL DEFAULT '',
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastImportedAt" TIMESTAMP(3),

    CONSTRAINT "ExternalIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoorsMappingProfile" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "content" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoorsMappingProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationEndpoint_name_key" ON "IntegrationEndpoint"("name");

-- CreateIndex
CREATE INDEX "IntegrationBinding_endpointId_idx" ON "IntegrationBinding"("endpointId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationBinding_projectId_endpointId_key" ON "IntegrationBinding"("projectId", "endpointId");

-- CreateIndex
CREATE INDEX "ExternalLink_projectId_entityType_entityId_idx" ON "ExternalLink"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "ExternalLink_bindingId_externalId_idx" ON "ExternalLink"("bindingId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalLink_bindingId_entityType_entityId_key" ON "ExternalLink"("bindingId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "IntegrationJob_status_nextAttemptAt_idx" ON "IntegrationJob"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "IntegrationJob_projectId_status_idx" ON "IntegrationJob"("projectId", "status");

-- CreateIndex
CREATE INDEX "IntegrationJob_linkId_idx" ON "IntegrationJob"("linkId");

-- CreateIndex
CREATE INDEX "ExternalIdentity_projectId_system_entityType_entityId_idx" ON "ExternalIdentity"("projectId", "system", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "ExternalIdentity_projectId_system_specObjectId_idx" ON "ExternalIdentity"("projectId", "system", "specObjectId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalIdentity_projectId_system_sourceKey_entityType_exte_key" ON "ExternalIdentity"("projectId", "system", "sourceKey", "entityType", "externalKey");

-- CreateIndex
CREATE UNIQUE INDEX "DoorsMappingProfile_projectId_key_key" ON "DoorsMappingProfile"("projectId", "key");

-- AddForeignKey
ALTER TABLE "IntegrationBinding" ADD CONSTRAINT "IntegrationBinding_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "IntegrationEndpoint"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalLink" ADD CONSTRAINT "ExternalLink_bindingId_fkey" FOREIGN KEY ("bindingId") REFERENCES "IntegrationBinding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationJob" ADD CONSTRAINT "IntegrationJob_bindingId_fkey" FOREIGN KEY ("bindingId") REFERENCES "IntegrationBinding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

