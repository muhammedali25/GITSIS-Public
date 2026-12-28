// ============================================================================
//  autosave.js — Yerinde düzenleyicide otomatik kaydın SAF kuralları.
//  Otomatik kayıt, açık kayıtla AYNI yoldan geçer (madde kilidi, `expectedVersion`, sunucu doğrulaması);
//  tek farkı kilidi BIRAKMAMASI ve düzenleyiciyi kapatmamasıdır. Yan etkisi olabilecek maddelerde
//  hiç denenmez; o zaman açık kayıt (Ctrl+S) kalır ve şerit bunu söyler.
//
//  Neden yalnız TASLAK maddeler: sunucuda içerik değişikliği (server.js updateRequirementItem)
//    - verilmiş onay oylarını sıfırlar (APPROVAL_RESET) ve onay durumunu geri alır,
//    - değişiklik talebine bağlıysa talebi "uygulandı" işaretler,
//    - proje politikası isterse değişiklik notu ister (CHANGE_NOTE_REQUIRED).
//  Bu yüzden onaylı / onay sürecindeki (oy ya da davet var), taslak dışı yaşam döngüsü durumundaki,
//  değişiklik talebi ya da not gerektiren maddeler ve taslak olmayan belgedeki düğümler otomatik
//  kaydedilmez. Her otomatik kayıt yine de yeni bir sürüm ve denetim satırı yazar (açık kayıt gibi).
// ============================================================================
import { entityOfNode } from './writingModel.js'

/** Son tuştan sonra bekleme (ms). */
export const AUTOSAVE_DELAY_MS = 2000
// Bağlantı yokken otomatik kaydın yeniden deneme aralığı.
export const OFFLINE_RETRY_MS = 10 * 1000
/** Kullanıcı tercihi (utils/uiPrefs.js, kullanıcı başına). */
export const AUTOSAVE_PREF = 'writingAutosave'

/** Neden kodları (şerit ipucu: `ep.auto.why.<kod>`). */
export const AUTOSAVE_REASONS = [
  'off',
  'note',
  'changeRequest',
  'approval',
  'workflow',
  'document',
  'state',
  'pending',
]

const DOC_DRAFT = (doc) => !doc?.status || doc.status === 'draft'

/**
 * Madde onay sürecinde mi (oy ya da davet var, henüz Approved değil)? Sunucu içerik değişikliğinde
 * oyları sıfırlar; otomatik kayıt ve toplu değiştirme (replace/useDocReplace.jsx) bu maddeleri atlar.
 * ctx: { reqOf(id), votesOf(node) }
 */
export function inApprovalProcess(node, ctx = {}) {
  if (node?.kind !== 'requirement' && node?.kind !== 'testItem') return false
  const row =
    node.kind === 'requirement'
      ? ctx.reqOf?.(node.requirementId) || node.requirement
      : node.testCase
  if (row?.approvalStatus === 'Approved') return false
  return Boolean(ctx.votesOf?.(node))
}

/**
 * Maddenin kendisi otomatik kaydedilebilir mi? null = evet; aksi halde neden kodu.
 * ctx: {
 *   doc,                       belge (status)
 *   policy,                    proje değişiklik notu politikası: 'never' | 'approved_documents' | 'always' | null
 *   reqOf(id),                 canlı gereksinim satırı (onay kilidi / durum)
 *   votesOf(node),             decisionIndex girdisi ya da null (onay satırı varsa doludur)
 *   workflowOf(row, node),     yaşam döngüsü durumu { category } ya da null
 *   editability: Map           POST /editability sonucu (varlık kimliğine göre)
 * }
 */
export function itemAutosaveReason(node, ctx = {}) {
  if (!node) return 'state'
  const policy = ctx.policy || 'never'
  if (policy === 'always') return 'note'
  if (policy === 'approved_documents' && ctx.doc?.status === 'approved') return 'note'
  const isItem = node.kind === 'requirement' || node.kind === 'testItem'
  if (isItem) {
    if (ctx.doc?.status === 'approved') return 'document'
    const row =
      node.kind === 'requirement'
        ? ctx.reqOf?.(node.requirementId) || node.requirement
        : node.testCase
    if (!row) return 'state'
    if (row.locked || row.approvalStatus === 'Approved') return 'approval'
    if (inApprovalProcess(node, ctx)) return 'approval'
    const wf = ctx.workflowOf?.(row, node)
    if (wf && wf.category && wf.category !== 'draft') return 'workflow'
  } else if (!DOC_DRAFT(ctx.doc)) return 'document'
  const ent = entityOfNode(node)
  const ed = ent?.id ? ctx.editability?.get?.(ent.id) : null
  // Toplu düzenlenebilirlik henüz gelmediyse beklenir (talep / yaşam döngüsü kilidi bilinmiyor).
  if (!ed) return 'pending'
  for (const r of ed.reasons || []) {
    if (r.code === 'CHANGE_REQUEST_REQUIRED') return 'changeRequest'
    if (r.code === 'APPROVAL_LOCKED') return 'approval'
    if (r.code === 'WORKFLOW_LOCKED' || r.code === 'WORKFLOW_STATE_ROLE') return 'workflow'
  }
  if (ed.needsChangeRequest) return 'changeRequest'
  if (ed.reasons?.length) return 'state'
  return null
}

/**
 * Düzenleyicinin o anki durumu otomatik kayda izin veriyor mu? null = evet.
 * cur: useWritingMode açık blok durumu; values: düzenleyici değerleri (changeNote, cosmetic).
 */
export function sessionAutosaveReason(cur, values = {}) {
  if (!cur) return 'state'
  if (cur.noteRequired) return 'note'
  if (cur.needsCr || cur.cr?.changeRequestId) return 'changeRequest'
  if (cur.status !== 'editing' || cur.error || cur.conflict) return 'state'
  // Elle yazılan not bilinçli bir kayıt eylemidir: açık kayıtla gider (otomatik kayıt notu tüketmez).
  if (String(values.changeNote || '').trim()) return 'note'
  return null
}

/** Tek kapı: tercih + oturum + madde. null = otomatik kaydedilebilir. */
export function autosaveBlockReason({ enabled, cur, values, node, ctx }) {
  if (!enabled) return 'off'
  return sessionAutosaveReason(cur, values) || itemAutosaveReason(node, ctx)
}

/** Ağ hatası mı (yanıt yok)? Şerit "Çevrimdışı — kaydedilemedi" der, düzenleyiciye hata yazılmaz. */
export const isOfflineError = (err) =>
  Boolean(err) &&
  !err.status &&
  err.name !== 'CanceledError' &&
  (!err.code || err.code === 'ERR_NETWORK')
