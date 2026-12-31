// Proje kartındaki sayılar. Anlam: okuyanın o projede AÇABİLDİĞİ, çöpte olmayan kayıt sayısı.
//  - requirements / testCases: GET …/requirements ve …/testcases ile aynı satırlar.
//  - links: iki ucu da okunabilen madde bağlantıları (GET …/links ile aynı). Doküman bağlantısı değildir.
// Gizlilik seviyesi ve çöp süzgecini istek kapsamlı Prisma (db.js) uygular; burada rolün `read`
// bileşenleri uygulanır. Okuma yetkisi olmayan projede sayı verilmez (null): sıfır yanlış bilgi olurdu.
import { getModel, REQUIREMENT_COMPONENTS, TEST_COMPONENTS } from './dataModel.js';
import { allowedTypes, permits } from './permissions.js';
import { VERIFIED_STATUS } from './verifiedDefinition.js';

const ITEM_COMPONENTS = [...REQUIREMENT_COMPONENTS, ...TEST_COMPONENTS];

/**
 * @param {object} db istek kapsamlı Prisma
 * @param {{id: string, permissions: object}[]} projects
 * @returns {Promise<Map<string, {requirements: number, testCases: number, links: number, glossary: number, verified: number}>>}
 *   okuma yetkisi olmayan proje haritada yer almaz
 */
export async function projectCounts(db, projects) {
  const readable = projects.filter((p) => permits(p.permissions, 'read'));
  const out = new Map(
    readable.map((p) => [p.id, { requirements: 0, testCases: 0, links: 0, glossary: 0, verified: 0 }]),
  );
  if (!readable.length) return out;
  // Bütün madde bileşenlerini okuyan rolde (olağan durum) tür süzgeci ve veri modeli okunmaz.
  const partial = readable.filter((p) => !ITEM_COMPONENTS.every((c) => permits(p.permissions, 'read', c)));
  const types = new Map();
  for (const p of partial) {
    const model = await getModel(db, p.id);
    types.set(p.id, {
      requirement: new Set(allowedTypes(p.permissions, 'read', 'requirement', model)),
      testcase: new Set(allowedTypes(p.permissions, 'read', 'testcase', model)),
    });
  }
  const mayRead = (pid, kind, type) => types.get(pid)?.[kind].has(type) ?? true;

  const where = { projectId: { in: [...out.keys()] } };
  const [requirements, tests, links, glossary] = await Promise.all([
    db.requirement.groupBy({ by: ['projectId', 'type', 'status'], where, _count: { _all: true } }),
    db.testCase.groupBy({ by: ['projectId', 'type'], where, _count: { _all: true } }),
    db.traceabilityLink.groupBy({ by: ['projectId'], where, _count: { _all: true } }),
    db.glossaryTerm.groupBy({ by: ['projectId'], where, _count: { _all: true } }),
  ]);
  for (const g of requirements) {
    if (!mayRead(g.projectId, 'requirement', g.type)) continue;
    const row = out.get(g.projectId);
    row.requirements += g._count._all;
    if (g.status === VERIFIED_STATUS) row.verified += g._count._all;
  }
  for (const g of tests) if (mayRead(g.projectId, 'testcase', g.type)) out.get(g.projectId).testCases += g._count._all;
  for (const g of links) out.get(g.projectId).links = g._count._all;
  for (const g of glossary) out.get(g.projectId).glossary = g._count._all;

  // Bir ucu okunamayan bağlantı sayılmaz. Kimlikler bellekte elenir: büyük projede `IN (…)`
  // listesi PostgreSQL parametre sınırını aşabilir.
  for (const p of partial) {
    const row = out.get(p.id);
    if (!row.links) continue;
    const allowed = types.get(p.id);
    const hiddenWhere = (kind) => ({ projectId: p.id, type: { notIn: [...allowed[kind]] } });
    const [reqs, cases] = await Promise.all([
      db.requirement.findMany({ where: hiddenWhere('requirement'), select: { id: true } }),
      db.testCase.findMany({ where: hiddenWhere('testcase'), select: { id: true } }),
    ]);
    if (!reqs.length && !cases.length) continue;
    const hidden = new Set([...reqs, ...cases].map((x) => x.id));
    const ends = await db.traceabilityLink.findMany({
      where: { projectId: p.id },
      select: { fromId: true, toId: true },
    });
    row.links = ends.filter((l) => !hidden.has(l.fromId) && !hidden.has(l.toId)).length;
  }
  return out;
}
