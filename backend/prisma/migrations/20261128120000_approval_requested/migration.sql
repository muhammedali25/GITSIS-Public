-- Onaya gonderen kisinin sectigi onaylayanlar (Approval.requested).
-- Ekleyici: mevcut satirlar false = secim yok = tum onay havuzu (bugunku davranis).
ALTER TABLE "Approval" ADD COLUMN "requested" BOOLEAN NOT NULL DEFAULT false;
