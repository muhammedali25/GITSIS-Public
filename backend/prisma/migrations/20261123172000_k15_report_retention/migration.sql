-- CreateTable
CREATE TABLE "AuditPackageTombstone" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL,
    "contentTypes" JSONB NOT NULL,
    "expiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditPackageTombstone_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditPackageTombstone_projectId_clearanceLevel_idx" ON "AuditPackageTombstone"("projectId", "clearanceLevel");

-- CreateIndex
CREATE INDEX "GeneratedReport_createdAt_idx" ON "GeneratedReport"("createdAt");

-- AddForeignKey
ALTER TABLE "AuditPackageTombstone" ADD CONSTRAINT "AuditPackageTombstone_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- K15: only a current finite policy can authorize a terminal artifact purge.
CREATE INDEX IF NOT EXISTS gitsis_audit_package_expiration
  ON "AuditPackage" (COALESCE("completedAt", "updatedAt"), id) WHERE status IN ('ready', 'failed');

CREATE OR REPLACE FUNCTION gitsis_output_retention_days(field_name text) RETURNS integer
LANGUAGE plpgsql AS $k15$
DECLARE raw text; policy jsonb; candidate text; value_type text; day_text text; days integer;
BEGIN
  IF field_name NOT IN ('generatedReportDays', 'auditPackageDays') THEN RETURN NULL; END IF;
  SELECT s.value INTO raw FROM "SystemSetting" s WHERE s.key = 'reportRetention' FOR SHARE;
  IF raw IS NULL THEN RETURN NULL; END IF;
  BEGIN
    policy := raw::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
  END;
  IF jsonb_typeof(policy) IS DISTINCT FROM 'object' OR jsonb_typeof(policy->'version') IS DISTINCT FROM 'number'
    OR (policy->>'version') !~ '^[1-9][0-9]*$' THEN RETURN NULL; END IF;
  FOREACH candidate IN ARRAY ARRAY['generatedReportDays', 'auditPackageDays'] LOOP
    value_type := jsonb_typeof(policy -> candidate);
    day_text := policy ->> candidate;
    IF value_type IS DISTINCT FROM 'null' THEN
      IF value_type IS DISTINCT FROM 'number' OR day_text !~ '^[1-9][0-9]{0,4}$' THEN RETURN NULL; END IF;
      days := day_text::integer;
      IF days > 36500 THEN RETURN NULL; END IF;
    END IF;
  END LOOP;
  RETURN (policy ->> field_name)::integer;
END
$k15$;

CREATE OR REPLACE FUNCTION gitsis_can_expire_audit_package(p "AuditPackage") RETURNS boolean
LANGUAGE sql AS $k15$
  SELECT COALESCE(
    p.status IN ('ready', 'failed')
    AND COALESCE(p."completedAt", p."updatedAt") <= timezone('UTC', transaction_timestamp())
      - make_interval(days => gitsis_output_retention_days('auditPackageDays'))
    AND NOT EXISTS (
      SELECT 1 FROM "ProjectBackgroundJob" j WHERE j.kind = 'auditPackage' AND j."projectId" = p."projectId"
        AND j."sourceId" = p.id AND j.state IN ('queued', 'retry', 'running')
    ), false)
$k15$;

CREATE OR REPLACE FUNCTION gitsis_audit_package_guard() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
    IF current_setting('gitsis.retention_package_id', true) = OLD.id
      AND current_setting('gitsis.retention_project_id', true) = OLD."projectId"
      AND gitsis_can_expire_audit_package(OLD) THEN
      INSERT INTO "AuditPackageTombstone" (id, "projectId", "clearanceLevel", "contentTypes")
      VALUES (OLD.id, OLD."projectId", OLD."clearanceLevel", OLD."contentTypes");
      INSERT INTO "AuditLog" (id, "projectId", action, "entityType", "entityId", "clearanceLevel")
      VALUES (gen_random_uuid()::text, OLD."projectId", 'AUDIT_PACKAGE_RETENTION_EXPIRED', 'project',
        OLD."projectId", OLD."clearanceLevel");
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Denetim paketi silinemez' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.id <> OLD.id OR NEW."projectId" <> OLD."projectId" OR NEW.seq <> OLD.seq OR NEW.code <> OLD.code
     OR NEW."createdBy" <> OLD."createdBy" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'Denetim paketinin kimlik alanlari degistirilemez' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."clearanceLevel" < OLD."clearanceLevel" THEN
    RAISE EXCEPTION 'Denetim paketinin gizlilik etiketi dusurulemez' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status IN ('ready', 'failed') THEN
    IF (to_jsonb(NEW) - 'clearanceLevel' - 'updatedAt') = (to_jsonb(OLD) - 'clearanceLevel' - 'updatedAt') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Uretilmis denetim paketi degistirilemez' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$body$;

CREATE OR REPLACE FUNCTION gitsis_expire_project_outputs(batch_size integer DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql AS $k15$
DECLARE
  report_days integer;
  package_days integer;
  report_count integer := 0;
  package_count integer := 0;
  removed integer;
  row_bound integer := LEAST(GREATEST(batch_size, 0), 25);
  at_utc timestamp := timezone('UTC', transaction_timestamp());
  due "AuditPackage"%ROWTYPE;
BEGIN
  -- The shared setting lock prevents a concurrent switch to unlimited from
  -- taking effect partway through an already authorized delete transaction.
  report_days := gitsis_output_retention_days('generatedReportDays');
  package_days := gitsis_output_retention_days('auditPackageDays');
  IF report_days IS NOT NULL THEN
    WITH picked AS (
      SELECT id FROM "GeneratedReport" WHERE "createdAt" <= at_utc - make_interval(days => report_days)
      ORDER BY "createdAt", id LIMIT row_bound FOR UPDATE SKIP LOCKED
    ), gone AS (
      DELETE FROM "GeneratedReport" r USING picked WHERE r.id = picked.id
      RETURNING r."projectId", r."clearanceLevel"
    )
    INSERT INTO "AuditLog" (id, "projectId", action, "entityType", "entityId", "clearanceLevel")
    SELECT gen_random_uuid()::text, "projectId", 'GENERATED_REPORT_RETENTION_EXPIRED', 'project',
      "projectId", "clearanceLevel" FROM gone;
    GET DIAGNOSTICS report_count = ROW_COUNT;
  END IF;
  IF package_days IS NOT NULL THEN
    FOR due IN
      SELECT p.* FROM "AuditPackage" p
      WHERE p.status IN ('ready', 'failed')
        AND COALESCE(p."completedAt", p."updatedAt") <= at_utc - make_interval(days => package_days)
        AND NOT EXISTS (
          SELECT 1 FROM "ProjectBackgroundJob" j WHERE j.kind = 'auditPackage' AND j."projectId" = p."projectId"
            AND j."sourceId" = p.id AND j.state IN ('queued', 'retry', 'running')
        )
      ORDER BY COALESCE(p."completedAt", p."updatedAt"), p.id LIMIT row_bound FOR UPDATE OF p SKIP LOCKED
    LOOP
      PERFORM set_config('gitsis.retention_package_id', due.id, true);
      PERFORM set_config('gitsis.retention_project_id', due."projectId", true);
      DELETE FROM "AuditPackage" WHERE id = due.id AND "projectId" = due."projectId";
      GET DIAGNOSTICS removed = ROW_COUNT;
      package_count := package_count + removed;
      PERFORM set_config('gitsis.retention_package_id', '', true);
      PERFORM set_config('gitsis.retention_project_id', '', true);
    END LOOP;
  END IF;
  RETURN jsonb_build_object('generatedReports', report_count, 'auditPackages', package_count);
END
$k15$;
