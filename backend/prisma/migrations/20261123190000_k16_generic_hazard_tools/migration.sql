-- K16: generic hazard scoring and monotonic discussion/evidence labels.
ALTER TABLE "Hazard"
  ADD COLUMN "fmeaSeverity" INTEGER,
  ADD COLUMN "fmeaOccurrence" INTEGER,
  ADD COLUMN "fmeaDetection" INTEGER;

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
