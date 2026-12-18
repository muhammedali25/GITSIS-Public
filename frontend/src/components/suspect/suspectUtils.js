// ============================================================================
//  suspectUtils.js — Şüpheli listesi (12 §4) saf yardımcıları: neden cümlesi, temizleme yetkisi,
//  seçimden istek gövdesi. React yoktur; testle korunur.
// ============================================================================
import { componentKeyOf } from '../../utils/permissions.js'

export const SIDES = ['source', 'target']

/**
 * Bağı temizleme yetkisi (UI ipucu; sunucu esastır, kural onunkiyle aynıdır): lider ya da
 * incelemesi gereken uçlardan birinin veya kaynak ucun bileşeninde `approve`.
 */
export function canClearLink(row, { can, isProjectLead }) {
  if (isProjectLead) return true
  return [...(row?.reviewEnds || []), 'from'].some((end) => {
    const item = end === 'to' ? row?.to : row?.from
    if (!item) return false
    const kind = item.entityType === 'testcase' ? 'test' : 'requirement'
    return Boolean(can?.('approve', componentKeyOf(kind, item.type)))
  })
}

/** Seçili bağ ve neden kümelerinden `POST /suspects/clear` gövdesi (boş küme: null). */
export function clearBody({ linkIds, causeIds, reason, resolution }) {
  const body = { reason: String(reason || '').trim(), resolution }
  if (linkIds?.length) body.linkIds = [...linkIds]
  if (causeIds?.length) body.causeIds = [...causeIds]
  if (!body.linkIds && !body.causeIds) return null
  return body
}

/** Gerekçe geçerli mi (en az 3 harf / rakam, 12 §0). */
export const reasonOk = (s) => String(s || '').replace(/[^\p{L}\p{N}]/gu, '').length >= 3

/** Neden satırı için derinlik ifadesi anahtarı: doğrudan ya da zincirleme (n. seviye). */
export const causeDepthKey = (c) =>
  c.mode === 'transitive' && c.depth > 1 ? 'transitive' : 'direct'

/** Toplam açık neden sayısı (satır başına görünen + gizli). */
export const openCauseCount = (row) => (row.causes?.length || 0) + (row.hiddenCauses || 0)
