-- Rapor saklama (K15) arsivlenmis projelere dokunmaz: Project."archivedAt" dolu
-- projelerin uretilmis raporlari ve denetim paketleri suresi dolsa da silinmez;
-- arsivden cikarilinca normal saklama kurali yeniden isler. Govdeler
-- 20261123172000_k15_report_retention ile ayni, yalniz arsiv kosulu eklendi.
-- prisma/ldap-abac.sql ayni tanimlari tasir.

CREATE OR REPLACE FUNCTION gitsis_can_expire_audit_package(p "AuditPackage") RETURNS boolean
LANGUAGE sql AS $k15$
  SELECT COALESCE(
    p.status IN ('ready', 'failed')
    AND COALESCE(p."completedAt", p."updatedAt") <= timezone('UTC', transaction_timestamp())
      - make_interval(days => gitsis_output_retention_days('auditPackageDays'))
    AND EXISTS (SELECT 1 FROM "Project" pr WHERE pr.id = p."projectId" AND pr."archivedAt" IS NULL)
    AND NOT EXISTS (
      SELECT 1 FROM "ProjectBackgroundJob" j WHERE j.kind = 'auditPackage' AND j."projectId" = p."projectId"
        AND j."sourceId" = p.id AND j.state IN ('queued', 'retry', 'running')
    ), false)
$k15$;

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
      SELECT g.id FROM "GeneratedReport" g JOIN "Project" pr ON pr.id = g."projectId"
      WHERE g."createdAt" <= at_utc - make_interval(days => report_days) AND pr."archivedAt" IS NULL
      ORDER BY g."createdAt", g.id LIMIT row_bound FOR UPDATE OF g SKIP LOCKED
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
      SELECT p.* FROM "AuditPackage" p JOIN "Project" pr ON pr.id = p."projectId"
      WHERE p.status IN ('ready', 'failed')
        AND pr."archivedAt" IS NULL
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
