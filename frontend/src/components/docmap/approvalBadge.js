// ============================================================================
//  approvalBadge.js — belge haritası bloğundaki onay rozeti (07-belge-onayi-tasarimi §2.2):
//  `approval: { state, approved, total, waitingForMe }` → "Onayda 1/3", vurgulu "Sizi bekliyor",
//  "Onaylandı". Taslakta (state null) rozet yoktur.
// ============================================================================

/** @returns {{ text: string, tone: 'accent' | 'info' | 'ok' } | null} */
export function approvalBadgeOf(approval, t) {
  if (!approval?.state) return null
  if (approval.state === 'completed') return { text: t('bo.map.completed'), tone: 'ok' }
  if (approval.state !== 'open') return null
  if (approval.waitingForMe) return { text: t('bo.map.waitingMe'), tone: 'accent' }
  return {
    text: t('bo.map.open', { ok: approval.approved ?? 0, n: approval.total ?? 0 }),
    tone: 'info',
  }
}
