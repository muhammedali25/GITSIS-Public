-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "dataModelVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ItemType" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "nameTr" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "level" TEXT NOT NULL DEFAULT 'other',
    "rank" INTEGER NOT NULL DEFAULT 0,
    "prefix" TEXT NOT NULL,
    "icon" TEXT,
    "color" TEXT,
    "defaultAttributes" JSONB NOT NULL DEFAULT '{}',
    "permissionComponent" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkType" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "forwardNameTr" TEXT NOT NULL,
    "forwardNameEn" TEXT NOT NULL,
    "backwardNameTr" TEXT NOT NULL,
    "backwardNameEn" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL,
    "definesTree" BOOLEAN NOT NULL DEFAULT false,
    "countsAsVerification" BOOLEAN NOT NULL DEFAULT false,
    "suspectOnSourceChange" BOOLEAN NOT NULL DEFAULT false,
    "suspectOnTargetChange" BOOLEAN NOT NULL DEFAULT false,
    "permissionKey" TEXT NOT NULL DEFAULT 'link_satisfies',
    "cardinality" JSONB NOT NULL DEFAULT '{}',
    "rank" INTEGER NOT NULL DEFAULT 0,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkRule" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "linkTypeKey" TEXT NOT NULL,
    "fromItemType" TEXT NOT NULL,
    "toItemType" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL DEFAULT true,
    "isPrimaryParentRule" BOOLEAN NOT NULL DEFAULT false,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ItemType_projectId_idx" ON "ItemType"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ItemType_projectId_key_key" ON "ItemType"("projectId", "key");

-- CreateIndex
CREATE INDEX "LinkType_projectId_idx" ON "LinkType"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "LinkType_projectId_key_key" ON "LinkType"("projectId", "key");

-- CreateIndex
CREATE INDEX "LinkRule_projectId_linkTypeKey_idx" ON "LinkRule"("projectId", "linkTypeKey");

-- CreateIndex
CREATE UNIQUE INDEX "LinkRule_projectId_linkTypeKey_fromItemType_toItemType_key" ON "LinkRule"("projectId", "linkTypeKey", "fromItemType", "toItemType");

-- AddForeignKey
ALTER TABLE "ItemType" ADD CONSTRAINT "ItemType_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkType" ADD CONSTRAINT "LinkType_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkRule" ADD CONSTRAINT "LinkRule_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

