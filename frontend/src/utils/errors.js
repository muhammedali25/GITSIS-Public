// ============================================================================
//  errors.js — Backend hata kodu -> i18n anahtari + okunur hata metni.
//  apiClient.toError hatalara { code, status, requestId, data } ekler ve BILINEN
//  kodlar icin `message`'i arayuz diline cevirir (sunucu metni `serverMessage`'da
//  kalir). Bilinmeyen kodlarda sunucu metni oldugu gibi gosterilir.
// ============================================================================
import { COMPONENT_TREE_ERROR_KEYS } from '../i18n/componentTreeErrorKeys.js'
import { BASELINE_DOCUMENT_HIERARCHY_ERROR_KEYS } from '../i18n/baselineDocumentHierarchyErrorKeys.js'
import { LEGACY_IMPORT_TREE_ERROR_KEYS } from '../i18n/legacyImportTreeErrorKeys.js'
import { DOCUMENT_BASELINE_SHARED_ERROR_KEYS } from '../i18n/documentBaselineSharedErrorKeys.js'
import { ATTRIBUTE_ERROR_KEYS } from '../i18n/attributeErrorKeys.js'
import { BULK_REQUIREMENT_ERROR_KEYS } from '../i18n/bulkRequirementErrorKeys.js'
import { NAVIGATION_VIEW_ERROR_KEYS } from '../i18n/navigationViewErrorKeys.js'
import { AUTH_SESSION_ERROR_KEYS } from '../i18n/authSessionErrorKeys.js'
import { BELGE_ONAYI_ALL_ERROR_CODES, BELGE_ONAYI_ERROR_CODES } from '../i18n/belgeOnayiKeys.js'

const CODE_KEYS = {
  ...COMPONENT_TREE_ERROR_KEYS,
  ...BASELINE_DOCUMENT_HIERARCHY_ERROR_KEYS,
  ...LEGACY_IMPORT_TREE_ERROR_KEYS,
  ...DOCUMENT_BASELINE_SHARED_ERROR_KEYS,
  ...ATTRIBUTE_ERROR_KEYS,
  ...BULK_REQUIREMENT_ERROR_KEYS,
  ...NAVIGATION_VIEW_ERROR_KEYS,
  ...AUTH_SESSION_ERROR_KEYS,
  // Hiyerarsi / kilit
  LOCKED_PARENT: 'err.LOCKED_PARENT',
  LOCKED_DESCENDANT: 'err.LOCKED_DESCENDANT',
  HIDDEN_DESCENDANTS: 'err.HIDDEN_DESCENDANTS',
  HAS_CHILDREN: 'err.HAS_CHILDREN',
  HIERARCHY_CYCLE: 'err.HIERARCHY_CYCLE',
  INVALID_PARENT_TYPE: 'err.INVALID_PARENT_TYPE',
  REPARENT_INVALID: 'err.REPARENT_INVALID',
  INVALID_CHILD_POLICY: 'err.INVALID_CHILD_POLICY',
  DANGLING_RELATION: 'err.DANGLING_RELATION',
  PARENT_MISSING: 'err.PARENT_MISSING',
  MAX_DEPTH: 'err.MAX_DEPTH',
  NO_LINKS_CREATED: 'err.NO_LINKS_CREATED',
  BULK_UNDO_EXPIRED: 'err.BULK_UNDO_EXPIRED',
  BULK_UNDO_CHANGED: 'err.BULK_UNDO_CHANGED',
  // Kayit / surum / yinelenen
  VERSION_CONFLICT: 'err.VERSION_CONFLICT',
  GLOSSARY_TERM_EXISTS: 'err.GLOSSARY_TERM_EXISTS',
  FIELD_EXISTS: 'err.FIELD_EXISTS',
  UNIQUE_VIOLATION: 'spec.err.UNIQUE_VIOLATION',
  FIELD_IN_USE: 'err.FIELD_IN_USE',
  BUILTIN_ATTRIBUTE_DELETE_DENIED: 'err.BUILTIN_ATTRIBUTE_DELETE_DENIED',
  DUPLICATE_IDENTIFIER: 'err.DUPLICATE_IDENTIFIER',
  DUPLICATE_SIBLING_NAME: 'err.DUPLICATE_SIBLING_NAME',
  DUPLICATE_PART_NO: 'err.DUPLICATE_PART_NO',
  MISSING_PART_NO: 'err.MISSING_PART_NO',
  BLOCK_MISMATCH: 'err.BLOCK_MISMATCH',
  EMPTY_OBJECT: 'err.EMPTY_OBJECT',
  INVALID_PAGINATION: 'err.INVALID_PAGINATION',
  INVALID_JSON: 'err.INVALID_JSON',
  REQUEST_BODY_TOO_LARGE: 'err.REQUEST_BODY_TOO_LARGE',
  EXPORT_TOO_LARGE: 'err.EXPORT_TOO_LARGE',
  IMMUTABLE_TEXT_ID: 'err.IMMUTABLE_TEXT_ID',
  EVIDENCE_DOCUMENT_NOT_FOUND: 'err.EVIDENCE_DOCUMENT_NOT_FOUND',
  // Test / onay / imza
  TEST_RUN_IMMUTABLE: 'err.TEST_RUN_IMMUTABLE',
  VERDICT_REQUIRES_RUN: 'err.VERDICT_REQUIRES_RUN',
  FOUR_EYES: 'err.FOUR_EYES',
  REVIEW_REQUIRED: 'err.REVIEW_REQUIRED',
  APPROVAL_MEMBERSHIP_REQUIRED: 'err.APPROVAL_MEMBERSHIP_REQUIRED',
  APPROVAL_INVITEE_INELIGIBLE: 'err.APPROVAL_INVITEE_INELIGIBLE',
  CHANGES_COMMENT_REQUIRED: 'err.CHANGES_COMMENT_REQUIRED',
  APPROVER_REQUIRED: 'err.APPROVER_REQUIRED',
  APPROVER_INELIGIBLE: 'err.APPROVER_INELIGIBLE',
  APPROVER_MINIMUM: 'err.APPROVER_MINIMUM',
  APPROVER_AUTHOR_ONLY: 'err.APPROVER_AUTHOR_ONLY',
  APPROVER_PER_ITEM: 'err.APPROVER_PER_ITEM',
  APPROVER_NOT_LISTED: 'err.APPROVER_NOT_LISTED',
  APPROVAL_LIST_FORBIDDEN: 'err.APPROVAL_LIST_FORBIDDEN',
  APPROVAL_LIST_CHANGED: 'err.APPROVAL_LIST_CHANGED',
  APPROVAL_UNLIST_FORBIDDEN: 'err.APPROVAL_UNLIST_FORBIDDEN',
  APPROVAL_VIA_DOCUMENT: 'err.APPROVAL_VIA_DOCUMENT',
  APPROVAL_REQUEST_UNAVAILABLE: 'err.APPROVAL_REQUEST_UNAVAILABLE',
  ALREADY_APPROVED: 'err.ALREADY_APPROVED',
  SIGNATURE_REQUIRED: 'err.SIGNATURE_REQUIRED',
  SIGNATURE_INVALID: 'err.SIGNATURE_INVALID',
  SIGNATURE_UNAVAILABLE: 'err.SIGNATURE_UNAVAILABLE',
  PURGE_EVIDENCE_REQUIRED: 'err.PURGE_EVIDENCE_REQUIRED',
  // Yetki / proje / oturum
  PERMISSION_DENIED: 'err.PERMISSION_DENIED',
  ASSIGNEE_CANNOT_EDIT: 'err.ASSIGNEE_CANNOT_EDIT',
  PROJECT_ACCESS_DENIED: 'err.PROJECT_ACCESS_DENIED',
  PROJECT_LEAD_REQUIRED: 'err.PROJECT_LEAD_REQUIRED',
  PROJECT_MEMBER_INELIGIBLE: 'err.PROJECT_MEMBER_INELIGIBLE',
  PROJECT_LEAD_INELIGIBLE: 'err.PROJECT_LEAD_INELIGIBLE',
  CREATE_PROJECT_DENIED: 'err.CREATE_PROJECT_DENIED',
  CODE_PREFIX_REQUIRED: 'err.CODE_PREFIX_REQUIRED',
  REQUIREMENT_CLEARANCE_DENIED: 'err.REQUIREMENT_CLEARANCE_DENIED',
  SOURCE_CLEARANCE_REQUIRED: 'err.SOURCE_CLEARANCE_REQUIRED',
  LAST_PROJECT_LEAD: 'err.LAST_PROJECT_LEAD',
  INVALID_PROJECT_ROLE: 'err.INVALID_PROJECT_ROLE',
  ROLE_REQUIRED: 'err.ROLE_REQUIRED',
  ADMIN_CREATE_PROJECT_FORBIDDEN: 'err.ADMIN_CREATE_PROJECT_FORBIDDEN',
  PROJECT_ARCHIVED: 'err.PROJECT_ARCHIVED',
  SYSTEM_ROLE_DEACTIVATION_DENIED: 'err.SYSTEM_ROLE_DEACTIVATION_DENIED',
  SYSTEM_ROLE_DELETION_DENIED: 'err.SYSTEM_ROLE_DELETION_DENIED',
  ROLE_IN_USE: 'err.ROLE_IN_USE',
  ROLE_NOT_HELD: 'err.ROLE_NOT_HELD',
  ROLE_USED_IN_PROJECTS: 'err.ROLE_USED_IN_PROJECTS',
  ROLE_CLOSE_CONFIRM: 'err.ROLE_CLOSE_CONFIRM',
  ROLE_GRANT_REQUIRED: 'err.ROLE_GRANT_REQUIRED',
  ADMIN_ROLE_EXCLUSIVE: 'err.ADMIN_ROLE_EXCLUSIVE',
  LEGACY_ROLE: 'err.LEGACY_ROLE',
  SESSION_REVOKED: 'err.SESSION_REVOKED',
  REGISTRATION_DISABLED: 'err.REGISTRATION_DISABLED',
  ACCOUNT_CHANGED: 'err.ACCOUNT_CHANGED',
  PASSWORD_CHANGE_REQUIRED: 'err.PASSWORD_CHANGE_REQUIRED',
  PASSWORD_UNCHANGED: 'err.PASSWORD_UNCHANGED',
  CURRENT_PASSWORD_INVALID: 'err.CURRENT_PASSWORD_INVALID',
  DIRECTORY_ACCOUNT: 'err.DIRECTORY_ACCOUNT',
  SELF_DEACTIVATION_DENIED: 'err.SELF_DEACTIVATION_DENIED',
  SELF_DELETION_DENIED: 'err.SELF_DELETION_DENIED',
  ADMIN_DELETION_DENIED: 'err.ADMIN_DELETION_DENIED',
  SELF_PASSWORD_VERIFICATION_REQUIRED: 'err.SELF_PASSWORD_VERIFICATION_REQUIRED',
  DIRECTORY_FIELDS_MANAGED: 'err.DIRECTORY_FIELDS_MANAGED',
  LDAP_SETTINGS_UNREADABLE: 'err.LDAP_SETTINGS_UNREADABLE',
  // Dosya / ice aktarma
  INVALID_FILE_TYPE: 'err.INVALID_FILE_TYPE',
  INVALID_FORMAT: 'err.INVALID_FORMAT',
  LIMIT_FILE_SIZE: 'err.LIMIT_FILE_SIZE',
  EXTRACT_LIMIT: 'err.EXTRACT_LIMIT',
  CITATIONS_EXPOSED: 'err.CITATIONS_EXPOSED',
  SNAPSHOT_RESTORE_FAILED: 'err.SNAPSHOT_RESTORE_FAILED',
  // Aşama 5a: belge baseline'ı
  BASELINE_SIGNED: 'err.BASELINE_SIGNED',
  DOCUMENT_BASELINE: 'err.DOCUMENT_BASELINE',
  CLEARANCE: 'docClass.limit',
  INVALID_DOCUMENT_CLASSIFICATION: 'docClass.invalid',
  DOCUMENT_CLASS_NOT_ALLOWED: 'docClass.notAllowed',
  // Yapay zeka
  AI_DISABLED: 'doc.ai.err.disabled',
  AI_CLEARANCE: 'doc.ai.err.clearance',
  AI_TOO_LARGE: 'doc.ai.err.tooLarge',
  AI_BUSY: 'doc.ai.err.busy',
  AI_TIMEOUT: 'doc.ai.err.timeout',
  // Istemci kaynakli (sunucu yaniti yok)
  SERVER_ERROR: 'err.SERVER_ERROR',
  NETWORK_ERROR: 'err.NETWORK_ERROR',
  PDF_LIB_FAILED: 'err.PDF_LIB_FAILED',
  FILE_READ_FAILED: 'err.FILE_READ_FAILED',
  NO_ACTIVE_PROJECT: 'err.NO_ACTIVE_PROJECT',
}

// Belge onayı (07-belge-onayi-tasarimi): yeni kodlar -> bo.err.<KOD> (bilinen eşleme ezilmez).
for (const code of BELGE_ONAYI_ERROR_CODES) if (!CODE_KEYS[code]) CODE_KEYS[code] = `bo.err.${code}`

// Aşama 3 (12 §7): değişiklik talebi / etki / şüpheli hata kodları -> cr.err.<KOD>.
for (const code of [
  'TARGETS_REQUIRED',
  'DESCRIPTION_REQUIRED',
  'INVALID_TRANSITION',
  'IMPACT_ANALYSIS_REQUIRED',
  'TARGETS_PENDING',
  'CLOSE_BLOCKED',
  'CHANGE_REQUEST_REQUIRED',
  'CHANGE_REQUEST_NOT_IMPLEMENTABLE',
  'CHANGE_REQUEST_SCOPE',
  'CHANGE_REQUEST_NOT_FOUND',
  'TARGET_NOT_FOUND',
  'IMPACT_ANALYSIS_NOT_FOUND',
  'CAUSE_NOT_FOUND',
  'NOT_DRAFT',
  'NOT_EDITABLE',
  'NOT_IN_ANALYSIS',
  'NOT_IMPLEMENTING',
  'OWNER_NOT_MEMBER',
  'BOARD_MEMBER_INVALID',
  'IMMUTABLE_FIELD',
  'INVALID_TARGET',
  'INVALID_PROPOSAL',
  'INVALID_BASELINE',
  'INVALID_ATTACHMENT',
  'COSMETIC_NOT_ALLOWED',
])
  CODE_KEYS[code] = `cr.err.${code}`

// Adım 7a (13 §9): şablon, çıktı profili, yakalama kuralı, yeniden içe aktarma, gidiş-dönüş kodları.
for (const code of [
  'TEMPLATE_INVALID',
  'TEMPLATE_TOO_LARGE',
  'TEMPLATE_MACRO',
  'TEMPLATE_DTD',
  'TEMPLATE_MALFORMED',
  'TEMPLATE_EXTERNAL_REFERENCE',
  'TEMPLATE_NOT_FOUND',
  'TEMPLATE_IN_USE',
  'INVALID_PROFILE',
  'INVALID_RULES',
  'RULE_SET_NOT_FOUND',
  'RULE_SET_EXISTS',
  'RULES_TIMEOUT',
  'TEXT_NOT_READY',
  'TOO_MANY_CANDIDATES',
  'NO_MATCH_COLUMN',
  'REIMPORT_BLOCKED',
  'REIMPORT_CHANGED',
  'ROUNDTRIP_UNKNOWN',
  'ROUNDTRIP_WRONG_DOCUMENT',
])
  if (!CODE_KEYS[code]) CODE_KEYS[code] = `tpl.err.${code}`

// Aşama 6 (14 §10): zengin metin, kalite, değişiklik notu, çıkarılan gözden geçiren, alt ağaç kodları -> p6.err.<KOD>.
for (const code of [
  'RICH_TEXT_TOO_LARGE',
  'REFERENCE_NOT_FOUND',
  'IMAGE_NOT_FOUND',
  'IMAGE_TYPE',
  'IMAGE_TOO_LARGE',
  'IMAGE_CLEARANCE',
  'QUALITY_REQUIRED',
  'QUALITY_JOB_RUNNING',
  'ALREADY_WAIVED',
  'TEXT_TOO_LARGE',
  'AI_BRIDGE_ERROR',
  'CHANGE_NOTE_REQUIRED',
  'REVIEWER_REMOVED',
  'SUBTREE_TOO_LARGE',
  'SUBTREE_TOO_DEEP',
  'IN_SELECTED_SUBTREE',
])
  if (!CODE_KEYS[code]) CODE_KEYS[code] = `p6.err.${code}`

// Adım 10 / 5b (15 §5): yaşam döngüsü hata kodları -> wf.err.<KOD>.
for (const code of [
  'INVALID_WORKFLOW',
  'INVALID_ENTITY_TYPE',
  'WORKFLOW_TRANSITION_UNDEFINED',
  'WORKFLOW_AUTOMATIC_STATE',
  'WORKFLOW_ROLE',
  'WORKFLOW_NOT_FOUND',
  'WORKFLOW_STATE_CHANGED',
  'WORKFLOW_CONDITIONS',
  'WORKFLOW_LOCKED',
  'WORKFLOW_EXISTS',
  'WORKFLOW_TYPE_TAKEN',
  'WORKFLOW_DEFAULT_REQUIRED',
  'WORKFLOW_STATE_IN_USE',
  'WORKFLOW_IN_USE',
  // Ek A (15 §A.8): belge yaşam döngüsü, durum kuralları, toplu geçiş.
  'WORKFLOW_MANAGED_STATUS',
  'WORKFLOW_STATE_ROLE',
  'WORKFLOW_REQUIRED_FIELDS',
  'WORKFLOW_NOT_APPLICABLE',
  'BULK_TRANSITION_BLOCKED',
  'TOO_MANY_ITEMS',
])
  if (!CODE_KEYS[code]) CODE_KEYS[code] = `wf.err.${code}`

// Adım 10 (16 §10): test planı / döngü / kusur / ek / pano / rapor / şablon / parola politikası -> s10.err.<KOD>.
for (const code of [
  'PASSWORD_POLICY',
  'PASSWORD_REUSED',
  'INVALID_PASSWORD_POLICY',
  'TEMPLATE_EXISTS',
  'TEMPLATE_INTEGRITY',
  'INVALID_TEMPLATE',
  'ENVIRONMENT_EXISTS',
  'ENVIRONMENT_NOT_FOUND',
  'ENVIRONMENT_INACTIVE',
  'TEST_NOT_FOUND',
  'PLAN_CLOSED',
  'CYCLE_TRANSITION',
  'CYCLE_CLOSED',
  'CYCLE_NOT_FOUND',
  'NOT_IN_PLAN',
  'DEFECT_TRANSITION',
  'RESOLUTION_REQUIRED',
  'LINK_EXISTS',
  'LINK_IMMUTABLE',
  'ATTACHMENT_CLEARANCE',
  'ATTACHMENT_EXISTS',
  'ATTACHMENT_INVALIDATED',
  'ATTACHMENT_IMMUTABLE',
  'ATTACHMENT_IN_USE',
  'INVALID_DASHBOARD',
  'INVALID_RECIPIENT',
])
  if (!CODE_KEYS[code]) CODE_KEYS[code] = `s10.err.${code}`

// Adım 10 (İP-9.7, 17 §9): tehlike / risk hata kodları -> hz.err.<KOD>.
for (const code of [
  'HAZARDS_DISABLED',
  'HAZARDS_STATE',
  'INVALID_HAZARD_SETTINGS',
  'HAZARD_SETTINGS_IN_USE',
  'INVALID_RISK',
  'INVALID_SAFETY_LEVEL',
  'INVALID_OWNER',
  'HAZARD_TRANSITION',
  'HAZARD_CONDITIONS',
  'HAZARD_LOCKED',
  'HAZARD_NOT_DRAFT',
  'INVALID_LINK_KIND',
  'RISK_UNACCEPTABLE',
  'ACCEPTANCE_ROLE',
  'REASON_REQUIRED',
  'CLEARANCE_DOWNGRADE',
  'account_locked',
])
  if (!CODE_KEYS[code]) CODE_KEYS[code] = `hz.err.${code}`

// Adım 11 (18 §6): dış sistem bağlantısı ve klasik DOORS hata kodları -> int.err.<KOD>.
for (const code of [
  'INTEGRATION_URL_INVALID',
  'INTEGRATION_SCHEME_FORBIDDEN',
  'INTEGRATION_ADDRESS_BLOCKED',
  'INTEGRATION_HOST_MISMATCH',
  'INTEGRATION_KIND',
  'INTEGRATION_CONFIG',
  'INTEGRATION_CREDENTIAL_REQUIRED',
  'INTEGRATION_CREDENTIAL_UNREADABLE',
  'INTEGRATION_CLEARANCE',
  'INTEGRATION_INACTIVE',
  'INTEGRATION_DIRECTION',
  'EXTERNAL_LINK_EXISTS',
  'INVALID_MAPPING',
  'ENDPOINT_IN_USE',
  'BINDING_IN_USE',
  'INTEGRATION_AUTH',
  'INTEGRATION_TIMEOUT',
  'INTEGRATION_UNREACHABLE',
  'INTEGRATION_DNS',
  'INTEGRATION_TLS',
  'INTEGRATION_REDIRECT',
  'INTEGRATION_RESPONSE_TOO_LARGE',
  'EXTERNAL_NOT_FOUND',
  'INTEGRATION_REJECTED',
  'INTEGRATION_CONFLICT',
  'INTEGRATION_BUSY',
  'INTEGRATION_REMOTE_ERROR',
  'INTEGRATION_BAD_RESPONSE',
  'INTEGRATIONS_DISABLED',
  'JOB_NOT_DEAD',
  'DOORS_MODULE_REQUIRED',
  'PROFILE_INACTIVE',
  'HIDDEN_MATCH',
])
  if (!CODE_KEYS[code]) CODE_KEYS[code] = `int.err.${code}`

/** Değişiklik notu politikası notu istiyor mu? (400 CHANGE_NOTE_REQUIRED, 14 §11.2) */
export const isChangeNoteRequired = (err) => err?.code === 'CHANGE_NOTE_REQUIRED'

/** Kalite onay kapısı (409 QUALITY_REQUIRED): engelleyici bulgular `err.data.findings`. */
export const isQualityRequired = (err) => err?.code === 'QUALITY_REQUIRED'

/** Hata koduna ozel i18n anahtari (yoksa null). */
export function errorKeyForCode(code) {
  return (code && CODE_KEYS[code]) || null
}

/**
 * Kullaniciya gosterilecek hata metni: bilinen kod -> cevrilmis mesaj; aksi
 * halde sunucu mesaji; o da yoksa `fallback`.
 */
export function errorText(err, t, fallback = '') {
  const key = errorKeyForCode(err?.code)
  if (key) return t(key)
  return err?.message || fallback
}

/**
 * Belge onayı ekranlarının hata metni: bo.err.<KOD> (genel kodlar da: REASON_REQUIRED, INVALID_FIELD,
 * DOCUMENT_NOT_FOUND, HIDDEN_ITEMS, PENDING_CHANGES) önce; yoksa errorText. Görme yetkisi olmayan
 * bekleyen değişiklik sayısı (`hiddenPendingCount`) varsa cümle eklenir.
 */
export function documentApprovalErrorText(err, t, fallback = '') {
  const code = err?.code
  const base =
    code && BELGE_ONAYI_ALL_ERROR_CODES.includes(code)
      ? t(`bo.err.${code}`)
      : errorText(err, t, fallback)
  const hidden = Number(err?.data?.hiddenPendingCount) || 0
  return hidden > 0 ? `${base} ${t('bo.pending.hidden', { n: hidden })}` : base
}

/**
 * U37: yükleme ya da işlem hatası için SADE metin (insan dili). Bilinen kod -> çeviri; yanıt yoksa
 * bağlantı cümlesi; 403 / 404 / 409 / 5xx için durum cümlesi; kalanında sunucu metni değil genel
 * "yeniden deneyin" cümlesi (ham sunucu metni `serverMessage`'da kalır, gösterilmez).
 */
export function plainErrorText(err, t) {
  const key = errorKeyForCode(err?.code)
  if (key) return t(key)
  const status = Number(err?.status ?? err?.response?.status) || 0
  if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT') return t('eksikD.err.timeout')
  if (!status && (err?.message === 'Network Error' || err?.code === 'ERR_NETWORK'))
    return t('err.NETWORK_ERROR')
  if (status === 401 || status === 403) return t('eksikD.err.forbidden')
  if (status === 404) return t('eksikD.err.notFound')
  if (status === 409) return t('eksikD.err.conflict')
  if (status >= 500) return t('eksikD.err.server')
  return t('eksikD.err.generic')
}
