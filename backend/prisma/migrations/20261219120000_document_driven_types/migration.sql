-- Project item types are fixed. DocumentLink, never an item class, supplies direction.
-- Run once with writers stopped. This file owns its transaction (including guard DDL).
BEGIN;
SET LOCAL lock_timeout = '15s';

-- Same advisory lock as lockProject(). Prevent a new project or role change
-- from slipping between mapping, access checks and model publication.
LOCK TABLE "Project" IN SHARE ROW EXCLUSIVE MODE;
DO $locks$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(id)) FROM "Project" ORDER BY id;
END
$locks$;
LOCK TABLE "Requirement", "TestCase", "ItemType", "LinkRule", "DocumentType" IN ACCESS EXCLUSIVE MODE;
LOCK TABLE "LinkType", "Workflow", "NavItem", "SavedView", "IntegrationBinding",
  "DoorsMappingProfile", "SystemRole", "User", "ProjectMember" IN SHARE ROW EXCLUSIVE MODE;

-- Resolve custom keys from the owning project's model, not by matching words
-- in titles, JSON documents, or identifiers. Include unseeded and trashed rows.
CREATE TEMP TABLE _dd_defaults (
  kind text PRIMARY KEY, key text UNIQUE, component text, tr text, en text,
  prefix text, icon text, color text, rank integer
) ON COMMIT DROP;
INSERT INTO _dd_defaults VALUES
  ('requirement', 'Requirement', 'req-system', 'Gereksinim', 'Requirement', 'REQ', 'requirement', 'indigo', 10),
  ('test', 'Test', 'test-system', 'Test', 'Test', 'TC', 'test', 'emerald', 20),
  ('glossary', 'glossary', 'glossary', 'Sözlük Terimi', 'Glossary Term', 'GLO', 'glossary', 'slate', 200);

CREATE TEMP TABLE _dd_keys (
  pid text, old_key text, new_key text NOT NULL, old_component text,
  PRIMARY KEY (pid, old_key)
) ON COMMIT DROP;
INSERT INTO _dd_keys
  SELECT i."projectId", i.key, d.key, i."permissionComponent"
  FROM "ItemType" i JOIN _dd_defaults d ON d.kind = i.kind;

-- Version-zero projects have no ItemType rows. These names are only migration
-- inputs. A project's explicit binding always wins over the historical default.
INSERT INTO _dd_keys
  SELECT p.id, k.old_key, k.new_key, k.component FROM "Project" p CROSS JOIN (VALUES
    ('Requirement','Requirement','req-system'), ('Test','Test','test-system'), ('glossary','glossary','glossary'),
    ('User Requirement','Requirement','req-user'), ('System Requirement','Requirement','req-system'),
    ('Software Requirement','Requirement','req-subsystem'), ('Hardware Requirement','Requirement','req-subsystem'),
    ('Subsystem Requirement','Requirement','req-subsystem'), ('Sub-system Requirement','Requirement','req-subsystem'),
    ('subsystem-requirement','Requirement','req-subsystem'), ('Interface Requirement','Requirement','req-system'),
    ('interface-requirement','Requirement','req-system'), ('Acceptance Test','Test','test-acceptance'),
    ('System Test','Test','test-system'), ('Sub-system Test','Test','test-subsystem'),
    ('Subsystem Test','Test','test-subsystem')
  ) k(old_key,new_key,component)
  ON CONFLICT DO NOTHING;

CREATE TEMP TABLE _dd_used ON COMMIT DROP AS
  SELECT DISTINCT "projectId" AS pid, type AS old_key, 'Requirement'::text AS new_key FROM "Requirement"
  UNION ALL
  SELECT DISTINCT "projectId", type, 'Test' FROM "TestCase";
INSERT INTO _dd_keys (pid, old_key, new_key)
  SELECT pid, old_key, new_key FROM _dd_used ON CONFLICT DO NOTHING;

DO $preflight$
BEGIN
  IF EXISTS (SELECT FROM "ItemType" i LEFT JOIN _dd_defaults d ON d.kind = i.kind
             WHERE d.kind IS NULL OR (i.key IN ('Requirement','Test','glossary') AND i.key <> d.key))
    OR EXISTS (SELECT FROM _dd_used u JOIN _dd_keys k USING (pid, old_key) WHERE k.new_key <> u.new_key)
  THEN RAISE EXCEPTION 'Ambiguous item type identity. Resolve conflicting kinds before migration.'; END IF;

  -- Never turn a partial read grant into access to previously hidden rows.
  -- No changes to membership, roles, frozen permission components or clearance.
  IF EXISTS (
    WITH readers AS (
      SELECT m."projectId" AS pid, coalesce(m."roleKey", u."roleKey") AS role_key
      FROM "ProjectMember" m JOIN "User" u ON u.id = m."userId"
      WHERE u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin'
      UNION
      SELECT p.id, 'yonetici' FROM "Project" p
      WHERE EXISTS (SELECT FROM "User" u WHERE u."roleKey" = 'yonetici' AND u."isActive"
        AND NOT EXISTS (SELECT FROM "ProjectMember" m WHERE m."projectId" = p.id AND m."userId" = u.id))
    )
    SELECT FROM readers a JOIN "SystemRole" r ON r.key = a.role_key AND r."isActive"
      JOIN _dd_used u ON u.pid = a.pid
      JOIN _dd_keys k ON k.pid = u.pid AND k.old_key = u.old_key
      JOIN _dd_defaults d ON d.key = u.new_key
    WHERE r.permissions #>> '{read,enabled}' = 'true'
      AND (r.permissions #> '{read,components}') ? d.component
      AND NOT COALESCE((r.permissions #> '{read,components}') ? k.old_component,
        (r.permissions #> '{read,components}') ?& CASE WHEN u.new_key = 'Requirement'
          THEN ARRAY['req-user','req-system','req-subsystem']
          ELSE ARRAY['test-acceptance','test-system','test-subsystem'] END, false)
  ) THEN
    RAISE EXCEPTION 'A project reader would gain access to restricted items. Review split read grants before migration.';
  END IF;
END
$preflight$;

-- QDMS treats any change of type as an edit. Under the exclusive locks,
-- substitute a stricter guard for this one operation, then restore the exact
-- installed body. Nothing else (including deletion) is allowed in this window.
-- Version and label triggers are column-specific. Do not create a version,
-- recalculate signatures, change timestamps or set a session-wide bypass.
DO $rewrite$
DECLARE
  original text := pg_get_functiondef('gitsis_qdms_item()'::regprocedure);
BEGIN
  EXECUTE $ddl$
    CREATE OR REPLACE FUNCTION gitsis_qdms_item() RETURNS trigger LANGUAGE plpgsql AS $guard$
    BEGIN
      IF TG_OP = 'UPDATE'
        AND ((TG_TABLE_NAME = 'Requirement' AND TG_ARGV[0] = 'requirement' AND NEW.type = 'Requirement')
          OR (TG_TABLE_NAME = 'TestCase' AND TG_ARGV[0] = 'testcase' AND NEW.type = 'Test'))
        AND NEW.type IS DISTINCT FROM OLD.type
        AND (to_jsonb(NEW) - 'type') = (to_jsonb(OLD) - 'type')
      THEN RETURN NEW; END IF;
      RAISE EXCEPTION 'Unexpected change during item type migration' USING ERRCODE = '23514';
    END
    $guard$
  $ddl$;

  UPDATE "Requirement" SET type = 'Requirement' WHERE type IS DISTINCT FROM 'Requirement';
  UPDATE "TestCase" SET type = 'Test' WHERE type IS DISTINCT FROM 'Test';
  EXECUTE original;
END
$rewrite$;

-- Preserve empty configuration arrays (unrestricted/unused), document identities,
-- roles, node kinds, authoring purposes and document-specific ID prefixes.
UPDATE "DocumentType"
SET "reqTypes" = CASE WHEN cardinality("reqTypes") > 0 THEN ARRAY['Requirement'] ELSE "reqTypes" END,
    "testTypes" = CASE WHEN cardinality("testTypes") > 0 THEN ARRAY['Test'] ELSE "testTypes" END
WHERE (cardinality("reqTypes") > 0 AND "reqTypes" <> ARRAY['Requirement'])
   OR (cardinality("testTypes") > 0 AND "testTypes" <> ARRAY['Test']);

-- Remap only known selector fields. Preserve user text, navigation row IDs,
-- custom labels, saved-view queries and every unrelated filter.
UPDATE "NavItem" n SET "typeFilter" = NULL
FROM _dd_keys k WHERE k.pid = n."projectId" AND k.old_key = n."typeFilter" AND k.new_key <> 'glossary';
UPDATE "NavItem" SET "pageKey" = CASE WHEN "pageKey" IN ('req-user','req-subsystem')
  THEN 'req-system' ELSE 'test-system' END
WHERE "pageKey" IN ('req-user','req-subsystem','test-acceptance','test-subsystem');
UPDATE "SavedView" v SET filters = jsonb_set(v.filters, '{type}', to_jsonb(k.new_key), false)
FROM _dd_keys k WHERE k.pid = v."projectId" AND k.old_key = v.filters->>'type'
  AND k.old_key <> k.new_key AND k.new_key <> 'glossary';

-- Preserve document:* and document:<key> selectors, order, and unrelated fields.
CREATE TEMP TABLE _dd_workflow ON COMMIT DROP AS
SELECT w.id, w."projectId" AS pid, w."isActive" AND NOT w."isDefault" AS targeted,
       COALESCE((
         SELECT jsonb_agg(x.selector ORDER BY x.pos) FROM (
           SELECT COALESCE(k.new_key, e.value) AS selector, min(e.ord) AS pos
           FROM jsonb_array_elements_text(w."appliesTo") WITH ORDINALITY e(value,ord)
           LEFT JOIN _dd_keys k ON k.pid = w."projectId" AND k.old_key = e.value AND e.value NOT LIKE 'document:%'
           GROUP BY COALESCE(k.new_key, e.value)
         ) x
       ), '[]'::jsonb) AS selectors
FROM "Workflow" w;
DO $workflow$
BEGIN
  IF EXISTS (
    SELECT FROM _dd_workflow w CROSS JOIN LATERAL jsonb_array_elements_text(w.selectors) s(key)
    WHERE w.targeted AND s.key IN ('Requirement','Test')
    GROUP BY w.pid, s.key HAVING count(*) > 1
  ) OR EXISTS (
    SELECT FROM _dd_workflow m JOIN "Workflow" w ON w.id = m.id JOIN _dd_used u ON u.pid = m.pid
    WHERE m.targeted AND m.selectors ? u.new_key AND NOT (w."appliesTo" ? u.old_key)
  ) THEN
    RAISE EXCEPTION 'Item type merge would change an active workflow assignment. Resolve conflicting workflows first.';
  END IF;
END
$workflow$;
WITH changed AS (
  UPDATE "Workflow" w SET "appliesTo" = m.selectors, version = w.version + 1
  FROM _dd_workflow m WHERE w.id = m.id AND w."appliesTo" IS DISTINCT FROM m.selectors
  RETURNING w."projectId"
)
UPDATE "Project" SET "workflowVersion" = "workflowVersion" + 1 WHERE id IN (SELECT "projectId" FROM changed);

-- Only update typed import settings. External identifiers are opaque. Merging
-- two different destination IDs would send the next push to an arbitrary type.
DO $binding$
BEGIN
  IF EXISTS (
    SELECT FROM "IntegrationBinding" b
    CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(b.mapping->'requirementTypes') = 'object'
       THEN b.mapping->'requirementTypes' ELSE '{}'::jsonb END) e
    GROUP BY b.id HAVING count(DISTINCT e.value) > 1
  ) THEN RAISE EXCEPTION 'Conflicting external requirement type destinations. Resolve the integration mapping first.';
  END IF;
END
$binding$;
UPDATE "IntegrationBinding" b
SET mapping = jsonb_set(b.mapping, '{requirementTypes}', jsonb_build_object('Requirement',
      (SELECT e.value FROM jsonb_each(b.mapping->'requirementTypes') e LIMIT 1))),
    version = version + 1, "updatedAt" = CURRENT_TIMESTAMP
WHERE jsonb_typeof(b.mapping->'requirementTypes') = 'object'
  AND ((b.mapping->'requirementTypes') - 'Requirement') <> '{}'::jsonb;

WITH mapped AS (
  SELECT id,
    CASE WHEN NULLIF(content->>'defaultItemType','') IS NOT NULL
      THEN jsonb_set(content,'{defaultItemType}','"Requirement"') ELSE content END AS base,
    CASE WHEN jsonb_typeof(content->'modules') = 'array' THEN (
      SELECT jsonb_agg(CASE WHEN NULLIF(m.entry->>'itemType','') IS NOT NULL
         THEN jsonb_set(m.entry,'{itemType}','"Requirement"') ELSE m.entry END ORDER BY m.ord)
      FROM jsonb_array_elements(content->'modules') WITH ORDINALITY m(entry,ord)
    ) END AS modules
  FROM "DoorsMappingProfile"
), rewritten AS (
  SELECT id, CASE WHEN modules IS NULL THEN base ELSE jsonb_set(base, '{modules}', modules) END AS content
  FROM mapped
)
UPDATE "DoorsMappingProfile" p SET content = r.content, version = version + 1, "updatedAt" = CURRENT_TIMESTAMP
FROM rewritten r WHERE r.id = p.id AND p.content IS DISTINCT FROM r.content;

-- Reuse one identity per kind. Keep previously generic prefixes and attributes.
-- A subtype's defaults are not valid defaults for every item in the project.
CREATE TEMP TABLE _dd_items ON COMMIT DROP AS
  SELECT DISTINCT ON (i."projectId", i.kind) i.id, i."projectId", i.kind
  FROM "ItemType" i JOIN _dd_defaults d ON d.kind = i.kind
  ORDER BY i."projectId", i.kind, (i.key = d.key) DESC, (i."permissionComponent" = d.component) DESC,
           i."isSystem" DESC, i."isActive" DESC, i.rank, i.id;
DELETE FROM "ItemType" i WHERE NOT EXISTS (SELECT FROM _dd_items k WHERE k.id = i.id);
UPDATE "ItemType" i
SET key = d.key, "nameTr" = d.tr, "nameEn" = d.en, level = 'other', "permissionComponent" = d.component,
    description = CASE WHEN i.key = d.key THEN i.description ELSE '' END,
    "defaultAttributes" = CASE WHEN i.key = d.key THEN i."defaultAttributes" ELSE '{}'::jsonb END,
    prefix = CASE WHEN i.key = d.key THEN i.prefix ELSE d.prefix END,
    rank = CASE WHEN i.key = d.key THEN i.rank ELSE d.rank END,
    icon = CASE WHEN i.key = d.key THEN i.icon ELSE d.icon END,
    color = CASE WHEN i.key = d.key THEN i.color ELSE d.color END,
    "isSystem" = true, "isActive" = CASE WHEN i.key = d.key THEN i."isActive" ELSE true END,
    "updatedAt" = CURRENT_TIMESTAMP
FROM _dd_defaults d WHERE i.kind = d.kind;
INSERT INTO "ItemType" (id, "projectId", key, kind, "nameTr", "nameEn", level, rank, prefix, icon, color,
                        "permissionComponent", "isSystem", "isActive")
SELECT gen_random_uuid()::text, p.id, d.key, d.kind, d.tr, d.en, 'other', d.rank, d.prefix, d.icon, d.color,
       d.component, true, true FROM "Project" p CROSS JOIN _dd_defaults d
ON CONFLICT ("projectId", key) DO NOTHING;

-- Include projects that never materialized their built-in model. Preserve the
-- administrator's existing canonical link labels and activation settings.
-- Custom link rows are historical labels only. No project can activate them
-- or make them participate in hierarchy, verification or suspect propagation.
UPDATE "LinkType"
SET "isActive" = false, "definesTree" = false, "countsAsVerification" = false,
    "suspectOnSourceChange" = false, "suspectOnTargetChange" = false, "updatedAt" = CURRENT_TIMESTAMP
WHERE key NOT IN ('Satisfies', 'Verifies', 'Assigned To');

UPDATE "LinkType" SET "isSystem" = true, "definesTree" = (key = 'Satisfies'),
    "countsAsVerification" = (key = 'Verifies'),
    category = CASE key WHEN 'Satisfies' THEN 'hierarchy' WHEN 'Verifies' THEN 'verification' ELSE 'glossary' END,
    "permissionKey" = CASE key WHEN 'Satisfies' THEN 'link_satisfies'
                             WHEN 'Verifies' THEN 'link_verifies' ELSE 'link_assigned' END
WHERE key IN ('Satisfies', 'Verifies', 'Assigned To');

INSERT INTO "LinkType" (id, "projectId", key, "forwardNameTr", "forwardNameEn", "backwardNameTr", "backwardNameEn",
                        category, "definesTree", "countsAsVerification", "suspectOnSourceChange",
                        "suspectOnTargetChange", "permissionKey", cardinality, rank, "isSystem", description)
SELECT gen_random_uuid()::text, p.id, t.key, t.ftr, t.fen, t.btr, t.ben, t.category, t.tree, t.verifies,
       t.suspect, t.suspect, t.permission_key, t.cardinality::jsonb, t.rank, t.builtin, t.description
FROM "Project" p CROSS JOIN (VALUES
  ('Satisfies','karşılanır','is satisfied by','karşılar','satisfies','hierarchy',
    true,false,true,'link_satisfies','{"treeParentsPerTarget":1}',10,true,''),
  ('Verifies','doğrulanır','is verified by','doğrular','verifies','verification',
    false,true,true,'link_verifies','{}',20,true,''),
  ('Assigned To','terim kullanır','uses term','kullanılır','is used by','glossary',
    false,false,false,'link_assigned','{}',30,true,'')
) t(key,ftr,fen,btr,ben,category,tree,verifies,suspect,permission_key,cardinality,rank,builtin,description)
ON CONFLICT ("projectId", key) DO NOTHING;

-- Consolidate duplicates before updating the unique (project,link,from,to)
-- key. Prefer an already generic rule. Remove all custom rules without
-- rewriting any historical TraceabilityLink or DocumentLink.
CREATE TEMP TABLE _dd_rules ON COMMIT DROP AS
WITH mapped AS (
  SELECT r.*, a.new_key AS src, b.new_key AS dst
  FROM "LinkRule" r
  JOIN _dd_keys a ON a.pid = r."projectId" AND a.old_key = r."fromItemType"
  JOIN _dd_keys b ON b.pid = r."projectId" AND b.old_key = r."toItemType"
  JOIN "LinkType" lt ON lt."projectId" = r."projectId" AND lt.key = r."linkTypeKey"
  WHERE CASE r."linkTypeKey"
    WHEN 'Satisfies' THEN a.new_key = 'Requirement' AND b.new_key = 'Requirement'
    WHEN 'Verifies' THEN a.new_key = 'Requirement' AND b.new_key = 'Test'
    WHEN 'Assigned To' THEN a.new_key = 'Requirement' AND b.new_key = 'glossary'
    ELSE false END
)
SELECT id, src, dst,
       row_number() OVER (PARTITION BY "projectId", "linkTypeKey", src, dst
         ORDER BY ("fromItemType" = src AND "toItemType" = dst) DESC, "isSystem" DESC, rank, id) AS pos,
       CASE WHEN "fromItemType" = src AND "toItemType" = dst THEN allowed
            WHEN "linkTypeKey" IN ('Satisfies','Verifies')
              THEN bool_or(allowed) OVER (PARTITION BY "projectId", "linkTypeKey", src, dst)
            ELSE bool_and(allowed) OVER (PARTITION BY "projectId", "linkTypeKey", src, dst)
       END AS enabled
FROM mapped;
DELETE FROM "LinkRule" r WHERE NOT EXISTS (SELECT FROM _dd_rules m WHERE m.id = r.id AND m.pos = 1);
UPDATE "LinkRule" r
SET "fromItemType" = m.src, "toItemType" = m.dst, allowed = m.enabled,
    "isPrimaryParentRule" = (r."linkTypeKey" = 'Satisfies'),
    "isSystem" = true,
    rank = CASE r."linkTypeKey" WHEN 'Satisfies' THEN 10 WHEN 'Verifies' THEN 20 ELSE 30 END,
    "updatedAt" = CURRENT_TIMESTAMP
FROM _dd_rules m WHERE r.id = m.id AND m.pos = 1;

INSERT INTO "LinkRule" (id, "projectId", "linkTypeKey", "fromItemType", "toItemType",
                        allowed, "isPrimaryParentRule", rank, "isSystem")
SELECT gen_random_uuid()::text, lt."projectId", lt.key, 'Requirement', pair.dst,
       true, lt.key = 'Satisfies', pair.rank, true
FROM "LinkType" lt JOIN (VALUES ('Satisfies','Requirement',10), ('Verifies','Test',20),
  ('Assigned To','glossary',30)) pair(key,dst,rank) ON lt.key = pair.key
ON CONFLICT ("projectId","linkTypeKey","fromItemType","toItemType") DO NOTHING;

-- Protect the live schema against stale clients and non-HTTP imports. Historical
-- versions, audit, signed snapshots, test runs and frozen evidence retain their
-- original values. Never impose these constraints on those tables.
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_generic_type" CHECK (type = 'Requirement');
ALTER TABLE "TestCase" ADD CONSTRAINT "TestCase_generic_type" CHECK (type = 'Test');
ALTER TABLE "ItemType" ADD CONSTRAINT "ItemType_document_driven" CHECK (
  level = 'other' AND "isSystem" AND (
    (kind = 'requirement' AND key = 'Requirement' AND "permissionComponent" = 'req-system')
    OR (kind = 'test' AND key = 'Test' AND "permissionComponent" = 'test-system')
    OR (kind = 'glossary' AND key = 'glossary' AND "permissionComponent" = 'glossary')
  )
);
ALTER TABLE "DocumentType" ADD CONSTRAINT "DocumentType_generic_types" CHECK (
  (cardinality("reqTypes") = 0 OR "reqTypes" = ARRAY['Requirement']) AND
  (cardinality("testTypes") = 0 OR "testTypes" = ARRAY['Test'])
);
ALTER TABLE "LinkType" ADD CONSTRAINT "LinkType_document_driven" CHECK (
  CASE key
    WHEN 'Satisfies' THEN "isSystem" AND "definesTree" AND NOT "countsAsVerification"
      AND category = 'hierarchy' AND "permissionKey" = 'link_satisfies'
    WHEN 'Verifies' THEN "isSystem" AND NOT "definesTree" AND "countsAsVerification"
      AND category = 'verification' AND "permissionKey" = 'link_verifies'
    WHEN 'Assigned To' THEN "isSystem" AND NOT "definesTree" AND NOT "countsAsVerification"
      AND category = 'glossary' AND "permissionKey" = 'link_assigned'
    ELSE NOT "isActive" AND NOT "definesTree" AND NOT "countsAsVerification"
      AND NOT "suspectOnSourceChange" AND NOT "suspectOnTargetChange"
  END
);
ALTER TABLE "LinkRule" ADD CONSTRAINT "LinkRule_document_driven" CHECK (
  "fromItemType" = 'Requirement' AND "isPrimaryParentRule" = ("linkTypeKey" = 'Satisfies')
  AND CASE "linkTypeKey"
    WHEN 'Satisfies' THEN "toItemType" = 'Requirement'
    WHEN 'Verifies' THEN "toItemType" = 'Test'
    WHEN 'Assigned To' THEN "toItemType" = 'glossary'
    ELSE false END
);
UPDATE "Project" SET "dataModelVersion" = "dataModelVersion" + 1;
COMMIT;
