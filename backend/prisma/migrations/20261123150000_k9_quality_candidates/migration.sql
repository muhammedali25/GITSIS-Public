-- CreateTable
CREATE TABLE "QualityCandidateFinding" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "documentId" TEXT,
    "ownerKey" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "settingsHash" TEXT NOT NULL,
    "coverageHash" TEXT,
    "aKind" TEXT NOT NULL,
    "aId" TEXT NOT NULL,
    "aVersion" INTEGER NOT NULL,
    "aType" TEXT NOT NULL,
    "aComponent" TEXT,
    "aPlacementId" TEXT,
    "aDocId" TEXT,
    "bKind" TEXT,
    "bId" TEXT,
    "bVersion" INTEGER,
    "bType" TEXT,
    "bComponent" TEXT,
    "bPlacementId" TEXT,
    "bDocId" TEXT,
    "edgeId" TEXT,
    "evidence" JSONB NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityCandidateFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityCandidateDecision" (
    "id" TEXT NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "projectId" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "settingsHash" TEXT NOT NULL,
    "coverageHash" TEXT,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "clearanceLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityCandidateDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QualityCandidateFinding_projectId_documentId_ownerKey_updat_idx" ON "QualityCandidateFinding"("projectId", "documentId", "ownerKey", "updatedAt", "id");

-- CreateIndex
CREATE INDEX "QualityCandidateFinding_projectId_aKind_aId_idx" ON "QualityCandidateFinding"("projectId", "aKind", "aId");

-- CreateIndex
CREATE INDEX "QualityCandidateFinding_projectId_bKind_bId_idx" ON "QualityCandidateFinding"("projectId", "bKind", "bId");

-- CreateIndex
CREATE INDEX "QualityCandidateFinding_projectId_aPlacementId_idx" ON "QualityCandidateFinding"("projectId", "aPlacementId");

-- CreateIndex
CREATE INDEX "QualityCandidateFinding_projectId_bPlacementId_idx" ON "QualityCandidateFinding"("projectId", "bPlacementId");

-- CreateIndex
CREATE INDEX "QualityCandidateFinding_projectId_aDocId_idx" ON "QualityCandidateFinding"("projectId", "aDocId");

-- CreateIndex
CREATE INDEX "QualityCandidateFinding_projectId_bDocId_idx" ON "QualityCandidateFinding"("projectId", "bDocId");

-- CreateIndex
CREATE INDEX "QualityCandidateFinding_projectId_edgeId_idx" ON "QualityCandidateFinding"("projectId", "edgeId");

-- CreateIndex
CREATE UNIQUE INDEX "QualityCandidateFinding_projectId_id_key" ON "QualityCandidateFinding"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "QualityCandidateFinding_projectId_scopeKey_ownerKey_key_key" ON "QualityCandidateFinding"("projectId", "scopeKey", "ownerKey", "key");

-- CreateIndex
CREATE UNIQUE INDEX "QualityCandidateDecision_seq_key" ON "QualityCandidateDecision"("seq");

-- CreateIndex
CREATE INDEX "QualityCandidateDecision_projectId_findingId_settingsHash_s_idx" ON "QualityCandidateDecision"("projectId", "findingId", "settingsHash", "seq");

-- AddForeignKey
ALTER TABLE "QualityCandidateFinding" ADD CONSTRAINT "QualityCandidateFinding_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityCandidateDecision" ADD CONSTRAINT "QualityCandidateDecision_projectId_findingId_fkey" FOREIGN KEY ("projectId", "findingId") REFERENCES "QualityCandidateFinding"("projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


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
