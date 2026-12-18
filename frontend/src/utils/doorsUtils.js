// ============================================================================
//  doorsUtils.js — Klasik DOORS eşleme profili ve dosya alışverişi için saf yardımcılar (Adım 11, 18 §7).
//  Profil içeriği (`content`) sunucu biçimidir; form taslağı satır dizileriyle çalışır ve gönderimde
//  yeniden kurulur. Yerleşik öznitelik eşlemeleri sunucudan gelir (`builtinAttributes`); profilde adı
//  geçmeyen DOORS alanları için geçerlidir. Güvenlik / doğrulama sınırı sunucudur.
// ============================================================================
export const PROFILE_FORMAT = 'gitsis-doors-profile-v1'
export const PROFILE_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
export const ATTR_KEY_RE = /^[a-z0-9_]{1,64}$/i

/** Sabit hedefler (18 §7.1); `attribute:<anahtar>` proje öznitelik tanımlarından seçilir. */
export const PLAIN_TARGETS = [
  'title',
  'heading',
  'description',
  'field',
  'plannedVerificationMethod',
  'identity',
  'ignore',
]
export const REIMPORT_ACCEPT = '.reqif,.reqifz,.xml,.csv,.tsv,.txt,.xlsx'
export const isReqifFile = (name) => /\.(reqifz?|xml)$/i.test(String(name || ''))
export const isTableFile = (name) => /\.(csv|tsv|txt|xlsx)$/i.test(String(name || ''))
export const doorsKindOf = (name) =>
  isReqifFile(name) ? 'reqif' : isTableFile(name) ? 'table' : null

export const blankProfileForm = () => ({
  key: '',
  name: '',
  defaultItemType: '',
  modules: [],
  attributes: [],
  relations: [],
  identityColumn: 'Absolute Number',
  moduleName: '',
  textFormat: 'xhtml',
  reason: '',
})

export function profileToForm(profile) {
  const c = profile?.content || {}
  return {
    key: profile?.key || '',
    name: profile?.name || '',
    defaultItemType: c.defaultItemType || '',
    modules: (c.modules || []).map((m) => ({
      match: m.match || '',
      itemType: m.itemType || '',
      documentId: m.documentId || '',
    })),
    attributes: (c.attributes || []).map((a) => ({
      doors: a.doors || '',
      target: a.target || 'ignore',
    })),
    relations: (c.relations || []).map((r) => ({
      doors: r.doors || '',
      linkType: r.linkType || '',
      upper: r.upper || 'target',
    })),
    identityColumn: c.csv?.identityColumn || 'Absolute Number',
    moduleName: c.csv?.moduleName || '',
    textFormat: c.export?.textFormat || 'xhtml',
    reason: '',
  }
}

/** Form → sunucu `content` (boş satırlar atılır). */
export function formToContent(f) {
  return {
    defaultItemType: f.defaultItemType || null,
    modules: f.modules
      .filter((m) => m.match.trim())
      .map((m) => ({
        match: m.match.trim(),
        itemType: m.itemType || null,
        documentId: m.documentId || null,
      })),
    attributes: f.attributes
      .filter((a) => a.doors.trim())
      .map((a) => ({ doors: a.doors.trim(), target: a.target })),
    relations: f.relations
      .filter((r) => r.doors.trim() && r.linkType)
      .map((r) => ({ doors: r.doors.trim(), linkType: r.linkType, upper: r.upper })),
    csv: {
      identityColumn: f.identityColumn.trim() || 'Absolute Number',
      moduleName: f.moduleName.trim() || null,
    },
    export: { textFormat: f.textFormat },
  }
}

const lc = (s) =>
  String(s || '')
    .trim()
    .toLowerCase()
const reasonOk = (r) => String(r || '').replace(/[^\p{L}\p{N}]/gu, '').length >= 3

/** İstemci ön denetimi (sunucu esastır): ilk sorunun anahtarı ({ field, index? }) ya da null. */
export function profileProblem(f, { creating = false } = {}) {
  if (creating && !PROFILE_KEY_RE.test(f.key)) return { field: 'key' }
  if (!f.name.trim()) return { field: 'name' }
  const seen = new Set()
  for (let i = 0; i < f.attributes.length; i += 1) {
    const a = f.attributes[i]
    if (!a.doors.trim()) continue
    if (seen.has(lc(a.doors))) return { field: 'attrDuplicate', index: i }
    seen.add(lc(a.doors))
    if (a.target.startsWith('attribute:') && !ATTR_KEY_RE.test(a.target.slice(10)))
      return { field: 'attrTarget', index: i }
  }
  for (let i = 0; i < f.relations.length; i += 1) {
    const r = f.relations[i]
    if (r.doors.trim() && !r.linkType) return { field: 'relLinkType', index: i }
  }
  if (!reasonOk(f.reason)) return { field: 'reason' }
  return null
}

/** Önizleme / uygulama gövdesi için çok parçalı alanlar (dosya hariç). */
export function doorsFields({ module: mod, relations = true, sheetName, headerRow } = {}) {
  return {
    ...(mod ? { module: mod } : {}),
    ...(relations === false ? { relations: 'false' } : {}),
    ...(sheetName ? { sheetName } : {}),
    ...(headerRow ? { headerRow: Number(headerRow) } : {}),
  }
}

/** Önizlemedeki `doors` raporundan görünür sayaçlar (içerik göstermeden; HIDDEN_MATCH yalnız sayı). */
export function reportCounters(preview) {
  const d = preview?.doors || {}
  const hiddenRows = (preview?.rows || []).filter((r) => r.code === 'HIDDEN_MATCH').length
  const c = preview?.counts || {}
  const used = (c.new || 0) + (c.changed || 0) + (c.unchanged || 0) + (c.error || 0)
  const headings = (d.headings || []).length
  return {
    // Boş nesne: dosyada olup silinmiş / başlık / satıra dönüşen olmayanlar (atlanır).
    empty: Math.max(0, (d.objects ?? 0) - (d.deleted ?? 0) - headings - used),
    objects: d.objects ?? 0,
    headings: (d.headings || []).length,
    oleRemoved: d.oleRemoved ?? 0,
    deleted: d.deleted ?? 0,
    tableInternal: d.tableInternal ?? 0,
    missingIdentity: d.missingIdentity ?? 0,
    unmapped: Object.keys(d.unmappedAttributes || {}).length,
    hidden: Math.max(d.identities?.hidden ?? 0, hiddenRows),
    relations: d.relations || null,
  }
}

/** Yeni nesne oluşturmak için profilde madde tipi gerekir (sunucu `type` alanını profilden alır). */
export const needsProfileItemType = (preview, selNewCount) => selNewCount > 0 && !preview?.itemType

/** Dosyadaki modül seçenekleri: DOORS_MODULE_REQUIRED hatasından ya da önizlemedeki modulesInFile'dan. */
export const modulesOf = (src) =>
  (src?.data?.modules || src?.modulesInFile || []).map((m) => ({
    id: m.id,
    name: m.name,
    objects: m.objects,
  }))

/** İndirilen profil JSON'unu okur: { profile } ya da { error: 'notJson' | 'format' }. */
export function parseProfileJson(text) {
  let obj
  try {
    obj = JSON.parse(text)
  } catch {
    return { error: 'notJson' }
  }
  if (!obj || obj.format !== PROFILE_FORMAT || typeof obj.content !== 'object')
    return { error: 'format' }
  return { profile: obj }
}

/** Profil anahtarı önerisi: ad → küçük harf, tire. */
export function suggestKey(name) {
  return String(name || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}
