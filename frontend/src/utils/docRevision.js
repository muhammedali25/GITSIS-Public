// Keep immutable historical labels intact. Display old alphabetic versions on the numeric scale.
export function versionNumber(value) {
  const label = String(value ?? '').trim()
  if (/^[A-Z]{1,3}$/.test(label)) {
    return '1.' + ([...label].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1)
  }
  return label || '1.0'
}

/** @returns {'none'|'plain'|'draft'|'draftAfter'|'baselined'} */
export function revisionKind(doc) {
  if (!doc?.versionLabel) return 'none'
  if (doc.versionState === 'baselined') return 'baselined'
  if (doc.versionState === 'draft')
    return doc.lastBaselineLabel && doc.lastBaselineLabel !== doc.versionLabel
      ? 'draftAfter'
      : 'draft'
  return 'plain'
}

/** Tek satır sürüm metni ('' = sürüm etiketi yok). */
export function revisionText(doc, t) {
  const kind = revisionKind(doc)
  if (kind === 'none') return ''
  return t(`docrev.${kind}`, {
    v: versionNumber(doc.versionLabel),
    b: versionNumber(doc.lastBaselineLabel),
  })
}

/** Açıklama (title / ipucu) metni; yalın etikette boş. */
export function revisionHint(doc, t) {
  const kind = revisionKind(doc)
  if (kind === 'none' || kind === 'plain') return ''
  return t(`docrev.hint.${kind}`, {
    v: versionNumber(doc.versionLabel),
    b: versionNumber(doc.lastBaselineLabel),
  })
}
