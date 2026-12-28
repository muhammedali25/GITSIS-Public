-- CMS köprüsü 2 (2026-12-23): ürün ağacı aktarımı, belge durum bildirimi, CMS'ten gelen olaylar.

-- 1) Ürün ağacı: CMS'ten aktarılan bileşen CMS parça numarasını AYRI alanda taşır. GITSIS'in kendi
--    Parça No'su (partNo, ortak numara uzayı) CMS numarasıyla karışmaz. Projede bir CMS parçası tek kalemdir.
ALTER TABLE "Component" ADD COLUMN "cmsPartNo" TEXT;
ALTER TABLE "Component" ADD COLUMN "cmsBomId" TEXT;
ALTER TABLE "Component" ADD COLUMN "cmsRevision" TEXT;
CREATE UNIQUE INDEX "Component_projectId_cmsPartNo_key" ON "Component" ("projectId", "cmsPartNo");

-- Aktarım kaydı: hangi revizyon/daldan, ne zaman, kim aldı (ağaç bundan sonra GITSIS'ten okunur).
CREATE TABLE "CmsTreeImport" (
  "id" TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  "bomId" TEXT NOT NULL,
  "revisionId" TEXT NOT NULL,
  "startPartNo" TEXT,
  "levels" INTEGER NOT NULL,
  "summary" JSONB NOT NULL DEFAULT '{}',
  "importedById" TEXT,
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CmsTreeImport_projectId_importedAt_idx" ON "CmsTreeImport" ("projectId", "importedAt");

-- 2) Belge durum bildirimi: CMS numaralı belgenin CMS'e son bildirilen durumu (değişiklik tespiti).
CREATE TABLE "CmsDocumentState" (
  "documentId" TEXT PRIMARY KEY,
  "documentNo" TEXT NOT NULL,
  "stateKey" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "CmsOutbox" DROP CONSTRAINT IF EXISTS cms_outbox_kind_check;
ALTER TABLE "CmsOutbox" ADD CONSTRAINT cms_outbox_kind_check CHECK ("kind" IN ('document-update', 'document-status'));

-- 3) CMS'ten gelen olaylar (doküman yeni sürümle yayın sürecine girdi / yayınlandı / pasife alındı).
CREATE TABLE "CmsInboundEvent" (
  "id" TEXT PRIMARY KEY,
  "eventId" TEXT NOT NULL,
  "documentNo" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "title" TEXT,
  "version" TEXT,
  "previousVersion" TEXT,
  "summary" TEXT,
  "url" TEXT,
  "occurredAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" TEXT NOT NULL DEFAULT 'open',
  "ackById" TEXT,
  "ackAt" TIMESTAMP(3),
  "ackNote" TEXT,
  -- Ürün ağacı olayı (event = 'bom_revision'): documentNo = parça no
  "bomId" TEXT,
  "revisionId" TEXT,
  "previousRevisionId" TEXT,
  CONSTRAINT cms_inbound_status_check CHECK ("status" IN ('open', 'acknowledged'))
);
CREATE TABLE "CmsEventAck" (
  "projectId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL REFERENCES "CmsInboundEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "ackById" TEXT NOT NULL,
  "ackAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ackNote" TEXT,
  PRIMARY KEY ("projectId","eventId")
);
CREATE UNIQUE INDEX "CmsInboundEvent_eventId_key" ON "CmsInboundEvent" ("eventId");
CREATE INDEX "CmsInboundEvent_documentNo_status_idx" ON "CmsInboundEvent" ("documentNo", "status");
CREATE INDEX "CmsInboundEvent_bomId_status_idx" ON "CmsInboundEvent" ("bomId", "status");
