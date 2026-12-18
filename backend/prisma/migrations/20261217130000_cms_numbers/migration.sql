-- Older numbers are preserved, even if entered with other formats.
ALTER TABLE "Document" ADD COLUMN "cmsNumberRequestId" TEXT;
CREATE UNIQUE INDEX "Document_cmsNumberRequestId_key" ON "Document" ("cmsNumberRequestId");

CREATE TABLE "CmsNumberRequest" (
  "id" TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  "createdBy" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "number" TEXT NOT NULL,
  "claimKey" TEXT,
  "allocationId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'requesting',
  "clearanceLevel" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "CmsNumberRequest_claimKey_key" ON "CmsNumberRequest" ("claimKey");
CREATE UNIQUE INDEX "CmsNumberRequest_allocationId_key" ON "CmsNumberRequest" ("allocationId");
CREATE INDEX "CmsNumberRequest_projectId_createdBy_status_idx"
  ON "CmsNumberRequest" ("projectId", "createdBy", "status");

-- Also executed after Prisma db push during legacy adoption. Keep this block last.
DO $cms_checks$
DECLARE
  target regclass := '"CmsNumberRequest"'::regclass;
BEGIN
  LOCK TABLE "CmsNumberRequest" IN SHARE UPDATE EXCLUSIVE MODE;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = target AND conname = 'cms_clearance_check') THEN
    ALTER TABLE "CmsNumberRequest" ADD CONSTRAINT cms_clearance_check CHECK ("clearanceLevel" BETWEEN 1 AND 5);
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = target AND conname = 'cms_status_check') THEN
    ALTER TABLE "CmsNumberRequest" ADD CONSTRAINT cms_status_check
      CHECK ("status" IN ('requesting','pending','allocated','rejected','used'));
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = target AND conname = 'cms_number_check') THEN
    ALTER TABLE "CmsNumberRequest" ADD CONSTRAINT cms_number_check
      CHECK ("number" COLLATE "C" ~ '^EH-[A-Z0-9]{4}-[A-Z0-9]{3}$');
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = target AND conname = 'cms_claim_check') THEN
    ALTER TABLE "CmsNumberRequest" ADD CONSTRAINT cms_claim_check
      CHECK (("status" = 'rejected' AND "claimKey" IS NULL)
        OR ("status" <> 'rejected' AND "claimKey" IS NOT NULL AND "claimKey" = "number"));
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = target AND conname = 'cms_allocation_check') THEN
    ALTER TABLE "CmsNumberRequest" ADD CONSTRAINT cms_allocation_check
      CHECK (("status" IN ('allocated','used')) = ("allocationId" IS NOT NULL));
  END IF;
END;
$cms_checks$;
