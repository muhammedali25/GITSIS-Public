-- Gönderilmiş dokümanda her değişiklik gerekçe ister. Kural uykuda doğar:
-- uygulama aynı işlemde gitsis.reason_rule = '1' yazmadıkça hiçbir davranış değişmez.
-- Eski sürüm bu değeri yazmadığı için geri dönüşte de hiçbir kayıt kilitlenmez.
-- Dosya `db push` ile kurulmuş veritabanında da çalışır ve yinelenebilir.

-- İlk kez gözden geçirmeye gönderildiği an. Geri çekme ve yeni sürüm bu değeri silmez.
ALTER TABLE "QdmsProcess" ADD COLUMN IF NOT EXISTS "submittedAt" TIMESTAMP(3);
-- Yalnız biçim değişikliğini yok sayan içerik parmak izi. Eski koşuları uygulama doldurur.
ALTER TABLE "TestRun" ADD COLUMN IF NOT EXISTS "contentKey" TEXT;

-- Geçmişten doldurma. Tarih sırası: ilk 'review' olayı, klasik onay turu, sürecin açılışı.
-- Yalnız katılımcı seçilmiş taslak gönderilmiş sayılmaz ve boş kalır.
DO $submitted$
DECLARE
  flow record;
  sent timestamp;
BEGIN
  FOR flow IN
    SELECT q."documentId" AS id, q."createdAt" AS opened_at, rev.sent_text,
           LEAST(d."approvalCompletedAt",
                 (SELECT min(r."sentAt") FROM "DocumentApprovalRound" r WHERE r."documentId" = d.id)) AS classic_at
      FROM "QdmsProcess" q
      JOIN "Document" d ON d.id = q."documentId"
      LEFT JOIN LATERAL (
        SELECT true AS sent_before, e.entry ->> 'at' AS sent_text
          FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(q."localReview" -> 'history') = 'array'
                      THEN q."localReview" -> 'history' ELSE '[]'::jsonb END
               ) WITH ORDINALITY AS e(entry, pos)
         WHERE e.entry ->> 'action' = 'review'
         ORDER BY e.pos
         LIMIT 1
      ) rev ON true
     WHERE q."submittedAt" IS NULL
       AND (rev.sent_before
         OR CASE WHEN jsonb_typeof(q."localReview" -> 'round') = 'number'
                 THEN (q."localReview" ->> 'round')::numeric > 0 ELSE false END
         OR q.stage <> 'draft'
         OR d.status = 'approved'
         OR d."approvalCompletedAt" IS NOT NULL
         OR EXISTS (SELECT 1 FROM "DocumentApprovalRound" r WHERE r."documentId" = d.id)
         -- Elle onaylanıp yeniden açılan dokümanda onay alanı boştur, yalnız bu kayıt kalır.
         OR EXISTS (SELECT 1 FROM "AuditLog" a
                     WHERE a."projectId" = d."projectId" AND a."entityId" = d.id AND a.action = 'DOCUMENT_REOPEN'))
  LOOP
    sent := NULL;
    IF flow.sent_text ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' THEN
      BEGIN
        sent := flow.sent_text::timestamptz AT TIME ZONE 'UTC';
      EXCEPTION WHEN data_exception THEN
        -- Okunamayan tek bir tarih güncellemeyi durdurmaz.
        sent := NULL;
      END;
    END IF;
    UPDATE "QdmsProcess"
       SET "submittedAt" = COALESCE(LEAST(sent, flow.classic_at), flow.opened_at)
     WHERE "documentId" = flow.id;
  END LOOP;
END
$submitted$;

-- Kural bu işlemde açık ve gerekçe yazılmamış mı?
CREATE OR REPLACE FUNCTION gitsis_reason_missing() RETURNS boolean LANGUAGE sql STABLE AS $guard$
  SELECT COALESCE(current_setting('gitsis.reason_rule', true), '') = '1'
     AND btrim(COALESCE(current_setting('gitsis.change_reason', true), '')) = ''
$guard$;

-- 20261217120000_qdms_guard içindeki gövde aynen korunur. Yalnız sondaki gerekçe dalı yenidir.
CREATE OR REPLACE FUNCTION gitsis_qdms_check(did text, operation text DEFAULT 'content', label_value text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $guard$
DECLARE
  actor text := NULLIF(current_setting('gitsis.actor', true), '');
  state record;
BEGIN
  SELECT d."ownerId", q.stage, q."publisherId", q."baselineId", q."versionLabel", q."submittedAt",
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
  -- Ölçüt aşama değildir: geri çekilen doküman ve yeni sürüm taslağı da gerekçe ister.
  IF operation = 'content' AND state."submittedAt" IS NOT NULL AND gitsis_reason_missing() THEN
    RAISE EXCEPTION 'QDMS_REASON_REQUIRED' USING ERRCODE = '23514';
  END IF;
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
  -- Yetkilinin ağaç üstü bağı kaldırması. Uygulama tek maddeyi adıyla açar ve hemen kapatır.
  -- Başka bir alan da değişiyorsa istisna yoktur, madde metni kilitli kalır.
  IF TG_OP = 'UPDATE' AND TG_ARGV[0] = 'requirement'
     AND current_setting('gitsis.link_change', true) = OLD.id
     AND (to_jsonb(NEW) - derived - 'parentId') = (to_jsonb(OLD) - derived - 'parentId') THEN
    RETURN NEW;
  END IF;
  PERFORM gitsis_qdms_item_check(TG_ARGV[0], OLD.id, 'content');
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$guard$;

-- Bağlar, ekler ve kapak inceleme özetine girer ama yukarıdaki korumadan geçmez.
-- Burada yalnız gerekçe aranır, sahiplik ve aşama yetkisi uygulamada kalır.
-- Proje veya doküman silinirken alt kayıtların temizlenmesine karışılmaz.
CREATE OR REPLACE FUNCTION gitsis_review_reason(did text) RETURNS void LANGUAGE plpgsql AS $guard$
BEGIN
  IF gitsis_reason_missing() AND EXISTS (
    SELECT 1 FROM "QdmsProcess" q
      JOIN "Document" d ON d.id = q."documentId"
      JOIN "Project" p ON p.id = d."projectId"
     WHERE q."documentId" = did AND q."submittedAt" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'QDMS_REASON_REQUIRED' USING ERRCODE = '23514';
  END IF;
END;
$guard$;

-- İlk değişken 'item' ise ötekiler madde kimliği tutan sütunlardır, 'document' ise doküman kimliği.
CREATE OR REPLACE FUNCTION gitsis_review_relation() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE
  -- Şüphe, gizlilik derecesi, sayaç ve zaman alanları içerik değildir.
  ignored text[] := ARRAY['isSuspect','suspectFromSource','suspectFromTarget','clearanceLevel','revision','updatedAt'];
  old_row jsonb;
  new_row jsonb;
  ids text[];
  did text;
BEGIN
  IF gitsis_reason_missing() THEN
    IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD) - ignored; END IF;
    IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW) - ignored; END IF;
    IF old_row IS DISTINCT FROM new_row THEN
      SELECT array_agg(DISTINCT r.entry ->> c.field) INTO ids
        FROM unnest(ARRAY[old_row, new_row]) AS r(entry)
       CROSS JOIN unnest(TG_ARGV[1:]) AS c(field);
      IF TG_ARGV[0] = 'item' THEN
        SELECT array_agg(DISTINCT n."documentId") INTO ids
          FROM "DocumentNode" n
         WHERE n."requirementId" = ANY(ids) OR n."testCaseId" = ANY(ids);
      END IF;
      FOREACH did IN ARRAY COALESCE(ids, ARRAY[]::text[]) LOOP
        PERFORM gitsis_review_reason(did);
      END LOOP;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$guard$;

DROP TRIGGER IF EXISTS gitsis_review_reason ON "TraceabilityLink";
CREATE TRIGGER gitsis_review_reason
  BEFORE INSERT OR DELETE OR UPDATE OF "fromId", "toId", "type", "rationale" ON "TraceabilityLink"
  FOR EACH ROW EXECUTE FUNCTION gitsis_review_relation('item', 'fromId', 'toId');

DROP TRIGGER IF EXISTS gitsis_review_reason ON "DocumentLink";
CREATE TRIGGER gitsis_review_reason
  BEFORE INSERT OR DELETE OR UPDATE OF "fromDocumentId", "toDocumentId", "kind", "customName", "note" ON "DocumentLink"
  FOR EACH ROW EXECUTE FUNCTION gitsis_review_relation('document', 'fromDocumentId', 'toDocumentId');

DROP TRIGGER IF EXISTS gitsis_review_reason ON "ComponentDocument";
CREATE TRIGGER gitsis_review_reason
  BEFORE INSERT OR DELETE OR UPDATE OF "componentId", "documentId" ON "ComponentDocument"
  FOR EACH ROW EXECUTE FUNCTION gitsis_review_relation('document', 'documentId');

DROP TRIGGER IF EXISTS gitsis_review_reason ON "FileIntentLink";
CREATE TRIGGER gitsis_review_reason
  BEFORE INSERT OR DELETE OR UPDATE OF "documentId", "fileId", "headingId" ON "FileIntentLink"
  FOR EACH ROW EXECUTE FUNCTION gitsis_review_relation('document', 'documentId');

-- Attachment."documentId" kitaplık dosyasıdır. Doküman, ekin maddesinden bulunur.
-- Koşu ve hata eklerinin kimliği hiçbir düğümde olmadığı için onlar kapsam dışı kalır.
DROP TRIGGER IF EXISTS gitsis_review_reason ON "Attachment";
CREATE TRIGGER gitsis_review_reason
  BEFORE INSERT OR DELETE OR UPDATE OF "entityType", "entityId", "documentId", "summary", "invalidatedAt" ON "Attachment"
  FOR EACH ROW EXECUTE FUNCTION gitsis_review_relation('item', 'entityId');

DROP TRIGGER IF EXISTS gitsis_review_reason ON "DocumentWordCover";
CREATE TRIGGER gitsis_review_reason
  BEFORE INSERT OR DELETE OR UPDATE OF "documentId", "wordCover" ON "DocumentWordCover"
  FOR EACH ROW EXECUTE FUNCTION gitsis_review_relation('document', 'documentId');

-- Maddenin hangi dokümanlarda durduğunu proje taraması yapmadan bulmak için. Prisma kısmi
-- dizinleri görmez, bu yüzden schema.prisma içinde yoktur ve sapma denetimi etkilenmez.
CREATE INDEX IF NOT EXISTS "ItemVersion_node_document_idx"
  ON "ItemVersion" ("projectId", (data ->> 'documentId')) WHERE "itemKind" = 'documentNode';
CREATE INDEX IF NOT EXISTS "ItemVersion_node_requirement_idx"
  ON "ItemVersion" ("projectId", (data ->> 'requirementId')) WHERE "itemKind" = 'documentNode';
CREATE INDEX IF NOT EXISTS "ItemVersion_node_test_idx"
  ON "ItemVersion" ("projectId", (data ->> 'testCaseId')) WHERE "itemKind" = 'documentNode';
