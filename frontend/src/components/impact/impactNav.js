// Etki düğümü / kaydı -> uygulama içi yer { page, search } (kayıt ayrıntısı ?item= ile açılır).
import { componentKeyOf } from '../../utils/permissions.js'

/** `node`: ImpactNode ya da { entityType, id, type }. `app`: { requirements, testCases }. */
export function itemLocation(node, app) {
  const id = node?.id || node?.entityId
  if (!id) return null
  const kind = node.entityType
  if (kind === 'glossary') return { page: 'glossary', search: `item=${encodeURIComponent(id)}` }
  const req = (app?.requirements || []).find((r) => r.id === id)
  const tc = (app?.testCases || []).find((r) => r.id === id)
  let page
  if (req) page = componentKeyOf('requirement', req.type)
  else if (tc) page = componentKeyOf('test', tc.type)
  else if (kind === 'testcase') page = componentKeyOf('test', node.type)
  else page = componentKeyOf('requirement', node.type)
  return { page, search: `item=${encodeURIComponent(id)}` }
}
