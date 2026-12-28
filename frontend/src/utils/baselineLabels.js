// ============================================================================
//  baselineLabels.js — Sunucunun ürettiği baseline / sürüm metinlerinin GÖRÜNÜM eşlemesi (yalnız gösterim:
//  kayıtlı ad ASLA değişmez). Otomatik güvenlik kopyasının adı sunucuda ASCII gelir ("Guvenlik kopyasi: …",
//  "[otomatik] Geri yukleme oncesi …"); owner terimi "Otomatik yedek". Kullanıcının verdiği adlara dokunulmaz.
// ============================================================================
const SAFETY_DOC = /^Guvenlik kopyasi:\s*(.*)$/
const SAFETY_RESTORE = /^\[otomatik\]\s*Geri yukleme oncesi\s*(.*)$/
const LIVE = /^Canli durum$/
const RESTORE_NOTE = /^Geri yukleme:\s*(.*)$/

// Project snapshots also contain rows used to interpret or verify the records in the tabs.
const snapshotTypes = {
  externalParent: ['Kapsam dışı üst kayıt', 'Out-of-scope parent'],
  navLayout: ['Menü düzeni', 'Menu layout'],
  component: ['Bileşen', 'Component'],
  projectSettings: ['Proje ayarları', 'Project settings'],
  approval: ['Onay kaydı', 'Approval'],
  comment: ['Yorum', 'Comment'],
  history: ['Gereksinim geçmişi', 'Requirement history'],
  testRun: ['Test koşumu', 'Test run'],
  itemType: ['Madde türü', 'Item type'],
  linkType: ['Bağlantı türü', 'Link type'],
  linkRule: ['Bağlantı kuralı', 'Link rule'],
  workflow: ['Yaşam döngüsü', 'Workflow'],
  dataModel: ['Veri modeli', 'Data model'],
  reviewRecord: ['Gözden geçirme kaydı', 'Review record'],
  thread: ['Yorum dizisi', 'Discussion thread'],
  captureMeta: ['Anlık görüntü bilgileri', 'Snapshot details'],
  integrity: ['Bütünlük doğrulaması', 'Integrity check'],
}

export function snapshotTypeLabel(type, t) {
  const key = `diff.entity.${type}`
  const label = t(key)
  if (label !== key) return label
  const en = t('lang.code') === 'en'
  return snapshotTypes[type]?.[en ? 1 : 0] || (en ? 'Other records' : 'Diğer kayıtlar')
}

export function snapshotModuleLabel(type, t) {
  const key = `module.${type}`
  const label = t(key)
  if (label !== key) return label
  return t('lang.code') === 'en' ? 'Other module' : 'Diğer modül'
}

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
