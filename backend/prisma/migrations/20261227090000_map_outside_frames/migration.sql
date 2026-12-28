-- Katlı çerçevenin gizli alanına bırakılan kart çerçevenin içine girmez.
-- Kart hangi çerçevelerin dışında olduğunu hatırlar. Yalnız ekleme: mevcut kartlar boş listeyle
-- başlar ve bugünkü çerçevelerinde kalır. Eski sürüm sütunu okumaz, geri dönüşte veri kaybı olmaz.
ALTER TABLE "DocumentMapPosition" ADD COLUMN IF NOT EXISTS "outsideFrames" TEXT[] DEFAULT ARRAY[]::TEXT[];
UPDATE "DocumentMapPosition" SET "outsideFrames" = ARRAY[]::TEXT[] WHERE "outsideFrames" IS NULL;
