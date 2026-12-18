// Bildirim hedefi -> uygulama içi gezinme. Öğe bağları, öğenin türüne göre doğru sayfaya
import { componentKeyOf } from '../../utils/permissions.js'
import { projectPath } from '../../utils/routes.js'
import { targetLocation } from '../../services/notificationService.js'

/** { page, search } — `app`: AppContext (requirements, testCases) ya da null. */
export function resolveNotificationLocation(n, app) {
  const loc = targetLocation(n)
  const tg = n?.target || {}
  if (loc.resolve === 'item') {
    const id = tg.entityId
    const req = (app?.requirements || []).find((r) => r.id === id)
    const tc = (app?.testCases || []).find((r) => r.id === id)
    if (req) loc.page = componentKeyOf('requirement', req.type)
    else if (tc) loc.page = componentKeyOf('test', tc.type)
    else if (tg.entityType === 'testcase') loc.page = 'test-system'
    else if (tg.entityType === 'documentNode' && tg.documentId) {
      loc.page = 'spec-document'
      const q = new URLSearchParams(loc.search)
      q.set('doc', tg.documentId)
      if (tg.entityId) q.set('node', tg.entityId)
      q.delete('item')
      q.delete('type')
      loc.search = q.toString()
    }
    const q = new URLSearchParams(loc.search)
    q.delete('type')
    loc.search = q.toString()
  }
  return loc
}

/** Aynı projedeyse `onNavigate(page, search)`; değilse tam yol. */
export function openNotification(n, { app, activeProjectId, onNavigate, routerNavigate }) {
  const loc = resolveNotificationLocation(n, app)
  const pid = n?.projectId || n?.target?.projectId
  if (pid && activeProjectId && pid !== activeProjectId && routerNavigate) {
    routerNavigate(`${projectPath(pid, loc.page)}${loc.search ? `?${loc.search}` : ''}`)
    return loc
  }
  onNavigate?.(loc.page, loc.search)
  return loc
}

const CATEGORY_OF = {
  mention: 'discussion',
  thread_reply: 'discussion',
  thread_resolved: 'discussion',
  watched_item_changed: 'discussion',
  watched_item_discussion: 'discussion',
  document_owner_comment: 'discussion',
  proposal_created: 'proposal',
  proposal_accepted: 'proposal',
  proposal_rejected: 'proposal',
  proposal_superseded: 'proposal',
  approval_requested: 'approval',
  approval_returned: 'approval',
  // L18 / L19 / B2-3: onay tamamlandı, onay hatırlatması, onaylanan belge yeniden açıldı
  approval_completed: 'approval',
  approval_reminder: 'approval',
  document_reopened: 'approval',
  document_appendix_revised: 'change',
  approval_due: 'approval',
  // 07-belge-onayi: onay turu ve bekleyen değişiklik olayları (hedef: belge sayfası)
  approval_invalidated: 'approval',
  approval_changes_requested: 'approval',
  approval_resubmitted: 'approval',
  approval_withdrawn: 'approval',
  change_rejected: 'approval',
  change_accepted: 'approval',
  // D3: öğenin bağı şüpheli oldu (izlenen öğenin değişmesiyle aynı grupta; kendi tür etiketi var)
  link_suspect: 'discussion',
  edit_lock_broken: 'approval',
  // Aşama 5a: belge baseline'ı imzası
  baseline_signature_requested: 'baseline',
  baseline_signed: 'baseline',
  audit_package_ready: 'baseline',
  // Aşama 3: değişiklik talebi
  change_request_submitted: 'change',
  change_request_decided: 'change',
  change_request_assigned: 'change',
  change_request_implemented: 'change',
  // Adım 10 / 5b: yaşam döngüsü geçişi
  workflow_transition: 'lifecycle',
  // Adım 10: kusur ve zamanlanmış rapor bildirimleri
  defect_assigned: 'verification',
  defect_updated: 'verification',
  report_ready: 'verification',
  // Adım 10 (İP-9.7): tehlike / risk
  hazard_assigned: 'hazard',
  hazard_acceptance_requested: 'hazard',
  hazard_accepted: 'hazard',
}
// U38: gözden geçirme kampanyası bildirim türleri (kategori varsayılanı 'review' olduğu için
// tür etiketi yalnız bilinen türlere konur).
const REVIEW_TYPES = new Set([
  'campaign_opened',
  'campaign_closed',
  'campaign_cancelled',
  'campaign_due_changed',
  'campaign_scope_changed',
  'finding_raised',
  'finding_dispositioned',
  'finding_escalated',
  'finding_reopened',
  'review_reminder',
  'review_reviewer_removed',
])
const KIND_KEY = {
  approval: 'eksikD.notif.kind.approval',
  review: 'eksikD.notif.kind.review',
  discussion: 'eksikD.notif.kind.discussion',
  proposal: 'eksikD.notif.kind.proposal',
}
/** Onay / gözden geçirme / tartışma / öneri bildiriminin kısa tür etiketi anahtarı (yoksa null). */
export function notificationKindKey(type) {
  // İzlenen maddenin değişmesi tartışma değildir; etiketsiz kalır.
  if (!type || type === 'watched_item_changed') return null
  const c = CATEGORY_OF[type] || (REVIEW_TYPES.has(type) ? 'review' : null)
  return KIND_KEY[c] || null
}

/** 'review' | 'discussion' | 'proposal' | 'approval' (grup başlığı için). */
export const categoryOf = (type) => CATEGORY_OF[type] || 'review'
export const CATEGORY_ORDER = [
  'review',
  'discussion',
  'proposal',
  'approval',
  'baseline',
  'change',
  'lifecycle',
  'verification',
  'hazard',
]

/** Baseline bildirim türleri: simge + kısa tür etiketi anahtarı (NotificationList). */
export const BASELINE_NOTIFICATION_TYPES = {
  baseline_signature_requested: {
    glyph: '✎',
    labelKey: 'bl.notif.type.baseline_signature_requested',
  },
  baseline_signed: { glyph: '✓', labelKey: 'bl.notif.type.baseline_signed' },
  audit_package_ready: { glyph: '▤', labelKey: 'auditPackage.notification' },
  // Aşama 3: değişiklik talebi türleri (simge + kısa etiket)
  change_request_submitted: { glyph: '⇄', labelKey: 'cr.notif.type.change_request_submitted' },
  change_request_decided: { glyph: '⚖', labelKey: 'cr.notif.type.change_request_decided' },
  change_request_assigned: { glyph: '→', labelKey: 'cr.notif.type.change_request_assigned' },
  change_request_implemented: { glyph: '✓', labelKey: 'cr.notif.type.change_request_implemented' },
  workflow_transition: { glyph: '⇢', labelKey: 'wf.notif.type.workflow_transition' },
  defect_assigned: { glyph: '✕', labelKey: 's10.notif.type.defect_assigned' },
  defect_updated: { glyph: '✎', labelKey: 's10.notif.type.defect_updated' },
  report_ready: { glyph: '▤', labelKey: 's10.notif.type.report_ready' },
  hazard_assigned: { glyph: '⚠', labelKey: 'hz.notif.type.hazard_assigned' },
  hazard_acceptance_requested: {
    glyph: '✎',
    labelKey: 'hz.notif.type.hazard_acceptance_requested',
  },
  hazard_accepted: { glyph: '✓', labelKey: 'hz.notif.type.hazard_accepted' },
  // D3: bağı şüpheli olan öğe ("Tartışma" değil; kendi kısa etiketi)
  link_suspect: { glyph: '⚠', labelKey: 'ekf.notif.type.link_suspect' },
  // 07-belge-onayi: belge onay turu ve bekleyen değişiklik olayları
  approval_invalidated: { glyph: '↺', labelKey: 'bo.notif.type.approval_invalidated' },
  approval_changes_requested: {
    glyph: '✎',
    labelKey: 'bo.notif.type.approval_changes_requested',
  },
  approval_resubmitted: { glyph: '↻', labelKey: 'bo.notif.type.approval_resubmitted' },
  approval_withdrawn: { glyph: '–', labelKey: 'bo.notif.type.approval_withdrawn' },
  change_rejected: { glyph: '✕', labelKey: 'bo.notif.type.change_rejected' },
  change_accepted: { glyph: '✓', labelKey: 'bo.notif.type.change_accepted' },
}
