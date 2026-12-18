// ============================================================================
//  itemStatus.js — bir kaydın listelerde gösterilen TEK durumu (görev tanımı 27
//  §4): yaşam döngüsü, onay ve onay kilidi ayrı rozetler olmaz. Saf türetim;
//  madde panelindeki onay durumuyla aynı sözcükleri kullanır. Projenin kendi
//  eklediği ya da yeniden adlandırdığı durum kendi adıyla gösterilir.
// ============================================================================

/** Yerleşik durumların değiştirilmemiş adları. */
const DEFAULT_NAMES = {
  draft: ['Taslak', 'Draft'],
  in_review: ['Gözden geçirmede', 'In review', 'In Review', 'Onay bekliyor'],
  approved: ['Onaylı', 'Onaylandı', 'Approved'],
  obsolete: ['Geçersiz', 'Obsolete'],
}
const isDefaultState = (state) => Boolean(DEFAULT_NAMES[state.key]?.includes(state.name))

/**
 * Onay satırlarının tek geçişte özeti.
 * @returns {Map<string, { changes: boolean, rejected: boolean, sent: boolean }>}
 *   anahtar `${entityType}:${entityId}`; `sent` = oy verilmiş ya da davet bekliyor.
 */
export function decisionIndex(approvals) {
  const out = new Map()
  for (const a of approvals || []) {
    const key = `${a.entityType}:${a.entityId}`
    const entry = out.get(key) || { changes: false, rejected: false, sent: false }
    const decision = a.decision || 'approve'
    if (decision === 'changes') entry.changes = true
    if (decision === 'reject') entry.rejected = true
    if (decision !== 'pending' || a.invitedById) entry.sent = true
    out.set(key, entry)
  }
  return out
}

/**
 * @param {{ workflow?: object|null, approvalStatus?: string, locked?: boolean,
 *   votes?: { changes?: boolean, rejected?: boolean, sent?: boolean }|null }} input
 *   workflow: rozet girdisi ({ key, name, category, color }) ya da null
 * @returns {{ kind: 'workflow'|'approved'|'changes'|'rejected'|'pending'|'draft', locked: boolean }}
 *   `workflow` türünde durum projenin verdiği ad ve renkle gösterilir; `draft`
 *   türü yaşam döngüsü durumu bilinmeyen, henüz gönderilmemiş kayıttır.
 */
export function itemStatusOf({ workflow = null, approvalStatus, locked = false, votes = null }) {
  const approved = approvalStatus === 'Approved'
  const result = (kind) => ({ kind, locked: approved && Boolean(locked) })
  const own = Boolean(workflow) && !isDefaultState(workflow)
  if (workflow?.category === 'obsolete') return result('workflow')
  if (approved)
    return result(own && !['draft', 'review'].includes(workflow.category) ? 'workflow' : 'approved')
  if (votes?.changes) return result('changes')
  if (votes?.rejected || approvalStatus === 'Rejected') return result('rejected')
  if (own) return result('workflow')
  if (workflow?.category === 'review' || votes?.sent) return result('pending')
  return result(workflow ? 'workflow' : 'draft')
}
