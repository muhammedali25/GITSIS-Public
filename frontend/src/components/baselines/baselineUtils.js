import { versionNumber } from '../../utils/docRevision.js'
// ============================================================================
//  baselineUtils.js — Belge baseline'ı ekranlarının saf yardımcıları: hata metni, imza durumu,
//  fark gruplama, alan etiketi ve değer biçimleme. Sözleşme: 11-belge-baseline-api-sozlesmesi.md.
// ============================================================================
import { attributeName } from '../../utils/attributeLabels.js'
import { formatDateTime, stripHtml } from '../../utils/format.js'
import { plannedMethodsLabel } from '../../utils/plannedMethods.js'

/** Sözleşme §8 hata kodları (i18n: bl.err.<KOD>). Bilinmeyen kodda sunucu metni gösterilir. */
export const BASELINE_ERROR_CODES = [
  'REASON_REQUIRED',
  'INVALID_FIELD',
  'INVALID_MEANING',
  'SIGNATORY_NOT_ELIGIBLE',
  'COMMENT_REQUIRED',
  'NOT_A_BASELINE',
  'NO_BASELINE',
  'INVALID_DIFF',
  'INVALID_FORMAT',
  'INVALID_VERSION',
  'NO_CHANGE',
  'DOCUMENT_BASELINE',
  'SIGNATURE_REQUIRED',
  'SIGNATURE_INVALID',
  'PROJECT_LEAD_REQUIRED',
  'HIDDEN_CONTENT',
  'NOT_A_SIGNATORY',
  'FOUR_EYES',
  'APPROVAL_LOCKED',
  'PERMISSION_DENIED',
  'DOCUMENT_NOT_FOUND',
  'BASELINE_NOT_FOUND',
  'NOT_IN_BASELINE',
  'VERSION_NOT_FOUND',
  'NOT_FOUND',
  'NODE_NOT_FOUND',
  'VERSION_LABEL_USED',
  'BASELINE_PRECONDITIONS',
  'DUPLICATE_NAME',
  'ALREADY_SIGNED',
  'INTEGRITY_MISMATCH',
  'BASELINE_SIGNED',
  'VERSION_CONFLICT',
  'PLAN_STALE',
  'ITEM_LOCKED',
  'account_locked',
  'SIGNATURE_UNAVAILABLE',
]

/** Hata -> okunur metin. `t`: çeviri işlevi. */
export function baselineErrorText(err, t, fallbackKey = 'bl.err.generic') {
  const code = err?.code
  if (code && BASELINE_ERROR_CODES.includes(code)) {
    const holder = err?.data?.holder
    return t(`bl.err.${code}`, {
      name: holder?.name || holder?.userName || '',
      label: err?.data?.suggestedVersionLabel || '',
      version: err?.data?.currentVersion ?? '',
    })
  }
  return err?.message || t(fallbackKey)
}

export const SIGNATURE_STATUS_TONE = {
  unsigned: 'neutral',
  pending: 'warn',
  partial: 'info',
  signed: 'ok',
  rejected: 'err',
  approved: 'ok',
}
export const SIGNATURE_STATUS_GLYPH = {
  unsigned: '–',
  pending: '…',
  partial: '◐',
  signed: '✓',
  rejected: '✕',
  approved: '✓',
}
export const DECISION_TONE = {
  approved: 'ok',
  conditional: 'warn',
  rejected: 'err',
  reviewed: 'info',
}
export const DECISION_GLYPH = { approved: '✓', conditional: '!', rejected: '✕', reviewed: '○' }

/** Yayımlanan sürümün onayı. Süreçteki adları görme hakkı olmayana yalnız tarih yazılır. */
export function approvalText(approval, t) {
  if (!approval.at) return t('bl.sig.status.approved')
  const date = formatDateTime(approval.at)
  return approval.by
    ? t('docHistory.approvedBy', { name: approval.by, date })
    : t('docHistory.approvedOn', { date })
}

/** İmzacısı eksik anlamların adları. Eski denetim paketinde ad yoksa imzacıdaki ad kullanılır. */
export function missingMeaningNames(signature, lang, signatories) {
  return (signature?.missingMeanings || []).map((key) => {
    const known = signature.missingMeaningLabels?.find((m) => m.key === key)
    return (
      (lang === 'en' && known?.labelEn) ||
      known?.label ||
      signatories?.find((s) => s.meaning === key)?.meaningLabel ||
      key
    )
  })
}

/** Giriş yapan kullanıcının bu baseline'da bekleyen imza satırları. */
export const pendingSignaturesOf = (baseline, userId) =>
  userId ? (baseline?.signatories || []).filter((s) => s.userId === userId && !s.signed) : []

// undefined: süreç henüz okunmadı. null: süreç okundu, QDMS baseline'ı henüz yok.
export const baselineSignaturesReadOnly = (readOnly, qdmsBaselineId, baselineId) =>
  readOnly && (qdmsBaselineId === undefined || qdmsBaselineId === baselineId)

// --- Fark gruplama --------------------------------------------------------------------------
export const CHANGE_GROUPS = [
  'added',
  'removed',
  'moved',
  'content',
  'attributes',
  'links',
  'approval',
  'compliance',
  'document',
]

/** Değişikliğin birincil grubu (bir satır tek grupta sayılır; ayrıntı satırda tam gösterilir). */
export function groupOfChange(c) {
  if (!c) return 'content'
  if (c.kind === 'document') return 'document'
  if (c.kind === 'link') return 'links'
  if (c.kind === 'compliance') return 'compliance'
  if (c.change === 'added') return 'added'
  if (c.change === 'removed') return 'removed'
  if (c.change === 'moved') return 'moved'
  if (c.kind === 'item') {
    if (c.fields?.length) return 'content'
    if (c.attributes?.length) return 'attributes'
    if (c.approval) return 'approval'
  }
  return 'content'
}

export function groupChanges(changes) {
  const out = Object.fromEntries(CHANGE_GROUPS.map((g) => [g, []]))
  for (const c of changes || []) out[groupOfChange(c)].push(c)
  return out
}

export const changeKey = (c) =>
  [
    c.kind,
    c.change,
    c.nodeId || c.entityId || c.linkId || c.requirementId || c.documentId || '',
  ].join(':')

/** Kod / bölüm sütunu için tek satır başlık. */
export function changeLabel(c) {
  if (c.kind === 'document') return c.code || ''
  if (c.kind === 'link') return `${c.fromCode || ''} → ${c.toCode || ''}`.trim()
  if (c.kind === 'compliance') return c.code || ''
  if (c.kind === 'item') return [c.code, c.title].filter(Boolean).join(' · ')
  return c.label || ''
}

/** Taşındı / eklendi / çıkarıldı satırının bölüm göstergesi ("2.1 → 3.4"). */
export function sectionTrail(c) {
  const a = c.fromSection || ''
  const b = c.toSection || ''
  if (a && b && a !== b) return `${a} → ${b}`
  return b || a || ''
}

/** Madde kimliği (requirement/testcase) ya da null (başlık/metin/belge/bağ). */
export function revertTargetOf(c) {
  if (c.kind === 'item' && c.change === 'changed' && c.entityId)
    return { entityType: c.entityType, entityId: c.entityId }
  if (c.kind === 'node' && c.change === 'changed' && c.entityId && c.entityType === 'documentNode')
    return { entityType: 'documentNode', entityId: c.entityId }
  return null
}

// --- Değer biçimleme ------------------------------------------------------------------------
export function showValue(v, empty = '—', max = 240) {
  if (v === null || v === undefined || v === '') return empty
  let s
  if (typeof v === 'object') {
    try {
      s =
        Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(', ') : JSON.stringify(v)
    } catch {
      s = String(v)
    }
  } else s = stripHtml(String(v))
  s = s.trim()
  if (!s) return empty
  return s.length > max ? `${s.slice(0, max)}…` : s
}

const KNOWN_FIELDS = new Set([
  'partNo',
  'sourceDocumentId',
  'sourceQuote',
  'title',
  'description',
  'field',
  'attributes',
  'plannedVerificationMethod',
  'componentId',
  'relatedDocuments',
  'preconditions',
  'verificationMethod',
  'steps',
  'kind',
  'heading',
  'body',
  'clauseNo',
  'code',
  'versionLabel',
  'status',
  'clearanceLevel',
  'ownerId',
  'justification',
  'remark',
  'responsibleId',
  'assignees',
  'parentId',
  'approvalStatus',
  'priority',
  'type',
  'verificationStatus',
  'disposition',
  'verdict',
  'term',
  'definition',
  'name',
  'codePrefix',
  'severity',
  'resolution',
  'externalRef',
  'assigneeId',
  'closedAt',
  'causes',
  'effects',
  'phase',
  'category',
  'safetyLevel',
  'acceptanceId',
  'build',
  'configuration',
  'environmentId',
  'plannedStart',
  'plannedEnd',
  'startedAt',
  'completedAt',
  'parentDocumentId',
  'originRef',
  'originKind',
  'originFindingId',
  'originTestRunId',
  'effortNotes',
  'riskNotes',
  'raisedAgainstBaselineId',
  'incorporatedInBaselineId',
  'attachmentIds',
  'suspectPropagation',
  'suspectMaxDepth',
  'changeRequiresRequest',
  'changeRequestCloseRequiresApproval',
  'proposalId',
  'waivedReason',
  'waivedBy',
  'waivedAt',
  'implementedVersion',
  'implementedAt',
  'implementedBy',
  'version',
  'depth',
  'locked',
  'linkSuspect',
  // Doküman bilgileri
  'stockNumber',
  'purposeKey',
  'wordCover',
  'cloudUrl',
  'documents',
  'editorIds',
  'text',
  // Proje kaydı karşılaştırması
  'author',
  'createdBy',
  'rationale',
  'sourceStart',
  'sourceEnd',
  'partNoBlock',
  'fromId',
  'toId',
  'outsideTextId',
  'outsideVersion',
  'outsideModule',
  'options',
  'defaultValue',
  'system',
  'definesTree',
  'countsAsVerification',
  'suspectOnSourceChange',
  'suspectOnTargetChange',
  'fromItemType',
  'toItemType',
  'allowed',
  'isPrimaryParentRule',
  'isDefault',
  // Değişiklik geçmişi
  'archivedAt',
  'copiedFrom',
  'closeBlockers',
  'externalStatus',
  'hazardSettings',
  'standardCatalog',
])

/** Aynı şeyi anlatan alanlar tek adla yazılır. Kendi ekranında adı olan alan o adı kullanır. */
const SHARED_LABELS = {
  parentNodeId: 'bl.field.position',
  sortKey: 'bl.field.position',
  text_id: 'bl.field.code',
  workflowState: 'bl.field.status',
  assigneeIds: 'bl.field.assignees',
  label: 'bl.field.name',
  document: 'bl.field.documents',
  revision: 'bl.field.version',
  sourceDocumentName: 'bl.field.sourceDocumentId',
  isSuspect: 'bl.field.linkSuspect',
  fromTextId: 'bl.field.fromId',
  toTextId: 'bl.field.toId',
  isSystem: 'bl.field.system',
  typeKey: 'creation.type',
  documentNumber: 'spec.field.documentNumber',
  documentClassification: 'docClass.label',
  approverIds: 'ap.doc.approvers',
  roleKey: 'member.role',
  reviewer: 'review.col.reviewer',
  dueAt: 'review.wizard.due',
  editLock: 'spec.node.editLock',
  abbreviations: 'exportUx.section.abbreviations',
  ambiguityWords: 'qs.words',
  componentLevels: 'pt.tb.levels',
  expertModules: 'sn.set.tab.modules',
  partNoConfig: 'nav2.set.general.partNo',
  profile: 'chain.dt.profile',
  targets: 'cr.tab.scope',
  key: 'dm.item.key',
  nameTr: 'dm.item.nameTr',
  nameEn: 'dm.item.nameEn',
  level: 'dm.item.level',
  prefix: 'dm.item.prefix',
  rank: 'dm.item.rank',
  order: 'dm.item.rank',
  sortIndex: 'dm.item.rank',
  isActive: 'dm.item.active',
  permissionComponent: 'dm.item.component',
  permissionKey: 'dm.link.permission',
  linkTypeKey: 'snapshot.thLinkType',
  forwardNameTr: 'dm.link.forwardTr',
  forwardNameEn: 'dm.link.forwardEn',
  backwardNameTr: 'dm.link.backwardTr',
  backwardNameEn: 'dm.link.backwardEn',
  entityType: 'attr.entityType',
  dataType: 'attr.dataType',
  multiple: 'attr.multiple',
  required: 'attr.required',
  appliesTo: 'wf.edit.appliesTo',
  states: 'wf.edit.states',
  transitions: 'wf.edit.transitions',
  resetState: 'wf.edit.resetState',
  automations: 'wf.edit.automations',
  fileLinksHash: 'fileIntent.linkDigest',
  euroOfficeHash: 'exportUx.fileContent',
  euroOfficeFormat: 'exportUx.fileFormat',
  officeFormat: 'exportUx.fileFormat',
}

/** Alan değerinin okunur yazımı: planlanan doğrulama yöntemi dile göre kod + adla ("T — Test, G — Gösterim"). */
export function showFieldValue(field, v, empty = '—', lang) {
  if (field === 'plannedVerificationMethod' && v != null && v !== '')
    return plannedMethodsLabel(v, lang) || empty
  return showValue(v, empty)
}

/** Bileşenin adı. Silinen ya da kişinin göremediği bileşenin kimliği de yazılmaz. */
export const componentName = (id, components, t) =>
  components?.find((c) => c.id === id)?.name ?? t('bl.field.componentUnknown')

/** Alan adı -> i18n anahtarı (bilinmeyen alanda null). Gereksinim ve testin
 *  `description` alanı "Metin"dir; belge açıklaması "Açıklama" kalır. */
// Değişiklik önerisi yalnız gereksinim, test ya da bölüm alanı hedefler; bölümde `description` yok.
const TEXT_ENTITIES = new Set(['requirement', 'testcase', 'change-proposal'])
export const fieldLabelKey = (f, entityType) => {
  if (f === 'description' && TEXT_ENTITIES.has(entityType)) return 'bl.field.text'
  if (Object.hasOwn(SHARED_LABELS, f)) return SHARED_LABELS[f]
  return KNOWN_FIELDS.has(f) ? `bl.field.${f}` : null
}

const ATTRIBUTE = /^attributes\.(.+)$/
// Sunucunun bildirim başlıklarında alanın kendisi değil, Türkçe adı da gelebilir. O olduğu gibi kalır.
const CODE_WORD = /^[a-z][\w.]*$/

/** Alanın ekrandaki adı. `attributeDefs` verilirse özniteliğin projedeki adı yazılır. */
export function fieldLabel(f, t, entityType, attributeDefs) {
  const name = String(f)
  const key = ATTRIBUTE.exec(name)?.[1]
  if (key)
    return t('bl.field.attributeOf', { key: attributeName(key, t, attributeDefs, entityType) })
  const known = fieldLabelKey(name, entityType)
  if (known) return t(known)
  return CODE_WORD.test(name) ? t('bl.field.other') : name
}

/** Birden çok alanın adı. Aynı ada düşen alanlar (yer ve sıra gibi) bir kez yazılır. */
export const fieldNames = (fields, t, entityType, attributeDefs) =>
  [...new Set(fields.map((f) => fieldLabel(f, t, entityType, attributeDefs)))].join(', ')

/** "Diğer alan" yazılan alanın ham adı, ipucu için. Adı bilinen alanda boş. */
export const rawFieldName = (f, entityType) =>
  ATTRIBUTE.test(f) || fieldLabelKey(f, entityType) || !CODE_WORD.test(f) ? undefined : f

/** Sunucunun kelime farkını Redline bileşeninin beklediği şekle çevirir. */
export const redlineOf = (fc) =>
  Array.isArray(fc?.diff) ? { ops: fc.diff, stats: fc.stats, truncated: false } : null

/** Dosya adı / yeni sekme için HTML'e betiksiz CSP ekler (SpecExportMenu ile aynı yardımcı). */
export { withNoScriptCsp } from '../../utils/documentView.js'

/** "Son baseline" çipinin kısa metni. */
export const baselineShort = (b) =>
  b ? (b.versionLabel ? versionNumber(b.versionLabel) : b.name) : ''
