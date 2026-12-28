// One primary removal action. Permanent deletion stays separate from removing a document row.
export function contextGroups(items, enabled = true) {
  if (!enabled) return { first: items, more: [], last: [] }
  const remove = items.find((item) => ['delete', 'del', 'trash', 'remove'].includes(item.key))
  const last = remove ? [{ ...remove, separatorBefore: items.length > 1 }] : []
  const actions = remove ? items.filter((item) => item !== remove) : items
  const count = Math.max(3, actions.filter((item) => item.primary).length)
  if (items.length <= 5 || actions.length <= count + 1) return { first: actions, more: [], last }
  return { first: actions.slice(0, count), more: actions.slice(count), last }
}
