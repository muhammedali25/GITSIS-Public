-- Only extend the existing format constraints. Stored covers and immutable
-- publication bytes, including approvals preceding these formats, stay intact.
BEGIN;
ALTER TABLE "DocumentWordCover"
 DROP CONSTRAINT "DocumentWordCover_valid",
 ADD CONSTRAINT "DocumentWordCover_valid" CHECK (
    jsonb_typeof("wordCover") = 'object'
    AND "wordCover" ?& ARRAY['language', 'format']
    AND ("wordCover"->>'language') IS NOT NULL AND ("wordCover"->>'language') IN ('tr', 'en')
    AND ("wordCover"->>'format') IS NOT NULL
    AND ("wordCover"->>'format') IN ('','tdk04','tdk14a','tdk14b','tdk15','tdk16','tdk17','tdk18','tdk19',
                                    'tdk20','tdk21','tdk22','tdk24','tdk29','tdk31','tdk38')
    AND (NOT "wordCover" ? 'details' OR jsonb_typeof("wordCover"->'details') = 'object')
    AND (NOT "wordCover" ? 'numbering' OR jsonb_typeof("wordCover"->'numbering') = 'object')
 );
ALTER TABLE "DocumentWordPublication"
 DROP CONSTRAINT "DocumentWordPublication_format_check",
 DROP CONSTRAINT "DocumentWordPublication_scopeCount_check",
 ADD CONSTRAINT "DocumentWordPublication_format_check" CHECK (
    "format" IN ('tdk04','tdk14a','tdk14b','tdk15','tdk16','tdk17','tdk18','tdk19',
                 'tdk20','tdk21','tdk22','tdk24','tdk29','tdk31','tdk38')
 ),
 ADD CONSTRAINT "DocumentWordPublication_scopeCount_check" CHECK (
    "scopeCount" > 0 OR ("scopeCount" = 0 AND "format" IN
      ('tdk14a','tdk14b','tdk16','tdk18','tdk20','tdk24','tdk29','tdk31','tdk38'))
 );
COMMIT;
