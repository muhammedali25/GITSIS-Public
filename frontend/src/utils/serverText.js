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
import { stripHtml } from './format.js'
import { englishNotification } from './notificationTexts.js'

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
const role = (t, key) => lookup(t, `role.${key}`, key)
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
    /^((?:Bağ(?:lantı)? (?:kuruldu|kaldırıldı|koparıldı)(?: \([^«]*\))?|Bağlantı gerekçesi (?:güncellendi|kaldırıldı)|Toplu işlem (?:bağı|bağlantısı) geri alındı): [^«]+)«([^»]+)»/,
    (m, t) => {
      const head = m[1].replace(
        'birincil Satisfies',
        () => `birincil ${linkTypeLabel('Satisfies', t)}`,
      )
      return `${head}«${linkTypeLabel(m[2], t)}»`
    },
  ],
  [
    /^(Şüpheli bağ(?:lantı)? temizlendi: \S+ \()([^,()]+), yön: (source|target|both|-)(?=\)\.)/,
    (m, t) => `${m[1]}${linkTypeLabel(m[2], t)}, yön: ${DIRECTION_TR[m[3]] ?? m[3]}`,
  ],
  [
    /^(Şüpheli (?:(?:bağın|bağlantının) nedeni temizlendi \(\d+\)|işareti kalktı, içerik eski haline döndü): \S+(?: -> \S+)? \()([^()]+)(?=\)\.)/,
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

// ---------------------------------------------------------------------------
//  Kaydın cümlesi. İngilizce ekranda kayıttaki Türkçe cümle hiç görünmez, Türkçe ekranda yalnız
//  eski sürümlerin teknik cümleleri bugünkü sözlerle kurulur.
// ---------------------------------------------------------------------------

const BATCH = /\s*\[toplu:([0-9a-f-]{8,36})\]\s*$/i

/** Adı zaten yazılan tip ve rolün ayraçtaki iç anahtarı ile aktarma numarası okuyana bir şey söylemez. */
export const withoutKeys = (message, action) =>
  action === 'DOCTYPE_CREATE' || action === 'DOCTYPE_DELETE'
    ? message.replace(/ \([a-z0-9][a-z0-9-]*\)\.$/, '.')
    : /^MEMBER_/.test(action)
      ? message.replace(/ \([a-z][a-z0-9_]*\)(?= ->|\)?\.)/g, '')
      : message.replace(/ \[ice alma [0-9a-f]{8}\]$/, '')

/** İletinin sonundaki toplu işlem işareti: { message, batchId }. İşaret ekranda görünmez. */
export function splitBatch(message) {
  const m = typeof message === 'string' ? BATCH.exec(message) : null
  return m ? { message: message.slice(0, m.index), batchId: m[1] } : { message, batchId: null }
}

const capital = (text, lang) => text.charAt(0).toLocaleUpperCase(lang) + text.slice(1)
/** Tek kayıt için ayrı cümlesi olan anahtarlar (İngilizce tekil). */
export const counted = (t, key, n) => t(Number(n) === 1 ? `${key}.one` : key, { n })

const PARTS = [
  [/^(?:“(.+)” başlığı|(?:baslik|heading) "(.+)")$/s, 'heading'],
  [/^“(.+)” paragrafı$/s, 'text'],
  [/^(?:kaynak madde|clause) (.+)$/is, 'clause'],
  [/^boş bir paragraf$/i, 'blank'],
  [/^bir görsel veya tablo$/i, 'media'],
  [/^bir madde$/i, 'item'],
  [/^(?:bir içerik|text|heading|baslik|requirement|testItem|clause)$/i, 'any'],
]
/** İletide adı geçen içerik, ekranın dilinde. Kod ve başlık olduğu gibi kalır. */
function partName(raw, t) {
  const text = raw?.trim()
  if (!text) return t('audit.s.part.any')
  for (const [re, key] of PARTS) {
    const m = re.exec(text)
    if (m) return t(`audit.s.part.${key}`, { name: m[1] ?? m[2] })
  }
  return text.replace(/^(?:requirement|testItem) (?=\S+$)/, '')
}

const removedList = (raw) => {
  try {
    const list = JSON.parse(raw)
    return Array.isArray(list) && list.length && list.every((x) => x && typeof x === 'object')
      ? list
      : null
  } catch {
    return null
  }
}

/** Kaldırma cümlesi önce kaydın listesinden, liste yoksa iletiden kurulur. */
function removedSentence(message, oldValue, t) {
  const doc =
    /^Doküman düğümü silindi \(([^()]+)\)/.exec(message)?.[1] ??
    /(\S+) dokümanından (?:kaldırıldı\.|boş bir|bir paragraf|bir görsel|içerik)/.exec(message)?.[1]
  if (!doc) return null
  const list = removedList(oldValue)
  const ids = new Set(list?.map((x) => x.id))
  const root = list?.find((x) => !x.redacted && !ids.has(x.parentNodeId))
  const first = () => {
    if (!list) {
      const label =
        /^Doküman düğümü silindi \([^()]+\): (.+?)\. Alt ağaçta /s.exec(message)?.[1] ??
        /^(“.+” başlığı) \S+ dokümanından kaldırıldı\./s.exec(message)?.[1] ??
        /^(.+), \S+ dokümanından kaldırıldı\./s.exec(message)?.[1]
      const heading = /^(?:“(.+)” başlığı|(?:baslik|heading) "(.+)")$/s.exec(label ?? '')
      if (heading) return t('audit.s.removed.heading', { doc, name: heading[1] ?? heading[2] })
      return label
        ? t('audit.s.removed.item', { doc, name: partName(label, t) })
        : t('audit.s.removed.closed', { doc })
    }
    if (!root) return t('audit.s.removed.closed', { doc })
    const item = [root.code, root.title].filter(Boolean).join(' · ')
    if (item) return t('audit.s.removed.item', { doc, name: item })
    if (root.heading) return t('audit.s.removed.heading', { doc, name: root.heading })
    const text = stripHtml(root.body ?? '').trim()
    if (text)
      return t('audit.s.removed.text', {
        doc,
        name: text.length > 120 ? `${text.slice(0, 119)}…` : text,
      })
    return t(`audit.s.removed.${/<(?:img|table)/i.test(root.body ?? '') ? 'media' : 'blank'}`, {
      doc,
    })
  }
  const count = /Altındaki (\d+) içerik/.exec(message)?.[1]
  const tree = /Alt ağaçta (\d+) düğüm/.exec(message)?.[1]
  const below = Number(count ?? (tree ? tree - 1 : (list?.length ?? 1) - 1))
  const loose = /(\d+) (?:öğe dokümansız kaldı|madde “Dokümansız maddeler”)/.exec(message)?.[1]
  return [
    first(),
    below > 0 && counted(t, 'audit.s.removed.below', below),
    Number(loose) > 0 && counted(t, 'audit.s.removed.unfiled', loose),
  ]
    .filter(Boolean)
    .join(' ')
}

const COMMENT_SENTENCES = [
  [/^Yorum zinciri açıldı /, 'commentCreate'],
  [/^Yoruma yanıt /, 'commentReply'],
  [/^Yorum düzeltildi /, 'commentEdit'],
  [/^Yorum silindi /, 'commentDelete'],
]

/** Kilitlenen sürümün uyarı kodları (“UNAPPROVED_ITEMS=7”) sözle; bilinmeyen kod yazılmaz. */
const warningText = (raw, t) =>
  [...(raw ?? '').matchAll(/(\w+)=(\d+)/g)]
    .filter(([, code]) => t(`bl.warn.${code}`) !== `bl.warn.${code}`)
    .map(([, code, n]) => t(`bl.warn.${code}`, { n }))
    .join(', ')
const LINK_STEP = { kuruldu: 'CREATE', güncellendi: 'UPDATE', kaldırıldı: 'DELETE' }
const VIEW_STEP = { kaydedildi: 'viewSaved', güncellendi: 'viewUpdated', silindi: 'viewDeleted' }

const convert = (to, code, doc, t) =>
  to === 'purge' && !doc
    ? t('audit.s.convert.purge', { code, doc: '' }).replace(/ \(\)/, '')
    : t(`audit.s.convert.${to}`, { code, doc })

// [kalıp, (eşleşme, t) => cümle, yalnızca eski kayıtta mı]. Üçüncü değer varsa Türkçe ekranda da
// yeniden kurulur. Öteki kalıpların Türkçesi zaten bugünkü cümledir.
const SENTENCES = [
  [
    /^(?:Gereksinim bloğu|Blok) dönüştürüldü(?: \(([^()]+)\))?: (\S+) -> (text|heading|purge)\.$/,
    (m, t) => convert(m[3], m[2], m[1], t),
    true,
  ],
  [
    /^(\S+) (başlığa|metne) dönüştürüldü(?: \([^()]+\))?\.$/,
    (m, t) => convert(m[2] === 'metne' ? 'text' : 'heading', m[1], null, t),
  ],
  [
    /^(\S+): belgedeki (\d+) madde çöp kutusuna taşındı\.$/,
    (m, t) => counted(t, 'audit.s.trashedMany', m[2]).replace('{doc}', () => m[1]),
    true,
  ],
  [
    /^(?:(\d+) madde|Bir madde) çöp kutusuna taşındı \(([^()]+)\)\.$/,
    (m, t) => counted(t, 'audit.s.trashedMany', m[1] ?? 1).replace('{doc}', () => m[2]),
  ],
  [
    /^(\S+) çöp kutusuna taşındı \(([^()]+)\)\.$/,
    (m, t) => t('audit.s.trashed', { code: m[1], doc: m[2] }),
  ],
  [
    /^Doküman düğümü taşındı \(([^,()]+)(?:, [^()]*)?\)(?:: (.+))?\.$/s,
    (m, t) => t('audit.s.moved', { doc: m[1], name: partName(m[2], t) }),
    true,
  ],
  [
    /^(.+), (\S+) dokümanında taşındı\.$/s,
    (m, t) => t('audit.s.moved', { doc: m[2], name: partName(m[1], t) }),
  ],
  [
    /^(\S+) dokümanında (.+) değiştirildi\.( \(öneri\))?$/s,
    (m, t) =>
      t('audit.s.updated', { doc: m[1], name: partName(m[2], t) }) +
      (m[3] ? ` ${t('audit.s.proposal')}` : ''),
  ],
  [
    /^Dokümana eklendi \(([^()]+)\): (?!(?:text|baslik|heading|requirement|clause|testItem)(?:[ .]|$))(.+)\.$/s,
    (m, t) => t('audit.s.added', { doc: m[1], name: partName(m[2], t) }),
  ],
  [
    /^Kaldırılan bölüm geri yüklendi \(([^()]+)\)\. (\d+) içerik\.$/,
    (m, t) => t('audit.s.restored', { doc: m[1], n: m[2] }),
  ],
  [
    /^Geri yüklenen madde onaylı (\S+) belgesinden çıkarıldı/,
    (m, t) => t('audit.s.leftOut', { doc: m[1] }),
    true,
  ],
  [
    /^Geri yüklenen madde onaylı (\S+) dokümanının dışında kaldı\.$/,
    (m, t) => t('audit.s.leftOut', { doc: m[1] }),
  ],
  [
    /^İçeriğin kaldırılması önerildi \(([^()]+)\)\./,
    (m, t) => t('audit.s.removalAsked', { doc: m[1] }),
  ],
  [
    /^(\d+) [^()]* dokümana yerleştirildi \(([^()]+)\)\.$/,
    (m, t) => counted(t, 'audit.s.placed', m[1]).replace('{doc}', () => m[2]),
  ],
  [
    /^Öğe dokümanlar arasında taşındı: (.+) (\S+) -> (\S+)\.$/s,
    (m, t) => t('audit.s.transferred', { name: m[1], from: m[2], to: m[3] }),
    true,
  ],
  [
    /^Taşıma geri alındı, içerik eski yerine döndü \(([^()]+)\)\.$/,
    (m, t) => t('audit.s.moveUndone', { doc: m[1] }),
  ],
  [
    /^Reddedilen eklemenin altındaki içerik yerine döndü \(([^()]+)\)\.$/,
    (m, t) => t('audit.s.childReturned', { doc: m[1] }),
  ],
  [/^Blok, güncellenen dosyadaki bölümüne taşındı\.$/, (m, t) => t('audit.s.movedByFile'), true],
  [/^Test, revizyondaki kategoriye taşındı\.$/, (m, t) => t('audit.s.testMovedByFile'), true],
  [
    /^Güncelleme geri alındı\. Blok eski yerine döndü\.$/,
    (m, t) => t('audit.s.updateUndone'),
    true,
  ],
  [
    /^Baseline geri yüklemesiyle blok belgeden taşındı\.$/,
    (m, t) => t('audit.s.baselineMoved'),
    true,
  ],
  [
    /^Belge ana hattı baseline’a döndürüldü \(([^()]+)\)\. (\d+) düğüm taşındı, (\d+) düğüm yeniden oluşturuldu\.$/,
    (m, t) => t('audit.s.baselineRestored', { doc: m[1], moved: m[2], created: m[3] }),
    true,
  ],
  [/^Başlığa görsel eklendi\.$/, (m, t) => t('audit.s.headingImage')],
  [/^Sistem bilgilerinden ortak bölüm metni eklendi\.$/, (m, t) => t('audit.s.sharedText')],
  [
    /Satisfies bağlantısından belirlendi: "?(.+?)"? -> (.+)\.$/s,
    (m, t) => t('audit.s.autoParent', { child: m[1], parent: m[2] }),
    true,
  ],
  [
    /^“(.+?)” maddesinin üst maddesi, Karşılar bağlantısından (.+) olarak belirlendi\.$/s,
    (m, t) => t('audit.s.autoParent', { child: m[1], parent: m[2] }),
  ],
  [
    /^Görünüm (kaydedildi|güncellendi|silindi): "(.*)"(?: \([\w.:-]+\))?\.$/s,
    (m, t) => t(`audit.s.${VIEW_STEP[m[1]]}`, { name: m[2] }),
    true,
  ],
  [
    /^Belge baseline’ı alındı: (\S+) (.+?) “.*” \(sürüm \d+, \d+ düğüm, \d+ madde\)\.(?: Uyarılar: (.+)\.)?$/s,
    (m, t) => {
      const warnings = warningText(m[3], t)
      return t('audit.s.locked', { doc: m[1], version: m[2] }) + (warnings && ` ${warnings}.`)
    },
    true,
  ],
  [
    /^Doküman bağlantısı (kuruldu|güncellendi|kaldırıldı)(?: \([^()]*\))?: (\S+) «(\w+)» (\S+)\.$/,
    (m, t) =>
      `${actionLabel(`DOCUMENT_LINK_${LINK_STEP[m[1]]}`, t)}: ${m[2]} «${lookup(t, `dmap.kind.${m[3]}`, m[3])}» ${m[4]}.`,
    true,
  ],
  [
    /^Doküman çöp kutusuna taşındı\. (\S+) · \d+ düğüm, (\d+) öğe\.$/,
    (m, t) => t('audit.s.docTrashed', { doc: m[1], n: m[2] }),
    true,
  ],
  [
    /^Belge çoğaltıldı: (\S+) -> (\S+) \(\d+ düğüm, (\d+) madde(?:, \d+ belge bağlantısı)?\)\.$/,
    (m, t) => t('audit.s.docCopied', { from: m[1], to: m[2], n: m[3] }),
    true,
  ],
  ...COMMENT_SENTENCES.map(([re, key]) => [re, (m, t) => t(`audit.s.${key}`), true]),
]

/** Sunucunun kendi yazdığı gerekçeler. Kişinin yazdığı gerekçe çevrilmez. */
export const FIXED_REASONS = new Map([
  ['Onaylanan doküman yayımlandı', 'published'],
  ['QDMS sürecinde onaylanan dokümanın yayımlanması', 'publishedByProcess'],
  ['Değişiklik geri alındı, içerik eski haline döndü.', 'changeUndone'],
  ['Doküman onayı tamamlandı.', 'documentApproved'],
  ['Oy birliğiyle onaylandı.', 'approvedByAll'],
  ['Toplu bağlantı oluşturma işlemi geri alındı.', 'bulkLinksUndone'],
  ['Eklenmesi önerilen içerik reddedildi.', 'additionRejected'],
  ['Kaldırılması önerilen içerik kaldırıldı.', 'removalAccepted'],
  ['Bekleyen değişiklik reddedildi.', 'changeRejected'],
  ['TAD test kategorisi oluşturuldu.', 'testCategory'],
  ['Test belgesi revizyonu', 'testRevision'],
])

/** Gerekçenin ekrandaki metni: yalnız sabit gerekçe, yalnız tam eşleşirse ekranın dilinde yazılır. */
export function fixedReason(reason, t) {
  const key = FIXED_REASONS.get(reason)
  return key ? t(`audit.fixedReason.${key}`) : reason
}

/** Yalnız sürecin adını taşıyan kayıtlar: iletisi işlem adının kendisidir. */
const STEP_ACTIONS = /^(?:DOCUMENT_REVIEW_|QDMS_|CMS_NUMBER_)/

/**
 * Denetim satırının cümlesi ya da null (cümle kuralı yok, kayıttaki ileti gösterilir).
 * Kullanıcının yazdığı ad, başlık ve gerekçe çevrilmez.
 */
export function auditSentence(row, t, lang) {
  const action = row.displayAction || row.action || ''
  if (STEP_ACTIONS.test(action)) return actionLabel(action, t)
  const { message } = splitBatch(row.message)
  if (typeof message !== 'string' || !message) return null
  for (const [re, sentence, old] of SENTENCES) {
    const m = re.exec(message)
    if (m) return lang === 'en' || old ? capital(sentence(m, t), lang) : null
  }
  if (action === 'NODE_DELETE' && (lang === 'en' || message.startsWith('Doküman düğümü silindi')))
    return removedSentence(message, row.oldValue, t)
  return null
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
    case 'kind':
      return lookup(t, `spec.kind.${value}`, value)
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
  if (lang === 'en') return englishNotification(n, t)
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
