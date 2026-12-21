-- Only local, approved TDK publications. A new revision creates a new snapshot.
CREATE TABLE "DocumentWordPublication" (
    "baselineId" TEXT PRIMARY KEY REFERENCES "ProjectSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "ownerId" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "format" TEXT NOT NULL CHECK ("format" IN ('tdk04', 'tdk15', 'tdk21', 'tdk22')),
    "language" TEXT NOT NULL CHECK ("language" IN ('tr', 'en')),
    "clearanceLevel" INTEGER NOT NULL CHECK ("clearanceLevel" BETWEEN 1 AND 5),
    "scopeCount" INTEGER NOT NULL CHECK ("scopeCount" > 0),
    "fileIds" TEXT[] NOT NULL,
    "referenceScope" JSONB NOT NULL CHECK (jsonb_typeof("referenceScope") = 'array'),
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL CHECK ("fileHash" ~ '^[0-9a-f]{64}$'),
    "bytes" BYTEA NOT NULL CHECK (octet_length("bytes") BETWEEN 1 AND 20971520),
    CHECK ("fileHash" = encode(sha256("bytes"), 'hex'))
);
