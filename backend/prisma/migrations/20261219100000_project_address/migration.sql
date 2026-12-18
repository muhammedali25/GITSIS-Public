BEGIN;
ALTER TABLE "Project" ADD COLUMN "addressKey" TEXT;
CREATE UNIQUE INDEX "Project_addressKey_key" ON "Project"("addressKey");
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

DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN SELECT id FROM "Project" WHERE "addressKey" IS NULL ORDER BY "createdAt", id LOOP
    UPDATE "Project" SET "addressKey" = NULL WHERE id = p.id;
  END LOOP;
END $$;
COMMIT;
