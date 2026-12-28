-- Preserve file/document checks. Branch snapshots never carry binary data.
ALTER TABLE "TrashArchive"
  DROP CONSTRAINT "TrashArchive_kind_check",
  ADD CONSTRAINT "TrashArchive_kind_check" CHECK (
    ("kind" = 'file' AND "content" IS NOT NULL) OR
    ("kind" IN ('document', 'component') AND "content" IS NULL)
  );
