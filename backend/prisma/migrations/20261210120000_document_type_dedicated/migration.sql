-- Belge haritasi duzeltmesi: belgeye OZEL (sablonsuz) belge tipi imi gercek bir sutun olur.
-- Onceden im `exportProfile.dedicated` JSON anahtarindaydi; cikti profili kaydedilince
-- (documentTemplates.js normalizeProfile) kayboluyor, tip silme temizligi ve icerik alma
-- varsayilan hedefi bozuluyordu. Ekleyici: hicbir satir silinmez; JSON imi sutuna tasinir
-- ve profilden cikarilir (profilin geri kalani aynen kalir). Tekrar calistirmak zararsizdir.

ALTER TABLE "DocumentType" ADD COLUMN IF NOT EXISTS "dedicated" BOOLEAN NOT NULL DEFAULT false;

UPDATE "DocumentType"
SET "dedicated" = ("dedicated" OR COALESCE("exportProfile"->>'dedicated' = 'true', false)),
    "exportProfile" = "exportProfile" - 'dedicated'
WHERE jsonb_typeof("exportProfile") = 'object'
  AND "exportProfile" ? 'dedicated';
