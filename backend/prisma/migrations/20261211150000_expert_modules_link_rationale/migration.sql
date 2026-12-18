-- L12 / D19: uzman modullerin proje duzeyindeki varsayilani sunucuda saklanir.
-- Deger { "<modul>": true | false } (yalniz profil varsayilanindan sapmalar); NULL = sapma yok.
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "expertModules" JSONB;

-- D1: izlenebilirlik bagi duzeyinde istege bagli gerekce (uzunluk siniri uygulama katmaninda, 2000).
ALTER TABLE "TraceabilityLink" ADD COLUMN IF NOT EXISTS "rationale" TEXT;
