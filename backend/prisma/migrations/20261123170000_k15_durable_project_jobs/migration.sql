-- CreateTable
CREATE TABLE "ProjectBackgroundJob" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sourceId" TEXT,
    "actorId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "selectors" JSONB NOT NULL,
    "access" JSONB NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'queued',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "cancelRequestedAt" TIMESTAMP(3),
    "progress" JSONB NOT NULL DEFAULT '{}',
    "result" JSONB,
    "errorCode" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectBackgroundJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectBackgroundJobItem" (
    "jobId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,

    CONSTRAINT "ProjectBackgroundJobItem_pkey" PRIMARY KEY ("jobId","seq")
);

-- CreateIndex
CREATE INDEX "ProjectBackgroundJob_kind_state_availableAt_createdAt_idx" ON "ProjectBackgroundJob"("kind", "state", "availableAt", "createdAt");

-- CreateIndex
CREATE INDEX "ProjectBackgroundJob_kind_state_leaseUntil_idx" ON "ProjectBackgroundJob"("kind", "state", "leaseUntil");

-- CreateIndex
CREATE INDEX "ProjectBackgroundJob_projectId_kind_actorId_idx" ON "ProjectBackgroundJob"("projectId", "kind", "actorId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectBackgroundJobItem_jobId_entityType_entityId_key" ON "ProjectBackgroundJobItem"("jobId", "entityType", "entityId");

-- AddForeignKey
ALTER TABLE "ProjectBackgroundJob" ADD CONSTRAINT "ProjectBackgroundJob_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectBackgroundJobItem" ADD CONSTRAINT "ProjectBackgroundJobItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ProjectBackgroundJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- K15 durable worker invariants. No externally supplied lease credentials.
CREATE UNIQUE INDEX IF NOT EXISTS gitsis_project_job_active
  ON "ProjectBackgroundJob" ("projectId", kind, "dedupeKey") WHERE state IN ('queued', 'retry', 'running');
CREATE UNIQUE INDEX IF NOT EXISTS gitsis_project_job_source
  ON "ProjectBackgroundJob" ("projectId", kind, "sourceId") WHERE "sourceId" IS NOT NULL;
ALTER TABLE "ProjectBackgroundJob" DROP CONSTRAINT IF EXISTS gitsis_project_job_shape;
ALTER TABLE "ProjectBackgroundJob" ADD CONSTRAINT gitsis_project_job_shape CHECK (
  kind IN ('quality', 'auditPackage', 'qualityCandidates')
  AND state IN ('queued', 'retry', 'running', 'done', 'failed', 'cancelled')
  AND attempt >= 0 AND attempt <= "maxAttempts" AND "maxAttempts" BETWEEN 1 AND 8
  AND (kind = 'auditPackage') = ("sourceId" IS NOT NULL)
  AND "dedupeKey" = CASE WHEN kind = 'qualityCandidates' THEN "actorId" ELSE '' END
  AND (state = 'running') = ("leaseToken" IS NOT NULL)
  AND ("leaseToken" IS NULL) = ("leaseUntil" IS NULL)
  AND (state IN ('done', 'failed', 'cancelled')) = ("finishedAt" IS NOT NULL)
  AND jsonb_typeof(selectors) = 'object' AND jsonb_typeof(access) = 'object' AND jsonb_typeof(progress) = 'object'
  AND ("errorCode" IS NULL OR "errorCode" ~ '^[A-Z][A-Z0-9_]{1,80}$')
);
CREATE OR REPLACE FUNCTION gitsis_project_job_freeze_request() RETURNS trigger LANGUAGE plpgsql AS $k15$
BEGIN
  IF ROW(NEW.id, NEW.kind, NEW."projectId", NEW."sourceId", NEW."actorId", NEW."dedupeKey", NEW.selectors,
         NEW.access, NEW."maxAttempts", NEW."createdAt")
    IS DISTINCT FROM ROW(OLD.id, OLD.kind, OLD."projectId", OLD."sourceId", OLD."actorId", OLD."dedupeKey",
                         OLD.selectors, OLD.access, OLD."maxAttempts", OLD."createdAt") THEN
    RAISE EXCEPTION 'immutable durable job request' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$k15$;
DROP TRIGGER IF EXISTS gitsis_project_job_freeze_request ON "ProjectBackgroundJob";
CREATE TRIGGER gitsis_project_job_freeze_request BEFORE UPDATE ON "ProjectBackgroundJob"
  FOR EACH ROW EXECUTE FUNCTION gitsis_project_job_freeze_request();

-- Legacy writers could leave an unowned queued/generating row. Persist a
-- recovery claim once per source and do not invent a prior authorization ceiling.
INSERT INTO "SystemMigration" (key) VALUES ('k15-durable-job-cutover') ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION gitsis_adopt_legacy_audit_package_jobs(batch_size integer DEFAULT 25)
RETURNS integer LANGUAGE plpgsql AS $k15$
DECLARE accepted integer;
BEGIN
  WITH per_project AS (
    SELECT DISTINCT ON (p."projectId") p.id, p."projectId", p."createdBy", p."createdAt"
    FROM "AuditPackage" p
    JOIN "Project" project ON project.id = p."projectId"
    JOIN "SystemMigration" cutover ON cutover.key = 'k15-durable-job-cutover'
    WHERE p.status IN ('queued', 'generating') AND p."createdAt" <= cutover."appliedAt"
      AND NOT EXISTS (SELECT 1 FROM "ProjectBackgroundJob" j
        WHERE j.kind = 'auditPackage' AND j."projectId" = p."projectId"
          AND (j."sourceId" = p.id OR j.state IN ('queued', 'running', 'retry')))
    ORDER BY p."projectId", p."createdAt", p.id
  )
  INSERT INTO "ProjectBackgroundJob" (id, kind, "projectId", "sourceId", "actorId",
    "dedupeKey", selectors, access, "maxAttempts", "availableAt", "createdAt", "updatedAt")
  SELECT gen_random_uuid()::text, 'auditPackage', "projectId", id, "createdBy",
    '', '{}'::jsonb, '{"legacy":true}'::jsonb, 1,
    timezone('UTC', clock_timestamp()), timezone('UTC', clock_timestamp()), timezone('UTC', clock_timestamp())
  FROM per_project ORDER BY "createdAt", id LIMIT LEAST(GREATEST(batch_size, 0), 25)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS accepted = ROW_COUNT;
  RETURN accepted;
END
$k15$;
SELECT gitsis_adopt_legacy_audit_package_jobs(25);
