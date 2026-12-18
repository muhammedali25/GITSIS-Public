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
 * Mevcut bağ koparılabilir mi: bağ tipinin izni + kilitli uç yalnız proje liderine
 * (sunucudaki assertLinkPermission ve assertLockedLinkAllowed). Oturum bağlamı yoksa süzülmez.
 */
export function canUnlinkLink({ model, auth, link, endpoints }) {
  if (!auth) return true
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
    model
      .verifyingTestTypes(row.type)
      .some((tt) => {
        const key = componentKeyOf('testcase', tt)
        return can('read', key) && can('link_verifies', key)
      })
  )
}
