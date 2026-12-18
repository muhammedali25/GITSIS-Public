-- V6 (S2): belge tipi ozellikleri veri olarak (DocumentType.features).
-- Ekleyici: mevcut satirlar '{}' alir = rol varsayilanlari = bugunku davranis.
-- Uretilen rapor tiplerinin (DM / GIM) pasiflestirilmesi veri adimidir:
-- scripts/migrate-documents.mjs -> deactivateGeneratedDocumentTypes (defter
-- 'doctype-generated-inactive-v1').
ALTER TABLE "DocumentType" ADD COLUMN "features" JSONB NOT NULL DEFAULT '{}';
