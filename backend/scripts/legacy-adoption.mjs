import { readFileSync } from 'node:fs';
import path from 'node:path';
import { legacyDocumentMapSql } from './legacy-document-map.mjs';

export const adoptionPrefix = 'legacy-adoption-v2:';
export const previousAdoptionPrefix = 'legacy-adoption-v1:';

const suspectDirection = '20261121110850_phase7_project_roles_suspect_direction';
const documentMap = '20261210100000_document_map';
const dedicated = '20261210120000_document_type_dedicated';
const completed = '20261211160000_document_approval_completed';
const rounds = '20261211170000_document_approval_rounds';
const tree = '20261211180000_product_tree';
export const cmsMigration = '20261217130000_cms_numbers';
export const legacyDataMigrations = [documentMap, dedicated, completed, rounds, tree];

function migrationData(dir, name, start) {
  const sql = readFileSync(path.join(dir, name, 'migration.sql'), 'utf8');
  const offset = sql.indexOf(start);
  if (offset === -1) throw new Error(`Legacy adoption: data backfill missing from ${name}.`);
  return sql.slice(offset);
}

function andAfter(sql, clause, condition) {
  const parts = sql.split(clause);
  if (parts.length !== 2) throw new Error('Legacy adoption: the backfill SQL has changed.');
  return parts.join(`${clause}\n   AND (${condition})`);
}

function transaction(...statements) {
  return ['BEGIN;', ...statements, 'COMMIT;'].join('\n');
}

function mapAndTypeSql(dir, cutoff) {
  let dedicatedSql = migrationData(dir, dedicated, 'UPDATE "DocumentType"');
  if (cutoff) {
    dedicatedSql = andAfter(dedicatedSql, `AND "exportProfile" ? 'dedicated'`, `"updatedAt" <= ${cutoff}`);
  }
  return [legacyDocumentMapSql(cutoff ? `AND d."updatedAt" <= ${cutoff}` : ''), dedicatedSql];
}

function suspectDirectionSql(dir, cutoff) {
  return andAfter(
    migrationData(dir, suspectDirection, 'UPDATE "TraceabilityLink"'),
    'WHERE "isSuspect" = true',
    `NOT "suspectFromSource" AND NOT "suspectFromTarget"${cutoff ? ` AND "createdAt" <= ${cutoff}` : ''}`,
  );
}

export function previousAdoptionBackfillsSql(dir) {
  return transaction(...mapAndTypeSql(dir), suspectDirectionSql(dir));
}

function approvalAndProductSql(dir, cutoff) {
  const eligible = cutoff
    ? `AND d."updatedAt" <= ${cutoff}
       AND (d."approvalSentAt" IS NULL OR d."approvalSentAt" <= ${cutoff})
       AND (d."approvalCompletedAt" IS NULL OR d."approvalCompletedAt" <= ${cutoff})
       AND NOT EXISTS (
         SELECT 1 FROM "DocumentNode" n
         LEFT JOIN "Requirement" r ON r.id = n."requirementId"
         LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
         LEFT JOIN "Approval" a ON a."projectId" = d."projectId"
           AND a."entityId" IN (n."requirementId", n."testCaseId")
         WHERE n."documentId" = d.id
           AND GREATEST(n."updatedAt", r."updatedAt", t."updatedAt", a."updatedAt") > ${cutoff}
       )`
    : '';
  const eligibleDocumentsSql = `
CREATE TEMP TABLE legacy_approval_documents ON COMMIT DROP AS
SELECT d.id FROM "Document" d
WHERE NOT EXISTS (SELECT 1 FROM "DocumentApprovalRound" r WHERE r."documentId" = d.id)
${eligible};`;
  const isEligible = (id) => `EXISTS (SELECT 1 FROM legacy_approval_documents e WHERE e.id = ${id})`;
  const completionSql = andAfter(
    migrationData(dir, completed, 'UPDATE "Document" d SET'),
    ' WHERE d."approvalCompletedAt" IS NULL',
    isEligible('d.id'),
  );
  let roundSql = andAfter(
    migrationData(dir, rounds, 'WITH items AS ('),
    '   AND NOT EXISTS (SELECT 1 FROM "DocumentApprovalRound" x WHERE x."documentId" = d.id)',
    isEligible('d.id'),
  );
  roundSql = andAfter(
    roundSql,
    '   WHERE NOT EXISTS (SELECT 1 FROM "DocumentApprovalDecision" x WHERE x."roundId" = r.id)',
    isEligible('r."documentId"'),
  );
  const treeSql = andAfter(
    migrationData(dir, tree, 'INSERT INTO "ComponentDocument"'),
    ' WHERE d."componentId" IS NOT NULL',
    `NOT EXISTS (SELECT 1 FROM "ComponentDocument" cd WHERE cd."documentId" = d.id)
     ${cutoff ? `AND d."updatedAt" <= ${cutoff}` : ''}`,
  );
  return [eligibleDocumentsSql, completionSql, roundSql, treeSql];
}

function adoptionMarkerSql(lastMigration) {
  if (!/^\d{14}_[a-z0-9_]+$/.test(lastMigration)) {
    throw new Error('Legacy adoption: invalid migration name.');
  }
  // Keep the boundary with the backfill so an interrupted resolve can resume.
  return `INSERT INTO "SystemMigration" ("key") VALUES ('${adoptionPrefix}${lastMigration}');`;
}

// db push creates the models but cannot install PostgreSQL triggers. Execute the
// same guards in order before the adoption marker, never mark an unprotected table as migrated.
// `from` skips the tables that db push has made. ldap-abac.sql installs the remaining triggers.
// The project address also names the existing projects. The reason gate also dates the documents
// that were submitted before the upgrade.
const guards = [
  { name: '20261217120000_qdms_guard' },
  { name: '20261219100000_project_address', from: 'CREATE OR REPLACE FUNCTION gitsis_project_address' },
  { name: '20261221110000_tdk28_deleted_requirements', from: 'CREATE FUNCTION gitsis_tdk28_remember' },
  { name: '20261226100000_reason_gate' },
];
function guardSql(dir, { name, from }) {
  if (!from) return migrationData(dir, name, '');
  // The adoption has its own transaction, and an interrupted one may run this again.
  return migrationData(dir, name, from)
    .replace(/^COMMIT;$/m, '')
    .replace(/^CREATE (FUNCTION|TRIGGER)/gm, 'CREATE OR REPLACE $1');
}
function qdmsGuards(dir, lastMigration) {
  return guards.filter(({ name }) => lastMigration >= name).map((guard) => guardSql(dir, guard));
}

// An unknown boundary is not proof that the CMS table exists.
export function cmsChecksSql(dir, lastMigration) {
  if (!lastMigration || lastMigration < cmsMigration) return '';
  return migrationData(dir, cmsMigration, 'DO $cms_checks$');
}

export function legacyAdoptionSql(dir, lastMigration) {
  return transaction(
    suspectDirectionSql(dir),
    ...mapAndTypeSql(dir),
    ...approvalAndProductSql(dir),
    ...qdmsGuards(dir, lastMigration),
    cmsChecksSql(dir, lastMigration),
    adoptionMarkerSql(lastMigration),
  );
}

export function legacyReconciliationSql(dir, before, lastMigration, { recordAdoption = true } = {}) {
  // A managed repair must neither replay QDMS triggers nor leave a resume marker.
  const adoption = recordAdoption ? lastMigration : undefined;
  const cutoff = `(TIMESTAMPTZ '${before.toISOString()}' AT TIME ZONE 'UTC')`;
  return transaction(
    "SET LOCAL lock_timeout = '10s';",
    `LOCK TABLE "Approval", "ApprovalDeadline", "Component", "ComponentDocument", "Document",
      "DocumentApprovalDecision", "DocumentApprovalRound", "DocumentLink", "DocumentNode", "DocumentType",
      "Requirement", "TestCase", "TraceabilityLink" IN SHARE ROW EXCLUSIVE MODE;`,
    suspectDirectionSql(dir, cutoff),
    ...mapAndTypeSql(dir, cutoff),
    ...approvalAndProductSql(dir, cutoff),
    ...qdmsGuards(dir, adoption),
    cmsChecksSql(dir, lastMigration),
    ...(adoption ? [adoptionMarkerSql(adoption)] : []),
  );
}
