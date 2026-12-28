-- Existing documents keep their exact contents. Only new or explicitly
-- refreshed drafts receive suggested text from the project profile.
ALTER TABLE "Project" ADD COLUMN "systemInfo" JSONB NOT NULL DEFAULT '{}'::jsonb
  CONSTRAINT "Project_systemInfo_object" CHECK (jsonb_typeof("systemInfo") = 'object');
