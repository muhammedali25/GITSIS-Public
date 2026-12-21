-- Existing Office files are DOCX. No document contents or revision hashes change.
ALTER TABLE "Document" ADD COLUMN "euroOfficeFormat" TEXT
  CONSTRAINT "Document_euroOfficeFormat_check"
  CHECK ("euroOfficeFormat" IS NULL OR
    ("euroOfficeFormat" = 'xlsx' AND "euroOfficeHash" IS NOT NULL
      AND "euroOfficeSize" IS NOT NULL AND "euroOfficeSize" > 0));
