-- Forward-only, idempotent schema/data upgrade. Frozen JSON, memberships and
-- credentials are preserved. Reference labels keep reads to a static SQL WHERE.
-- Columns hold UTC wall time; run this script's defaults/now() in UTC too even
-- when invoked through `prisma db execute` without the app's pinned URL.
SET TIME ZONE 'UTC';
CREATE OR REPLACE FUNCTION gitsis_entity_clearance(pid text, eid text)
RETURNS integer LANGUAGE sql VOLATILE AS $body$
  SELECT COALESCE(MAX(level), 5) FROM (
    SELECT "clearanceLevel" AS level FROM "Requirement" WHERE "projectId" = pid AND id = eid
    UNION ALL SELECT "clearanceLevel" FROM "TestCase" WHERE "projectId" = pid AND id = eid
    UNION ALL SELECT "clearanceLevel" FROM "Component" WHERE "projectId" = pid AND id = eid
    UNION ALL SELECT 1 FROM "GlossaryTerm" WHERE "projectId" = pid AND id = eid
  ) labels
$body$;

DO $upgrade$
DECLARE changed integer;
BEGIN
  IF EXISTS (SELECT 1 FROM "SystemMigration" WHERE key = 'ldap-abac-v1') THEN RETURN; END IF;
  LOOP
    UPDATE "Requirement" child SET "clearanceLevel" = parent."clearanceLevel"
      FROM "Requirement" parent WHERE child."parentId" = parent.id
      AND child."projectId" = parent."projectId" AND child."clearanceLevel" < parent."clearanceLevel";
    GET DIAGNOSTICS changed = ROW_COUNT;
    EXIT WHEN changed = 0;
  END LOOP;
  LOOP
    UPDATE "Component" child SET "clearanceLevel" = parent."clearanceLevel"
      FROM "Component" parent WHERE child."parentId" = parent.id
      AND child."projectId" = parent."projectId" AND child."clearanceLevel" < parent."clearanceLevel";
    GET DIAGNOSTICS changed = ROW_COUNT;
    EXIT WHEN changed = 0;
  END LOOP;
  UPDATE "TraceabilityLink" SET "clearanceLevel" = GREATEST("clearanceLevel", gitsis_entity_clearance("projectId", "fromId"), gitsis_entity_clearance("projectId", "toId"));
  UPDATE "Comment" SET "clearanceLevel" = GREATEST("clearanceLevel", gitsis_entity_clearance("projectId", "entityId"));
  UPDATE "Approval" SET "clearanceLevel" = GREATEST("clearanceLevel", gitsis_entity_clearance("projectId", "entityId"));
  -- A complete snapshot is at least as sensitive as its frozen/current content.
  -- Old frozen requirements without a recoverable label fail closed at level 5.
  UPDATE "ProjectSnapshot" s SET "clearanceLevel" = GREATEST(1,
    COALESCE((SELECT MAX(CASE
      WHEN i."entityType" = 'requirement' AND NOT (i.data ? 'clearanceLevel') THEN 5
      WHEN i."entityType" IN ('requirement', 'testcase') AND i.data->>'clearanceLevel' ~ '^[1-5]$'
        THEN (i.data->>'clearanceLevel')::int ELSE 1 END)
      FROM "SnapshotItem" i WHERE i."snapshotId" = s.id), 1),
    COALESCE((SELECT MAX(r."clearanceLevel") FROM "Requirement" r WHERE r."projectId" = s."projectId"), 1),
    COALESCE((SELECT MAX(t."clearanceLevel") FROM "TestCase" t WHERE t."projectId" = s."projectId"), 1));
  -- Deleted targets no longer have a recoverable live classification.
  UPDATE "AuditLog" a SET "clearanceLevel" = GREATEST(a."clearanceLevel", CASE
    WHEN a."entityType" IN ('requirement', 'testcase', 'component') THEN gitsis_entity_clearance(a."projectId", a."entityId")
    ELSE GREATEST(
      COALESCE((SELECT MAX(r."clearanceLevel") FROM "Requirement" r WHERE r."projectId" = a."projectId"), 1),
      COALESCE((SELECT MAX(t."clearanceLevel") FROM "TestCase" t WHERE t."projectId" = a."projectId"), 1)) END);
  INSERT INTO "SystemMigration" (key) VALUES ('ldap-abac-v1');
END
$upgrade$;

CREATE OR REPLACE FUNCTION gitsis_label_reference() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_TABLE_NAME = 'TraceabilityLink' THEN
    NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", gitsis_entity_clearance(NEW."projectId", NEW."fromId"), gitsis_entity_clearance(NEW."projectId", NEW."toId"));
  ELSE
    NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", gitsis_entity_clearance(NEW."projectId", NEW."entityId"));
  END IF;
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_reference ON "TraceabilityLink";
CREATE TRIGGER gitsis_label_reference BEFORE INSERT OR UPDATE OF "projectId", "fromId", "toId"
  ON "TraceabilityLink" FOR EACH ROW EXECUTE FUNCTION gitsis_label_reference();
DROP TRIGGER IF EXISTS gitsis_label_reference ON "Comment";
CREATE TRIGGER gitsis_label_reference BEFORE INSERT OR UPDATE OF "projectId", "entityId"
  ON "Comment" FOR EACH ROW EXECUTE FUNCTION gitsis_label_reference();
DROP TRIGGER IF EXISTS gitsis_label_reference ON "Approval";
CREATE TRIGGER gitsis_label_reference BEFORE INSERT OR UPDATE OF "projectId", "entityId"
  ON "Approval" FOR EACH ROW EXECUTE FUNCTION gitsis_label_reference();

CREATE OR REPLACE FUNCTION gitsis_inherit_clearance() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE parent_level integer;
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  IF NEW."parentId" IS NOT NULL THEN
    EXECUTE format('SELECT "clearanceLevel" FROM %I WHERE id = $1 AND "projectId" = $2 FOR SHARE', TG_TABLE_NAME)
      INTO parent_level USING NEW."parentId", NEW."projectId";
    -- Bulk restore may insert a parent later in the same batch; existing API
    -- validation and its subsequent parent-link update enforce that case.
    IF parent_level IS NOT NULL THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", parent_level); END IF;
  END IF;
  RETURN NEW;
END
$body$;

CREATE OR REPLACE FUNCTION gitsis_refresh_project_labels(pid text) RETURNS void LANGUAGE plpgsql AS $body$
BEGIN
  UPDATE "TraceabilityLink" SET "clearanceLevel" = GREATEST("clearanceLevel", gitsis_entity_clearance(pid, "fromId"), gitsis_entity_clearance(pid, "toId")) WHERE "projectId" = pid;
  UPDATE "Comment" SET "clearanceLevel" = GREATEST("clearanceLevel", gitsis_entity_clearance(pid, "entityId")) WHERE "projectId" = pid;
  UPDATE "Approval" SET "clearanceLevel" = GREATEST("clearanceLevel", gitsis_entity_clearance(pid, "entityId")) WHERE "projectId" = pid;
  UPDATE "AuditLog" SET "clearanceLevel" = GREATEST("clearanceLevel", gitsis_entity_clearance(pid, "entityId"))
    WHERE "projectId" = pid AND "entityType" IN ('requirement', 'testcase', 'component');
  UPDATE "ProjectSnapshot" SET "clearanceLevel" = GREATEST("clearanceLevel",
    COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement" WHERE "projectId" = pid), 1),
    COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase" WHERE "projectId" = pid), 1),
    COALESCE((SELECT MAX("clearanceLevel") FROM "Component" WHERE "projectId" = pid), 1)) WHERE "projectId" = pid;
END
$body$;

-- PERF-05 (Asama 6): yalniz etkilenen varliklara bagli etiketler yenilenir.
-- Eskiden tek kaydin seviyesi yukselince TUM projenin bag/yorum/oy/audit
-- satirlari kosulsuz UPDATE ediliyordu (20K kayitta ~5,8 sn). Artik yalniz
-- `ids` kumesine dokunan ve seviyesi GERCEKTEN yukselecek satirlar yazilir.
CREATE OR REPLACE FUNCTION gitsis_refresh_entity_labels(pid text, ids text[]) RETURNS void LANGUAGE plpgsql AS $body$
BEGIN
  IF ids IS NULL OR cardinality(ids) = 0 THEN RETURN; END IF;
  UPDATE "TraceabilityLink" l SET "clearanceLevel" = x.level
    FROM (SELECT id, GREATEST(gitsis_entity_clearance(pid, "fromId"), gitsis_entity_clearance(pid, "toId")) AS level
            FROM "TraceabilityLink" WHERE "projectId" = pid AND ("fromId" = ANY(ids) OR "toId" = ANY(ids))) x
    WHERE l.id = x.id AND l."clearanceLevel" < x.level;
  UPDATE "Comment" c SET "clearanceLevel" = gitsis_entity_clearance(pid, c."entityId")
    WHERE c."projectId" = pid AND c."entityId" = ANY(ids) AND c."clearanceLevel" < gitsis_entity_clearance(pid, c."entityId");
  UPDATE "Approval" a SET "clearanceLevel" = gitsis_entity_clearance(pid, a."entityId")
    WHERE a."projectId" = pid AND a."entityId" = ANY(ids) AND a."clearanceLevel" < gitsis_entity_clearance(pid, a."entityId");
  UPDATE "AuditLog" a SET "clearanceLevel" = gitsis_entity_clearance(pid, a."entityId")
    WHERE a."projectId" = pid AND a."entityId" = ANY(ids) AND a."entityType" IN ('requirement', 'testcase', 'component')
      AND a."clearanceLevel" < gitsis_entity_clearance(pid, a."entityId");
  UPDATE "ProjectSnapshot" s SET "clearanceLevel" = x.level
    FROM (SELECT GREATEST(
            COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement" WHERE "projectId" = pid), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase" WHERE "projectId" = pid), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "Component" WHERE "projectId" = pid), 1)) AS level) x
    WHERE s."projectId" = pid AND s."clearanceLevel" < x.level;
END
$body$;

-- One recursive update per tree operation. Nested trigger invocations do not
-- re-walk the tree; afterwards only labels referencing the changed subtree are raised.
CREATE OR REPLACE FUNCTION gitsis_propagate_clearance() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE ids text[];
BEGIN
  IF pg_trigger_depth() > 1 OR NEW."clearanceLevel" <= OLD."clearanceLevel" THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME IN ('Requirement', 'Component') THEN
    EXECUTE format($sql$
      WITH RECURSIVE subtree AS (
        SELECT id, "clearanceLevel" AS level, ARRAY[id] AS path FROM %1$I WHERE id = $1
        UNION ALL
        SELECT c.id, GREATEST(c."clearanceLevel", p.level), p.path || c.id
        FROM %1$I c JOIN subtree p ON c."parentId" = p.id
        WHERE c."projectId" = $2 AND NOT c.id = ANY(p.path)
      ), raised AS (
        UPDATE %1$I target SET "clearanceLevel" = s.level FROM subtree s
        WHERE target.id = s.id AND target."clearanceLevel" < s.level
        RETURNING target.id
      ) SELECT array_agg(DISTINCT id) FROM subtree
    $sql$, TG_TABLE_NAME) INTO ids USING NEW.id, NEW."projectId";
  ELSE
    ids := ARRAY[NEW.id];
  END IF;
  PERFORM gitsis_refresh_entity_labels(NEW."projectId", ids);
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_inherit_clearance ON "Requirement";
CREATE TRIGGER gitsis_inherit_clearance BEFORE INSERT OR UPDATE OF "parentId", "clearanceLevel"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_inherit_clearance();
DROP TRIGGER IF EXISTS gitsis_propagate_clearance ON "Requirement";
-- Asama 5: "parentId" de izlenir. Tasima (yalniz parentId guncellenir) BEFORE
-- tetikleyicisinde dugumun seviyesini yukseltir; sutuna ozel AFTER tetikleyici
-- BEFORE tetikleyicisinin yaptigi degisikligi gormez — parentId listede olmasa
-- alt agac dusuk seviyede kalirdi (cocuklar ustun etiketini miras almazdi).
CREATE TRIGGER gitsis_propagate_clearance AFTER UPDATE OF "clearanceLevel", "parentId"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_clearance();
DROP TRIGGER IF EXISTS gitsis_inherit_clearance ON "Component";
CREATE TRIGGER gitsis_inherit_clearance BEFORE INSERT OR UPDATE OF "parentId", "clearanceLevel"
  ON "Component" FOR EACH ROW EXECUTE FUNCTION gitsis_inherit_clearance();
DROP TRIGGER IF EXISTS gitsis_propagate_clearance ON "Component";
-- Asama 5: "parentId" de izlenir. Tasima (yalniz parentId guncellenir) BEFORE
-- tetikleyicisinde dugumun seviyesini yukseltir; sutuna ozel AFTER tetikleyici
-- BEFORE tetikleyicisinin yaptigi degisikligi gormez — parentId listede olmasa
-- alt agac dusuk seviyede kalirdi (cocuklar ustun etiketini miras almazdi).
CREATE TRIGGER gitsis_propagate_clearance AFTER UPDATE OF "clearanceLevel", "parentId"
  ON "Component" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_clearance();
DROP TRIGGER IF EXISTS gitsis_propagate_clearance ON "TestCase";
CREATE TRIGGER gitsis_propagate_clearance AFTER UPDATE OF "clearanceLevel"
  ON "TestCase" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_clearance();

-- Asama 5: tek seferlik onarim (ayri defter anahtari; ldap-abac-v1 korunur).
-- Yukaridaki tetikleyici eksigi yuzunden yalniz parentId guncellenerek tasinan /
-- geri yuklenen alt agaclarda cocuk, ustunden dusuk seviyede kalmis olabilir.
-- Seviye yalniz YUKSELTILIR (asla dusurulmez), sonra bagimli etiketler yenilenir.
DO $subtree$
DECLARE changed integer; pid text;
BEGIN
  IF EXISTS (SELECT 1 FROM "SystemMigration" WHERE key = 'ldap-abac-v2-subtree-labels') THEN RETURN; END IF;
  LOOP
    UPDATE "Requirement" child SET "clearanceLevel" = parent."clearanceLevel"
      FROM "Requirement" parent WHERE child."parentId" = parent.id
      AND child."projectId" = parent."projectId" AND child."clearanceLevel" < parent."clearanceLevel";
    GET DIAGNOSTICS changed = ROW_COUNT;
    EXIT WHEN changed = 0;
  END LOOP;
  LOOP
    UPDATE "Component" child SET "clearanceLevel" = parent."clearanceLevel"
      FROM "Component" parent WHERE child."parentId" = parent.id
      AND child."projectId" = parent."projectId" AND child."clearanceLevel" < parent."clearanceLevel";
    GET DIAGNOSTICS changed = ROW_COUNT;
    EXIT WHEN changed = 0;
  END LOOP;
  FOR pid IN SELECT id FROM "Project" LOOP
    PERFORM gitsis_refresh_project_labels(pid);
  END LOOP;
  INSERT INTO "SystemMigration" (key) VALUES ('ldap-abac-v2-subtree-labels');
END
$subtree$;

-- ===========================================================================
-- Asama 6
-- ===========================================================================

-- REQ-44: proje denetim satiri, AKTORUN degil ilgili VARLIGIN gizlilik
-- etiketini tasir (gereksinim / test / bilesen). Eskiden seviye-5 PM'in
-- seviye-1 kayit uzerindeki islemleri seviye-1 uyelere hic gorunmuyordu.
-- Varlik bulunamazsa (kalici silinmis) gitsis_entity_clearance 5 doner
-- (kapali hata). Proje duzeyi / bag / snapshot satirlari istegin seviyesini
-- korur (icerikleri birden cok varliga dokunabilir).
CREATE OR REPLACE FUNCTION gitsis_label_audit() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE lvl integer;
BEGIN
  IF NEW."entityType" IN ('requirement', 'testcase', 'component') AND NEW."entityId" IS NOT NULL THEN
    SELECT MAX(x.level) INTO lvl FROM (
      SELECT "clearanceLevel" AS level FROM "Requirement" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
      UNION ALL SELECT "clearanceLevel" FROM "TestCase" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
      UNION ALL SELECT "clearanceLevel" FROM "Component" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
    ) x;
    -- Varlik yoksa (kalici silinmis) istegin/cagiranin etiketi korunur.
    IF lvl IS NOT NULL THEN NEW."clearanceLevel" := lvl; END IF;
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_audit ON "AuditLog";
CREATE TRIGGER gitsis_label_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION gitsis_label_audit();

-- Tek seferlik: mevcut varlik satirlari varligin GUNCEL etiketine cekilir
-- (varlik hala varsa). Varligi olmayan satirlar oldugu gibi kalir.
DO $auditlabels$
BEGIN
  IF EXISTS (SELECT 1 FROM "SystemMigration" WHERE key = 'audit-entity-labels-v1') THEN RETURN; END IF;
  UPDATE "AuditLog" a SET "clearanceLevel" = e.level
    FROM (
      SELECT id, "projectId", "clearanceLevel" AS level FROM "Requirement"
      UNION ALL SELECT id, "projectId", "clearanceLevel" FROM "TestCase"
      UNION ALL SELECT id, "projectId", "clearanceLevel" FROM "Component"
    ) e
    WHERE a."entityType" IN ('requirement', 'testcase', 'component')
      AND a."entityId" = e.id AND a."projectId" = e."projectId" AND a."clearanceLevel" <> e.level;
  INSERT INTO "SystemMigration" (key) VALUES ('audit-entity-labels-v1');
END
$auditlabels$;

-- BSL-26: denetim izi APPEND-ONLY. AuditLog satiri guncellenemez (yalniz
-- gizlilik etiketi YUKSELTILEBILIR) ve proje yasarken silinemez (proje
-- silinirken CASCADE ile gider — uygulama oncesinde ArchivedAuditLog'a
-- arsivler). ArchivedAuditLog ve SystemAuditLog hic degistirilemez/silinemez.
-- Bilincli bakim kacisi (DBA): ayni transaction'da
--   SET LOCAL gitsis.audit_maintenance = 'on';
CREATE OR REPLACE FUNCTION gitsis_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_TABLE_NAME = 'AuditLog' THEN
    IF TG_OP = 'UPDATE' THEN
      IF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel')
         AND NEW."clearanceLevel" >= OLD."clearanceLevel" THEN
        RETURN NEW;
      END IF;
    ELSIF TG_OP = 'DELETE' THEN
      IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
    END IF;
  END IF;
  RAISE EXCEPTION 'Denetim kaydi degistirilemez/silinemez (append-only): %.%', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_audit_append_only ON "AuditLog";
CREATE TRIGGER gitsis_audit_append_only BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION gitsis_audit_append_only();
DROP TRIGGER IF EXISTS gitsis_audit_append_only ON "ArchivedAuditLog";
CREATE TRIGGER gitsis_audit_append_only BEFORE UPDATE OR DELETE ON "ArchivedAuditLog"
  FOR EACH ROW EXECUTE FUNCTION gitsis_audit_append_only();
DROP TRIGGER IF EXISTS gitsis_audit_append_only ON "SystemAuditLog";
CREATE TRIGGER gitsis_audit_append_only BEFORE UPDATE OR DELETE ON "SystemAuditLog"
  FOR EACH ROW EXECUTE FUNCTION gitsis_audit_append_only();

-- ===========================================================================
-- Faz 1 (belge zinciri): Document / DocumentNode / ComplianceRecord etiketleri
-- ===========================================================================

-- Belge dugumu: max(belge, oge). heading/text/clause dugumleri belgenin
-- etiketini, requirement/testItem dugumleri ayrica ogenin etiketini tasir.
-- Guncellemede seviye ASLA dusmez (tasima gizliligi dusurmez).
CREATE OR REPLACE FUNCTION gitsis_label_document_node() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
    COALESCE((SELECT "clearanceLevel" FROM "Document" WHERE id = NEW."documentId"), 1),
    COALESCE((SELECT "clearanceLevel" FROM "Requirement" WHERE id = NEW."requirementId"), 1),
    COALESCE((SELECT "clearanceLevel" FROM "TestCase" WHERE id = NEW."testCaseId"), 1));
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_document_node ON "DocumentNode";
CREATE TRIGGER gitsis_label_document_node BEFORE INSERT OR UPDATE OF "documentId", "requirementId", "testCaseId", "clearanceLevel"
  ON "DocumentNode" FOR EACH ROW EXECUTE FUNCTION gitsis_label_document_node();

-- Uyum kaydi: maddenin (gereksinimin) etiketi; asla dusmez.
CREATE OR REPLACE FUNCTION gitsis_label_compliance() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
    COALESCE((SELECT "clearanceLevel" FROM "Requirement" WHERE id = NEW."requirementId"), 5));
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_compliance ON "ComplianceRecord";
CREATE TRIGGER gitsis_label_compliance BEFORE INSERT OR UPDATE OF "requirementId", "clearanceLevel"
  ON "ComplianceRecord" FOR EACH ROW EXECUTE FUNCTION gitsis_label_compliance();

-- Belgenin seviyesi yukselince dugumleri de yukselir.
CREATE OR REPLACE FUNCTION gitsis_propagate_document_clearance() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "DocumentNode" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "documentId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_document_clearance ON "Document";
CREATE TRIGGER gitsis_propagate_document_clearance AFTER UPDATE OF "clearanceLevel"
  ON "Document" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_document_clearance();

-- Gereksinim / test seviyesi yukselince bagli dugum ve uyum kaydi da yukselir
-- (Asama 6 fonksiyonu genisletildi; yalniz etkilenen satirlar yazilir).
CREATE OR REPLACE FUNCTION gitsis_refresh_entity_labels(pid text, ids text[]) RETURNS void LANGUAGE plpgsql AS $body$
BEGIN
  IF ids IS NULL OR cardinality(ids) = 0 THEN RETURN; END IF;
  UPDATE "TraceabilityLink" l SET "clearanceLevel" = x.level
    FROM (SELECT id, GREATEST(gitsis_entity_clearance(pid, "fromId"), gitsis_entity_clearance(pid, "toId")) AS level
            FROM "TraceabilityLink" WHERE "projectId" = pid AND ("fromId" = ANY(ids) OR "toId" = ANY(ids))) x
    WHERE l.id = x.id AND l."clearanceLevel" < x.level;
  UPDATE "Comment" c SET "clearanceLevel" = gitsis_entity_clearance(pid, c."entityId")
    WHERE c."projectId" = pid AND c."entityId" = ANY(ids) AND c."clearanceLevel" < gitsis_entity_clearance(pid, c."entityId");
  UPDATE "Approval" a SET "clearanceLevel" = gitsis_entity_clearance(pid, a."entityId")
    WHERE a."projectId" = pid AND a."entityId" = ANY(ids) AND a."clearanceLevel" < gitsis_entity_clearance(pid, a."entityId");
  UPDATE "AuditLog" a SET "clearanceLevel" = gitsis_entity_clearance(pid, a."entityId")
    WHERE a."projectId" = pid AND a."entityId" = ANY(ids) AND a."entityType" IN ('requirement', 'testcase', 'component')
      AND a."clearanceLevel" < gitsis_entity_clearance(pid, a."entityId");
  UPDATE "DocumentNode" n SET "clearanceLevel" = gitsis_entity_clearance(pid, COALESCE(n."requirementId", n."testCaseId"))
    WHERE n."projectId" = pid AND (n."requirementId" = ANY(ids) OR n."testCaseId" = ANY(ids))
      AND n."clearanceLevel" < gitsis_entity_clearance(pid, COALESCE(n."requirementId", n."testCaseId"));
  UPDATE "ComplianceRecord" r SET "clearanceLevel" = gitsis_entity_clearance(pid, r."requirementId")
    WHERE r."projectId" = pid AND r."requirementId" = ANY(ids)
      AND r."clearanceLevel" < gitsis_entity_clearance(pid, r."requirementId");
  UPDATE "ProjectSnapshot" s SET "clearanceLevel" = x.level
    FROM (SELECT GREATEST(
            COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement" WHERE "projectId" = pid), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase" WHERE "projectId" = pid), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "Component" WHERE "projectId" = pid), 1)) AS level) x
    WHERE s."projectId" = pid AND s."clearanceLevel" < x.level;
END
$body$;

-- Denetim satiri etiketi: belge / dugum / uyum / oneri satirlari ilgili
-- kaydin etiketini tasir (kayit yoksa istegin etiketi korunur).
CREATE OR REPLACE FUNCTION gitsis_label_audit() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE lvl integer;
BEGIN
  IF NEW."entityId" IS NOT NULL THEN
    IF NEW."entityType" IN ('requirement', 'testcase', 'component', 'compliance') THEN
      SELECT MAX(x.level) INTO lvl FROM (
        SELECT "clearanceLevel" AS level FROM "Requirement" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
        UNION ALL SELECT "clearanceLevel" FROM "TestCase" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
        UNION ALL SELECT "clearanceLevel" FROM "Component" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
      ) x;
    ELSIF NEW."entityType" = 'spec-document' THEN
      SELECT "clearanceLevel" INTO lvl FROM "Document" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    ELSIF NEW."entityType" = 'document-node' THEN
      SELECT "clearanceLevel" INTO lvl FROM "DocumentNode" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    ELSIF NEW."entityType" = 'ingestion' THEN
      SELECT "clearanceLevel" INTO lvl FROM "IngestionProposal" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    END IF;
    -- Varlik yoksa (kalici silinmis) istegin/cagiranin etiketi korunur.
    IF lvl IS NOT NULL THEN NEW."clearanceLevel" := lvl; END IF;
  END IF;
  RETURN NEW;
END
$body$;

-- ===========================================================================
-- Faz 2 (gozden gecirme): yorum zinciri / degisiklik onerisi / bulgu / oge /
-- gozden gecirme kaydi etiketleri ve kaydin degistirilemezligi
-- ===========================================================================

-- Ogenin etiketi (entityType'a gore). Bulunamazsa 5 (kapali hata).
CREATE OR REPLACE FUNCTION gitsis_item_clearance(pid text, etype text, eid text)
RETURNS integer LANGUAGE sql VOLATILE AS $body$
  SELECT COALESCE(MAX(level), 5) FROM (
    SELECT "clearanceLevel" AS level FROM "Requirement" WHERE etype = 'requirement' AND "projectId" = pid AND id = eid
    UNION ALL SELECT "clearanceLevel" FROM "TestCase" WHERE etype = 'testcase' AND "projectId" = pid AND id = eid
    UNION ALL SELECT "clearanceLevel" FROM "DocumentNode" WHERE etype = 'documentNode' AND "projectId" = pid AND id = eid
    UNION ALL SELECT 1 FROM "GlossaryTerm" WHERE etype = 'glossary' AND "projectId" = pid AND id = eid
    -- Faz 3: degisiklik talebinin tartisma zinciri talebin etiketini tasir.
    UNION ALL SELECT "clearanceLevel" FROM "ChangeRequest" WHERE etype = 'changeRequest' AND "projectId" = pid AND id = eid
  ) labels
$body$;

-- Ogeye bagli gozden gecirme satiri: etiket ogeninkinden asagi inemez; guncellemede asla dusmez.
CREATE OR REPLACE FUNCTION gitsis_label_item_reference() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", gitsis_item_clearance(NEW."projectId", NEW."entityType", NEW."entityId"));
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "CommentThread";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "CommentThread" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "ChangeProposal";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "ChangeProposal" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "ReviewFinding";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "ReviewFinding" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "ReviewItem";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "ReviewItem" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();

-- Oge(ler)in etiketi yukselince bagli gozden gecirme satirlari da yukselir
-- (yalniz gercekten yukselecek satirlar yazilir).
CREATE OR REPLACE FUNCTION gitsis_refresh_review_labels(pid text, ids text[]) RETURNS void LANGUAGE plpgsql AS $body$
BEGIN
  IF ids IS NULL OR cardinality(ids) = 0 THEN RETURN; END IF;
  UPDATE "CommentThread" x SET "clearanceLevel" = gitsis_item_clearance(pid, x."entityType", x."entityId")
    WHERE x."projectId" = pid AND x."entityId" = ANY(ids)
      AND x."clearanceLevel" < gitsis_item_clearance(pid, x."entityType", x."entityId");
  UPDATE "ChangeProposal" x SET "clearanceLevel" = gitsis_item_clearance(pid, x."entityType", x."entityId")
    WHERE x."projectId" = pid AND x."entityId" = ANY(ids)
      AND x."clearanceLevel" < gitsis_item_clearance(pid, x."entityType", x."entityId");
  UPDATE "ReviewFinding" x SET "clearanceLevel" = gitsis_item_clearance(pid, x."entityType", x."entityId")
    WHERE x."projectId" = pid AND x."entityId" = ANY(ids)
      AND x."clearanceLevel" < gitsis_item_clearance(pid, x."entityType", x."entityId");
  UPDATE "ReviewItem" x SET "clearanceLevel" = gitsis_item_clearance(pid, x."entityType", x."entityId")
    WHERE x."projectId" = pid AND x."entityId" = ANY(ids)
      AND x."clearanceLevel" < gitsis_item_clearance(pid, x."entityType", x."entityId");
  UPDATE "ReviewRecord" r SET "clearanceLevel" = x.level
    FROM (SELECT rr.id, MAX(gitsis_item_clearance(pid, i."entityType", i."entityId")) AS level
            FROM "ReviewRecord" rr JOIN "ReviewItem" i ON i."campaignId" = rr."campaignId"
           WHERE rr."projectId" = pid AND rr."entityIds" && ids GROUP BY rr.id) x
    WHERE r.id = x.id AND r."clearanceLevel" < x.level;
END
$body$;

-- Asama 6 / Faz 1 fonksiyonu genisletildi: Faz 2 tablolari da yenilenir.
CREATE OR REPLACE FUNCTION gitsis_refresh_entity_labels(pid text, ids text[]) RETURNS void LANGUAGE plpgsql AS $body$
DECLARE node_ids text[];
BEGIN
  IF ids IS NULL OR cardinality(ids) = 0 THEN RETURN; END IF;
  UPDATE "TraceabilityLink" l SET "clearanceLevel" = x.level
    FROM (SELECT id, GREATEST(gitsis_entity_clearance(pid, "fromId"), gitsis_entity_clearance(pid, "toId")) AS level
            FROM "TraceabilityLink" WHERE "projectId" = pid AND ("fromId" = ANY(ids) OR "toId" = ANY(ids))) x
    WHERE l.id = x.id AND l."clearanceLevel" < x.level;
  UPDATE "Comment" c SET "clearanceLevel" = gitsis_entity_clearance(pid, c."entityId")
    WHERE c."projectId" = pid AND c."entityId" = ANY(ids) AND c."clearanceLevel" < gitsis_entity_clearance(pid, c."entityId");
  UPDATE "Approval" a SET "clearanceLevel" = gitsis_entity_clearance(pid, a."entityId")
    WHERE a."projectId" = pid AND a."entityId" = ANY(ids) AND a."clearanceLevel" < gitsis_entity_clearance(pid, a."entityId");
  UPDATE "AuditLog" a SET "clearanceLevel" = gitsis_entity_clearance(pid, a."entityId")
    WHERE a."projectId" = pid AND a."entityId" = ANY(ids) AND a."entityType" IN ('requirement', 'testcase', 'component')
      AND a."clearanceLevel" < gitsis_entity_clearance(pid, a."entityId");
  UPDATE "DocumentNode" n SET "clearanceLevel" = gitsis_entity_clearance(pid, COALESCE(n."requirementId", n."testCaseId"))
    WHERE n."projectId" = pid AND (n."requirementId" = ANY(ids) OR n."testCaseId" = ANY(ids))
      AND n."clearanceLevel" < gitsis_entity_clearance(pid, COALESCE(n."requirementId", n."testCaseId"));
  UPDATE "ComplianceRecord" r SET "clearanceLevel" = gitsis_entity_clearance(pid, r."requirementId")
    WHERE r."projectId" = pid AND r."requirementId" = ANY(ids)
      AND r."clearanceLevel" < gitsis_entity_clearance(pid, r."requirementId");
  UPDATE "ProjectSnapshot" s SET "clearanceLevel" = x.level
    FROM (SELECT GREATEST(
            COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement" WHERE "projectId" = pid), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase" WHERE "projectId" = pid), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "Component" WHERE "projectId" = pid), 1)) AS level) x
    WHERE s."projectId" = pid AND s."clearanceLevel" < x.level;
  SELECT array_agg(id) INTO node_ids FROM "DocumentNode"
    WHERE "projectId" = pid AND ("requirementId" = ANY(ids) OR "testCaseId" = ANY(ids));
  PERFORM gitsis_refresh_review_labels(pid, ids || COALESCE(node_ids, ARRAY[]::text[]));
END
$body$;

-- Belge dugumunun etiketi yukselince (belge etiketi yukseldi) dugume bagli
-- gozden gecirme satirlari da yukselir.
CREATE OR REPLACE FUNCTION gitsis_propagate_node_review_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    PERFORM gitsis_refresh_review_labels(NEW."projectId", ARRAY[NEW.id]);
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_node_review_labels ON "DocumentNode";
CREATE TRIGGER gitsis_propagate_node_review_labels AFTER UPDATE OF "clearanceLevel"
  ON "DocumentNode" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_node_review_labels();

-- Gozden gecirme kaydi DEGISTIRILEMEZ: yalniz gizlilik etiketi yukseltilebilir;
-- proje silinirken (CASCADE) gider. Bakim kacisi denetim tablolarindakiyle ayni.
CREATE OR REPLACE FUNCTION gitsis_review_record_immutable() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel')
       AND NEW."clearanceLevel" >= OLD."clearanceLevel" THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'Gozden gecirme kaydi degistirilemez/silinemez: %', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_review_record_immutable ON "ReviewRecord";
CREATE TRIGGER gitsis_review_record_immutable BEFORE UPDATE OR DELETE ON "ReviewRecord"
  FOR EACH ROW EXECUTE FUNCTION gitsis_review_record_immutable();

-- Denetim satiri etiketi: Faz 2 varliklari ilgili kaydin etiketini tasir.
CREATE OR REPLACE FUNCTION gitsis_label_audit() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE lvl integer;
BEGIN
  IF NEW."entityId" IS NOT NULL THEN
    IF NEW."entityType" IN ('requirement', 'testcase', 'component', 'compliance') THEN
      SELECT MAX(x.level) INTO lvl FROM (
        SELECT "clearanceLevel" AS level FROM "Requirement" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
        UNION ALL SELECT "clearanceLevel" FROM "TestCase" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
        UNION ALL SELECT "clearanceLevel" FROM "Component" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId"
      ) x;
    ELSIF NEW."entityType" = 'spec-document' THEN
      SELECT "clearanceLevel" INTO lvl FROM "Document" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    ELSIF NEW."entityType" = 'document-node' THEN
      SELECT "clearanceLevel" INTO lvl FROM "DocumentNode" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    ELSIF NEW."entityType" = 'ingestion' THEN
      SELECT "clearanceLevel" INTO lvl FROM "IngestionProposal" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    ELSIF NEW."entityType" = 'comment-thread' THEN
      SELECT "clearanceLevel" INTO lvl FROM "CommentThread" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    ELSIF NEW."entityType" = 'comment' THEN
      SELECT t."clearanceLevel" INTO lvl FROM "ThreadComment" c JOIN "CommentThread" t ON t.id = c."threadId"
        WHERE c."projectId" = NEW."projectId" AND c.id = NEW."entityId";
    ELSIF NEW."entityType" = 'change-proposal' THEN
      SELECT "clearanceLevel" INTO lvl FROM "ChangeProposal" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    ELSIF NEW."entityType" = 'review-finding' THEN
      SELECT "clearanceLevel" INTO lvl FROM "ReviewFinding" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    ELSIF NEW."entityType" = 'review-campaign' THEN
      SELECT "clearanceLevel" INTO lvl FROM "ReviewCampaign" WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
    END IF;
    -- Varlik yoksa (kalici silinmis) istegin/cagiranin etiketi korunur.
    IF lvl IS NOT NULL THEN NEW."clearanceLevel" := lvl; END IF;
  END IF;
  RETURN NEW;
END
$body$;

-- ===========================================================================
-- 5a (IP-5.2 / IP-5.3 / IP-5.4): oge surumleri, baseline imzalari ve belge
-- baseline'inin gizlilik etiketi.
-- ===========================================================================

-- Oge surumunun ICERIK alanlari (onay durumu, zaman damgasi, kimlikler haric).
CREATE OR REPLACE FUNCTION gitsis_item_version_content(kind text, d jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $body$
  SELECT CASE kind
    WHEN 'requirement' THEN jsonb_build_object(
      'title', d->'title', 'description', d->'description', 'field', d->'field',
      'attributes', COALESCE(d->'attributes', '{}'::jsonb),
      'plannedVerificationMethod', d->'plannedVerificationMethod', 'componentId', d->'componentId',
      'relatedDocuments', COALESCE(d->'relatedDocuments', '[]'::jsonb))
    WHEN 'testcase' THEN jsonb_build_object(
      'title', d->'title', 'description', d->'description', 'field', d->'field',
      'attributes', COALESCE(d->'attributes', '{}'::jsonb),
      'preconditions', d->'preconditions', 'verificationMethod', d->'verificationMethod',
      'steps', COALESCE(d->'steps', '[]'::jsonb))
    ELSE jsonb_build_object('kind', d->'kind', 'heading', d->'heading', 'body', d->'body', 'clauseNo', d->'clauseNo')
  END
$body$;

-- Requirement / TestCase / DocumentNode: olusturmada ve `version` her degistiginde
-- satirin tam kopyasi ItemVersion'a yazilir (ayni transaction). Etiket yukselince
-- o ogenin surum satirlari da yukselir. Kim/not/oneri bilgisi uygulamanin
-- transaction icinde kurdugu `gitsis.version_meta` (JSON, itemId eslesmeli).
CREATE OR REPLACE FUNCTION gitsis_capture_item_version() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE kind text; d jsonb; meta jsonb; raw text;
BEGIN
  kind := CASE TG_TABLE_NAME WHEN 'Requirement' THEN 'requirement' WHEN 'TestCase' THEN 'testcase' ELSE 'documentNode' END;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
      UPDATE "ItemVersion" SET "clearanceLevel" = NEW."clearanceLevel"
        WHERE "itemKind" = kind AND "itemId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    END IF;
    IF NEW.version IS NOT DISTINCT FROM OLD.version THEN RETURN NULL; END IF;
  END IF;
  d := to_jsonb(NEW) - 'updatedAt' - 'deletedAt' - 'deletedBy' - 'deleteReason' - 'status' - 'verificationStatus';
  raw := current_setting('gitsis.version_meta', true);
  IF raw IS NOT NULL AND raw <> '' THEN
    meta := raw::jsonb;
    IF meta->>'itemId' IS DISTINCT FROM NEW.id THEN meta := NULL; END IF;
  END IF;
  INSERT INTO "ItemVersion" (id, "projectId", "itemKind", "itemId", version, data, "contentHash", "changedAt",
                             "changedBy", "changeNote", "changeProposalId", "revertedFromVersion", source, "clearanceLevel",
                             "changeRequestId", cosmetic)
  VALUES (gen_random_uuid()::text, NEW."projectId", kind, NEW.id, NEW.version, d,
          encode(sha256(convert_to(gitsis_item_version_content(kind, d)::text, 'UTF8')), 'hex'), now(),
          COALESCE(meta->>'actor', CASE WHEN TG_OP = 'INSERT' THEN d->>'createdBy' END,
                   NULLIF(current_setting('gitsis.actor', true), '')),
          meta->>'note', meta->>'proposalId', (meta->>'revertedFromVersion')::int,
          COALESCE(meta->>'source', CASE WHEN TG_OP = 'INSERT' THEN 'create' ELSE 'system' END),
          NEW."clearanceLevel", meta->>'changeRequestId', COALESCE((meta->>'cosmetic')::boolean, false))
  ON CONFLICT ("itemKind", "itemId", version) DO NOTHING;
  RETURN NULL;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_capture_item_version ON "Requirement";
CREATE TRIGGER gitsis_capture_item_version AFTER INSERT OR UPDATE OF version, "clearanceLevel"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_capture_item_version();
DROP TRIGGER IF EXISTS gitsis_capture_item_version ON "TestCase";
CREATE TRIGGER gitsis_capture_item_version AFTER INSERT OR UPDATE OF version, "clearanceLevel"
  ON "TestCase" FOR EACH ROW EXECUTE FUNCTION gitsis_capture_item_version();
DROP TRIGGER IF EXISTS gitsis_capture_item_version ON "DocumentNode";
CREATE TRIGGER gitsis_capture_item_version AFTER INSERT OR UPDATE OF version, "clearanceLevel"
  ON "DocumentNode" FOR EACH ROW EXECUTE FUNCTION gitsis_capture_item_version();

-- Surum satiri DEGISTIRILEMEZ: yalniz gizlilik etiketi yukseltilebilir; proje
-- silinirken gider. Bakim kacisi denetim tablolarindakiyle ayni.
CREATE OR REPLACE FUNCTION gitsis_item_version_immutable() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel')
       AND NEW."clearanceLevel" >= OLD."clearanceLevel" THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'Oge surum kaydi degistirilemez/silinemez: %', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_item_version_immutable ON "ItemVersion";
CREATE TRIGGER gitsis_item_version_immutable BEFORE UPDATE OR DELETE ON "ItemVersion"
  FOR EACH ROW EXECUTE FUNCTION gitsis_item_version_immutable();

-- Baseline imzasi DEGISTIRILEMEZ ve silinemez; proje silinirken gider.
CREATE OR REPLACE FUNCTION gitsis_baseline_signature_immutable() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Baseline imzasi degistirilemez/silinemez: %', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_baseline_signature_immutable ON "BaselineSignature";
CREATE TRIGGER gitsis_baseline_signature_immutable BEFORE UPDATE OR DELETE ON "BaselineSignature"
  FOR EACH ROW EXECUTE FUNCTION gitsis_baseline_signature_immutable();

-- Belgenin seviyesi yukselince o belgeyi kapsayan belge baseline'lari da yukselir.
CREATE OR REPLACE FUNCTION gitsis_propagate_document_baseline_clearance() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "ProjectSnapshot" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "documentIds" IS NOT NULL
        AND jsonb_typeof("documentIds"::jsonb) = 'array' AND ("documentIds"::jsonb) ? NEW.id
        AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_document_baseline_clearance ON "Document";
CREATE TRIGGER gitsis_propagate_document_baseline_clearance AFTER UPDATE OF "clearanceLevel"
  ON "Document" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_document_baseline_clearance();

-- Asama 6 / Faz 1 / Faz 2 fonksiyonu genisletildi (5a): proje/modul snapshot'lari
-- eskisi gibi projenin en yuksek etiketine yukselir; BELGE baseline'lari ise
-- yalniz icerdigi ogelerin (guncel) etiketine.
CREATE OR REPLACE FUNCTION gitsis_refresh_entity_labels(pid text, ids text[]) RETURNS void LANGUAGE plpgsql AS $body$
DECLARE node_ids text[];
BEGIN
  IF ids IS NULL OR cardinality(ids) = 0 THEN RETURN; END IF;
  UPDATE "TraceabilityLink" l SET "clearanceLevel" = x.level
    FROM (SELECT id, GREATEST(gitsis_entity_clearance(pid, "fromId"), gitsis_entity_clearance(pid, "toId")) AS level
            FROM "TraceabilityLink" WHERE "projectId" = pid AND ("fromId" = ANY(ids) OR "toId" = ANY(ids))) x
    WHERE l.id = x.id AND l."clearanceLevel" < x.level;
  UPDATE "Comment" c SET "clearanceLevel" = gitsis_entity_clearance(pid, c."entityId")
    WHERE c."projectId" = pid AND c."entityId" = ANY(ids) AND c."clearanceLevel" < gitsis_entity_clearance(pid, c."entityId");
  UPDATE "Approval" a SET "clearanceLevel" = gitsis_entity_clearance(pid, a."entityId")
    WHERE a."projectId" = pid AND a."entityId" = ANY(ids) AND a."clearanceLevel" < gitsis_entity_clearance(pid, a."entityId");
  UPDATE "AuditLog" a SET "clearanceLevel" = gitsis_entity_clearance(pid, a."entityId")
    WHERE a."projectId" = pid AND a."entityId" = ANY(ids) AND a."entityType" IN ('requirement', 'testcase', 'component')
      AND a."clearanceLevel" < gitsis_entity_clearance(pid, a."entityId");
  UPDATE "DocumentNode" n SET "clearanceLevel" = gitsis_entity_clearance(pid, COALESCE(n."requirementId", n."testCaseId"))
    WHERE n."projectId" = pid AND (n."requirementId" = ANY(ids) OR n."testCaseId" = ANY(ids))
      AND n."clearanceLevel" < gitsis_entity_clearance(pid, COALESCE(n."requirementId", n."testCaseId"));
  UPDATE "ComplianceRecord" r SET "clearanceLevel" = gitsis_entity_clearance(pid, r."requirementId")
    WHERE r."projectId" = pid AND r."requirementId" = ANY(ids)
      AND r."clearanceLevel" < gitsis_entity_clearance(pid, r."requirementId");
  UPDATE "ProjectSnapshot" s SET "clearanceLevel" = x.level
    FROM (SELECT GREATEST(
            COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement" WHERE "projectId" = pid), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase" WHERE "projectId" = pid), 1),
            COALESCE((SELECT MAX("clearanceLevel") FROM "Component" WHERE "projectId" = pid), 1)) AS level) x
    WHERE s."projectId" = pid AND s."documentId" IS NULL AND s."clearanceLevel" < x.level;
  UPDATE "ProjectSnapshot" s SET "clearanceLevel" = x.level
    FROM (SELECT si."snapshotId" AS sid, MAX(gitsis_entity_clearance(pid, si."entityId")) AS level
            FROM "SnapshotItem" si JOIN "ProjectSnapshot" ps ON ps.id = si."snapshotId"
           WHERE ps."projectId" = pid AND ps."documentId" IS NOT NULL
             AND si."entityType" IN ('requirement', 'testcase') AND si."entityId" = ANY(ids)
           GROUP BY si."snapshotId") x
    WHERE s.id = x.sid AND s."clearanceLevel" < x.level;
  SELECT array_agg(id) INTO node_ids FROM "DocumentNode"
    WHERE "projectId" = pid AND ("requirementId" = ANY(ids) OR "testCaseId" = ANY(ids));
  PERFORM gitsis_refresh_review_labels(pid, ids || COALESCE(node_ids, ARRAY[]::text[]));
END
$body$;

-- Ileri goc (bir kez): mevcut ogelerin GUNCEL hali surum satiri olarak yazilir
-- (source='backfill'). Eski RequirementHistory satirlari kismi oldugu icin
-- ItemVersion'a kopyalanmaz; surum ucu onlari ayrica `legacyHistory` olarak verir.
DO $iv$
BEGIN
  IF EXISTS (SELECT 1 FROM "SystemMigration" WHERE key = 'item-versions-v1') THEN RETURN; END IF;
  INSERT INTO "ItemVersion" (id, "projectId", "itemKind", "itemId", version, data, "contentHash", "changedAt", source, "clearanceLevel")
    SELECT gen_random_uuid()::text, x."projectId", 'requirement', x.id, x.version, x.d,
           encode(sha256(convert_to(gitsis_item_version_content('requirement', x.d)::text, 'UTF8')), 'hex'),
           x."updatedAt", 'backfill', x."clearanceLevel"
      FROM (SELECT r.*, to_jsonb(r) - 'updatedAt' - 'deletedAt' - 'deletedBy' - 'deleteReason' - 'status' - 'verificationStatus' AS d
              FROM "Requirement" r) x
    ON CONFLICT ("itemKind", "itemId", version) DO NOTHING;
  INSERT INTO "ItemVersion" (id, "projectId", "itemKind", "itemId", version, data, "contentHash", "changedAt", source, "clearanceLevel")
    SELECT gen_random_uuid()::text, x."projectId", 'testcase', x.id, x.version, x.d,
           encode(sha256(convert_to(gitsis_item_version_content('testcase', x.d)::text, 'UTF8')), 'hex'),
           x."updatedAt", 'backfill', x."clearanceLevel"
      FROM (SELECT t.*, to_jsonb(t) - 'updatedAt' - 'deletedAt' - 'deletedBy' - 'deleteReason' - 'status' - 'verificationStatus' AS d
              FROM "TestCase" t) x
    ON CONFLICT ("itemKind", "itemId", version) DO NOTHING;
  INSERT INTO "ItemVersion" (id, "projectId", "itemKind", "itemId", version, data, "contentHash", "changedAt", source, "clearanceLevel")
    SELECT gen_random_uuid()::text, x."projectId", 'documentNode', x.id, x.version, x.d,
           encode(sha256(convert_to(gitsis_item_version_content('documentNode', x.d)::text, 'UTF8')), 'hex'),
           x."updatedAt", 'backfill', x."clearanceLevel"
      FROM (SELECT n.*, to_jsonb(n) - 'updatedAt' AS d FROM "DocumentNode" n) x
    ON CONFLICT ("itemKind", "itemId", version) DO NOTHING;
  INSERT INTO "SystemMigration" (key) VALUES ('item-versions-v1');
END
$iv$;

-- ===========================================================================
-- Faz 3 (IP-3.1 / IP-3.5): supheli nedenleri, degisiklik talebi ve donmus etki
-- analizinin gizlilik etiketleri. Etiket asla dusmez; ogenin etiketi yukselince
-- bagli satirlar da yukselir.
-- ===========================================================================

-- Supheli nedeni: etiket = max(bag, kaynak oge).
CREATE OR REPLACE FUNCTION gitsis_label_suspect_cause() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
    COALESCE((SELECT "clearanceLevel" FROM "TraceabilityLink" WHERE id = NEW."linkId"), 5),
    gitsis_item_clearance(NEW."projectId", NEW."originType", NEW."originId"));
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_suspect_cause ON "SuspectCause";
CREATE TRIGGER gitsis_label_suspect_cause BEFORE INSERT OR UPDATE OF "linkId", "originId", "clearanceLevel"
  ON "SuspectCause" FOR EACH ROW EXECUTE FUNCTION gitsis_label_suspect_cause();

-- Bagin etiketi yukselince nedenleri de yukselir.
CREATE OR REPLACE FUNCTION gitsis_propagate_link_cause_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "SuspectCause" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "linkId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_link_cause_labels ON "TraceabilityLink";
CREATE TRIGGER gitsis_propagate_link_cause_labels AFTER UPDATE OF "clearanceLevel"
  ON "TraceabilityLink" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_link_cause_labels();

-- Talep kapsami (hedef): etiket ogeninkinden asagi inemez (ortak fonksiyon).
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "ChangeRequestTarget";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "ChangeRequestTarget" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();

-- Talebin etiketi = kapsamdaki ogelerin en yuksegi (yalniz yukselir).
CREATE OR REPLACE FUNCTION gitsis_raise_change_request_label() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  UPDATE "ChangeRequest" SET "clearanceLevel" = NEW."clearanceLevel"
    WHERE id = NEW."changeRequestId" AND "clearanceLevel" < NEW."clearanceLevel";
  -- Talebin tartisma zincirleri de talebin etiketine yukselir.
  UPDATE "CommentThread" SET "clearanceLevel" = NEW."clearanceLevel"
    WHERE "projectId" = NEW."projectId" AND "entityType" = 'changeRequest' AND "entityId" = NEW."changeRequestId"
      AND "clearanceLevel" < NEW."clearanceLevel";
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_change_request_label ON "ChangeRequestTarget";
CREATE TRIGGER gitsis_raise_change_request_label AFTER INSERT OR UPDATE OF "clearanceLevel"
  ON "ChangeRequestTarget" FOR EACH ROW EXECUTE FUNCTION gitsis_raise_change_request_label();

-- Talebin etiketi guncellemede asla dusmez.
CREATE OR REPLACE FUNCTION gitsis_change_request_label_floor() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_change_request_label_floor ON "ChangeRequest";
CREATE TRIGGER gitsis_change_request_label_floor BEFORE INSERT OR UPDATE OF "clearanceLevel"
  ON "ChangeRequest" FOR EACH ROW EXECUTE FUNCTION gitsis_change_request_label_floor();

-- Donmus etki analizi: etiket = icerdigi ogelerin en yuksegi (ve talebin etiketi).
CREATE OR REPLACE FUNCTION gitsis_label_change_request_impact() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
    COALESCE((SELECT "clearanceLevel" FROM "ChangeRequest" WHERE id = NEW."changeRequestId"), 1),
    COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement" WHERE "projectId" = NEW."projectId" AND id = ANY(NEW."itemIds")), 1),
    COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase" WHERE "projectId" = NEW."projectId" AND id = ANY(NEW."itemIds")), 1));
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_change_request_impact ON "ChangeRequestImpact";
CREATE TRIGGER gitsis_label_change_request_impact BEFORE INSERT OR UPDATE OF "itemIds", "clearanceLevel"
  ON "ChangeRequestImpact" FOR EACH ROW EXECUTE FUNCTION gitsis_label_change_request_impact();

-- Ogenin etiketi yukselince: talep hedefleri (-> talep), kaynagi o oge olan
-- supheli nedenleri ve o ogeyi iceren donmus etki analizleri yukselir.
CREATE OR REPLACE FUNCTION gitsis_propagate_phase14_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "ChangeRequestTarget" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "SuspectCause" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "originId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "ChangeRequestImpact" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND NEW.id = ANY("itemIds") AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_phase14_labels ON "Requirement";
CREATE TRIGGER gitsis_propagate_phase14_labels AFTER UPDATE OF "clearanceLevel"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_phase14_labels();
DROP TRIGGER IF EXISTS gitsis_propagate_phase14_labels ON "TestCase";
CREATE TRIGGER gitsis_propagate_phase14_labels AFTER UPDATE OF "clearanceLevel"
  ON "TestCase" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_phase14_labels();
DROP TRIGGER IF EXISTS gitsis_propagate_phase14_labels ON "DocumentNode";
CREATE TRIGGER gitsis_propagate_phase14_labels AFTER UPDATE OF "clearanceLevel"
  ON "DocumentNode" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_phase14_labels();

-- ===========================================================================
-- Asama 6 (IP-6.1): zengin metnin ICERIK BICIMI (sozlesme 14 §2.6).
-- Bicimlendirme (b/i/u/strong/em/span/font/mark, style oznitelikleri, sutun
-- genislikleri) atilir; metin, tablo yapisi (satir/hucre/birlestirme), alt/ust
-- simge, baglanti hedefi ve gorsel kalir. JS karsiligi: richText.richContentForm.
-- Test icerik parmak izi (testRuns.contentHashSql) bunu kullanir.
-- ===========================================================================
CREATE OR REPLACE FUNCTION gitsis_rich_content(s text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $body$
  SELECT btrim(regexp_replace(
    replace(replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(COALESCE(s, ''), '\s+style="[^"]*"', '', 'gi'),
          '</?(b|i|u|strong|em|span|font|mark)(\s[^>]*)?>', '', 'gi'),
        '</?colgroup(\s[^>]*)?>|<col(\s[^>]*)?/?>', '', 'gi'),
      '&nbsp;', ' '), chr(160), ' '),
    '\s+', ' ', 'g'))
$body$;

-- ===========================================================================
-- S1: test kosumunun BICIMDEN BAGIMSIZ icerik anahtari (TestRun."contentKey").
-- Yalniz bicim degisikligi (kalin, renk, sutun genisligi, hucre dolgusu) anahtari
-- degistirmez. Metin, tablo duzeni, alt/ust simge, bag hedefi ve gorsel degistirir.
-- gitsis_rich_content'ten farki: oznitelikler yalniz etiketin ICINDE atilir, yazinin
-- kendisinde gecen style="..." metni icerik sayilir. Kayitli contentHash degismez.
-- ===========================================================================
CREATE OR REPLACE FUNCTION gitsis_rich_form(s text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $body$
  -- Tum alani saran tek, ozniteliksiz p/div: duz yazinin bicimlendirilmis hali.
  SELECT CASE
    WHEN x LIKE '<p>%</p>' AND strpos(substr(x, 4), '<p') = 0 AND strpos(x, '<div') = 0
      THEN btrim(substr(x, 4, length(x) - 7))
    WHEN x LIKE '<div>%</div>' AND strpos(substr(x, 6), '<div') = 0 AND strpos(x, '<p') = 0
      THEN btrim(substr(x, 6, length(x) - 11))
    ELSE x END
  FROM (SELECT btrim(regexp_replace(
    replace(replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(COALESCE(s, ''), '\s+(style|data-docx-fill|data-docx-grid)="[^"]*"(?=[^<>]*>)', '', 'gi'),
            '</?(b|i|u|strong|em|span|font|mark)(\s[^>]*)?>', '', 'gi'),
          '</?colgroup(\s[^>]*)?>|<col(\s[^>]*)?/?>', '', 'gi'),
        '\s*/>', '>', 'g'),
      '&nbsp;', ' '), chr(160), ' '),
    '\s+', ' ', 'g')) AS x) q
$body$;

-- Test tanimi alani: isaretli deger zengin metin, isaretsiz deger duz yazidir (tadRich.js).
CREATE OR REPLACE FUNCTION gitsis_tad_content(s text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $body$
  SELECT CASE WHEN s IS NULL THEN NULL
    WHEN starts_with(s, '<!--gitsis-tad:v1-->') THEN gitsis_rich_form(substr(s, 21))
    ELSE gitsis_rich_form(regexp_replace(
      replace(replace(replace(s, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '\r?\n', '<br>', 'g')) END
$body$;

CREATE OR REPLACE FUNCTION gitsis_tad_steps(j jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $body$
  SELECT COALESCE(jsonb_agg(CASE WHEN jsonb_typeof(e.v) = 'object'
      THEN e.v || jsonb_build_object('action', gitsis_tad_content(e.v->>'action'),
                                     'expected', gitsis_tad_content(e.v->>'expected'))
      ELSE e.v END ORDER BY e.n), '[]'::jsonb)
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j) = 'array' THEN j ELSE '[]'::jsonb END) WITH ORDINALITY AS e(v, n)
$body$;

-- Kayitli contentHash formulu (testRuns.contentHashSql ile ayni). d: ham aciklama ya da
-- gitsis_rich_content(aciklama).
CREATE OR REPLACE FUNCTION gitsis_test_hash(title text, d text, pre text, method text, steps jsonb, attrs jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $body$
  SELECT md5(concat_ws(chr(31), title, d, pre, method, steps::text,
    CASE WHEN attrs ?| ARRAY['tad_expected','tad_procedure','tad_refs','tad_groups','tad_steprefs','tad_addressed']
    THEN jsonb_strip_nulls(jsonb_build_object(
      'inputs', attrs->'test_inputs', 'criteria', attrs->'evaluation_criteria', 'constraints', attrs->'assumptions_constraints',
      'expected', attrs->'tad_expected', 'notes', attrs->'tad_procedure', 'refs', attrs->'tad_refs',
      'groups', attrs->'tad_groups', 'stepRefs', attrs->'tad_steprefs', 'ids', attrs->'tad_addressed'))::text END))
$body$;

CREATE OR REPLACE FUNCTION gitsis_test_key(title text, d text, pre text, method text, steps jsonb, attrs jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $body$
  SELECT md5(jsonb_build_array('v3', COALESCE(title, ''), gitsis_rich_form(d), COALESCE(gitsis_tad_content(pre), ''),
    COALESCE(method, ''), gitsis_tad_steps(steps),
    CASE WHEN attrs ?| ARRAY['tad_expected','tad_procedure','tad_refs','tad_groups','tad_steprefs','tad_addressed']
    THEN jsonb_strip_nulls(jsonb_build_object(
      'inputs', NULLIF(gitsis_tad_content(attrs->>'test_inputs'), ''),
      'criteria', NULLIF(gitsis_tad_content(attrs->>'evaluation_criteria'), ''),
      'constraints', NULLIF(gitsis_tad_content(attrs->>'assumptions_constraints'), ''),
      'expected', NULLIF(gitsis_tad_content(attrs->>'tad_expected'), ''),
      'notes', NULLIF(gitsis_tad_content(attrs->>'tad_procedure'), ''),
      'refs', NULLIF(gitsis_tad_content(attrs->>'tad_refs'), ''),
      'groups', NULLIF(attrs->>'tad_groups', ''), 'stepRefs', NULLIF(attrs->>'tad_steprefs', ''),
      'ids', NULLIF(attrs->>'tad_addressed', '')))
    ELSE '{}'::jsonb END)::text)
$body$;

-- Yakalanmis kosumun anahtari, kosulan tanimin kopyasindan. Kopya kayitli ozeti
-- uretmiyorsa (eksik kopya) NULL: kosum yalniz eski ozetle eslesebilir.
CREATE OR REPLACE FUNCTION gitsis_run_key(def jsonb, recorded text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $body$
  SELECT CASE WHEN recorded IN (gitsis_test_hash(def->>'title', gitsis_rich_content(def->>'description'), def->>'preconditions',
        def->>'verificationMethod', def->'steps', COALESCE(def->'tad', '{}'::jsonb)),
      gitsis_test_hash(def->>'title', def->>'description', def->>'preconditions',
        def->>'verificationMethod', def->'steps', COALESCE(def->'tad', '{}'::jsonb)))
    THEN gitsis_test_key(def->>'title', def->>'description', def->>'preconditions',
      def->>'verificationMethod', def->'steps', COALESCE(def->'tad', '{}'::jsonb)) END
$body$;

-- Eski kosumlar: yalniz testin BUGUNKU icerigiyle eslesen kosum anahtar alir. Eslesmeyen
-- kosum bos kalir ve eski sayilmaya devam eder. Yeniden calistirmak zararsizdir.
WITH pending AS (
  SELECT DISTINCT "testCaseId" AS id FROM "TestRun" WHERE "contentKey" IS NULL
), cur AS (
  SELECT t.id, gitsis_test_key(t.title, t.description, t.preconditions, t."verificationMethod", t.steps, t.attributes) AS k,
    gitsis_test_hash(t.title, gitsis_rich_content(t.description), t.preconditions, t."verificationMethod", t.steps, t.attributes) AS h,
    gitsis_test_hash(t.title, t.description, t.preconditions, t."verificationMethod", t.steps, t.attributes) AS lh
  FROM "TestCase" t JOIN pending p ON p.id = t.id
)
UPDATE "TestRun" r SET "contentKey" = cur.k
FROM cur WHERE r."testCaseId" = cur.id AND r."contentKey" IS NULL AND r."contentHash" IN (cur.h, cur.lh);

-- Asama 6 (IP-6.3): kalite sonucu / bulgusu / muafiyeti ogenin etiketini tasir
-- (asagi inemez, guncellemede dusmez); ogenin etiketi yukselince bunlar da yukselir.
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "QualityResult";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "QualityResult" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "QualityFinding";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "QualityFinding" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "QualityWaiver";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "QualityWaiver" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();

CREATE OR REPLACE FUNCTION gitsis_propagate_quality_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "QualityResult" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "QualityFinding" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND ("entityId" = NEW.id OR "data"->>'otherId' = NEW.id)
        AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "QualityWaiver" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_quality_labels ON "Requirement";
CREATE TRIGGER gitsis_propagate_quality_labels AFTER UPDATE OF "clearanceLevel"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_quality_labels();
DROP TRIGGER IF EXISTS gitsis_propagate_quality_labels ON "TestCase";
CREATE TRIGGER gitsis_propagate_quality_labels AFTER UPDATE OF "clearanceLevel"
  ON "TestCase" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_quality_labels();

-- ===========================================================================
-- 5b (IP-5.1): yasam dongusu gecis kaydi (sozlesme 15). Append-only: yalniz
-- clearanceLevel YUKSELTILEBILIR; satirlar projeyle birlikte gider. Ogenin
-- etiketini tasir (asagi inemez) ve oge etiketi yukselince birlikte yukselir.
-- ===========================================================================
CREATE OR REPLACE FUNCTION gitsis_workflow_transition_immutable() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel')
       AND NEW."clearanceLevel" >= OLD."clearanceLevel" THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'Yasam dongusu gecis kaydi degistirilemez/silinemez: %', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_workflow_transition_immutable ON "WorkflowTransition";
CREATE TRIGGER gitsis_workflow_transition_immutable BEFORE UPDATE OR DELETE ON "WorkflowTransition"
  FOR EACH ROW EXECUTE FUNCTION gitsis_workflow_transition_immutable();
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "WorkflowTransition";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "WorkflowTransition" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();

CREATE OR REPLACE FUNCTION gitsis_propagate_workflow_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "WorkflowTransition" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_workflow_labels ON "Requirement";
CREATE TRIGGER gitsis_propagate_workflow_labels AFTER UPDATE OF "clearanceLevel"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_workflow_labels();
DROP TRIGGER IF EXISTS gitsis_propagate_workflow_labels ON "TestCase";
CREATE TRIGGER gitsis_propagate_workflow_labels AFTER UPDATE OF "clearanceLevel"
  ON "TestCase" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_workflow_labels();

-- ===========================================================================
-- Adim 10 (sozlesme 15 ek A, 16): belge yasam dongusu, kosum/kusur/belge
-- etiketleri, ekler ve kusur baglari. Yalniz eklemeler: gitsis_item_clearance
-- mevcut tum etype'lar icin AYNI sonucu verir (ust kume).
-- ===========================================================================
CREATE OR REPLACE FUNCTION gitsis_item_clearance(pid text, etype text, eid text)
RETURNS integer LANGUAGE sql VOLATILE AS $body$
  SELECT COALESCE(MAX(level), 5) FROM (
    SELECT "clearanceLevel" AS level FROM "Requirement" WHERE etype = 'requirement' AND "projectId" = pid AND id = eid
    UNION ALL SELECT "clearanceLevel" FROM "TestCase" WHERE etype = 'testcase' AND "projectId" = pid AND id = eid
    UNION ALL SELECT "clearanceLevel" FROM "DocumentNode" WHERE etype = 'documentNode' AND "projectId" = pid AND id = eid
    UNION ALL SELECT 1 FROM "GlossaryTerm" WHERE etype = 'glossary' AND "projectId" = pid AND id = eid
    UNION ALL SELECT "clearanceLevel" FROM "ChangeRequest" WHERE etype = 'changeRequest' AND "projectId" = pid AND id = eid
    -- Adim 10: belge (yasam dongusu gecis kaydi), kosum (testinin etiketi), kusur.
    UNION ALL SELECT "clearanceLevel" FROM "Document" WHERE etype = 'document' AND "projectId" = pid AND id = eid
    UNION ALL SELECT t."clearanceLevel" FROM "TestRun" r JOIN "TestCase" t ON t.id = r."testCaseId"
      WHERE etype = 'testrun' AND r."projectId" = pid AND r.id = eid
    UNION ALL SELECT "clearanceLevel" FROM "Defect" WHERE etype = 'defect' AND "projectId" = pid AND id = eid
    UNION ALL SELECT "clearanceLevel" FROM "Hazard" WHERE etype = 'hazard' AND "projectId" = pid AND id = eid
  ) labels
$body$;

-- Belge etiketi yukselince belgenin yasam dongusu gecis kayitlari da yukselir.
DROP TRIGGER IF EXISTS gitsis_propagate_workflow_labels ON "Document";
CREATE TRIGGER gitsis_propagate_workflow_labels AFTER UPDATE OF "clearanceLevel"
  ON "Document" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_workflow_labels();

-- Kusur bagi: etiket bagli ogeninkinden asagi inemez; kusurun etiketi baglarinin
-- en yuksegine cikar (kusur, ortaya cikardigi kosumdan daha az gizli olamaz).
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "DefectLink";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "DefectLink" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();
CREATE OR REPLACE FUNCTION gitsis_raise_defect_label() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  UPDATE "Defect" SET "clearanceLevel" = NEW."clearanceLevel"
    WHERE id = NEW."defectId" AND "clearanceLevel" < NEW."clearanceLevel";
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_defect_label ON "DefectLink";
CREATE TRIGGER gitsis_raise_defect_label AFTER INSERT OR UPDATE OF "clearanceLevel"
  ON "DefectLink" FOR EACH ROW EXECUTE FUNCTION gitsis_raise_defect_label();
-- Kusurun etiketi guncellemede asla dusmez.
CREATE OR REPLACE FUNCTION gitsis_defect_label_monotonic() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel");
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_defect_label_monotonic ON "Defect";
CREATE TRIGGER gitsis_defect_label_monotonic BEFORE UPDATE OF "clearanceLevel"
  ON "Defect" FOR EACH ROW EXECUTE FUNCTION gitsis_defect_label_monotonic();
-- Gereksinim / test etiketi yukselince ona dokunan kusur baglari (ve tetikleyiciyle kusurlar) yukselir.
CREATE OR REPLACE FUNCTION gitsis_propagate_defect_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "DefectLink" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND ("entityId" = NEW.id
          OR ("entityType" = 'testrun' AND "entityId" IN (SELECT id FROM "TestRun" WHERE "testCaseId" = NEW.id)));
    UPDATE "Attachment" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND ("entityId" = NEW.id
          OR ("entityType" = 'testrun' AND "entityId" IN (SELECT id FROM "TestRun" WHERE "testCaseId" = NEW.id)));
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_defect_labels ON "Requirement";
CREATE TRIGGER gitsis_propagate_defect_labels AFTER UPDATE OF "clearanceLevel"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_defect_labels();
DROP TRIGGER IF EXISTS gitsis_propagate_defect_labels ON "TestCase";
CREATE TRIGGER gitsis_propagate_defect_labels AFTER UPDATE OF "clearanceLevel"
  ON "TestCase" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_defect_labels();

-- Ek (IP-4.7): etiket = GREATEST(verilen, ogenin etiketi, dosyanin etiketi); dusmez.
CREATE OR REPLACE FUNCTION gitsis_label_attachment() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
    gitsis_item_clearance(NEW."projectId", NEW."entityType", NEW."entityId"),
    COALESCE((SELECT "clearanceLevel" FROM "ProjectDocument" WHERE id = NEW."documentId"), 5));
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_attachment ON "Attachment";
CREATE TRIGGER gitsis_label_attachment BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "documentId", "clearanceLevel"
  ON "Attachment" FOR EACH ROW EXECUTE FUNCTION gitsis_label_attachment();
-- Kosum eki degistirilemez / silinemez: yalniz bir kez "gecersiz" isaretlenebilir ve
-- etiketi yukselebilir; satirlar projeyle birlikte gider. Bakim kacisi gitsis.audit_maintenance.
CREATE OR REPLACE FUNCTION gitsis_attachment_immutable() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF OLD."entityType" <> 'testrun' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - ARRAY['clearanceLevel', 'invalidatedAt', 'invalidatedBy', 'invalidReason'])
         = (to_jsonb(OLD) - ARRAY['clearanceLevel', 'invalidatedAt', 'invalidatedBy', 'invalidReason'])
       AND NEW."clearanceLevel" >= OLD."clearanceLevel"
       AND (OLD."invalidatedAt" IS NULL
            OR (NEW."invalidatedAt" IS NOT DISTINCT FROM OLD."invalidatedAt"
                AND NEW."invalidatedBy" IS NOT DISTINCT FROM OLD."invalidatedBy"
                AND NEW."invalidReason" IS NOT DISTINCT FROM OLD."invalidReason")) THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'Kosum eki degistirilemez/silinemez: %', TG_OP USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_attachment_immutable ON "Attachment";
CREATE TRIGGER gitsis_attachment_immutable BEFORE UPDATE OR DELETE ON "Attachment"
  FOR EACH ROW EXECUTE FUNCTION gitsis_attachment_immutable();

-- ===========================================================================
-- Adim 10 (IP-9.7, sozlesme 17): tehlike / risk modulu. Yalniz eklemeler.
--  * HazardLink: etiket bagli ogeninkinden asagi inemez (gitsis_label_item_reference);
--    tehlikenin etiketi baglarinin en yuksegine cikar.
--  * Hazard: etiket guncellemede asla dusmez (genel monoton fonksiyon).
--  * Gereksinim / test etiketi yukselince ona dokunan tehlike baglari (ve
--    tetikleyiciyle tehlikeler) yukselir.
--  * HazardAssessment / HazardAcceptance: etiket = tehlikenin etiketi (dusmez);
--    append-only (yalniz etiket yukseltme; satirlar projeyle / tehlikeyle gider).
-- ===========================================================================
DROP TRIGGER IF EXISTS gitsis_label_item_reference ON "HazardLink";
CREATE TRIGGER gitsis_label_item_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "HazardLink" FOR EACH ROW EXECUTE FUNCTION gitsis_label_item_reference();

CREATE OR REPLACE FUNCTION gitsis_raise_hazard_label() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  UPDATE "Hazard" SET "clearanceLevel" = NEW."clearanceLevel"
    WHERE id = NEW."hazardId" AND "clearanceLevel" < NEW."clearanceLevel";
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_hazard_label ON "HazardLink";
CREATE TRIGGER gitsis_raise_hazard_label AFTER INSERT OR UPDATE OF "clearanceLevel"
  ON "HazardLink" FOR EACH ROW EXECUTE FUNCTION gitsis_raise_hazard_label();

DROP TRIGGER IF EXISTS gitsis_hazard_label_monotonic ON "Hazard";
CREATE TRIGGER gitsis_hazard_label_monotonic BEFORE UPDATE OF "clearanceLevel"
  ON "Hazard" FOR EACH ROW EXECUTE FUNCTION gitsis_defect_label_monotonic();

CREATE OR REPLACE FUNCTION gitsis_propagate_hazard_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "HazardLink" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel"
        AND "entityType" = CASE TG_TABLE_NAME WHEN 'Requirement' THEN 'requirement' WHEN 'TestCase' THEN 'testcase' END;
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_hazard_labels ON "Requirement";
CREATE TRIGGER gitsis_propagate_hazard_labels AFTER UPDATE OF "clearanceLevel"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_hazard_labels();
DROP TRIGGER IF EXISTS gitsis_propagate_hazard_labels ON "TestCase";
CREATE TRIGGER gitsis_propagate_hazard_labels AFTER UPDATE OF "clearanceLevel"
  ON "TestCase" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_hazard_labels();

CREATE OR REPLACE FUNCTION gitsis_label_hazard_child() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
    COALESCE((SELECT "clearanceLevel" FROM "Hazard" WHERE id = NEW."hazardId"), 5));
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_hazard_child ON "HazardAssessment";
CREATE TRIGGER gitsis_label_hazard_child BEFORE INSERT OR UPDATE OF "hazardId", "clearanceLevel"
  ON "HazardAssessment" FOR EACH ROW EXECUTE FUNCTION gitsis_label_hazard_child();
DROP TRIGGER IF EXISTS gitsis_label_hazard_child ON "HazardAcceptance";
CREATE TRIGGER gitsis_label_hazard_child BEFORE INSERT OR UPDATE OF "hazardId", "clearanceLevel"
  ON "HazardAcceptance" FOR EACH ROW EXECUTE FUNCTION gitsis_label_hazard_child();

CREATE OR REPLACE FUNCTION gitsis_propagate_hazard_child_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "HazardAssessment" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "hazardId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "HazardAcceptance" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "hazardId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "CommentThread" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityType" = 'hazard' AND "entityId" = NEW.id
        AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "Attachment" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityType" = 'hazard' AND "entityId" = NEW.id
        AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_hazard_child_labels ON "Hazard";
CREATE TRIGGER gitsis_propagate_hazard_child_labels AFTER UPDATE OF "clearanceLevel"
  ON "Hazard" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_hazard_child_labels();

CREATE OR REPLACE FUNCTION gitsis_propagate_hazard_evidence_file_label() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "Attachment" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityType" = 'hazard' AND "documentId" = NEW.id
        AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_hazard_evidence_file_label ON "ProjectDocument";
CREATE TRIGGER gitsis_propagate_hazard_evidence_file_label AFTER UPDATE OF "clearanceLevel"
  ON "ProjectDocument" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_hazard_evidence_file_label();

CREATE OR REPLACE FUNCTION gitsis_label_audit_hazard_resources() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE label integer;
BEGIN
  IF NEW.field LIKE 'hazard-thread:%' THEN
    SELECT GREATEST(h."clearanceLevel", t."clearanceLevel") INTO label
      FROM "Hazard" h JOIN "CommentThread" t ON t."projectId" = h."projectId" AND t."entityId" = h.id
      WHERE h."projectId" = NEW."projectId" AND h.id = NEW."entityId" AND t."entityType" = 'hazard'
        AND t.id = substring(NEW.field FROM length('hazard-thread:') + 1);
  ELSIF NEW.field LIKE 'hazard-evidence:%' THEN
    SELECT GREATEST(h."clearanceLevel", a."clearanceLevel", d."clearanceLevel") INTO label
      FROM "Hazard" h JOIN "Attachment" a ON a."projectId" = h."projectId" AND a."entityId" = h.id
      JOIN "ProjectDocument" d ON d."projectId" = a."projectId" AND d.id = a."documentId"
      WHERE h."projectId" = NEW."projectId" AND h.id = NEW."entityId" AND a."entityType" = 'hazard'
        AND a.id = substring(NEW.field FROM length('hazard-evidence:') + 1);
  END IF;
  NEW."clearanceLevel" := COALESCE(label, 5);
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_audit_hazard_resources ON "AuditLog";
CREATE TRIGGER gitsis_label_audit_hazard_resources BEFORE INSERT ON "AuditLog" FOR EACH ROW
  WHEN (NEW."entityType" = 'hazard' AND (NEW.field LIKE 'hazard-thread:%' OR NEW.field LIKE 'hazard-evidence:%'))
  EXECUTE FUNCTION gitsis_label_audit_hazard_resources();

DO $body$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Hazard"'::regclass AND conname = 'hazard_fmea_scores_range') THEN
    ALTER TABLE "Hazard" ADD CONSTRAINT hazard_fmea_scores_range CHECK (
      ("fmeaSeverity" IS NULL OR "fmeaSeverity" BETWEEN 1 AND 10)
      AND ("fmeaOccurrence" IS NULL OR "fmeaOccurrence" BETWEEN 1 AND 10)
      AND ("fmeaDetection" IS NULL OR "fmeaDetection" BETWEEN 1 AND 10));
  END IF;
END
$body$;

-- Degerlendirme ve kabul kaydi degistirilemez / silinemez: yalniz etiket yukselebilir;
-- satirlar projeyle (ya da tehlikesiyle) birlikte gider. Bakim kacisi gitsis.audit_maintenance.
CREATE OR REPLACE FUNCTION gitsis_hazard_record_immutable() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel')
       AND NEW."clearanceLevel" >= OLD."clearanceLevel" THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId")
       OR NOT EXISTS (SELECT 1 FROM "Hazard" WHERE id = OLD."hazardId") THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'Tehlike degerlendirme / kabul kaydi degistirilemez/silinemez: %', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_hazard_record_immutable ON "HazardAssessment";
CREATE TRIGGER gitsis_hazard_record_immutable BEFORE UPDATE OR DELETE ON "HazardAssessment"
  FOR EACH ROW EXECUTE FUNCTION gitsis_hazard_record_immutable();
DROP TRIGGER IF EXISTS gitsis_hazard_record_immutable ON "HazardAcceptance";
CREATE TRIGGER gitsis_hazard_record_immutable BEFORE UPDATE OR DELETE ON "HazardAcceptance"
  FOR EACH ROW EXECUTE FUNCTION gitsis_hazard_record_immutable();

-- ── Sorgu ve kullanım destekleri (adım 12) ──────────────────────────────────
-- ProjectVisit ("son girişinizden beri") yabanci anahtar tasimaz; proje silinince
-- o projenin ziyaret satirlari da gider (icerik yok; idempotent).
CREATE OR REPLACE FUNCTION gitsis_project_visit_cleanup() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  DELETE FROM "ProjectVisit" WHERE "projectId" = OLD.id;
  RETURN OLD;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_project_visit_cleanup ON "Project";
CREATE TRIGGER gitsis_project_visit_cleanup AFTER DELETE ON "Project"
  FOR EACH ROW EXECUTE FUNCTION gitsis_project_visit_cleanup();

-- ===========================================================================
-- Adim 11 (sozlesme 18): dis sistem baglantilari. Yalniz eklemeler, idempotent.
--  * ExternalLink / IntegrationJob / ExternalIdentity ogenin etiketini tasir (asagi
--    inemez); 'link' (izlenebilirlik bagi) icin bagin etiketi, bos entityType (proje
--    duzeyi cekme isi) icin verilen etiket. Oge etiketi yukselince birlikte yukselir.
--  * Project'e Prisma iliskisi yok: proje silinince satirlar burada temizlenir; oge
--    kalici silinince (cop kutusundan purge) o ogenin dis baglari ve kimlikleri gider.
-- ===========================================================================
CREATE OR REPLACE FUNCTION gitsis_label_integration_reference() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" < 1 OR NEW."clearanceLevel" > 5 THEN RAISE EXCEPTION 'clearanceLevel must be in 1..5'; END IF;
  IF NEW."entityType" = 'link' THEN
    NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
      COALESCE((SELECT "clearanceLevel" FROM "TraceabilityLink" WHERE id = NEW."entityId"), 5));
  ELSIF NEW."entityType" <> '' THEN
    NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
      gitsis_item_clearance(NEW."projectId", NEW."entityType", NEW."entityId"));
  END IF;
  IF TG_OP = 'UPDATE' THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", OLD."clearanceLevel"); END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_integration_reference ON "ExternalLink";
CREATE TRIGGER gitsis_label_integration_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "ExternalLink" FOR EACH ROW EXECUTE FUNCTION gitsis_label_integration_reference();
DROP TRIGGER IF EXISTS gitsis_label_integration_reference ON "IntegrationJob";
CREATE TRIGGER gitsis_label_integration_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "IntegrationJob" FOR EACH ROW EXECUTE FUNCTION gitsis_label_integration_reference();
DROP TRIGGER IF EXISTS gitsis_label_integration_reference ON "ExternalIdentity";
CREATE TRIGGER gitsis_label_integration_reference BEFORE INSERT OR UPDATE OF "projectId", "entityType", "entityId", "clearanceLevel"
  ON "ExternalIdentity" FOR EACH ROW EXECUTE FUNCTION gitsis_label_integration_reference();

CREATE OR REPLACE FUNCTION gitsis_propagate_integration_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "ExternalLink" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "IntegrationJob" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "ExternalIdentity" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_propagate_integration_labels ON "Requirement";
CREATE TRIGGER gitsis_propagate_integration_labels AFTER UPDATE OF "clearanceLevel"
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_integration_labels();
DROP TRIGGER IF EXISTS gitsis_propagate_integration_labels ON "Defect";
CREATE TRIGGER gitsis_propagate_integration_labels AFTER UPDATE OF "clearanceLevel"
  ON "Defect" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_integration_labels();
DROP TRIGGER IF EXISTS gitsis_propagate_integration_labels ON "TraceabilityLink";
CREATE TRIGGER gitsis_propagate_integration_labels AFTER UPDATE OF "clearanceLevel"
  ON "TraceabilityLink" FOR EACH ROW EXECUTE FUNCTION gitsis_propagate_integration_labels();

CREATE OR REPLACE FUNCTION gitsis_cleanup_integration_entity() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  DELETE FROM "ExternalLink" WHERE "projectId" = OLD."projectId" AND "entityId" = OLD.id;
  DELETE FROM "IntegrationJob" WHERE "projectId" = OLD."projectId" AND "entityId" = OLD.id AND status IN ('pending', 'running');
  DELETE FROM "ExternalIdentity" WHERE "projectId" = OLD."projectId" AND "entityId" = OLD.id;
  RETURN OLD;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_cleanup_integration_entity ON "Requirement";
CREATE TRIGGER gitsis_cleanup_integration_entity AFTER DELETE
  ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_cleanup_integration_entity();
DROP TRIGGER IF EXISTS gitsis_cleanup_integration_entity ON "Defect";
CREATE TRIGGER gitsis_cleanup_integration_entity AFTER DELETE
  ON "Defect" FOR EACH ROW EXECUTE FUNCTION gitsis_cleanup_integration_entity();
DROP TRIGGER IF EXISTS gitsis_cleanup_integration_entity ON "TraceabilityLink";
CREATE TRIGGER gitsis_cleanup_integration_entity AFTER DELETE
  ON "TraceabilityLink" FOR EACH ROW EXECUTE FUNCTION gitsis_cleanup_integration_entity();

CREATE OR REPLACE FUNCTION gitsis_cleanup_integration_project() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  DELETE FROM "IntegrationBinding" WHERE "projectId" = OLD.id;
  DELETE FROM "ExternalLink" WHERE "projectId" = OLD.id;
  DELETE FROM "IntegrationJob" WHERE "projectId" = OLD.id;
  DELETE FROM "ExternalIdentity" WHERE "projectId" = OLD.id;
  DELETE FROM "DoorsMappingProfile" WHERE "projectId" = OLD.id;
  RETURN OLD;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_cleanup_integration_project ON "Project";
CREATE TRIGGER gitsis_cleanup_integration_project AFTER DELETE
  ON "Project" FOR EACH ROW EXECUTE FUNCTION gitsis_cleanup_integration_project();

-- ===========================================================================
-- Adim 12 guvenlik duzeltmeleri (sorgu dili ve kullanim destekleri). Yalniz eklemeler,
-- idempotent.
--  * gitsis_try_timestamptz: sorgu dilinde `attr.<anahtar> > <tarih>` karsilastirmasi icin
--    guvenli donusturme. Gecersiz metin ('2026-02-30', '2026-01-01 karar verilmedi') hata
--    yerine NULL doner (hicbir karsilastirmayla eslesmez; tek bozuk deger sorguyu 500'e
--    dusurmez). STABLE: metin -> timestamptz donusumu oturumun TimeZone / DateStyle
--    ayarina bagli oldugundan IMMUTABLE olamaz (PostgreSQL'in kendi donusumu de STABLE);
--    sorgu icinde tekrar degerlendirilmemesi icin VOLATILE de degil. PARALLEL SAFE degil
--    (EXCEPTION blogu alt transaction acar; paralel isciler buna izin vermez).
--  * gitsis_project_visit_user_cleanup: ProjectVisit yabanci anahtar tasimaz; kullanici
--    kalici silinince ziyaret satirlari (son giris zamani, gorev sayilari) da gider.
-- ===========================================================================
CREATE OR REPLACE FUNCTION gitsis_try_timestamptz(v text) RETURNS timestamptz
LANGUAGE plpgsql STABLE AS $body$
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;
  RETURN v::timestamptz;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END
$body$;

CREATE OR REPLACE FUNCTION gitsis_project_visit_user_cleanup() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  DELETE FROM "ProjectVisit" WHERE "userId" = OLD.id;
  RETURN OLD;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_project_visit_user_cleanup ON "User";
CREATE TRIGGER gitsis_project_visit_user_cleanup AFTER DELETE ON "User"
  FOR EACH ROW EXECUTE FUNCTION gitsis_project_visit_user_cleanup();

-- ============================================================================
-- Adim 11b (guvenlik incelemesi, dis baglantilar): silme temizleme tetikleyicisi.
-- Kosullar ("entityId" = OLD.id) yeni "entityId" indekslerine uyar (migration
-- adim11b_integration_indexes); proje silinirken (Project satiri artik yok) hemen cikar —
-- proje duzeyindeki gitsis_cleanup_integration_project zaten hepsini projectId ile siler.
-- Idempotent (CREATE OR REPLACE); tetikleyici tanimlari yukarida, degismez.
-- ============================================================================
CREATE OR REPLACE FUNCTION gitsis_cleanup_integration_entity() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN
    RETURN OLD;
  END IF;
  DELETE FROM "ExternalLink" WHERE "entityId" = OLD.id AND "projectId" = OLD."projectId";
  DELETE FROM "IntegrationJob" WHERE "entityId" = OLD.id AND "projectId" = OLD."projectId" AND status IN ('pending', 'running');
  DELETE FROM "ExternalIdentity" WHERE "entityId" = OLD.id AND "projectId" = OLD."projectId";
  RETURN OLD;
END
$body$;

-- ── Denetim paketi (adım 13) ────────────────────────────────────────────────
-- AuditPackage: kod / proje / sira / ureten / olusturma degismez; etiket asla dusmez;
-- 'ready' ya da 'failed' durumundaki paket DEGISTIRILEMEZ (yalniz etiket yukseltilebilir).
-- Satir silinemez; proje silinince (temizlik tetikleyicisi) gider. Bakim kacisi
-- gitsis.audit_maintenance (denetim tablolarindakiyle ayni). Idempotent.
CREATE OR REPLACE FUNCTION gitsis_audit_package_guard() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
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
DROP TRIGGER IF EXISTS gitsis_audit_package_guard ON "AuditPackage";
CREATE TRIGGER gitsis_audit_package_guard BEFORE UPDATE OR DELETE ON "AuditPackage"
  FOR EACH ROW EXECUTE FUNCTION gitsis_audit_package_guard();

-- AuditPackageChunk: yalniz paket 'generating' iken eklenir; asla guncellenmez; yalniz
-- uretim sirasinda (basarisizlik temizligi) ya da paket / proje gitmisse silinir.
CREATE OR REPLACE FUNCTION gitsis_audit_package_chunk_guard() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE st text; pid text;
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT status INTO st FROM "AuditPackage" WHERE id = NEW."packageId";
    IF st IS DISTINCT FROM 'generating' THEN
      RAISE EXCEPTION 'Denetim paketi parcasi yalniz uretim sirasinda eklenir' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Denetim paketi parcasi degistirilemez' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT status, "projectId" INTO st, pid FROM "AuditPackage" WHERE id = OLD."packageId";
  IF NOT FOUND OR st IN ('queued', 'generating') OR NOT EXISTS (SELECT 1 FROM "Project" WHERE id = pid) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Denetim paketi parcasi silinemez' USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_audit_package_chunk_guard ON "AuditPackageChunk";
CREATE TRIGGER gitsis_audit_package_chunk_guard BEFORE INSERT OR UPDATE OR DELETE ON "AuditPackageChunk"
  FOR EACH ROW EXECUTE FUNCTION gitsis_audit_package_chunk_guard();

-- Elle amac degerlendirmesi append-only: yalniz etiket yukselebilir; proje ile gider.
CREATE OR REPLACE FUNCTION gitsis_audit_assessment_immutable() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel')
       AND NEW."clearanceLevel" >= OLD."clearanceLevel" THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'Amac degerlendirme kaydi degistirilemez/silinemez: %', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_audit_assessment_immutable ON "AuditObjectiveAssessment";
CREATE TRIGGER gitsis_audit_assessment_immutable BEFORE UPDATE OR DELETE ON "AuditObjectiveAssessment"
  FOR EACH ROW EXECUTE FUNCTION gitsis_audit_assessment_immutable();

-- Proje silinince denetim paketi tablolari (yabanci anahtar tasimaz) temizlenir.
CREATE OR REPLACE FUNCTION gitsis_audit_package_project_cleanup() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  DELETE FROM "AuditPackage" WHERE "projectId" = OLD.id;
  DELETE FROM "AuditObjectiveAssessment" WHERE "projectId" = OLD.id;
  DELETE FROM "AuditObjective" WHERE "projectId" = OLD.id;
  DELETE FROM "AuditObjectiveCatalog" WHERE "projectId" = OLD.id;
  RETURN OLD;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_audit_package_project_cleanup ON "Project";
CREATE TRIGGER gitsis_audit_package_project_cleanup AFTER DELETE
  ON "Project" FOR EACH ROW EXECUTE FUNCTION gitsis_audit_package_project_cleanup();

-- K1: bag denetim izi, bag silindikten sonra da iki ucun etiketini izler.
-- textId onceki surumlerde de "KOD -> KOD" bicimindedir; bazi yazma
-- yollari ucun kayit kimligini kullanir. Cozulemeyen uc kapali hata alir.
CREATE OR REPLACE FUNCTION gitsis_link_audit_endpoint_level(pid text, ref text)
RETURNS integer LANGUAGE sql STABLE AS $body$
  SELECT COALESCE(MAX(level), 5) FROM (
    SELECT "clearanceLevel" AS level FROM "Requirement" WHERE "projectId" = pid AND (id = ref OR text_id = ref)
    UNION ALL SELECT "clearanceLevel" FROM "TestCase" WHERE "projectId" = pid AND (id = ref OR text_id = ref)
    UNION ALL SELECT 1 FROM "GlossaryTerm" WHERE "projectId" = pid AND (id = ref OR text_id = ref)
  ) labels
$body$;

CREATE OR REPLACE FUNCTION gitsis_link_audit_level(pid text, link_id text, label text)
RETURNS integer LANGUAGE sql STABLE AS $body$
  SELECT COALESCE(
    (SELECT "clearanceLevel" FROM "TraceabilityLink" WHERE "projectId" = pid AND id = link_id),
    GREATEST(gitsis_link_audit_endpoint_level(pid, split_part(label, ' -> ', 1)),
             gitsis_link_audit_endpoint_level(pid, split_part(label, ' -> ', 2)))
  )
$body$;

CREATE OR REPLACE FUNCTION gitsis_label_audit_link() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  NEW."clearanceLevel" := gitsis_link_audit_level(NEW."projectId", NEW."entityId", NEW."textId");
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_audit_link ON "AuditLog";
CREATE TRIGGER gitsis_label_audit_link BEFORE INSERT ON "AuditLog"
  FOR EACH ROW WHEN (NEW."entityType" = 'link') EXECUTE FUNCTION gitsis_label_audit_link();

CREATE OR REPLACE FUNCTION gitsis_raise_link_audit_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_TABLE_NAME = 'TraceabilityLink' THEN
    UPDATE "AuditLog" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityType" = 'link' AND "entityId" = NEW.id
        AND "clearanceLevel" < NEW."clearanceLevel";
  ELSE
    UPDATE "AuditLog" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityType" = 'link' AND "clearanceLevel" < NEW."clearanceLevel"
        AND (split_part("textId", ' -> ', 1) IN (NEW.text_id, NEW.id)
          OR split_part("textId", ' -> ', 2) IN (NEW.text_id, NEW.id));
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_link_audit_labels ON "TraceabilityLink";
CREATE TRIGGER gitsis_raise_link_audit_labels AFTER UPDATE OF "clearanceLevel" ON "TraceabilityLink"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_link_audit_labels();
DROP TRIGGER IF EXISTS gitsis_raise_link_audit_labels ON "Requirement";
CREATE TRIGGER gitsis_raise_link_audit_labels AFTER UPDATE OF "clearanceLevel" ON "Requirement"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_link_audit_labels();
DROP TRIGGER IF EXISTS gitsis_raise_link_audit_labels ON "TestCase";
CREATE TRIGGER gitsis_raise_link_audit_labels AFTER UPDATE OF "clearanceLevel" ON "TestCase"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_link_audit_labels();

DO $auditlinklabels$
BEGIN
  IF EXISTS (SELECT 1 FROM "SystemMigration" WHERE key = 'audit-link-labels-v1') THEN RETURN; END IF;
  WITH labels AS MATERIALIZED (
    SELECT id, gitsis_link_audit_level("projectId", "entityId", "textId") AS level
      FROM "AuditLog" WHERE "entityType" = 'link'
  )
  UPDATE "AuditLog" a SET "clearanceLevel" = l.level FROM labels l
    WHERE a.id = l.id AND a."clearanceLevel" < l.level;
  INSERT INTO "SystemMigration" (key) VALUES ('audit-link-labels-v1');
END
$auditlinklabels$;

-- K2: private bulk-link undo receipts keep a monotonic endpoint label.
-- No payload is copied into public AuditLog list/export data.
CREATE OR REPLACE FUNCTION gitsis_label_link_bulk_batch() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE level integer;
BEGIN
  SELECT COALESCE(MAX(gitsis_entity_clearance(NEW."projectId", eid)), 1)
    INTO level FROM unnest(NEW."endpointIds") AS eid;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", level,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD."clearanceLevel" ELSE 1 END);
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_link_bulk_batch ON "LinkBulkBatch";
CREATE TRIGGER gitsis_label_link_bulk_batch BEFORE INSERT OR UPDATE OF "clearanceLevel", "endpointIds"
  ON "LinkBulkBatch" FOR EACH ROW EXECUTE FUNCTION gitsis_label_link_bulk_batch();

CREATE OR REPLACE FUNCTION gitsis_raise_link_bulk_batch_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  UPDATE "LinkBulkBatch" SET "clearanceLevel" = NEW."clearanceLevel"
    WHERE "projectId" = NEW."projectId" AND "endpointIds" @> ARRAY[NEW.id]::text[]
      AND "clearanceLevel" < NEW."clearanceLevel";
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_link_bulk_batch_labels ON "Requirement";
CREATE TRIGGER gitsis_raise_link_bulk_batch_labels AFTER UPDATE OF "clearanceLevel" ON "Requirement"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_link_bulk_batch_labels();
DROP TRIGGER IF EXISTS gitsis_raise_link_bulk_batch_labels ON "TestCase";
CREATE TRIGGER gitsis_raise_link_bulk_batch_labels AFTER UPDATE OF "clearanceLevel" ON "TestCase"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_link_bulk_batch_labels();

CREATE OR REPLACE FUNCTION gitsis_raise_link_bulk_batch_audit_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  UPDATE "AuditLog" SET "clearanceLevel" = NEW."clearanceLevel"
    WHERE "projectId" = NEW."projectId" AND "entityType" = 'link-batch'
      AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_link_bulk_batch_audit_labels ON "LinkBulkBatch";
CREATE TRIGGER gitsis_raise_link_bulk_batch_audit_labels AFTER UPDATE OF "clearanceLevel" ON "LinkBulkBatch"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_link_bulk_batch_audit_labels();

-- K9: candidate findings carry both frozen and live source labels, and
-- pairwise decision history is private and append-only.
ALTER TABLE "QualityCandidateFinding" DROP CONSTRAINT IF EXISTS gitsis_quality_candidate_shape;
ALTER TABLE "QualityCandidateFinding" ADD CONSTRAINT gitsis_quality_candidate_shape CHECK (
  "scopeKey" = COALESCE("documentId", '')
  AND rule IN ('numeric', 'polarity', 'acronym', 'lowOverlap', 'unaddressedTopic')
  AND "aKind" IN ('requirement', 'documentNode')
  AND ("aKind" = 'requirement') = ("aComponent" IS NOT NULL)
  AND ("aPlacementId" IS NULL) = ("aDocId" IS NULL)
  AND ("aKind" <> 'documentNode' OR ("aPlacementId" IS NOT NULL AND "aPlacementId" = "aId"))
  AND ("bPlacementId" IS NULL) = ("bDocId" IS NULL)
  AND (rule = 'lowOverlap') = ("edgeId" IS NOT NULL)
  AND (rule <> 'lowOverlap' OR ("aKind" = 'requirement' AND "bKind" = 'requirement'))
  AND (
    (rule = 'unaddressedTopic' AND "ownerKey" <> '' AND "coverageHash" IS NOT NULL
      AND "bKind" IS NULL AND "bId" IS NULL AND "bType" IS NULL AND "bVersion" IS NULL
      AND "bComponent" IS NULL AND "bPlacementId" IS NULL AND "bDocId" IS NULL)
    OR (rule <> 'unaddressedTopic' AND "ownerKey" = '' AND "coverageHash" IS NULL
      AND "bKind" IS NOT NULL AND "bKind" IN ('requirement', 'documentNode')
      AND "bId" IS NOT NULL AND "bType" IS NOT NULL AND "bVersion" IS NOT NULL
      AND ("bKind" <> "aKind" OR "bId" <> "aId")
      AND ("bKind" = 'requirement') = ("bComponent" IS NOT NULL)
      AND ("bKind" <> 'documentNode' OR ("bPlacementId" IS NOT NULL AND "bPlacementId" = "bId")))
  )
);
ALTER TABLE "QualityCandidateDecision" DROP CONSTRAINT IF EXISTS gitsis_quality_decision_shape;
ALTER TABLE "QualityCandidateDecision" ADD CONSTRAINT gitsis_quality_decision_shape
  CHECK (action IN ('waive', 'restore') AND length(reason) >= 3);

CREATE OR REPLACE FUNCTION gitsis_quality_candidate_ref_level(pid text, kind text, ref text, rev int)
RETURNS integer LANGUAGE sql STABLE AS $k9$
  SELECT CASE WHEN ref IS NULL THEN 1 ELSE GREATEST(
    COALESCE(CASE kind
      WHEN 'requirement' THEN (SELECT "clearanceLevel" FROM "Requirement" WHERE "projectId" = pid AND id = ref)
      WHEN 'documentNode' THEN (SELECT "clearanceLevel" FROM "DocumentNode" WHERE "projectId" = pid AND id = ref)
    END, 5),
    COALESCE((SELECT "clearanceLevel" FROM "ItemVersion"
      WHERE "projectId" = pid AND "itemKind" = kind AND "itemId" = ref AND version = rev), 5)
  ) END
$k9$;

CREATE OR REPLACE FUNCTION gitsis_label_quality_candidate() RETURNS trigger LANGUAGE plpgsql AS $k9$
BEGIN
  NEW."clearanceLevel" := GREATEST(
    NEW."clearanceLevel", CASE WHEN TG_OP = 'UPDATE' THEN OLD."clearanceLevel" ELSE 1 END,
    gitsis_quality_candidate_ref_level(NEW."projectId", NEW."aKind", NEW."aId", NEW."aVersion"),
    gitsis_quality_candidate_ref_level(NEW."projectId", NEW."bKind", NEW."bId", NEW."bVersion"),
    COALESCE((SELECT MAX("clearanceLevel") FROM "Document" WHERE "projectId" = NEW."projectId"
      AND id IN (NEW."documentId", NEW."aDocId", NEW."bDocId")), 1),
    COALESCE((SELECT MAX("clearanceLevel") FROM "DocumentNode" WHERE "projectId" = NEW."projectId"
      AND id IN (NEW."aPlacementId", NEW."bPlacementId")), 1),
    COALESCE((SELECT "clearanceLevel" FROM "TraceabilityLink"
      WHERE "projectId" = NEW."projectId" AND id = NEW."edgeId"), 1)
  );
  RETURN NEW;
END
$k9$;
DROP TRIGGER IF EXISTS gitsis_label_quality_candidate ON "QualityCandidateFinding";
CREATE TRIGGER gitsis_label_quality_candidate BEFORE INSERT OR UPDATE ON "QualityCandidateFinding"
  FOR EACH ROW EXECUTE FUNCTION gitsis_label_quality_candidate();

CREATE OR REPLACE FUNCTION gitsis_quality_candidate_raise_labels() RETURNS trigger LANGUAGE plpgsql AS $k9$
BEGIN
  IF TG_TABLE_NAME = 'Requirement' THEN
    UPDATE "QualityCandidateFinding" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND (("aKind", "aId") = ('requirement', NEW.id) OR ("bKind", "bId") = ('requirement', NEW.id));
  ELSIF TG_TABLE_NAME = 'DocumentNode' THEN
    UPDATE "QualityCandidateFinding" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND (("aKind", "aId") = ('documentNode', NEW.id) OR ("bKind", "bId") = ('documentNode', NEW.id)
          OR NEW.id IN ("aPlacementId", "bPlacementId"));
  ELSIF TG_TABLE_NAME = 'Document' THEN
    UPDATE "QualityCandidateFinding" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND NEW.id IN ("documentId", "aDocId", "bDocId");
  ELSIF TG_TABLE_NAME = 'TraceabilityLink' THEN
    UPDATE "QualityCandidateFinding" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel" AND "edgeId" = NEW.id;
  ELSIF TG_TABLE_NAME = 'ItemVersion' THEN
    UPDATE "QualityCandidateFinding" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND (("aKind", "aId", "aVersion") = (NEW."itemKind", NEW."itemId", NEW.version)
          OR ("bKind", "bId", "bVersion") = (NEW."itemKind", NEW."itemId", NEW.version));
  END IF;
  RETURN NEW;
END
$k9$;

DROP TRIGGER IF EXISTS gitsis_quality_candidate_raise_labels ON "Requirement";
CREATE TRIGGER gitsis_quality_candidate_raise_labels AFTER UPDATE OF "clearanceLevel" ON "Requirement"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_quality_candidate_raise_labels();
DROP TRIGGER IF EXISTS gitsis_quality_candidate_raise_labels ON "DocumentNode";
CREATE TRIGGER gitsis_quality_candidate_raise_labels AFTER UPDATE OF "clearanceLevel" ON "DocumentNode"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_quality_candidate_raise_labels();
DROP TRIGGER IF EXISTS gitsis_quality_candidate_raise_labels ON "Document";
CREATE TRIGGER gitsis_quality_candidate_raise_labels AFTER UPDATE OF "clearanceLevel" ON "Document"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_quality_candidate_raise_labels();
DROP TRIGGER IF EXISTS gitsis_quality_candidate_raise_labels ON "TraceabilityLink";
CREATE TRIGGER gitsis_quality_candidate_raise_labels AFTER UPDATE OF "clearanceLevel" ON "TraceabilityLink"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_quality_candidate_raise_labels();
DROP TRIGGER IF EXISTS gitsis_quality_candidate_raise_labels ON "ItemVersion";
CREATE TRIGGER gitsis_quality_candidate_raise_labels AFTER UPDATE OF "clearanceLevel" ON "ItemVersion"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_quality_candidate_raise_labels();

CREATE OR REPLACE FUNCTION gitsis_label_quality_candidate_decision() RETURNS trigger LANGUAGE plpgsql AS $k9$
DECLARE current_candidate "QualityCandidateFinding"%ROWTYPE;
BEGIN
  SELECT * INTO current_candidate FROM "QualityCandidateFinding"
    WHERE id = NEW."findingId" AND "projectId" = NEW."projectId" FOR SHARE;
  IF NOT FOUND OR current_candidate."settingsHash" <> NEW."settingsHash"
    OR current_candidate."coverageHash" IS DISTINCT FROM NEW."coverageHash" THEN
    RAISE EXCEPTION 'quality candidate unavailable' USING ERRCODE = 'check_violation';
  END IF;
  NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", current_candidate."clearanceLevel");
  RETURN NEW;
END
$k9$;
DROP TRIGGER IF EXISTS gitsis_label_quality_candidate_decision ON "QualityCandidateDecision";
CREATE TRIGGER gitsis_label_quality_candidate_decision BEFORE INSERT ON "QualityCandidateDecision"
  FOR EACH ROW EXECUTE FUNCTION gitsis_label_quality_candidate_decision();

CREATE OR REPLACE FUNCTION gitsis_quality_candidate_raise_decisions() RETURNS trigger LANGUAGE plpgsql AS $k9$
BEGIN
  UPDATE "QualityCandidateDecision" SET "clearanceLevel" = NEW."clearanceLevel"
    WHERE "projectId" = NEW."projectId" AND "findingId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  RETURN NEW;
END
$k9$;
DROP TRIGGER IF EXISTS gitsis_quality_candidate_raise_decisions ON "QualityCandidateFinding";
CREATE TRIGGER gitsis_quality_candidate_raise_decisions AFTER UPDATE OF "clearanceLevel" ON "QualityCandidateFinding"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_quality_candidate_raise_decisions();

CREATE OR REPLACE FUNCTION gitsis_quality_candidate_decision_immutable() RETURNS trigger LANGUAGE plpgsql AS $k9$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
  ELSIF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel')
    AND NEW."clearanceLevel" >= OLD."clearanceLevel" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'quality candidate decision is append-only' USING ERRCODE = 'insufficient_privilege';
END
$k9$;
DROP TRIGGER IF EXISTS gitsis_quality_candidate_decision_immutable ON "QualityCandidateDecision";
CREATE TRIGGER gitsis_quality_candidate_decision_immutable BEFORE UPDATE OR DELETE ON "QualityCandidateDecision"
  FOR EACH ROW EXECUTE FUNCTION gitsis_quality_candidate_decision_immutable();

-- K6.1: immutable scenario plans, source labels and scenario-private audit events.
CREATE OR REPLACE FUNCTION gitsis_what_if_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'what-if history is immutable';
  END IF;
  IF TG_TABLE_NAME = 'WhatIfEvent' THEN RAISE EXCEPTION 'what-if history is immutable'; END IF;
  IF NEW."clearanceLevel" NOT BETWEEN 1 AND 5 OR NEW."clearanceLevel" < OLD."clearanceLevel" THEN
    RAISE EXCEPTION 'invalid what-if clearance';
  END IF;
  IF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel') THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'WhatIfScenario' THEN
    IF (to_jsonb(NEW) - ARRAY['status','version','planVersion','clearanceLevel','updatedAt']) =
       (to_jsonb(OLD) - ARRAY['status','version','planVersion','clearanceLevel','updatedAt'])
       AND OLD.status = 'draft' AND NEW.version = OLD.version + 1 AND
         ((NEW.status = 'draft' AND NEW."planVersion" = OLD."planVersion" + 1) OR
          (NEW.status = 'discarded' AND NEW."planVersion" = OLD."planVersion")) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'what-if history is immutable';
END
$fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_guard ON "WhatIfScenario";
CREATE TRIGGER gitsis_what_if_guard BEFORE UPDATE OR DELETE ON "WhatIfScenario" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_guard();
DROP TRIGGER IF EXISTS gitsis_what_if_guard ON "WhatIfOperation";
CREATE TRIGGER gitsis_what_if_guard BEFORE UPDATE OR DELETE ON "WhatIfOperation" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_guard();
DROP TRIGGER IF EXISTS gitsis_what_if_guard ON "WhatIfEvent";
CREATE TRIGGER gitsis_what_if_guard BEFORE UPDATE OR DELETE ON "WhatIfEvent" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_guard();

-- K6.1 title drafts support standalone sources only. Re-evaluate placement on every read:
-- relation absence must use the full project, including hidden document nodes.
CREATE OR REPLACE FUNCTION gitsis_what_if_standalone(pid text, kind text, source_id text)
RETURNS boolean LANGUAGE sql STABLE AS $fn$
  SELECT CASE kind
    WHEN 'requirement' THEN EXISTS (SELECT 1 FROM "Requirement" r WHERE r."projectId"=pid AND r.id=source_id AND r."parentId" IS NULL
      AND r."componentId" IS NULL AND r."sourceDocumentId" IS NULL AND NULLIF(r."sourceDocumentName",'') IS NULL AND NULLIF(r."sourceQuote",'') IS NULL
      AND NOT EXISTS (SELECT 1 FROM "DocumentNode" n WHERE n."projectId"=pid AND n."requirementId"=r.id))
    WHEN 'testcase' THEN NOT EXISTS (SELECT 1 FROM "DocumentNode" n WHERE n."projectId"=pid AND n."testCaseId"=source_id)
    ELSE false END
$fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_insert_operation() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE active_plan integer; state text; src_level integer; src_type text;
BEGIN
  SELECT "planVersion", status INTO active_plan, state FROM "WhatIfScenario"
    WHERE id = NEW."scenarioId" AND "projectId" = NEW."projectId" FOR UPDATE;
  IF state IS DISTINCT FROM 'draft' OR NEW."planVersion" <> active_plan + 1 THEN RAISE EXCEPTION 'sealed what-if plan'; END IF;
  IF NEW."entityType" = 'requirement' THEN
    SELECT "clearanceLevel", type INTO src_level, src_type FROM "Requirement" WHERE id = NEW."entityId" AND "projectId" = NEW."projectId" AND "deletedAt" IS NULL FOR SHARE;
  ELSIF NEW."entityType" = 'testcase' THEN
    SELECT "clearanceLevel", type INTO src_level, src_type FROM "TestCase" WHERE id = NEW."entityId" AND "projectId" = NEW."projectId" AND "deletedAt" IS NULL FOR SHARE;
  END IF;
  IF NOT gitsis_what_if_standalone(NEW."projectId",NEW."entityType",NEW."entityId") OR
     src_level IS NULL OR NEW."sourceType" <> src_type OR NEW.kind <> 'edit' OR NEW.field <> 'title' OR NEW."baseVersion" < 1 OR NEW.position < 0 THEN
    RAISE EXCEPTION 'invalid what-if source';
  END IF;
  NEW."clearanceLevel" := src_level;
  UPDATE "WhatIfScenario" SET "clearanceLevel" = src_level WHERE id = NEW."scenarioId" AND "clearanceLevel" < src_level;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_insert_operation ON "WhatIfOperation";
CREATE TRIGGER gitsis_what_if_insert_operation BEFORE INSERT ON "WhatIfOperation" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_insert_operation();

CREATE OR REPLACE FUNCTION gitsis_what_if_raise() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW."clearanceLevel" > OLD."clearanceLevel" THEN
    UPDATE "WhatIfOperation" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "entityType" = TG_ARGV[0] AND "entityId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
    UPDATE "WhatIfScenario" s SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE s."projectId" = NEW."projectId" AND s."clearanceLevel" < NEW."clearanceLevel" AND EXISTS
        (SELECT 1 FROM "WhatIfOperation" o WHERE o."projectId" = s."projectId" AND o."scenarioId" = s.id AND o."entityType" = TG_ARGV[0] AND o."entityId" = NEW.id);
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_raise ON "Requirement";
CREATE TRIGGER gitsis_what_if_raise AFTER UPDATE OF "clearanceLevel" ON "Requirement" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_raise('requirement');
DROP TRIGGER IF EXISTS gitsis_what_if_raise ON "TestCase";
CREATE TRIGGER gitsis_what_if_raise AFTER UPDATE OF "clearanceLevel" ON "TestCase" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_raise('testcase');

-- K6: read access on a frozen revision follows both captured and current source scopes.
-- Every dependency graph edge is only a typed identifier; recursion never retrieves content.
CREATE OR REPLACE FUNCTION gitsis_what_if_facts(pid text, k text, eid text)
RETURNS TABLE(item_type text, lvl integer, edges jsonb) ROWS 1 LANGUAGE sql STABLE AS $fn$
 SELECT r.type, r."clearanceLevel", jsonb_build_array(jsonb_build_array('requirement',r."parentId"),jsonb_build_array('component',r."componentId"),
   jsonb_build_array('file',CASE WHEN r."sourceDocumentId" IS NULL AND COALESCE(NULLIF(r."sourceDocumentName",''),NULLIF(r."sourceQuote",'')) IS NOT NULL THEN '' ELSE r."sourceDocumentId" END),
   jsonb_build_array('documentNode',(SELECT n.id FROM "DocumentNode" n WHERE n."projectId"=pid AND n."requirementId"=r.id)))
 FROM "Requirement" r WHERE k='requirement' AND r."projectId"=pid AND r.id=eid AND r."deletedAt" IS NULL
 UNION ALL SELECT t.type,t."clearanceLevel",jsonb_build_array(jsonb_build_array('documentNode',(SELECT n.id FROM "DocumentNode" n WHERE n."projectId"=pid AND n."testCaseId"=t.id)))
 FROM "TestCase" t WHERE k='testcase' AND t."projectId"=pid AND t.id=eid AND t."deletedAt" IS NULL
 UNION ALL SELECT NULL,n."clearanceLevel",jsonb_build_array(jsonb_build_array('document',n."documentId"),jsonb_build_array('documentNode',n."parentNodeId"),jsonb_build_array('requirement',n."requirementId"),jsonb_build_array('testcase',n."testCaseId"))
 FROM "DocumentNode" n WHERE k='documentNode' AND n."projectId"=pid AND n.id=eid
 UNION ALL SELECT NULL,d."clearanceLevel",jsonb_build_array(jsonb_build_array('document',d."parentDocumentId"),jsonb_build_array('file',d."sourceDocumentId"),jsonb_build_array('component',d."componentId"))
 FROM "Document" d WHERE k='document' AND d."projectId"=pid AND d.id=eid
 UNION ALL SELECT NULL,c."clearanceLevel",jsonb_build_array(jsonb_build_array('component',c."parentId")) FROM "Component" c WHERE k='component' AND c."projectId"=pid AND c.id=eid
 UNION ALL SELECT NULL,f."clearanceLevel",'[]'::jsonb FROM "ProjectDocument" f WHERE k='file' AND f."projectId"=pid AND f.id=eid
 UNION ALL SELECT NULL,1,'[]'::jsonb FROM "GlossaryTerm" g WHERE k='glossary' AND g."projectId"=pid AND g.id=eid AND g."deletedAt" IS NULL
 UNION ALL SELECT NULL,v."clearanceLevel",jsonb_build_array(jsonb_build_array(v."entityType",v."entityId")) FROM "Approval" v WHERE k='approval' AND v."projectId"=pid AND v.id=eid AND v."entityType" IN ('requirement','testcase')
 UNION ALL SELECT NULL,l."clearanceLevel",(SELECT jsonb_agg(jsonb_build_array(
 CASE WHEN EXISTS (SELECT 1 FROM "Requirement" r WHERE r."projectId"=pid AND r.id=endpoint) THEN 'requirement'
 WHEN EXISTS (SELECT 1 FROM "TestCase" t WHERE t."projectId"=pid AND t.id=endpoint) THEN 'testcase' ELSE 'glossary' END,endpoint)) FROM unnest(ARRAY[l."fromId",l."toId"]) endpoint)
 FROM "TraceabilityLink" l WHERE k='link' AND l."projectId"=pid AND l.id=eid
 UNION ALL SELECT NULL,b."clearanceLevel",jsonb_build_array(jsonb_build_array('document',b."documentId")) ||
   COALESCE((SELECT jsonb_agg(jsonb_build_array('document',v)) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(b."documentIds")='array' THEN b."documentIds" ELSE '[]'::jsonb END) v),'[]'::jsonb)
   FROM "ProjectSnapshot" b WHERE k='baseline' AND b."projectId"=pid AND b.id=eid AND b."isBaseline" AND b.scope='document' AND b."documentId" IS NOT NULL
 UNION ALL SELECT NULL,c."clearanceLevel",jsonb_build_array(jsonb_build_array('document',c."documentId")) ||
   COALESCE((SELECT jsonb_agg(jsonb_build_array('documentNode',n)) FROM unnest(c."scopeNodeIds") n),'[]'::jsonb) ||
   COALESCE((SELECT jsonb_agg(jsonb_build_array(v->>'entityType',v->>'entityId')) FROM jsonb_array_elements(c."scopeItems") v),'[]'::jsonb)
   FROM "ReviewCampaign" c WHERE k='campaign' AND c."projectId"=pid AND c.id=eid
 UNION ALL SELECT i.component,i."clearanceLevel",jsonb_build_array(jsonb_build_array('campaign',i."campaignId"),jsonb_build_array(i."entityType",i."entityId"))
   FROM "ReviewItem" i WHERE k='reviewItem' AND i."projectId"=pid AND i.id=eid
 UNION ALL SELECT NULL,f."clearanceLevel",jsonb_build_array(jsonb_build_array('campaign',f."campaignId"),jsonb_build_array('reviewItem',f."itemId"),jsonb_build_array(f."entityType",f."entityId"))
   FROM "ReviewFinding" f WHERE k='finding' AND f."projectId"=pid AND f.id=eid
 UNION ALL SELECT NULL,p."clearanceLevel",jsonb_build_array(jsonb_build_array(p."entityType",p."entityId"),jsonb_build_array('campaign',p."campaignId"),jsonb_build_array('finding',p."findingId"))
   FROM "ChangeProposal" p WHERE k='proposal' AND p."projectId"=pid AND p.id=eid
 UNION ALL SELECT NULL,c."clearanceLevel",jsonb_build_array(jsonb_build_array('requirement',c."requirementId"))
   FROM "ComplianceRecord" c WHERE k='compliance' AND c."projectId"=pid AND c.id=eid
 UNION ALL SELECT NULL,c."clearanceLevel",jsonb_build_array(jsonb_build_array('finding',c."originFindingId"),jsonb_build_array('run',c."originTestRunId"),jsonb_build_array('baseline',c."raisedAgainstBaselineId"),jsonb_build_array('baseline',c."incorporatedInBaselineId")) ||
   COALESCE((SELECT jsonb_agg(jsonb_build_array('file',f)) FROM unnest(c."attachmentIds") f),'[]'::jsonb) ||
   COALESCE((SELECT jsonb_agg(jsonb_build_array('changeTarget',t.id)) FROM "ChangeRequestTarget" t WHERE t."projectId"=pid AND t."changeRequestId"=c.id),'[]'::jsonb)
   FROM "ChangeRequest" c WHERE k='changeRequest' AND c."projectId"=pid AND c.id=eid
 UNION ALL SELECT NULL,t."clearanceLevel",jsonb_build_array(jsonb_build_array('changeRequest',t."changeRequestId"),jsonb_build_array(t."entityType",t."entityId"))
   FROM "ChangeRequestTarget" t WHERE k='changeTarget' AND t."projectId"=pid AND t.id=eid
 UNION ALL SELECT NULL,1,jsonb_build_array(jsonb_build_array('testcase',r."testCaseId"),jsonb_build_array('file',r."evidenceDocumentId"),jsonb_build_array('cycle',r."cycleId")) FROM "TestRun" r WHERE k='run' AND r."projectId"=pid AND r.id=eid
 UNION ALL SELECT NULL,c."clearanceLevel",jsonb_build_array(jsonb_build_array('testPlan',c."planId")) FROM "TestCycle" c WHERE k='cycle' AND c."projectId"=pid AND c.id=eid
 UNION ALL SELECT NULL,p."clearanceLevel",'[]'::jsonb FROM "TestPlan" p WHERE k='testPlan' AND p."projectId"=pid AND p.id=eid
 UNION ALL SELECT NULL,h."clearanceLevel",'[]'::jsonb FROM "Hazard" h WHERE k='hazard' AND h."projectId"=pid AND h.id=eid AND h."deletedAt" IS NULL AND EXISTS(SELECT 1 FROM "Project" p WHERE p.id=pid AND p."hazardsEnabled")
 UNION ALL SELECT NULL,l."clearanceLevel",jsonb_build_array(jsonb_build_array('hazard',l."hazardId"),jsonb_build_array(l."entityType",l."entityId")) FROM "HazardLink" l WHERE k='hazardLink' AND l."projectId"=pid AND l.id=eid
 UNION ALL SELECT CASE WHEN k='snapshotNode' THEN NULL ELSE i.data->>'type' END,
   CASE WHEN (i.data->>'clearanceLevel') ~ '^[1-5]$' AND (k='snapshotNode' OR NULLIF(i.data->>'type','') IS NOT NULL) THEN (i.data->>'clearanceLevel')::int END,
   jsonb_build_array(jsonb_build_array('baseline',b.id),jsonb_build_array(i."entityType",i."entityId"),jsonb_build_array('document',i.data->>'documentId'),
    jsonb_build_array('documentNode',COALESCE(i.data->>'nodeId',i.data->>'parentNodeId')),jsonb_build_array('requirement',i.data->>'parentId'),
    jsonb_build_array('requirement',i.data->>'requirementId'),jsonb_build_array('testcase',i.data->>'testCaseId'),jsonb_build_array('component',i.data->>'componentId'),jsonb_build_array('file',i.data->>'sourceDocumentId'))
   FROM "SnapshotItem" i JOIN "ProjectSnapshot" b ON b.id=i."snapshotId" AND b."projectId"=pid
   WHERE i.id=eid AND ((k='snapshotRequirement' AND i."entityType"='requirement') OR (k='snapshotTest' AND i."entityType"='testcase') OR (k='snapshotNode' AND i."entityType"='documentNode'))
 UNION ALL SELECT eid,1,'[]'::jsonb WHERE k IN ('requirementType','testType') AND EXISTS(SELECT 1 FROM "Project" WHERE id=pid)
   AND (EXISTS(SELECT 1 FROM "ItemType" i WHERE i."projectId"=pid AND i.key=eid AND i.kind=CASE k WHEN 'requirementType' THEN 'requirement' ELSE 'test' END AND i."isActive")
      OR (NOT EXISTS(SELECT 1 FROM "ItemType" i WHERE i."projectId"=pid)
          AND ((k='requirementType' AND eid='Requirement') OR (k='testType' AND eid='Test'))))
$fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_scope(pid text, origin_kind text, origin_id text)
RETURNS TABLE(kind text, id text, item_type text, lvl integer) ROWS 10 LANGUAGE sql STABLE AS $fn$
 WITH RECURSIVE reachable(kind,id) AS (
   SELECT origin_kind,origin_id UNION
   SELECT edge->>0,edge->>1 FROM reachable r CROSS JOIN LATERAL gitsis_what_if_facts(pid,r.kind,r.id) f
     CROSS JOIN LATERAL jsonb_array_elements(f.edges) edge WHERE edge->>1 IS NOT NULL
 ) SELECT r.kind,r.id,f.item_type,f.lvl FROM reachable r LEFT JOIN LATERAL gitsis_what_if_facts(pid,r.kind,r.id) f ON TRUE
$fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_readable(pid text,k text,eid text,reader_level integer,req_types text[],test_types text[])
RETURNS boolean LANGUAGE sql STABLE AS $fn$
 SELECT NOT EXISTS (SELECT 1 FROM gitsis_what_if_scope(pid,k,eid) d WHERE d.lvl IS NULL OR d.lvl>reader_level
   OR (d.kind IN ('requirement','snapshotRequirement','requirementType') AND NOT(d.item_type=ANY(req_types))) OR (d.kind IN ('testcase','snapshotTest','testType') AND NOT(d.item_type=ANY(test_types))))
$fn$;

-- Historical permissions keep the exact component, even when a custom type is remapped later.
CREATE OR REPLACE FUNCTION gitsis_what_if_component(pid text,k text,type_key text) RETURNS text LANGUAGE sql STABLE AS $fn$
 SELECT CASE WHEN k='reviewItem' THEN COALESCE(type_key,'') WHEN k NOT IN ('requirement','testcase','snapshotRequirement','snapshotTest','requirementType','testType') THEN '' ELSE COALESCE(
   (SELECT i."permissionComponent" FROM "ItemType" i WHERE i."projectId"=pid AND i.key=type_key AND i.kind=CASE WHEN k IN ('requirement','snapshotRequirement','requirementType') THEN 'requirement' ELSE 'test' END),
   CASE WHEN NOT EXISTS (SELECT 1 FROM "ItemType" WHERE "projectId"=pid) THEN CASE
     WHEN k IN ('requirement','snapshotRequirement','requirementType') AND type_key='Requirement' THEN 'req-system'
     WHEN k IN ('testcase','snapshotTest','testType') AND type_key='Test' THEN 'test-system'
   END END) END
$fn$;

-- Matching review copies retain the read component recorded by the review campaign.
CREATE OR REPLACE FUNCTION gitsis_what_if_analysis_readable(pid text,k text,eid text,reader_level integer,req_types text[],test_types text[],components text[])
RETURNS boolean LANGUAGE sql STABLE AS $fn$
 SELECT NOT EXISTS (SELECT 1 FROM gitsis_what_if_scope(pid,k,eid) d WHERE d.lvl IS NULL OR d.lvl>reader_level
   OR (d.kind IN ('requirement','snapshotRequirement','requirementType') AND NOT(d.item_type=ANY(req_types))) OR (d.kind IN ('testcase','snapshotTest','testType') AND NOT(d.item_type=ANY(test_types)))
   OR (d.kind='reviewItem' AND d.item_type IS NOT NULL AND NOT(d.item_type=ANY(components))))
$fn$;

-- Validate canonical, sanitized rich text inside SQL before projecting the current field.
-- Old or malformed reference attributes cannot establish access to the referenced object.
CREATE OR REPLACE FUNCTION gitsis_what_if_rich_readable(pid text,html text,reader_level integer,req_types text[],test_types text[]) RETURNS boolean LANGUAGE sql STABLE AS $fn$
 SELECT COALESCE(regexp_replace(html,'data-(item|doc|node|file)-id="[0-9a-f-]{36}"','','gi'),'') !~* 'data-(item|doc|node|file)-id' AND NOT EXISTS (
   SELECT 1 FROM regexp_matches(html,'data-(item|doc|node|file)-id="([0-9a-f-]{36})"','gi') m
   WHERE NOT gitsis_what_if_readable(pid,CASE lower(m[1]) WHEN 'doc' THEN 'document' WHEN 'node' THEN 'documentNode'
      WHEN 'file' THEN 'file' ELSE CASE WHEN EXISTS (SELECT 1 FROM "Requirement" r WHERE r."projectId"=pid AND r.id=lower(m[2])) THEN 'requirement' ELSE 'testcase' END END,lower(m[2]),reader_level,req_types,test_types))
$fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_guard_dependency() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS (SELECT 1 FROM "Project" WHERE id=OLD."projectId") THEN RETURN OLD; END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-'clearanceLevel')=(to_jsonb(OLD)-'clearanceLevel') AND NEW."clearanceLevel">=OLD."clearanceLevel" AND NEW."clearanceLevel" BETWEEN 1 AND 5 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'what-if dependency is immutable';
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_guard_dependency ON "WhatIfDependency";
CREATE TRIGGER gitsis_what_if_guard_dependency BEFORE UPDATE OR DELETE ON "WhatIfDependency" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_guard_dependency();

-- An old standalone operation has just its original direct source as durable evidence.
INSERT INTO "WhatIfDependency" ("projectId","scenarioId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
SELECT o."projectId",o."scenarioId",o."entityType",o."entityId",o."sourceType",o."sourceComponent",max(o."clearanceLevel") FROM "WhatIfOperation" o
WHERE NOT EXISTS (SELECT 1 FROM "WhatIfDependency" d WHERE d."scenarioId"=o."scenarioId" AND d.kind=o."entityType" AND d."entityId"=o."entityId" AND d."sourceType"=o."sourceType" AND d."sourceComponent"=o."sourceComponent")
GROUP BY o."projectId",o."scenarioId",o."entityType",o."entityId",o."sourceType",o."sourceComponent" ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION gitsis_what_if_dependency_insert() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE actual record;
BEGIN
 SELECT * INTO actual FROM gitsis_what_if_facts(NEW."projectId",NEW.kind,NEW."entityId");
 IF NOT FOUND OR NEW."sourceType"<>COALESCE(actual.item_type,'') OR NEW."sourceComponent" IS DISTINCT FROM gitsis_what_if_component(NEW."projectId",NEW.kind,actual.item_type) THEN RAISE EXCEPTION 'invalid what-if dependency'; END IF;
 NEW."clearanceLevel":=greatest(NEW."clearanceLevel",actual.lvl);
 IF NEW."clearanceLevel" NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'invalid what-if clearance'; END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_dependency_insert ON "WhatIfDependency";
CREATE TRIGGER gitsis_what_if_dependency_insert BEFORE INSERT ON "WhatIfDependency" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_dependency_insert();

-- Lock the source and use its latest label when an out-of-band reclassification races capture.
CREATE OR REPLACE FUNCTION gitsis_what_if_lock_ref(pid text,k text,eid text) RETURNS integer LANGUAGE plpgsql AS $fn$
DECLARE table_name text; result integer;
BEGIN
 IF k IN ('requirementType','testType') THEN
   PERFORM 1 FROM "Project" WHERE id=pid FOR UPDATE;
   PERFORM 1 FROM "ItemType" WHERE "projectId"=pid AND key=eid FOR SHARE;
   SELECT lvl INTO result FROM gitsis_what_if_facts(pid,k,eid); RETURN result;
 END IF;
 IF k IN ('snapshotRequirement','snapshotTest','snapshotNode') THEN
   PERFORM 1 FROM "SnapshotItem" i JOIN "ProjectSnapshot" b ON b.id=i."snapshotId" AND b."projectId"=pid WHERE i.id=eid FOR SHARE OF i;
   SELECT lvl INTO result FROM gitsis_what_if_facts(pid,k,eid); RETURN result;
 END IF;
 IF k='run' THEN SELECT 1 INTO result FROM "TestRun" WHERE "projectId"=pid AND id=eid FOR UPDATE; RETURN result; END IF;
 IF k='glossary' THEN SELECT 1 INTO result FROM "GlossaryTerm" WHERE "projectId"=pid AND id=eid AND "deletedAt" IS NULL FOR UPDATE; RETURN result; END IF;
 table_name:=CASE k WHEN 'requirement' THEN 'Requirement' WHEN 'testcase' THEN 'TestCase' WHEN 'documentNode' THEN 'DocumentNode' WHEN 'document' THEN 'Document' WHEN 'component' THEN 'Component' WHEN 'file' THEN 'ProjectDocument' WHEN 'link' THEN 'TraceabilityLink' WHEN 'approval' THEN 'Approval' WHEN 'baseline' THEN 'ProjectSnapshot' WHEN 'campaign' THEN 'ReviewCampaign' WHEN 'reviewItem' THEN 'ReviewItem' WHEN 'finding' THEN 'ReviewFinding' WHEN 'proposal' THEN 'ChangeProposal' WHEN 'compliance' THEN 'ComplianceRecord' WHEN 'changeRequest' THEN 'ChangeRequest' WHEN 'changeTarget' THEN 'ChangeRequestTarget' WHEN 'cycle' THEN 'TestCycle' WHEN 'testPlan' THEN 'TestPlan' WHEN 'hazard' THEN 'Hazard' WHEN 'hazardLink' THEN 'HazardLink' END;
 IF table_name IS NULL THEN RAISE EXCEPTION 'unknown what-if source'; END IF;
 EXECUTE format('SELECT "clearanceLevel" FROM %I WHERE "projectId"=$1 AND id=$2 FOR UPDATE',table_name) INTO result USING pid,eid;
 RETURN result;
END $fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_scope_signature(pid text,k text,eid text) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
 SELECT jsonb_agg(jsonb_build_array(d.kind,d.id,d.item_type,gitsis_what_if_component(pid,d.kind,d.item_type)) ORDER BY d.kind,d.id) FROM gitsis_what_if_scope(pid,k,eid) d
$fn$;
CREATE OR REPLACE FUNCTION gitsis_what_if_pin_to(pid text,sid text,k text,eid text,aid text) RETURNS integer LANGUAGE plpgsql AS $fn$
DECLARE dep record; maximum integer:=1; comp text; before_scope jsonb;
BEGIN
 -- Locks include FK targets of new placements and the model rows supplying historical grants.
 PERFORM 1 FROM "Project" WHERE id=pid FOR UPDATE;
 before_scope:=gitsis_what_if_scope_signature(pid,k,eid);
 FOR dep IN SELECT * FROM gitsis_what_if_scope(pid,k,eid) ORDER BY kind,id LOOP
   IF dep.lvl IS NULL THEN RAISE EXCEPTION 'missing what-if scope'; END IF;
   dep.lvl:=gitsis_what_if_lock_ref(pid,dep.kind,dep.id);
   IF dep.lvl IS NULL THEN RAISE EXCEPTION 'missing what-if scope'; END IF;
   IF dep.kind IN ('requirement','testcase','snapshotRequirement','snapshotTest','requirementType','testType') THEN PERFORM 1 FROM "ItemType" WHERE "projectId"=pid AND key=dep.item_type FOR SHARE; END IF;
   IF NOT EXISTS (SELECT 1 FROM gitsis_what_if_facts(pid,dep.kind,dep.id) f WHERE f.item_type IS NOT DISTINCT FROM dep.item_type) THEN RAISE EXCEPTION 'what-if scope changed' USING ERRCODE='40001'; END IF;
   comp:=gitsis_what_if_component(pid,dep.kind,dep.item_type);
   IF comp IS NULL THEN RAISE EXCEPTION 'unknown what-if component'; END IF;
   maximum:=greatest(maximum,dep.lvl);
   IF aid IS NULL THEN
   INSERT INTO "WhatIfDependency" ("projectId","scenarioId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
     VALUES(pid,sid,dep.kind,dep.id,COALESCE(dep.item_type,''),comp,dep.lvl)
     ON CONFLICT ("scenarioId",kind,"entityId","sourceType","sourceComponent") DO UPDATE SET "clearanceLevel"=EXCLUDED."clearanceLevel" WHERE "WhatIfDependency"."clearanceLevel"<EXCLUDED."clearanceLevel";
   ELSE
   INSERT INTO "WhatIfAnalysisRef" ("projectId","analysisId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
     VALUES(pid,aid,dep.kind,dep.id,COALESCE(dep.item_type,''),comp,dep.lvl)
     ON CONFLICT ("analysisId",kind,"entityId","sourceType","sourceComponent") DO UPDATE SET "clearanceLevel"=EXCLUDED."clearanceLevel" WHERE "WhatIfAnalysisRef"."clearanceLevel"<EXCLUDED."clearanceLevel";
   END IF;
 END LOOP;
 IF before_scope IS DISTINCT FROM gitsis_what_if_scope_signature(pid,k,eid) THEN RAISE EXCEPTION 'what-if scope changed' USING ERRCODE='40001'; END IF;
 IF aid IS NULL THEN UPDATE "WhatIfScenario" SET "clearanceLevel"=maximum WHERE "projectId"=pid AND id=sid AND "clearanceLevel"<maximum;
 ELSE UPDATE "WhatIfAnalysis" SET "clearanceLevel"=maximum WHERE "projectId"=pid AND "scenarioId"=sid AND id=aid AND "clearanceLevel"<maximum; END IF;
 RETURN maximum;
END $fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_pin(pid text,sid text,k text,eid text) RETURNS integer LANGUAGE sql VOLATILE AS $fn$
 SELECT gitsis_what_if_pin_to(pid,sid,k,eid,NULL)
$fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_insert_operation() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE active_plan integer; state text; root_type text; node_kind text; tag text[]; ref_kind text;
BEGIN
 IF NEW."structuralHash" IS NOT NULL THEN RAISE EXCEPTION 'unbound structural fingerprint'; END IF;
 SELECT "planVersion",status INTO active_plan,state FROM "WhatIfScenario" WHERE "projectId"=NEW."projectId" AND id=NEW."scenarioId" FOR UPDATE;
 IF state IS NULL OR state NOT IN ('draft','analysed') OR NEW."planVersion"<>active_plan+1 THEN RAISE EXCEPTION 'sealed what-if plan'; END IF;
 IF NEW.kind NOT IN ('edit','clause_change') OR NEW."baseVersion"<1 OR NEW.position<0 OR NEW."entityType" NOT IN ('requirement','testcase','documentNode') THEN RAISE EXCEPTION 'invalid what-if operation'; END IF;
 IF NEW.position>=100 OR NEW.field IS NULL THEN RAISE EXCEPTION 'invalid what-if position or field'; END IF;
 IF NEW."entityType"='documentNode' THEN
   SELECT kind INTO node_kind FROM "DocumentNode" WHERE "projectId"=NEW."projectId" AND id=NEW."entityId";
   IF node_kind IS NULL OR NOT ((NEW.kind='edit' AND NEW.field='heading' AND node_kind='heading' AND char_length(btrim(NEW."proposedValue")) BETWEEN 1 AND 500)
       OR (NEW.field='body' AND node_kind IN('clause','text') AND (NEW.kind='edit' OR node_kind='clause'))) THEN RAISE EXCEPTION 'invalid what-if document field'; END IF;
 ELSIF NEW.kind<>'edit' OR NOT (NEW.field IN ('title','description') OR
   (NEW."entityType"='requirement' AND NEW.field='plannedVerificationMethod' AND NEW."proposedValue" ~ '^([TDACI](,[TDACI]){0,4})?$') OR
   (NEW."entityType"='testcase' AND ((NEW.field='verificationMethod' AND NEW."proposedValue" IN ('','Test','Analysis','Demonstration','Inspection')) OR (NEW.field='preconditions' AND char_length(NEW."proposedValue")<=10000))) OR
   (NEW.field ~ '^attributes[.][a-zA-Z0-9_]{1,64}$' AND substring(NEW.field FROM 12) NOT IN('__proto__','prototype','constructor')))
 THEN RAISE EXCEPTION 'invalid what-if item field'; END IF;
 IF char_length(NEW."proposedValue")>1000000 OR (NEW.field='title' AND char_length(NEW."proposedValue")>500) THEN RAISE EXCEPTION 'invalid what-if value'; END IF;
 IF NEW.field ~ '^attributes[.]' THEN PERFORM NEW."proposedValue"::jsonb; END IF;
 IF NEW.field IN('body','description') THEN
   IF regexp_replace(NEW."proposedValue",'data-(item|doc|node|file)-id="[0-9a-f-]{36}"','','gi') ~* 'data-(item|doc|node|file)-id' THEN RAISE EXCEPTION 'invalid what-if rich reference'; END IF;
   FOR tag IN SELECT regexp_matches(NEW."proposedValue",'data-(item|doc|node|file)-id="([0-9a-f-]{36})"','gi') LOOP
     ref_kind:=CASE lower(tag[1]) WHEN 'doc' THEN 'document' WHEN 'node' THEN 'documentNode' WHEN 'file' THEN 'file'
       ELSE CASE WHEN EXISTS(SELECT 1 FROM "Requirement" WHERE "projectId"=NEW."projectId" AND id=lower(tag[2])) THEN 'requirement' ELSE 'testcase' END END;
     PERFORM gitsis_what_if_pin(NEW."projectId",NEW."scenarioId",ref_kind,lower(tag[2]));
   END LOOP;
 END IF;
 NEW."clearanceLevel":=gitsis_what_if_pin(NEW."projectId",NEW."scenarioId",NEW."entityType",NEW."entityId");
 SELECT item_type INTO root_type FROM gitsis_what_if_facts(NEW."projectId",NEW."entityType",NEW."entityId");
 NEW."sourceType":=COALESCE(root_type,''); NEW."sourceComponent":=gitsis_what_if_component(NEW."projectId",NEW."entityType",root_type);
 RETURN NEW;
END $fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_dependency_raise() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF NEW."clearanceLevel">OLD."clearanceLevel" THEN
   WITH raised AS (UPDATE "WhatIfDependency" SET "clearanceLevel"=NEW."clearanceLevel" WHERE "projectId"=NEW."projectId" AND kind=TG_ARGV[0] AND "entityId"=NEW.id AND "clearanceLevel"<NEW."clearanceLevel" RETURNING "scenarioId"), raised_operations AS (UPDATE "WhatIfOperation" SET "clearanceLevel"=NEW."clearanceLevel" WHERE "projectId"=NEW."projectId" AND "scenarioId" IN(SELECT "scenarioId" FROM raised) AND "clearanceLevel"<NEW."clearanceLevel")
     UPDATE "WhatIfScenario" s SET "clearanceLevel"=NEW."clearanceLevel" WHERE s."projectId"=NEW."projectId" AND s.id IN(SELECT "scenarioId" FROM raised) AND s."clearanceLevel"<NEW."clearanceLevel";
 END IF;
 RETURN NEW;
END $fn$;
DO $body$ DECLARE names text[][] := ARRAY[['Requirement','requirement'],['TestCase','testcase'],['DocumentNode','documentNode'],['Document','document'],['Component','component'],['ProjectDocument','file'],['TraceabilityLink','link'],['Approval','approval'],['ProjectSnapshot','baseline'],['ReviewCampaign','campaign'],['ReviewItem','reviewItem'],['ReviewFinding','finding'],['ChangeProposal','proposal'],['ComplianceRecord','compliance'],['ChangeRequest','changeRequest'],['ChangeRequestTarget','changeTarget'],['TestCycle','cycle'],['TestPlan','testPlan'],['Hazard','hazard'],['HazardLink','hazardLink']]; spec text[];
BEGIN FOREACH spec SLICE 1 IN ARRAY names LOOP
 EXECUTE format('DROP TRIGGER IF EXISTS gitsis_what_if_dependency_raise ON %I',spec[1]);
 EXECUTE format('CREATE TRIGGER gitsis_what_if_dependency_raise AFTER UPDATE OF "clearanceLevel" ON %I FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_dependency_raise(%L)',spec[1],spec[2]);
END LOOP; END $body$;

-- Frozen analyses have their own disclosure scope. A privileged review does not hide the draft itself.
DROP TRIGGER IF EXISTS gitsis_what_if_guard_analysis ON "WhatIfAnalysis";
CREATE TRIGGER gitsis_what_if_guard_analysis BEFORE UPDATE OR DELETE ON "WhatIfAnalysis" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_guard_dependency();
DROP TRIGGER IF EXISTS gitsis_what_if_guard_analysis_ref ON "WhatIfAnalysisRef";
CREATE TRIGGER gitsis_what_if_guard_analysis_ref BEFORE UPDATE OR DELETE ON "WhatIfAnalysisRef" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_guard_dependency();
DROP TRIGGER IF EXISTS gitsis_what_if_input_analysis_ref ON "WhatIfAnalysisRef";
CREATE TRIGGER gitsis_what_if_input_analysis_ref BEFORE INSERT ON "WhatIfAnalysisRef" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_dependency_insert();
CREATE OR REPLACE FUNCTION gitsis_what_if_raise_analysis() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF NEW."clearanceLevel">OLD."clearanceLevel" THEN
  WITH raised AS (UPDATE "WhatIfAnalysisRef" SET "clearanceLevel"=NEW."clearanceLevel" WHERE "projectId"=NEW."projectId" AND kind=TG_ARGV[0] AND "entityId"=NEW.id AND "clearanceLevel"<NEW."clearanceLevel" RETURNING "analysisId")
   UPDATE "WhatIfAnalysis" a SET "clearanceLevel"=NEW."clearanceLevel" WHERE a."projectId"=NEW."projectId" AND a.id IN(SELECT "analysisId" FROM raised) AND a."clearanceLevel"<NEW."clearanceLevel";
 END IF;
 RETURN NEW;
END $fn$;
DO $body$ DECLARE names text[][] := ARRAY[['Requirement','requirement'],['TestCase','testcase'],['DocumentNode','documentNode'],['Document','document'],['Component','component'],['ProjectDocument','file'],['TraceabilityLink','link'],['Approval','approval'],['ProjectSnapshot','baseline'],['ReviewCampaign','campaign'],['ReviewItem','reviewItem'],['ReviewFinding','finding'],['ChangeProposal','proposal'],['ComplianceRecord','compliance'],['ChangeRequest','changeRequest'],['ChangeRequestTarget','changeTarget'],['TestCycle','cycle'],['TestPlan','testPlan'],['Hazard','hazard'],['HazardLink','hazardLink']]; spec text[];
BEGIN FOREACH spec SLICE 1 IN ARRAY names LOOP
 EXECUTE format('DROP TRIGGER IF EXISTS gitsis_what_if_raise_analysis ON %I',spec[1]);
 EXECUTE format('CREATE TRIGGER gitsis_what_if_raise_analysis AFTER UPDATE OF "clearanceLevel" ON %I FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_raise_analysis(%L)',spec[1],spec[2]);
END LOOP; END $body$;
CREATE OR REPLACE FUNCTION gitsis_what_if_guard_scenario() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='DELETE' THEN IF NOT EXISTS(SELECT 1 FROM "Project" WHERE id=OLD."projectId") THEN RETURN OLD; END IF; RAISE EXCEPTION 'what-if scenario is immutable'; END IF;
 IF NEW."clearanceLevel" NOT BETWEEN 1 AND 5 OR NEW."clearanceLevel"<OLD."clearanceLevel" THEN RAISE EXCEPTION 'invalid what-if clearance'; END IF;
 IF (to_jsonb(NEW)-'clearanceLevel')=(to_jsonb(OLD)-'clearanceLevel') THEN RETURN NEW; END IF;
 IF (to_jsonb(NEW)-ARRAY['status','version','planVersion','clearanceLevel','updatedAt'])=(to_jsonb(OLD)-ARRAY['status','version','planVersion','clearanceLevel','updatedAt'])
 AND OLD.status IN('draft','analysed') AND NEW.version=OLD.version+1 AND ((NEW.status='draft' AND NEW."planVersion"=OLD."planVersion"+1) OR ((NEW.status IN('analysed','discarded') OR (NEW.status='converted' AND EXISTS(SELECT 1 FROM "WhatIfConversion" conv WHERE conv."scenarioId"=NEW.id AND conv."projectId"=NEW."projectId"))) AND NEW."planVersion"=OLD."planVersion")) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'what-if scenario is immutable';
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_guard ON "WhatIfScenario";
CREATE TRIGGER gitsis_what_if_guard BEFORE UPDATE OR DELETE ON "WhatIfScenario" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_guard_scenario();

CREATE OR REPLACE FUNCTION gitsis_what_if_effort_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM "Project" WHERE id=OLD."projectId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'what-if effort revision is immutable';
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_effort_guard ON "WhatIfEffortRevision";
CREATE TRIGGER gitsis_what_if_effort_guard BEFORE UPDATE OR DELETE ON "WhatIfEffortRevision" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_effort_guard();

CREATE OR REPLACE FUNCTION gitsis_what_if_validate_effort() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE expected integer; c jsonb:=NEW.coefficients;
BEGIN
 PERFORM 1 FROM "Project" WHERE id=NEW."projectId" FOR UPDATE;
 SELECT COALESCE(max(version),1)+1 INTO expected FROM "WhatIfEffortRevision" WHERE "projectId"=NEW."projectId";
 IF NEW.version<>expected OR NEW.action<>'WHAT_IF_EFFORT_MODEL_UPDATE' OR char_length(btrim(NEW.reason)) NOT BETWEEN 3 AND 2000 OR jsonb_typeof(c)<>'object'
 OR c-ARRAY['requirementReview','testRerun','documentReview','signedBaselineReview']<>'{}'::jsonb OR NOT c?&ARRAY['requirementReview','testRerun','documentReview','signedBaselineReview']
 OR EXISTS(SELECT 1 FROM jsonb_each(c) j WHERE jsonb_typeof(j.value)<>'number' OR j.value::text !~ '^[0-9]{1,5}$' OR (j.value::text)::numeric>10080)
 THEN RAISE EXCEPTION 'invalid what-if effort revision'; END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_validate_effort ON "WhatIfEffortRevision";
CREATE TRIGGER gitsis_what_if_validate_effort BEFORE INSERT ON "WhatIfEffortRevision" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_validate_effort();

CREATE OR REPLACE FUNCTION gitsis_what_if_validate_analysis() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE owner_row record; next_seq integer;
BEGIN
 SELECT status,"planVersion","clearanceLevel" INTO owner_row FROM "WhatIfScenario" WHERE "projectId"=NEW."projectId" AND id=NEW."scenarioId" FOR UPDATE;
 SELECT COALESCE(max(seq),0)+1 INTO next_seq FROM "WhatIfAnalysis" WHERE "projectId"=NEW."projectId" AND "scenarioId"=NEW."scenarioId";
 IF NOT FOUND OR owner_row.status IS NULL OR owner_row.status NOT IN ('draft','analysed') OR NEW."planVersion"<>owner_row."planVersion" OR NEW.seq<>next_seq
 OR NEW.hash !~ '^[0-9a-f]{64}$' OR jsonb_typeof(NEW.data) IS DISTINCT FROM 'object' OR (NEW.data->>'planVersion') IS DISTINCT FROM NEW."planVersion"::text
 OR NOT EXISTS (SELECT 1 FROM "WhatIfOperation" WHERE "projectId"=NEW."projectId" AND "scenarioId"=NEW."scenarioId" AND "planVersion"=NEW."planVersion")
 THEN RAISE EXCEPTION 'invalid what-if analysis'; END IF;
 NEW."clearanceLevel":=greatest(NEW."clearanceLevel",owner_row."clearanceLevel"); RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_validate_analysis ON "WhatIfAnalysis";
CREATE TRIGGER gitsis_what_if_validate_analysis BEFORE INSERT ON "WhatIfAnalysis" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_validate_analysis();

-- A published impact follows the historical and current sources copied to it.
-- Its project-facing reader set is independent of the private scenario owner.
CREATE OR REPLACE FUNCTION gitsis_what_if_grants(pid text,kind text,components text[]) RETURNS text[] LANGUAGE sql STABLE AS $fn$
 SELECT ARRAY(SELECT i.key FROM "ItemType" i WHERE i."projectId"=pid AND i.kind=$2 AND i."permissionComponent"=ANY($3)
 UNION ALL SELECT key FROM (VALUES ('requirement','Requirement','req-system'),
 ('test','Test','test-system')) builtin(k,key,component)
 WHERE k=$2 AND component=ANY($3) AND NOT EXISTS(SELECT 1 FROM "ItemType" i WHERE i."projectId"=pid))
$fn$;
-- Exact application-owned audit envelopes, distinct from ordinary user-entered titles.
-- Only the fixed native envelope changed in the Turkish display-message release.
-- Keep user/provenance text inside the envelope byte-exact for corroboration.
CREATE OR REPLACE FUNCTION gitsis_revision_envelope(msg text,prefix text,suffix text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $f$
 SELECT CASE WHEN length(msg)>=length(prefix)+length(suffix) AND starts_with(msg,prefix)
   AND right(msg,length(suffix))=suffix THEN substr(msg,length(prefix)+1,length(msg)-length(prefix)-length(suffix)) END
$f$;
CREATE OR REPLACE FUNCTION gitsis_revision_split_detail(msg text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $f$
 SELECT coalesce(gitsis_revision_envelope(msg,'Musteri maddesi (yeni revizyon): ',' maddesinden bolundu)'),
                 gitsis_revision_envelope(msg,'Müşteri maddesi (yeni revizyon): ',' maddesinden bölündü)'))
$f$;
CREATE OR REPLACE FUNCTION gitsis_revision_cr_title(msg text,code text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $f$
 SELECT coalesce(gitsis_revision_envelope(msg,'Degisiklik talebi olusturuldu: '||code||' "','" (otomatik taslak).'),
                 gitsis_revision_envelope(msg,'Değişiklik talebi oluşturuldu: '||code||' "','" (otomatik taslak).'))
$f$;
CREATE OR REPLACE FUNCTION gitsis_revision_commit_filename(msg text,code text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $f$
 SELECT coalesce(gitsis_revision_envelope(msg,'Madde cikarma kesinlestirildi: "','" -> '||code||'.'),
                 gitsis_revision_envelope(msg,'Madde çıkarma kesinleştirildi: "','" -> '||code||'.'))
$f$;
CREATE OR REPLACE FUNCTION gitsis_revision_split(act text,kind text,field_name text,old_val text,new_val text,msg text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $f$
 SELECT COALESCE(act='CREATE' AND kind='requirement' AND field_name IS NULL AND old_val IS NULL AND new_val IS NULL
  AND strpos(gitsis_revision_split_detail(msg),'). (')>0,false)
$f$;
CREATE OR REPLACE FUNCTION gitsis_revision_split_message(msg text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
 SELECT 'Belge revizyonunda gereksinim oluşturuldu.'::text
$f$;
CREATE OR REPLACE FUNCTION gitsis_revision_cr_receipt(act text,kind text,code text,val text,msg text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $f$
 SELECT COALESCE(act='CHANGE_REQUEST_CREATE' AND kind='change-request' AND code IS NOT NULL
   AND starts_with(gitsis_revision_cr_title(msg,code),'Müşteri revizyonu: ') AND starts_with(val,'{"title":"Müşteri revizyonu: ')
   AND strpos(val,'","origin":"customer","targets":[')>0,false)
$f$;

CREATE OR REPLACE FUNCTION gitsis_revision_publication_allowed(pid text, subject text, lvl integer, types text[],components text[],
 ingest boolean, local_password_pending boolean) RETURNS boolean LANGUAGE plpgsql STABLE AS $f$
BEGIN
 IF NOT COALESCE(ingest,false) OR local_password_pending THEN RETURN false; END IF;
 RETURN EXISTS(SELECT FROM "IngestionProposal" p WHERE p."projectId"=pid AND p.id=subject AND p."previousDocumentId" IS NOT NULL
   AND gitsis_ingestion_revision_visible(p,lvl,types,components));
END $f$;

CREATE OR REPLACE VIEW "WhatIfPublicationReader" AS
 SELECT p.id AS "publicationId",u.id AS "userId",lbl.level
 FROM "WhatIfPublication" p JOIN "User" u ON true
 LEFT JOIN "ProjectMember" m ON m."projectId"=p."projectId" AND m."userId"=u.id
 JOIN "SystemRole" role ON role.key=COALESCE(m."roleKey",u."roleKey")
 -- Evaluate every request ceiling independently of the legacy user level.
 CROSS JOIN generate_series(1,5) AS lbl(level)
 CROSS JOIN LATERAL (SELECT ARRAY(SELECT jsonb_array_elements_text(COALESCE(role.permissions->'read'->'components','[]'::jsonb))) AS components) c
 CROSS JOIN LATERAL (SELECT gitsis_what_if_grants(p."projectId",'requirement',c.components) AS reqs,gitsis_what_if_grants(p."projectId",'test',c.components) AS tests) g
 WHERE u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin' AND role.key<>'admin' AND role."isActive" AND role.permissions->'read'->>'enabled'='true'
 AND (m.id IS NOT NULL OR u."roleKey"='yonetici')
 AND EXISTS(SELECT 1 FROM "WhatIfPublicationRef" r WHERE r."publicationId"=p.id)
 AND NOT EXISTS(WITH RECURSIVE inherited(id) AS (
   SELECT p.id UNION SELECT b."publicationId" FROM inherited prior JOIN "WhatIfPublicationRef" d ON d."publicationId"=prior.id
     JOIN "WhatIfPublishedArtifact" b ON b."projectId"=p."projectId" AND
       ((d.kind='changeRequest' AND b."changeRequestId"=d."entityId") OR (d.kind='changeTarget' AND b."targetId"=d."entityId") OR (d.kind='proposal' AND b."proposalId"=d."entityId"))
 ) SELECT 1 FROM inherited i JOIN "WhatIfPublicationRef" d ON d."publicationId"=i.id WHERE (d."projectId"<>p."projectId" OR d."clearanceLevel">lbl.level
  OR NOT CASE WHEN d.kind IN ('revisionSplitAudit','revisionChangeRequest','revisionMetricReport') THEN true
    WHEN d.kind='ingestionRevision' THEN gitsis_revision_publication_allowed(p."projectId",d."entityId",lbl.level,g.reqs,c.components,
      role.permissions->'ingest_document'->>'enabled'='true',u."authProvider"='local' AND u."mustChangePassword")
    ELSE gitsis_what_if_analysis_readable(p."projectId",d.kind,d."entityId",lbl.level,g.reqs,g.tests,c.components) END
  OR (d.kind IN ('requirement','testcase','snapshotRequirement','snapshotTest','requirementType','testType') AND NOT(d."sourceComponent"=ANY(c.components)))
  OR (d.kind IN ('requirement','snapshotRequirement','requirementType') AND NOT(d."sourceType"=ANY(g.reqs)))
  OR (d.kind IN ('testcase','snapshotTest','testType') AND NOT(d."sourceType"=ANY(g.tests)))
  OR (d.kind='reviewItem' AND d."sourceComponent"<>'' AND NOT(d."sourceComponent"=ANY(c.components)))
  OR (d.kind IN ('hazard','hazardLink') AND role.key<>'pm' AND cardinality(g.reqs)=0)
  OR (d.kind='compliance' AND NOT('req-user'=ANY(c.components)))));
CREATE OR REPLACE FUNCTION gitsis_what_if_publication_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM "Project" WHERE id=OLD."projectId") THEN RETURN OLD; END IF;
 IF TG_TABLE_NAME='WhatIfPublicationRef' AND TG_OP='UPDATE' THEN
   IF (to_jsonb(NEW)-'clearanceLevel')=(to_jsonb(OLD)-'clearanceLevel')
     AND NEW."clearanceLevel">=OLD."clearanceLevel" AND NEW."clearanceLevel" BETWEEN 1 AND 5 THEN RETURN NEW; END IF;
 END IF;
 IF TG_TABLE_NAME='WhatIfPublishedArtifact' AND TG_OP='DELETE' AND pg_trigger_depth()>1 THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'published what-if evidence is immutable';
END $fn$;
DO $body$ DECLARE t text;
BEGIN FOREACH t IN ARRAY ARRAY['WhatIfPublication','WhatIfPublicationRef','WhatIfPublishedArtifact','WhatIfConversion'] LOOP
 EXECUTE format('DROP TRIGGER IF EXISTS gitsis_what_if_publication_guard ON %I',t);
 EXECUTE format('CREATE TRIGGER gitsis_what_if_publication_guard BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_publication_guard()',t);
END LOOP; END $body$;
CREATE OR REPLACE FUNCTION gitsis_what_if_publish_raise() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF NEW."clearanceLevel">OLD."clearanceLevel" THEN
  UPDATE "WhatIfPublicationRef" SET "clearanceLevel"=NEW."clearanceLevel" WHERE "projectId"=NEW."projectId" AND kind=TG_ARGV[0] AND "entityId"=NEW.id AND "clearanceLevel"<NEW."clearanceLevel";
 END IF;
 RETURN NEW;
END $fn$;
DO $body$ DECLARE names text[][] := ARRAY[['Requirement','requirement'],['TestCase','testcase'],['DocumentNode','documentNode'],['Document','document'],['Component','component'],['ProjectDocument','file'],['TraceabilityLink','link'],['Approval','approval'],['ProjectSnapshot','baseline'],['ReviewCampaign','campaign'],['ReviewItem','reviewItem'],['ReviewFinding','finding'],['ChangeProposal','proposal'],['ComplianceRecord','compliance'],['ChangeRequest','changeRequest'],['ChangeRequestTarget','changeTarget'],['TestCycle','cycle'],['TestPlan','testPlan'],['Hazard','hazard'],['HazardLink','hazardLink']]; spec text[];
BEGIN FOREACH spec SLICE 1 IN ARRAY names LOOP
 EXECUTE format('DROP TRIGGER IF EXISTS gitsis_what_if_publish_raise ON %I',spec[1]);
 EXECUTE format('CREATE TRIGGER gitsis_what_if_publish_raise AFTER UPDATE OF "clearanceLevel" ON %I FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_publish_raise(%L)',spec[1],spec[2]);
END LOOP; END $body$;
CREATE OR REPLACE FUNCTION gitsis_what_if_artifact_check() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE pid text; col text; value text; tbl text;
BEGIN
 FOR col,tbl IN VALUES ('changeRequestId','ChangeRequest'),('targetId','ChangeRequestTarget'),('eventId','ChangeRequestEvent'),('impactId','ChangeRequestImpact'),
   ('proposalId','ChangeProposal'),('auditId','AuditLog'),('notificationId','Notification'),('mailId','OutboundMail') LOOP
   IF to_jsonb(NEW)->>col IS NOT NULL THEN
     IF value IS NOT NULL THEN RAISE EXCEPTION 'ambiguous what-if publication'; END IF;
     value:=to_jsonb(NEW)->>col;
     IF tbl<>'OutboundMail' THEN EXECUTE format('SELECT "projectId" FROM %I WHERE id=$1',tbl) INTO pid USING value;
       IF pid IS DISTINCT FROM NEW."projectId" THEN RAISE EXCEPTION 'foreign what-if publication'; END IF;
     END IF;
   END IF;
 END LOOP;
 IF value IS NULL THEN RAISE EXCEPTION 'missing what-if publication artifact'; END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_artifact_check ON "WhatIfPublishedArtifact";
CREATE TRIGGER gitsis_what_if_artifact_check BEFORE INSERT ON "WhatIfPublishedArtifact" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_artifact_check();

CREATE OR REPLACE FUNCTION gitsis_what_if_bound_output() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE pub text; binding_column text; cr text; proposal text; previous_pub text; capture jsonb;
BEGIN
 CASE TG_TABLE_NAME
 WHEN 'AuditLog' THEN
   IF NEW."entityType" IN('change-request','changeRequest') THEN cr:=NEW."entityId";
   ELSIF NEW."entityType" IN('change-proposal','changeProposal') THEN proposal:=NEW."entityId"; ELSE RETURN NEW; END IF;
   binding_column:='auditId';
 WHEN 'Notification' THEN cr:=NEW.target->>'changeRequestId';proposal:=NEW.target->>'proposalId';binding_column:='notificationId';
 WHEN 'ChangeRequestTarget' THEN cr:=NEW."changeRequestId";binding_column:='targetId';
 WHEN 'ChangeRequestEvent' THEN cr:=NEW."changeRequestId";binding_column:='eventId';
 WHEN 'ChangeRequestImpact' THEN cr:=NEW."changeRequestId";binding_column:='impactId';
 ELSE RETURN NEW; END CASE;
 SELECT "publicationId" INTO pub FROM "WhatIfPublishedArtifact" WHERE "projectId"=NEW."projectId" AND
  ((cr IS NOT NULL AND "changeRequestId"=cr) OR (proposal IS NOT NULL AND "proposalId"=proposal)) ORDER BY ("proposalId" IS NOT NULL) DESC LIMIT 1;
 IF pub IS NULL THEN RETURN NEW; END IF;
 capture:=NULLIF(current_setting('gitsis.what_if_impact_scope',true),'')::jsonb;
 IF cr IS NOT NULL AND capture->>'cr'=cr AND capture->>'parent'=pub AND binding_column IN ('impactId','eventId','auditId') THEN
   SELECT id INTO pub FROM "WhatIfPublication" WHERE "projectId"=NEW."projectId" AND id=capture->>'publication';
   IF pub IS NULL THEN RAISE EXCEPTION 'missing what-if impact disclosure scope'; END IF;
 END IF;
 EXECUTE format('SELECT "publicationId" FROM "WhatIfPublishedArtifact" WHERE %I=$1',binding_column) INTO previous_pub USING NEW.id;
 IF previous_pub IS NOT NULL THEN
   IF previous_pub<>pub AND NOT(TG_OP='UPDATE' AND (to_jsonb(NEW)-'clearanceLevel')=(to_jsonb(OLD)-'clearanceLevel')) THEN
     RAISE EXCEPTION 'ambiguous what-if publication';
   END IF;
   RETURN NEW;
 END IF;
 EXECUTE format('INSERT INTO "WhatIfPublishedArtifact"(id,"projectId","publicationId",%I) VALUES(gen_random_uuid()::text,$1,$2,$3)',binding_column) USING NEW."projectId",pub,NEW.id;
 RETURN NEW;
END $fn$;
DO $body$ DECLARE t text;
BEGIN FOREACH t IN ARRAY ARRAY['AuditLog','Notification','ChangeRequestTarget','ChangeRequestEvent','ChangeRequestImpact'] LOOP
 EXECUTE format('DROP TRIGGER IF EXISTS gitsis_what_if_bound_output ON %I',t);
 EXECUTE format('CREATE TRIGGER gitsis_what_if_bound_output AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_bound_output()',t);
END LOOP; END $body$;

CREATE OR REPLACE FUNCTION gitsis_what_if_proposal_link_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF NEW.position<0 OR NOT EXISTS(SELECT 1 FROM "ChangeRequestTarget" t JOIN "ChangeProposal" p ON p."projectId"=t."projectId" AND p."entityType"=t."entityType" AND p."entityId"=t."entityId"
 WHERE t.id=NEW."targetId" AND p.id=NEW."proposalId") THEN RAISE EXCEPTION 'invalid what-if proposal link'; END IF; RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_proposal_link_guard ON "WhatIfTargetProposal";
CREATE TRIGGER gitsis_what_if_proposal_link_guard BEFORE INSERT OR UPDATE ON "WhatIfTargetProposal" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_proposal_link_guard();

CREATE OR REPLACE FUNCTION gitsis_what_if_operation_provenance() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 WITH candidates(kind,id) AS (
  SELECT NEW."entityType",NEW."entityId" UNION
  SELECT CASE lower(m[1]) WHEN 'doc' THEN 'document' WHEN 'node' THEN 'documentNode' WHEN 'file' THEN 'file'
   ELSE CASE WHEN EXISTS(SELECT 1 FROM "Requirement" r WHERE r."projectId"=NEW."projectId" AND r.id=lower(m[2])) THEN 'requirement' ELSE 'testcase' END END,lower(m[2])
   FROM regexp_matches(CASE WHEN NEW.field IN('body','description') THEN NEW."proposedValue" ELSE '' END,'data-(item|doc|node|file)-id="([0-9a-f-]{36})"','gi') m
 ) INSERT INTO "WhatIfOperationRef" ("rowId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
  SELECT DISTINCT NEW.id,d.kind,d.id,COALESCE(d.item_type,''),gitsis_what_if_component(NEW."projectId",d.kind,d.item_type),d.lvl FROM candidates c
   CROSS JOIN LATERAL gitsis_what_if_scope(NEW."projectId",c.kind,c.id) d;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_operation_provenance ON "WhatIfOperation";
CREATE TRIGGER gitsis_what_if_operation_provenance AFTER INSERT ON "WhatIfOperation" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_operation_provenance();
CREATE OR REPLACE FUNCTION gitsis_what_if_operation_ref_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM "WhatIfOperation" WHERE id=OLD."rowId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'what-if operation provenance is immutable';
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_operation_ref_guard ON "WhatIfOperationRef";
CREATE TRIGGER gitsis_what_if_operation_ref_guard BEFORE UPDATE OR DELETE ON "WhatIfOperationRef" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_operation_ref_guard();

CREATE OR REPLACE FUNCTION gitsis_what_if_pin_published(pid text,pub text,k text,eid text) RETURNS int LANGUAGE plpgsql AS $fn$
DECLARE source record; val integer; before_scope jsonb; comp text;
BEGIN
 PERFORM 1 FROM "Project" WHERE id=pid FOR UPDATE;
 before_scope:=gitsis_what_if_scope_signature(pid,k,eid);
 FOR source IN SELECT * FROM gitsis_what_if_scope(pid,k,eid) ORDER BY kind,id LOOP
   val:=gitsis_what_if_lock_ref(pid,source.kind,source.id);
   IF val IS NULL THEN RAISE EXCEPTION 'missing published target source'; END IF;
   IF source.kind IN ('requirement','testcase') THEN PERFORM 1 FROM "ItemType" WHERE "projectId"=pid AND key=source.item_type FOR SHARE; END IF;
   comp:=gitsis_what_if_component(pid,source.kind,source.item_type);
   INSERT INTO "WhatIfPublicationRef" ("projectId","publicationId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
    VALUES(pid,pub,source.kind,source.id,COALESCE(source.item_type,''),comp,val)
    ON CONFLICT ("publicationId",kind,"entityId","sourceType","sourceComponent") DO UPDATE SET "clearanceLevel"=greatest("WhatIfPublicationRef"."clearanceLevel",EXCLUDED."clearanceLevel");
 END LOOP;
 IF before_scope IS DISTINCT FROM gitsis_what_if_scope_signature(pid,k,eid) THEN RAISE EXCEPTION 'what-if scope changed' USING ERRCODE='40001'; END IF;
 RETURN 1;
END $fn$;
CREATE OR REPLACE FUNCTION gitsis_what_if_publication_target() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE pub text;
BEGIN
 SELECT "publicationId" INTO pub FROM "WhatIfPublishedArtifact" WHERE "projectId"=NEW."projectId" AND "changeRequestId"=NEW."changeRequestId";
 IF pub IS NOT NULL THEN PERFORM gitsis_what_if_pin_published(NEW."projectId",pub,NEW."entityType",NEW."entityId"); END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_publication_target ON "ChangeRequestTarget";
CREATE TRIGGER gitsis_what_if_publication_target BEFORE INSERT OR UPDATE OF "entityType","entityId" ON "ChangeRequestTarget" FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_publication_target();
CREATE OR REPLACE FUNCTION gitsis_what_if_conversion_complete() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "WhatIfScenario" s WHERE s.id=NEW."scenarioId" AND s."projectId"=NEW."projectId" AND s.status='converted') OR
 NOT EXISTS(SELECT 1 FROM "WhatIfAnalysis" h WHERE h."projectId"=NEW."projectId" AND h.id=NEW."analysisId" AND h."scenarioId"=NEW."scenarioId") OR
 NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b WHERE b."projectId"=NEW."projectId" AND b."publicationId"=NEW."publicationId" AND b."changeRequestId"=NEW."changeRequestId") OR
 NOT EXISTS(SELECT 1 FROM "ChangeRequestImpact" i JOIN "WhatIfPublishedArtifact" b ON b."impactId"=i.id AND b."publicationId"=NEW."publicationId" WHERE i."projectId"=NEW."projectId" AND i."changeRequestId"=NEW."changeRequestId" AND i.seq=1) OR
 EXISTS(SELECT 1 FROM "ChangeRequestTarget" t WHERE t."projectId"=NEW."projectId" AND t."changeRequestId"=NEW."changeRequestId" AND NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b WHERE b."targetId"=t.id AND b."publicationId"=NEW."publicationId")) OR
 EXISTS(SELECT 1 FROM "ChangeRequestEvent" e WHERE e."projectId"=NEW."projectId" AND e."changeRequestId"=NEW."changeRequestId" AND NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b WHERE b."eventId"=e.id AND b."publicationId"=NEW."publicationId")) OR
 EXISTS(SELECT 1 FROM "AuditLog" a WHERE a."projectId"=NEW."projectId" AND a."entityId"=NEW."changeRequestId" AND NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b WHERE b."auditId"=a.id AND b."publicationId"=NEW."publicationId")) OR
 EXISTS(SELECT 1 FROM jsonb_array_elements_text(NEW.receipt->'proposalIds') v(id) WHERE NOT EXISTS(SELECT 1 FROM "WhatIfTargetProposal" l JOIN "ChangeRequestTarget" t ON t.id=l."targetId" AND t."changeRequestId"=NEW."changeRequestId"
   JOIN "WhatIfPublishedArtifact" b ON b."projectId"=NEW."projectId" AND b."proposalId"=l."proposalId" WHERE l."proposalId"=v.id))
 THEN RAISE EXCEPTION 'incomplete what-if conversion'; END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_conversion_complete ON "WhatIfConversion";
CREATE CONSTRAINT TRIGGER gitsis_what_if_conversion_complete AFTER INSERT ON "WhatIfConversion" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gitsis_what_if_conversion_complete();

-- Structural operations keep a private canonical spec and a server-only live-graph fingerprint.
CREATE OR REPLACE FUNCTION gitsis_what_if_local_keys(kind text,spec jsonb)
RETURNS TABLE(key text,entity_kind text) LANGUAGE sql IMMUTABLE AS $fn$
 SELECT spec->>'localKey',spec->>'entityType' WHERE kind='add'
 UNION ALL SELECT p->>'localKey','requirement' FROM jsonb_array_elements(CASE WHEN kind='split' THEN spec->'parts' ELSE '[]'::jsonb END) p
$fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_structure_sources(pid text,sid text,pv int,pos int,k text,spec jsonb)
RETURNS TABLE(kind text,id text) LANGUAGE plpgsql STABLE AS $fn$
DECLARE r jsonb; m text[]; local_root record; emitted boolean:=false;
BEGIN
 IF k='add' THEN
   kind:=CASE spec->>'entityType' WHEN 'requirement' THEN 'requirementType' WHEN 'testcase' THEN 'testType' END;
   id:=spec->>'type'; RETURN NEXT; emitted:=true;
 END IF;
 FOR r IN SELECT x FROM jsonb_array_elements(jsonb_build_array(spec->'target',spec->'from',spec->'to',spec->'parent',spec->'newParent')) x WHERE jsonb_typeof(x)='object' LOOP
   IF r->>'entityType' IS NULL OR (r->>'entityType' NOT IN('requirement','testcase') AND NOT(k='delete' AND r=spec->'target' AND r->>'entityType'='documentNode' AND r?'entityId')) OR (r ? 'entityId')=(r ? 'localKey') THEN RAISE EXCEPTION 'invalid what-if endpoint'; END IF;
   IF r ? 'entityId' THEN
     IF r ? 'localKey' OR COALESCE((r->>'baseVersion')::int,0)<1 THEN RAISE EXCEPTION 'unversioned what-if endpoint'; END IF;
     kind:=r->>'entityType';id:=r->>'entityId';
   ELSE
     SELECT o."entityType",o."entityId" INTO STRICT local_root FROM "WhatIfOperation" o CROSS JOIN LATERAL gitsis_what_if_local_keys(o.kind,o.structure) output
       WHERE o."projectId"=pid AND o."scenarioId"=sid AND o."planVersion"=pv AND o.position<pos AND output.key=r->>'localKey' AND output.entity_kind=r->>'entityType';
     kind:=local_root."entityType";id:=local_root."entityId";
   END IF;
   RETURN NEXT;emitted:=true;
 END LOOP;
 IF NOT emitted THEN RAISE EXCEPTION 'structural what-if operation has no source'; END IF;
 IF k='link_remove' AND spec ? 'linkId' THEN
   IF NOT EXISTS(SELECT 1 FROM "TraceabilityLink" l WHERE l."projectId"=pid AND l.id=spec->>'linkId' AND l.type=spec->>'type' AND l."fromId"=spec->'from'->>'entityId' AND l."toId"=spec->'to'->>'entityId') THEN RAISE EXCEPTION 'invalid structural link identity'; END IF;
   kind:='link';id:=spec->>'linkId';RETURN NEXT;
 END IF;
 FOR m IN SELECT regexp_matches(CASE WHEN k='add' THEN spec->'fields'->>'description' WHEN spec->>'field'='description' THEN spec->>'proposedValue' ELSE '' END,'data-(item|doc|node|file)-id="([0-9a-f-]{36})"','gi') LOOP
   kind:=CASE lower(m[1]) WHEN 'doc' THEN 'document' WHEN 'node' THEN 'documentNode' WHEN 'file' THEN 'file'
     ELSE CASE WHEN EXISTS(SELECT 1 FROM "Requirement" WHERE "projectId"=pid AND "Requirement".id=lower(m[2])) THEN 'requirement' ELSE 'testcase' END END;
   id:=lower(m[2]);RETURN NEXT;
 END LOOP;
END $fn$;

-- Structural operation JSON is immutable; new revisions must carry exactly one typed grammar.
CREATE OR REPLACE FUNCTION gitsis_what_if_validate_structure(k text,s jsonb)
RETURNS void LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE f record; part jsonb; entity text; key text; r jsonb; value text;
BEGIN
 FOR key,r IN SELECT e.key,e.value FROM jsonb_each(s) e WHERE e.key IN ('target','from','to','parent','newParent') LOOP
   IF key IN('parent','newParent') AND r='null'::jsonb THEN CONTINUE; END IF;
   IF jsonb_typeof(r)<>'object' OR jsonb_typeof(r->'entityType') IS DISTINCT FROM 'string'
     OR NOT (r->>'entityType' IN('requirement','testcase') OR (k='delete' AND key='target' AND r->>'entityType'='documentNode' AND r?'entityId'))
     OR (key IN('parent','newParent') AND r->>'entityType'<>'requirement')
   THEN RAISE EXCEPTION 'invalid structural endpoint'; END IF;
   IF r?'localKey' THEN
    IF r-ARRAY['localKey','entityType']<>'{}'::jsonb OR jsonb_typeof(r->'localKey') IS DISTINCT FROM 'string' OR (r->>'localKey')!~'^[-a-zA-Z0-9_]{1,100}$'
    THEN RAISE EXCEPTION 'invalid structural local reference'; END IF;
   ELSIF r-ARRAY['entityId','entityType','baseVersion']<>'{}'::jsonb OR jsonb_typeof(r->'entityId') IS DISTINCT FROM 'string' OR char_length(btrim(r->>'entityId')) NOT BETWEEN 1 AND 128
    OR jsonb_typeof(r->'baseVersion') IS DISTINCT FROM 'number' OR (r->>'baseVersion')!~'^[1-9][0-9]{0,9}$'
   THEN RAISE EXCEPTION 'invalid structural real reference'; END IF;
 END LOOP;
 IF (k='delete' AND s?'newParent' AND s->>'childPolicy' IS DISTINCT FROM 'reparent') OR (k='add' AND (jsonb_typeof(s->'type') IS DISTINCT FROM 'string' OR char_length(btrim(s->>'type')) NOT BETWEEN 1 AND 128 OR jsonb_typeof(s->'localKey') IS DISTINCT FROM 'string' OR (s->>'entityType'='testcase' AND s->'parent'<>'null'::jsonb)))
  OR (k IN('link_add','link_remove') AND (jsonb_typeof(s->'type') IS DISTINCT FROM 'string' OR char_length(btrim(s->>'type')) NOT BETWEEN 1 AND 128 OR (s?'linkId' AND (jsonb_typeof(s->'linkId') IS DISTINCT FROM 'string' OR char_length(btrim(s->>'linkId')) NOT BETWEEN 1 AND 128))))
 THEN RAISE EXCEPTION 'invalid structural dependency'; END IF;
 IF k='split' THEN
   FOR part IN SELECT x FROM jsonb_array_elements(s->'parts') x LOOP
    IF jsonb_typeof(part)<>'object' OR part-ARRAY['localKey','title']<>'{}'::jsonb OR jsonb_typeof(part->'localKey') IS DISTINCT FROM 'string' OR jsonb_typeof(part->'title') IS DISTINCT FROM 'string' OR char_length(btrim(part->>'title')) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid split part'; END IF;
   END LOOP;
 END IF;
 IF k NOT IN('add','edit') THEN RETURN; END IF;
 entity:=COALESCE(s->>'entityType',s->'target'->>'entityType');
 FOR f IN SELECT x.key,x.value FROM jsonb_each(CASE WHEN k='add' THEN s->'fields' ELSE jsonb_build_object(s->>'field',s->'proposedValue') END) x LOOP
   value:=f.value#>>'{}';
   IF f.key ~ '^attributes[.][a-zA-Z0-9_]{1,64}$' AND substring(f.key FROM 12) NOT IN('__proto__','constructor','prototype') THEN CONTINUE;
   ELSIF f.key='steps' AND entity='testcase' THEN
    IF jsonb_typeof(f.value)<>'array' OR jsonb_array_length(f.value)>200 THEN RAISE EXCEPTION 'invalid structural steps'; END IF;
    FOR part IN SELECT x FROM jsonb_array_elements(f.value) x LOOP
      IF jsonb_typeof(part)<>'object' OR part-ARRAY['action','expected']<>'{}'::jsonb OR jsonb_typeof(part->'action') IS DISTINCT FROM 'string' OR jsonb_typeof(part->'expected') IS DISTINCT FROM 'string'
      OR char_length(btrim(part->>'action')) NOT BETWEEN 1 AND 4000 OR char_length(btrim(part->>'expected')) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'invalid structural step'; END IF;
    END LOOP;
   ELSIF jsonb_typeof(f.value)='string' AND (
      (f.key='title' AND char_length(btrim(value)) BETWEEN 1 AND 500) OR (f.key='description' AND regexp_replace(value,'data-(item|doc|node|file)-id="[0-9a-f-]{36}"','','gi') !~* 'data-(item|doc|node|file)-id')
      OR (entity='requirement' AND f.key='plannedVerificationMethod' AND value ~ '^([TDACI](,[TDACI]){0,4})?$')
      OR (entity='testcase' AND ((f.key='preconditions' AND char_length(value)<=10000) OR (f.key='verificationMethod' AND value IN('','Test','Analysis','Demonstration','Inspection'))))) THEN CONTINUE;
   ELSE RAISE EXCEPTION 'invalid structural field'; END IF;
 END LOOP;
END $fn$;

CREATE OR REPLACE FUNCTION gitsis_what_if_structure_operation() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE v integer; state text; dep record; first_ref boolean:=true; maximum integer:=1; src record; keys text[]; s jsonb:=NEW.structure; new_key record;
BEGIN
 SELECT "planVersion",status INTO v,state FROM "WhatIfScenario" WHERE "projectId"=NEW."projectId" AND id=NEW."scenarioId" FOR UPDATE;
 IF state IS NULL OR state NOT IN('draft','analysed') OR NEW."planVersion"<>v+1 OR NEW.position NOT BETWEEN 0 AND 99
 OR NEW."structuralHash" IS NULL OR NEW."structuralHash"!~'^[a-f0-9]{64}$' OR jsonb_typeof(s)<>'object' THEN RAISE EXCEPTION 'invalid structural what-if revision'; END IF;
 keys:=CASE NEW.kind
 WHEN 'add' THEN ARRAY['localKey','entityType','type','fields','parent'] WHEN 'split' THEN ARRAY['target','parts']
 WHEN 'delete' THEN ARRAY['target','childPolicy','newParent'] WHEN 'reparent' THEN ARRAY['target','parent']
 WHEN 'link_add' THEN ARRAY['from','to','type'] WHEN 'link_remove' THEN ARRAY['from','to','type','linkId']
 WHEN 'edit' THEN ARRAY['target','field','proposedValue'] END;
 IF keys IS NULL OR s-keys<>'{}'::jsonb OR char_length(s::text)>1000000 THEN RAISE EXCEPTION 'invalid structural what-if operation'; END IF;
 IF NEW.kind='add' AND (s->>'entityType' NOT IN('requirement','testcase') OR jsonb_typeof(s->'fields') IS DISTINCT FROM 'object' OR char_length(btrim(COALESCE(s->'fields'->>'title',''))) NOT BETWEEN 1 AND 500)
 OR NEW.kind='split' AND (s->'target'->>'entityType' IS DISTINCT FROM 'requirement' OR jsonb_typeof(s->'parts') IS DISTINCT FROM 'array' OR jsonb_array_length(s->'parts') NOT BETWEEN 1 AND 50)
 OR NEW.kind='reparent' AND (s->'target'->>'entityType' IS DISTINCT FROM 'requirement' OR NOT s?'parent')
 OR NEW.kind='delete' AND (NOT s?'target' OR (s->'target'->>'entityType'='requirement' AND COALESCE(s->>'childPolicy','') NOT IN('reject','reparent','cascade')) OR (s->'target'->>'entityType' IN('testcase','documentNode') AND (s?'childPolicy' OR s?'newParent')))
 OR NEW.kind IN ('link_add','link_remove') AND (NOT s?'from' OR NOT s?'to' OR NULLIF(s->>'type','') IS NULL)
 OR NEW.kind='edit' AND (NOT COALESCE(s->'target'?'localKey',false) OR NOT s?'proposedValue' OR NULLIF(s->>'field','') IS NULL)
 THEN RAISE EXCEPTION 'invalid structural what-if shape'; END IF;
 PERFORM gitsis_what_if_validate_structure(NEW.kind,s);
 FOR new_key IN SELECT key,count(*) AS n FROM gitsis_what_if_local_keys(NEW.kind,s) GROUP BY key LOOP
   IF new_key.n<>1 OR new_key.key IS NULL OR new_key.key!~'^[-a-zA-Z0-9_]{1,100}$' OR EXISTS(
    SELECT 1 FROM "WhatIfOperation" o CROSS JOIN LATERAL gitsis_what_if_local_keys(o.kind,o.structure) output
    WHERE o."scenarioId"=NEW."scenarioId" AND o."planVersion"=NEW."planVersion" AND output.key=new_key.key) THEN RAISE EXCEPTION 'invalid duplicate what-if local key'; END IF;
 END LOOP;
 FOR dep IN SELECT DISTINCT kind,id FROM gitsis_what_if_structure_sources(NEW."projectId",NEW."scenarioId",NEW."planVersion",NEW.position,NEW.kind,s) ORDER BY kind,id LOOP
   SELECT * INTO STRICT src FROM gitsis_what_if_facts(NEW."projectId",dep.kind,dep.id);
   maximum:=greatest(maximum,gitsis_what_if_pin(NEW."projectId",NEW."scenarioId",dep.kind,dep.id));
   IF first_ref THEN
    NEW."entityType":=dep.kind;NEW."entityId":=dep.id;NEW."sourceType":=COALESCE(src.item_type,'');NEW."sourceComponent":=gitsis_what_if_component(NEW."projectId",dep.kind,src.item_type);first_ref:=false;
   END IF;
 END LOOP;
 IF first_ref THEN RAISE EXCEPTION 'unproven structural what-if operation'; END IF;
 NEW."clearanceLevel":=maximum;NEW."baseVersion":=1;NEW.field:='structure';NEW."proposedValue":='';RETURN NEW;
END $fn$;

DROP TRIGGER IF EXISTS gitsis_what_if_insert_operation ON "WhatIfOperation";
CREATE TRIGGER gitsis_what_if_insert_operation BEFORE INSERT ON "WhatIfOperation" FOR EACH ROW WHEN(NEW.structure IS NULL) EXECUTE FUNCTION gitsis_what_if_insert_operation();
DROP TRIGGER IF EXISTS gitsis_what_if_structure_operation ON "WhatIfOperation";
CREATE TRIGGER gitsis_what_if_structure_operation BEFORE INSERT ON "WhatIfOperation" FOR EACH ROW WHEN(NEW.structure IS NOT NULL) EXECUTE FUNCTION gitsis_what_if_structure_operation();

CREATE OR REPLACE FUNCTION gitsis_what_if_structure_evidence() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 INSERT INTO "WhatIfOperationRef" ("rowId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
 SELECT DISTINCT NEW.id,d.kind,d.id,COALESCE(d.item_type,''),gitsis_what_if_component(NEW."projectId",d.kind,d.item_type),d.lvl
 FROM gitsis_what_if_structure_sources(NEW."projectId",NEW."scenarioId",NEW."planVersion",NEW.position,NEW.kind,NEW.structure) r
 CROSS JOIN LATERAL gitsis_what_if_scope(NEW."projectId",r.kind,r.id) d ON CONFLICT DO NOTHING;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_what_if_structure_evidence ON "WhatIfOperation";
CREATE TRIGGER gitsis_what_if_structure_evidence AFTER INSERT ON "WhatIfOperation" FOR EACH ROW WHEN(NEW.structure IS NOT NULL) EXECUTE FUNCTION gitsis_what_if_structure_evidence();

-- Ordinary CR impact snapshots are portable. Old versions captured neighboring
-- publication-bound proposals and CR target associations visible to their author.
-- Match the native impact DTO, including both zero-hop origins and reached nodes.
CREATE OR REPLACE FUNCTION gitsis_ordinary_impact_sources(pid text, payload jsonb, captured_at timestamp)
RETURNS TABLE(kind text, id text, level integer) LANGUAGE sql STABLE SET jit=off AS $fn$
 WITH nodes AS MATERIALIZED (
   SELECT jsonb_array_elements(payload->'origins') AS node
   UNION ALL SELECT jsonb_array_elements(payload->'nodes')
 ), proposal_ids AS (
   SELECT x->>'id' AS id FROM jsonb_array_elements(payload#>'{sideways,proposals}') x
   UNION SELECT x->>'id' FROM nodes CROSS JOIN LATERAL jsonb_array_elements(node->'openProposals') x
 ), target_refs AS (
   SELECT DISTINCT x->>'id' AS cr, node->>'entityType' AS kind, node->>'id' AS entity
   FROM nodes CROSS JOIN LATERAL jsonb_array_elements(node->'changeRequests') x
 ), cr_ids AS (
   SELECT x->>'id' AS id FROM jsonb_array_elements(payload#>'{sideways,changeRequests}') x
   UNION SELECT cr FROM target_refs
 ), published_crs AS (
   SELECT c.id,b.id IS NOT NULL AS verified FROM cr_ids c
   LEFT JOIN "WhatIfPublishedArtifact" b ON b."projectId"=pid AND b."changeRequestId"=c.id
   WHERE b.id IS NOT NULL OR EXISTS (SELECT FROM "WhatIfPublicationRef" m WHERE m."projectId"=pid AND m.kind='revisionChangeRequest' AND m."entityId"=c.id)
    OR EXISTS (SELECT 1 FROM "WhatIfConversion" v WHERE v."projectId"=pid AND v."changeRequestId"=c.id)
 )
 SELECT 'proposal', CASE WHEN b.id IS NOT NULL THEN x.id END, COALESCE(p."clearanceLevel",1) FROM proposal_ids x
 LEFT JOIN "ChangeProposal" p ON p.id=x.id AND p."projectId"=pid
 LEFT JOIN "WhatIfPublishedArtifact" b ON b."projectId"=pid AND b."proposalId"=x.id
 WHERE b.id IS NOT NULL OR EXISTS (SELECT 1 FROM "WhatIfConversion" v WHERE v."projectId"=pid AND (v.receipt->'proposalIds') ? x.id)
 UNION SELECT 'changeRequest', CASE WHEN c.verified THEN c.id END, COALESCE(r."clearanceLevel",1) FROM published_crs c
 LEFT JOIN "ChangeRequest" r ON r.id=c.id AND r."projectId"=pid
 UNION SELECT 'changeTarget', CASE WHEN b.id IS NOT NULL THEN t.id END, COALESCE(t."clearanceLevel",1) FROM target_refs x
 LEFT JOIN "ChangeRequestTarget" t ON t."projectId"=pid AND t."changeRequestId"=x.cr
   AND t."entityType"=x.kind AND t."entityId"=x.entity AND t."createdAt"<=captured_at
 LEFT JOIN "WhatIfPublishedArtifact" b ON b."projectId"=pid AND b."targetId"=t.id
 WHERE b.id IS NOT NULL OR EXISTS (SELECT 1 FROM published_crs c WHERE c.id=x.cr)
$fn$;

-- An old application instance finishing a request during deployment must not
-- save a new unbound copy. Current writers filter these sources before totals.
CREATE OR REPLACE FUNCTION gitsis_check_portable_impact() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "WhatIfPublication" p WHERE p."projectId"=NEW."projectId") THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b WHERE b."changeRequestId"=NEW."changeRequestId")
 AND EXISTS(SELECT 1 FROM gitsis_ordinary_impact_sources(NEW."projectId",NEW.data,NEW."createdAt"))
 THEN RAISE EXCEPTION 'ordinary impact contains a restricted publication source'; END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS gitsis_check_portable_impact ON "ChangeRequestImpact";
CREATE TRIGGER gitsis_check_portable_impact BEFORE INSERT ON "ChangeRequestImpact"
 FOR EACH ROW EXECUTE FUNCTION gitsis_check_portable_impact();

CREATE OR REPLACE FUNCTION gitsis_protect_historical_impacts() RETURNS void LANGUAGE plpgsql AS $body$
DECLARE snapshot record; publication text;
BEGIN

 FOR snapshot IN
   SELECT i.*, src.refs, src.complete FROM "ChangeRequestImpact" i
   CROSS JOIN LATERAL (
     SELECT jsonb_agg(to_jsonb(s)) AS refs, bool_and(s.id IS NOT NULL) AS complete
     FROM gitsis_ordinary_impact_sources(i."projectId",i.data,i."createdAt") s
   ) src WHERE EXISTS(SELECT 1 FROM "WhatIfPublication" p WHERE p."projectId"=i."projectId")
     AND src.refs IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "WhatIfPublishedArtifact" b
     WHERE b."impactId"=i.id OR b."changeRequestId"=i."changeRequestId")
 LOOP
   publication:=gen_random_uuid()::text;
   INSERT INTO "WhatIfPublication" ("projectId",id) VALUES(snapshot."projectId",publication);
   -- An original association without a surviving identity has no eligible readers.
   -- Otherwise the reader view follows every contributing publication recursively,
   -- including later pins, label changes, component remaps and deleted sources.
   IF snapshot.complete THEN
     INSERT INTO "WhatIfPublicationRef" ("projectId","publicationId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
       SELECT snapshot."projectId",publication,r.kind,r.id,'','',r.level
       FROM jsonb_to_recordset(snapshot.refs) r(kind text,id text,level integer);
   END IF;
   INSERT INTO "WhatIfPublishedArtifact" (id,"projectId","publicationId","impactId")
     VALUES(gen_random_uuid()::text,snapshot."projectId",publication,snapshot.id);
   INSERT INTO "WhatIfPublishedArtifact" (id,"projectId","publicationId","eventId")
     SELECT gen_random_uuid()::text,e."projectId",publication,e.id FROM "ChangeRequestEvent" e
     WHERE e."projectId"=snapshot."projectId" AND e."changeRequestId"=snapshot."changeRequestId"
       AND e.action='impact_analysis' AND e.data->>'seq'=snapshot.seq::text AND e.data->>'hash'=snapshot.hash;
   -- auditValue writes this ordered prefix even when the tail of a long totals
   -- object is truncated. Do not parse unrelated user-controlled audit strings.
   INSERT INTO "WhatIfPublishedArtifact" (id,"projectId","publicationId","auditId")
     SELECT gen_random_uuid()::text,a."projectId",publication,a.id FROM "AuditLog" a
     WHERE a."projectId"=snapshot."projectId" AND a."entityId"=snapshot."changeRequestId"
       AND a."entityType"='change-request' AND a.action='CHANGE_REQUEST_IMPACT' AND a.field='impactAnalysis'
       AND starts_with(a."newValue",format('{"seq":%s,"hash":"%s",',snapshot.seq,snapshot.hash));
 END LOOP;

END $body$;
DO $body$ BEGIN
 IF NOT EXISTS(SELECT FROM "SystemMigration" WHERE key='ordinary-impact-publication-scope-v1') THEN
   PERFORM gitsis_protect_historical_impacts(); INSERT INTO "SystemMigration"(key) VALUES('ordinary-impact-publication-scope-v1');
 END IF;
END $body$;

-- Before portable capture, an ordinary impact could contain a neighboring
-- publication. After project deletion only native audit summaries and archived
-- publication stubs survive. Preserve the ledger and project its safe fields.
-- These prefixes are shared by the original and extended native revision writers.
-- Commit conflict arrays may have been truncated by auditValue after the counters.
CREATE OR REPLACE FUNCTION gitsis_ingestion_audit_carrier(act text,kind text,payload text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $body$
 SELECT COALESCE(CASE
   WHEN act='INGEST_PROPOSE' AND kind='ingestion' THEN payload ~
     '^\{"total":[0-9]+,"suggested":\{[^{}]*\},"diff":\{"new":[0-9]+,"changed":[0-9]+,"unchanged":[0-9]+,"removed":[0-9]+[,}]'
   WHEN (act='INGEST_COMMIT' AND kind='ingestion') OR (act='DOCUMENT_REVISION' AND kind='spec-document') THEN payload ~
     '^\{"new":[0-9]+,"changed":[0-9]+,"unchanged":[0-9]+,"removed":[0-9]+[,}]'
   ELSE false END,false)
$body$;

CREATE OR REPLACE FUNCTION gitsis_revision_archived_cr(a "ArchivedAuditLog") RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT a."entityType" IN ('change-request','changeRequest') AND a."entityId" IS NOT NULL AND EXISTS(SELECT FROM "ArchivedAuditLog" original
   WHERE original."deletionId"=a."deletionId" AND original."entityId"=a."entityId"
     AND gitsis_revision_cr_receipt(original.action,original."entityType",original."textId",original."newValue",original.message))
$f$;

CREATE OR REPLACE FUNCTION gitsis_archived_audit_rows(deletion_id text)
RETURNS TABLE(id text,"deletionId" text,"projectId" text,"clearanceLevel" int,
  action text,"entityType" text,"entityId" text,"textId" text,field text,
  "oldValue" text,"newValue" text,message text,reason text,actor text,
  "actorName" text,"actorUsername" text,"createdAt" timestamp)
LANGUAGE sql STABLE AS $fn$
 WITH evidence AS (
   SELECT min(stub."createdAt") FILTER (WHERE stub."entityType"='change-request') AS first_cr,
          min(stub."createdAt") FILTER (WHERE stub."entityType"='change-proposal') AS first_proposal
   FROM "ArchivedAuditLog" stub JOIN "ProjectDeletionLog" d ON d.id=stub."deletionId"
   JOIN "SystemMigration" m ON m.key='ordinary-impact-publication-scope-v1' AND d."deletedAt"<=m."appliedAt"
   WHERE stub."deletionId"=deletion_id AND stub."entityType" IN ('change-request','change-proposal')
     AND stub.message='Kapsamlı kayıt' AND stub."entityId" IS NULL AND stub."textId" IS NULL
     AND stub.field IS NULL AND stub."oldValue" IS NULL AND stub."newValue" IS NULL AND stub.reason IS NULL
 ), projected AS (
   SELECT a.*, COALESCE(a."entityType" IN ('hazard','hazard-log'), false) OR (
     a.action='CHANGE_REQUEST_IMPACT' AND a."entityType"='change-request'
     AND a.field='impactAnalysis' AND a."entityId" IS NOT NULL
     AND a."newValue" ~ '^\{"seq":[1-9][0-9]*,"hash":"[a-f0-9]{64}","totals":\{'
     AND (e.first_cr<=a."createdAt" OR EXISTS(SELECT FROM "ArchivedAuditLog" original
      WHERE original."deletionId"=deletion_id AND original."createdAt"<=a."createdAt"
      AND gitsis_revision_cr_receipt(original.action,original."entityType",original."textId",original."newValue",original.message)) OR (e.first_proposal<=a."createdAt"
       AND a."newValue" ~ '"openProposals":[1-9][0-9]*[,}]'))) IS TRUE OR gitsis_ingestion_audit_carrier(a.action,a."entityType",a."newValue") OR gitsis_revision_archived_cr(a) IS TRUE AS limited
   FROM "ArchivedAuditLog" a CROSS JOIN evidence e WHERE a."deletionId"=deletion_id
     AND a."entityType" IS DISTINCT FROM 'verificationActivity'
 )
 SELECT r.id,r."deletionId",r."projectId",r."clearanceLevel",r.action,r."entityType",
   CASE WHEN NOT r.limited THEN r."entityId" END,CASE WHEN NOT r.limited THEN r."textId" END,
   CASE WHEN NOT r.limited THEN r.field END,CASE WHEN NOT r.limited THEN r."oldValue" END,
   CASE WHEN NOT r.limited THEN r."newValue" END,CASE WHEN r.limited THEN 'Kapsamlı kayıt' WHEN gitsis_revision_split(r.action,r."entityType",r.field,r."oldValue",r."newValue",r.message) THEN gitsis_revision_split_message(r.message) ELSE r.message END,
   CASE WHEN NOT r.limited THEN r.reason END,r.actor,r."actorName",r."actorUsername",r."createdAt"
 FROM projected r
$fn$;

-- Prisma db push creates an immediate FK. Use the same commit-time receipt
-- check as migrate deploy while keeping live publication immutability intact.
ALTER TABLE "WhatIfConversion"
  ALTER CONSTRAINT "WhatIfConversion_projectId_publicationId_fkey" DEFERRABLE INITIALLY DEFERRED;

-- K11: verification activity catalog, immutable results and scoped audit.
ALTER TABLE "VerificationActivityType" DROP CONSTRAINT IF EXISTS verification_type_values;
ALTER TABLE "VerificationActivityType" ADD CONSTRAINT verification_type_values
  CHECK (key ~ '^[a-z][a-z0-9_-]{0,63}$' AND family IN ('A', 'I', 'D', 'C')
    AND char_length(btrim("nameTr")) BETWEEN 1 AND 120
    AND char_length(btrim("nameEn")) BETWEEN 1 AND 120 AND version > 0);
ALTER TABLE "RequirementVerificationActivity" DROP CONSTRAINT IF EXISTS verification_activity_values;
ALTER TABLE "RequirementVerificationActivity" ADD CONSTRAINT verification_activity_values
  CHECK (result IN ('Passed', 'Failed', 'Blocked') AND (notes IS NULL OR char_length(notes) <= 1000)
    AND (result = 'Passed' OR COALESCE(btrim(notes), '') <> '')
    AND "requirementVersion" > 0 AND "hashVersion" > 0
    AND "clearanceLevel" BETWEEN 1 AND 5
    AND "contentHash" ~ '^[0-9a-f]{64}$' AND "requestFingerprint" ~ '^[0-9a-f]{64}$');

CREATE OR REPLACE FUNCTION gitsis_seed_verification_activity_types(pid text) RETURNS void LANGUAGE sql AS $body$
  INSERT INTO "VerificationActivityType" ("projectId", key, family, "nameTr", "nameEn")
    VALUES (pid, 'analysis', 'A', 'Analiz', 'Analysis'),
           (pid, 'inspection', 'I', 'Muayene', 'Inspection'),
           (pid, 'demonstration', 'D', 'Gösterim', 'Demonstration')
  ON CONFLICT ("projectId", key) DO NOTHING
$body$;
CREATE OR REPLACE FUNCTION gitsis_seed_new_verification_types() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  PERFORM gitsis_seed_verification_activity_types(NEW.id);
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_seed_new_verification_types ON "Project";
CREATE TRIGGER gitsis_seed_new_verification_types AFTER INSERT ON "Project"
  FOR EACH ROW EXECUTE FUNCTION gitsis_seed_new_verification_types();
SELECT gitsis_seed_verification_activity_types(id) FROM "Project";

CREATE OR REPLACE FUNCTION gitsis_protect_verification_type() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."projectId" = OLD."projectId" AND NEW.key = OLD.key
    AND NEW.family = OLD.family AND NEW.version::bigint = OLD.version::bigint + 1 THEN
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Verification type identity is immutable' USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_protect_verification_type ON "VerificationActivityType";
CREATE TRIGGER gitsis_protect_verification_type BEFORE UPDATE OR DELETE ON "VerificationActivityType"
  FOR EACH ROW EXECUTE FUNCTION gitsis_protect_verification_type();

CREATE OR REPLACE FUNCTION gitsis_verification_requirement_hash(d jsonb) RETURNS text
LANGUAGE sql IMMUTABLE AS $body$
  SELECT encode(sha256(convert_to(jsonb_build_object(
    'type', d->'type',
    'content', jsonb_set(gitsis_item_version_content('requirement', d),
      '{description}', to_jsonb(gitsis_rich_content(d->>'description')))
  )::text, 'UTF8')), 'hex')
$body$;

CREATE OR REPLACE FUNCTION gitsis_verification_requirement_component(pid text, requirement_type text)
RETURNS text LANGUAGE sql STABLE AS $body$
  SELECT COALESCE((
    SELECT it."permissionComponent" FROM "ItemType" it
      JOIN "Project" p ON p.id = it."projectId"
      WHERE p.id = pid AND p."dataModelVersion" > 0 AND it.key = requirement_type AND it.kind = 'requirement'
  ), CASE WHEN requirement_type='Requirement'
           AND NOT EXISTS (SELECT 1 FROM "ItemType" WHERE "projectId" = pid)
          THEN 'req-system' END)
$body$;

CREATE OR REPLACE FUNCTION gitsis_prepare_verification_activity() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE
  r "Requirement"%ROWTYPE;
  t "VerificationActivityType"%ROWTYPE;
  document_label int;
  signer_name text;
BEGIN
  -- The same lock order is used by the recorder and library label updates.
  SELECT "clearanceLevel" INTO document_label FROM "ProjectDocument"
    WHERE "projectId" = NEW."projectId" AND id = NEW."evidenceDocumentId" FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification evidence is unavailable' USING ERRCODE = 'foreign_key_violation';
  END IF;
  SELECT * INTO r FROM "Requirement"
    WHERE "projectId" = NEW."projectId" AND id = NEW."requirementId" AND "deletedAt" IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification requirement is unavailable' USING ERRCODE = 'foreign_key_violation';
  END IF;
  SELECT * INTO t FROM "VerificationActivityType"
    WHERE "projectId" = NEW."projectId" AND key = NEW."activityTypeKey" AND active FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification type is unavailable' USING ERRCODE = 'foreign_key_violation';
  END IF;
  SELECT COALESCE(NULLIF(btrim(u.name), ''), NULLIF(u.username, ''), u.id) INTO signer_name
    FROM "User" u
    WHERE u.id = NEW."actorId" AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin'
      AND (u."roleKey" = 'yonetici' OR EXISTS (SELECT 1 FROM "ProjectMember" m
        WHERE m."projectId" = NEW."projectId" AND m."userId" = u.id))
    FOR SHARE OF u;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification actor is unavailable' USING ERRCODE = 'foreign_key_violation';
  END IF;
  -- Keep the membership row stable when one exists (oversight signers have none).
  PERFORM 1 FROM "ProjectMember" m
    WHERE m."projectId" = NEW."projectId" AND m."userId" = NEW."actorId" FOR SHARE;
  IF document_label > r."clearanceLevel" OR NEW."requirementVersion" <> r.version THEN
    RAISE EXCEPTION 'Verification source version or evidence label is invalid' USING ERRCODE = 'check_violation';
  END IF;
  NEW."permissionComponent" := gitsis_verification_requirement_component(NEW."projectId", r.type);
  NEW."requirementType" := r.type;
  NEW."actorName" := signer_name;
  NEW.family := t.family;
  NEW."typeNameTr" := t."nameTr";
  NEW."typeNameEn" := t."nameEn";
  NEW."clearanceLevel" := GREATEST(r."clearanceLevel", document_label);
  NEW."hashVersion" := 1;
  NEW."contentHash" := gitsis_verification_requirement_hash(to_jsonb(r));
  NEW."recordedAt" := clock_timestamp();
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_prepare_verification_activity ON "RequirementVerificationActivity";
CREATE TRIGGER gitsis_prepare_verification_activity BEFORE INSERT ON "RequirementVerificationActivity"
  FOR EACH ROW EXECUTE FUNCTION gitsis_prepare_verification_activity();

CREATE OR REPLACE FUNCTION gitsis_verification_append_only() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'RequirementVerificationActivity' THEN
    IF NEW."clearanceLevel" >= OLD."clearanceLevel"
      AND (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Verification history is append-only' USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_verification_append_only ON "RequirementVerificationActivity";
CREATE TRIGGER gitsis_verification_append_only BEFORE UPDATE OR DELETE ON "RequirementVerificationActivity"
  FOR EACH ROW EXECUTE FUNCTION gitsis_verification_append_only();
DROP TRIGGER IF EXISTS gitsis_verification_append_only ON "VerificationActivityAuditScope";
CREATE TRIGGER gitsis_verification_append_only BEFORE UPDATE OR DELETE ON "VerificationActivityAuditScope"
  FOR EACH ROW EXECUTE FUNCTION gitsis_verification_append_only();

CREATE OR REPLACE FUNCTION gitsis_prepare_verification_audit() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE activity "RequirementVerificationActivity"%ROWTYPE;
BEGIN
  SELECT * INTO activity FROM "RequirementVerificationActivity"
    WHERE "projectId" = NEW."projectId" AND id = NEW."entityId";
  IF NOT FOUND OR NEW.action <> 'VERIFICATION_ACTIVITY_RECORD' OR NEW.actor IS DISTINCT FROM activity."actorId"
    OR NEW."textId" IS NOT NULL OR NEW.field IS NOT NULL OR NEW."oldValue" IS NOT NULL
    OR NEW."newValue" IS NOT NULL OR NEW.message IS NOT NULL OR NEW.reason IS NOT NULL THEN
    RAISE EXCEPTION 'Verification audit entry must match its activity' USING ERRCODE = 'check_violation';
  END IF;
  NEW."clearanceLevel" := activity."clearanceLevel";
  NEW."createdAt" := activity."recordedAt";
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_prepare_verification_audit ON "AuditLog";
CREATE TRIGGER gitsis_prepare_verification_audit BEFORE INSERT ON "AuditLog"
  FOR EACH ROW WHEN (NEW."entityType" = 'verificationActivity') EXECUTE FUNCTION gitsis_prepare_verification_audit();

CREATE OR REPLACE FUNCTION gitsis_check_verification_audit_scope() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_TABLE_NAME = 'AuditLog' THEN
    IF EXISTS (SELECT 1 FROM "VerificationActivityAuditScope" s
       WHERE s."projectId" = NEW."projectId" AND s."auditId" = NEW.id AND s."activityId" = NEW."entityId") THEN
      RETURN NULL;
    END IF;
  ELSIF TG_TABLE_NAME = 'RequirementVerificationActivity' THEN
    IF EXISTS (SELECT 1 FROM "VerificationActivityAuditScope" s
       JOIN "AuditLog" a ON a."projectId" = s."projectId" AND a.id = s."auditId"
       WHERE s."projectId" = NEW."projectId" AND s."activityId" = NEW.id
         AND a."entityType" = 'verificationActivity' AND a."entityId" = NEW.id) THEN
      RETURN NULL;
    END IF;
  END IF;
  RAISE EXCEPTION 'Verification audit scope is required' USING ERRCODE = 'foreign_key_violation';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_check_verification_audit_scope ON "AuditLog";
CREATE CONSTRAINT TRIGGER gitsis_check_verification_audit_scope AFTER INSERT ON "AuditLog"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."entityType" = 'verificationActivity')
  EXECUTE FUNCTION gitsis_check_verification_audit_scope();
DROP TRIGGER IF EXISTS gitsis_check_verification_audit_scope ON "RequirementVerificationActivity";
CREATE CONSTRAINT TRIGGER gitsis_check_verification_audit_scope AFTER INSERT ON "RequirementVerificationActivity"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gitsis_check_verification_audit_scope();

CREATE OR REPLACE FUNCTION gitsis_raise_verification_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_TABLE_NAME = 'Requirement' THEN
    UPDATE "RequirementVerificationActivity" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "requirementId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  ELSIF TG_TABLE_NAME = 'ProjectDocument' THEN
    UPDATE "RequirementVerificationActivity" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "evidenceDocumentId" = NEW.id AND "clearanceLevel" < NEW."clearanceLevel";
  ELSE
    UPDATE "AuditLog" a SET "clearanceLevel" = NEW."clearanceLevel"
      FROM "VerificationActivityAuditScope" s
      WHERE s."projectId" = NEW."projectId" AND s."activityId" = NEW.id
        AND a."projectId" = s."projectId" AND a.id = s."auditId" AND a."clearanceLevel" < NEW."clearanceLevel";
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_verification_labels ON "Requirement";
CREATE TRIGGER gitsis_raise_verification_labels AFTER UPDATE OF "clearanceLevel" ON "Requirement"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_verification_labels();
DROP TRIGGER IF EXISTS gitsis_raise_verification_labels ON "ProjectDocument";
CREATE TRIGGER gitsis_raise_verification_labels AFTER UPDATE OF "clearanceLevel" ON "ProjectDocument"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_verification_labels();
DROP TRIGGER IF EXISTS gitsis_raise_verification_labels ON "RequirementVerificationActivity";
CREATE TRIGGER gitsis_raise_verification_labels AFTER UPDATE OF "clearanceLevel" ON "RequirementVerificationActivity"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_verification_labels();

CREATE OR REPLACE FUNCTION gitsis_protect_verification_evidence() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF (NEW.content, NEW."fileName", NEW."mimeType", NEW.ext, NEW.size)
       IS DISTINCT FROM (OLD.content, OLD."fileName", OLD."mimeType", OLD.ext, OLD.size)
    AND EXISTS (SELECT 1 FROM "RequirementVerificationActivity"
      WHERE "projectId" = OLD."projectId" AND "evidenceDocumentId" = OLD.id) THEN
    RAISE EXCEPTION 'Verification evidence is immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_protect_verification_evidence ON "ProjectDocument";
CREATE TRIGGER gitsis_protect_verification_evidence
  BEFORE UPDATE OF content, "fileName", "mimeType", ext, size ON "ProjectDocument"
  FOR EACH ROW EXECUTE FUNCTION gitsis_protect_verification_evidence();

-- K12: private, durable JUnit import receipt; apply and replay are actor + project + cycle scoped.
CREATE OR REPLACE FUNCTION gitsis_guard_test_result_import_batch() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF current_setting('gitsis.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."clearanceLevel" NOT BETWEEN 1 AND 5 THEN
      RAISE EXCEPTION 'clearanceLevel must be in 1..5';
    END IF;
    NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel",
      COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase"
                WHERE "projectId" = NEW."projectId" AND id = ANY(NEW."testCaseIds")), 5),
      COALESCE((SELECT "clearanceLevel" FROM "TestCycle"
                WHERE "projectId" = NEW."projectId" AND id = NEW."cycleId"), 5),
      COALESCE((SELECT "clearanceLevel" FROM "ProjectDocument"
                WHERE "projectId" = NEW."projectId" AND id = NEW."sourceDocumentId"), 5));
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'clearanceLevel') = (to_jsonb(OLD) - 'clearanceLevel')
      AND NEW."clearanceLevel" BETWEEN OLD."clearanceLevel" AND 5 THEN RETURN NEW; END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'JUnit import receipt is immutable' USING ERRCODE = 'insufficient_privilege';
END
$body$;
DROP TRIGGER IF EXISTS gitsis_guard_test_result_import_batch ON "TestResultImportBatch";
CREATE TRIGGER gitsis_guard_test_result_import_batch
  BEFORE INSERT OR UPDATE OR DELETE ON "TestResultImportBatch"
  FOR EACH ROW EXECUTE FUNCTION gitsis_guard_test_result_import_batch();

CREATE OR REPLACE FUNCTION gitsis_raise_test_result_import_batches() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF NEW."clearanceLevel" <= OLD."clearanceLevel" THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'TestCase' THEN
    UPDATE "TestResultImportBatch" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND "testCaseIds" @> ARRAY[NEW.id];
  ELSIF TG_TABLE_NAME = 'TestCycle' THEN
    UPDATE "TestResultImportBatch" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND "cycleId" = NEW.id;
  ELSE
    UPDATE "TestResultImportBatch" SET "clearanceLevel" = NEW."clearanceLevel"
      WHERE "projectId" = NEW."projectId" AND "clearanceLevel" < NEW."clearanceLevel"
        AND "sourceDocumentId" = NEW.id;
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_test_result_import_batches ON "TestCase";
CREATE TRIGGER gitsis_raise_test_result_import_batches AFTER UPDATE OF "clearanceLevel" ON "TestCase"
  FOR EACH ROW EXECUTE FUNCTION gitsis_raise_test_result_import_batches();
DROP TRIGGER IF EXISTS gitsis_raise_test_result_import_batches ON "TestCycle";
CREATE TRIGGER gitsis_raise_test_result_import_batches AFTER UPDATE OF "clearanceLevel" ON "TestCycle"
  FOR EACH ROW EXECUTE FUNCTION gitsis_raise_test_result_import_batches();
DROP TRIGGER IF EXISTS gitsis_raise_test_result_import_batches ON "ProjectDocument";
CREATE TRIGGER gitsis_raise_test_result_import_batches AFTER UPDATE OF "clearanceLevel" ON "ProjectDocument"
  FOR EACH ROW EXECUTE FUNCTION gitsis_raise_test_result_import_batches();

-- K14: verified Word and Excel media keep a durable source relationship.
ALTER TABLE "DocxDerivedImage" DROP CONSTRAINT IF EXISTS gitsis_docx_image_digest;
ALTER TABLE "DocxDerivedImage" ADD CONSTRAINT gitsis_docx_image_digest
CHECK (digest ~ '^[0-9a-f]{64}$' AND "sourceDocumentId" <> "imageDocumentId");

CREATE OR REPLACE FUNCTION gitsis_check_docx_image() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE
  source_row "ProjectDocument"%ROWTYPE;
  image_row "ProjectDocument"%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "Project" WHERE id = OLD."projectId") THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'DOCX image provenance is immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO source_row FROM "ProjectDocument"
    WHERE id = NEW."sourceDocumentId" AND "projectId" = NEW."projectId" FOR SHARE;
  IF NOT FOUND OR source_row.ext NOT IN ('.docx', '.xlsx') OR source_row.ext IS NULL THEN
    RAISE EXCEPTION 'Invalid DOCX image source' USING ERRCODE = 'foreign_key_violation';
  END IF;
  SELECT * INTO image_row FROM "ProjectDocument"
    WHERE id = NEW."imageDocumentId" AND "projectId" = NEW."projectId" FOR SHARE;
  IF NOT FOUND OR image_row."clearanceLevel" < source_row."clearanceLevel"
    OR image_row.size <> octet_length(image_row.content)
    OR image_row.size NOT BETWEEN 8 AND 4194304
    OR NOT (
      (image_row.ext = '.png' AND image_row."mimeType" = 'image/png'
        AND substring(image_row.content, 1, 8) = decode('89504e470d0a1a0a', 'hex'))
      OR (image_row.ext IN ('.jpg','.jpeg') AND image_row."mimeType" = 'image/jpeg'
        AND substring(image_row.content, 1, 3) = decode('ffd8ff', 'hex'))
    )
    OR encode(sha256(image_row.content), 'hex') <> NEW.digest THEN
    RAISE EXCEPTION 'Invalid DOCX derived image' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_check_docx_image ON "DocxDerivedImage";
CREATE TRIGGER gitsis_check_docx_image BEFORE INSERT OR UPDATE OR DELETE ON "DocxDerivedImage"
  FOR EACH ROW EXECUTE FUNCTION gitsis_check_docx_image();

CREATE OR REPLACE FUNCTION gitsis_docx_image_file_guard() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF (NEW.content, NEW.ext, NEW."mimeType", NEW.size, NEW."extractedText", NEW."textStatus")
      IS DISTINCT FROM (OLD.content, OLD.ext, OLD."mimeType", OLD.size, OLD."extractedText", OLD."textStatus")
    AND EXISTS (SELECT 1 FROM "DocxDerivedImage" d WHERE d."sourceDocumentId" = OLD.id OR d."imageDocumentId" = OLD.id) THEN
    RAISE EXCEPTION 'DOCX image evidence is immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."clearanceLevel" < OLD."clearanceLevel"
    AND EXISTS (SELECT 1 FROM "DocxDerivedImage" d WHERE d."imageDocumentId" = OLD.id) THEN
    RAISE EXCEPTION 'DOCX image label cannot decrease' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_docx_image_file_guard ON "ProjectDocument";
CREATE TRIGGER gitsis_docx_image_file_guard BEFORE UPDATE OF content, ext, "mimeType", size, "extractedText", "textStatus", "clearanceLevel"
 ON "ProjectDocument" FOR EACH ROW EXECUTE FUNCTION gitsis_docx_image_file_guard();

CREATE OR REPLACE FUNCTION gitsis_raise_docx_image_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  UPDATE "ProjectDocument" image SET "clearanceLevel" = NEW."clearanceLevel"
  FROM "DocxDerivedImage" d
  WHERE d."projectId" = NEW."projectId" AND d."sourceDocumentId" = NEW.id
    AND image.id = d."imageDocumentId" AND image."projectId" = NEW."projectId"
    AND image."clearanceLevel" < NEW."clearanceLevel";
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_docx_image_labels ON "ProjectDocument";
CREATE TRIGGER gitsis_raise_docx_image_labels AFTER UPDATE OF "clearanceLevel"
  ON "ProjectDocument" FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel")
  EXECUTE FUNCTION gitsis_raise_docx_image_labels();

-- Read support for immutable historic sources in ingestion revision comparisons.
CREATE OR REPLACE FUNCTION gitsis_ingestion_revision_sources(pid text,fid text,did text)
RETURNS TABLE(k text,id text,attachment text,ty text,component text,lvl int) LANGUAGE sql STABLE AS $f$
  WITH placements AS MATERIALIZED (
    SELECT n.id,n."requirementId",n.kind,n."clearanceLevel" FROM "DocumentNode" n
    WHERE n."projectId"=pid AND n."documentId"=did AND n.kind IN ('requirement','heading','clause','text')
  )
  SELECT 'file',d.id,'','','',d."clearanceLevel" FROM "ProjectDocument" d WHERE d."projectId"=pid AND d.id=fid
  UNION ALL SELECT 'document',d.id,'','','',d."clearanceLevel" FROM "Document" d WHERE d."projectId"=pid AND d.id=did
  UNION ALL SELECT 'placement',n.id,COALESCE(n."requirementId",''),'','',n."clearanceLevel" FROM placements n
  UNION ALL SELECT 'requirement',r.id,n.id,r.type,gitsis_what_if_component(pid,'requirement',r.type),r."clearanceLevel"
    FROM placements n JOIN "Requirement" r ON r.id=n."requirementId" AND r."projectId"=pid AND r."deletedAt" IS NULL
$f$;

CREATE OR REPLACE FUNCTION gitsis_ingestion_revision_visible(p "IngestionProposal",reader_level int,types text[],components text[])
RETURNS boolean LANGUAGE plpgsql STABLE AS $f$
DECLARE proof jsonb:=p.summary->'_revisionReadScope'; legacy boolean;
BEGIN
  IF reader_level IS NULL OR p."clearanceLevel">reader_level THEN RETURN false; END IF;
  IF p."previousDocumentId" IS NULL THEN
    RETURN proof IS NULL AND (p."sourceDocumentId" IS NULL OR EXISTS
      (SELECT 1 FROM "ProjectDocument" d WHERE d."projectId"=p."projectId" AND d.id=p."sourceDocumentId" AND d."clearanceLevel"<=reader_level));
  END IF;
  IF p."sourceDocumentId" IS NULL THEN RETURN false; END IF;
  IF proof IS NOT NULL AND ((proof->>'version') IS DISTINCT FROM '1' OR jsonb_typeof(proof->'refs') IS DISTINCT FROM 'array'
    OR (proof->>'file') IS DISTINCT FROM p."sourceDocumentId" OR (proof->>'document') IS DISTINCT FROM p."previousDocumentId") THEN RETURN false; END IF;
  IF proof IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(proof->'refs') ref(v)
    WHERE CASE WHEN jsonb_typeof(v)='array' THEN
      jsonb_array_length(v)<>6 OR COALESCE(v->>0,'') NOT IN ('file','document','placement','requirement')
      OR COALESCE(v->>1,'')='' OR COALESCE(v->>5,'') !~ '^[1-5]$' ELSE true END) THEN RETURN false; END IF;
  legacy:=proof IS NULL OR (proof->>'legacy') IS DISTINCT FROM 'false';
  IF legacy AND (reader_level<>5 OR NOT (ARRAY['req-user','req-system','req-subsystem']::text[] <@ components)) THEN RETURN false; END IF;
  RETURN (WITH live AS MATERIALIZED (
    SELECT * FROM gitsis_ingestion_revision_sources(p."projectId",p."sourceDocumentId",p."previousDocumentId")
  ), frozen AS MATERIALIZED (
    SELECT a.v FROM jsonb_array_elements(COALESCE(proof->'refs','[]')) a(v)
  ), previous AS MATERIALIZED (
    SELECT c.v->'diff' d FROM jsonb_array_elements(p.candidates) c(v) WHERE legacy
    UNION ALL SELECT v FROM jsonb_array_elements(COALESCE(p.summary->'diff'->'removedItems','[]')) e(v) WHERE legacy
    UNION ALL SELECT v FROM jsonb_array_elements(COALESCE(p.summary->'commit'->'conflicts','[]')) e(v) WHERE legacy
  ), ids AS (
    SELECT 'placement'::text AS k,d->>'nodeId' AS id FROM previous
    UNION SELECT 'placement',d->>'splitFrom' FROM previous
    UNION SELECT 'placement',v FROM previous CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(d->'mergedFrom','[]')) e(v)
    UNION SELECT 'requirement',d->>'requirementId' FROM previous
  )
  SELECT EXISTS (SELECT 1 FROM live WHERE k='file' AND lvl<=reader_level)
    AND EXISTS (SELECT 1 FROM live WHERE k='document' AND lvl<=reader_level)
    AND (proof IS NULL OR (EXISTS(SELECT 1 FROM frozen WHERE v->>0='file') AND EXISTS(SELECT 1 FROM frozen WHERE v->>0='document')))
    AND (NOT legacy OR NOT EXISTS(SELECT 1 FROM live l WHERE l.lvl>reader_level OR
      (l.k='requirement' AND NOT COALESCE(l.ty=ANY(types) AND l.component=ANY(components),false)) OR
      (l.k='placement' AND l.attachment<>'' AND NOT EXISTS(SELECT 1 FROM live r WHERE r.k='requirement' AND r.id=l.attachment AND r.attachment=l.id))))
    AND NOT EXISTS(SELECT 1 FROM previous WHERE d->>'requirementId' IS NOT NULL AND d->>'nodeId' IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM live l WHERE l.k='placement' AND l.id=d->>'nodeId' AND l.attachment=d->>'requirementId'))
    AND NOT EXISTS(SELECT 1 FROM ids WHERE ids.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM live l WHERE l.k=ids.k AND l.id=ids.id))
    AND NOT EXISTS(SELECT 1 FROM frozen f LEFT JOIN live l ON l.k=f.v->>0 AND l.id=f.v->>1 AND l.attachment=f.v->>2
      WHERE l.id IS NULL OR l.lvl>reader_level OR (f.v->>5)::int>reader_level
      OR (l.k='requirement' AND NOT COALESCE(l.ty=ANY(types) AND l.component=ANY(components)
        AND f.v->>3=ANY(types) AND f.v->>4=ANY(components),false)))
  );
END $f$;

CREATE OR REPLACE FUNCTION gitsis_ingestion_retain_scope() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE prior jsonb; current_scope jsonb:=NEW.summary->'_revisionReadScope'; high integer;
BEGIN
  IF TG_OP='UPDATE' THEN
    prior:=OLD.summary->'_revisionReadScope';
    IF OLD."previousDocumentId" IS NOT NULL AND (NEW."previousDocumentId" IS DISTINCT FROM OLD."previousDocumentId"
      OR NEW."projectId" IS DISTINCT FROM OLD."projectId"
      OR (NEW."sourceDocumentId" IS NOT NULL AND NEW."sourceDocumentId" IS DISTINCT FROM OLD."sourceDocumentId"))
    THEN RAISE EXCEPTION 'captured ingestion revision identity is immutable'; END IF;
    IF prior IS NOT NULL AND (NEW."clearanceLevel"<OLD."clearanceLevel" OR current_scope IS NULL
      OR prior-'refs' IS DISTINCT FROM current_scope-'refs'
      OR OLD."projectId" IS DISTINCT FROM NEW."projectId" OR OLD."previousDocumentId" IS DISTINCT FROM NEW."previousDocumentId"
      OR jsonb_typeof(current_scope->'refs') IS DISTINCT FROM 'array'
      OR EXISTS(SELECT v FROM jsonb_array_elements(prior->'refs') e(v) EXCEPT SELECT v FROM jsonb_array_elements(current_scope->'refs') e(v)))
    THEN RAISE EXCEPTION 'captured ingestion revision scope is immutable'; END IF;
    IF prior IS NULL AND OLD."previousDocumentId" IS NOT NULL AND current_scope IS NOT NULL
      AND (current_scope->>'legacy') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'legacy ingestion scope cannot be downgraded'; END IF;
  END IF;
  IF current_scope IS NOT NULL AND prior IS DISTINCT FROM current_scope THEN
    IF (current_scope->>'version') IS DISTINCT FROM '1' OR current_scope->>'document' IS DISTINCT FROM NEW."previousDocumentId"
      OR current_scope->>'file' IS DISTINCT FROM NEW."sourceDocumentId" OR jsonb_typeof(current_scope->'refs') IS DISTINCT FROM 'array'
      OR NOT EXISTS(SELECT 1 FROM "Document" WHERE "projectId"=NEW."projectId" AND id=NEW."previousDocumentId")
      OR NOT EXISTS(SELECT 1 FROM "ProjectDocument" WHERE "projectId"=NEW."projectId" AND id=NEW."sourceDocumentId")
      OR EXISTS(SELECT jsonb_build_array(k,id,attachment,ty,component,lvl) FROM gitsis_ingestion_revision_sources(
        NEW."projectId",NEW."sourceDocumentId",NEW."previousDocumentId") EXCEPT SELECT v FROM jsonb_array_elements(current_scope->'refs') e(v))
    THEN RAISE EXCEPTION 'incomplete ingestion revision scope'; END IF;
    SELECT MAX((v->>5)::int) INTO high FROM jsonb_array_elements(current_scope->'refs') ref(v);
    NEW."clearanceLevel":=GREATEST(NEW."clearanceLevel",high);
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS gitsis_ingestion_retain_scope ON "IngestionProposal";
CREATE TRIGGER gitsis_ingestion_retain_scope BEFORE INSERT OR UPDATE ON "IngestionProposal"
FOR EACH ROW EXECUTE FUNCTION gitsis_ingestion_retain_scope();

CREATE OR REPLACE FUNCTION gitsis_lock_ingestion_revision(pid text,fid text,did text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM id FROM "Project" WHERE id=pid FOR UPDATE;
  PERFORM id FROM "ProjectDocument" WHERE id=fid AND "projectId"=pid FOR SHARE;
  PERFORM id FROM "Document" WHERE id=did AND "projectId"=pid FOR SHARE;
  PERFORM id FROM "DocumentNode" WHERE "documentId"=did ORDER BY id FOR SHARE;
  PERFORM r.id FROM "Requirement" r JOIN "DocumentNode" n ON n."requirementId"=r.id
    WHERE n."documentId"=did ORDER BY r.id FOR SHARE OF r;
  PERFORM id FROM "ItemType" WHERE "projectId"=pid AND kind='requirement' ORDER BY id FOR SHARE;
END $f$;

CREATE OR REPLACE FUNCTION gitsis_raise_ingestion_scope() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  UPDATE "IngestionProposal" p SET "clearanceLevel"=NEW."clearanceLevel"
  WHERE p."projectId"=NEW."projectId" AND p."clearanceLevel"<NEW."clearanceLevel" AND p.summary ? '_revisionReadScope'
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.summary->'_revisionReadScope'->'refs') ref(v)
      WHERE ref.v->>0=TG_ARGV[0] AND ref.v->>1=NEW.id);
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS gitsis_raise_ingestion_scope ON "Requirement";
CREATE TRIGGER gitsis_raise_ingestion_scope AFTER UPDATE OF "clearanceLevel" ON "Requirement"
  FOR EACH ROW WHEN (NEW."clearanceLevel">OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_ingestion_scope('requirement');
DROP TRIGGER IF EXISTS gitsis_raise_ingestion_scope ON "DocumentNode";
CREATE TRIGGER gitsis_raise_ingestion_scope AFTER UPDATE OF "clearanceLevel" ON "DocumentNode"
  FOR EACH ROW WHEN (NEW."clearanceLevel">OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_ingestion_scope('placement');
DROP TRIGGER IF EXISTS gitsis_raise_ingestion_scope ON "Document";
CREATE TRIGGER gitsis_raise_ingestion_scope AFTER UPDATE OF "clearanceLevel" ON "Document"
  FOR EACH ROW WHEN (NEW."clearanceLevel">OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_ingestion_scope('document');
DROP TRIGGER IF EXISTS gitsis_raise_ingestion_scope ON "ProjectDocument";
CREATE TRIGGER gitsis_raise_ingestion_scope AFTER UPDATE OF "clearanceLevel" ON "ProjectDocument"
  FOR EACH ROW WHEN (NEW."clearanceLevel">OLD."clearanceLevel") EXECUTE FUNCTION gitsis_raise_ingestion_scope('file');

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
    AND EXISTS (SELECT 1 FROM "Project" pr WHERE pr.id = p."projectId" AND pr."archivedAt" IS NULL)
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

-- Both ingestion actions carry the proposal id. The document event carries the
-- document id instead. Its native transaction adds the corresponding INGEST_COMMIT
-- as the next commit/revision event under the project lock. Ties or missing context
-- that cannot be corroborated by the frozen commit are unresolved.
CREATE OR REPLACE FUNCTION gitsis_ingestion_audit_owner(a "AuditLog") RETURNS text LANGUAGE plpgsql STABLE AS $body$
DECLARE doc_result jsonb; proposal text;
BEGIN
  IF a."entityType"='ingestion' THEN
    RETURN (SELECT p.id FROM "IngestionProposal" p WHERE p."projectId"=a."projectId"
      AND p.id=a."entityId" AND p."previousDocumentId" IS NOT NULL);
  END IF;
  BEGIN doc_result:=a."newValue"::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN RETURN NULL; END;
  SELECT p.id INTO proposal FROM "AuditLog" c JOIN "IngestionProposal" p
    ON p."projectId"=c."projectId" AND p.id=c."entityId"
    WHERE c."projectId"=a."projectId" AND c.action='INGEST_COMMIT' AND c."entityType"='ingestion'
    AND c.actor IS NOT DISTINCT FROM a.actor AND c."textId" IS NOT DISTINCT FROM a."textId"
    AND c."createdAt">=a."createdAt" AND p.status='committed'
    AND p."previousDocumentId"=a."entityId" AND p."targetDocumentId"=a."entityId"
    AND p."committedBy" IS NOT DISTINCT FROM a.actor
    AND gitsis_ingestion_audit_carrier(c.action,c."entityType",c."newValue")
    AND CASE WHEN jsonb_typeof(p.summary->'commit'->'conflicts')='array' THEN
      doc_result=((p.summary->'commit') || jsonb_build_object('conflicts',jsonb_array_length(p.summary->'commit'->'conflicts')))
      ELSE false END
    AND NOT EXISTS (SELECT 1 FROM "AuditLog" other WHERE other."projectId"=a."projectId"
      AND other.id<>a.id AND other.id<>c.id AND other."createdAt" BETWEEN a."createdAt" AND c."createdAt"
      AND ((other.action='DOCUMENT_REVISION' AND other."entityType"='spec-document') OR
           (other.action='INGEST_COMMIT' AND other."entityType"='ingestion')));
  RETURN proposal;
END $body$;

-- A retained export reader's initial authorities can only shrink. Resolve this in
-- the same SQL statement as projection on every page, including package reads.
CREATE OR REPLACE FUNCTION gitsis_ingestion_audit_allowed(a "AuditLog", uid text, initial_level int,
  initial_types text[], initial_components text[], can_ingest boolean, tv int, expires double precision,
  allow_unresolved_full boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE AS $body$
DECLARE owner_id text; comps text[]; types text[];
BEGIN
  IF initial_level IS NULL OR initial_level NOT BETWEEN 1 AND 5 OR NOT COALESCE(can_ingest,false) OR uid IS NULL OR tv IS NULL OR expires IS NULL OR
     clock_timestamp()>=to_timestamp(expires) THEN RETURN false; END IF;
  -- Keep the caller's scope ceiling and recheck the live account, session and grants.
  SELECT ARRAY(SELECT c FROM
    jsonb_array_elements_text(CASE WHEN jsonb_typeof(r.permissions->'read'->'components')='array'
      THEN r.permissions->'read'->'components' ELSE '[]'::jsonb END) AS grant_list(c)
    WHERE c=ANY(initial_components))
    INTO comps FROM "User" u
    LEFT JOIN "ProjectMember" m ON m."projectId"=a."projectId" AND m."userId"=u.id
    JOIN "SystemRole" r ON r.key=COALESCE(m."roleKey",u."roleKey")
    WHERE u.id=uid AND (m.id IS NOT NULL OR u."roleKey"='yonetici') AND u."isActive" AND u."tokenVersion"=tv AND r."isActive"
    AND u."roleKey" IS DISTINCT FROM 'admin' AND r.key<>'admin'
    AND (u."authProvider" IS DISTINCT FROM 'local' OR NOT u."mustChangePassword")
    AND r.permissions->'read'->>'enabled'='true' AND r.permissions->'ingest_document'->>'enabled'='true';
  IF NOT FOUND OR initial_level<a."clearanceLevel" THEN RETURN false; END IF;
  types:=ARRAY(SELECT DISTINCT t FROM unnest(gitsis_what_if_grants(a."projectId",'requirement',comps)) g(t)
    WHERE t=ANY(initial_types));
  owner_id:=gitsis_ingestion_audit_owner(a);
  IF owner_id IS NULL THEN RETURN allow_unresolved_full AND initial_level=5 AND
    ARRAY['req-user','req-system','req-subsystem']::text[] <@ comps; END IF;
  RETURN EXISTS(SELECT 1 FROM "IngestionProposal" p WHERE p.id=owner_id AND p."projectId"=a."projectId"
    AND gitsis_ingestion_revision_visible(p,initial_level,types,comps));
END $body$;

CREATE OR REPLACE FUNCTION gitsis_revision_header_visible(pid text,cr text,uid text,lvl integer) RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT NOT EXISTS(SELECT FROM "WhatIfPublicationRef" m WHERE m."projectId"=pid AND m.kind='revisionChangeRequest' AND m."entityId"=cr
   AND NOT EXISTS(SELECT FROM "WhatIfPublicationReader" r WHERE r."publicationId"=m."publicationId" AND r."userId"=uid AND r.level=lvl))
$f$;
CREATE OR REPLACE FUNCTION gitsis_revision_marker_visible(pid text,kind_name text,subject text,uid text,lvl integer,types text[],components text[],can_ingest boolean,tv integer,expires double precision)
RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT EXISTS(SELECT FROM "WhatIfPublicationRef" m JOIN "WhatIfPublicationReader" r ON r."publicationId"=m."publicationId"
  JOIN "User" u ON u.id=r."userId" WHERE m."projectId"=pid AND m.kind=kind_name AND m."entityId"=subject AND r."userId"=uid AND r.level=lvl
  AND can_ingest AND u."tokenVersion"=tv AND statement_timestamp()<to_timestamp(expires)
  AND NOT EXISTS(SELECT FROM "WhatIfPublicationRef" s WHERE s."publicationId"=m."publicationId" AND s.kind='ingestionRevision'
    AND NOT EXISTS(SELECT FROM "IngestionProposal" p WHERE p.id=s."entityId" AND p."projectId"=pid
      AND gitsis_ingestion_revision_visible(p,lvl,types,components))))
$f$;

CREATE OR REPLACE FUNCTION gitsis_sealed_revision_changes_allowed(pkg "AuditPackage",uid text,lvl integer,types text[],components text[],ingest boolean,tv integer,expires double precision)
RETURNS boolean LANGUAGE plpgsql STABLE AS $f$
DECLARE f jsonb; entry jsonb;
BEGIN
 SELECT file INTO f FROM jsonb_array_elements(pkg.manifest->'files') file WHERE file->>'kind'='changeRequests'
   AND file->>'path'='06-degisiklik/degisiklik-talepleri.xlsx';
 IF f IS NULL OR f->>'revisionScope'='portable-v1' THEN RETURN true; END IF;
 FOR entry IN SELECT x FROM jsonb_array_elements(pkg.manifest->'baselines') x LOOP
   IF EXISTS(SELECT FROM "WhatIfPublicationRef" m LEFT JOIN "ChangeRequest" c ON c."projectId"=m."projectId" AND c.id=m."entityId"
     WHERE m."projectId"=pkg."projectId" AND m.kind='revisionChangeRequest' AND EXISTS(SELECT FROM "AuditLog" receipt WHERE receipt."projectId"=m."projectId" AND receipt."entityId"=m."entityId"
         AND gitsis_revision_cr_receipt(receipt.action,receipt."entityType",receipt."textId",receipt."newValue",receipt.message) AND receipt."createdAt"<=(entry->>'createdAt')::timestamptz AT TIME ZONE 'UTC')
       AND (c.id IS NULL OR c."incorporatedInBaselineId"=entry->>'id'
         OR EXISTS(SELECT FROM "SnapshotItem" si WHERE si."snapshotId"=entry->>'id' AND (
          EXISTS(SELECT FROM "ChangeRequestTarget" t WHERE t."changeRequestId"=c.id AND t."entityId"=si."entityId") OR
          EXISTS(SELECT FROM "ItemVersion" v WHERE v."projectId"=c."projectId" AND v."changeRequestId"=c.id AND v."itemId"=si."entityId"
            AND v."changedAt"<=(entry->>'createdAt')::timestamptz AT TIME ZONE 'UTC'
            AND (entry#>>'{previousBaseline,createdAt}' IS NULL OR v."changedAt">(entry#>>'{previousBaseline,createdAt}')::timestamptz AT TIME ZONE 'UTC'))))
         OR NOT EXISTS(SELECT FROM "ProjectSnapshot" ps WHERE ps.id=entry->>'id')
         OR EXISTS(SELECT FROM "ChangeRequestEvent" e WHERE e."changeRequestId"=c.id AND (e.action='target_removed' OR (e.action='edit' AND (e.data->'fields') ? 'incorporatedInBaselineId'))))
       AND NOT gitsis_revision_marker_visible(m."projectId",'revisionChangeRequest',m."entityId",uid,lvl,types,components,ingest,tv,expires)) THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $f$;

CREATE OR REPLACE FUNCTION gitsis_sealed_split_allowed(pkg "AuditPackage",uid text,lvl integer,types text[],components text[],ingest boolean,tv integer,expires double precision)
RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT NOT EXISTS(SELECT FROM jsonb_array_elements(pkg.manifest->'files') f WHERE f->>'kind'='auditTrail' AND f->>'path'='09-denetim-izi/denetim-izi-ozeti.xlsx'
   AND f->>'revisionSplitProjection' IS DISTINCT FROM 'portable-v1' AND f->>'rows' IS DISTINCT FROM '0'
   AND EXISTS(SELECT FROM "AuditLog" a WHERE a."projectId"=pkg."projectId" AND a."clearanceLevel"<=pkg."clearanceLevel"
    AND gitsis_revision_split(a.action,a."entityType",a.field,a."oldValue",a."newValue",a.message)
    AND (a."entityId"=ANY(pkg."baselineIds") OR EXISTS(SELECT FROM jsonb_array_elements(pkg.manifest->'documents') d WHERE d->>'id'=a."entityId")
      OR EXISTS(SELECT FROM "SnapshotItem" si WHERE si."snapshotId"=ANY(pkg."baselineIds") AND si."entityType" IN ('document','documentNode','requirement','testcase') AND si."entityId"=a."entityId")
      OR EXISTS(SELECT FROM unnest(pkg."baselineIds") bid WHERE NOT EXISTS(SELECT FROM "ProjectSnapshot" ps WHERE ps.id=bid)))
    AND EXISTS(SELECT FROM jsonb_array_elements(pkg.manifest->'baselines') b WHERE a."createdAt"<=(b->>'createdAt')::timestamptz AT TIME ZONE 'UTC'
      AND (b#>>'{previousBaseline,createdAt}' IS NULL OR a."createdAt">(b#>>'{previousBaseline,createdAt}')::timestamptz AT TIME ZONE 'UTC'))
    AND NOT gitsis_revision_marker_visible(pkg."projectId",'revisionSplitAudit',a.id,uid,lvl,types,components,ingest,tv,expires)))
$f$;
CREATE OR REPLACE FUNCTION gitsis_reader_ingestion_audit(a "AuditLog", uid text, initial_level int, initial_types text[],
  initial_components text[], can_ingest boolean,tv int,expires double precision)
RETURNS "AuditLog" LANGUAGE plpgsql STABLE AS $body$
BEGIN
  IF gitsis_revision_split(a.action,a."entityType",a.field,a."oldValue",a."newValue",a.message)
     AND NOT gitsis_revision_marker_visible(a."projectId",'revisionSplitAudit',a.id,uid,initial_level,initial_types,initial_components,can_ingest,tv,expires) THEN
    a.message:=gitsis_revision_split_message(a.message);
  END IF;
  IF gitsis_ingestion_audit_carrier(a.action,a."entityType",a."newValue") AND
     NOT gitsis_ingestion_audit_allowed(a,uid,initial_level,initial_types,initial_components,can_ingest,tv,expires)
  THEN
    a."entityId":=NULL; a."textId":=NULL; a.field:=NULL; a."oldValue":=NULL; a."newValue":=NULL;
    a.message:='Kapsamlı kayıt'; a.reason:=NULL;
  END IF;
  RETURN a;
END $body$;

-- Sealed old workbooks have hashes but no native row-id index. Use their recorded
-- subject set and baseline intervals. A hidden previous cutoff or an unavailable
-- snapshot can only widen the historical candidate set. Generation version is
-- stamped solely by the collector that omitted revision carriers.
CREATE OR REPLACE FUNCTION gitsis_ingestion_package_allowed(pkg "AuditPackage", uid text, initial_level int,
 initial_types text[],initial_components text[],can_ingest boolean,tv int,expires double precision)
RETURNS boolean LANGUAGE plpgsql STABLE AS $body$
DECLARE entry jsonb;
BEGIN
 IF NOT gitsis_sealed_revision_changes_allowed(pkg,uid,initial_level,initial_types,initial_components,can_ingest,tv,expires)
 OR NOT gitsis_sealed_split_allowed(pkg,uid,initial_level,initial_types,initial_components,can_ingest,tv,expires) THEN RETURN false; END IF;
 SELECT f INTO entry FROM jsonb_array_elements(pkg.manifest->'files') f WHERE f->>'kind'='auditTrail'
   AND f->>'path'='09-denetim-izi/denetim-izi-ozeti.xlsx';
 IF entry IS NULL OR entry->>'revisionAuditProjection'='portable-v1' OR
    (entry->>'rows'='0' AND entry->>'excluded'='0') THEN RETURN true; END IF;
 RETURN NOT EXISTS (
   SELECT FROM "AuditLog" a WHERE a."projectId"=pkg."projectId"
   AND gitsis_ingestion_audit_carrier(a.action,a."entityType",a."newValue")
   AND (a."clearanceLevel"<=pkg."clearanceLevel" OR (entry->>'excluded')::int>0)
   AND (a."entityId"=ANY(pkg."baselineIds") OR EXISTS (
     SELECT FROM jsonb_array_elements(pkg.manifest->'documents') d WHERE d->>'id'=a."entityId")
     OR EXISTS (SELECT FROM "SnapshotItem" si WHERE si."snapshotId"=ANY(pkg."baselineIds")
       AND si."entityType" IN ('document','documentNode','requirement','testcase') AND si."entityId"=a."entityId")
     OR EXISTS (SELECT FROM unnest(pkg."baselineIds") bid
       WHERE NOT EXISTS(SELECT FROM "ProjectSnapshot" s WHERE s.id=bid)))
   AND EXISTS (SELECT FROM jsonb_array_elements(pkg.manifest->'baselines') b
     WHERE a."createdAt" <= (b->>'createdAt')::timestamptz AT TIME ZONE 'UTC'
     AND (b->'previousBaseline'->>'createdAt' IS NULL OR
       a."createdAt" > (b->'previousBaseline'->>'createdAt')::timestamptz AT TIME ZONE 'UTC'))
   AND NOT gitsis_ingestion_audit_allowed(a,uid,initial_level,initial_types,initial_components,can_ingest,tv,expires,true)
 );
END $body$;

-- Install proof for historical auto-generated Word split and CR copies. AuditLog and source payloads stay byte-identical.
CREATE OR REPLACE FUNCTION gitsis_bind_revision_carrier(a "AuditLog") RETURNS void LANGUAGE plpgsql AS $f$
DECLARE pub text; marker text; source_ids text[]; cr "ChangeRequest"%ROWTYPE; original_title text; notices text[]; mails text[];
BEGIN
 IF gitsis_revision_split(a.action,a."entityType",a.field,a."oldValue",a."newValue",a.message) THEN
   marker:='revisionSplitAudit';
   SELECT array_agg(DISTINCT p.id) INTO source_ids FROM "AuditLog" c JOIN "IngestionProposal" p ON p."projectId"=c."projectId" AND p.id=c."entityId"
    JOIN "ItemVersion" v ON v."projectId"=a."projectId" AND v."itemKind"='requirement' AND v."itemId"=a."entityId" AND v.version=1
    WHERE c."projectId"=a."projectId" AND c.action='INGEST_COMMIT' AND c."entityType"='ingestion'
      AND c."createdAt">=a."createdAt" AND c.actor IS NOT DISTINCT FROM a.actor AND p.status='committed'
      AND p."previousDocumentId"=p."targetDocumentId" AND v.data->>'sourceDocumentId'=p."sourceDocumentId"
      AND EXISTS(SELECT FROM jsonb_array_elements(p.candidates) x WHERE x#>>'{diff,status}'='new' AND x#>>'{diff,splitFrom}' IS NOT NULL
      AND gitsis_revision_split_detail(a.message)=CASE WHEN coalesce(x->>'fullClauseNo',x->>'clauseNo','')<>'' THEN '§'||coalesce(x->>'fullClauseNo',x->>'clauseNo')||' ' ELSE '' END
        ||'— '||c."textId"||' ('||p."sourceFileName"||'). ('||coalesce(x#>>'{diff,splitFromTextId}',''));
   IF EXISTS(SELECT FROM "AuditLog" c WHERE c."projectId"=a."projectId" AND c.action='INGEST_COMMIT' AND c."entityType"='ingestion'
     AND c.actor IS NOT DISTINCT FROM a.actor AND c."createdAt">=a."createdAt" AND c."textId" IS NOT NULL
     AND strpos(gitsis_revision_split_detail(a.message),'— '||c."textId"||' ('||gitsis_revision_commit_filename(c.message,c."textId")||'). (')>0
     AND NOT EXISTS(SELECT FROM "IngestionProposal" p WHERE p.id=c."entityId" AND p."projectId"=c."projectId")) THEN
      source_ids:=array_append(source_ids,'unresolved:'||a.id);
   END IF;
 ELSIF gitsis_revision_cr_receipt(a.action,a."entityType",a."textId",a."newValue",a.message) THEN
   SELECT * INTO cr FROM "ChangeRequest" r WHERE r."projectId"=a."projectId" AND r.id=a."entityId" AND r.code=a."textId"
     AND r."requesterId" IS NOT DISTINCT FROM a.actor AND EXISTS(SELECT FROM "ChangeRequestEvent" e WHERE e."projectId"=r."projectId"
       AND e."changeRequestId"=r.id AND e.action='create' AND e."toStatus"='draft' AND e.data->'automatic'='true'::jsonb
       AND e.data ? 'targets' AND e."actorId" IS NOT DISTINCT FROM a.actor AND e."createdAt">=r."createdAt" AND e."createdAt"<=a."createdAt");
   IF cr.id IS NULL THEN
     IF a."entityId" IS NULL OR EXISTS(SELECT FROM "ChangeRequest" c WHERE c.id=a."entityId") THEN RETURN; END IF;
     cr.id:=a."entityId"; cr."projectId":=a."projectId";
   END IF;
   marker:='revisionChangeRequest';
   original_title:=gitsis_revision_cr_title(a.message,a."textId");
   -- Commit and optional CR creation are different native transactions. Several
   -- simultaneous/repeated source commits may fit; all plausible owners must pass.
   SELECT array_agg(DISTINCT p.id) INTO source_ids FROM "IngestionProposal" p JOIN "AuditLog" c
     ON c."projectId"=p."projectId" AND c."entityId"=p.id AND c.action='INGEST_COMMIT' AND c."entityType"='ingestion'
     WHERE p."projectId"=a."projectId" AND p.status='committed' AND p."previousDocumentId"=p."targetDocumentId"
       AND c.actor IS NOT DISTINCT FROM a.actor AND c."createdAt"<=a."createdAt" AND p."committedBy" IS NOT DISTINCT FROM a.actor
       AND starts_with('Müşteri revizyonu: '||c."textId"||' ('||p."sourceFileName"||')',original_title)
       AND (original_title='Müşteri revizyonu: '||c."textId"||' ('||p."sourceFileName"||')'
         OR octet_length(convert_to(original_title,'UTF8'))>=299);
   -- An original commit receipt without its surviving proposal is a separate
   -- potentially contributing origin, even if another same-named commit remains.
   IF cr.code IS NULL OR EXISTS(SELECT FROM "AuditLog" c WHERE c."projectId"=a."projectId" AND c.action='INGEST_COMMIT'
     AND c."entityType"='ingestion' AND c."createdAt"<=a."createdAt" AND c.actor IS NOT DISTINCT FROM a.actor
     AND starts_with('Müşteri revizyonu: '||c."textId"||' ('||gitsis_revision_commit_filename(c.message,c."textId")||')',original_title)
     AND NOT EXISTS(SELECT FROM "IngestionProposal" p WHERE p.id=c."entityId" AND p."projectId"=c."projectId")) THEN
       source_ids:=array_append(source_ids,'unresolved:'||a.id);
   END IF;
 ELSE RETURN; END IF;

 -- A previous installer may already have pinned the ASCII spelling. Intersect it
 -- with any additional corroborated or missing source; never replace an old pin.
 SELECT r."publicationId" INTO pub FROM "WhatIfPublicationRef" r WHERE r."projectId"=a."projectId"
   AND r.kind=marker AND r."entityId"=CASE WHEN marker='revisionSplitAudit' THEN a.id ELSE cr.id END;
 IF pub IS NULL THEN
   pub:=gen_random_uuid()::text;
   INSERT INTO "WhatIfPublication"(id,"projectId") VALUES(pub,a."projectId");
   INSERT INTO "WhatIfPublicationRef"("publicationId","projectId",kind,"entityId")
   VALUES(pub,a."projectId",marker,CASE WHEN marker='revisionSplitAudit' THEN a.id ELSE cr.id END);
 END IF;
 INSERT INTO "WhatIfPublicationRef"("publicationId","projectId",kind,"entityId")
 SELECT pub,a."projectId",'ingestionRevision',id FROM unnest(COALESCE(source_ids,ARRAY['unresolved:'||a.id])) id ON CONFLICT DO NOTHING;
 IF marker='revisionSplitAudit' THEN RETURN; END IF;
 IF cr.code IS NOT NULL THEN
   INSERT INTO "WhatIfPublishedArtifact"(id,"projectId","publicationId","changeRequestId") VALUES(gen_random_uuid()::text,cr."projectId",pub,cr.id) ON CONFLICT DO NOTHING;
 END IF;
 INSERT INTO "WhatIfPublishedArtifact"(id,"projectId","publicationId","targetId") SELECT gen_random_uuid()::text,cr."projectId",pub,t.id FROM "ChangeRequestTarget" t WHERE t."changeRequestId"=cr.id ON CONFLICT DO NOTHING;
 INSERT INTO "WhatIfPublishedArtifact"(id,"projectId","publicationId","impactId") SELECT gen_random_uuid()::text,cr."projectId",pub,i.id FROM "ChangeRequestImpact" i WHERE i."changeRequestId"=cr.id ON CONFLICT DO NOTHING;
 INSERT INTO "WhatIfPublishedArtifact"(id,"projectId","publicationId","eventId") SELECT gen_random_uuid()::text,cr."projectId",pub,e.id FROM "ChangeRequestEvent" e WHERE e."changeRequestId"=cr.id ON CONFLICT DO NOTHING;
 INSERT INTO "WhatIfPublishedArtifact"(id,"projectId","publicationId","auditId") SELECT gen_random_uuid()::text,cr."projectId",pub,l.id FROM "AuditLog" l
   WHERE l."projectId"=cr."projectId" AND l."entityType" IN ('change-request','changeRequest') AND l."entityId"=cr.id ON CONFLICT DO NOTHING;
 -- Ordinary unredacted links identify the header directly. Older masked notices
 -- carried only their event type, actor and project. Retain all compatible native
 -- event owners for that recipient's historical group, never guess one subject.
 SELECT array_agg(n.id) INTO notices FROM "Notification" n WHERE n."projectId"=cr."projectId" AND
   (n.target->>'changeRequestId'=cr.id OR (n.redacted AND n.body='' AND n.title='Gizlilik seviyenizin üzerindeki bir öğede etkinlik var'
    AND n.target=jsonb_build_object('page','inbox','projectId',cr."projectId")
    AND n."groupKey"='redacted:'||n.type||':'||cr."projectId"
    AND EXISTS(SELECT FROM "ChangeRequestEvent" e WHERE e."changeRequestId"=cr.id AND e."projectId"=cr."projectId"
      AND e."actorId" IS NOT DISTINCT FROM n."actorId" AND e."createdAt"<=n."updatedAt" AND
       ((n.type='change_request_submitted' AND e.action='submit') OR (n.type='change_request_implemented' AND e.action='mark_implemented')
        OR (n.type='change_request_assigned' AND (e.action IN ('create','start_analysis') OR (e.action='edit' AND (e.data->'fields') ? 'ownerId')))
        OR (n.type='change_request_decided' AND e.action IN ('decision','decide','reject'))))));
 INSERT INTO "WhatIfPublishedArtifact"(id,"projectId","publicationId","notificationId") SELECT gen_random_uuid()::text,cr."projectId",pub,id FROM unnest(notices) id ON CONFLICT DO NOTHING;
 SELECT array_agg(m.id) INTO mails FROM "OutboundMail" m WHERE m."notificationId"=ANY(notices)
   OR (starts_with(m.subject,'[GITSIS] ') AND strpos(m."textBody",'/p/'||cr."projectId"||'/change-request?changeRequestId='||cr.id||chr(10))>0
     AND strpos(m."htmlBody",'/p/'||cr."projectId"||'/change-request?changeRequestId='||cr.id||'"')>0);
 INSERT INTO "WhatIfPublishedArtifact"(id,"projectId","publicationId","mailId") SELECT gen_random_uuid()::text,cr."projectId",pub,id FROM unnest(mails) id ON CONFLICT DO NOTHING;
 -- Any previously bound record must satisfy both domains. An empty older
 -- publication represents missing provenance and stays inaccessible.
 INSERT INTO "WhatIfPublicationRef"("publicationId","projectId",kind,"entityId")
 SELECT DISTINCT b."publicationId",cr."projectId",src.kind,src."entityId" FROM "WhatIfPublishedArtifact" b
 JOIN "WhatIfPublicationRef" src ON src."publicationId"=pub AND src.kind='ingestionRevision'
 WHERE b."projectId"=cr."projectId" AND b."publicationId"<>pub
 AND (b."changeRequestId"=cr.id OR b."notificationId"=ANY(notices) OR b."mailId"=ANY(mails)
  OR EXISTS(SELECT FROM "ChangeRequestTarget" t WHERE t.id=b."targetId" AND t."changeRequestId"=cr.id)
  OR EXISTS(SELECT FROM "ChangeRequestImpact" i WHERE i.id=b."impactId" AND i."changeRequestId"=cr.id)
  OR EXISTS(SELECT FROM "ChangeRequestEvent" e WHERE e.id=b."eventId" AND e."changeRequestId"=cr.id)
  OR EXISTS(SELECT FROM "AuditLog" x WHERE x.id=b."auditId" AND x."entityType" IN ('changeRequest','change-request') AND x."entityId"=cr.id))
 AND EXISTS(SELECT FROM "WhatIfPublicationRef" prior WHERE prior."publicationId"=b."publicationId") ON CONFLICT DO NOTHING;
END $f$;
CREATE OR REPLACE FUNCTION gitsis_revision_carrier_trigger() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
 PERFORM gitsis_bind_revision_carrier(NEW);
 IF NEW.action='CHANGE_REQUEST_CREATE' THEN PERFORM gitsis_revision_impact_scopes(); END IF;
 RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS gitsis_revision_carrier ON "AuditLog";
CREATE CONSTRAINT TRIGGER gitsis_revision_carrier AFTER INSERT ON "AuditLog" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (gitsis_revision_split(NEW.action,NEW."entityType",NEW.field,NEW."oldValue",NEW."newValue",NEW.message)
 OR gitsis_revision_cr_receipt(NEW.action,NEW."entityType",NEW."textId",NEW."newValue",NEW.message))
 EXECUTE FUNCTION gitsis_revision_carrier_trigger();

CREATE OR REPLACE FUNCTION gitsis_revision_impact_scopes() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
 PERFORM gitsis_protect_historical_impacts();
 -- Historical native impacts can already have independent scopes. Their own
 -- receipt, event and summary audit retain every contributing revision proof.
 WITH captured AS (
  SELECT i.*,m."publicationId" AS dependency FROM "ChangeRequestImpact" i JOIN "WhatIfPublicationRef" m
    ON m."projectId"=i."projectId" AND m.kind='revisionChangeRequest'
    AND (EXISTS(SELECT FROM jsonb_array_elements(i.data#>'{sideways,changeRequests}') x WHERE x->>'id'=m."entityId")
      OR EXISTS(SELECT FROM jsonb_array_elements(coalesce(i.data->'origins','[]')||coalesce(i.data->'nodes','[]')) n
       CROSS JOIN LATERAL jsonb_array_elements(n->'changeRequests') x WHERE x->>'id'=m."entityId"))
 ), affected AS (
  SELECT DISTINCT b."publicationId",s."projectId",s.dependency FROM captured s JOIN "WhatIfPublishedArtifact" b ON b."projectId"=s."projectId"
   AND (b."impactId"=s.id OR EXISTS(SELECT FROM "ChangeRequestEvent" e WHERE e.id=b."eventId" AND e."changeRequestId"=s."changeRequestId"
     AND e.action='impact_analysis' AND e.data->>'seq'=s.seq::text AND e.data->>'hash'=s.hash)
    OR EXISTS(SELECT FROM "AuditLog" a WHERE a.id=b."auditId" AND a."entityId"=s."changeRequestId" AND a.action='CHANGE_REQUEST_IMPACT'
      AND a."entityType"='change-request' AND a.field='impactAnalysis' AND starts_with(a."newValue",format('{"seq":%s,"hash":"%s",',s.seq,s.hash))))
 )
 INSERT INTO "WhatIfPublicationRef"("projectId","publicationId",kind,"entityId")
 SELECT DISTINCT a."projectId",a."publicationId",r.kind,r."entityId" FROM affected a JOIN "WhatIfPublicationRef" r ON r."publicationId"=a.dependency AND r.kind='ingestionRevision'
 WHERE a."publicationId"<>a.dependency AND EXISTS(SELECT FROM "WhatIfPublicationRef" old WHERE old."publicationId"=a."publicationId") ON CONFLICT DO NOTHING;
END $f$;
DO $f$ DECLARE a "AuditLog"; BEGIN
 IF EXISTS(SELECT FROM "SystemMigration" WHERE key='ingestion-legacy-output-scope-v2') THEN RETURN; END IF;
 FOR a IN SELECT * FROM "AuditLog" x WHERE gitsis_revision_split(x.action,x."entityType",x.field,x."oldValue",x."newValue",x.message)
 OR gitsis_revision_cr_receipt(x.action,x."entityType",x."textId",x."newValue",x.message) ORDER BY x."createdAt",x.id LOOP
  PERFORM gitsis_bind_revision_carrier(a);
 END LOOP;
 PERFORM gitsis_revision_impact_scopes();
 INSERT INTO "SystemMigration"(key) VALUES('ingestion-legacy-output-scope-v2');
END $f$;

-- Stored snapshots contain totals for an entire clearance bucket. Missing evidence
-- represents an unavailable historic total, independently of every other metric.
CREATE OR REPLACE FUNCTION gitsis_revision_metric_sources(s "MetricSnapshot",lvl integer)
RETURNS text[] LANGUAGE plpgsql STABLE AS $f$
DECLARE ids text[]; at_time timestamp;
BEGIN
 IF s."scopeKey"<>'project' THEN RETURN ARRAY[]::text[]; END IF;
 IF s.metrics ? '_revisionOpenCrScopes' THEN
   SELECT array_agg(DISTINCT r.id) INTO ids FROM jsonb_each(s.metrics->'_revisionOpenCrScopes') labels(k,v)
     CROSS JOIN LATERAL jsonb_array_elements_text(labels.v) r(id) WHERE labels.k::int<=lvl;
 ELSIF EXISTS(SELECT FROM jsonb_each(s.metrics->'byLevel') b(k,v) WHERE b.k::int<=lvl AND (b.v->>'openChangeRequests')::int>0) THEN
   -- Daily jobs insert a missing day. The native manual route also permits retakes
   -- of that day, logged in a separate transaction after the snapshots.
   SELECT greatest(s."createdAt",max(a."createdAt")) INTO at_time FROM "AuditLog" a WHERE a."projectId"=s."projectId"
    AND a.action='METRIC_SNAPSHOT' AND a."entityType"='metrics' AND a."entityId"=s."projectId"
    AND starts_with(a.message,'Ölçüm anlık görüntüsü alındı ('||s.day||',');
   SELECT array_agg(DISTINCT m."publicationId") INTO ids FROM "WhatIfPublicationRef" m
    JOIN "AuditLog" a ON a."projectId"=s."projectId" AND a."entityId"=m."entityId"
    WHERE m."projectId"=s."projectId" AND m.kind='revisionChangeRequest' AND a."createdAt"<=at_time
      AND gitsis_revision_cr_receipt(a.action,a."entityType",a."textId",a."newValue",a.message);
 END IF;
 RETURN COALESCE(ids,ARRAY[]::text[]);
END $f$;

CREATE OR REPLACE FUNCTION gitsis_revision_report_allowed(g "GeneratedReport",uid text,lvl integer) RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT g.kind<>'metrics_xlsx' OR CASE WHEN EXISTS(SELECT FROM "WhatIfPublicationRef" m WHERE m."projectId"=g."projectId" AND m.kind='revisionMetricReport' AND m."entityId"=g.id) THEN
  EXISTS(SELECT FROM "WhatIfPublicationRef" m JOIN "WhatIfPublicationReader" r ON r."publicationId"=m."publicationId"
    WHERE m."projectId"=g."projectId" AND m.kind='revisionMetricReport' AND m."entityId"=g.id AND r."userId"=uid AND r.level=lvl)
 ELSE NOT EXISTS(SELECT FROM "WhatIfPublicationRef" m JOIN "AuditLog" a ON a."projectId"=g."projectId" AND a."entityId"=m."entityId"
   WHERE m."projectId"=g."projectId" AND m.kind='revisionChangeRequest' AND a."createdAt"<=g."createdAt"
    AND gitsis_revision_cr_receipt(a.action,a."entityType",a."textId",a."newValue",a.message)
    AND NOT EXISTS(SELECT FROM "WhatIfPublicationReader" r WHERE r."publicationId"=m."publicationId" AND r."userId"=uid AND r.level=lvl)) END
$f$;

-- ===========================================================================
-- db push ile kurulan şemalarda da 20261219091000 ile aynı bağ kısıtlarını uygula.
DO $links$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"DocumentLink"'::regclass
                 AND conname = 'DocumentLink_custom_name_check') THEN
    ALTER TABLE "DocumentLink"
      ADD CONSTRAINT "DocumentLink_kind_check"
        CHECK ("kind" IN ('satisfies', 'verifies', 'references', 'appendix', 'derived', 'supports', 'other')),
      ADD CONSTRAINT "DocumentLink_distinct_ends" CHECK ("fromDocumentId" <> "toDocumentId"),
      ADD CONSTRAINT "DocumentLink_custom_name_check" CHECK (
        CASE WHEN "kind" = 'other' THEN
          "customName" IS NOT NULL AND char_length("customName") BETWEEN 1 AND 100
          AND "customName" !~ '(^[[:space:]]|[[:space:]]$|[[:cntrl:]])'
          AND "customName" !~ U&'[\2028\2029]'
          AND "customName" ~ U&'[^[:space:]\00A0\00AD\2000-\200F\202A-\202F\2060-\206F\FEFF]'
        ELSE "customName" IS NULL END
      );
  END IF;
END
$links$;
CREATE INDEX IF NOT EXISTS "DocumentLink_appendix_source_idx" ON "DocumentLink" ("projectId", "fromDocumentId")
  WHERE "kind" = 'appendix';

-- Belge haritasi: belge bagi (DocumentLink) denetim satirlari iki uc belgenin
-- YUKSEK etiketini alir ve uc belge yeniden siniflandirilinca yukselir (AGENTS.md:
-- "Link audit events inherit the higher endpoint label ..."). textId "KOD -> KOD"
-- (documentMap.js auditLink); bag silindikten sonra da kodlardan cozulur. Cozulemeyen
-- uc kapali hata alir (5). Belgeye OZEL tipin ("dedicated") denetim satirlari da tipin
-- belgelerinin en yuksek etiketini alir: tip adi belgenin adidir.
-- Tekrar calistirilabilir (CREATE OR REPLACE / DROP IF EXISTS / SystemMigration defteri).
-- ===========================================================================
CREATE OR REPLACE FUNCTION gitsis_document_audit_endpoint_level(pid text, ref text)
RETURNS integer LANGUAGE sql STABLE AS $body$
  SELECT COALESCE(MAX("clearanceLevel"), 5) FROM "Document"
   WHERE "projectId" = pid AND ref IS NOT NULL AND ref <> '' AND (id = ref OR code = ref)
$body$;

CREATE OR REPLACE FUNCTION gitsis_document_link_audit_level(pid text, link_id text, label text)
RETURNS integer LANGUAGE sql STABLE AS $body$
  SELECT GREATEST(
    COALESCE((SELECT GREATEST(f."clearanceLevel", t."clearanceLevel") FROM "DocumentLink" l
                JOIN "Document" f ON f.id = l."fromDocumentId"
                JOIN "Document" t ON t.id = l."toDocumentId"
               WHERE l."projectId" = pid AND l.id = link_id), 1),
    gitsis_document_audit_endpoint_level(pid, split_part(COALESCE(label, ''), ' -> ', 1)),
    gitsis_document_audit_endpoint_level(pid, split_part(COALESCE(label, ''), ' -> ', 2)))
$body$;

CREATE OR REPLACE FUNCTION gitsis_dedicated_type_audit_level(pid text, type_id text)
RETURNS integer LANGUAGE sql STABLE AS $body$
  SELECT MAX(d."clearanceLevel") FROM "DocumentType" t
    JOIN "Document" d ON d."projectId" = t."projectId" AND d."typeKey" = t.key
   WHERE t."projectId" = pid AND t.id = type_id AND t.dedicated
$body$;

CREATE OR REPLACE FUNCTION gitsis_label_audit_document_link() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE lvl integer;
BEGIN
  IF NEW."entityType" = 'document-link' THEN
    NEW."clearanceLevel" := gitsis_document_link_audit_level(NEW."projectId", NEW."entityId", NEW."textId");
  ELSIF NEW."entityType" = 'document-type' AND NEW."entityId" IS NOT NULL THEN
    lvl := gitsis_dedicated_type_audit_level(NEW."projectId", NEW."entityId");
    IF lvl IS NOT NULL THEN NEW."clearanceLevel" := GREATEST(NEW."clearanceLevel", lvl); END IF;
  END IF;
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_label_audit_document_link ON "AuditLog";
CREATE TRIGGER gitsis_label_audit_document_link BEFORE INSERT ON "AuditLog"
  FOR EACH ROW WHEN (NEW."entityType" IN ('document-link', 'document-type'))
  EXECUTE FUNCTION gitsis_label_audit_document_link();

-- Uc belge yukselince: o belgeye dokunan belge bagi denetim satirlari ve belgeye ozel
-- tipinin denetim satirlari yukselir (yalniz yukari; append-only kurali buna izin verir).
CREATE OR REPLACE FUNCTION gitsis_raise_document_link_audit_labels() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  UPDATE "AuditLog" SET "clearanceLevel" = NEW."clearanceLevel"
   WHERE "projectId" = NEW."projectId" AND "entityType" = 'document-link'
     AND "clearanceLevel" < NEW."clearanceLevel"
     AND (split_part(COALESCE("textId", ''), ' -> ', 1) IN (NEW.code, NEW.id)
       OR split_part(COALESCE("textId", ''), ' -> ', 2) IN (NEW.code, NEW.id)
       OR "entityId" IN (SELECT id FROM "DocumentLink"
                          WHERE "fromDocumentId" = NEW.id OR "toDocumentId" = NEW.id));
  UPDATE "AuditLog" SET "clearanceLevel" = NEW."clearanceLevel"
   WHERE "projectId" = NEW."projectId" AND "entityType" = 'document-type'
     AND "clearanceLevel" < NEW."clearanceLevel"
     AND "entityId" IN (SELECT id FROM "DocumentType"
                         WHERE "projectId" = NEW."projectId" AND key = NEW."typeKey" AND dedicated);
  RETURN NEW;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_raise_document_link_audit_labels ON "Document";
CREATE TRIGGER gitsis_raise_document_link_audit_labels AFTER UPDATE OF "clearanceLevel" ON "Document"
  FOR EACH ROW WHEN (NEW."clearanceLevel" > OLD."clearanceLevel")
  EXECUTE FUNCTION gitsis_raise_document_link_audit_labels();

DO $docmapauditlabels$
BEGIN
  IF EXISTS (SELECT 1 FROM "SystemMigration" WHERE key = 'audit-document-link-labels-v1') THEN RETURN; END IF;
  WITH labels AS MATERIALIZED (
    SELECT id, gitsis_document_link_audit_level("projectId", "entityId", "textId") AS level
      FROM "AuditLog" WHERE "entityType" = 'document-link'
    UNION ALL
    SELECT id, gitsis_dedicated_type_audit_level("projectId", "entityId")
      FROM "AuditLog" WHERE "entityType" = 'document-type' AND "entityId" IS NOT NULL
  )
  UPDATE "AuditLog" a SET "clearanceLevel" = l.level FROM labels l
   WHERE a.id = l.id AND l.level IS NOT NULL AND a."clearanceLevel" < l.level;
  INSERT INTO "SystemMigration" (key) VALUES ('audit-document-link-labels-v1');
END
$docmapauditlabels$;

-- ============================================================================
-- Belge onayi (07-belge-onayi-tasarimi): tur kararlarinin gecersizlenmesi ve bekleyen
-- degisiklikler. TEK yakalama noktasi: her icerik yazimi ItemVersion satiri uretir
-- (gitsis_capture_item_version), blok tasima / silme DocumentNode satirinda gorulur.
-- Yazanin transaction'inda calisir. Gecersizlenen karar kimlikleri transaction-yerel
-- `gitsis.round_invalidated` ayarina eklenir; uygulama ayni transaction'in sonunda
-- bildirimleri yazar (documentRounds.flushRoundInvalidationsTx).
--   gitsis.actor          : istegin kullanicisi (projectTx baslangicinda kurulur)
--   gitsis.pending_skip   : 'on' -> bekleyen degisiklik yazilmaz (red / geri cekme geri yuklemesi)
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS "DocumentApprovalRound_open_key"
  ON "DocumentApprovalRound"("documentId") WHERE status = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS "DocumentPendingChange_open_key"
  ON "DocumentPendingChange"("documentId", "itemId", field, kind) WHERE status = 'pending';

-- Belgenin yoneticisi mi: sahip, proje yurutucusu ('pm'), proje teknik yurutucusu ya da Yonetici
-- (uyelik rolu; uye olmayan Yonetici sistem rolu 'yonetici' ile). Proje guard'iyla ayni cozum.
CREATE OR REPLACE FUNCTION gitsis_document_manager(pid text, did text, uid text)
RETURNS boolean LANGUAGE sql STABLE AS $body$
  SELECT uid IS NOT NULL AND (
    EXISTS (SELECT 1 FROM "Document" d WHERE d.id = did AND d."ownerId" = uid)
    OR EXISTS (SELECT 1 FROM "ProjectMember" m JOIN "User" u ON u.id = m."userId"
                WHERE m."projectId" = pid AND m."userId" = uid AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin'
                  AND COALESCE(m."roleKey", u."roleKey") IN ('pm', 'project_technical_lead', 'yonetici'))
    OR (NOT EXISTS (SELECT 1 FROM "ProjectMember" m WHERE m."projectId" = pid AND m."userId" = uid)
        AND EXISTS (SELECT 1 FROM "User" u WHERE u.id = uid AND u."roleKey" = 'yonetici' AND u."isActive")))
$body$;

-- Acik turdaki gecerli 'approve' kararlarini gecersizler; kimlikleri ayara ekler.
CREATE OR REPLACE FUNCTION gitsis_doc_round_invalidate(did text, why text) RETURNS void LANGUAGE plpgsql AS $body$
DECLARE ids text;
BEGIN
  -- Kabul edilen silme onerisi gorunurdu: onaylari yeniden dusurmez (documentRounds.decidePendingTx).
  IF current_setting('gitsis.round_skip', true) = 'on' THEN RETURN; END IF;
  WITH u AS (
    UPDATE "DocumentApprovalDecision" x SET "invalidatedAt" = now(), "invalidatedReason" = why
      FROM "DocumentApprovalRound" r
     WHERE r.id = x."roundId" AND r."documentId" = did AND r.status = 'open'
       AND x.decision = 'approve' AND x."invalidatedAt" IS NULL
    RETURNING x.id)
  SELECT string_agg(id, ',') INTO ids FROM u;
  IF ids IS NOT NULL THEN
    PERFORM set_config('gitsis.round_invalidated',
      COALESCE(NULLIF(current_setting('gitsis.round_invalidated', true), '') || ',', '') || ids, true);
  END IF;
END
$body$;

-- Bekleyen degisikligi yazar / yazarini ekler; deger son kabul edilmis haline donduyse geri cekilir.
CREATE OR REPLACE FUNCTION gitsis_doc_pending(pid text, did text, nid text, itype text, iid text, f text,
  k text, basever integer, baseval jsonb, basepos jsonb, actor text, newval jsonb) RETURNS void
LANGUAGE plpgsql AS $body$
DECLARE p "DocumentPendingChange"%ROWTYPE;
BEGIN
  SELECT * INTO p FROM "DocumentPendingChange"
   WHERE "documentId" = did AND "itemId" = iid AND field = f AND kind = k AND status = 'pending'
   LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    IF (k = 'content' AND p."baseValue" IS NOT DISTINCT FROM newval)
       OR (k = 'moved' AND p."basePosition" IS NOT DISTINCT FROM newval) THEN
      UPDATE "DocumentPendingChange" SET status = 'withdrawn', "decidedAt" = now(), "decidedById" = actor,
             note = 'reverted', "lastAt" = now()
       WHERE id = p.id;
    ELSE
      UPDATE "DocumentPendingChange"
         SET "authorIds" = CASE WHEN actor = ANY("authorIds") THEN "authorIds" ELSE array_append("authorIds", actor) END,
             "lastAt" = now()
       WHERE id = p.id;
    END IF;
    RETURN;
  END IF;
  IF k = 'content' AND baseval IS NOT DISTINCT FROM newval THEN RETURN; END IF;
  INSERT INTO "DocumentPendingChange" (id, "projectId", "documentId", "nodeId", "itemType", "itemId", field, kind,
         "baseVersion", "baseValue", "basePosition", "authorIds", "firstAt", "lastAt", status)
  VALUES (gen_random_uuid()::text, pid, did, nid, itype, iid, f, k, basever, baseval, basepos, ARRAY[actor],
          now(), now(), 'pending');
END
$body$;

-- The operation digest scopes a retry to a project, document, actor, file, mode and opId.
-- No file contents or cached response. Resolve the result under live access on replay.
CREATE TABLE IF NOT EXISTS "RoundTripOperation" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "resultId" TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS "RoundTripOperation_projectId_idx" ON "RoundTripOperation"("projectId");

-- Older manager edits did not touch the pending row. Reconstruct only field
-- transitions, in version order (transaction timestamps can be out of order).
-- A non-author after the tracked edit establishes a new accepted base. If a
-- further tracked edit followed it, keep that edit pending against the new base.
WITH changes AS (
  SELECT p.id, v.version, v.data -> p.field AS value, v."changedBy", v."changedAt",
         v."changedBy" = ANY(p."authorIds") AS author,
         max(v.version) FILTER (WHERE v."changedAt" = p."lastAt") OVER (PARTITION BY p.id) AS last_tracked
    FROM "DocumentPendingChange" p
    JOIN "ItemVersion" v ON v."itemKind" = p."itemType" AND v."itemId" = p."itemId"
      AND v."projectId" = p."projectId" AND v.version > p."baseVersion"
    JOIN "ItemVersion" prev ON prev."itemKind" = v."itemKind" AND prev."itemId" = v."itemId"
      AND prev.version = v.version - 1
   WHERE p.status = 'pending' AND p.kind = 'content'
     AND (prev.data -> p.field) IS DISTINCT FROM (v.data -> p.field)
), edits AS (
  -- When an editor became the owner, the author id alone is ambiguous.
  -- The version and pending timestamps came from now() in the same transaction.
  SELECT c.*, c.author AND (c.last_tracked IS NULL OR c.version <= c.last_tracked) AS tracked
    FROM changes c
), superseding AS (
  SELECT DISTINCT ON (e.id) e.*
    FROM edits e
   WHERE NOT e.tracked AND EXISTS (
     SELECT 1 FROM edits earlier WHERE earlier.id = e.id AND earlier.tracked AND earlier.version < e.version
   )
   ORDER BY e.id, e.version DESC
), decision AS (
  SELECT s.*, ARRAY(SELECT e."changedBy" FROM edits e
                   WHERE e.id = s.id AND e.tracked AND e.version > s.version
                   GROUP BY e."changedBy" ORDER BY min(e.version)) AS authors
    FROM superseding s
)
UPDATE "DocumentPendingChange" p
   SET status = CASE WHEN cardinality(d.authors) = 0 THEN 'withdrawn' ELSE 'pending' END,
       "decidedAt" = CASE WHEN cardinality(d.authors) = 0 THEN d."changedAt" END,
       "decidedById" = CASE WHEN cardinality(d.authors) = 0 THEN d."changedBy" END,
       note = CASE WHEN cardinality(d.authors) = 0 THEN 'superseded' ELSE p.note END,
       "baseValue" = CASE WHEN cardinality(d.authors) > 0 THEN d.value ELSE p."baseValue" END,
       "baseVersion" = CASE WHEN cardinality(d.authors) > 0 THEN d.version ELSE p."baseVersion" END,
       "authorIds" = CASE WHEN cardinality(d.authors) > 0 THEN d.authors ELSE p."authorIds" END
  FROM decision d
 WHERE p.id = d.id AND p.status = 'pending';

-- Migration 51 can leave a pending edit whose author returned to the new
-- accepted value. Only repair complete, attributable sequences of revisions.
-- Use version order even when transaction timestamps are out of order.
WITH history AS (
  SELECT p.id, p."baseVersion", p."baseValue", p."authorIds", p."lastAt",
         v.version, v."changedBy", v."changedAt", v.data -> p.field AS value,
         lag(v.data -> p.field) OVER (PARTITION BY p.id ORDER BY v.version) AS previous,
         count(*) OVER w AS versions, max(v.version) OVER w AS latest,
         bool_and((v.data ? p.field) AND
                  (v.version <> p."baseVersion" OR v.data -> p.field = p."baseValue")) OVER w AS complete
    FROM "DocumentPendingChange" p
    JOIN "ItemVersion" v ON v."projectId" = p."projectId" AND v."itemKind" = p."itemType"
      AND v."itemId" = p."itemId" AND v.version >= p."baseVersion"
   WHERE p.status = 'pending' AND p.kind = 'content' AND p."baseValue" IS NOT NULL
  WINDOW w AS (PARTITION BY p.id)
), changes AS (
  SELECT id, version, "changedBy", "changedAt",
         max(version) FILTER (WHERE value = "baseValue") OVER w AS returned,
         max(version) FILTER (WHERE "changedAt" = "lastAt") OVER w AS tracked,
         max(version) OVER w AS last_edit,
         bool_and(("changedBy" = ANY("authorIds")) IS TRUE) OVER w AS known_authors
    FROM history
   WHERE complete AND versions = latest - "baseVersion" + 1
     AND version > "baseVersion" AND previous IS DISTINCT FROM value
  WINDOW w AS (PARTITION BY id)
), authors AS (
  SELECT id, "changedBy", min(version) AS first_edit
    FROM changes WHERE version > returned
   GROUP BY id, "changedBy"
), resumed AS (
  SELECT id, min(first_edit) AS first_edit, array_agg("changedBy" ORDER BY first_edit) AS authors
    FROM authors GROUP BY id
)
UPDATE "DocumentPendingChange" p
   SET status = CASE WHEN s.id IS NULL THEN 'withdrawn' ELSE 'pending' END,
       "decidedAt" = CASE WHEN s.id IS NULL THEN r."changedAt" END,
       "decidedById" = CASE WHEN s.id IS NULL THEN r."changedBy" END,
       note = CASE WHEN s.id IS NULL THEN 'reverted' ELSE p.note END,
       "baseVersion" = COALESCE(s.first_edit - 1, p."baseVersion"),
       "firstAt" = COALESCE(f."changedAt", p."firstAt"),
       "authorIds" = COALESCE(s.authors, p."authorIds")
  FROM changes r
  LEFT JOIN resumed s ON s.id = r.id
  LEFT JOIN changes f ON f.id = s.id AND f.version = s.first_edit
 WHERE p.id = r.id AND p.status = 'pending' AND r.version = r.returned
   AND r.known_authors AND r.tracked = r.last_edit;

CREATE OR REPLACE FUNCTION gitsis_doc_track_version() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE did text; nid text; prev "ItemVersion"%ROWTYPE; has_prev boolean; actor text; f text; fields text[];
        live boolean;
BEGIN
  IF NEW."itemKind" = 'documentNode' THEN
    did := NEW.data->>'documentId'; nid := NEW."itemId";
  ELSIF NEW."itemKind" = 'requirement' THEN
    SELECT n."documentId", n.id INTO did, nid FROM "DocumentNode" n WHERE n."requirementId" = NEW."itemId" LIMIT 1;
  ELSE
    SELECT n."documentId", n.id INTO did, nid FROM "DocumentNode" n WHERE n."testCaseId" = NEW."itemId" LIMIT 1;
  END IF;
  IF did IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO prev FROM "ItemVersion" v
   WHERE v."itemKind" = NEW."itemKind" AND v."itemId" = NEW."itemId" AND v.version < NEW.version
   ORDER BY v.version DESC LIMIT 1;
  has_prev := FOUND;
  IF has_prev AND prev."contentHash" IS NOT DISTINCT FROM NEW."contentHash" THEN RETURN NULL; END IF;
  IF NOT NEW.cosmetic THEN
    PERFORM gitsis_doc_round_invalidate(did, CASE WHEN has_prev THEN 'content_changed' ELSE 'block_added' END);
  END IF;
  actor := NEW."changedBy";
  IF actor IS NULL OR current_setting('gitsis.pending_skip', true) = 'on' THEN RETURN NULL; END IF;
  SELECT (d."approvalCompletedAt" IS NULL AND d.status <> 'approved') INTO live FROM "Document" d WHERE d.id = did;
  IF live IS NOT TRUE THEN RETURN NULL; END IF;
  IF gitsis_document_manager(NEW."projectId", did, actor) THEN
    -- A direct manager revision is the new accepted value of each changed field.
    -- Never let an older pending decision restore a value from before that revision.
    IF has_prev THEN
      UPDATE "DocumentPendingChange" p
         SET status = 'withdrawn', "decidedAt" = now(), "decidedById" = actor, note = 'superseded'
       WHERE p."documentId" = did AND p."itemId" = NEW."itemId" AND p."itemType" = NEW."itemKind"
         AND p.kind = 'content' AND p.status = 'pending'
         AND (prev.data -> p.field) IS DISTINCT FROM (NEW.data -> p.field);
    END IF;
    RETURN NULL;
  END IF;
  IF NOT has_prev THEN
    IF NEW."itemKind" = 'documentNode' THEN
      PERFORM gitsis_doc_pending(NEW."projectId", did, nid, 'documentNode', nid, 'structure', 'added',
                                 NEW.version, NULL, NULL, actor, NULL);
    END IF;
    RETURN NULL;
  END IF;
  fields := CASE NEW."itemKind"
    WHEN 'requirement' THEN ARRAY['title','description','field','attributes','plannedVerificationMethod','componentId','relatedDocuments']
    WHEN 'testcase' THEN ARRAY['title','description','field','attributes','preconditions','verificationMethod','steps']
    ELSE ARRAY['heading','body','clauseNo','kind'] END;
  FOREACH f IN ARRAY fields LOOP
    IF (prev.data->f) IS DISTINCT FROM (NEW.data->f) THEN
      PERFORM gitsis_doc_pending(NEW."projectId", did, nid, NEW."itemKind", NEW."itemId", f, 'content',
        prev.version, COALESCE(prev.data->f, 'null'::jsonb), NULL, actor, COALESCE(NEW.data->f, 'null'::jsonb));
    END IF;
  END LOOP;
  RETURN NULL;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_doc_track_version ON "ItemVersion";
CREATE TRIGGER gitsis_doc_track_version AFTER INSERT ON "ItemVersion"
  FOR EACH ROW EXECUTE FUNCTION gitsis_doc_track_version();

CREATE OR REPLACE FUNCTION gitsis_doc_track_node() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE actor text; live boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM gitsis_doc_round_invalidate(OLD."documentId", 'block_removed');
    UPDATE "DocumentPendingChange" SET status = 'withdrawn', "decidedAt" = now(), note = COALESCE(note, 'block removed')
     WHERE "documentId" = OLD."documentId" AND "nodeId" = OLD.id AND status = 'pending';
    RETURN NULL;
  END IF;
  IF NEW."documentId" IS DISTINCT FROM OLD."documentId" THEN
    IF EXISTS (SELECT 1 FROM "Document" WHERE id IN (OLD."documentId", NEW."documentId")
                AND (status = 'approved' OR "approvalCompletedAt" IS NOT NULL)) THEN
      RAISE EXCEPTION 'DOCUMENT_APPROVED' USING ERRCODE = '23514';
    END IF;
    PERFORM gitsis_doc_round_invalidate(OLD."documentId", 'block_removed');
    PERFORM gitsis_doc_round_invalidate(NEW."documentId", 'block_added');
    UPDATE "DocumentPendingChange" SET status = 'withdrawn', "decidedAt" = now(), note = COALESCE(note, 'block transferred')
     WHERE "documentId" = OLD."documentId" AND "nodeId" = OLD.id AND status = 'pending';
    actor := NULLIF(current_setting('gitsis.actor', true), '');
    IF actor IS NOT NULL AND current_setting('gitsis.pending_skip', true) IS DISTINCT FROM 'on'
       AND NOT gitsis_document_manager(NEW."projectId", NEW."documentId", actor) THEN
      PERFORM gitsis_doc_pending(NEW."projectId", NEW."documentId", NEW.id, 'documentNode', NEW.id,
        'structure', 'added', NEW.version, NULL, NULL, actor, NULL);
    END IF;
    RETURN NULL;
  END IF;
  IF NEW."parentNodeId" IS NOT DISTINCT FROM OLD."parentNodeId" AND NEW."sortKey" IS NOT DISTINCT FROM OLD."sortKey" THEN
    RETURN NULL;
  END IF;
  PERFORM gitsis_doc_round_invalidate(NEW."documentId", 'block_moved');
  actor := NULLIF(current_setting('gitsis.actor', true), '');
  IF actor IS NULL OR current_setting('gitsis.pending_skip', true) = 'on' THEN RETURN NULL; END IF;
  SELECT (d."approvalCompletedAt" IS NULL AND d.status <> 'approved') INTO live FROM "Document" d WHERE d.id = NEW."documentId";
  IF live IS NOT TRUE OR gitsis_document_manager(NEW."projectId", NEW."documentId", actor) THEN RETURN NULL; END IF;
  PERFORM gitsis_doc_pending(NEW."projectId", NEW."documentId", NEW.id, 'documentNode', NEW.id, 'structure', 'moved',
    NEW.version, NULL, jsonb_build_object('parentNodeId', OLD."parentNodeId", 'sortKey', OLD."sortKey"), actor,
    jsonb_build_object('parentNodeId', NEW."parentNodeId", 'sortKey', NEW."sortKey"));
  RETURN NULL;
END
$body$;
DROP TRIGGER IF EXISTS gitsis_doc_track_node ON "DocumentNode";
CREATE TRIGGER gitsis_doc_track_node AFTER UPDATE OF "documentId", "parentNodeId", "sortKey" OR DELETE ON "DocumentNode"
  FOR EACH ROW EXECUTE FUNCTION gitsis_doc_track_node();

-- Başlık başka dokümana taşınırsa veya türü değişirse ek asıl dokümanda kalır.
CREATE OR REPLACE FUNCTION gitsis_unanchor_file_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "FileIntentLink" SET "headingId" = NULL WHERE "headingId" = OLD.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gitsis_unanchor_file_link ON "DocumentNode";
CREATE TRIGGER gitsis_unanchor_file_link AFTER UPDATE OF "documentId", kind ON "DocumentNode"
FOR EACH ROW WHEN (OLD."documentId" IS DISTINCT FROM NEW."documentId" OR NEW.kind <> 'heading')
EXECUTE FUNCTION gitsis_unanchor_file_link();

-- Project URLs survive renames. Only generate the slug once, scoped to the database.
CREATE OR REPLACE FUNCTION gitsis_project_address() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  stem text;
  candidate text;
  suffix text := '';
  n int := 0;
  k int;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."addressKey" IS NOT NULL THEN
    NEW."addressKey" := OLD."addressKey";
    RETURN NEW;
  END IF;
  stem := trim(both '-' from left(regexp_replace(lower(translate(NEW.name,
    'İIıĞğÜüŞşÖöÇçÂâÎîÛû', 'iiigguussooccaaiiuu') COLLATE "C"), '[^a-z0-9]+', '-', 'g'), 88));
  IF coalesce(stem, '') = '' THEN stem := 'proje'; END IF;
  PERFORM pg_advisory_xact_lock(713862,hashtext(stem));
  candidate := stem;
  WHILE EXISTS(SELECT 1 FROM "Project" WHERE "addressKey" = candidate AND id <> NEW.id) LOOP
    n := n + 1;
    k := n;
    suffix := '';
    WHILE k > 0 LOOP
      suffix := chr(97 + ((k - 1) % 26)) || suffix;
      k := (k - 1) / 26;
    END LOOP;
    candidate := stem || '-' || suffix;
  END LOOP;
  NEW."addressKey" := candidate;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gitsis_set_project_address ON "Project";
CREATE TRIGGER gitsis_set_project_address BEFORE INSERT OR UPDATE OF "addressKey" ON "Project"
FOR EACH ROW EXECUTE FUNCTION gitsis_project_address();

-- A stale tab, import or move must never create a second writable outline.
CREATE OR REPLACE FUNCTION gitsis_office_freeze_outline() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE','UPDATE') THEN
    IF EXISTS (SELECT 1 FROM "Document" WHERE id=OLD."documentId" AND "euroOfficeHash" IS NOT NULL) THEN
      RAISE EXCEPTION 'EURO_OFFICE_NATIVE' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    IF EXISTS (SELECT 1 FROM "Document" WHERE id=NEW."documentId" AND "euroOfficeHash" IS NOT NULL) THEN
      RAISE EXCEPTION 'EURO_OFFICE_NATIVE' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gitsis_office_outline_guard ON "DocumentNode";
CREATE TRIGGER gitsis_office_outline_guard BEFORE INSERT OR DELETE OR UPDATE OF
"documentId","parentNodeId","sortKey","kind","requirementId","testCaseId","heading","body","attributes"
ON "DocumentNode" FOR EACH ROW EXECUTE FUNCTION gitsis_office_freeze_outline();
