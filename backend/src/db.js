// All HTTP queries share a request-local clearance policy. Filters are injected
// into SQL (including helpers, nested lists/counts and interactive transactions).
// Background migrations and seeds deliberately have no HTTP access scope.
import { PrismaClient, Prisma } from '@prisma/client';
import { currentClearance, clearanceWhere, assertClearance, getScopeValue } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { pinUtcSession, utcSessionUrl } from './dbSession.js';

// Every DB session runs in UTC (see dbSession.js): columns hold UTC wall time,
// and raw SQL date params / now() / DEFAULTs are converted in the SESSION zone.
// Pinned here, once, for every client of this process (Prisma reads
// DATABASE_URL lazily at connect, so test/script clients follow too); the
// cluster's own TimeZone setting no longer matters.
pinUtcSession();

const classified = new Set([
  'Requirement',
  'TestCase',
  'Component',
  'ProjectSnapshot',
  'AuditLog',
  'TraceabilityLink',
  'LinkBulkBatch',
  'TestResultImportBatch',
  'ImportUndoBatch',
  'WhatIfScenario',
  'WhatIfOperation',
  'WhatIfDependency',
  'WhatIfAnalysis',
  'WhatIfAnalysisRef',
  'Comment',
  'Approval',
  'ProjectDocument',
  // Adim 11: dis sistem bagi, giden is, DOORS kimligi (etiket = ogenin etiketi; ldap-abac.sql)
  'ExternalLink',
  'IntegrationJob',
  'ExternalIdentity',
  // Faz 1: belge zinciri
  'Document',
  'DocumentNode',
  'ComplianceRecord',
  'IngestionProposal',
  // Faz 2: gozden gecirme (etiket = ogenin etiketi, ldap-abac.sql tetikleyicisi)
  'CommentThread',
  'ChangeProposal',
  'ReviewCampaign',
  'ReviewItem',
  'ReviewFinding',
  'ReviewRecord',
  'Notification',
  // 5a: oge surumleri (etiket = ogenin etiketi; ldap-abac.sql tetikleyicisi)
  'ItemVersion',
  // Faz 3: supheli nedenleri, degisiklik talebi + kapsami + donmus etki analizi
  'SuspectCause',
  'ChangeRequest',
  'ChangeRequestTarget',
  'ChangeRequestImpact',
  // 7a: Word sablonu (etiket = kutuphane dosyasinin etiketi) + Word gidis-donus kaydi
  'DocumentTemplate',
  'RoundTripExport',
  // Asama 6: yazim kalitesi (etiket = ogenin etiketi; ldap-abac.sql tetikleyicisi)
  'QualityResult',
  'QualityFinding',
  'QualityWaiver',
  'QualityCandidateFinding',
  'QualityCandidateDecision',
  // 5b: yasam dongusu gecis kaydi (etiket = ogenin etiketi; ldap-abac.sql tetikleyicisi)
  'WorkflowTransition',
  // Adim 10: test plani / dongusu (kendi etiketi), kusur + bagi ve ek (etiket = ogenin
  // etiketi, ldap-abac.sql tetikleyicisi), zamanlanmis rapor ciktisi (alicinin seviyesi).
  'TestPlan',
  'TestCycle',
  'Defect',
  'DefectLink',
  'Attachment',
  'GeneratedReport',
  // Adim 10 (IP-9.7): tehlike kaydi (kendi etiketi, baglarinin en yuksegi), bagi (ogenin
  // etiketi), degerlendirme ve kabul (tehlikenin etiketi) — ldap-abac.sql tetikleyicileri.
  'Hazard',
  'HazardLink',
  'HazardAssessment',
  'HazardAcceptance',
  // Adim 13: denetim paketi (etiket = icerigin en yuksegi) ve elle amac degerlendirmesi.
  'AuditPackage',
  'AuditPackageTombstone',
  'AuditObjectiveAssessment',
]);
const reads = new Set([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
]);
const writes = new Set(['update', 'updateMany', 'delete', 'deleteMany']);
const appendOnlyBlocked = new Set(['update', 'updateMany', 'upsert', 'delete', 'deleteMany']);
const models = new Map(Prisma.dmmf.datamodel.models.map((model) => [model.name, model]));
const and = (where, policy) => ({ ...where, AND: [...[].concat(where?.AND ?? []), policy] });
const clearancePolicy = (model, level) => {
  if (level == null) return null;
  const reviewCampaign = { campaign: clearanceWhere(level) };
  if (['ReviewItem', 'ReviewFinding', 'ReviewRecord'].includes(model))
    return { ...clearanceWhere(level), ...reviewCampaign };
  if (classified.has(model)) return clearanceWhere(level);
  if (model === 'WhatIfEvent') return { scenario: clearanceWhere(level) };
  if (model === 'SnapshotItem') return { snapshot: clearanceWhere(level) };
  // 5a: baseline imzacisi / imzasi baseline'in etiketini tasir.
  if (model === 'BaselineSignatory' || model === 'BaselineSignature') return { snapshot: clearanceWhere(level) };
  if (['RequirementHistory', 'RequirementAssignee'].includes(model)) return { requirement: clearanceWhere(level) };
  if (model === 'TestCaseAssignee') return { testCase: clearanceWhere(level) };
  // K7: kosum, testinin gizlilik etiketini tasir (ayri kolon yok; etiket
  // degisince kosumlar da otomatik izler).
  if (model === 'TestRun') return { testCase: clearanceWhere(level) };
  // Adim 10: plan kalemi testinin etiketini tasir.
  if (model === 'TestPlanItem') return { testCase: clearanceWhere(level) };
  // Urun agaci: kalem <-> belge bagi kendi etiketi tasimaz; iki ucu da gorunmeli.
  if (model === 'ComponentDocument') return { component: clearanceWhere(level), document: clearanceWhere(level) };
  if (model === 'FileIntentLink')
    return {
      document: clearanceWhere(level),
      file: clearanceWhere(level),
      OR: [{ headingId: null }, { heading: clearanceWhere(level) }],
    };
  // Faz 2: alt satirlar ustlerinin etiketini miras alir.
  if (model === 'ThreadComment') return { thread: clearanceWhere(level) };
  if (model === 'ThreadCommentEdit') return { comment: { thread: clearanceWhere(level) } };
  if (model === 'ReviewParticipant') return reviewCampaign;
  if (model === 'ReviewItemMark') return { item: clearancePolicy('ReviewItem', level) };
  if (model === 'ReviewFindingEvent') return { finding: clearancePolicy('ReviewFinding', level) };
  // Faz 3: talep olay gecmisi talebin etiketini tasir.
  if (model === 'ChangeRequestEvent') return { changeRequest: clearanceWhere(level) };
  return null;
};
// K9 (REQ-13/DOM-10): soft-delete. Silinmis satirlar HER sorguda (HTTP kapsami
// disinda da) varsayilan olarak gorunmez. Kacis: `where` icinde `deletedAt`
// ACIKCA verilirse (cop kutusu / geri yukleme / kalici silme) dokunulmaz.
const softDeletable = new Set(['Requirement', 'TestCase', 'GlossaryTerm', 'ChangeRequest', 'Hazard']);
const ALIVE = { deletedAt: null };
const explicitDeleted = (where) => where != null && Object.prototype.hasOwnProperty.call(where, 'deletedAt');
const publishedPayloads = new Set([
  'ChangeRequestTarget',
  'ChangeRequestImpact',
  'ChangeRequestEvent',
  'ChangeProposal',
  'AuditLog',
  'Notification',
  'OutboundMail',
]);
const publicationPolicy = (model, level) => {
  if (model === 'ChangeRequest') {
    const readerId = getScopeValue('readerId');
    const publicHeader = {
      whatIfBinding: { is: { publication: { refs: { none: { kind: 'revisionChangeRequest' } } } } },
    };
    const admitted =
      readerId && level
        ? [{ whatIfBinding: { is: { publication: { readers: { some: { userId: readerId, level } } } } } }]
        : [];
    return { OR: [{ whatIfBinding: { is: null } }, publicHeader, ...admitted] };
  }
  if (!publishedPayloads.has(model)) return null;
  const readerId = getScopeValue('readerId');
  if (!readerId || !level) return { whatIfBinding: { is: null } };
  return {
    OR: [
      { whatIfBinding: { is: null } },
      { whatIfBinding: { is: { publication: { readers: { some: { userId: readerId, level } } } } } },
    ],
  };
};
const relationPolicy = (model, level, where) => {
  const parts = [clearancePolicy(model, level), publicationPolicy(model, level)];
  // Private results are read only through explicitly scoped SQL projections.
  if (model === 'AuditLog' || model === 'ArchivedAuditLog')
    parts.push({
      OR: [{ entityType: null }, { entityType: { notIn: ['verificationActivity', 'hazard', 'hazard-log'] } }],
    });
  // Archive payloads and bytes are private, including nested Project reads.
  if (['RequirementVerificationActivity', 'VerificationActivityAuditScope', 'TrashArchive'].includes(model))
    parts.push({ projectId: { in: [] } });
  if (softDeletable.has(model) && !explicitDeleted(where)) parts.push(ALIVE);
  // K7: cop kutusundaki testin kosumlari gorunmez (kacis yok; kalici silmede
  // FK CASCADE ile gider, geri yuklemede tekrar gorunur).
  if (model === 'TestRun') parts.push({ testCase: ALIVE });
  if (model === 'TestPlanItem') parts.push({ testCase: ALIVE });
  // Faz 1: cop kutusundaki gereksinim/teste isaret eden belge dugumu gorunmez
  // (geri yuklenince ayni yerde yeniden gorunur; kalici silmede FK ile gider).
  if (model === 'DocumentNode')
    parts.push(
      { OR: [{ requirementId: null }, { requirement: ALIVE }] },
      { OR: [{ testCaseId: null }, { testCase: ALIVE }] },
    );
  const set = parts.filter(Boolean);
  return set.length > 1 ? { AND: set } : set[0] || null;
};

function nestedPolicy(model, args, level) {
  const def = models.get(model);
  for (const pick of ['include', 'select']) {
    if (!args[pick]) continue;
    args[pick] = { ...args[pick] };
    for (const [key, options] of Object.entries(args[pick])) {
      if (!options) continue;
      if (key === '_count') {
        const counts =
          options === true
            ? {
                select: Object.fromEntries(
                  def.fields.filter((f) => f.kind === 'object' && f.isList).map((f) => [f.name, true]),
                ),
              }
            : { ...options, select: { ...options.select } };
        for (const [relation, selection] of Object.entries(counts.select || {})) {
          const field = def.fields.find((f) => f.name === relation);
          const policy = field && relationPolicy(field.type, level, selection?.where);
          if (selection && policy)
            counts.select[relation] = {
              ...(selection === true ? {} : selection),
              where: and(selection?.where, policy),
            };
        }
        args[pick][key] = counts;
        continue;
      }
      const field = def.fields.find((f) => f.name === key && f.kind === 'object');
      if (!field) continue;
      const child = options === true ? {} : { ...options };
      const policy = relationPolicy(field.type, level, child.where);
      if (field.isList && policy) child.where = and(child.where, policy);
      nestedPolicy(field.type, child, level);
      args[pick][key] = child;
    }
  }
}

// OPS-13 / PERF-15: tek surecte TEK baglanti havuzu. Eskiden her modul
// (server, comments, documents, impact, traceability, tree, ...) kendi
// PrismaClient'ini (= kendi havuzunu) aciyordu: 6+ havuz x (2*cekirdek+1)
// baglanti PostgreSQL'in varsayilan 100 sinirini asiyordu. Argumansiz
// createPrismaClient() artik paylasilan istemciyi doner; ozel secenekli
// (orn. onQuery) cagrilar ayri istemci acar (yalniz testler/aracilar).
let shared = null;

/**
 * DATABASE_POOL_SIZE (1-200) verilirse Prisma'nin `connection_limit` URL
 * parametresi olarak uygulanir (URL'de zaten varsa URL kazanir).
 * @returns {string|undefined} degistirilmis URL ya da undefined (dokunma)
 */
export function pooledDatabaseUrl(env = process.env) {
  const raw = env.DATABASE_URL;
  const size = env.DATABASE_POOL_SIZE;
  if (!raw || size === undefined || size === '') return undefined;
  const n = Number(size);
  if (!Number.isInteger(n) || n < 1 || n > 200) throw new Error('DATABASE_POOL_SIZE 1-200 arasinda tam sayi olmali.');
  const url = new URL(raw);
  if (url.searchParams.has('connection_limit')) return undefined;
  url.searchParams.set('connection_limit', String(n));
  return url.toString();
}

export function createPrismaClient(opts = {}) {
  if (Object.keys(opts).length === 0) return (shared ??= buildClient({}));
  return buildClient(opts);
}

function buildClient({ onQuery, ...options }) {
  const url = utcSessionUrl(pooledDatabaseUrl() ?? process.env.DATABASE_URL);
  const given = options.datasources?.db?.url;
  const raw = new PrismaClient({
    ...(url && !options.datasources ? { datasources: { db: { url } } } : {}),
    ...options,
    ...(given
      ? { datasources: { ...options.datasources, db: { ...options.datasources.db, url: utcSessionUrl(given) } } }
      : {}),
    ...(onQuery ? { log: [{ emit: 'event', level: 'query' }] } : {}),
  });
  if (onQuery) raw.$on('query', onQuery);
  return raw.$extends({
    name: 'request-clearance',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          // K7: kosum kayitlari APPEND-ONLY (HTTP kapsami disinda da).
          if (model === 'TestRun' && appendOnlyBlocked.has(operation))
            throw Object.assign(new Error('Test kosum kayitlari degistirilemez/silinemez (append-only).'), {
              status: 405,
              code: 'TEST_RUN_IMMUTABLE',
            });
          if (model === 'QualityCandidateDecision' && appendOnlyBlocked.has(operation))
            throw Object.assign(new Error('Kalite adayı kararı değiştirilemez veya silinemez.'), {
              status: 405,
              code: 'QUALITY_CANDIDATE_DECISION_IMMUTABLE',
            });
          const level = currentClearance();
          if (level != null) applyWriteLabels(model, operation, args, level);
          if (reads.has(operation) || writes.has(operation)) {
            args = { ...args };
            const backgroundMailUpdate = model === 'OutboundMail' && level == null && writes.has(operation);
            const policy = backgroundMailUpdate ? null : relationPolicy(model, level, args.where);
            if (policy) args.where = and(args.where, policy);
            // A project cascade must not erase archives outside the operation's scope.
            if (model === 'Project' && level != null && ['delete', 'deleteMany'].includes(operation)) {
              args.where = and(args.where, { trashArchives: { none: { clearanceLevel: { gt: level } } } });
            }
            nestedPolicy(model, args, level);
          }
          return query(args);
        },
      },
    },
  });
}

// Clearance etiketleri (yalniz HTTP kapsami): audit satiri istegin seviyesini
// alir; verilen clearanceLevel kullanicinin seviyesini asamaz.
function applyWriteLabels(model, operation, args, level) {
  if (model === 'AuditLog' && operation === 'create') args.data.clearanceLevel = level;
  if (model === 'AuditLog' && operation === 'createMany') {
    args.data = (Array.isArray(args.data) ? args.data : [args.data]).map((data) => ({
      ...data,
      clearanceLevel: level,
    }));
  }
  if (classified.has(model) && ['create', 'createMany', 'update', 'updateMany'].includes(operation)) {
    for (const data of Array.isArray(args.data) ? args.data : [args.data]) {
      if (data?.clearanceLevel === undefined) continue;
      if (!isValidClearanceLevel(data.clearanceLevel))
        throw Object.assign(new Error('clearanceLevel 1-5 arasinda olmali.'), { status: 400 });
      assertClearance(data.clearanceLevel);
    }
  }
}

export async function verifySecuritySchema(prisma) {
  const migration = await prisma.systemMigration.findUnique({ where: { key: 'ldap-abac-v1' } });
  const [installed] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS count FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND n.nspname = current_schema()
      AND ((c.relname IN ('Requirement', 'Component') AND t.tgname IN ('gitsis_inherit_clearance', 'gitsis_propagate_clearance'))
        OR (c.relname = 'TestCase' AND t.tgname = 'gitsis_propagate_clearance')
        OR (c.relname IN ('TraceabilityLink', 'Comment', 'Approval') AND t.tgname = 'gitsis_label_reference'))`;
  // Faz 2: gozden gecirme etiket tetikleyicileri + kaydin degistirilemezligi.
  const [review] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS count FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND n.nspname = current_schema()
      AND ((c.relname IN ('CommentThread', 'ChangeProposal', 'ReviewFinding', 'ReviewItem') AND t.tgname = 'gitsis_label_item_reference')
        OR (c.relname = 'ReviewRecord' AND t.tgname = 'gitsis_review_record_immutable'))`;
  // 5a: oge surumu yakalama + surum/imza degistirilemezligi.
  const [versions] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS count FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND n.nspname = current_schema()
      AND ((c.relname IN ('Requirement', 'TestCase', 'DocumentNode') AND t.tgname = 'gitsis_capture_item_version')
        OR (c.relname = 'ItemVersion' AND t.tgname = 'gitsis_item_version_immutable')
        OR (c.relname = 'BaselineSignature' AND t.tgname = 'gitsis_baseline_signature_immutable'))`;
  const [docxImages] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS count FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND n.nspname = current_schema()
      AND ((c.relname = 'DocxDerivedImage' AND t.tgname = 'gitsis_check_docx_image')
        OR (c.relname = 'ProjectDocument' AND t.tgname IN ('gitsis_docx_image_file_guard', 'gitsis_raise_docx_image_labels')))`;
  const [activities] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS count FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND n.nspname = current_schema()
      AND ((c.relname = 'Project' AND t.tgname = 'gitsis_seed_new_verification_types')
        OR (c.relname = 'VerificationActivityType' AND t.tgname = 'gitsis_protect_verification_type')
        OR (c.relname = 'RequirementVerificationActivity' AND t.tgname IN (
          'gitsis_prepare_verification_activity', 'gitsis_verification_append_only', 'gitsis_check_verification_audit_scope',
          'gitsis_raise_verification_labels'))
        OR (c.relname = 'VerificationActivityAuditScope' AND t.tgname = 'gitsis_verification_append_only')
        OR (c.relname = 'AuditLog' AND t.tgname IN ('gitsis_prepare_verification_audit', 'gitsis_check_verification_audit_scope'))
        OR (c.relname = 'Requirement' AND t.tgname = 'gitsis_raise_verification_labels')
        OR (c.relname = 'ProjectDocument' AND t.tgname IN ('gitsis_raise_verification_labels', 'gitsis_protect_verification_evidence')))`;
  const [revisionScope] = await prisma.$queryRaw`
    SELECT (SELECT COUNT(*) FROM pg_trigger WHERE tgrelid IN ('"Requirement"'::regclass,'"DocumentNode"'::regclass,
        '"Document"'::regclass,'"ProjectDocument"'::regclass) AND tgname='gitsis_raise_ingestion_scope' AND tgenabled='O')=4
      AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='"IngestionProposal"'::regclass
        AND tgname='gitsis_ingestion_retain_scope' AND tgenabled='O')
      AND to_regprocedure('gitsis_ingestion_revision_visible("IngestionProposal",integer,text[],text[])') IS NOT NULL AS installed`;
  if (
    !migration ||
    installed.count !== 8 ||
    review.count !== 5 ||
    versions.count !== 5 ||
    activities.count !== 12 ||
    !revisionScope.installed ||
    docxImages.count !== 3
  )
    throw new Error('LDAP/ABAC database upgrade missing; run pnpm --filter gitsis-backend run db:push');
}
