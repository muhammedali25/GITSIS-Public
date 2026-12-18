// ============================================================================
//  windowing.js — bagimliliksiz satir pencereleme (virtualization) hesaplari.
//  Saf islevler: yukseklikler (olculen ya da tahmini) -> birikimli ofsetler ->
//  gorunur aralik. Tablo bileseni (useWindowedRows) bunlari DOM olcumleriyle
//  besler; burada DOM yoktur, bu yuzden birim testle dogrulanir.
// ============================================================================

/** Bu sayidan fazla satir cizilecekse govde pencerelenir (altinda davranis aynen korunur). */
export const WINDOW_THRESHOLD = 300
/** Gorunur alanin ust ve altinda ek olarak cizilen satir sayisi. */
export const WINDOW_OVERSCAN = 12
/** Yogunluk basina tahmini satir yuksekligi (px); ui-row-compact/normal/comfortable ile ayni. */
export const ESTIMATE_BY_DENSITY = { compact: 28, normal: 36, comfortable: 48 }
export const DEFAULT_ESTIMATE = 64

/**
 * Birikimli ofsetler: offsets[i] = i. satirin ust kenari, offsets[count] = toplam yukseklik.
 * `heightAt(i)` o satirin (olculen ya da tahmini) yuksekligini verir.
 */
export function buildOffsets(count, heightAt) {
  const out = new Float64Array(count + 1)
  let y = 0
  for (let i = 0; i < count; i += 1) {
    out[i] = y
    y += heightAt(i)
  }
  out[count] = y
  return out
}

/** `y` konumunu iceren satirin indeksi ([0, count-1] araligina sikistirilir). */
export function indexAtOffset(offsets, y) {
  const count = offsets.length - 1
  if (count <= 0) return 0
  if (y <= 0) return 0
  if (y >= offsets[count]) return count - 1
  let lo = 0
  let hi = count - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (offsets[mid] <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Cizilecek satir araligi [start, end). `top`/`bottom`: gorunur alanin govde koordinatindaki
 * ust/alt kenari. Bos liste -> {0,0}.
 */
export function rangeFor(offsets, top, bottom, overscan = WINDOW_OVERSCAN) {
  const count = offsets.length - 1
  if (count <= 0) return { start: 0, end: 0 }
  const first = indexAtOffset(offsets, top)
  const last = indexAtOffset(offsets, Math.max(bottom, top))
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(count, last + 1 + overscan),
  }
}

/**
 * Odaktaki satir pencerenin biraz disina ciktiysa (klavye gezinmesi) araliga katilir; cok uzaksa
 * (fare tekeriyle uzaklasildi) katilmaz, yoksa tum aradaki satirlar cizilirdi.
 */
export function pinRange(range, pinIndex, maxExtend = 60) {
  if (pinIndex == null || pinIndex < 0) return range
  if (pinIndex >= range.start && pinIndex < range.end) return range
  if (pinIndex < range.start && range.start - pinIndex <= maxExtend)
    return { start: pinIndex, end: range.end }
  if (pinIndex >= range.end && pinIndex + 1 - range.end <= maxExtend)
    return { start: range.start, end: pinIndex + 1 }
  return range
}

/**
 * Bir satiri gorunur kilmak icin kaydirma konumu. `rowTop`/`rowBottom` kaydirma icerigi
 * koordinatinda, `scrollPos` mevcut kaydirma, `viewport` gorunur yukseklik, `headerH` yapisik
 * baslik yuksekligi. Degisiklik gerekmiyorsa `scrollPos` aynen doner.
 */
export function scrollTargetFor({ rowTop, rowBottom, scrollPos, viewport, headerH = 0, align }) {
  const h = rowBottom - rowTop
  if (align === 'start') return Math.max(0, rowTop - headerH)
  if (align === 'center') return Math.max(0, rowTop - (viewport - h) / 2)
  const viewTop = scrollPos + headerH
  const viewBottom = scrollPos + viewport
  if (rowTop < viewTop) return Math.max(0, rowTop - headerH)
  if (rowBottom > viewBottom) {
    // satir gorunur alandan uzunsa ustunu goster
    return h + headerH > viewport ? Math.max(0, rowTop - headerH) : rowBottom - viewport
  }
  return scrollPos
}

/** En yakin kaydirilabilir ata (yoksa null = pencere). `start` sinirin icindeki ilk kandidattir. */
export function findScrollParent(start) {
  for (
    let el = start;
    el && el !== document.body && el !== document.documentElement;
    el = el.parentElement
  ) {
    const oy = getComputedStyle(el).overflowY
    if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return el
  }
  return null
}
