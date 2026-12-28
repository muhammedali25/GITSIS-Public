// Translate only at the browser boundary. Data services keep their original IDs.
const pages = {
  dashboard: 'genel-bakis',
  'spec-documents': 'belge-haritasi',
  'document-compatibility': 'dokuman-uyumluluk-merkezi',
  'spec-document': 'belge',
  'link-matrix': 'izlenebilirlik-matrisi',
  'link-workbench': 'baglanti-merkezi',
  'pbs-tree': 'urun-agaci',
  'interface-management': 'arayuz-yonetimi',
  'my-work': 'islerim',
  traceability: 'izlenebilirlik',
  'requirement-map': 'gereksinim-haritasi',
  'traceability-export': 'izlenebilirlik-disari-aktar',
  'traceability-import': 'izlenebilirlik-ice-aktar',
  coverage: 'kapsama',
  'document-library': 'belge-kutuphanesi',
  'v-model-guide': 'v-modeli-rehberi',
  'spec-baselines': 'belge-surumleri',
  audit: 'denetim',
  trash: 'cop-kutusu',
  snapshots: 'surumler',
  suspect: 'supheli-baglar',
  review: 'gozden-gecirme',
  outputs: 'ciktilar',
  'test-runs': 'test-kosumlari',
  'test-plans': 'test-planlari',
  'test-environments': 'test-ortamlari',
  'test-system': 'testler',
  'req-system': 'gereksinim-tablosu',
  'project-settings': 'proje-ayarlari',
  'change-requests': 'degisiklik-talepleri',
  'audit-packages': 'denetim-paketleri',
  'document-types': 'belge-tipleri',
  'data-model': 'veri-modeli',
  'saved-views': 'kayitli-gorunumler',
  metrics: 'olcumler',
  quality: 'kalite',
  defects: 'kusurlar',
  hazards: 'tehlikeler',
  impact: 'etki-analizi',
  glossary: 'sozluk',
  search: 'arama',
  inbox: 'gelen-kutusu',
  account: 'hesabim',
  settings: 'ayarlar',
  notifications: 'bildirimler',
  ingestion: 'ice-aktar',
  members: 'uyeler',
  'what-if': 'senaryolar',
}
const presets = {
  gim: 'gereksinim',
  rgim: 'ters-gereksinim',
  tidm: 'teknik-ister',
  tdap: 'test-plani',
  dm: 'dogrulama',
  methods: 'yontemler',
  document: 'belge',
  pair: 'iki-belge',
}
const fields = {
  preset: 'matris',
  doc: 'belge',
  docs: 'belgeler',
  node: 'satir',
  item: 'madde',
  view: 'gorunum',
  compare: 'karsilastir',
  scope: 'kapsam',
  cols: 'sutunlar',
  gap: 'eksikler',
  q: 'ara',
  rows: 'satirlar',
  method: 'yontem',
  status: 'durum',
  warning: 'uyari',
  leftDoc: 'sol-belge',
  rightDoc: 'sag-belge',
  linkDir: 'yon',
  linkType: 'bag-turu',
  orphans: 'bagsiz-maddeler',
  responsibleId: 'sorumlu',
  thread: 'konusma',
  tab: 'sekme',
  panel: 'panel',
  sort: 'sirala',
  matrixExact: 'sabit',
}
const columnNames = {
  'item.id': 'kimlik',
  'item.title': 'baslik',
  'item.text': 'metin',
  'item.type': 'tur',
  'item.status': 'durum',
  'item.clauseNo': 'madde-no',
  'item.section': 'bolum',
  'item.document': 'belge',
  'item.clearance': 'gizlilik',
  'item.approval': 'onay',
  'item.workflowState': 'is-akisi',
  'parent.all.id': 'ust-maddeler',
  'parent.id': 'ust-madde',
  'parent.ref': 'karsiladigi-ust-madde',
  'child.ref': 'alt-madde',
  'child.idText': 'alt-madde-metni',
  'subsystem.name': 'alt-sistem',
  'chain.path': 'zincir',
  'chain.status': 'zincir-durumu',
  'pair.linkType': 'bag-turu',
  'method.planned': 'planlanan-yontem',
  'method.effective': 'yontem',
  'test.ref': 'dogrulayan-test',
  'test.method': 'test-yontemi',
  'test.verdict': 'test-sonucu',
  'test.id': 'test-kodu',
  'test.idVerdict': 'test-ve-sonuc',
  'test.suspect': 'supheli-test',
  verification: 'dogrulama',
  activities: 'faaliyetler',
  activityPartial: 'kismi-faaliyet',
  openDefects: 'acik-kusurlar',
  'compliance.status': 'uyum',
  'compliance.justification': 'gerekce',
  'compliance.remark': 'aciklama',
  'compliance.responsible': 'sorumlu',
  'compliance.warnings': 'uyarilar',
  'compliance.updatedAt': 'guncelleme',
}
for (const [level, tr] of Object.entries({
  system: 'sistem',
  subsystem: 'alt-sistem',
  software: 'yazilim',
  hardware: 'donanim',
  user: 'kullanici',
})) {
  for (const [field, label] of Object.entries({
    id: 'kodu',
    section: 'bolumu',
    title: 'basligi',
    document: 'belgesi',
    text: 'metni',
  }))
    columnNames['level:' + level + '.' + field] = tr + '-' + label
}
const values = {
  preset: presets,
  cols: columnNames,
  view: { write: 'yazi', table: 'tablo', history: 'gecmis' },
  compare: { versions: 'surumler' },
  rows: { item: 'madde', chain: 'zincir' },
  scope: {
    document: 'belge',
    descendants: 'alt-belgeler',
    customer: 'musteri',
    requirements: 'gereksinimler',
    project: 'proje',
  },
  gap: {
    noLink: 'baglantisiz',
    noParent: 'ustsuz',
    noChild: 'altsiz',
    noTest: 'testsiz',
    noMethod: 'yontemsiz',
    openDefects: 'acik-kusur',
    suspect: 'supheli',
    sourceRemoved: 'kaynak-kaldirildi',
    notAssessed: 'degerlendirilmedi',
    anyGap: 'tumu',
    noPair: 'eslesmeyen',
    testNotRun: 'kosulmayan',
    testFailed: 'testi-kalan',
    unassigned: 'sorumlusuz',
    tbd: 'belirsiz',
    openComments: 'acik-yorum',
  },
  matrixExact: { yes: 'evet' },
  linkDir: { forward: 'ileri', reverse: 'ters' },
}
const docFields = new Set([
  'doc',
  'docs',
  'orphans',
  'leftDoc',
  'rightDoc',
  'documentId',
  'customerDocumentId',
])
const mapping = (obj, key, reverse) =>
  reverse
    ? (Object.keys(obj).find((k) => obj[k] === key) ?? key)
    : Object.hasOwn(obj, key)
      ? obj[key]
      : key
export const readableSlug = (text) =>
  String(text ?? '')
    .replace(/[ıİ]/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 88)
    .replace(/^-+|-+$/g, '')
export const projectName = (p) => p.addressKey || readableSlug(p.name) || readableSlug(p.codePrefix)
const single = (rows, match) => {
  const found = rows.filter(match)
  return found.length === 1 ? found[0] : null
}
export function resolveProject(projects, key) {
  return single(projects, (p) => projectName(p) === key)
}
const docName = (d) => d.addressKey || readableSlug(d.code) || readableSlug(d.title)
const itemName = (n) => readableSlug(n.requirement?.text_id || n.testCase?.text_id)
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i

// Never put free text, markup or the contents of comments into a shared URL.
// Headings may be nested, or simply precede a paragraph in a flat import.
const nodeKinds = {
  text: 'metin',
  heading: 'baslik',
  image: 'gorsel',
  table: 'tablo',
  requirement: 'gereksinim',
  testcase: 'test',
}
const segment = (text) =>
  readableSlug(String(text || '').replace(/^\s*\d+(?:[.]\d+)*[.·)\s–-]+/u, ''))
function nodeAliases(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const names = new Map()
  const count = new Map()
  let preceding = ''
  for (const n of nodes) {
    const parent = byId.get(n.parentNodeId)
    if (n.kind === 'heading') preceding = segment(n.heading)
    const section = segment(parent?.heading) || preceding
    const kind = Object.hasOwn(nodeKinds, n.kind) ? nodeKinds[n.kind] : 'icerik'
    const base =
      itemName(n) ||
      readableSlug(n.heading) ||
      readableSlug(n.clauseNo) ||
      [section, kind].filter(Boolean).join('-')
    names.set(n, base)
    count.set(base, (count.get(base) || 0) + 1)
  }
  // Reordering visually identical paragraphs must not silently swap their links.
  for (const [n, base] of names) {
    if (count.get(base) < 2) continue
    let h = 2166136261
    for (const ch of String(n.id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
    let suffix = ''
    for (let i = h >>> 0; i > 0 || !suffix; i = Math.floor(i / 26))
      suffix = String.fromCharCode(97 + (i % 26)) + suffix
    names.set(n, base + '-' + suffix)
  }
  return (n) => names.get(n)
}
function alias(rows, id, name, value, reverse) {
  if (!value || (reverse && uuid.test(value))) return value
  const row = single(rows, (r) => (reverse ? name : id)(r) === value)
  if (!row) {
    if (reverse) throw Error('missing')
    return value
  }
  if (reverse) return id(row)
  const key = name(row)
  return key && single(rows, (r) => name(r) === key) ? key : value
}

export function addressParts(
  { pathname, search, hash },
  project,
  documents = [],
  nodes = [],
  reverse = false,
) {
  const parts = pathname.split('/')
  const page = mapping(pages, decodeURIComponent(parts[3] || ''), reverse)
  const path = reverse
    ? ['', 'p', project.id, encodeURIComponent(page).replace(/%3A/gi, ':')]
    : ['', 'proje', projectName(project), encodeURIComponent(page).replace(/%3A/gi, ':')]
  const query = new URLSearchParams()
  const params = new URLSearchParams(search)
  const nodeName =
    (params.has('node') || params.has('satir')) && nodes.length ? nodeAliases(nodes) : null
  const chosen =
    !reverse &&
    page === 'belge' &&
    params.has('item') &&
    params.has('node') &&
    nodes.find(
      (n) =>
        n.id === params.get('node') &&
        (n.requirementId || n.testCaseId) === params.get('item') &&
        itemName(n),
    )
  const compact = chosen && single(nodes, (n) => itemName(n) === itemName(chosen))
  for (const [raw, v] of params) {
    const key = reverse ? mapping(fields, raw, true) : raw
    if (compact && key === 'node') continue
    const translate = (value) => {
      if (docFields.has(key)) return alias(documents, (d) => d.id, docName, value, reverse)
      if (key === 'node' && nodeName) return alias(nodes, (n) => n.id, nodeName, value, reverse)
      if (key === 'item' && nodes.length)
        return alias(nodes, (n) => n.requirementId || n.testCaseId, itemName, value, reverse)
      if (Object.hasOwn(values, key)) return mapping(values[key], value, reverse)
      return value
    }
    const val = ['docs', 'cols', 'gap'].includes(key)
      ? v.split(',').map(translate).join(',')
      : translate(v)
    query.append(reverse ? key : mapping(fields, key, false), val)
  }
  if (reverse && page === 'spec-document' && query.has('item') && !query.has('node')) {
    const n = single(nodes, (row) => (row.requirementId || row.testCaseId) === query.get('item'))
    if (n) query.set('node', n.id)
  }
  const qs = query.toString().replace(/%2C/gi, ',').replace(/%3A/gi, ':')
  return {
    pathname: [...path, ...parts.slice(4)].join('/').replace(/\/$/, ''),
    search: qs ? '?' + qs : '',
    hash: hash || '',
  }
}
export const needsDocuments = (search) =>
  Array.from(new URLSearchParams(search).keys()).some(
    (k) => docFields.has(k) || docFields.has(mapping(fields, k, true)),
  )
export function addressDocument(search, documents, reverse) {
  const params = new URLSearchParams(search)
  if (!['node', 'satir', 'item', 'madde'].some((k) => params.has(k))) return null
  const doc = params.get(reverse ? 'belge' : 'doc')
  return reverse ? alias(documents, (d) => d.id, docName, doc, true) : doc
}
export const addressText = ({ pathname, search = '', hash = '' }) => pathname + search + hash
