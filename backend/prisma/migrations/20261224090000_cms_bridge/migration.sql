-- CMS köprüsü (2026-12): serbest biçimli belge numarası + CMS'e giden olay kuyruğu.

-- 1) Numara kısıtı gevşer. Aynı ad korunur: legacy adoption bloğu (IF NOT EXISTS) eski katı kuralı geri koymaz.
ALTER TABLE "CmsNumberRequest" DROP CONSTRAINT IF EXISTS cms_number_check;
ALTER TABLE "CmsNumberRequest" ADD CONSTRAINT cms_number_check
  CHECK ("number" COLLATE "C" ~ '^[A-Z0-9][A-Z0-9._-]{1,98}[A-Z0-9]$');

-- 2) Giden kuyruk (transactional outbox). Gereksinim değişikliği ile aynı işlemde yazılır;
--    gönderim ayrı çalışan tarafından, yeniden denemeli yapılır. idempotencyKey CMS'te requestId olur.
CREATE TABLE "CmsOutbox" (
  "id" TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" TEXT,
  "result" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT cms_outbox_kind_check CHECK ("kind" IN ('document-update')),
  CONSTRAINT cms_outbox_status_check CHECK ("status" IN ('pending','sending','sent','failed','ignored'))
);
CREATE UNIQUE INDEX "CmsOutbox_idempotencyKey_key" ON "CmsOutbox" ("idempotencyKey");
CREATE INDEX "CmsOutbox_status_nextAttemptAt_idx" ON "CmsOutbox" ("status", "nextAttemptAt");
CREATE INDEX "CmsOutbox_projectId_createdAt_idx" ON "CmsOutbox" ("projectId", "createdAt");
