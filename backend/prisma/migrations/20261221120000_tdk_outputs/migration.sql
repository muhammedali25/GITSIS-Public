-- Extend the two existing allow lists. Do not rewrite old covers or signed Word bytes.
BEGIN;
ALTER TABLE "DocumentWordCover"
 DROP CONSTRAINT "DocumentWordCover_valid",
 ADD CONSTRAINT "DocumentWordCover_valid" CHECK (
    jsonb_typeof("wordCover") = 'object'
    AND "wordCover" ?& ARRAY['language', 'format']
    AND ("wordCover"->>'language') IS NOT NULL AND ("wordCover"->>'language') IN ('tr', 'en')
    AND ("wordCover"->>'format') IS NOT NULL
    AND ("wordCover"->>'format') IN ('', 'tdk04', 'tdk15', 'tdk21', 'tdk22','tdk14a','tdk14b','tdk16','tdk19','tdk38')
    AND (NOT "wordCover" ? 'details' OR jsonb_typeof("wordCover"->'details') = 'object')
    AND (NOT "wordCover" ? 'numbering' OR jsonb_typeof("wordCover"->'numbering') = 'object')
 );
ALTER TABLE "DocumentWordPublication"
 DROP CONSTRAINT "DocumentWordPublication_format_check",
 DROP CONSTRAINT "DocumentWordPublication_scopeCount_check",
 ADD CONSTRAINT "DocumentWordPublication_format_check" CHECK (
   "format" IN ('tdk04','tdk15','tdk21','tdk22','tdk14a','tdk14b','tdk16','tdk19','tdk38')
 ),
 ADD CONSTRAINT "DocumentWordPublication_scopeCount_check" CHECK (
   "scopeCount" > 0 OR ("scopeCount" = 0 AND "format" IN ('tdk14a','tdk14b','tdk16','tdk38'))
 ),
 ADD COLUMN "contextScope" JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof("contextScope") = 'array');
COMMIT;
