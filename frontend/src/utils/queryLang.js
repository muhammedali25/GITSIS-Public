// ============================================================================
//  queryLang.js — Adım 12 (sözleşme 19 §2–§3, §14): sorgu satırının SAF yardımcıları.
//  Ağ yoktur. Backend ayrıştırıcısı (backend/src/queryLang.js) tek gerçektir; burada yalnız
//    - gevşek (asla hata atmayan) belirteçleme: renklendirme + otomatik tamamlama bağlamı için,
//    - `POST …/query/validate` ağacının position / end bilgisiyle karakter sınıflandırması,
//    - konumlu hata iletisi için kodun Türkçe / İngilizce karşılığı anahtarı,
//    - öneri üretimi (alan, işleç, değer, yüklem, anahtar sözcük),
//    - "çipleri sorguya çevir"
//  bulunur. Anahtar sözcükler arayüz diline göre önerilir ama iki dil de kabul edilir (sunucu kuralı).
// ============================================================================

/** Backend `queryLang.js` ile aynı sözcük karakteri kümesi. */
export const WORD_CHAR = /[\p{L}\p{N}_.:\-+*/@#'’]/u
export const OPS = ['>=', '<=', '!=', '!~', '=', '~', '>', '<']
export const QUERY_MAX_LENGTH = 2000

const FOLD_FROM = 'İIıÇĞÖŞÜçğöşüÂÎÛâîûÉÈÊéèêÁÀÄáàäËëÏïÔÕôõÑñ'
const FOLD_TO = 'iiiCGOSUcgosuAIUaiuEEEeeeAAAaaaEeIiOOooNn'
const FOLD_MAP = new Map([...FOLD_FROM].map((c, i) => [c, FOLD_TO[i]]))

/** Backend `textFold.fold` ile aynı: harf-harfe Türkçe duyarsız katlama. */
export function fold(text) {
  const s = String(text ?? '')
  let out = ''
  for (const ch of s) {
    const c = FOLD_MAP.get(ch) ?? ch
    const l = c.toLowerCase()
    out += [...l].length === 1 ? l : c
  }
  return out
}

const KW = {
  and: ['and', 've'],
  or: ['or', 'veya'],
  not: ['not', 'degil'],
  in: ['in', 'icinde'],
  is: ['is'],
  empty: ['empty', 'bos'],
  contains: ['contains', 'icerir'],
}
const KW_OF = new Map()
for (const [k, list] of Object.entries(KW)) for (const w of list) KW_OF.set(w, k)

/** Kelimenin anahtar sözcük grubu ('and' | 'or' | 'not' | 'in' | 'is' | 'empty' | 'contains' | null). */
export const keywordGroup = (value) => KW_OF.get(fold(value)) ?? null

/** Arayüz diline göre önerilecek anahtar sözcük yazımı. */
export const KEYWORD_TEXT = {
  tr: {
    and: 'VE',
    or: 'VEYA',
    not: 'DEĞİL',
    in: 'içinde',
    is: 'is',
    empty: 'boş',
    contains: 'içerir',
  },
  en: {
    and: 'AND',
    or: 'OR',
    not: 'NOT',
    in: 'in',
    is: 'is',
    empty: 'empty',
    contains: 'contains',
  },
}

// ---------------------------------------------------------------------------
//  Gevşek belirteçleme (hata atmaz). type: word | string | op | lparen | rparen | comma | junk
// ---------------------------------------------------------------------------
export function lexLoose(text) {
  const src = String(text ?? '')
  const out = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === '(' || ch === ')' || ch === ',') {
      out.push({
        type: ch === '(' ? 'lparen' : ch === ')' ? 'rparen' : 'comma',
        value: ch,
        pos: i,
        end: i + 1,
      })
      i += 1
      continue
    }
    if (ch === '"' || ch === '“' || ch === '”') {
      let j = i + 1
      let value = ''
      while (j < src.length && !['"', '“', '”'].includes(src[j])) {
        if (src[j] === '\\' && j + 1 < src.length) {
          value += src[j + 1]
          j += 2
          continue
        }
        value += src[j]
        j += 1
      }
      const closed = j < src.length
      out.push({ type: 'string', value, pos: i, end: closed ? j + 1 : src.length, closed })
      i = closed ? j + 1 : src.length
      continue
    }
    const op = OPS.find((o) => src.startsWith(o, i))
    if (op) {
      out.push({ type: 'op', value: op, pos: i, end: i + op.length })
      i += op.length
      continue
    }
    if (WORD_CHAR.test(ch)) {
      let j = i
      while (j < src.length && WORD_CHAR.test(src[j])) j += 1
      out.push({ type: 'word', value: src.slice(i, j), pos: i, end: j })
      i = j
      continue
    }
    out.push({ type: 'junk', value: ch, pos: i, end: i + 1 })
    i += 1
  }
  return out
}

// ---------------------------------------------------------------------------
//  Alan / yüklem arama (şema ile)
// ---------------------------------------------------------------------------
const fieldKeyOf = (name) => fold(name).replace(/[\s_-]/g, '')

/** Şemadaki alanı ad ya da eş adla bulur (attr.<anahtar> dahil); yoksa null. */
export function findField(schema, name) {
  if (!schema || !name) return null
  const n = String(name)
  const f = fold(n)
  for (const p of ['attr.', 'oznitelik.', 'attribute.']) {
    if (f.startsWith(p) && n.length > p.length) {
      const key = n.slice(p.length)
      const hit = (schema.fields || []).find((x) => x.key === `attr.${key}`)
      return hit || { key: `attr.${key}`, kind: 'attr', operators: OPS_ALL, attributeType: null }
    }
  }
  const k = fieldKeyOf(n)
  for (const fl of schema.fields || []) {
    if (fieldKeyOf(fl.key) === k) return fl
    if ((fl.aliases || []).some((a) => fieldKeyOf(a) === k)) return fl
  }
  return null
}
const OPS_ALL = ['=', '!=', '~', '!~', '>', '>=', '<', '<=', 'in', 'is empty', 'is not empty']

/** Şemadaki yüklemi ad ya da eş adla bulur; yoksa null. */
export function findPredicate(schema, name) {
  if (!schema || !name) return null
  const f = fold(name)
  for (const p of schema.predicates || []) {
    if (fold(p.key) === f || (p.aliases || []).some((a) => fold(a) === f)) return p
  }
  return null
}

// ---------------------------------------------------------------------------
//  Karakter sınıflandırması (renklendirme)
//  Sınıflar: field | op | value | pred | kw | text | punct | plain; ayrıca `err` bayrağı.
// ---------------------------------------------------------------------------
const NEG_PREFIX = /^(no|yok):/i

/**
 * Sorgu metnini sınıflı parçalara böler: [{ text, start, end, cls, err }].
 * `tree` (validate yanıtı) geçerli ve metinle eşleşiyorsa yaprak düğümlerin konumları kullanılır;
 * yoksa belirteç sezgisine düşülür. `error` = { position, length } kırmızı alt çizgi aralığı.
 */
export function classifyQuery(text, { tree = null, error = null, schema = null } = {}) {
  const src = String(text ?? '')
  const tokens = lexLoose(src)
  const cls = new Array(src.length).fill('plain')
  // Önce belirteç sezgisi: bağlaçlar ve noktalama.
  tokens.forEach((t, idx) => {
    if (t.type === 'lparen' || t.type === 'rparen' || t.type === 'comma')
      cls.fill('punct', t.pos, t.end)
    else if (t.type === 'op') cls.fill('op', t.pos, t.end)
    else if (t.type === 'string') cls.fill('value', t.pos, t.end)
    else if (t.type === 'word') {
      const g = keywordGroup(t.value)
      const nxt = tokens[idx + 1]
      if (g === 'and' || g === 'or' || g === 'not') cls.fill('kw', t.pos, t.end)
      else if (nxt && nxt.type === 'op') cls.fill('field', t.pos, t.end)
      else if (
        nxt &&
        nxt.type === 'lparen' &&
        g !== 'in' &&
        (findPredicate(schema, t.value) || !schema)
      )
        cls.fill('pred', t.pos, t.end)
      else if (g === 'in' || g === 'is' || g === 'empty' || g === 'contains') {
        const prev = tokens[idx - 1]
        // "tip in (" / "açıklama boş": önceki sözcük alan; kendisi anahtar sözcük.
        if (prev && (prev.type === 'word' || prev.type === 'string')) cls.fill('kw', t.pos, t.end)
        else cls.fill('text', t.pos, t.end)
      } else if (t.value.startsWith('-') && t.value.length > 1) {
        cls.fill('kw', t.pos, t.pos + 1)
        cls.fill('text', t.pos + 1, t.end)
      } else if (NEG_PREFIX.test(t.value) || /^(has|var|open|acik):/i.test(t.value))
        cls.fill('pred', t.pos, t.end)
      else if (schema && findPredicate(schema, t.value)) cls.fill('pred', t.pos, t.end)
      else if (tokens[idx - 1]?.type === 'op') cls.fill('value', t.pos, t.end)
      else cls.fill('text', t.pos, t.end)
    }
  })
  // Sezgi: "alan in/içinde/is/boş" öncesindeki sözcük alandır.
  tokens.forEach((t, idx) => {
    if (t.type !== 'word') return
    const g = keywordGroup(t.value)
    if (g !== 'in' && g !== 'is' && g !== 'empty' && g !== 'contains') return
    const prev = tokens[idx - 1]
    if (prev && prev.type === 'word' && !keywordGroup(prev.value))
      cls.fill('field', prev.pos, prev.end)
    // `alan değil in (…)`: değil'den önceki
    if (prev && prev.type === 'word' && keywordGroup(prev.value) === 'not') {
      const p2 = tokens[idx - 2]
      if (p2 && p2.type === 'word') cls.fill('field', p2.pos, p2.end)
    }
  })
  // `in (…)` içindeki ve işleç sağındaki değerler.
  tokens.forEach((t, idx) => {
    if (t.type !== 'word' && t.type !== 'string') return
    if (cls[t.pos] === 'plain' || cls[t.pos] === 'text') {
      const prev = tokens[idx - 1]
      if (prev && (prev.type === 'op' || prev.type === 'comma' || prev.type === 'lparen')) {
        const k = cls[t.pos]
        if (k !== 'pred') cls.fill('value', t.pos, t.end)
      }
    }
  })
  // Doğrulanmış ağaç: yaprakların alt belirteçleri kesin sınıflandırılır.
  if (tree) {
    const leaves = []
    ;(function walk(n) {
      if (!n) return
      if (n.kind === 'and' || n.kind === 'or') n.items?.forEach(walk)
      else if (n.kind === 'not') walk(n.item)
      else if (n.kind === 'group') walk(n.item)
      else if (n.end != null && n.position != null) leaves.push(n)
    })(tree)
    for (const n of leaves) {
      const inside = tokens.filter((t) => t.pos >= n.position && t.end <= n.end)
      if (!inside.length) continue
      if (n.kind === 'text') {
        cls.fill('text', n.position, n.end)
        continue
      }
      const first = inside[0]
      if (n.kind === 'predicate') {
        cls.fill('pred', first.pos, first.end)
        for (const t of inside.slice(1)) {
          if (t.type === 'word' || t.type === 'string') cls.fill('value', t.pos, t.end)
          else cls.fill('punct', t.pos, t.end)
        }
        continue
      }
      // comparison | in | empty
      cls.fill('field', first.pos, first.end)
      for (const t of inside.slice(1)) {
        if (t.type === 'op') cls.fill('op', t.pos, t.end)
        else if (t.type === 'lparen' || t.type === 'rparen' || t.type === 'comma')
          cls.fill('punct', t.pos, t.end)
        else if (t.type === 'word' && keywordGroup(t.value) && n.kind !== 'comparison')
          cls.fill('kw', t.pos, t.end)
        else if (
          t.type === 'word' &&
          keywordGroup(t.value) === 'contains' &&
          n.kind === 'comparison'
        )
          cls.fill('kw', t.pos, t.end)
        else cls.fill('value', t.pos, t.end)
      }
    }
    // Ağaçta açıkça olumsuz olan sözcük ("-taslak"): eksi işareti anahtar sözcük.
    ;(function walkNot(n) {
      if (!n) return
      if (n.kind === 'and' || n.kind === 'or') n.items?.forEach(walkNot)
      else if (n.kind === 'not' || n.kind === 'group') {
        if (
          n.kind === 'not' &&
          n.item?.kind === 'text' &&
          n.position != null &&
          src[n.position] === '-'
        )
          cls.fill('kw', n.position, n.position + 1)
        walkNot(n.item)
      }
    })(tree)
  }
  const errFrom = error && Number.isFinite(error.position) ? Math.max(0, error.position) : -1
  const errTo = errFrom < 0 ? -1 : Math.min(src.length, errFrom + Math.max(1, error.length || 1))
  const parts = []
  let start = 0
  const flag = (i) => i >= errFrom && i < errTo
  for (let i = 1; i <= src.length; i += 1) {
    if (i === src.length || cls[i] !== cls[start] || flag(i) !== flag(start)) {
      parts.push({
        text: src.slice(start, i),
        start,
        end: i,
        cls: cls[start],
        err: flag(start),
      })
      start = i
    }
  }
  // Sorgu sonunda (position === length) hata: görünür bir işaret için boş parça eklenir.
  if (errFrom >= src.length && error)
    parts.push({ text: '', start: src.length, end: src.length, cls: 'plain', err: true })
  return parts
}

// ---------------------------------------------------------------------------
//  Hata iletisi anahtarı
// ---------------------------------------------------------------------------
export const QUERY_ERROR_CODES = [
  'QUERY_SYNTAX',
  'QUERY_UNKNOWN_FIELD',
  'QUERY_BAD_VALUE',
  'QUERY_BAD_SORT',
  'QUERY_BAD_CURSOR',
  'QUERY_BAD_ENTITY',
  'QUERY_TOO_COMPLEX',
  'QUERY_TIMEOUT',
  'PERMISSION_DENIED',
]

/** Hata nesnesi / yanıt gövdesi -> { code, position, column, length, suggestions, expected, message }. */
export function normalizeQueryError(err) {
  const d =
    err?.data && typeof err.data === 'object' ? err.data : err && typeof err === 'object' ? err : {}
  const code = d.code || err?.code || null
  return {
    code,
    message: d.message || d.error || err?.message || '',
    position: Number.isFinite(d.position) ? d.position : null,
    column: Number.isFinite(d.column) ? d.column : null,
    length: Number.isFinite(d.length) ? d.length : null,
    found: d.found ?? null,
    expected: Array.isArray(d.expected) ? d.expected : [],
    suggestions: Array.isArray(d.suggestions) ? d.suggestions : [],
    status: err?.status ?? null,
  }
}

// ---------------------------------------------------------------------------
//  Otomatik tamamlama bağlamı
// ---------------------------------------------------------------------------
/** Alan anahtarı -> `schema.values` kovası (yerel öneri); yoksa null (uzak öneri). */
const VALUE_BUCKET = {
  type: 'type',
  status: 'status',
  approval: 'approval',
  lifecycle: 'lifecycle',
  verdict: 'verdict',
  severity: 'severity',
  priority: 'priority',
  'attr.priority': 'priority',
  clearance: 'clearance',
  assignee: 'assignee',
  author: 'author',
  document: 'document',
  component: 'component',
}

/**
 * Düzenleme noktasındaki bağlamı bulur.
 * Döner: { kind, prefix, from, to, field?, predicate?, argIndex?, op? }
 *   kind: 'start' (alan / yüklem / NOT) | 'after-term' (bağlaç + yeni terim) | 'operator' (alan sonrası)
 *       | 'value' (işleç sonrası ya da in listesi) | 'predicate-arg' | 'is' | 'is-not' | 'not-in' | 'in-open' | 'none'
 */
export function completionContext(text, caret, schema) {
  const src = String(text ?? '')
  const at = Math.max(0, Math.min(caret ?? src.length, src.length))
  const tokens = lexLoose(src)
  // Geçerli belirteç: imleç içinde ya da hemen sonunda biten sözcük / açık tırnak.
  let cur = null
  for (const t of tokens) {
    if ((t.type === 'word' || (t.type === 'string' && !t.closed)) && t.pos < at && at <= t.end)
      cur = t
    else if (t.type === 'word' && t.pos <= at && at < t.end && t.pos === at) cur = null
  }
  const curStart = cur ? cur.pos : at
  const prev = tokens.filter((t) => t.end <= curStart && t !== cur)
  const p1 = prev[prev.length - 1] || null
  const p2 = prev[prev.length - 2] || null
  const p3 = prev[prev.length - 3] || null
  const raw = cur ? src.slice(cur.pos, at) : ''
  const prefix = cur?.type === 'string' ? raw.replace(/^["“”]/, '') : raw
  const base = { prefix, from: cur ? cur.pos : at, to: cur ? cur.end : at }
  const kwOf = (t) => (t && t.type === 'word' ? keywordGroup(t.value) : null)
  const isTermStart = (t) => !t || t.type === 'lparen' || ['and', 'or', 'not'].includes(kwOf(t))

  if (!p1) return { kind: 'start', ...base }
  if (p1.type === 'op') {
    if (p2 && p2.type === 'word') return { kind: 'value', field: p2.value, op: p1.value, ...base }
    return { kind: 'none', ...base }
  }
  if (p1.type === 'lparen') {
    if (kwOf(p2) === 'in') {
      const fld = kwOf(p3) === 'not' ? prev[prev.length - 4] : p3
      if (fld && fld.type === 'word') return { kind: 'value', field: fld.value, op: 'in', ...base }
    }
    if (p2 && p2.type === 'word' && findPredicate(schema, p2.value))
      return { kind: 'predicate-arg', predicate: p2.value, argIndex: 0, ...base }
    return { kind: 'start', ...base }
  }
  if (p1.type === 'comma') {
    // En yakın açılan parantezi ve aradaki virgül sayısını bul.
    let depth = 0
    let commas = 0
    let open = -1
    for (let i = prev.length - 1; i >= 0; i -= 1) {
      const t = prev[i]
      if (t.type === 'rparen') depth += 1
      else if (t.type === 'lparen') {
        if (depth === 0) {
          open = i
          break
        }
        depth -= 1
      } else if (t.type === 'comma' && depth === 0) commas += 1
    }
    if (open > 0) {
      const head = prev[open - 1]
      if (kwOf(head) === 'in') {
        const fld = kwOf(prev[open - 2]) === 'not' ? prev[open - 3] : prev[open - 2]
        if (fld && fld.type === 'word')
          return { kind: 'value', field: fld.value, op: 'in', ...base }
      }
      if (head && head.type === 'word' && findPredicate(schema, head.value))
        return { kind: 'predicate-arg', predicate: head.value, argIndex: commas, ...base }
    }
    return { kind: 'none', ...base }
  }
  const g1 = kwOf(p1)
  if (g1 === 'in') return { kind: 'in-open', ...base }
  if (g1 === 'is') return { kind: 'is', ...base }
  if (g1 === 'not') {
    if (kwOf(p2) === 'is') return { kind: 'is-not', ...base }
    if (p2 && p2.type === 'word' && findField(schema, p2.value) && !keywordGroup(p2.value))
      return { kind: 'not-in', field: p2.value, ...base }
    return { kind: 'start', ...base }
  }
  if (g1 === 'and' || g1 === 'or') return { kind: 'start', ...base }
  if (g1 === 'contains') return { kind: 'value', field: p2?.value, op: '~', ...base }
  if (
    p1.type === 'word' &&
    isTermStart(p2) &&
    findField(schema, p1.value) &&
    !findPredicate(schema, p1.value)
  )
    return { kind: 'operator', field: p1.value, ...base }
  if (p1.type === 'rparen' || p1.type === 'word' || p1.type === 'string')
    return { kind: 'after-term', ...base }
  return { kind: 'none', ...base }
}

// ---------------------------------------------------------------------------
//  Öneri üretimi
// ---------------------------------------------------------------------------
const lowerLabel = (s) => String(s ?? '').toLocaleLowerCase('tr')

/** Değer metnini sorguya gömülecek biçime çevirir (gerekirse tırnaklar). */
export function quoteValue(value) {
  const s = String(value ?? '')
  if (s && [...s].every((c) => WORD_CHAR.test(c)) && !keywordGroup(s)) return s
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

const prefixMatch = (candidates, prefix) => {
  const p = fold(prefix)
  if (!p) return 0
  let best = -1
  for (const c of candidates) {
    const f = fold(c)
    if (f.startsWith(p)) return 0
    if (f.includes(p) && best < 0) best = 1
  }
  return best < 0 ? -1 : best
}

/** Alanın arayüz dilindeki yazımı: TR'de eş adlardan Türkçe olanı, EN'de anahtar. */
export function fieldInsertText(field, lang) {
  if (field.kind === 'attr' && field.key.startsWith('attr.')) {
    return lang === 'tr' ? `öznitelik.${field.key.slice(5)}` : field.key
  }
  if (lang !== 'tr') return field.key
  const tr = lowerLabel(field.label?.tr).replace(/\s+/g, '')
  const known = new Set([field.key, ...(field.aliases || [])].map(fieldKeyOf))
  if (tr && known.has(fieldKeyOf(tr))) return tr
  return (field.aliases || [])[0] || field.key
}

const fieldLabel = (f, lang) => (f.label ? f.label[lang] || f.label.tr || f.label.en : f.key)

function dateValues(lang) {
  return lang === 'tr'
    ? ['bugün', 'dün', 'şimdi', '-7g', '-2w', '-1a', '-1y', '-12s']
    : ['today', 'yesterday', 'now', '-7d', '-2w', '-1m', '-1y', '-12h']
}

/**
 * Bağlamdan öneri listesi (eşzamanlı kısım). Değeri uzaktan istenecek bağlam için
 * `needsRemote: { field }` döner; çağıran `GET …/query/suggest` sonucunu `remoteItems` ile birleştirir.
 * Öğe: { id, kind, label, detail?, insert, from, to, caret? } — `caret` eklemeden sonra imleç konumu (insert uzunluğuna göre).
 */
export function buildSuggestions(ctx, schema, { lang = 'tr', limit = 40 } = {}) {
  const items = []
  if (!ctx || !schema || ctx.kind === 'none') return { items, needsRemote: null }
  const kw = KEYWORD_TEXT[lang] || KEYWORD_TEXT.en
  const add = (kind, label, insert, extra = {}) =>
    items.push({
      id: `${kind}:${insert}:${items.length}`,
      kind,
      label,
      insert,
      from: ctx.from,
      to: ctx.to,
      ...extra,
    })
  const pushFields = () => {
    for (const f of schema.fields || []) {
      const ins = fieldInsertText(f, lang)
      const cands = [f.key, ...(f.aliases || []), f.label?.tr, f.label?.en, ins].filter(Boolean)
      if (ctx.prefix && prefixMatch(cands, ctx.prefix) < 0) continue
      add('field', ins, ins, { detail: fieldLabel(f, lang), rank: prefixMatch(cands, ctx.prefix) })
    }
  }
  const pushPredicates = () => {
    for (const p of schema.predicates || []) {
      const names = [p.key, ...(p.aliases || [])]
      const isTr = lang === 'tr'
      const trName = names.find((n) =>
        /^(var|yok|acik|bagli|baglanan|baselinede|degisti|supheli|kapsanmamis|belirlenecek)/.test(
          fold(n),
        ),
      )
      const main = isTr && trName ? trName : p.key
      const neg = p.negatable ? (isTr ? `yok:${main.split(':')[1] || ''}` : p.negatable) : null
      const variants = [{ name: main, args: p.args, label: p.label }]
      if (neg && (!isTr || main.includes(':')))
        variants.push({ name: neg, args: 0, label: p.label, negated: true })
      for (const v of variants) {
        if (ctx.prefix && prefixMatch([v.name, ...names, p.key], ctx.prefix) < 0) continue
        const needsArg = Number(String(v.args).charAt(0)) > 0
        add('predicate', needsArg ? `${v.name}(…)` : v.name, needsArg ? `${v.name}(` : v.name, {
          detail: p.label ? p.label[lang] || p.label.tr : '',
          rank: prefixMatch([v.name, ...names], ctx.prefix),
        })
      }
    }
  }
  const pushConnectives = () => {
    for (const g of ['and', 'or']) {
      if (ctx.prefix && prefixMatch([KEYWORD_TEXT.tr[g], KEYWORD_TEXT.en[g]], ctx.prefix) < 0)
        continue
      add('keyword', kw[g], kw[g], { detail: '' })
    }
  }
  const pushNot = () => {
    if (ctx.prefix && prefixMatch([KEYWORD_TEXT.tr.not, KEYWORD_TEXT.en.not], ctx.prefix) < 0)
      return
    add('keyword', kw.not, kw.not)
  }

  switch (ctx.kind) {
    case 'start':
      pushFields()
      pushNot()
      pushPredicates()
      break
    case 'after-term':
      pushConnectives()
      if (ctx.prefix) {
        pushFields()
        pushPredicates()
      }
      break
    case 'operator': {
      const f = findField(schema, ctx.field)
      const ops = f?.operators || OPS_ALL
      for (const op of ops) {
        let label = op
        let insert = op
        if (op === 'in') {
          label = `${kw.in} (…)`
          insert = `${kw.in} (`
        } else if (op === 'is empty') {
          label = kw.empty
          insert = kw.empty
        } else if (op === 'is not empty') {
          label = `${kw.empty} ${kw.not}`
          insert = `${kw.empty} ${kw.not}`
        } else if (op === '~') {
          label = `~ ${kw.contains}`
        } else if (op === '!~') {
          label = `!~ (${kw.not} ${kw.contains})`
        }
        if (ctx.prefix && prefixMatch([op, label, insert], ctx.prefix) < 0) continue
        add('operator', label, insert)
      }
      // `içerir` yazılı karşılığı.
      if (ops.includes('~') && (!ctx.prefix || prefixMatch([kw.contains], ctx.prefix) >= 0))
        add('operator', kw.contains, kw.contains)
      break
    }
    case 'in-open':
      add('operator', '(', '(')
      break
    case 'is':
      add('keyword', kw.not, kw.not)
      add('keyword', 'empty', 'empty')
      break
    case 'is-not':
      add('keyword', 'empty', 'empty')
      break
    case 'not-in':
      add('operator', `${kw.in} (…)`, `${kw.in} (`)
      break
    case 'value':
    case 'predicate-arg': {
      let bucketKey = null
      let remoteField = null
      let dates = false
      if (ctx.kind === 'value') {
        const f = findField(schema, ctx.field)
        if (f) {
          bucketKey = VALUE_BUCKET[f.key] ?? null
          if (!bucketKey || !schema.values?.[bucketKey]) {
            bucketKey = null
            remoteField = f.key
          }
          dates = f.kind === 'date'
        }
      } else {
        const p = findPredicate(schema, ctx.predicate)
        const pk = p?.key
        if (pk === 'linked' || (pk === 'linkedTo' && ctx.argIndex === 1)) bucketKey = 'linkTypes'
        else if (pk === 'inBaseline') bucketKey = 'baselines'
        else if (pk === 'changedSince') {
          bucketKey = 'baselines'
          dates = true
        } else if (pk === 'linkedTo') remoteField = 'linkedTo'
      }
      if (dates)
        for (const d of dateValues(lang))
          if (!ctx.prefix || prefixMatch([d], ctx.prefix) >= 0) add('value', d, d, { detail: '' })
      if (bucketKey && schema.values?.[bucketKey]) {
        for (const v of schema.values[bucketKey]) {
          const lbl =
            typeof v.label === 'string' ? v.label : v.label ? v.label[lang] || v.label.tr : ''
          // Tipte kısa kod öneki sorguda kabul edilir ve okunaklıdır.
          const raw = bucketKey === 'type' && v.prefix ? v.prefix : v.value
          const cands = [String(v.value), lbl, v.prefix].filter(Boolean)
          if (ctx.prefix && prefixMatch(cands, ctx.prefix) < 0) continue
          add('value', lbl && lbl !== String(raw) ? lbl : String(raw), quoteValue(raw), {
            detail: lbl && lbl !== String(raw) ? String(raw) : '',
            rank: prefixMatch(cands, ctx.prefix),
          })
        }
      }
      if (remoteField)
        return {
          items: finish(items, limit, ctx.prefix),
          needsRemote: { field: remoteField, prefix: ctx.prefix, ctx },
        }
      break
    }
    default:
      break
  }
  return { items: finish(items, limit, ctx.prefix), needsRemote: null }
}

function finish(items, limit, prefix = '') {
  // Yazılan metnin AYNISI olan öneri gürültüdür (zaten yazılmış): gösterilmez.
  const exact = fold(prefix).trim()
  const rest = exact ? items.filter((it) => fold(it.insert).trim() !== exact) : items
  const ranked = rest
    .map((it, i) => ({ it, i }))
    .sort((a, b) => (a.it.rank ?? 0) - (b.it.rank ?? 0) || a.i - b.i)
    .map((x) => x.it)
  return ranked.slice(0, limit)
}

/** `GET …/query/suggest` yanıt değerlerini öneri öğelerine çevirir. */
export function remoteToItems(values, ctx, lang = 'tr') {
  return (values || []).map((v, i) => {
    const lbl = typeof v.label === 'string' ? v.label : v.label ? v.label[lang] || v.label.tr : ''
    return {
      id: `remote:${v.value}:${i}`,
      kind: 'value',
      label: String(v.value),
      detail: lbl && lbl !== String(v.value) ? lbl : '',
      insert: quoteValue(v.value),
      from: ctx.from,
      to: ctx.to,
    }
  })
}

/** Öneriyi metne uygular: { text, caret }. */
export function applySuggestion(text, item) {
  const src = String(text ?? '')
  const insert = item.insert
  // Ardından boşluk gerekmiyorsa (açık parantez) ekleme; aksi halde bir boşluk bırak.
  const needSpace = !/[(]$/.test(insert) && src[item.to] !== ' '
  const tail = src.slice(item.to)
  const body = insert + (needSpace ? ' ' : '')
  return { text: src.slice(0, item.from) + body + tail, caret: item.from + body.length }
}

// ---------------------------------------------------------------------------
//  Çipleri sorguya çevir
// ---------------------------------------------------------------------------
const asList = (v) =>
  (Array.isArray(v) ? v : v === '' || v == null ? [] : [v]).filter((x) => x !== '' && x != null)

/**
 * Mevcut süzgeç çiplerini sorgu metnine çevirir.
 * ctx: { entity: 'requirement'|'testcase', unassigned: '__unassigned__', userNameOf?(id) }
 * Döner: { text, untranslated: [anahtar] } — sorgu dilinde karşılığı olmayan çipler (alan, doğrulama durumları) listelenir.
 */
export function filtersToQuery(
  filters,
  { entity = 'requirement', unassigned = '__unassigned__' } = {},
) {
  const parts = []
  const untranslated = []
  const f = filters || {}
  const q = String(f.q || '').trim()
  if (q) parts.push(quoteValue(q).startsWith('"') || !/\s/.test(q) ? quoteValue(q) : `"${q}"`)
  const types = asList(f.type)
  if (types.length === 1) parts.push(`type = ${quoteValue(types[0])}`)
  else if (types.length > 1) parts.push(`type IN (${types.map(quoteValue).join(', ')})`)
  if (asList(f.field).length) untranslated.push('field')
  const statuses = asList(f.status)
  if (statuses.length) {
    if (entity === 'testcase') {
      parts.push(
        statuses.length === 1
          ? `verdict = ${quoteValue(statuses[0])}`
          : `verdict IN (${statuses.map(quoteValue).join(', ')})`,
      )
    } else {
      const ok = statuses.filter((s) => s === 'unverifiable')
      // "testgap": test beklenip (yöntem boş ya da T) bağlı testi olmayan — çiple aynı küme.
      if (ok.length === statuses.length && ok.length === 1) parts.push('testgap')
      else untranslated.push('status')
    }
  }
  const wf = asList(f.workflow)
  if (wf.length)
    parts.push(
      wf.length === 1
        ? `lifecycle = ${quoteValue(wf[0])}`
        : `lifecycle IN (${wf.map(quoteValue).join(', ')})`,
    )
  const as = asList(f.assignee)
  if (as.length) {
    const ids = as.filter((x) => x !== unassigned)
    const none = as.includes(unassigned)
    const bits = []
    if (ids.length === 1) bits.push(`assignee = ${quoteValue(ids[0])}`)
    else if (ids.length > 1) bits.push(`assignee IN (${ids.map(quoteValue).join(', ')})`)
    if (none) bits.push('no:assignee')
    parts.push(bits.length > 1 ? `(${bits.join(' OR ')})` : bits[0])
  }
  for (const [key, value] of Object.entries(f.attrs || {})) {
    const vs = asList(value)
    if (!vs.length) continue
    parts.push(
      vs.length === 1
        ? `attr.${key} = ${quoteValue(vs[0])}`
        : `attr.${key} IN (${vs.map(quoteValue).join(', ')})`,
    )
  }
  return { text: parts.join(' AND '), untranslated }
}

// ---------------------------------------------------------------------------
//  Sıralama eşlemesi (EntityTable rowLayout.sortBy -> sunucu `sort`)
// ---------------------------------------------------------------------------
const SORT_FIELD = {
  text_id: 'code',
  title: 'title',
  type: 'type',
  status: 'status',
  createdAt: 'created',
  updatedAt: 'updated',
}
/** rowLayout { sortBy, sortDir } -> "alan" / "-alan" (sunucuda sıralanamayan alan için null). */
export function serverSortOf(rowLayout) {
  const by = rowLayout?.sortBy
  if (!by) return null
  const desc = rowLayout.sortDir === 'desc'
  let key = SORT_FIELD[by] || null
  if (!key && typeof by === 'string' && by.startsWith('attr:')) key = `attr.${by.slice(5)}`
  if (!key) return null
  return desc ? `-${key}` : key
}

/** Parantezler dengeli ve metin sabitleri kapalı mı? (`x) OR (y` gibi bir metin kapsam sarmalayıcısını delebilir.) */
export function isBalanced(text) {
  let depth = 0
  for (const tk of lexLoose(String(text || ''))) {
    if (tk.type === 'lparen') depth += 1
    else if (tk.type === 'rparen') {
      depth -= 1
      if (depth < 0) return false
    } else if (tk.type === 'string' && tk.closed === false) return false
  }
  return depth === 0
}

/**
 * Sunucu isteğine gömülecek kapsam: kullanıcı sorgusu + sayfanın kendi kısıtı.
 * Kullanıcı metni dengesizse kapsam GÖMÜLMEZ (sarmalayıcıyı delemesin); metin olduğu gibi gider, sunucu konumlu
 * sözdizimi hatasını döner. Sayfalar tip kilidini sonuçlara istemcide de uygular.
 */
export function withScope(userQuery, scope) {
  const q = String(userQuery || '').trim()
  const s = String(scope || '').trim()
  if (!q || !s || !isBalanced(q)) return { text: q, offset: 0 }
  return { text: `(${q}) AND (${s})`, offset: 1 }
}

/** Sorgu geçmişi listesine ekler (en yeni önce, tekrarsız, en çok 10). */
export function pushHistory(list, text, max = 10) {
  const t = String(text || '').trim()
  if (!t) return Array.isArray(list) ? list : []
  const rest = (Array.isArray(list) ? list : []).filter((x) => x !== t)
  return [t, ...rest].slice(0, max)
}
