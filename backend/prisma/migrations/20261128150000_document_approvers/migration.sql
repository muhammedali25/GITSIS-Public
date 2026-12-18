-- Belge onay listesi (gorev tanimi 27): bir belgenin onaylayanlari belge duzeyinde tutulur
-- ve belgedeki tum maddelere uygulanir. Approval.requested artik yalniz bu listeyle
-- onaylanan kaydin onaylayan oylarini isaretler.
-- Ekleyici: bos liste = belge onaya gonderilmedi = tum onay havuzu (onceki davranis).
ALTER TABLE "Document"
  ADD COLUMN "approverIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "approvalSentById" TEXT,
  ADD COLUMN "approvalSentAt" TIMESTAMP(3);
