import { LINK_TYPE } from '../../utils/constants.js'

// The sentence in LinkRelationPreview reads from the child to the parent.
export function flowEnds(link) {
  return link.type === LINK_TYPE.SATISFIES || link.type === LINK_TYPE.VERIFIES
    ? [link.toId, link.fromId]
    : [link.fromId, link.toId]
}
