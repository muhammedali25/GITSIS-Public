-- AlterTable
ALTER TABLE "RefreshToken" ADD COLUMN     "rotatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "LoginThrottle" (
    "scope" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL DEFAULT 0,
    "firstAtMs" BIGINT NOT NULL,
    "lastAtMs" BIGINT NOT NULL,
    "lockedUntilMs" BIGINT,
    "expiresAtMs" BIGINT NOT NULL,

    CONSTRAINT "LoginThrottle_pkey" PRIMARY KEY ("scope","subject","source")
);

-- CreateIndex
CREATE INDEX "LoginThrottle_expiresAtMs_idx" ON "LoginThrottle"("expiresAtMs");

-- CreateIndex
CREATE INDEX "LoginThrottle_subject_idx" ON "LoginThrottle"("subject");

