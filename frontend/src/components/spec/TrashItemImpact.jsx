import { useLang } from '../../context/LanguageContext.jsx'

/** Sunucunun çöpe taşımayı durdurma nedeni, kullanıcının yapabileceği iş ile. Tanınmazsa null. */
export const trashErrorKey = (code) =>
  code === 'LOCKED_ENDPOINT' ? 'spec.trash.lockedEndpoint' : null

// Only inspect the collections already visible to this user. Never display
// an inaccessible endpoint, even if a link id remains in a stale collection.
export function trashBlocker(node, nodes, requirements) {
  if (!node) return null
  if (node.requirement?.locked) return 'spec.trash.locked'
  const id = node.requirementId || node.requirement?.id
  if (
    nodes.some((n) => n.parentNodeId === node.id) ||
    (id && requirements.some((r) => !r.deletedAt && r.parentId === id))
  )
    return 'spec.trash.children'
  return null
}

export default function TrashItemImpact({ app, node, blocker }) {
  const { t } = useLang()
  if (blocker) return <p role="alert">{t(blocker)}</p>
  const id = node.requirementId || node.requirement?.id
  const stale =
    app.loading || app.loadError || (app.loadedProjectId && app.projectId !== app.loadedProjectId)
  const links =
    stale || !id ? [] : (app.links || []).filter((l) => l.fromId === id || l.toId === id)
  const peers = new Set(links.map((l) => (l.fromId === id ? l.toId : l.fromId)))
  const labels = []
  for (const [collection, label] of [
    [app.requirements, 'requirement'],
    [app.testCases, 'test'],
    [app.glossary, 'term'],
  ]) {
    for (const row of collection || []) {
      if (!peers.has(row.id) || row.deletedAt) continue
      const name = [row.text_id, row.title || row.term].filter(Boolean).join(' · ')
      if (name) labels.push({ id: row.id, label, name })
    }
  }
  const partial = stale || !app.links || app.listTruncated?.links || labels.length !== peers.size
  return (
    <div className="space-y-2" role="alert" data-testid="trash-item-impact">
      <p>{t('spec.node.convert.purge.warning')}</p>
      {!stale && app.links && (
        <p className="font-semibold">
          {t(links.length ? 'spec.trash.links' : 'spec.trash.none', { n: links.length })}
        </p>
      )}
      {!!labels.length && (
        <ul className="max-h-32 space-y-1 overflow-y-auto text-xs" tabIndex={0}>
          {labels.map((row) => (
            <li className="break-words" key={row.id}>
              <span className="font-semibold">{t('spec.trash.' + row.label)}</span> · {row.name}
            </li>
          ))}
        </ul>
      )}
      {partial && <p>{t('spec.trash.partial')}</p>}
      <p>{t('spec.trash.restore')}</p>
    </div>
  )
}
