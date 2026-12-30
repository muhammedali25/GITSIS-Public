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
      if (tg.commentId) q.set('comment', tg.commentId)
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
  local_document_task: 'review',
  document_turn: 'review',
  document_published: 'approval',
  document_error_reported: 'discussion',
  document_owner_assigned: 'review',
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
  change_request_returned: 'change',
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
export function localTaskLabel(stage, lang) {
  const en = lang === 'en'
  return {
    review: en ? 'Review document' : 'Dokümanı gözden geçir',
    control: en ? 'Check document' : 'Dokümanı kontrol et',
    approval: en ? 'Approve document' : 'Dokümanı onayla',
    approved: en ? 'Publish document' : 'Dokümanı yayımla',
  }[stage]
}

// Sunucunun `target.notice` kodları (localReview.js, localReviewReminders.js).
const NOTICE_TEXT = new Set([
  'roundDone',
  'reportFix',
  'rejectFix',
  'delegateCheck',
  'reopen',
  'requestTime',
  'acceptTime',
  'declineTime',
  'returned',
  'approved',
  'published',
  'resubmitted',
  'withdrawn',
  'replied',
  'resolved',
  'soon',
  'overdue',
])
// Gövdesi sabit olan bildirimler. Ötekilerde sunucunun gövdesi (yorum, gerekçe) olduğu gibi kalır.
const NOTICE_BODY = {
  roundDone: (p) => (p.count > 0 ? 'comments' : 'body'),
  approved: () => 'body',
  soon: (p) => p.date && 'body',
  overdue: (p) => (p.names ? 'owner' : 'body'),
}

// Talepte sıranın kimde olduğunu söyleyen cümleler ve doğru kaldıkları durumlar. Metin anahtarı olan
// tür burada çevrilir, ötekilerin kalıbı notificationTexts.js içindekiyle aynıdır.
const REQUEST_TURN = {
  change_request_submitted: [/^(\S+) analiz bekliyor: (.+)$/s, ['submitted']],
  change_request_returned: [/^(\S+) size geri gönderildi: (.+)$/s, ['draft'], 'cr.notif.returned'],
  change_request_assigned: [
    /^(\S+): dokümanınızda uygulanacak değişiklik var$/,
    ['approved', 'in_implementation'],
  ],
  change_request_implemented: [/^(\S+) uygulandı[.;] doğrulama bekliyor\.?$/i, ['implemented']],
}

/**
 * Talep ilerlediği için eskiyen bildirim: "bekliyor" cümlesi yerine talebin kodu, adı ve bugünkü
 * durumu. Sunucu durumu `requestStatus` ile verir; talebi artık göremeyen kişiye null gelir, o zaman
 * durum yazılmaz. Cümle hâlâ doğruysa bildirim olduğu gibi kalır, yalnız başlığı çevrilir.
 */
function requestNotice(n, t) {
  const [pattern, current, key] = REQUEST_TURN[n.type] || []
  const m = pattern && pattern.exec(n.title || '')
  if (!m) return null
  if (n.requestStatus === undefined || current.includes(n.requestStatus))
    return key ? { title: t(key, { code: m[1], title: m[2] }) } : null
  const name = m[2] || n.body
  return {
    title: name ? `${m[1]}: ${name}` : m[1],
    body: n.requestStatus
      ? t('cr.notif.status', { status: t(`cr.status.${n.requestStatus}`) })
      : '',
  }
}

/**
 * İnceleme sürecinin, madde atamasının ve eskiyen talep bildiriminin metni, arayüzün dilinde:
 * { title, body }. `body` yalnız sabit metinse vardır. Kısıtlı ya da tanınmayan bildirimde null.
 */
export function noticeText(n, t, formatDate = String) {
  if (!n || n.redacted) return null
  const request = requestNotice(n, t)
  if (request) return request
  const { notice, params: given = {}, documentCode } = n.target || {}
  if (n.type === 'item_assigned' && notice === 'assigned')
    return {
      title:
        given.count === 1 && given.code
          ? t('bo.notice.assigned', { code: given.code })
          : t('bo.notice.assignedMany', { n: given.count }),
    }
  if (!NOTICE_TEXT.has(notice)) return null
  const params = {
    ...given,
    name: given.name || t('bo.notice.someone'),
    ...(Array.isArray(given.names) && { names: given.names.join(', ') }),
    ...(given.dueAt && { date: formatDate(given.dueAt) }),
  }
  const key = notice === 'resolved' && given.verifiedByReviewer === true ? 'verified' : notice
  const title = [documentCode, t(`bo.notice.${key}`, params)].filter(Boolean).join(' · ')
  const part = NOTICE_BODY[notice]?.(params)
  return { title, ...(part && { body: t(`bo.notice.${notice}.${part}`, params) }) }
}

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
  change_request_returned: { glyph: '↩', labelKey: 'cr.notif.type.change_request_returned' },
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
