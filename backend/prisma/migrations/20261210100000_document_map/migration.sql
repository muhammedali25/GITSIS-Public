-- Belge haritasi (denetim/belge-haritasi/SOZLESME.md §1): belgeler arasi serbest baglar
-- (DocumentLink) ve proje basina ortak tuval konumlari (DocumentMapPosition).
-- Ekleyici: hicbir satir silinmez; Document.parentDocumentId kalir ve bundan sonra
-- belgenin EN ESKI satisfies/verifies baginin hedefiyle esitlenir (src/documentMap.js).
-- En dusuk PostgreSQL surumu 13: gen_random_uuid() PostgreSQL 13'ten beri cekirdekte
-- (pgcrypto eklentisi gerekmez); daha eski surumde bu goc calismaz.

CREATE TABLE "DocumentLink" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromDocumentId" TEXT NOT NULL,
    "toDocumentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DocumentMapPosition" (
    "documentId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentMapPosition_pkey" PRIMARY KEY ("documentId")
);

CREATE INDEX "DocumentLink_projectId_idx" ON "DocumentLink"("projectId");
CREATE UNIQUE INDEX "DocumentLink_projectId_fromDocumentId_toDocumentId_kind_key"
  ON "DocumentLink"("projectId", "fromDocumentId", "toDocumentId", "kind");
CREATE INDEX "DocumentMapPosition_projectId_idx" ON "DocumentMapPosition"("projectId");

ALTER TABLE "DocumentLink" ADD CONSTRAINT "DocumentLink_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentLink" ADD CONSTRAINT "DocumentLink_fromDocumentId_fkey"
  FOREIGN KEY ("fromDocumentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentLink" ADD CONSTRAINT "DocumentLink_toDocumentId_fkey"
  FOREIGN KEY ("toDocumentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentMapPosition" ADD CONSTRAINT "DocumentMapPosition_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentMapPosition" ADD CONSTRAINT "DocumentMapPosition_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- BACKFILL (tests/belge-haritasi-api.test.js bu blogu dosyadan okuyup calistirir; isaretleri koruyun):
-- mevcut her parentDocumentId icin bir bag. Tur kurali: belgenin tipi 'testItem' dugumu
-- tasiyorsa 'verifies', degilse 'satisfies'. Kendine isaret eden ya da baska projedeki
-- ust belge atlanir (veri silinmez). Tekrar calistirmak zararsizdir (ON CONFLICT).
-- BACKFILL-BEGIN
INSERT INTO "DocumentLink" ("id", "projectId", "fromDocumentId", "toDocumentId", "kind", "note", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."projectId", d."id", d."parentDocumentId",
       CASE WHEN 'testItem' = ANY(COALESCE(t."nodeKinds", ARRAY[]::TEXT[])) THEN 'verifies' ELSE 'satisfies' END,
       '', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
FROM "Document" d
JOIN "Document" p ON p."id" = d."parentDocumentId" AND p."projectId" = d."projectId"
LEFT JOIN "DocumentType" t ON t."projectId" = d."projectId" AND t."key" = d."typeKey"
WHERE d."parentDocumentId" IS NOT NULL AND d."parentDocumentId" <> d."id"
ON CONFLICT ("projectId", "fromDocumentId", "toDocumentId", "kind") DO NOTHING;
-- BACKFILL-END
