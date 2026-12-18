// ============================================================================
//  activeProjects.js — "Etkin (arsivde olmayan) proje" icin TEK tanim.
//
//  Arsivdeki proje (Project.archivedAt != null) salt okunurdur: HTTP yazmalari
//  adminPlus.archivedProjectGuard ile durdurulur. Arka plan isleri (acilis
//  hukum gecisi, entegrasyon zamanlayicisi, kalici proje is kuyrugu, OCR,
//  hatirlaticilar, gunluk goruntuler, zamanlanmis raporlar) da arsivdeki
//  projeye YAZMAZ; isler beklemede kalir ve proje arsivden cikinca islenir.
//  Suzgeclerin hepsi buradaki tanimi kullanir (Prisma `where`, id listesi,
//  ham SQL parcasi).
// ============================================================================
import { Prisma } from '@prisma/client';

/** Prisma `where` (Project ya da `project: ...` iliski suzgeci): arsivde olmayan proje. */
export const ACTIVE_PROJECT = Object.freeze({ archivedAt: null });

/**
 * Arsivde olmayan projelerin kimlikleri. `ids` verilirse yalniz onlarin icinden (sira korunmaz).
 * @param {import('@prisma/client').PrismaClient} db
 * @param {string[]} [ids]
 * @returns {Promise<string[]>}
 */
export async function activeProjectIds(db, ids) {
  const where = Array.isArray(ids) ? { ...ACTIVE_PROJECT, id: { in: [...new Set(ids)] } } : ACTIVE_PROJECT;
  if (Array.isArray(ids) && !ids.length) return [];
  return (await db.project.findMany({ where, select: { id: true } })).map((p) => p.id);
}

/** Proje var ve arsivde degil mi? (Silinmis proje de etkin sayilmaz.) */
export async function isProjectActive(db, projectId) {
  if (!projectId) return false;
  return (await db.project.count({ where: { ...ACTIVE_PROJECT, id: String(projectId) } })) === 1;
}

const SQL_COLUMN = /^"?[A-Za-z_][A-Za-z0-9_]*"?(\."?[A-Za-z_][A-Za-z0-9_]*"?)?$/;
/**
 * Ham SQL icin kosul parcasi: verilen proje kimligi sutunu etkin bir projeye ait.
 * `column` yalniz koddaki sabit bir sutun adidir (orn. 'j."projectId"'); kullanici girdisi DEGIL.
 */
export function activeProjectSql(column) {
  if (!SQL_COLUMN.test(column)) throw new Error(`activeProjectSql: gecersiz sutun ${column}`);
  return Prisma.sql`EXISTS (SELECT 1 FROM "Project" ap WHERE ap.id = ${Prisma.raw(column)} AND ap."archivedAt" IS NULL)`;
}
