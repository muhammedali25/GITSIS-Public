import { LINK_TYPE } from '../../utils/constants.js'

// The sentence in LinkRelationPreview reads from the child to the parent.
export function flowEnds(link) {
  return link.type === LINK_TYPE.SATISFIES || link.type === LINK_TYPE.VERIFIES
    ? [link.toId, link.fromId]
    : [link.fromId, link.toId]
}

// Both ends describe the same stored link, regardless of which row is selected.
export function satisfactionSentence(link, codeOf, t) {
  if (link?.type !== LINK_TYPE.SATISFIES) return null
  const [childId, parentId] = flowEnds(link)
  const child = codeOf(childId)
  const parent = codeOf(parentId)
  return child && parent ? t('lw.detail.satisfies', { child, parent }) : t('lw.detail.hidden')
}
