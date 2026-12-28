-- No seed data. The document FK is also the project and classification boundary.
CREATE TABLE "DocumentStandard" (
    "documentId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentStandard_pkey" PRIMARY KEY ("documentId"),
    CONSTRAINT "DocumentStandard_category" CHECK ("category" IN ('general','technical')),
    CONSTRAINT "DocumentStandard_documentId_fkey" FOREIGN KEY ("documentId")
        REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
