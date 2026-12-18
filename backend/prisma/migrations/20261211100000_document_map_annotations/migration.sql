-- Belge haritasi: blok rengi + ek aciklamalar (grup cercevesi / yapiskan not)
ALTER TABLE "DocumentMapPosition" ADD COLUMN "color" TEXT NOT NULL DEFAULT '';

CREATE TABLE "DocumentMapAnnotation" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "w" DOUBLE PRECISION NOT NULL,
    "h" DOUBLE PRECISION NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentMapAnnotation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DocumentMapAnnotation_projectId_idx" ON "DocumentMapAnnotation"("projectId");
ALTER TABLE "DocumentMapAnnotation" ADD CONSTRAINT "DocumentMapAnnotation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
