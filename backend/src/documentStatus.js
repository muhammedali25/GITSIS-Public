import { Prisma } from '@prisma/client';

// Dokümanın gösterilen durumunun tek kaynağı. Yalnız gösterim, sayım ve süzme içindir.
// Yazma kilidini qdmsContentLocked ve assertQdmsEdit verir. Veritabanına bağlanmaz.
export const APPROVED_STAGES = Object.freeze(['approved', 'publishing', 'published']);

// A projection only. Keep historical classic approval fields and votes intact.
export function qdmsDisplayStatus(process) {
  if (APPROVED_STAGES.includes(process.stage)) return 'approved';
  return process.stage === 'draft' ? 'draft' : 'in_review';
}

// Sürecin ilerlemesi yalnız QdmsProcess'te tutulur. Süreci olmayan dokümanda saklanan alanlar geçerlidir.
export function documentStatusOf(doc, process) {
  if (process) return qdmsDisplayStatus(process);
  return doc.status === 'approved' || doc.approvalCompletedAt ? 'approved' : doc.status;
}

// documentStatusOf ile aynı kural. `alias` yalnız koddaki sabit Prisma.raw takma adıdır, kullanıcı girdisi olamaz.
export const documentStatusSql = (alias) => Prisma.sql`COALESCE(
  (SELECT CASE WHEN qp.stage = 'draft' THEN 'draft'
               WHEN qp.stage IN (${Prisma.join(APPROVED_STAGES)}) THEN 'approved'
               ELSE 'in_review' END
     FROM "QdmsProcess" qp WHERE qp."documentId" = ${alias}.id),
  CASE WHEN ${alias}."approvalCompletedAt" IS NOT NULL THEN 'approved' ELSE ${alias}.status END)`;
