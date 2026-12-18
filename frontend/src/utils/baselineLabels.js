// ============================================================================
//  baselineLabels.js — Sunucunun ürettiği baseline / sürüm metinlerinin GÖRÜNÜM eşlemesi (yalnız gösterim:
//  kayıtlı ad ASLA değişmez). Otomatik güvenlik kopyasının adı sunucuda ASCII gelir ("Guvenlik kopyasi: …",
//  "[otomatik] Geri yukleme oncesi …"); owner terimi "Otomatik yedek". Kullanıcının verdiği adlara dokunulmaz.
// ============================================================================
const SAFETY_DOC = /^Guvenlik kopyasi:\s*(.*)$/
const SAFETY_RESTORE = /^\[otomatik\]\s*Geri yukleme oncesi\s*(.*)$/
const LIVE = /^Canli durum$/
const RESTORE_NOTE = /^Geri yukleme:\s*(.*)$/

/** Baseline / yedek adı -> görünen ad (bilinen sunucu öneklerinde çevrilmiş; aksi halde aynen). */
export function baselineName(name, t) {
  const s = String(name ?? '')
  let m = SAFETY_DOC.exec(s)
  if (m) return t('bl.name.safetyDoc', { rest: m[1] }).trim()
  m = SAFETY_RESTORE.exec(s)
  if (m) return t('bl.name.safetyRestore', { rest: m[1] }).trim()
  if (LIVE.test(s)) return t('bl.name.live')
  return s
}

/** Sürüm değişiklik notu -> görünen not ("Geri yukleme: <ad>" önekini çevirir; ad da eşlenir). */
export function versionNoteLabel(note, t) {
  const s = String(note ?? '')
  const m = RESTORE_NOTE.exec(s)
  if (m) return t('bl.name.restoreNote', { name: baselineName(m[1], t) })
  return s
}
