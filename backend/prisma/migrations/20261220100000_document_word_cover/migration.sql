-- No backfill. Documents without a row retain their existing publication path.
CREATE TABLE "DocumentWordCover" (
    "documentId" TEXT NOT NULL,
    "wordCover" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentWordCover_pkey" PRIMARY KEY ("documentId"),
    CONSTRAINT "DocumentWordCover_documentId_fkey" FOREIGN KEY ("documentId")
        REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DocumentWordCover_valid" CHECK (
        jsonb_typeof("wordCover") = 'object'
        AND "wordCover" ?& ARRAY['language', 'format']
        AND ("wordCover"->>'language') IS NOT NULL
        AND ("wordCover"->>'language') IN ('tr', 'en')
        AND ("wordCover"->>'format') IS NOT NULL
        AND ("wordCover"->>'format') IN ('', 'tdk04', 'tdk15', 'tdk21', 'tdk22')
    )
);
