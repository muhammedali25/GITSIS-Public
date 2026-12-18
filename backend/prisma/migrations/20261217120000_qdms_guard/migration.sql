-- Proje işlemleri lockProject ile sıralanır. Ek satır kilidi, işlem bitene
-- kadar aşama ve sahip değişimini de engeller. Proje veya belge FK üzerinden
-- silinmişse alt kayıtların temizlenmesine müdahale edilmez.
CREATE OR REPLACE FUNCTION gitsis_qdms_check(did text, operation text DEFAULT 'content', label_value text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $guard$
DECLARE
  actor text := NULLIF(current_setting('gitsis.actor', true), '');
  state record;
BEGIN
  SELECT d."ownerId", q.stage, q."publisherId", q."baselineId", q."versionLabel",
         (q.pending IS NOT NULL AND q.pending <> 'null'::jsonb) AS has_pending
    INTO state
    FROM "QdmsProcess" q
    JOIN "Document" d ON d.id = q."documentId"
    JOIN "Project" p ON p.id = d."projectId"
   WHERE q."documentId" = did
   FOR SHARE OF q, d;
  IF NOT FOUND THEN RETURN; END IF;

  IF operation = 'legacy' THEN
    RAISE EXCEPTION 'QDMS_MANAGED' USING ERRCODE = '23514';
  END IF;
  -- Baseline önce yazılır, publishing aşaması zaten baselineId gerektirir.
  IF operation = 'label' AND state.stage = 'approved' AND state."baselineId" IS NULL
     AND label_value = state."versionLabel"
     AND actor = state."publisherId" AND NULLIF(current_setting('gitsis.qdms_publish', true), '') = did THEN
    RETURN;
  END IF;
  IF actor IS NULL OR actor IS DISTINCT FROM state."ownerId" THEN
    RAISE EXCEPTION 'QDMS_OWNER_ONLY' USING ERRCODE = '23514';
  END IF;
  -- Süresi dolmuş review/control da içerik aşamasıdır.
  IF state.stage IS NULL OR state.stage NOT IN ('draft', 'review', 'control') THEN
    RAISE EXCEPTION 'QDMS_CONTENT_LOCKED' USING ERRCODE = '23514';
  END IF;
  IF operation = 'transfer' AND state.has_pending THEN
    RAISE EXCEPTION 'QDMS_MANAGED' USING ERRCODE = '23514';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION gitsis_qdms_document() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE operation text := 'content';
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM gitsis_qdms_check(OLD.id);
    RETURN OLD;
  END IF;
  -- Yetki daima eski sahibin. Boş sahip, kimlik değişimi ve klasik onay
  -- geçişleri içerik aşamalarında bile serbest değil.
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW."projectId" IS DISTINCT FROM OLD."projectId"
     OR (NEW."ownerId" IS NULL AND OLD."ownerId" IS NOT NULL)
     OR ROW(NEW.status, NEW."workflowState", NEW."approverIds", NEW."editorIds",
            NEW."approvalSentById", NEW."approvalSentAt", NEW."approvalCompletedAt")
        IS DISTINCT FROM
        ROW(OLD.status, OLD."workflowState", OLD."approverIds", OLD."editorIds",
            OLD."approvalSentById", OLD."approvalSentAt", OLD."approvalCompletedAt") THEN
    operation := 'legacy';
  ELSIF NEW."ownerId" IS DISTINCT FROM OLD."ownerId" THEN
    operation := 'transfer';
  ELSIF NEW."versionLabel" IS DISTINCT FROM OLD."versionLabel"
    AND (to_jsonb(NEW) - ARRAY['versionLabel','updatedAt']) =
        (to_jsonb(OLD) - ARRAY['versionLabel','updatedAt']) THEN
    operation := 'label';
  END IF;
  PERFORM gitsis_qdms_check(OLD.id, operation, NEW."versionLabel");
  RETURN NEW;
END;
$guard$;

CREATE TRIGGER gitsis_qdms_document BEFORE UPDATE OR DELETE ON "Document"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_document();

-- Taşımada hem kaynak hem hedef denetlenir. Karar ve tur kayıtları
-- için belge değiştirilerek klasik onay yasağı aşılamaz.
CREATE OR REPLACE FUNCTION gitsis_qdms_child() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE operation text := TG_ARGV[0];
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM gitsis_qdms_check(OLD."documentId", operation);
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW."documentId" IS DISTINCT FROM OLD."documentId" THEN
    PERFORM gitsis_qdms_check(NEW."documentId", operation);
  END IF;
  IF TG_TABLE_NAME = 'DocumentApprovalDecision' THEN
    -- documentId alanı kararın bağlı olduğu turun FK'sı değildir.
    PERFORM gitsis_qdms_check(r."documentId", 'legacy')
      FROM "DocumentApprovalRound" r WHERE r.id = NEW."roundId";
  END IF;
  RETURN NEW;
END;
$guard$;

CREATE TRIGGER gitsis_qdms_node BEFORE INSERT OR UPDATE OR DELETE ON "DocumentNode"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_child('content');
CREATE TRIGGER gitsis_qdms_pending BEFORE INSERT OR UPDATE OR DELETE ON "DocumentPendingChange"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_child('content');
CREATE TRIGGER gitsis_qdms_round BEFORE INSERT OR UPDATE OR DELETE ON "DocumentApprovalRound"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_child('legacy');
CREATE TRIGGER gitsis_qdms_decision BEFORE INSERT OR UPDATE OR DELETE ON "DocumentApprovalDecision"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_child('legacy');

-- Arşivlenmiş maddeler de yerinde kalır. Prisma'nın deletedAt süzgecini
-- kullanmadan, madde FK'sı silinmeden önce denetle.
CREATE OR REPLACE FUNCTION gitsis_qdms_item_check(kind text, iid text, operation text)
RETURNS void LANGUAGE plpgsql AS $guard$
DECLARE did text;
BEGIN
  IF kind = 'requirement' THEN
    SELECT "documentId" INTO did FROM "DocumentNode" WHERE "requirementId" = iid;
  ELSIF kind = 'testcase' THEN
    SELECT "documentId" INTO did FROM "DocumentNode" WHERE "testCaseId" = iid;
  END IF;
  IF did IS NOT NULL THEN PERFORM gitsis_qdms_check(did, operation); END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION gitsis_qdms_item() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE
  -- Koşum sonucu, türetilmiş durum ve oyların yeniden hesaplanması
  -- içerik değildir. Metin, adımlar, öznitelikler, sürüm ve çöp kutusu dahildir.
  derived text[] := ARRAY['updatedAt','status','verificationStatus','approvalStatus','locked','workflowState'];
BEGIN
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - derived) = (to_jsonb(OLD) - derived) THEN
    RETURN NEW;
  END IF;
  PERFORM gitsis_qdms_item_check(TG_ARGV[0], OLD.id, 'content');
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$guard$;

CREATE TRIGGER gitsis_qdms_item BEFORE UPDATE OR DELETE ON "Requirement"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_item('requirement');
CREATE TRIGGER gitsis_qdms_item BEFORE UPDATE OR DELETE ON "TestCase"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_item('testcase');

-- İlk sorumlu aynı kalsa da diğer sorumlular ve sıraları kaynak özetine dahildir.
CREATE OR REPLACE FUNCTION gitsis_qdms_assignee() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE old_item text; new_item text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_item := to_jsonb(OLD) ->> TG_ARGV[1];
    PERFORM gitsis_qdms_item_check(TG_ARGV[0], old_item, 'content');
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
  new_item := to_jsonb(NEW) ->> TG_ARGV[1];
  IF new_item IS DISTINCT FROM old_item THEN
    PERFORM gitsis_qdms_item_check(TG_ARGV[0], new_item, 'content');
  END IF;
  RETURN NEW;
END;
$guard$;

CREATE TRIGGER gitsis_qdms_assignee BEFORE INSERT OR UPDATE OR DELETE ON "RequirementAssignee"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_assignee('requirement', 'requirementId');
CREATE TRIGGER gitsis_qdms_assignee BEFORE INSERT OR UPDATE OR DELETE ON "TestCaseAssignee"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_assignee('testcase', 'testCaseId');

-- Mevcut oyların silinmesi/sıfırlanması ve gizlilik etiketi yayılımı korunur.
CREATE OR REPLACE FUNCTION gitsis_qdms_vote() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW."entityType", NEW."entityId", NEW."voterId") IS DISTINCT FROM
       ROW(OLD."entityType", OLD."entityId", OLD."voterId") THEN
      PERFORM gitsis_qdms_item_check(OLD."entityType", OLD."entityId", 'legacy');
    ELSIF NEW.decision = 'pending' AND NOT NEW.requested AND NEW.comment IS NULL THEN
      RETURN NEW;
    ELSIF (to_jsonb(NEW) - ARRAY['clearanceLevel','updatedAt']) =
          (to_jsonb(OLD) - ARRAY['clearanceLevel','updatedAt']) THEN
      RETURN NEW;
    END IF;
  END IF;
  PERFORM gitsis_qdms_item_check(NEW."entityType", NEW."entityId", 'legacy');
  RETURN NEW;
END;
$guard$;

CREATE TRIGGER gitsis_qdms_vote BEFORE INSERT OR UPDATE ON "Approval"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_vote();

-- Süreç kaydını silmek veya başka belgeye taşımak korumayı kaldıramaz.
-- Document.id FK'sının ON DELETE CASCADE işlemi sırasında belge artık yoktur.
CREATE OR REPLACE FUNCTION gitsis_qdms_keep_process() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF TG_OP = 'DELETE' OR NEW."documentId" IS DISTINCT FROM OLD."documentId"
     OR NEW."projectId" IS DISTINCT FROM OLD."projectId" THEN
    IF EXISTS (SELECT 1 FROM "Document" WHERE id = OLD."documentId") THEN
      RAISE EXCEPTION 'QDMS_MANAGED' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$guard$;

CREATE TRIGGER gitsis_qdms_keep_process BEFORE DELETE OR UPDATE OF "documentId", "projectId" ON "QdmsProcess"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_keep_process();

-- Check the wall clock at INSERT, not the transaction start timestamp. A queued
-- request may have crossed the cutoff while waiting for the project lock.
CREATE OR REPLACE FUNCTION gitsis_qdms_comment() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE
  actor text := NULLIF(current_setting('gitsis.actor', true), '');
  state record;
BEGIN
  SELECT q.stage, q."deadlineAt", q.pending, q."reviewerIds", q."controllerIds", d."ownerId"
    INTO state FROM "QdmsProcess" q
    JOIN "Document" d ON d.id = q."documentId" AND d."projectId" = q."projectId"
   WHERE q."documentId" = NEW."documentId" FOR SHARE OF q, d;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QDMS_MANAGED' USING ERRCODE = '23514';
  END IF;
  NEW."createdAt" := clock_timestamp() AT TIME ZONE 'UTC';
  IF actor IS NULL OR actor IS DISTINCT FROM NEW."userId" OR actor = state."ownerId"
     OR NEW.stage IS DISTINCT FROM state.stage OR state.pending IS NOT NULL
     OR state."deadlineAt" IS NULL OR NEW."createdAt" >= state."deadlineAt"
     OR NOT COALESCE(CASE state.stage
         WHEN 'review' THEN actor = ANY(state."reviewerIds")
         WHEN 'control' THEN actor = ANY(state."controllerIds")
         ELSE false END, false) THEN
    RAISE EXCEPTION 'QDMS_COMMENT_CLOSED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$guard$;

CREATE TRIGGER gitsis_qdms_comment BEFORE INSERT ON "QdmsComment"
  FOR EACH ROW EXECUTE FUNCTION gitsis_qdms_comment();
