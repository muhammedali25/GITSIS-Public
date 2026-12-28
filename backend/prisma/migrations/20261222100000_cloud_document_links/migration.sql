-- Existing documents remain local. A link must never also own an uploaded file.
ALTER TABLE "Document" ADD COLUMN "cloudUrl" TEXT
  CONSTRAINT "Document_cloudUrl_check"
  CHECK ("cloudUrl" IS NULL OR (
    "cloudUrl" LIKE 'https://%' AND length("cloudUrl") <= 4096
    AND "euroOfficeHash" IS NULL AND "euroOfficeFormat" IS NULL AND "sourceDocumentId" IS NULL
  ));
