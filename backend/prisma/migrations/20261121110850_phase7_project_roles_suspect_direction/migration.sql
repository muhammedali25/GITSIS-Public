-- Faz 0 (Karar 4, Y-1/Y-2/Y-6): proje bazli rol + supheli yonu.
-- Yalniz EKLEME (veri kaybi yok). Eski ProjectMember satirlarinin roleKey'i ve
-- her projenin en az bir proje lideri, semadan SONRA scripts/db-migrate.mjs ->
-- scripts/migrate-project-roles.mjs (src/projectRoles.js migrateProjectRoles,
-- SystemMigration defteri 'project-roles-v1') ile doldurulur.

-- AlterTable
ALTER TABLE "ProjectMember" ADD COLUMN     "roleKey" TEXT;

-- AlterTable
ALTER TABLE "SystemRole" ADD COLUMN     "description" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "TraceabilityLink" ADD COLUMN     "suspectFromSource" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "suspectFromTarget" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "ProjectMember_projectId_roleKey_idx" ON "ProjectMember"("projectId", "roleKey");


-- Gecmis supheli baglarin TAMAMI kaynak (fromId) degisikliginden dogmustu
-- (Faz 0 oncesi yalniz fromId isaretleniyordu): yon bilgisi kayipsiz doldurulur.
UPDATE "TraceabilityLink" SET "suspectFromSource" = true WHERE "isSuspect" = true;
