// A hint, never an instruction to turn the source into a particular record.
// Match headings or columns in the SAME row. Names of files, prose and
// numeric values alone cannot distinguish system and subsystem requirements.
const normal = (s) =>
  String(s ?? '')
    .replace(/[İIı]/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/^\s*\d+(?:[.]\d+)*[.)]?\s+/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const titles = [
  ['tdk04', /^(?:teknik sartname|technical specification)$/],
  [
    'tdk15',
    /^(?:sistem gereksinim(?:leri)?(?: dokumani| belgesi)?|system requirements(?: specification)?)$/,
  ],
  ['tdk16', /^(?:sistem mimari tasarim(?: dokumani)?|system architectural design)$/],
  ['tdk17', /^(?:arayuz gereksinim(?:leri)?(?: dokumani)?|interface requirements specification)$/],
  ['tdk18', /^(?:arayuz tasarim(?: dokumani)?|interface design description)$/],
  ['tdk19', /^(?:konfigurasyon elemani gereksinimleri|configuration item requirements)$/],
  [
    'tdk21',
    /^(?:test aciklama dokumani|test description document|test descriptions|test tanimlari)$/,
  ],
]

// Tek bir başlık ya da tek bir sütun adı kanıt sayılmaz: sunucudaki öneri gibi en az iki işaret
// gerekir. Aynı satırdaki iki sütun başlığı iki işarettir.
const MIN_SIGNS = 2

export function suggestPurpose({ headings = [], tables = [] }, catalog) {
  const evidence = new Map()
  const signs = new Map()
  const add = (key, reason, found) => {
    evidence.set(key, reason)
    const seen = signs.get(key) || new Set()
    for (const sign of found) seen.add(sign)
    signs.set(key, seen)
  }
  for (const heading of headings) {
    const name = normal(heading)
    for (const [key, match] of titles) if (match.test(name)) add(key, 'heading', [name])
  }
  for (const row of tables) {
    const columns = row.map(normal)
    const has = (re) => columns.some((s) => re.test(s))
    if (
      has(/^(?:test adim(?:i|lari)?|test step|islem|eylem|action|step)$/) &&
      has(/^(?:beklenen (?:test )?sonuc(?:lar|lari)?|expected(?: result| results| outcome)?)$/)
    ) {
      add('tdk21', 'steps', ['step', 'result'])
    }
    if (
      has(
        /^(?:sgd (?:no|id|numarasi|kimligi)|sistem gereksinim (?:no|numarasi|kimligi)|system requirement id)$/,
      ) &&
      has(/^(?:gereksinim(?:ler| metni)?|requirement(?: text|s)?|aciklama|description)$/)
    ) {
      add('tdk15', 'columns', ['id', 'text'])
    }
  }
  if (evidence.size !== 1) return null
  const [[key, reason]] = evidence
  if (signs.get(key).size < MIN_SIGNS) return null
  const content = Object.keys(catalog).find((k) => catalog[k].includes(key))
  return content ? { content, key, reason } : null
}
