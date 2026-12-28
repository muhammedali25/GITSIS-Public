import { recordSearchText } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'
import { removeTadToken, tadPlain } from './tadText.js'
import { translate } from '../../i18n/translate.js'

// The picker edits a delta, never a replacement set. An untouched selection
// (including one toggled back to its original state) has no wire field.
function delta(add, remove, reason) {
  if (remove.length) return { add, remove, reason: reason ?? '' }
  if (add.length) return { add }
}

export function canToggleTadRequirement(row) {
  return row.linked
    ? Boolean(row.canRemove && row.linkId && row.token)
    : Boolean(row.canAdd && Number.isSafeInteger(row.version) && row.version > 0)
}

export function toggleTadRequirement(changes, row, checked) {
  if (!canToggleTadRequirement(row)) return changes
  const add = (changes?.add ?? []).filter((item) => item.requirementId !== row.id)
  const remove = (changes?.remove ?? []).filter((item) => item.linkId !== row.linkId)
  if (checked && !row.linked) add.push({ requirementId: row.id, version: row.version })
  if (!checked && row.linked) remove.push({ linkId: row.linkId, token: row.token })
  return delta(add, remove, changes?.reason)
}

// Never rebind a pending removal to a new token after a concurrent edit.
export function reconcileTadLinks(changes, rows) {
  if (!changes) return
  const available = rows.filter(canToggleTadRequirement)
  const versions = new Map(available.filter((r) => !r.linked).map((r) => [r.id, r.version]))
  const tokens = new Map(available.filter((r) => r.linked).map((r) => [r.linkId, r.token]))
  const add = changes.add.filter((a) => versions.get(a.requirementId) === a.version)
  const remove = (changes.remove ?? []).filter((r) => tokens.get(r.linkId) === r.token)
  if (add.length === changes.add.length && remove.length === (changes.remove?.length ?? 0))
    return changes
  return delta(add, remove, changes.reason)
}

export function missingTadReason(changes) {
  if (!changes?.remove?.length) return false
  const text = changes.reason ?? ''
  return text.length > 500 || (text.match(/[\p{L}\p{N}]/gu) ?? []).length < 3
}

export function tadLinkConflict(code) {
  return code === 'TAD_LINKS_STALE' || code === 'VERSION_CONFLICT'
}

export function tadLinkError(code, t) {
  if (
    [
      'DOCUMENT_LINK_REQUIRED',
      'DOCUMENT_LINK_DIRECTION',
      'DOCUMENT_LINK_AMBIGUOUS',
      'LOCKED_ENDPOINT',
      'LINK_RULE_FORBIDDEN',
      'LINK_TYPE_INACTIVE',
      'ITEM_TYPE_INACTIVE',
      'NO_RULE',
    ].includes(code)
  )
    return t('lw.reason.' + code)
}

export function tadRefreshMessage(lang) {
  return translate('spec.s.theRequirementsOrLinksChangedReview', undefined, lang)
}

// Match the server's whole, case-sensitive tokens. A source reference that
// predates this edit is not an instruction to restore a removed link.
const refToken = /[\p{L}\p{M}\p{N}._-]+/gu
export function newTadReferenceCodes(notes, saved) {
  const tokens = String(tadPlain(notes) ?? '').match(refToken) ?? []
  const current = new Set(tokens.filter((token) => token.length <= 120))
  if (saved) {
    const steps = saved.tad_steprefs?.replace(/^\s*\d+\.\s+/gm, '')
    for (const text of [tadPlain(saved.tad_refs), saved.tad_addressed, steps]) {
      for (const token of text?.match(refToken) ?? []) current.delete(token)
    }
  }
  return current
}

export function withoutTadCode(notes, code) {
  return removeTadToken(notes, code, refToken)
}

const normalize = (text) => foldLoose(text).trim().replace(/\s+/g, ' ')

export function tadSearchEntry(row) {
  return {
    row,
    code: normalize(row.text_id),
    name: normalize(recordSearchText(row)),
    disabled: !canToggleTadRequirement(row),
  }
}

// Only a unique full code or name can be chosen with Enter. Partial matches
// and duplicate names need an explicit choice, even when the list is clipped.
export function findTadRequirements(entries, query) {
  const term = normalize(query)
  if (!term) return { matches: entries, exact: [] }
  const exact = []
  const partial = []
  for (const entry of entries) {
    const { code, name } = entry
    if (
      code === term ||
      name === term ||
      `${code} ${name}` === term ||
      `${name} ${code}` === term ||
      `${name} (${code})` === term
    )
      exact.push(entry)
    else if (code.includes(term) || name.includes(term)) partial.push(entry)
  }
  return { matches: [...exact, ...partial], exact }
}
