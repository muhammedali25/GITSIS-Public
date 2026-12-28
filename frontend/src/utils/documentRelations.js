export const LINK_KINDS = [
  'satisfies',
  'verifies',
  'references',
  'appendix',
  'derived',
  'supports',
  'other',
]

export const DASH = {
  verifies: '8 6',
  references: '1.5 5',
  appendix: '12 4 2 4',
  derived: '12 5',
  supports: '4 4',
  other: '6 4 1 4 1 4',
}

export function docName(doc) {
  return [doc?.code || doc?.shortCode, doc?.title].filter(Boolean).join(' · ')
}

export function relationDirection(kind, outgoing, lang) {
  if (kind === 'references') {
    if (lang === 'en') return outgoing ? 'Outgoing reference' : 'Incoming reference'
    return outgoing ? 'Giden atıf' : 'Gelen atıf'
  }
  if (lang === 'en') return outgoing ? 'Outgoing' : 'Incoming'
  return outgoing ? 'Giden' : 'Gelen'
}

export function relationLabel(t, link) {
  return link.kind === 'other' && link.customName ? link.customName : t(`dmap.kind.${link.kind}`)
}

export function relationSentence(t, link, from, to) {
  const name = link.customName?.trim()
  return link.kind === 'other' && name
    ? t('dmap.link.named', { from, to, name })
    : t(`dmap.kind.${link.kind}.hint`, { from, to })
}

export function validRelationName(value) {
  const name = value.trim()
  return [...name].length <= 100 && /[^\s\p{Cf}]/u.test(name) && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)
}
