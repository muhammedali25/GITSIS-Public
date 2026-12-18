import { LINK_TYPE } from './constants.js'
import { buildVerificationIndex, verificationOf, VERIFICATION } from './verification.js'

// This is the verification rate of visible requirements linked to this test.
// A successful run alone is not proof that a requirement is verified.
function snapshot(id, { requirements, testCases, links }) {
  if (![requirements, testCases, links].every((rows) => Array.isArray(rows) && !rows.truncated))
    return null
  const test = testCases.find((r) => r.id === id)
  if (!test) return null
  const targets = new Set(
    links.filter((l) => l.type === LINK_TYPE.VERIFIES && l.toId === id).map((l) => l.fromId),
  )
  if (!targets.size) return null
  const visible = requirements.filter((r) => targets.has(r.id))
  if (!visible.length) return null
  const related = links.filter((l) => l.type === LINK_TYPE.VERIFIES && targets.has(l.fromId))
  const index = buildVerificationIndex(related, testCases, visible)
  const verified = visible.filter(
    (r) => verificationOf(index, r.id).state === VERIFICATION.VERIFIED,
  ).length
  return { ids: new Set(visible.map((r) => r.id)), verified, label: test.text_id || '' }
}

export function runVerificationChange(id, before, after) {
  if (!id || !before || !after) return null
  const next = snapshot(id, after)
  if (!next) return null
  const previous = snapshot(id, before)
  if (
    !previous ||
    previous.ids.size !== next.ids.size ||
    [...previous.ids].some((key) => !next.ids.has(key))
  )
    return null
  return { from: previous.verified, to: next.verified, total: next.ids.size, label: next.label }
}
