BEGIN;

-- Both product-tree endpoints must belong to this project, even on a raw write.
CREATE UNIQUE INDEX "Component_projectId_id_interfaces_key" ON "Component" ("projectId", id);
CREATE TABLE "ProjectInterface" (
  id text PRIMARY KEY,
  "projectId" text NOT NULL REFERENCES "Project"(id) ON DELETE CASCADE,
  code varchar(80) NOT NULL CHECK (btrim(code) <> ''),
  name varchar(200) NOT NULL CHECK (btrim(name) <> ''),
  "sourceId" text NOT NULL,
  "targetId" text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('data', 'electrical', 'mechanical')),
  protocol varchar(200) NOT NULL DEFAULT '',
  "messageId" varchar(120) NOT NULL DEFAULT '',
  signal varchar(200) NOT NULL DEFAULT '',
  unit varchar(64) NOT NULL DEFAULT '',
  "periodMs" double precision CHECK ("periodMs" > 0 AND "periodMs" <= 2147483647),
  description varchar(4000) NOT NULL DEFAULT '',
  "documentIds" text[] NOT NULL DEFAULT '{}',
  "requirementIds" text[] NOT NULL DEFAULT '{}',
  "testIds" text[] NOT NULL DEFAULT '{}',
  -- Pending review includes removed associations, never used for document selection.
  "impactDocumentIds" text[] NOT NULL DEFAULT '{}',
  "impactRequirementIds" text[] NOT NULL DEFAULT '{}',
  "impactTestIds" text[] NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "needsReview" boolean NOT NULL DEFAULT false,
  CHECK ("sourceId" <> "targetId"),
  -- A component deletion must not remove an interface. A project deletion removes
  -- both tables' rows in the same transaction, before the deferred check runs.
  FOREIGN KEY ("projectId", "sourceId") REFERENCES "Component" ("projectId", id)
    ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY ("projectId", "targetId") REFERENCES "Component" ("projectId", id)
    ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX "ProjectInterface_project_code_key" ON "ProjectInterface" ("projectId", lower(code));
CREATE INDEX "ProjectInterface_source" ON "ProjectInterface" ("projectId", "sourceId");
CREATE INDEX "ProjectInterface_target" ON "ProjectInterface" ("projectId", "targetId");
CREATE INDEX "ProjectInterface_documents" ON "ProjectInterface" USING gin ("documentIds");

COMMIT;
