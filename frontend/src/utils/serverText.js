// ============================================================================
//  serverText.js — Sunucunun ürettiği sabit metinlerdeki ham İngilizce değerlerin
//  (öğe türü, bağ türü, durum, alan adı, rol anahtarı) TR arayüzdeki GÖRÜNÜM
//  eşlemesi (baselineLabels.js ile aynı yaklaşım). Kayıtlı veri ve dışa aktarım
//  DEĞİŞMEZ. Bütün kalıplar sabit sunucu cümlelerine çapalıdır: kullanıcının
//  yazdığı metne (başlık, yorum, gerekçe) dokunulmaz.
// ============================================================================
import { fieldLabel } from '../components/baselines/baselineUtils.js'
import { linkTypeLabel, priorityLabel, statusLabel, typeLabel, valueLabel } from './valueLabels.js'
import { TEST_VERIFICATION_LABEL_KEY } from './testVerification.js'

const ENTITY = 'requirement|testcase|documentNode|glossary|hazard'
/** Güncelleme iletisinin başından öğe türü: gereksinim ve testte `description` "Metin"dir. */
const updatedEntity = (head) =>
  head.startsWith('Gereksinim ') ? 'requirement' : head.startsWith('Test ') ? 'testcase' : undefined
/** Ek yüklenebilen türler (testrun, defect) yorum alanında geçmez; yalnız ek iletilerinde aranır. */
const ATTACHMENT_ENTITY = `${ENTITY}|testrun|defect`
/** Şüpheli bağ yönü (yalnız TR iletide). */
const DIRECTION_TR = { source: 'kaynak', target: 'hedef', both: 'iki yön' }
const BUILTIN_TYPES = 'Requirement|Test'

/** `field` sütununda alan adı yerine öğe kimliği taşıyan satırlar (yorum kayıtları). */
const ITEM_REF = new RegExp(`^(?:${ENTITY}|hazard-thread):`)
export const isItemRefField = (field) => ITEM_REF.test(String(field ?? ''))

/** i18n karşılığı; yoksa ham değer. */
const lookup = (t, key, raw) => {
  const out = t(key)
  return out === key ? raw : out
}
/** Cümle içinde geçen sabit değer: küçük harfle. Bilinmeyen değer aynen. */
const word = (t, prefix, raw) => {
  const key = `${prefix}.${raw}`
  const out = t(key)
  return out === key ? raw : out.toLocaleLowerCase('tr-TR')
}
const role = (t, key) => lookup(t, `review.role.${key}`, lookup(t, `role.${key}`, key))
const entity = (t, type) => t(`audit.entity.${type}`)

/** Ham işlem kodu yerine okunur ad (bilinmeyen kod olduğu gibi). */
export function actionLabel(code, t) {
  return lookup(t, `audit.action.${code}`, code)
}

// [kalıp, (eşleşme, t) => eşleşen bölümün yeni metni]. Her kalıp ileti başına çapalıdır.
const AUDIT_RULES = [
  // Yorum ve ek iletilerindeki öğe türü
  [
    new RegExp(
      `^((?:Yorum zinciri açıldı|Yoruma yanıt|Yorum düzeltildi|Yorum silindi) \\()(${ENTITY})(?= )`,
    ),
    (m, t) => `${m[1]}${entity(t, m[2])}`,
  ],
  [
    new RegExp(`^(Ek eklendi: .* \\(|Ek kaldırıldı \\()(${ATTACHMENT_ENTITY})(?=\\)\\.$)`),
    (m, t) => `${m[1]}${entity(t, m[2])}`,
  ],
  // Bağ türü (parantezli biçimler: taşıma, içe aktarma, türetme, ağaç üstü; toplu geri alma)
  [
    /^((?:Bağ (?:kuruldu|kaldırıldı|koparıldı)(?: \([^«]*\))?|Toplu işlem bağı geri alındı): [^«]+)«([^»]+)»/,
    (m, t) => {
      const head = m[1].replace(
        'birincil Satisfies',
        () => `birincil ${linkTypeLabel('Satisfies', t)}`,
      )
      return `${head}«${linkTypeLabel(m[2], t)}»`
    },
  ],
  [
    /^(Şüpheli bağ temizlendi: \S+ \()([^,()]+), yön: (source|target|both|-)(?=\)\.)/,
    (m, t) => `${m[1]}${linkTypeLabel(m[2], t)}, yön: ${DIRECTION_TR[m[3]] ?? m[3]}`,
  ],
  [
    /^(Şüpheli bağın nedeni temizlendi \(\d+\): \S+ \()([^()]+)(?=\)\.)/,
    (m, t) => `${m[1]}${linkTypeLabel(m[2], t)}`,
  ],
  // Otomatik durum kademesi
  [
    /^(Durum otomatik güncellendi: )([^.>]+?) -> ([^.>]+?)(?=\.$)/,
    (m, t) => `${m[1]}${statusLabel(m[2], t)} → ${statusLabel(m[3], t)}`,
  ],
  // Güncelleme iletileri: parantez içindeki alan adları
  [
    /^((?:(?:Gereksinim|Test|Sözlük terimi|Proje|Belge) güncellendi|Değişiklik politikası güncellendi|\S+-\d+ güncellendi|\S+-\d+: hedef \S+ güncellendi) \()([^()"]+)(?=\)[:.])/,
    (m, t) =>
      `${m[1]}${m[2]
        .split(', ')
        .map((f) => fieldLabel(f, t, updatedEntity(m[1])))
        .join(', ')}`,
  ],
  // Yeni kayıt: tırnaklı başlıktan SONRAKİ yerleşik tip adı
  [
    new RegExp(
      `^(Yeni (?:gereksinim|test senaryosu)[^"]*".*" \\()(${BUILTIN_TYPES})(?=\\)(?:\\.| — ))`,
      's',
    ),
    (m, t) => `${m[1]}${typeLabel(m[2], t)}`,
  ],
  // Bulgu
  [
    /^(Bulgu BLG-\d+ açıldı \(.*, )(comment|question|change_proposal)\/(blocking|major|minor)(?=\) — )/,
    (m, t) => `${m[1]}${word(t, 'review.findingType', m[2])}/${word(t, 'review.severity', m[3])}`,
  ],
  [
    /^(Bulgu BLG-\d+ karara bağlandı: |Bulgu BLG-\d+ yazarı tarafından doğrulandı ve kapatıldı \(|Bulguya itiraz edildi: BLG-\d+ \(önceki karar )(accepted|partially_accepted|rejected)(?=[ ).])/,
    (m, t) => `${m[1]}${word(t, 'review.disposition', m[2])}`,
  ],
  // Gözden geçiren
  [
    /^(Gözden geçiren kararı \(GG-\d+, )([\w-]+)(\): .* -> )(acceptable_with_findings|not_acceptable|acceptable)(?=(?: \(elektronik imzalı\))?\.$)/,
    (m, t) => `${m[1]}${role(t, m[2])}${m[3]}${word(t, 'review.verdict', m[4])}`,
  ],
  [
    /^(Gözden geçiren (?:eklendi|muaf tutuldu|değişti|açık kampanyadan çıkarıldı) \(GG-\d+\): .* \()([\w-]+)(?=\)(?:\.$|; \d+ bulgusu korundu\.$))/,
    (m, t) => `${m[1]}${role(t, m[2])}`,
  ],
  [
    /^(Gözden geçiren güncellendi \(GG-\d+\): .* -> )([\w-]+)(?=(?: \(zorunlu\))?\.$)/,
    (m, t) => `${m[1]}${role(t, m[2])}`,
  ],
  // Değişiklik önerisi
  [
    /^(Değişiklik önerisi ONR-\d+ \([^,()]+, )([\w.]+)(?=\) — )/,
    (m, t) => `${m[1]}${fieldLabel(m[2], t, 'change-proposal')}`,
  ],
  [
    /^(Öneri ONR-\d+ )(accepted|partially_accepted|rejected|withdrawn)( \([^,()]+, )([\w.]+)(?=\))/,
    (m, t) =>
      `${m[1]}${word(t, 'review.proposal.status', m[2])}${m[3]}${fieldLabel(m[4], t, 'change-proposal')}`,
  ],
  [
    /^(Öneri ONR-\d+ geçersizleşti: \S+ ")([\w.]+)(?=" alanı )/,
    (m, t) => `${m[1]}${fieldLabel(m[2], t, 'change-proposal')}`,
  ],
  // Kusur, tehlike, test döngüsü, test koşumu
  [
    /^(Kusur güncellendi: \S+ \()(\w+) → (\w+)(?=\)\.$)/,
    (m, t) => `${m[1]}${word(t, 's10.def.status', m[2])} → ${word(t, 's10.def.status', m[3])}`,
  ],
  [
    /^(Tehlike güncellendi: \S+ \()(\w+) → (\w+)(?=\)\.$)/,
    (m, t) => `${m[1]}${word(t, 'hz.status', m[2])} → ${word(t, 'hz.status', m[3])}`,
  ],
  [
    /^(Test döngüsü güncellendi: .* → )(planned|in_progress|completed|cancelled)(?=\.$)/,
    (m, t) => `${m[1]}${word(t, 's10.cyc.status', m[2])}`,
  ],
  [
    /^(Test koşumu kaydedildi \()(Passed|Failed|Blocked)(?=, )/,
    (m, t) => `${m[1]}${word(t, 's10.cyc.row', m[2])}`,
  ],
  // Değişiklik talebi
  [
    /^(\S+: )(draft|submitted|in_analysis|approved|rejected|deferred|in_implementation|implemented|verified|closed) -> ([a-z_]+) \(([a-z_]+)\)(?=\.)/,
    (m, t) =>
      `${m[1]}${word(t, 'cr.status', m[2])} → ${word(t, 'cr.status', m[3])} (${word(t, 'cr.action', m[4])})`,
  ],
  [
    /^(\S+ kararı: )(approved|rejected|deferred)(?=[ .])/,
    (m, t) => `${m[1]}${word(t, 'cr.decision', m[2])}`,
  ],
]

/** Geçmiş kayıtları değiştirmeden yalnızca sistemin ürettiği tam iletileri gösterime uyarla. */
export function auditText(message, t, lang) {
  if (message === 'Doküman XLSX olarak kaydedildi.')
    return lang === 'en' ? 'Workbook saved as XLSX.' : message
  if (message === 'Özgün XLSX dosyası dışa aktarıldı.')
    return lang === 'en' ? 'Original XLSX file exported.' : message
  if (
    message === 'Klasik metin dokümanı Euro-Office ile kaydedildi.' ||
    message === 'Doküman DOCX olarak kaydedildi.'
  )
    return lang === 'en' ? 'Document saved as DOCX.' : 'Doküman DOCX olarak kaydedildi.'
  if (
    message === 'Özgün Euro-Office dokümanı dışa aktarıldı (docx).' ||
    message === 'Özgün DOCX dosyası dışa aktarıldı.'
  )
    return lang === 'en' ? 'Original DOCX file exported.' : 'Özgün DOCX dosyası dışa aktarıldı.'
  if (lang !== 'tr' || !message) return message
  for (const [re, to] of AUDIT_RULES) {
    const m = re.exec(message)
    if (m) return to(m, t) + message.slice(m[0].length)
  }
  return message
}

const STATUS_PREFIX = {
  defect: 's10.def.status',
  hazard: 'hz.status',
  'test-cycle': 's10.cyc.status',
  'change-request': 'cr.status',
  compliance: 'chain.cstatus',
}
/** Değişiklik talebinin kendi sözlüğü olan alanları. */
const CR_VALUE_PREFIX = {
  priority: 'cr.priority',
  category: 'cr.category',
  originKind: 'cr.origin',
}

/** Denetim satırındaki sabit değer (durum, onay, tip, öncelik...) -> görünen ad. */
export function auditValueLabel(entityType, field, value, t) {
  if (entityType === 'change-request' && Object.hasOwn(CR_VALUE_PREFIX, field))
    return lookup(t, `${CR_VALUE_PREFIX[field]}.${value}`, value)
  switch (field) {
    case 'docx':
      return typeof value === 'string'
        ? value.replace(/"euroOfficeHash"(?=\s*:)/g, '"docxHash"')
        : value
    case 'severity':
      // Kusur önemi; bulgu önemi (blocking...) ikinci sözlükten.
      return lookup(t, `s10.def.sev.${value}`, lookup(t, `review.severity.${value}`, value))
    case 'status': {
      const prefix = STATUS_PREFIX[entityType]
      return prefix ? lookup(t, `${prefix}.${value}`, value) : statusLabel(value, t)
    }
    case 'approvalStatus':
      return valueLabel('approval', value, t)
    case 'type':
      return typeLabel(value, t)
    case 'priority':
      return priorityLabel(value, t)
    case 'verificationStatus':
      return Object.hasOwn(TEST_VERIFICATION_LABEL_KEY, value)
        ? t(TEST_VERIFICATION_LABEL_KEY[value])
        : value
    case 'disposition':
      return lookup(t, `review.disposition.${value}`, value)
    case 'verdict':
      return lookup(t, `review.verdict.${value}`, value)
    default:
      return value
  }
}

/**
 * Veritabanında duran ESKİ bildirimlerin ham değerli başlık / gövdesi (yalnız TR, yalnız ilgili
 * türde). Kullanıcı metni taşıyan gövdeler (yorum, gerekçe) eşlemeye girmez.
 */
export function notificationText(n, t, lang) {
  // Kısıtlı kayıtta eski başlık veya gövde kalmış olsa bile ayrıntı gösterme.
  if (n.redacted) return { title: t('classification.restrictedActivity'), body: '' }
  let { title, body } = n
  if (n.type === 'document_appendix_revised' && n.target?.mainDocumentCode)
    return { title: t('dmap.link.revised', { code: n.target.mainDocumentCode }), body }
  if (lang !== 'tr') return { title, body }
  if (n.type === 'finding_raised')
    title = title?.replace(
      /^(\S+ için )(blocking|major|minor)(?= bulgu \(BLG-\d+\)$)/,
      (_, head, s) => `${head}${word(t, 'review.severity', s)}`,
    )
  if (n.type === 'proposal_created')
    title = title?.replace(
      /^(\S+ için değişiklik önerisi \()([\w.]+)(?=\)$)/,
      (_, head, f) => `${head}${fieldLabel(f, t, 'change-proposal')}`,
    )
  if (n.type === 'proposal_superseded')
    body = body?.replace(
      /^"([\w.]+)"(?= alanı başka bir yoldan değişti\.$)/,
      (_, f) => `"${fieldLabel(f, t, 'change-proposal')}"`,
    )
  // Alan listesi: yalnız her parça alan anahtarı biçimindeyse (ASCII, boşluksuz) çevrilir.
  if (n.type === 'watched_item_changed' && /^[a-z][\w.]*(, [a-z][\w.]*)*$/.test(body || ''))
    body = body
      .split(', ')
      .map((f) => fieldLabel(f, t, 'change-proposal'))
      .join(', ')
  if (n.type === 'defect_updated')
    body = body?.replace(
      /^Durum: (\w+)$/,
      (_, s) => `Durum: ${lookup(t, `s10.def.status.${s}`, s)}`,
    )
  return { title, body }
}
