-- Faz 11: gozden gecirmenin tamamlanmasi (acik kampanya kapsami, bulgu-zincir baglantisi, hatirlatma hiz siniri)
-- AlterTable
ALTER TABLE "ReviewParticipant" ADD COLUMN     "lastRemindedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ReviewItem" ADD COLUMN     "addedAt" TIMESTAMP(3),
ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "scopeLog" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "ReviewFinding" ADD COLUMN     "threadId" TEXT;
