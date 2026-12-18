-- CreateTable
CREATE TABLE "DocxDerivedImage" (
    "projectId" TEXT NOT NULL,
    "sourceDocumentId" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "imageDocumentId" TEXT NOT NULL,

    CONSTRAINT "DocxDerivedImage_pkey" PRIMARY KEY ("projectId","sourceDocumentId","digest")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocxDerivedImage_imageDocumentId_key" ON "DocxDerivedImage"("imageDocumentId");

-- CreateIndex
CREATE INDEX "DocxDerivedImage_sourceDocumentId_idx" ON "DocxDerivedImage"("sourceDocumentId");

-- AddForeignKey
ALTER TABLE "DocxDerivedImage" ADD CONSTRAINT "DocxDerivedImage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocxDerivedImage" ADD CONSTRAINT "DocxDerivedImage_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "ProjectDocument"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocxDerivedImage" ADD CONSTRAINT "DocxDerivedImage_imageDocumentId_fkey" FOREIGN KEY ("imageDocumentId") REFERENCES "ProjectDocument"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
