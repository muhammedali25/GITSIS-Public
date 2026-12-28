// ============================================================================
//  linkPermissions.js — Bağ izinlerinin arayüz ön-süzgeci (sunucudaki assertLinkPermission ile aynı kural).
//  Saf fonksiyonlar; nihai karar her zaman sunucudadır.
// ============================================================================
import { componentKeyOf } from './permissions.js'

/**
 * Bu uç çifti arasında `type` bağı kurma izni var mı?
 * @param {object} p
 * @param {object} p.model  makeModel(...) görünümü (bağ tipinin izin anahtarı buradan)
 * @param {(perm:string, component?:string)=>boolean} p.can
 * @param {string} p.type   bağ tipi anahtarı
 * @param {{kind:'requirement'|'test'|'glossary', node:object}} [p.from]
 * @param {{kind:'requirement'|'test'|'glossary', node:object}} [p.to]
 */
export function canLinkPair({ model, can, type, from, to }) {
  if (!from || !to) return false
  for (const endpoint of [from, to]) {
    if (endpoint.kind === 'glossary') {
      if (!can('read')) return false
      continue
    }
    if (!can('read', componentKeyOf(endpoint.kind, endpoint.node.type))) return false
  }
  const key = model.linkType(type)?.permissionKey
  if (key === 'link_satisfies') {
    const comps = [from, to]
      .filter((e) => e?.kind === 'requirement')
      .map((e) => componentKeyOf('requirement', e.node.type))
    return comps.length ? comps.some((c) => can(key, c)) : can(key)
  }
  if (key === 'link_verifies')
    return to?.kind === 'test' ? can(key, componentKeyOf('testcase', to.node.type)) : can(key)
  if (key === 'link_assigned') return can(key)
  return false
}

/** Bağ uçları: id -> { kind, node }. */
export function linkEndpoints({ requirements = [], testCases = [], glossary = [] }) {
  return new Map([
    ...requirements.map((node) => [node.id, { kind: 'requirement', node }]),
    ...testCases.map((node) => [node.id, { kind: 'test', node }]),
    ...glossary.map((node) => [node.id, { kind: 'glossary', node }]),
  ])
}

/**
 * Bağ neden kaldırılamıyor: kaldırılabiliyorsa null. Sunucu nedeni bağ satırında `removeBlock` olarak
 * verir ('permission' | 'approved' | 'owner' | 'stage'). `code`: üst maddesi belirlenen alt madde.
 */
export function removeBlockText(t, link, code = '') {
  const block = link?.removeBlock
  if (!block) return null
  if (block === 'approved') return t('lw.reason.LOCKED_LINK')
  return t(`lw.remove.${block}`, { code })
}

/**
 * Mevcut bağ kaldırılabilir mi. Doküman sahipliği ve aşaması yalnız sunucuda bilindiği için
 * `removeBlock` geçerlidir. Alan taşımayan satırda (yeni kurulan bağın yanıtı) bağ izni ve kilit
 * sorulur. Oturum bağlamı yoksa süzülmez.
 */
export function canUnlinkLink({ model, auth, link, endpoints }) {
  if (!auth) return true
  if (link.removeBlock !== undefined) return !link.removeBlock
  const from = endpoints.get(link.fromId)
  const to = endpoints.get(link.toId)
  const locked = [from, to].some((e) => e && e.kind !== 'glossary' && e.node.locked)
  if (locked && !auth.isProjectLead) return false
  return canLinkPair({ model, can: auth.can, type: link.type, from, to })
}

/** Gereksinim satırında "bağ ekle / kopar" sunulsun mu: üç bağ izninden herhangi biri yeter. */
export function canManageRequirementLinks({ model, can, row }) {
  const comp = componentKeyOf('requirement', row.type)
  if (!can('read', comp)) return false
  return (
    can('link_satisfies', comp) ||
    can('link_assigned') ||
    model.verifyingTestTypes(row.type).some((tt) => {
      const key = componentKeyOf('testcase', tt)
      return can('read', key) && can('link_verifies', key)
    })
  )
}

/**
 * Maddenin panelinde "Bağlantı ekle" sunulsun mu. Onaylı ve kilitli maddeye yalnız Proje Yürütücüsü
 * bağ ekler. Dokümanın aşaması kuralı değiştirmez, gerekçeyi sunucu sorar.
 */
export function canManageItemLinks({ model, can, row, kind = 'requirement', isProjectLead }) {
  if (!row || (row.locked && !isProjectLead)) return false
  if (kind !== 'test') return canManageRequirementLinks({ model, can, row })
  const comp = componentKeyOf('testcase', row.type)
  return can('read', comp) && can('link_verifies', comp)
}
