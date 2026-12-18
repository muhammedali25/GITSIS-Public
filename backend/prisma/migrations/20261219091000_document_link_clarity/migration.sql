-- Sadece "Diğer" bağı özel bir ad taşır. Eski bağların türü ve yönü korunur.
ALTER TABLE "DocumentLink"
  ADD COLUMN "customName" TEXT,
  ADD CONSTRAINT "DocumentLink_kind_check"
    CHECK ("kind" IN ('satisfies', 'verifies', 'references', 'appendix', 'derived', 'supports', 'other')),
  ADD CONSTRAINT "DocumentLink_distinct_ends" CHECK ("fromDocumentId" <> "toDocumentId"),
  ADD CONSTRAINT "DocumentLink_custom_name_check" CHECK (
    CASE WHEN "kind" = 'other' THEN
      "customName" IS NOT NULL AND char_length("customName") BETWEEN 1 AND 100
      AND "customName" !~ '(^[[:space:]]|[[:space:]]$|[[:cntrl:]])'
      AND "customName" !~ U&'[\2028\2029]'
      AND "customName" ~ U&'[^[:space:]\00A0\00AD\2000-\200F\202A-\202F\2060-\206F\FEFF]'
    ELSE "customName" IS NULL END
  );

CREATE INDEX "DocumentLink_appendix_source_idx" ON "DocumentLink" ("projectId", "fromDocumentId")
  WHERE "kind" = 'appendix';
