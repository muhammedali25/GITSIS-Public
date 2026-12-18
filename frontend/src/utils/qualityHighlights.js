// ============================================================================
//  qualityHighlights.js — Canlı kalite alt çizgilerinin ortak kaydı. CSS Custom Highlight
//  API'sinde `qa-<ciddiyet>` adları sayfa geneldir; her düzenleyici yalnız KENDİ aralıklarını
//  yazar ve siler, sayfaya bütün sahiplerin birleşimi çizilir.
// ============================================================================
import { SEVERITIES } from '../components/quality/qualityUtils.js'

const owners = new Map() // ownerId -> { blocking: Range[], major, minor, info }

export function supportsHighlights() {
  return typeof CSS !== 'undefined' && CSS.highlights && typeof window.Highlight === 'function'
}

function repaint() {
  if (!supportsHighlights()) return
  for (const severity of SEVERITIES) {
    const ranges = [...owners.values()].flatMap((o) => o[severity] || [])
    if (ranges.length) CSS.highlights.set(`qa-${severity}`, new window.Highlight(...ranges))
    else CSS.highlights.delete(`qa-${severity}`)
  }
}

export function setQualityRanges(ownerId, bySeverity) {
  owners.set(ownerId, bySeverity)
  repaint()
}

export function clearQualityRanges(ownerId) {
  if (owners.delete(ownerId)) repaint()
}
