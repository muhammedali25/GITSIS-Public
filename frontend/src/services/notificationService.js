// ============================================================================
//  notificationService.js — Bildirimler, tercihler ve SMTP yönetimi (Aşama 2).
//  Sözleşme: 07-asama2-api-sozlesmesi.md §7. Yoklama aralığı sekme gizliyken durur
//  (WebSocket yok); bkz. hooks/useNotifications.js.
// ============================================================================
import * as api from './apiClient.js'
import { cachedRead } from '../utils/readCache.js'

const enc = encodeURIComponent

export const NOTIFICATION_POLL_MS = 45 * 1000

export const listNotifications = (params) => api.get('/me/notifications', params)
// Zil, kenar çubuğu ve bildirim sayfası aynı anda sayar: kısa ömürlü paylaşılan okuma.
export const getUnreadCount = () =>
  cachedRead('/me/notifications/unread-count', null, () =>
    api.get('/me/notifications/unread-count'),
  )
export const markNotificationsRead = (body) => api.post('/me/notifications/read', body)
export const markNotificationRead = (id) => api.post(`/me/notifications/${enc(id)}/read`, {})
export const markNotificationUnread = (id) => api.post(`/me/notifications/${enc(id)}/unread`, {})
export const getNotificationPreferences = () => api.get('/me/notification-preferences')
export const putNotificationPreferences = (body) => api.put('/me/notification-preferences', body)

// --- SMTP (yalnız yönetici) -------------------------------------------------------------
export const getSmtpSettings = () => api.get('/admin/smtp')
export const putSmtpSettings = (body) => api.put('/admin/smtp', body)
export const deleteSmtpSettings = (reason) => api.del('/admin/smtp', { reason })
export const sendSmtpTest = (body) => api.post('/admin/smtp/test', body || {})
export const listMailOutbox = (params) => api.get('/admin/mail-outbox', params)

// 07-belge-onayi: belge hedefli onay olayları belgeyi onay paneliyle açar (`approval=1`);
// bekleyen değişikliğin kabulü / reddi değişiklikler panelini açar (`changes=1`).
export const DOCUMENT_APPROVAL_NOTIFICATION_TYPES = new Set([
  'approval_requested',
  'approval_completed',
  'approval_due',
  'approval_reminder',
  'approval_invalidated',
  'approval_changes_requested',
  'approval_resubmitted',
  'approval_withdrawn',
])
export const DOCUMENT_CHANGE_NOTIFICATION_TYPES = new Set(['change_rejected', 'change_accepted'])

/**
 * Bildirim hedefi (`target`) -> uygulama içi yer: { page, search }.
 * Kısıtlı bildirim, eski bir kayıt bağlantısı taşısa bile yalnızca görev kutusunu açar.
 * Belge hedefi `approval` / `changes` bayrağı taşıyabilir (İşlerim satırı).
 */
export function targetLocation(n) {
  if (n?.redacted) return { page: 'review', search: '' }
  const tg = n?.target || {}
  const q = new URLSearchParams()
  const set = (k, v) => v && q.set(k, v)
  switch (tg.page) {
    case 'review':
      // Eski kampanya ve bulgu bildirimleri, ilgili kaydı Çıktılar'da salt okunur açar.
      if (tg.campaignId) {
        set('c', tg.campaignId)
        set('finding', tg.findingId)
        return { page: 'outputs', search: q.toString() }
      }
      set('item', tg.entityId)
      return { page: 'review', search: q.toString() }
    case 'document': {
      // Aşama 5a: baseline imza bildirimi / görev kutusu -> baseline sayfası (imzam bekliyorsa imza penceresi).
      if (tg.baselineId) {
        set('doc', tg.documentId)
        set('baselineId', tg.baselineId)
        q.set('sign', '1')
        return { page: 'spec-baselines', search: q.toString() }
      }
      const approval =
        !tg.localStage && (tg.approval || DOCUMENT_APPROVAL_NOTIFICATION_TYPES.has(n?.type))
      const changes = tg.changes || DOCUMENT_CHANGE_NOTIFICATION_TYPES.has(n?.type)
      if (approval || changes) {
        set('doc', tg.documentId)
        if (approval) q.set('approval', '1')
        if (changes) q.set('changes', '1')
        set('node', tg.nodeId)
        return { page: 'spec-document', search: q.toString() }
      }
      set('doc', tg.documentId)
      set('node', tg.nodeId)
      set('thread', tg.threadId)
      set('comment', tg.commentId)
      // İnceleme sürecinin sahibi: panel işin bölümünde açılır (sunucu seçer).
      if (tg.localStage) set('review', tg.review)
      return { page: 'spec-document', search: q.toString() }
    }
    case 'change-request':
      // Aşama 3: değişiklik talebi bildirimi / görev kutusu -> talep ayrıntısı.
      set('cr', tg.changeRequestId)
      return { page: 'change-requests', search: q.toString() }
    case 'defect':
      // Adım 10 (16 §5): kusur bildirimi -> kusur paneli.
      set('defect', tg.defectId)
      return { page: 'defects', search: q.toString() }
    case 'hazard':
      // Adım 10 (17 §7): tehlike bildirimi / görev kutusu -> tehlike paneli.
      set('hazard', tg.hazardId)
      return { page: 'hazards', search: q.toString() }
    case 'report':
      // Adım 10 (16 §9): rapor hazır bildirimi -> üretilen raporlar listesi (indirme).
      set('report', tg.reportId)
      return { page: 'scheduled-reports', search: q.toString() }
    case 'auditPackage':
      set('packageId', tg.packageId)
      return { page: 'audit-packages', search: q.toString() }
    case 'proposal':
      set('proposal', tg.proposalId)
      set('item', tg.entityId)
      set('type', tg.entityType)
      return { page: 'req-system', search: q.toString(), resolve: 'item' }
    case 'suspect':
      // İşlerim "şüpheyi temizleyin": o öğenin şüpheli bağları.
      set('item', tg.entityId)
      return { page: 'suspect', search: q.toString() }
    case 'glossary':
      set('item', tg.entityId)
      set('thread', tg.threadId)
      return { page: 'glossary', search: q.toString() }
    case 'item':
      set('item', tg.entityId)
      set('thread', tg.threadId)
      set('type', tg.entityType)
      return { page: 'req-system', search: q.toString(), resolve: 'item' }
    default:
      return { page: 'review', search: '' }
  }
}
