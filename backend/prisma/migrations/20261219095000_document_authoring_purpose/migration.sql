-- Leave existing types alone. A text-only document cannot be classified retrospectively.
ALTER TABLE "DocumentType" ADD COLUMN "authoringPurpose" TEXT;
