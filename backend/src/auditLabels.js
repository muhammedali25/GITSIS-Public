// ============================================================================
//  auditLabels.js — Denetim kaydının dökümde okunan adları: işlem, kayıt türü, alan ve değer.
//  Ekranın sözlüğü ön yüzdedir ve sunucu paketinde yer almaz. İşlem ve tür adları onunla
//  birebir aynıdır (frontend/src/i18n/__tests__/auditActions.test.js karşılaştırır).
// ============================================================================
import { LINK_TYPE_LABELS } from './constants.js';
import { richPlainText } from './richText.js';
import { PROJECT_DUTY_NAMES, SYSTEM_ROLE_DEFAULTS } from './systemRoles.js';

const L = (tr, en) => ({ tr, en });

export const ACTION_LABELS = {
  AI_ANALYZE: L('Yapay zekâ analizi', 'AI analysis'),
  AI_ASK: L('Yapay zekâya soruldu', 'AI question'),
  AI_ASSIST: L('Yapay zekâ önerisi', 'AI assistance'),
  AI_REGENERATE: L('Yapay zekâ yeniden üretimi', 'AI regeneration'),
  APPROVAL_CHANGES_VOTE: L('Düzenleme isteği', 'Change request'),
  APPROVAL_COMMENT: L('Oy yorumu', 'Vote comment'),
  APPROVAL_DELEGATE: L('Onay devredildi', 'Approval delegated'),
  APPROVAL_INVITE: L('Onaya davet', 'Invited to approve'),
  APPROVAL_POLICY_UPDATE: L('Onay kuralı güncellendi', 'Approval policy updated'),
  APPROVAL_REJECT_VOTE: L('Ret oyu', 'Rejection vote'),
  APPROVAL_REQUEST: L('Onaya gönderildi', 'Sent for approval'),
  APPROVAL_RESET: L('Onay sıfırlandı', 'Approval reset'),
  APPROVAL_SLOT_DROP: L('Onay yuvası kaldırıldı', 'Approval slot removed'),
  APPROVAL_VOTE: L('Onay oyu', 'Approval vote'),
  APPROVAL_WITHDRAW: L('Oy geri çekildi', 'Vote withdrawn'),
  ASSIGN: L('Atandı', 'Assigned'),
  ATTACHMENT_ADD: L('Ek eklendi', 'Attachment added'),
  ATTACHMENT_INVALIDATE: L('Ek geçersiz sayıldı', 'Attachment invalidated'),
  ATTACHMENT_REMOVE: L('Ek kaldırıldı', 'Attachment removed'),
  ATTRIBUTE_CREATE: L('Öznitelik tanımlandı', 'Attribute created'),
  ATTRIBUTE_DELETE: L('Öznitelik silindi', 'Attribute deleted'),
  ATTRIBUTE_UPDATE: L('Öznitelik güncellendi', 'Attribute updated'),
  AUDIT_EXPORT: L('Geçmiş dışa aktarıldı', 'History exported'),
  AUDIT_OBJECTIVES_LEVELS: L('Amaç seviyeleri değişti', 'Objective levels changed'),
  AUDIT_OBJECTIVES_SEED: L('Hazır amaçlar yüklendi', 'Objectives loaded'),
  AUDIT_OBJECTIVE_ASSESS: L('Amaç değerlendirildi', 'Objective assessed'),
  AUDIT_OBJECTIVE_CREATE: L('Amaç eklendi', 'Objective added'),
  AUDIT_OBJECTIVE_DELETE: L('Amaç silindi', 'Objective deleted'),
  AUDIT_OBJECTIVE_UPDATE: L('Amaç güncellendi', 'Objective updated'),
  AUDIT_PACKAGE_CREATE: L('Denetim paketi istendi', 'Audit package requested'),
  AUDIT_PACKAGE_DOWNLOAD: L('Denetim paketi indirildi', 'Audit package downloaded'),
  AUDIT_PACKAGE_FAILED: L('Denetim paketi üretilemedi', 'Audit package failed'),
  AUDIT_PACKAGE_READY: L('Denetim paketi hazır', 'Audit package ready'),
  AUDIT_PACKAGE_VERIFY: L('Denetim paketi doğrulandı', 'Audit package verified'),
  AUTO_STATUS: L('Otomatik durum', 'Automatic status'),
  AUTO_VERDICT: L('Otomatik test sonucu', 'Automatic verdict'),
  BASELINE_CREATE: L('Kilitli baseline alındı', 'Locked baseline taken'),
  BASELINE_SIGN: L('Baseline imzalandı', 'Baseline signed'),
  BASELINE_SIGNATORY_ADD: L('İmzacı eklendi', 'Signatory added'),
  BASELINE_SIGNATORY_REMOVE: L('İmzacı çıkarıldı', 'Signatory removed'),
  BASELINE_SIGNATURE_ROLES_UPDATE: L('İmza rolleri güncellendi', 'Signature roles updated'),
  BASELINE_SIGNED: L('Baseline imzaları tamamlandı', 'Baseline signatures completed'),
  BASELINE_UPDATE: L('Baseline bilgisi değişti', 'Baseline info changed'),
  BULK_CREATE: L('Toplu oluşturuldu', 'Bulk created'),
  BULK_LINK_CREATED: L('Toplu bağlantı kuruldu', 'Bulk links created'),
  BULK_LINK_UNDONE: L('Toplu bağlantı geri alındı', 'Bulk links undone'),
  BULK_UPDATE: L('Toplu güncellendi', 'Bulk updated'),
  CAPTURE_RULES_ATTACH: L('Yakalama kuralları bağlandı', 'Capture rules attached'),
  CAPTURE_RULES_CREATE: L('Yakalama kuralları eklendi', 'Capture rules created'),
  CAPTURE_RULES_DELETE: L('Yakalama kuralları silindi', 'Capture rules deleted'),
  CAPTURE_RULES_UPDATE: L('Yakalama kuralları güncellendi', 'Capture rules updated'),
  CHANGE_COSMETIC: L('Biçim düzeltmesi', 'Cosmetic change'),
  CHANGE_POLICY_UPDATE: L('Değişiklik kuralı güncellendi', 'Change policy updated'),
  CHANGE_REQUEST_CREATE: L('Değişiklik talebi açıldı', 'Change request created'),
  CHANGE_REQUEST_DECISION: L('Değişiklik talebi kararı', 'Change request decision'),
  CHANGE_REQUEST_DELETE: L('Değişiklik talebi silindi', 'Change request deleted'),
  CHANGE_REQUEST_IMPACT: L('Etki analizi yapıldı', 'Impact analysis run'),
  CHANGE_REQUEST_SCOPE_ADD: L('Talep kapsamına eklendi', 'Added to request scope'),
  CHANGE_REQUEST_SCOPE_REMOVE: L('Talep kapsamından çıkarıldı', 'Removed from request scope'),
  CHANGE_REQUEST_TARGET_UPDATE: L('Talep hedefi güncellendi', 'Request target updated'),
  CHANGE_REQUEST_TARGET_WAIVE: L('Talep hedefi muaf tutuldu', 'Request target waived'),
  CHANGE_REQUEST_TRANSITION: L('Talep durumu değişti', 'Change request transition'),
  CHANGE_REQUEST_UPDATE: L('Değişiklik talebi güncellendi', 'Change request updated'),
  CHANGE_REQUEST_WAIVE: L('Kapanış engeli muaf tutuldu', 'Closing blocker waived'),
  CMS_NUMBER_: L('CMS doküman numarası işlemi', 'CMS document number activity'),
  CMS_NUMBER_ALLOCATED: L('CMS doküman numarası tahsis etti', 'CMS allocated a document number'),
  CMS_NUMBER_PENDING: L(
    'Doküman numarası talebi CMS kararını bekliyor',
    'Document number request awaiting CMS decision',
  ),
  CMS_NUMBER_REJECTED: L('CMS doküman numarası talebini reddetti', 'CMS rejected the document number request'),
  CMS_NUMBER_REQUESTING: L('CMS doküman numarası talebi oluşturuldu', 'CMS document number request created'),
  CMS_NUMBER_USED: L('CMS numarası dokümana bağlandı', 'CMS number assigned to the document'),
  COMMENT_CREATE: L('Yorum eklendi', 'Comment added'),
  COMMENT_DELETE: L('Yorum silindi', 'Comment deleted'),
  COMMENT_UPDATE: L('Yorum düzeltildi', 'Comment edited'),
  COMPLIANCE_UPDATE: L('Uyum güncellendi', 'Compliance updated'),
  CREATE: L('Oluşturuldu', 'Created'),
  DASHBOARD_CREATE: L('Pano oluşturuldu', 'Dashboard created'),
  DASHBOARD_DELETE: L('Pano silindi', 'Dashboard deleted'),
  DASHBOARD_UPDATE: L('Pano güncellendi', 'Dashboard updated'),
  DATA_MODEL_ITEM_TYPE_CREATE: L('Madde türü eklendi', 'Item type added'),
  DATA_MODEL_ITEM_TYPE_DELETE: L('Madde türü silindi', 'Item type deleted'),
  DATA_MODEL_ITEM_TYPE_UPDATE: L('Madde türü güncellendi', 'Item type updated'),
  DATA_MODEL_LINK_TYPE_CREATE: L('Bağlantı türü eklendi', 'Link type added'),
  DATA_MODEL_LINK_TYPE_DELETE: L('Bağlantı türü silindi', 'Link type deleted'),
  DATA_MODEL_LINK_TYPE_UPDATE: L('Bağlantı türü güncellendi', 'Link type updated'),
  DATA_MODEL_PROFILE_APPLY: L('Veri modeli profili uygulandı', 'Data model profile applied'),
  DATA_MODEL_RULE_CREATE: L('Bağlantı kuralı eklendi', 'Link rule added'),
  DATA_MODEL_RULE_DELETE: L('Bağlantı kuralı silindi', 'Link rule deleted'),
  DATA_MODEL_RULE_UPDATE: L('Bağlantı kuralı güncellendi', 'Link rule updated'),
  DEFECT_CREATE: L('Kusur açıldı', 'Defect created'),
  DEFECT_LINK: L('Kusur bağlandı', 'Defect linked'),
  DEFECT_STATUS: L('Kusur durumu değişti', 'Defect status changed'),
  DEFECT_UNLINK: L('Kusur bağlantısı kaldırıldı', 'Defect link removed'),
  DEFECT_UPDATE: L('Kusur güncellendi', 'Defect updated'),
  DELETE: L('Silindi', 'Deleted'),
  DERIVE: L('Türetildi', 'Derived'),
  DOCTYPE_CREATE: L('Doküman türü eklendi', 'Document type added'),
  DOCTYPE_DELETE: L('Doküman türü silindi', 'Document type deleted'),
  DOCTYPE_RESTORE: L('Doküman türü geri yüklendi', 'Document type restored'),
  DOCTYPE_UPDATE: L('Doküman türü güncellendi', 'Document type updated'),
  DOCUMENT_APPROVAL_COMPLETE: L('Doküman onayı tamamlandı', 'Document approval completed'),
  DOCUMENT_APPROVAL_DECISION: L('Doküman onay kararı verildi', 'Document approval decision'),
  DOCUMENT_APPROVAL_DECISION_WITHDRAW: L('Doküman onay kararı geri çekildi', 'Document approval decision withdrawn'),
  DOCUMENT_APPROVAL_INVALIDATED: L(
    'Doküman onayı içerik değişikliğiyle düştü',
    'Document approval invalidated by a change',
  ),
  DOCUMENT_APPROVAL_REMIND: L('Doküman onayı için hatırlatma gönderildi', 'Document approval reminder sent'),
  DOCUMENT_APPROVAL_REQUEST: L('Doküman onaya gönderildi', 'Document sent for approval'),
  DOCUMENT_APPROVAL_RESUBMIT: L('Doküman yeniden incelemeye sunuldu', 'Document resubmitted for review'),
  DOCUMENT_APPROVAL_WITHDRAW: L('Doküman onay turu geri çekildi', 'Document approval round withdrawn'),
  DOCUMENT_APPROVE: L('Doküman toplu onayı', 'Document bulk approval'),
  DOCUMENT_CHANGE_ACCEPT: L('Bekleyen değişiklik kabul edildi', 'Pending change accepted'),
  DOCUMENT_CHANGE_REJECT: L('Bekleyen değişiklik reddedildi', 'Pending change rejected'),
  DOCUMENT_CHANGE_WITHDRAW: L('Bekleyen değişiklik geri çekildi', 'Pending change withdrawn'),
  DOCUMENT_CREATE: L('Doküman oluşturuldu', 'Document created'),
  DOCUMENT_DELETE: L('Doküman silindi', 'Document deleted'),
  DOCUMENT_DOWNLOAD: L('Dosya indirildi', 'Document downloaded'),
  DOCUMENT_DUPLICATE: L('Doküman çoğaltıldı', 'Document duplicated'),
  DOCUMENT_ERROR_REPORT: L('Dokümanda hata bildirildi', 'Document error reported'),
  DOCUMENT_LINK_CREATE: L('Doküman bağlantısı kuruldu', 'Document link created'),
  DOCUMENT_LINK_DELETE: L('Doküman bağlantısı kaldırıldı', 'Document link removed'),
  DOCUMENT_LINK_UPDATE: L('Doküman bağlantısı güncellendi', 'Document link updated'),
  DOCUMENT_OUTLINE_APPEND: L('Dokümana bölüm yapısı eklendi', 'Document outline appended'),
  DOCUMENT_PARTICIPANTS: L('Doküman katılımcıları değiştirildi', 'Document participants changed'),
  DOCUMENT_REOPEN: L('Onaylı doküman yeniden açıldı', 'Approved document reopened'),
  DOCUMENT_RESTORE: L('Doküman geri yüklendi', 'Document restored'),
  DOCUMENT_REVERT: L('Doküman önceki sürüme döndürüldü', 'Document reverted'),
  DOCUMENT_REVIEW_APPROVE: L('Doküman onaylandı', 'Document approved'),
  DOCUMENT_REVIEW_COMMENT: L('Yorum eklendi', 'Comment added'),
  DOCUMENT_REVIEW_CONTROL: L('Kontrole gönderildi', 'Sent for control'),
  DOCUMENT_REVIEW_EDITCOMMENT: L('Yorum düzenlendi', 'Comment edited'),
  DOCUMENT_REVIEW_ACCEPTTIME: L('Ek süre kabul edildi', 'Extension approved'),
  DOCUMENT_REVIEW_DECLINETIME: L('Ek süre reddedildi', 'Extension declined'),
  DOCUMENT_REVIEW_REQUESTTIME: L('Ek süre istendi', 'Extension requested'),
  DOCUMENT_REVIEW_DELEGATECHECK: L('Yorum kontrolü devredildi', 'Comment verification reassigned'),
  DOCUMENT_REVIEW_REJECTFIX: L('Düzeltme yetersiz bulundu', 'Correction rejected'),
  DOCUMENT_REVIEW_REPORTFIX: L('Düzeltme kontrole gönderildi', 'Correction submitted for verification'),
  DOCUMENT_REVIEW_EXTEND: L('Gözden geçirme süresi uzatıldı', 'Review deadline extended'),
  DOCUMENT_REVIEW_FINISH: L('Katılımcı görüşünü tamamladı', 'Participant finished reviewing'),
  DOCUMENT_REVIEW_PARTICIPANTS: L('Katılımcılar güncellendi', 'Participants updated'),
  DOCUMENT_REVIEW_PUBLISH: L('Yayımlandı', 'Published'),
  DOCUMENT_REVIEW_RECHECK: L('Değişiklikler yeniden kontrol edildi', 'Changes rechecked'),
  DOCUMENT_REVIEW_REOPEN: L('Yorum yeniden açıldı', 'Comment reopened'),
  DOCUMENT_REVIEW_RESOLVE: L('Yorum çözüldü', 'Comment resolved'),
  DOCUMENT_REVIEW_RESUBMIT: L('Yeniden gönderildi', 'Sent again'),
  DOCUMENT_REVIEW_RETURN: L('Düzeltme istendi', 'Changes requested'),
  DOCUMENT_REVIEW_REVIEW: L('Gözden geçirmeye gönderildi', 'Sent for review'),
  DOCUMENT_REVIEW_REVISE: L('Yeni taslak açıldı', 'New draft opened'),
  DOCUMENT_REVIEW_SHARECHANGES: L('Değişiklikler katılımcılarla paylaşıldı', 'Changes shared with participants'),
  DOCUMENT_REVIEW_SUBMIT: L('Onaya gönderildi', 'Sent for approval'),
  DOCUMENT_REVIEW_WITHDRAW: L('Doküman geri çekildi', 'Document withdrawn'),
  DOCUMENT_REVISION: L('Doküman revizyonu yüklendi', 'Document revision uploaded'),
  DOCUMENT_REVISION_UNDO: L('Güncelleme geri alındı', 'Update undone'),
  DOCUMENT_UPDATE: L('Doküman güncellendi', 'Document updated'),
  DOCUMENT_UPLOAD: L('Dosya yüklendi', 'Document uploaded'),
  DOORS_EXPORT: L('DOORS dışa aktarımı', 'DOORS export'),
  DOORS_IMPORT: L('DOORS içe aktarımı', 'DOORS import'),
  DOORS_LINK_IDENTITY: L('DOORS kimliği eşlendi', 'DOORS identity linked'),
  DOORS_PROFILE_CREATE: L('DOORS profili eklendi', 'DOORS profile added'),
  DOORS_PROFILE_DELETE: L('DOORS profili silindi', 'DOORS profile deleted'),
  DOORS_PROFILE_UPDATE: L('DOORS profili güncellendi', 'DOORS profile updated'),
  DUPLICATE: L('Kopyalandı', 'Duplicated'),
  DUPLICATE_SUBTREE: L('Alt ağaç kopyalandı', 'Subtree duplicated'),
  EXPORT: L('Dışa aktarıldı', 'Exported'),
  EXPORT_PROFILE_UPDATE: L('Dışa aktarma profili güncellendi', 'Export profile updated'),
  FIELD_CREATE: L('Konu alanı eklendi', 'Subject area added'),
  FIELD_DELETE: L('Konu alanı silindi', 'Subject area deleted'),
  FINDING_CREATE: L('Bulgu açıldı', 'Finding raised'),
  FINDING_DISPOSITION: L('Bulgu karara bağlandı', 'Finding dispositioned'),
  FINDING_REOPEN: L('Bulguya itiraz edildi', 'Finding objected'),
  FINDING_UPDATE: L('Bulgu güncellendi', 'Finding updated'),
  FINDING_VERIFY: L('Bulgu doğrulandı', 'Finding verified'),
  FINDING_WITHDRAW: L('Bulgu geri çekildi', 'Finding withdrawn'),
  HAZARDS_DISABLE: L('Tehlike modülü kapatıldı', 'Hazard module disabled'),
  HAZARDS_ENABLE: L('Tehlike modülü açıldı', 'Hazard module enabled'),
  HAZARD_ASSESS: L('Risk değerlendirildi', 'Risk assessed'),
  HAZARD_CREATE: L('Tehlike eklendi', 'Hazard created'),
  HAZARD_DELETE: L('Tehlike silindi', 'Hazard deleted'),
  HAZARD_FMEA_UPDATE: L('FMEA güncellendi', 'FMEA updated'),
  HAZARD_LINK: L('Tehlike bağlandı', 'Hazard linked'),
  HAZARD_RESTORE: L('Tehlike geri yüklendi', 'Hazard restored'),
  HAZARD_RISK_ACCEPT: L('Risk kabul edildi', 'Risk accepted'),
  HAZARD_SETTINGS_UPDATE: L('Tehlike ayarları güncellendi', 'Hazard settings updated'),
  HAZARD_STATUS: L('Tehlike durumu değişti', 'Hazard status changed'),
  HAZARD_UNLINK: L('Tehlike bağlantısı kaldırıldı', 'Hazard link removed'),
  HAZARD_UPDATE: L('Tehlike güncellendi', 'Hazard updated'),
  IMPORT: L('İçe aktarıldı', 'Imported'),
  IMPORT_BATCH: L('Toplu içe aktarıldı', 'Batch imported'),
  IMPORT_UNDO: L('İçe aktarma geri alındı', 'Import undone'),
  INGEST_COMMIT: L('Dokümandan aktarım onaylandı', 'Document ingestion committed'),
  INGEST_DISCARD: L('Dokümandan aktarım atıldı', 'Document ingestion discarded'),
  INGEST_PROPOSE: L('Dokümandan aktarım önerildi', 'Document ingestion proposed'),
  INTEGRATION_BIND: L('Dış sistem bağlandı', 'Integration bound'),
  INTEGRATION_BIND_UPDATE: L('Dış sistem ayarı güncellendi', 'Integration binding updated'),
  INTEGRATION_BLOCKED: L('Dış aktarım engellendi', 'Integration blocked'),
  INTEGRATION_COMMENT_SENT: L('Dış sisteme yorum gönderildi', 'External comment sent'),
  INTEGRATION_EXTERNAL_STATUS: L('Dış durum alındı', 'External status received'),
  INTEGRATION_JOB_RETRY: L('Dış aktarım yeniden denendi', 'Integration job retried'),
  INTEGRATION_LINKED: L('Dış kayda bağlandı', 'External record linked'),
  INTEGRATION_LINK_REQUESTED: L('Dış bağlantı istendi', 'External link requested'),
  INTEGRATION_UNBIND: L('Dış sistem ayrıldı', 'Integration unbound'),
  INTEGRATION_UNLINK: L('Dış bağlantı kaldırıldı', 'External link removed'),
  INTEGRATION_WP_CREATED: L('Dış iş paketi oluşturuldu', 'Work package created'),
  INTEGRATION_WP_ORPHANED: L('Dış iş paketi sahipsiz kaldı', 'Work package orphaned'),
  INTEGRATION_WP_REQUESTED: L('Dış iş paketi istendi', 'Work package requested'),
  INTERFACE_ACKNOWLEDGE: L('Arayüz değişikliği görüldü', 'Interface change acknowledged'),
  INTERFACE_CREATE: L('Arayüz eklendi', 'Interface added'),
  INTERFACE_DELETE: L('Arayüz silindi', 'Interface deleted'),
  INTERFACE_UPDATE: L('Arayüz güncellendi', 'Interface updated'),
  ITEM_CHANGED: L('Madde değişti', 'Item changed'),
  ITEM_REVERT: L('Önceki sürüme döndürüldü', 'Item reverted'),
  ITEM_REVISION: L('Madde güncellendi', 'Item revised'),
  LINK: L('Bağlantı kuruldu', 'Link added'),
  LINK_UPDATE: L('Bağlantı gerekçesi değiştirildi', 'Link rationale changed'),
  LOCK_BREAK: L('Düzenleme kilidi kaldırıldı', 'Edit lock broken'),
  MAP_ANNOTATION_CREATE: L('Harita notu eklendi', 'Map annotation added'),
  MAP_ANNOTATION_DELETE: L('Harita notu silindi', 'Map annotation deleted'),
  MAP_ANNOTATION_UPDATE: L('Harita notu güncellendi', 'Map annotation updated'),
  MEMBER_ADD: L('Üye eklendi', 'Member added'),
  MEMBER_REMOVE: L('Üye çıkarıldı', 'Member removed'),
  MEMBER_ROLE_CHANGE: L('Üye rolü değişti', 'Member role changed'),
  MERGE: L('Birleştirildi', 'Merged'),
  METRIC_BACKFILL: L('Ölçüm geçmişi dolduruldu', 'Metrics backfilled'),
  METRIC_SNAPSHOT: L('Ölçüm kaydedildi', 'Metrics captured'),
  MIGRATION_DATA_MODEL: L('Veri modeli taşındı', 'Data model migrated'),
  MIGRATION_DOCUMENTS: L('Dokümanlar taşındı', 'Documents migrated'),
  MOVE: L('Taşındı', 'Moved'),
  NODE_ADD: L('Dokümana eklendi', 'Added to document'),
  NODE_CONVERT: L('Madde dönüştürüldü', 'Item converted'),
  NODE_DELETE: L('Dokümandan kaldırıldı', 'Removed from document'),
  NODE_ITEM_TRASHED: L('Dokümandaki madde çöp kutusuna taşındı', 'Document item moved to the trash'),
  NODE_MOVE: L('Dokümanda taşındı', 'Moved in document'),
  NODE_PLACE: L('Dokümana yerleştirildi', 'Placed in document'),
  NODE_PROMOTE: L('Metin maddeye dönüştürüldü', 'Text promoted to item'),
  NODE_REMOVE_PROPOSED: L('İçeriğin kaldırılması önerildi', 'Removal proposed'),
  NODE_RESTORE: L('Kaldırılan içerik geri yüklendi', 'Removed content restored'),
  NODE_TRANSFER: L('Başka dokümana taşındı', 'Moved to another document'),
  NODE_UNFILED_ON_RESTORE: L('Geri yüklenen madde doküman dışında kaldı', 'Restored item left outside the document'),
  NODE_UPDATE: L('Doküman bölümü güncellendi', 'Document section updated'),
  PARTNO_ASSIGN: L('Parça no atandı', 'Part no assigned'),
  PARTNO_CHANGE: L('Parça no değişti', 'Part no changed'),
  PERSONNEL_DELETE: L('Kişi silindi', 'Person deleted'),
  PROFILE_APPLY: L('Doküman profili uygulandı', 'Document profile applied'),
  PROJECT_ACCESS_APPROVE: L('Proje erişimi onaylandı', 'Project access approved'),
  PROJECT_ACCESS_REJECT: L('Proje erişimi reddedildi', 'Project access denied'),
  PROJECT_ACCESS_REQUEST: L('Proje erişimi istendi', 'Project access requested'),
  PROJECT_ARCHIVE: L('Proje arşivlendi', 'Project archived'),
  PROJECT_CLONE: L('Proje içeriğiyle kopyalandı', 'Project copied with content'),
  PROJECT_CLONE_SOURCE: L('Projenin kopyası oluşturuldu', 'Copy of project created'),
  PROJECT_CREATE: L('Proje oluşturuldu', 'Project created'),
  PROJECT_DELETE: L('Proje silindi', 'Project deleted'),
  PROJECT_TEMPLATE_SAVE: L('Proje şablonu kaydedildi', 'Project template saved'),
  PROJECT_UNARCHIVE: L('Proje arşivden çıkarıldı', 'Project restored from archive'),
  PROPOSAL_ACCEPT: L('Öneri kabul edildi', 'Proposal accepted'),
  PROPOSAL_CREATE: L('Öneri açıldı', 'Proposal created'),
  PROPOSAL_PARTIAL: L('Öneri kısmen kabul edildi', 'Proposal partially accepted'),
  PROPOSAL_REJECT: L('Öneri reddedildi', 'Proposal rejected'),
  PROPOSAL_REOPEN: L('Öneri yeniden açıldı', 'Proposal reopened'),
  PROPOSAL_SUPERSEDED: L('Öneri geçersiz kaldı', 'Proposal superseded'),
  PROPOSAL_WITHDRAW: L('Öneri geri çekildi', 'Proposal withdrawn'),
  PURGE: L('Kalıcı silindi', 'Permanently deleted'),
  QDMS_: L('QDMS doküman süreci işlemi', 'QDMS document workflow activity'),
  QDMS_COMMENT: L('QDMS doküman sürecine yorum eklendi', 'Comment added to the QDMS document workflow'),
  QDMS_CONFIRMED: L('QDMS işlemi doğruladı', 'QDMS confirmed the operation'),
  QDMS_PARTICIPANTS: L('QDMS katılımcıları kaydedildi', 'QDMS participants saved'),
  QDMS_PREPARATION_FAILED: L('QDMS onay dosyası hazırlanamadı', 'QDMS approval file preparation failed'),
  QDMS_QUEUED: L('QDMS işlemi sıraya alındı', 'QDMS operation queued'),
  QUALITY_ANALYSIS: L('Kalite analizi', 'Quality analysis'),
  QUALITY_CONSISTENCY_SCAN: L('Tutarlılık taraması', 'Consistency scan'),
  QUALITY_SETTINGS_UPDATE: L('Kalite ayarları güncellendi', 'Quality settings updated'),
  QUALITY_UNWAIVE: L('Kalite muafiyeti kaldırıldı', 'Quality waiver removed'),
  QUALITY_WAIVE: L('Kalite bulgusu muaf tutuldu', 'Quality finding waived'),
  REIMPORT_APPLY: L('Yeniden içe aktarma uygulandı', 'Re-import applied'),
  RENAME: L('Yeniden adlandırıldı', 'Renamed'),
  RESET: L('Sıfırlandı', 'Reset'),
  RESTORE: L('Çöp kutusundan geri yüklendi', 'Restored from trash'),
  REVIEW_CANCEL: L('Gözden geçirme iptal edildi', 'Review cancelled'),
  REVIEW_CLOSE: L('Gözden geçirme kapatıldı', 'Review closed'),
  REVIEW_CREATE: L('Gözden geçirme oluşturuldu', 'Review created'),
  REVIEW_DISPOSITION_START: L('Karara bağlama başladı', 'Disposition started'),
  REVIEW_ITEMS_ADD: L('Gözden geçirmeye madde eklendi', 'Review items added'),
  REVIEW_ITEMS_REMOVE: L('Gözden geçirmeden madde çıkarıldı', 'Review items removed'),
  REVIEW_MODERATOR_CHANGE: L('Moderatör değişti', 'Moderator changed'),
  REVIEW_OPEN: L('Gözden geçirme açıldı', 'Review opened'),
  REVIEW_REMIND: L('Hatırlatma gönderildi', 'Reminder sent'),
  REVIEW_REVIEWER_ADD: L('Gözden geçiren eklendi', 'Reviewer added'),
  REVIEW_REVIEWER_REMOVE: L('Gözden geçiren çıkarıldı', 'Reviewer removed'),
  REVIEW_REVIEWER_REPLACE: L('Gözden geçiren değişti', 'Reviewer replaced'),
  REVIEW_UPDATE: L('Gözden geçirme güncellendi', 'Review updated'),
  REVIEW_VERDICT: L('Gözden geçirme kararı', 'Review verdict'),
  REVIEW_WAIVE: L('Gözden geçiren muaf tutuldu', 'Reviewer waived'),
  ROLE_DELETE: L('Rol silindi', 'Role deleted'),
  ROUNDTRIP_IMPORT: L('Excel’den geri alındı', 'Round-trip import'),
  SCHEDULED_REPORT_CREATE: L('Zamanlanmış rapor eklendi', 'Scheduled report added'),
  SCHEDULED_REPORT_DELETE: L('Zamanlanmış rapor silindi', 'Scheduled report deleted'),
  SCHEDULED_REPORT_RUN: L('Zamanlanmış rapor çalıştırıldı', 'Scheduled report run'),
  SCHEDULED_REPORT_UPDATE: L('Zamanlanmış rapor güncellendi', 'Scheduled report updated'),
  SCOPE_EXTENDED: L('Kapsam genişletildi', 'Scope extended'),
  SEED: L('Başlangıç verisi', 'Seed data'),
  SIGNATURE_FAILED: L('İmza başarısız', 'Signature failed'),
  SNAPSHOT_CREATE: L('Baseline alındı', 'Baseline taken'),
  SNAPSHOT_DELETE: L('Baseline silindi', 'Baseline deleted'),
  SNAPSHOT_PRUNE: L('Eski yedekler silindi', 'Old backups deleted'),
  SNAPSHOT_RESTORE: L('Baseline geri yüklendi', 'Baseline restored'),
  SNAPSHOT_RESTORE_FAILED: L('Geri yükleme başarısız', 'Restore failed'),
  SNAPSHOT_UPDATE: L('Baseline güncellendi', 'Baseline updated'),
  SPLIT: L('Bölündü', 'Split'),
  SUSPECT_CLEAR: L('Şüpheli işareti temizlendi', 'Suspect flag cleared'),
  TEMPLATE_ACTIVATE: L('Doküman şablonu etkinleştirildi', 'Template activated'),
  TEMPLATE_DEACTIVATE: L('Doküman şablonu devre dışı bırakıldı', 'Template deactivated'),
  TEMPLATE_UPLOAD: L('Doküman şablonu yüklendi', 'Template uploaded'),
  TEST_CYCLE_CREATE: L('Test döngüsü eklendi', 'Test cycle added'),
  TEST_CYCLE_STATUS: L('Test döngüsü durumu değişti', 'Test cycle status changed'),
  TEST_CYCLE_UPDATE: L('Test döngüsü güncellendi', 'Test cycle updated'),
  TEST_ENVIRONMENT_CREATE: L('Test ortamı eklendi', 'Test environment added'),
  TEST_ENVIRONMENT_UPDATE: L('Test ortamı güncellendi', 'Test environment updated'),
  TEST_PLAN_CREATE: L('Test planı oluşturuldu', 'Test plan created'),
  TEST_PLAN_ITEMS_ADD: L('Test planına eklendi', 'Added to test plan'),
  TEST_PLAN_ITEMS_REMOVE: L('Test planından çıkarıldı', 'Removed from test plan'),
  TEST_PLAN_UPDATE: L('Test planı güncellendi', 'Test plan updated'),
  TEST_REJECT: L('Test tanımı reddedildi', 'Test definition rejected'),
  TEST_RUN: L('Test koşuldu', 'Test run'),
  THREAD_REOPEN: L('Yorum yeniden açıldı', 'Comment reopened'),
  THREAD_RESOLVE: L('Yorum çözüldü', 'Comment resolved'),
  UNLINK: L('Bağlantı kaldırıldı', 'Link removed'),
  UNLOCK: L('Kilit açıldı', 'Unlocked'),
  UPDATE: L('Güncellendi', 'Updated'),
  VERIFICATION_ACTIVITY_RECORD: L('Doğrulama etkinliği kaydedildi', 'Verification activity recorded'),
  VERIFICATION_TYPE_CREATE: L('Doğrulama türü eklendi', 'Verification type added'),
  VERIFICATION_TYPE_UPDATE: L('Doğrulama türü güncellendi', 'Verification type updated'),
  VIEW_CREATE: L('Görünüm kaydedildi', 'View created'),
  VIEW_DEFAULT: L('Varsayılan görünüm değişti', 'Default view changed'),
  VIEW_DELETE: L('Görünüm silindi', 'View deleted'),
  VIEW_UPDATE: L('Görünüm güncellendi', 'View updated'),
  WHAT_IF_CONVERT: L('Senaryo değişikliğe dönüştürüldü', 'Scenario converted'),
  WHAT_IF_CREATE: L('Senaryo oluşturuldu', 'Scenario created'),
  WHAT_IF_DISCARD: L('Senaryo atıldı', 'Scenario discarded'),
  WORKFLOW_BULK_TRANSITION: L('Toplu durum değişikliği', 'Bulk transition'),
  WORKFLOW_CREATE: L('Yaşam döngüsü eklendi', 'Workflow created'),
  WORKFLOW_DELETE: L('Yaşam döngüsü silindi', 'Workflow deleted'),
  WORKFLOW_MATERIALIZE: L('Yaşam döngüsü uygulandı', 'Workflow materialized'),
  WORKFLOW_TRANSITION: L('Durum değişti', 'Workflow transition'),
  WORKFLOW_UPDATE: L('Yaşam döngüsü güncellendi', 'Workflow updated'),
};

export const ENTITY_LABELS = {
  component: L('Bileşen', 'Component'),
  defect: L('Kusur', 'Defect'),
  document: L('Doküman', 'Document'),
  'document-node': L('Doküman bölümü', 'Document section'),
  documentNode: L('Doküman bölümü', 'Document section'),
  glossary: L('Sözlük', 'Glossary'),
  hazard: L('Tehlike', 'Hazard'),
  link: L('Bağlantı', 'Link'),
  requirement: L('Gereksinim', 'Requirement'),
  snapshot: L('Baseline', 'Baseline'),
  'spec-document': L('Doküman', 'Document'),
  testcase: L('Test', 'Test'),
  testrun: L('Test koşumu', 'Test run'),
};

const FIELD_LABELS = {
  acceptanceId: L('Risk kabulü', 'Risk acceptance'),
  approvalStatus: L('Onay durumu', 'Approval status'),
  assigneeId: L('Atanan', 'Assignee'),
  assignees: L('Atananlar', 'Assignees'),
  attachmentIds: L('Ekler', 'Attachments'),
  attributes: L('Öznitelikler', 'Attributes'),
  body: L('Metin', 'Text'),
  build: L('Yapı sürümü', 'Build'),
  category: L('Kategori', 'Category'),
  causes: L('Nedenler', 'Causes'),
  changeRequestCloseRequiresApproval: L('Talep kapanışı için onay zorunlu', 'Closing a request requires approval'),
  changeRequiresRequest: L('Değişiklik için talep zorunlu', 'Change requires a request'),
  clauseNo: L('Madde numarası', 'Item number'),
  clearanceLevel: L('Gizlilik derecesi', 'Clearance level'),
  closedAt: L('Kapanış zamanı', 'Closed at'),
  code: L('Kod', 'Code'),
  codePrefix: L('Kod ön eki', 'Code prefix'),
  completedAt: L('Bitiş zamanı', 'Completed at'),
  componentId: L('Bileşen', 'Component'),
  configuration: L('Konfigürasyon', 'Configuration'),
  definition: L('Tanım', 'Definition'),
  depth: L('Derinlik', 'Depth'),
  description: L('Açıklama', 'Description'),
  disposition: L('Karar', 'Disposition'),
  effects: L('Etkiler', 'Effects'),
  effortNotes: L('İş yükü notları', 'Effort notes'),
  environmentId: L('Test ortamı', 'Test environment'),
  externalRef: L('Dış başvuru', 'External reference'),
  field: L('Konu alanı', 'Subject area'),
  heading: L('Başlık', 'Heading'),
  implementedAt: L('Uygulanma zamanı', 'Implemented at'),
  implementedBy: L('Uygulayan', 'Implemented by'),
  implementedVersion: L('Uygulanan sürüm', 'Implemented version'),
  incorporatedInBaselineId: L('Değişikliğin girdiği sürüm', 'Version that includes the change'),
  justification: L('Gerekçe', 'Justification'),
  kind: L('Tür', 'Kind'),
  linkSuspect: L('Şüpheli bağlantı', 'Suspect link'),
  locked: L('Kilitli', 'Locked'),
  name: L('Ad', 'Name'),
  originFindingId: L('Kaynak bulgu', 'Source finding'),
  originKind: L('Talebin kaynağı', 'Source of the request'),
  originRef: L('Kaynak başvurusu', 'Source reference'),
  originTestRunId: L('Kaynak test koşumu', 'Source test run'),
  ownerId: L('Sahip', 'Owner'),
  parentDocumentId: L('Üst doküman', 'Parent document'),
  parentId: L('Üst madde', 'Parent item'),
  partNo: L('Parça No', 'Part No'),
  phase: L('Evre', 'Phase'),
  plannedEnd: L('Planlanan bitiş', 'Planned end'),
  plannedStart: L('Planlanan başlangıç', 'Planned start'),
  plannedVerificationMethod: L('Planlanan doğrulama yöntemi', 'Planned verification method'),
  preconditions: L('Ön koşullar', 'Preconditions'),
  priority: L('Öncelik', 'Priority'),
  proposalId: L('Değişiklik önerisi', 'Change proposal'),
  raisedAgainstBaselineId: L('Talebin açıldığı sürüm', 'Version when raised'),
  relatedDocuments: L('İlgili dokümanlar', 'Related documents'),
  remark: L('Açıklama notu', 'Remark'),
  resolution: L('Çözüm', 'Resolution'),
  responsibleId: L('Sorumlu', 'Responsible'),
  riskNotes: L('Risk notları', 'Risk notes'),
  safetyLevel: L('Emniyet seviyesi', 'Safety level'),
  severity: L('Önem', 'Severity'),
  sourceDocumentId: L('Kaynak dosya', 'Source file'),
  sourceQuote: L('Kaynak alıntısı', 'Source quote'),
  startedAt: L('Başlama zamanı', 'Started at'),
  status: L('Durum', 'Status'),
  steps: L('Adımlar', 'Steps'),
  suspectMaxDepth: L('En çok kaç bağlantı uzağa', 'Maximum number of links away'),
  suspectPropagation: L('Bağlı kayıtları işaretleme', 'Marking linked records'),
  term: L('Terim', 'Term'),
  text: L('Metin', 'Text'),
  title: L('Başlık', 'Title'),
  type: L('Tip', 'Type'),
  verdict: L('Gözden geçirme kararı', 'Verdict'),
  verificationMethod: L('Doğrulama yöntemi', 'Verification method'),
  verificationStatus: L('Doğrulama durumu', 'Verification status'),
  version: L('Sürüm', 'Version'),
  versionLabel: L('Sürüm etiketi', 'Version label'),
  waivedAt: L('Muafiyet zamanı', 'Waived at'),
  waivedBy: L('Muaf tutan', 'Waived by'),
  waivedReason: L('Muafiyet gerekçesi', 'Waiver reason'),
};
/** Ekranda da kendi adıyla yazılan alanlar. */
const EXTRA_FIELDS = {
  documentNumber: L('Doküman numarası', 'Document number'),
  stockNumber: L('Stok numarası', 'Stock number'),
  documents: L('Dokümanlar', 'Documents'),
  roleKey: L('Rol', 'Role'),
  editorIds: L('Yazarlar', 'Authors'),
  approverIds: L('Onaylayanlar', 'Approvers'),
  workflowState: L('Durum', 'Status'),
  wordCover: L('Kapak bilgileri', 'Cover details'),
  euroOfficeHash: L('Dosya içeriği', 'File content'),
  text_id: L('Kod', 'Code'),
  parentNodeId: L('Bölüm', 'Section'),
  sortKey: L('Sıra', 'Order'),
};

const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : null);
const TEXT_ENTITIES = new Set(['requirement', 'testcase', 'change-proposal']);

export const actionName = (code, lang = 'tr') =>
  own(ACTION_LABELS, code)?.[lang] ?? (lang === 'en' ? `Other action (${code})` : `Diğer işlem (${code})`);

export const entityName = (type, lang = 'tr') => own(ENTITY_LABELS, type)?.[lang] ?? type ?? '';

/** Virgüllü alan listesi de verilebilir. Gereksinim ve testte `description` maddenin metnidir. */
export function fieldName(field, lang = 'tr', entityType = null) {
  return String(field ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((f) => {
      if (f.startsWith('attributes.')) return `${lang === 'en' ? 'Attribute' : 'Öznitelik'}: ${f.slice(11)}`;
      if (f === 'description' && TEXT_ENTITIES.has(entityType)) return FIELD_LABELS.text[lang];
      return (own(EXTRA_FIELDS, f) ?? own(FIELD_LABELS, f))?.[lang] ?? f;
    })
    .join(', ');
}

const WARNINGS = {
  UNAPPROVED_ITEMS: 'madde onaylı değil',
  OPEN_BLOCKING_FINDINGS: 'açık engelleyici / önemli bulgu',
  SUSPECT_LINKS: 'şüpheli bağlantı',
};
const DOCUMENT_LINKS = { satisfies: 'Karşılar', verifies: 'Doğrular', references: 'Atıf yapar' };
const ROLES = { ...Object.fromEntries(SYSTEM_ROLE_DEFAULTS.map((r) => [r.key, r.name])), ...PROJECT_DUTY_NAMES };
const linkName = (key) => own(LINK_TYPE_LABELS, key)?.tr ?? own(DOCUMENT_LINKS, key) ?? key;
const roleName = (key) => own(ROLES, key) ?? key;
const ID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';

// [kalıp, eşleşen bölümün yeni metni]. Her kalıp sunucunun sabit cümlesine bağlıdır, bu yüzden
// kullanıcının yazdığı ada, yoruma ve gerekçeye dokunmaz. Ekrandaki karşılıkları
// frontend/src/utils/serverText.js dosyasındadır.
const MESSAGE_RULES = [
  // Bağlantı türü
  [
    /^((?:Bağ(?:lantı)? (?:kuruldu|kaldırıldı|koparıldı)|(?:Doküman|Belge) bağlantısı (?:kuruldu|güncellendi|kaldırıldı|geri yüklendi)|Bağlantı gerekçesi (?:güncellendi|kaldırıldı)|Toplu işlem (?:bağı|bağlantısı) geri alındı)(?: \([^«]*\))?: [^«]+)«([^»]+)»/,
    (m) => `${m[1].replace('birincil Satisfies', `birincil ${linkName('Satisfies')}`)}«${linkName(m[2])}»`,
  ],
  [
    /^(Şüpheli (?:bağ(?:lantı)? temizlendi|(?:bağın|bağlantının) nedeni temizlendi \(\d+\)|işareti kalktı, içerik eski haline döndü): \S+(?: -> \S+)? \()([^,()]+)(?=[,)])/,
    (m) => m[1] + linkName(m[2]),
  ],
  [
    /^(Şüpheli bağ(?:lantı)? temizlendi: \S+ \([^()]*, yön: )(source|target|both)(?=\)\.)/,
    (m) => m[1] + { source: 'kaynak', target: 'hedef', both: 'iki yön' }[m[2]],
  ],
  [
    /^(Türetme .*? kaynaktan \d+ )(\w+)( -> .* \d+ )Satisfies(?= bağlantısı kuruldu\.)/s,
    (m) => m[1] + (m[2] === 'Requirement' ? entityName('requirement') : m[2]) + m[3] + linkName('Satisfies'),
  ],
  // Kayıt türü
  [
    /^((?:Yorum zinciri açıldı|Yoruma yanıt|Yorum düzeltildi|Yorum silindi) \()(\w+)(?= )/,
    (m) => m[1] + entityName(m[2]),
  ],
  [
    /^((?:Ek eklendi: .* |Ek kaldırıldı |Yeni öznitelik tanımlandı: ".*" )\()(\w+)(?=\)\.$)/s,
    (m) => m[1] + entityName(m[2]),
  ],
  [/^(Yeni gereksinim[^"]*".*" \()Requirement(?=\)(?:\.| — ))/s, (m) => m[1] + entityName('requirement')],
  // Gözden geçirenin rolü
  [/^(Gözden geçiren kararı \([A-Z]+-\d+, )([\w-]+)(?=\): )/, (m) => m[1] + roleName(m[2])],
  [
    /^(Gözden geçiren (?:eklendi|muaf tutuldu|değişti|açık kampanyadan çıkarıldı) \([A-Z]+-\d+\): .* \()([\w-]+)(?=\)(?:\.$|; ))/,
    (m) => m[1] + roleName(m[2]),
  ],
  [
    /^(Gözden geçiren güncellendi \([A-Z]+-\d+\): .* -> )([\w-]+)(?=(?: \(zorunlu\))?\.$)/,
    (m) => m[1] + roleName(m[2]),
  ],
  // Kilitlenen sürümün uyarıları
  [
    /^(Belge baseline’ı alındı: .* madde\)\. Uyarılar: )(\w+=\d+(?:, \w+=\d+)*)(?=\.$)/s,
    (m) =>
      m[1] + m[2].replace(/(\w+)=(\d+)/g, (raw, code, n) => (own(WARNINGS, code) ? `${n} ${WARNINGS[code]}` : raw)),
  ],
  // Okuyana bir şey söylemeyen anahtarlar: yer ve sıra, sayfa, tip, içe aktarma ve işlem numarası
  [/^(Doküman düğümü taşındı \([^,()]+), [^()]*(?=\))/, (m) => m[1]],
  [/^(Görünüm (?:kaydedildi|güncellendi|silindi): ".*") \([\w.:-]+\)(?=\.$)/s, (m) => m[1]],
  [/^(Doküman tipi (?:eklendi(?: \(dokümana özel\))?|silindi): .*) \([a-z0-9][a-z0-9-]*\)(?=\.$)/s, (m) => m[1]],
  [/^(Tablodan içe (?:alındı|aktarma): .*) \[ice alma [0-9a-f]{8}\]$/s, (m) => m[1]],
  [
    new RegExp(
      `^((?:İçe aktarma|Güncelleme geri alındı|Dokümana özel tip kaldırıldı|Belge maddelerinden toplu|Türetme|Tablodan toplu)[^"“[]*?) \\[${ID}\\]`,
    ),
    (m) => m[1],
  ],
  [new RegExp(`^((?:Onaylandı|Reddedildi|Düzenleme istendi): .* \\[Toplu işlem): ${ID}(?=\\]$)`, 's'), (m) => m[1]],
];
const MEMBER_ACTION = /^MEMBER_/;

/** Kayıttaki açıklama, iç kodları okunur adla. Bilinmeyen kod olduğu gibi kalır. */
export function messageText(message, action) {
  let text = String(message ?? '');
  // Rolün adı zaten yazılıdır, ayraçtaki anahtarı yazılmaz. Tırnak içindeki ad ve ardındaki kullanıcı adı kalır.
  if (MEMBER_ACTION.test(action ?? ''))
    return text.replace(/("[^"]*"(?: \([^()]*\))?)| \([a-z][a-z0-9_]*\)(?= ->|\)?\.)/g, (_all, person) => person ?? '');
  for (const [re, to] of MESSAGE_RULES) {
    const m = re.exec(text);
    if (m) text = to(m) + text.slice(m[0].length);
  }
  return text;
}

/** Excel hücresinin sınırı 32.767 karakterdir. */
export const VALUE_MAX = 32000;
const UUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;
const HASH = /\b(?:sha\d+:)?[0-9a-f]{40,128}\b/gi;
const PERSON = /^(?:ownerId|assigneeId|assignees|responsibleId|requesterId|approvedBy|editorIds|approverIds|actor)$/;

/** Yalnız eşleştirme için yazılan alanlar okuyana bir şey söylemez. */
const TECHNICAL = new Set(['id', 'nodeId', 'parentNodeId', 'sortKey', 'requirementId', 'testCaseId', 'batchId']);

const parsed = (raw) => {
  if (typeof raw !== 'string' || !/^\s*[[{]/.test(raw)) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
};

/** Değerde geçen kişi kimlikleri. Adları tek sorguyla çözmek için. */
export function personIds(row) {
  const ids = [];
  const collect = (value) => {
    for (const x of [value].flat()) if (typeof x === 'string') ids.push(...(x.match(UUID) ?? []));
  };
  for (const raw of [row.oldValue, row.newValue]) {
    const value = parsed(raw);
    if (value && !Array.isArray(value)) {
      for (const [key, inner] of Object.entries(value)) if (PERSON.test(key)) collect(inner);
    } else if (PERSON.test(row.field ?? '')) collect(value ?? raw);
  }
  return ids;
}

/**
 * Eski ya da yeni değerin düz yazısı. Kimlikler ad ya da '…' olur, JSON 'Alan: değer' satırlarıdır.
 * @param names kişi kimliği -> ad
 * @param known sabit değerin adı: (alan, değer) -> metin ya da null
 */
export function valueText(raw, { field, entityType, lang = 'tr', names = new Map(), known } = {}) {
  if (raw === null || raw === undefined || raw === '') return '';
  const pairs = (value) =>
    Object.entries(value)
      .filter(([k]) => !TECHNICAL.has(k))
      .map(([k, v]) => `${fieldName(k, lang, entityType)}: ${one(v, k)}`);
  const one = (value, key) => {
    if (value === null || value === undefined || value === '') return '—';
    if (Array.isArray(value)) return value.length ? value.map((x) => one(x, key)).join(', ') : '—';
    if (typeof value === 'object') return pairs(value).join('; ');
    if (typeof value === 'boolean') return lang === 'en' ? (value ? 'Yes' : 'No') : value ? 'Evet' : 'Hayır';
    const label = known?.(key, value);
    if (label) return label;
    let text = typeof value === 'string' && /<[a-z!/]/i.test(value) ? richPlainText(value) : String(value);
    if (PERSON.test(key ?? '')) text = text.replace(UUID, (id) => names.get(id) ?? '…');
    return text.replace(UUID, '…').replace(HASH, '…');
  };
  const value = parsed(raw);
  if (value && !Array.isArray(value)) return pairs(value).join('\n');
  if (value?.some((x) => x && typeof x === 'object')) return value.map((x) => one(x, null)).join('\n');
  return one(value ?? raw, String(field ?? ''));
}
