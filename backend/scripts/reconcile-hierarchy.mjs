// ============================================================================
//  reconcile-hierarchy.mjs — K13 (REQ-07/38, TRC-13, DOM-08) tek seferlik,
//  IDEMPOTENT uzlastirma: PBS agaci (Requirement.parentId) ile birincil
//  Satisfies bagini tek doğruluk kaynagina hizalar.
//
//  Varsayilan: YALNIZ RAPOR (hicbir sey yazmaz). --apply ile belirsiz OLMAYAN
//  onarimlar uygulanir:
//    MISSING_PRIMARY_LINK  -> parentId'den eksik Satisfies bagi kurulur (LINK audit)
//    ORPHAN_DERIVABLE      -> tek aday Satisfies ustunden parentId kurulur (MOVE audit)
//    PARENT_MISSING        -> (ust silinmis/yok) tek aday varsa ona baglanir
//  Belirsiz olanlar ASLA tahmin edilmez; listelenir (ORPHAN_AMBIGUOUS,
//  ORPHAN_CLEARANCE, ORPHAN_NO_CANDIDATE, INVALID_PARENT_TYPE, CYCLE).
//
//  Kullanim (backend/ icinde, DATABASE_URL ayarli):
//    node scripts/reconcile-hierarchy.mjs                 # tum projeler, rapor
//    node scripts/reconcile-hierarchy.mjs --apply         # onar
//    node scripts/reconcile-hierarchy.mjs --project <id>  # tek proje
//    node scripts/reconcile-hierarchy.mjs --json          # makine-okur cikti
//  Cikis kodu: 0 = tutarli (ya da --apply sonrasi yalniz elle bakilacak
//  bulgu kaldi ve bunlar raporlandi), 2 = rapor modunda onarilabilir bulgu var.
//  Arka plan/bakim kodudur: HTTP istek kapsami (clearance) DISINDA calisir ve
//  tum seviyeleri gorur; cop kutusundaki kayitlar (db.js) dikkate alinmaz.
// ============================================================================
import { fileURLToPath } from 'node:url';
import { createPrismaClient } from '../src/db.js';
import { checkHierarchy, reconcileHierarchyTx } from '../src/hierarchy.js';

const ACTOR = 'system.reconcile-hierarchy';

function parseArgs(argv) {
  const out = { apply: false, json: false, project: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--json') out.json = true;
    else if (a === '--project') out.project = argv[(i += 1)] || null;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`Bilinmeyen arguman: ${a}`);
  }
  return out;
}

function printReport(project, report, log) {
  log(`\n== ${project.name} (${project.id})`);
  const c = report.counts;
  log(
    `   gereksinim=${c.requirements} kok=${c.roots} ustlu=${c.withParent} | Satisfies=${c.satisfiesLinks} ` +
      `(birincil=${c.primaryLinks}, ikincil=${c.secondaryLinks})`,
  );
  if (report.ok) {
    log('   tutarli: bulgu yok.');
    return;
  }
  log(
    `   bulgular: ${Object.entries(report.byCode)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ')}`,
  );
  for (const i of report.issues) {
    const extra = i.parent
      ? ` ust=${i.parent.text_id}`
      : i.candidates?.length
        ? ` adaylar=${i.candidates.map((x) => x.text_id).join('|')}`
        : '';
    log(
      `   - [${i.fixable ? 'onarilabilir' : 'ELLE'}] ${i.code} ${i.requirement.text_id} (${i.requirement.type})${extra}`,
    );
  }
}

export async function main(argv = process.argv.slice(2), { log = console.log } = {}) {
  const args = parseArgs(argv);
  if (args.help) {
    log('node scripts/reconcile-hierarchy.mjs [--apply] [--project <id>] [--json]');
    return 0;
  }
  const prisma = createPrismaClient();
  try {
    const projects = await prisma.project.findMany({
      where: args.project ? { id: args.project } : {},
      select: { id: true, name: true },
      orderBy: { createdAt: 'asc' },
    });
    if (args.project && projects.length === 0) throw new Error(`Proje bulunamadi: ${args.project}`);
    const results = [];
    let fixableLeft = 0;
    for (const project of projects) {
      if (!args.apply) {
        const report = await checkHierarchy(prisma, project.id);
        fixableLeft += report.issues.filter((i) => i.fixable).length;
        results.push({ project, report });
        if (!args.json) printReport(project, report, log);
        continue;
      }
      const result = await prisma.$transaction(
        async (tx) => {
          // Canli API mutasyonlari ve baseline restore ile ayni proje kilidi.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${project.id}))`;
          return reconcileHierarchyTx(tx, project.id, { actor: ACTOR });
        },
        { maxWait: 10000, timeout: 300000 },
      );
      results.push({
        project,
        linksCreated: result.linksCreated,
        parentsSet: result.parentsSet,
        report: result.remaining,
      });
      if (!args.json) {
        log(`\n[apply] ${project.name}: ${result.linksCreated} bag kuruldu, ${result.parentsSet} agac ustu kuruldu.`);
        printReport(project, result.remaining, log);
      }
    }
    if (args.json) log(JSON.stringify({ apply: args.apply, results }, null, 2));
    return !args.apply && fixableLeft > 0 ? 2 : 0;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((e) => {
      console.error('[reconcile-hierarchy] HATA:', e?.message || e);
      process.exitCode = 1;
    });
}
