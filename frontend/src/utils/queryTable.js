// ============================================================================
//  queryTable.js — sorgu satırı etkinken tabloya verilecek satırların SAF yardımcıları (Adım 12, A2).
//  Sunucu satırları liste ucuyla aynı biçimdedir; sayfanın yüklü koleksiyonunda aynı kayıt DAHA TAZE ise (ör. hücre
//  kaydı sonrası) o kullanılır — eski veriyle yenisinin üzerine yazılmaz (updatedAt karşılaştırılır).
// ============================================================================

const ts = (r) => {
  const n = Date.parse(r?.updatedAt || '')
  return Number.isFinite(n) ? n : 0
}

/** Sunucu satırı ile yüklü koleksiyondaki aynı kayıttan daha taze olanı seçer (eşitlikte sunucu). */
export function freshestRows(serverRows, liveList) {
  const live = new Map((liveList || []).map((r) => [r.id, r]))
  return (serverRows || []).map((r) => {
    const l = live.get(r.id)
    if (!l) return r
    if ((l.version ?? 0) > (r.version ?? 0)) return l
    if ((l.version ?? 0) === (r.version ?? 0) && ts(l) > ts(r)) return l
    return r
  })
}

/** Tek sayfa gibi davranan `paginate` benzeri özet (sunucu sayfalar; sayfa numarası yok). */
export function queryPageInfo(rows, total) {
  return { rows, page: 1, pageCount: 1, total, pageSize: 0 }
}

/** `type IN ("a", "b")` — sayfanın kendi tip kısıtı (boşsa ''). Tip anahtarları veri modelinden gelir. */
export function typeScopeOf(types, quote) {
  const list = (types || []).filter(Boolean)
  if (!list.length) return ''
  return list.length === 1 ? `type = ${quote(list[0])}` : `type IN (${list.map(quote).join(', ')})`
}
