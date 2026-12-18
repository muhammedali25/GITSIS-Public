-- Urun agaci (ANALIZ-2026-12-11/08-urun-agaci-tasarimi): kalem <-> belge bagi (cok-cok) ve seviye adlari.
-- Yalniz ekleyici + geri doldurma. Bagin kendi gizlilik etiketi yoktur (db.js iki ucu birden suzer);
-- bu yuzden ldap-abac.sql tetikleyicisi gerekmez.
-- Idempotent yazildi (IF NOT EXISTS / ON CONFLICT): test, dosyayi db push edilmis semada da calistirir.
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "componentLevels" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CREATE TABLE "ComponentDocument"
CREATE TABLE IF NOT EXISTS "ComponentDocument" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "componentId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdBy" TEXT,
  CONSTRAINT "ComponentDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ComponentDocument_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ComponentDocument_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Component"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ComponentDocument_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ComponentDocument_componentId_documentId_key" ON "ComponentDocument"("componentId", "documentId");
CREATE INDEX IF NOT EXISTS "ComponentDocument_projectId_idx" ON "ComponentDocument"("projectId");
CREATE INDEX IF NOT EXISTS "ComponentDocument_documentId_idx" ON "ComponentDocument"("documentId");

-- Geri doldurma: her Document.componentId bir bag satiri olur (birincil kalem olarak kalir).
INSERT INTO "ComponentDocument" ("id", "projectId", "componentId", "documentId", "createdAt", "createdBy")
SELECT gen_random_uuid()::text, d."projectId", d."componentId", d."id", d."createdAt", d."createdBy"
  FROM "Document" d
  JOIN "Component" c ON c."id" = d."componentId" AND c."projectId" = d."projectId"
 WHERE d."componentId" IS NOT NULL
ON CONFLICT ("componentId", "documentId") DO NOTHING;
