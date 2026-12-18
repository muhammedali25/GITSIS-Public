-- Dongu 2 (K2-2 / K2-5 / K2-8): anlati kilidi artik canli "tum maddeler onayli" bilgisinden
-- turetilmez; belge duzeyinde SAKLANAN "onay tamamlandi" anidir. Yalniz yeniden acma temizler.
ALTER TABLE "Document" ADD COLUMN IF NOT EXISTS "approvalCompletedAt" TIMESTAMP(3);

-- Geri doldurma: saklanan durumu 'approved' olan belgeler ile onaya GONDERILMIS, en az bir canli
-- maddesi olan ve tum canli maddeleri onayli taslak / gozden gecirme / eskimis belgeler.
-- Hic gonderilmemis belge geri doldurmayla kilitlenmez.
UPDATE "Document" d SET "approvalCompletedAt" = now()
 WHERE d."approvalCompletedAt" IS NULL
   AND (
     d."status" = 'approved'
     OR (
       d."status" IN ('draft', 'in_review', 'obsolete')
       AND d."approvalSentAt" IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM "DocumentNode" n
           LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
           LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
          WHERE n."documentId" = d.id AND n."kind" IN ('requirement', 'testItem')
            AND (r.id IS NOT NULL OR t.id IS NOT NULL))
       AND NOT EXISTS (
         SELECT 1 FROM "DocumentNode" n
           LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
           LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
          WHERE n."documentId" = d.id AND n."kind" IN ('requirement', 'testItem')
            AND (r.id IS NOT NULL OR t.id IS NOT NULL)
            AND COALESCE(r."approvalStatus", t."approvalStatus") IS DISTINCT FROM 'Approved')
     )
   );
