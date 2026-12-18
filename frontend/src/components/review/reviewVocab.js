// Gözden geçirme sözlüğü: önem, bulgu/kampanya/öneri durumu -> rozet tonu + glif.
// Renk tek başına anlam taşımaz: her girdide glif ve metin vardır (05 §5.5).
export const SEVERITY_VOCAB = {
  blocking: { tone: 'err', glyph: '■' },
  major: { tone: 'warn', glyph: '▲' },
  minor: { tone: 'neutral', glyph: '●' },
}
export const FINDING_STATUS_VOCAB = {
  open: { tone: 'info', glyph: '○' },
  dispositioned: { tone: 'violet', glyph: '◐' },
  reopened: { tone: 'warn', glyph: '↺' },
  closed: { tone: 'ok', glyph: '✓' },
  withdrawn: { tone: 'neutral', glyph: '–' },
}
export const CAMPAIGN_STATUS_VOCAB = {
  draft: { tone: 'neutral', glyph: '○' },
  open: { tone: 'info', glyph: '●' },
  in_disposition: { tone: 'violet', glyph: '◐' },
  closed: { tone: 'ok', glyph: '✓' },
  cancelled: { tone: 'neutral', glyph: '✕' },
}
export const PROPOSAL_STATUS_VOCAB = {
  open: { tone: 'info', glyph: '○' },
  accepted: { tone: 'ok', glyph: '✓' },
  partially_accepted: { tone: 'ok', glyph: '◐' },
  rejected: { tone: 'err', glyph: '✕' },
  withdrawn: { tone: 'neutral', glyph: '–' },
  superseded: { tone: 'warn', glyph: '!' },
}
export const THREAD_STATUS_VOCAB = {
  open: { tone: 'info', glyph: '○' },
  reopened: { tone: 'warn', glyph: '↺' },
  resolved: { tone: 'ok', glyph: '✓' },
}
export const VERDICT_VOCAB = {
  acceptable: { tone: 'ok', glyph: '✓' },
  acceptable_with_findings: { tone: 'warn', glyph: '◐' },
  not_acceptable: { tone: 'err', glyph: '✕' },
}
export const SEVERITY_ORDER = { blocking: 0, major: 1, minor: 2 }
