// ============================================================================
//  templateUtils.js — Adım 7a ekranlarının saf yardımcıları (React yok): hata metni, yer tutucu
//  başvuru tablosu, çıktı profili formu, yakalama kuralı serileştirme / doğrulama, yeniden içe
//  aktarma seçim mantığı, CSV, Word gidiş-dönüş özetleri. Sözleşme: 13-sablon-ve-ice-aktarma-...md
// ============================================================================

// --- Hata kodları -> i18n (tpl.err.<KOD>) ----------------------------------------------------
import { csvCell, spreadsheetText } from './csv.js'

export const TPL_ERROR_CODES = [
  'TEMPLATE_INVALID',
  'TEMPLATE_TOO_LARGE',
  'TEMPLATE_MACRO',
  'TEMPLATE_DTD',
  'TEMPLATE_MALFORMED',
  'TEMPLATE_EXTERNAL_REFERENCE',
  'TEMPLATE_NOT_FOUND',
  'TEMPLATE_IN_USE',
  'DOCUMENT_TYPE_NOT_FOUND',
  'INVALID_PROFILE',
  'INVALID_RULES',
  'RULE_SET_NOT_FOUND',
  'RULE_SET_EXISTS',
  'RULES_TIMEOUT',
  'TEXT_NOT_READY',
  'OCR_REQUIRED',
  'TOO_MANY_CANDIDATES',
  'NO_MATCH_COLUMN',
  'INVALID_FILE',
  'INVALID_TYPE',
  'REIMPORT_BLOCKED',
  'REIMPORT_CHANGED',
  'ROUNDTRIP_UNKNOWN',
  'ROUNDTRIP_WRONG_DOCUMENT',
  'ROUNDTRIP_PLAN_CHANGED',
  'ROUNDTRIP_UNKNOWN_OP',
  'ROUNDTRIP_EMPTY_SELECTION',
  'ROUNDTRIP_PLAN_HASH_REQUIRED',
  'ROUNDTRIP_BAD_SELECTION',
  'ROUNDTRIP_NO_COMMENT_TEXT',
  'REASON_REQUIRED',
  'PROJECT_LEAD_REQUIRED',
  'PERMISSION_DENIED',
  'VERSION_CONFLICT',
  'CHANGE_REQUEST_REQUIRED',
  'CHANGE_REQUEST_SCOPE',
  'CHANGE_REQUEST_NOT_IMPLEMENTABLE',
  'CHANGE_REQUEST_NOT_FOUND',
  'MISSING_NOT_IN_PREVIEW',
  'ITEM_LOCKED',
  'APPROVAL_LOCKED',
  'HAS_CHILDREN',
  'STALE',
]

/** Hata -> kullanıcı metni. Bilinen kodda Türkçe/İngilizce metin; değilse sunucu metni. */
export function tplErrorText(err, t, fallbackKey = 'tpl.err.generic') {
  const code = err?.code
  if (code && TPL_ERROR_CODES.includes(code)) return t(`tpl.err.${code}`)
  if (err?.status === 413) return t('tpl.err.TEMPLATE_TOO_LARGE')
  return err?.message || t(fallbackKey)
}

/** Sonuç satırı kodu için metin (kod yoksa boş; bilinmeyen kodda kodun kendisi). */
export function codeText(code, t) {
  if (!code) return ''
  return TPL_ERROR_CODES.includes(code) ? t(`tpl.err.${code}`) : String(code)
}

// --- Şablon doğrulama raporu -----------------------------------------------------------------
export const TEMPLATE_WARNING_CODES = [
  'UNKNOWN_PLACEHOLDER',
  'PLACEHOLDER_UNCLOSED',
  'BLOCK_NOT_ALONE',
  'BLOCK_IN_HEADER',
  'NO_CONTENT_PLACEHOLDER',
  'MISSING_STYLE',
  'EXTERNAL_HYPERLINK',
  'EMBEDDED_OBJECT',
  'ALT_CHUNK',
]
export const WHERE_KEYS = ['body', 'header', 'footer', 'note']
export const PLACEHOLDER_KINDS = ['inline', 'field', 'block', 'unknown']

/** Rapordan özet sayaçları (görüntü için). */
export function reportSummary(report) {
  const r = report || {}
  const ph = Array.isArray(r.placeholders) ? r.placeholders : []
  return {
    ok: r.ok !== false && !(r.errors || []).length,
    errors: (r.errors || []).length,
    warnings: (r.warnings || []).length,
    found: ph.filter((p) => p.known).length,
    unknown: (r.unknownPlaceholders || []).length || ph.filter((p) => !p.known).length,
    total: ph.reduce((n, p) => n + (Number(p.count) || 1), 0),
  }
}

/** mm -> görüntü (twips/dxa mı mm mi belirsiz: sayı ham gösterilir). */
export function pageSetupLine(ps, t) {
  if (!ps) return ''
  const m = ps.margins || {}
  return t('tpl.report.pageLine', {
    w: ps.width ?? '—',
    h: ps.height ?? '—',
    o: ps.orientation === 'landscape' ? t('tpl.report.landscape') : t('tpl.report.portrait'),
    m: [m.top, m.right, m.bottom, m.left].map((x) => x ?? '—').join(' / '),
  })
}

// --- Yer tutucu başvuru tablosu (13 §2) ------------------------------------------------------
// [ad, takma ad, tür, yer]; açıklama i18n: tpl.ph.<ad>
export const PLACEHOLDER_ROWS = [
  ['belge.kod', 'doc.code', 'inline', 'all'],
  ['belge.baslik', 'doc.title', 'inline', 'all'],
  ['belge.surum', 'doc.version', 'inline', 'all'],
  ['belge.durum', 'doc.status', 'inline', 'all'],
  ['belge.tip', 'doc.type', 'inline', 'all'],
  ['belge.sahibi', 'doc.owner', 'inline', 'all'],
  ['belge.aciklama', 'doc.description', 'inline', 'all'],
  ['proje.ad', 'project.name', 'inline', 'all'],
  ['proje.kod', 'project.code', 'inline', 'all'],
  ['tarih', 'date', 'inline', 'all'],
  ['hazirlayan', 'author', 'inline', 'all'],
  ['gizlilik', 'classification', 'inline', 'all'],
  ['gizlilik.seviye', 'classification.level', 'inline', 'all'],
  ['gizlilik.bant', 'classification.banner', 'inline', 'all'],
  ['baseline.ad', 'baseline.name', 'inline', 'all'],
  ['baseline.etiket', 'baseline.label', 'inline', 'all'],
  ['baseline.tarih', 'baseline.date', 'inline', 'all'],
  ['icerik.sayi', 'content.count', 'inline', 'all'],
  ['sayfa', 'page', 'field', 'all'],
  ['sayfa.toplam', 'pages', 'field', 'all'],
  ['icindekiler', 'toc', 'block', 'body'],
  ['icerik', 'content', 'block', 'body'],
  ['imzalar', 'signatures', 'block', 'body'],
  ['degisiklik_gecmisi', 'revision_history', 'block', 'body'],
  ['izlenebilirlik', 'traceability', 'block', 'body'],
  ['dogrulama_matrisi', 'verification_matrix', 'block', 'body'],
  ['belge_bilgisi', 'document_info', 'block', 'body'],
]

// --- Çıktı profili (13 §4) -------------------------------------------------------------------
export const LAYOUTS = ['detailed', 'paragraph', 'table']
export const ID_PLACEMENTS = ['label', 'prefix', 'suffix']
export const INCLUDE_KEYS = [
  'tests',
  'links',
  'attributes',
  'history',
  'discussions',
  'reviewStatus',
]
export const BANNER_POSITIONS = ['header', 'footer', 'both', 'none']
export const WATERMARK_MODES = ['auto', 'always', 'never']
export const HEADING_NUMBERS = ['auto', 'text', 'none']
export const BUILTIN_COLUMNS = [
  'code',
  'title',
  'text',
  'type',
  'status',
  'approval',
  'clearance',
  'version',
  'method',
  'partNo',
  'field',
  'tests',
  'up',
  'down',
]
export const LEVELS = ['1', '2', '3', '4', '5']
export const BANNER_MAX = 120
export const WATERMARK_MAX = 40

export const PROFILE_FALLBACK = {
  layout: 'detailed',
  idPlacement: 'label',
  columns: ['code', 'title', 'text', 'method'],
  include: ['tests', 'links'],
  lang: 'tr',
  classificationBanners: {},
  bannerPosition: 'both',
  watermark: 'never',
  watermarkText: '',
  headingNumbers: 'auto',
  tocDepth: 3,
  logoFileId: null,
}

/** Sunucu profili + varsayılanlar -> form durumu (eksik alan varsayılanla dolar). */
export function profileToForm(profile, defaults) {
  const base = { ...PROFILE_FALLBACK, ...(defaults || {}), ...(profile || {}) }
  return {
    ...base,
    columns: [...(base.columns || [])],
    bannerPosition: base.bannerPosition === 'none' ? 'footer' : base.bannerPosition,
    ...(Array.isArray(base.sections) ? { sections: [...base.sections] } : {}),
    include: [...(base.include || [])],
    classificationBanners: { ...(base.classificationBanners || {}) },
    watermarkText: base.watermarkText || '',
    tocDepth: Number(base.tocDepth) || 3,
    logoFileId: base.logoFileId || null,
  }
}

/** Form doğrulaması: { field: 'i18nKey' } (boşsa geçerli). */
export function validateProfileForm(form) {
  const err = {}
  for (const lv of LEVELS)
    if (String(form.classificationBanners?.[lv] || '').length > BANNER_MAX)
      err[`banner.${lv}`] = 'tpl.prof.err.bannerLong'
  if (String(form.watermarkText || '').length > WATERMARK_MAX)
    err.watermarkText = 'tpl.prof.err.watermarkLong'
  const d = Number(form.tocDepth)
  if (!Number.isInteger(d) || d < 1 || d > 9) err.tocDepth = 'tpl.prof.err.tocDepth'
  if (form.layout === 'table' && !(form.columns || []).length)
    err.columns = 'tpl.prof.err.noColumns'
  return err
}

/** PUT gövdesi: boş bant metinleri atılır, sayılar tam sayı. */
export function profileToBody(form) {
  const banners = {}
  for (const lv of LEVELS) {
    const v = String(form.classificationBanners?.[lv] || '').trim()
    if (v) banners[lv] = v
  }
  return {
    layout: form.layout,
    idPlacement: form.idPlacement,
    columns: [...form.columns],
    include: [...form.include],
    lang: form.lang,
    classificationBanners: banners,
    bannerPosition: form.bannerPosition,
    watermark: form.watermark,
    watermarkText: String(form.watermarkText || '').trim(),
    headingNumbers: form.headingNumbers,
    tocDepth: Number(form.tocDepth),
    logoFileId: form.logoFileId || null,
    ...(form.pageSize ? { pageSize: form.pageSize } : {}),
    ...(form.orientation ? { orientation: form.orientation } : {}),
    ...(form.marginMm !== undefined
      ? { marginMm: form.marginMm == null ? null : Number(form.marginMm) }
      : {}),
    ...(Array.isArray(form.sections) ? { sections: [...form.sections] } : {}),
  }
}

const sameList = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || [])
/** Kayıtlı profilden farklı alanlar (dışa aktarma "Seçeneklerle…" ezmeleri için). */
export function profileOverrides(form, saved) {
  const base = profileToForm(saved)
  const out = {}
  for (const k of [
    'layout',
    'idPlacement',
    'lang',
    'bannerPosition',
    'watermark',
    'headingNumbers',
  ])
    if (form[k] !== base[k]) out[k] = form[k]
  if (String(form.watermarkText || '') !== String(base.watermarkText || ''))
    out.watermarkText = String(form.watermarkText || '').trim()
  if (Number(form.tocDepth) !== Number(base.tocDepth)) out.tocDepth = Number(form.tocDepth)
  if (!sameList(form.columns, base.columns)) out.columns = [...form.columns]
  if (!sameList([...form.include].sort(), [...base.include].sort())) out.include = [...form.include]
  return out
}

export const profileDirty = (form, saved) =>
  JSON.stringify(profileToBody(form)) !== JSON.stringify(profileToBody(profileToForm(saved)))

/** Sütun adı: yerleşik anahtar ya da attr:<anahtar>. */
export const isAttrColumn = (c) => String(c).startsWith('attr:')

export function moveItem(list, index, delta) {
  const to = index + delta
  if (to < 0 || to >= list.length) return list
  const next = [...list]
  const [x] = next.splice(index, 1)
  next.splice(to, 0, x)
  return next
}

// --- Yakalama kuralları (13 §5) --------------------------------------------------------------
export const CLAUSE_PRESETS = ['decimal', 'madde', 'req-id', 'bracket-id', 'lettered']
export const CLAUSE_PRESET_SAMPLES = {
  decimal: '3.2.1 Metin',
  madde: 'Madde 5 – Metin',
  'req-id': 'REQ-001 Metin',
  'bracket-id': '[SRS-12] Metin',
  lettered: 'a) Metin',
}
export const BUILTIN_FAMILIES = [
  'obligation-tr',
  'obligation-en',
  'future-tr',
  'should-en',
  'will-en',
  'measurable',
]
export const OBLIGATION_MATCH = ['word', 'suffix', 'regex']
export const OBLIGATION_STRENGTH = ['strong', 'weak']
export const IGNORE_KINDS = ['pattern', 'repeatedLine', 'toc', 'revisionTable']
export const CLASSIFY_AS = ['requirement', 'information', 'heading']
export const TABLE_ROLES = ['id', 'text', 'kind', 'section', 'attribute', 'ignore']
export const REGEX_MAX = 300
export const MAX_RULES = 100
export const ATTR_TARGET_METHOD = 'plannedVerificationMethod'

export const emptyRules = () => ({
  schema: 1,
  builtin: { clauseNumbering: true, headings: true, obligation: true },
  clauseNumbering: { presets: [], patterns: [] },
  obligation: { words: [], disable: [] },
  headings: { styles: [], patterns: [] },
  table: null,
  attributes: [],
  ignore: [],
  classify: [],
})

/** Eksik alanları tamamlar (sunucudan / JSON'dan gelen kural kümesi için). */
export function withRuleDefaults(rules) {
  const e = emptyRules()
  const r = rules && typeof rules === 'object' ? rules : {}
  return {
    schema: 1,
    builtin: { ...e.builtin, ...(r.builtin || {}) },
    clauseNumbering: {
      presets: [...(r.clauseNumbering?.presets || [])],
      patterns: (r.clauseNumbering?.patterns || []).map((x) => ({ ...x })),
    },
    obligation: {
      words: (r.obligation?.words || []).map((x) => ({ ...x })),
      disable: [...(r.obligation?.disable || [])],
    },
    headings: {
      styles: (r.headings?.styles || []).map((x) => ({ ...x })),
      patterns: (r.headings?.patterns || []).map((x) => ({ ...x })),
    },
    table: r.table
      ? {
          ...r.table,
          columns: {
            ...r.table.columns,
            attributes: (r.table.columns?.attributes || []).map((a) => ({ ...a })),
          },
        }
      : null,
    attributes: (r.attributes || []).map((x) => ({ ...x })),
    ignore: (r.ignore || []).map((x) => ({ ...x })),
    classify: (r.classify || []).map((x) => ({ ...x })),
  }
}

/** Düzenli ifade denetimi (sunucuyla aynı bayraklar `iu`): null = geçerli, aksi halde ileti kodu. */
export function regexProblem(src) {
  const s = String(src ?? '')
  if (!s) return 'empty'
  if (s.length > REGEX_MAX) return 'long'
  try {
    new RegExp(s, 'iu')
    return null
  } catch {
    return 'invalid'
  }
}

/** Sütun başvurusu: 1-tabanlı tam sayı ya da başlık adı; boş = null. */
export function columnRef(v) {
  const s = String(v ?? '').trim()
  if (!s) return null
  return /^\d{1,3}$/.test(s) && Number(s) >= 1 ? Number(s) : s
}

/** Kural kümesi içindeki tüm sorunlar: [{ path, code }] (boş = kaydedilebilir). */
export function rulesProblems(rules) {
  const r = withRuleDefaults(rules)
  const out = []
  const rx = (path, v) => {
    const p = regexProblem(v)
    if (p) out.push({ path, code: p })
  }
  r.clauseNumbering.patterns.forEach((p, i) => rx(`clauseNumbering.patterns.${i}`, p.regex))
  r.obligation.words.forEach((w, i) => {
    if (!String(w.text || '').trim()) out.push({ path: `obligation.words.${i}`, code: 'empty' })
    else if (w.match === 'regex') rx(`obligation.words.${i}`, w.text)
  })
  r.headings.styles.forEach((s, i) => {
    if (!String(s.style || '').trim()) out.push({ path: `headings.styles.${i}`, code: 'empty' })
  })
  r.headings.patterns.forEach((p, i) => rx(`headings.patterns.${i}`, p.regex))
  r.attributes.forEach((a, i) => {
    rx(`attributes.${i}`, a.regex)
    if (!a.target) out.push({ path: `attributes.${i}.target`, code: 'empty' })
  })
  r.ignore.forEach((g, i) => {
    if (g.kind === 'pattern') rx(`ignore.${i}`, g.regex)
    if (g.kind === 'repeatedLine') {
      const n = Number(g.minRepeats ?? 3)
      if (!Number.isInteger(n) || n < 2 || n > 1000)
        out.push({ path: `ignore.${i}`, code: 'minRepeats' })
    }
  })
  r.classify.forEach((c, i) => {
    if (!c.regex && !c.style) out.push({ path: `classify.${i}`, code: 'empty' })
    if (c.regex) rx(`classify.${i}`, c.regex)
  })
  if (r.table && columnRef(r.table.columns?.text) === null)
    out.push({ path: 'table.columns.text', code: 'empty' })
  const count = (n) => n > MAX_RULES
  if (
    [
      r.clauseNumbering.patterns,
      r.obligation.words,
      r.headings.styles,
      r.headings.patterns,
      r.attributes,
      r.ignore,
      r.classify,
    ].some((a) => count(a.length))
  )
    out.push({ path: 'rules', code: 'tooMany' })
  return out
}

/**
 * Kaydedilecek / gönderilecek sade kural kümesi: boş satırlar atılır, sayılar sayıya çevrilir,
 * tablo sütunları (başlık adı ya da sıra) ayıklanır. Kimlik (`id`) verilmişse korunur.
 */
export function cleanRules(rules) {
  const r = withRuleDefaults(rules)
  const idOpt = (x) => (x.id ? { id: x.id } : {})
  const lvl = (v) => (v === '' || v == null ? undefined : Number(v))
  const out = {
    schema: 1,
    builtin: { ...r.builtin },
    clauseNumbering: {
      presets: r.clauseNumbering.presets.filter((p) => CLAUSE_PRESETS.includes(p)),
      patterns: r.clauseNumbering.patterns
        .filter((p) => String(p.regex || '').trim())
        .map((p) => ({ ...idOpt(p), regex: p.regex, absolute: p.absolute !== false })),
    },
    obligation: {
      words: r.obligation.words
        .filter((w) => String(w.text || '').trim())
        .map((w) => ({
          ...idOpt(w),
          text: String(w.text).trim(),
          match: w.match || 'word',
          strength: w.strength || 'strong',
        })),
      disable: r.obligation.disable.filter((f) => BUILTIN_FAMILIES.includes(f)),
    },
    headings: {
      styles: r.headings.styles
        .filter((s) => String(s.style || '').trim())
        .map((s) => ({
          ...idOpt(s),
          style: String(s.style).trim(),
          ...(lvl(s.level) ? { level: lvl(s.level) } : {}),
        })),
      patterns: r.headings.patterns
        .filter((p) => String(p.regex || '').trim())
        .map((p) => ({
          ...idOpt(p),
          regex: p.regex,
          ...(lvl(p.level) ? { level: lvl(p.level) } : {}),
        })),
    },
    table: null,
    attributes: r.attributes
      .filter((a) => String(a.regex || '').trim() && a.target)
      .map((a) => ({ ...idOpt(a), regex: a.regex, target: a.target, strip: a.strip !== false })),
    ignore: r.ignore.map((g) => ({
      ...idOpt(g),
      kind: g.kind,
      ...(g.kind === 'pattern' ? { regex: g.regex } : {}),
      ...(g.kind === 'repeatedLine' ? { minRepeats: Number(g.minRepeats ?? 3) } : {}),
    })),
    classify: r.classify
      .filter((c) => c.regex || c.style)
      .map((c) => ({
        ...idOpt(c),
        ...(c.regex ? { regex: c.regex } : {}),
        ...(c.style ? { style: String(c.style).trim() } : {}),
        as: c.as,
      })),
  }
  if (r.table) {
    const c = r.table.columns || {}
    const cols = { text: columnRef(c.text) }
    for (const k of ['id', 'kind', 'section']) {
      const v = columnRef(c[k])
      if (v !== null) cols[k] = v
    }
    cols.attributes = (c.attributes || [])
      .filter((a) => columnRef(a.column) !== null && a.target)
      .map((a) => ({ column: columnRef(a.column), target: a.target }))
    out.table = {
      ...idOpt(r.table),
      headerRow: r.table.headerRow !== false,
      rowsAreClauses: r.table.rowsAreClauses === true,
      columns: cols,
    }
  }
  return out
}

/** Kural türü başına sayılar (editör sekme rozetleri). */
export function ruleCounts(rules) {
  const r = withRuleDefaults(rules)
  return {
    clauseNumbering: r.clauseNumbering.presets.length + r.clauseNumbering.patterns.length,
    obligation: r.obligation.words.length + r.obligation.disable.length,
    headings: r.headings.styles.length + r.headings.patterns.length,
    table: r.table ? 1 : 0,
    attributes: r.attributes.length,
    ignore: r.ignore.length,
    classify: r.classify.length,
  }
}

export const rulesEqual = (a, b) => JSON.stringify(cleanRules(a)) === JSON.stringify(cleanRules(b))

/** Dışa aktarım JSON'u (`gitsis-capture-rules`). */
export const RULE_EXPORT_FORMAT = 'gitsis-capture-rules'

/** İçe aktarılan JSON'u çözer: { name, description, customer, rules } ya da fırlatır (kod 'INVALID_RULES'). */
export function parseRuleExport(text) {
  let j
  try {
    j = JSON.parse(String(text))
  } catch {
    throw Object.assign(new Error('json'), { code: 'INVALID_RULES' })
  }
  if (!j || typeof j !== 'object' || j.format !== RULE_EXPORT_FORMAT || typeof j.rules !== 'object')
    throw Object.assign(new Error('format'), { code: 'INVALID_RULES' })
  return j
}

/** Önizleme isteği gövdesi (yazmaz). */
export function previewBody({ sourceDocumentId, ruleSetId, rules, previousDocumentId, limit }) {
  const b = { sourceDocumentId }
  if (rules) b.rules = cleanRules(rules)
  else if (ruleSetId) b.ruleSetId = ruleSetId
  if (previousDocumentId) b.previousDocumentId = previousDocumentId
  if (limit) b.limit = limit
  return b
}

/**
 * Metindeki olası tablo başlıkları: sekmeyle ayrılmış (≥2 hücre) ilk satırlar. Her biri
 * { line, cells: [..] }; tablo bloğunun ilk satırı başlık adayıdır.
 */
export function detectTableHeaders(text, max = 6) {
  const out = []
  if (!text) return out
  const lines = String(text).split('\n')
  let inBlock = false
  for (let i = 0; i < lines.length && out.length < max; i++) {
    const cells = lines[i].split('\t').map((c) => c.trim())
    const isRow = cells.length >= 2 && cells.filter(Boolean).length >= 2
    if (isRow && !inBlock) {
      out.push({ line: i + 1, cells: cells.filter((c, idx) => c || idx < cells.length - 1) })
      inBlock = true
    } else if (!isRow) inBlock = false
  }
  return out
}

/** Önizleme sonucundan metin vurgu aralıkları: [{ start, end, label }] (etiket = türü). */
export function previewRanges(preview) {
  if (!preview) return []
  const out = []
  for (const c of preview.candidates || [])
    out.push({ start: c.start, end: c.end, label: `c:${c.classification || 'none'}` })
  for (const u of preview.unmatched || [])
    out.push({ start: u.start, end: u.end, label: 'unmatched' })
  for (const g of preview.ignored || []) out.push({ start: g.start, end: g.end, label: 'ignored' })
  return out
}

/** Kural kümesi sürüm kalemlerinin Türkçe/İngilizce olmayan kısa özeti (liste hücresi). */
export const attachedDocs = (rs) => (rs?.usedBy || []).map((d) => d.code || d.title)

// --- Müşteri revizyon farkı (13 §6) ---------------------------------------------------------
export const DIFF_STATES = [
  'new',
  'changed',
  'unchanged',
  'removed',
  'moved',
  'renumbered',
  'split',
  'merged',
]

/** Uygulamada düzenlenmiş ya da dosyadan tam okunamamış tablo/görsel için karar bekleniyor mu? */
export const needsRichDecision = (c) =>
  Boolean(c?.diff?.rich?.review) && typeof c.replaceRich !== 'boolean'

/** Aday için görüntü durumları (birincil durum + bayraklar): ['changed', 'moved', ...]. */
export function candidateDiffStates(c) {
  const d = c?.diff
  if (!d) return []
  const out = [d.status]
  if (d.moved) out.push('moved')
  if (d.renumbered) out.push('renumbered')
  if (needsRichDecision(c)) out.push('review')
  return out
}

/** Süzgeç anahtarı (DIFF_STATES) adayı kapsıyor mu? (`removed` aday değil, ayrı listedir.) */
export function matchesDiffFilter(c, key) {
  if (!key) return true
  return candidateDiffStates(c).includes(key)
}

/** Sunucu özetinden sayaç kartları. */
export function diffCounts(diff) {
  const d = diff || {}
  return DIFF_STATES.map((k) => ({ key: k, value: Number(d[k]) || 0 }))
}

/** Taslak Değişiklik Talebi önerisi: başlık + hedefler (değişen / kaldırılan). */
export function revisionCrTitle(fileName) {
  return String(fileName || '').trim()
}

/** Kesinleştirme sonucundaki çatışma satırı için Türkçe neden anahtarı. */
export function conflictReasonKey(reason) {
  if (reason === 'locked') return 'chain.ing.result.reason.locked'
  if (reason === 'DOCX_RICH_REVISION_REVIEW') return 'chain.ing.rich.reviewRequired'
  return TPL_ERROR_CODES.includes(reason) ? `tpl.err.${reason}` : null
}

// --- Yeniden içe aktarma (13 §7) -------------------------------------------------------------
export const REIMPORT_CATEGORIES = ['changed', 'new', 'missing']
export const MATCH_ATTR_PREFIX = 'attribute:'
export const SHEET_TARGETS = [
  'code',
  'title',
  'description',
  'field',
  'method',
  'attribute',
  'ignore',
]

/** Önizleme satırı için kararlı anahtar (satır no ya da kimlik). */
export const rowKey = (r) => (r.row != null ? `r${r.row}` : `i${r.id || r.textId || r.key}`)

/**
 * Seçim durumu: { changed: Set<rowKey>|'all', new: Set|'all', missing: Set<id> }.
 * `all` = kategorideki tüm satırlar (kilitler hariç değil: sunucu engelleneni raporlar).
 */
export const emptySelection = () => ({ changed: new Set(), new: new Set(), missing: new Set() })

export function selectCategory(sel, cat, rows, on) {
  const next = {
    changed: new Set(sel.changed),
    new: new Set(sel.new),
    missing: new Set(sel.missing),
  }
  if (cat === 'missing') next.missing = on ? new Set(rows.map((m) => m.id)) : new Set()
  else next[cat] = on ? new Set(rows.map(rowKey)) : new Set()
  return next
}
export function toggleRow(sel, cat, key) {
  const next = {
    changed: new Set(sel.changed),
    new: new Set(sel.new),
    missing: new Set(sel.missing),
  }
  const s = next[cat]
  if (s.has(key)) s.delete(key)
  else s.add(key)
  return next
}

/** Önizlemedeki durumlara göre kategori satırları. */
export function categoryRows(preview) {
  const rows = preview?.rows || []
  return {
    changed: rows.filter((r) => r.status === 'changed'),
    new: rows.filter((r) => r.status === 'new'),
    unchanged: rows.filter((r) => r.status === 'unchanged'),
    error: rows.filter((r) => r.status === 'error'),
    missing: preview?.missing || [],
  }
}

/**
 * Uygula gövdesi (`apply`): her kategori için `true` (hepsi) ya da satır numaraları dizisi.
 * ReqIF'te satır numarası yoktur: `row` yerine kimlik anahtarı kullanılır (sunucu `row` bekler;
 * numarasız satırlarda kategori `true` gider).
 */
export function buildApplyBody(preview, sel, reason = '') {
  const cats = categoryRows(preview)
  const body = {}
  for (const cat of ['changed', 'new']) {
    const chosen = cats[cat].filter((r) => sel[cat].has(rowKey(r)))
    if (!chosen.length) continue
    if (chosen.length === cats[cat].length) body[cat] = true
    else {
      const rows = chosen.map((r) => r.row).filter((x) => x != null)
      body[cat] = rows.length === chosen.length ? rows : true
    }
  }
  // 13 §14.2: "dosyada yok" SATIR BAZINDA — yalnız seçilen kimlikler çöp kutusuna (gerekçe ile).
  body.missing = sel.missing.size
    ? {
        ids: [...sel.missing],
        ...(reason && String(reason).trim() ? { reason: String(reason).trim() } : {}),
      }
    : 'none'
  return body
}

export function selectionCount(sel) {
  return sel.changed.size + sel.new.size + sel.missing.size
}

/** Uygulanabilir mi? Seçim var; "dosyada yok" seçildiyse gerekçe (en az 3 harf/rakam) var. */
export function reasonOk(reason) {
  return (String(reason || '').match(/[\p{L}\p{N}]/gu) || []).length >= 3
}
export function canApply(sel, reason, { needsType = false, type = '' } = {}) {
  if (!selectionCount(sel)) return false
  if (sel.missing.size && !reasonOk(reason)) return false
  if (sel.new.size && needsType && !type) return false
  return true
}

/** Alan farkı etiketi: 'attributes.xyz' -> 'xyz'. */
export const changeFieldName = (f) => String(f || '').replace(/^attributes\./, '')

/** Uygulama sonucu: engellenen satırlar (status 'skipped'). */
export function blockedResults(res) {
  return (res?.results || []).filter((r) => r.status === 'skipped')
}
/** Değişiklik talebi gerektiren (CHANGE_REQUEST_REQUIRED / _SCOPE) nedeniyle engellenen kayıt kimlikleri. */
export const crRequiredIds = (res) =>
  blockedResults(res)
    .filter((r) => r.code === 'CHANGE_REQUEST_REQUIRED' || r.code === 'CHANGE_REQUEST_SCOPE')
    .map((r) => r.id)

/** Sonuç tablosu CSV (UTF-8; BOM çağıran ekler). */
export function resultsCsv(results, header) {
  const lines = [header.map(csvCell).join(',')]
  for (const r of results || [])
    lines.push(
      [r.row ?? '', r.textId ?? '', r.category ?? '', r.status ?? '', r.code ?? '', r.message ?? '']
        .map(csvCell)
        .join(','),
    )
  return lines.join('\r\n')
}
/** Panoya kopyalanacak sekmeli metin. */
export function resultsTsv(results, header) {
  const safe = (v) => spreadsheetText(String(v ?? '').replace(/\r\n|[\t\r\n]/g, ' '))
  const lines = [header.map(safe).join('\t')]
  for (const r of results || [])
    lines.push(
      [r.row ?? '', r.textId ?? '', r.category ?? '', r.status ?? '', r.code ?? '', r.message ?? '']
        .map(safe)
        .join('\t'),
    )
  return lines.join('\n')
}

/** Dosya türü -> yeniden içe aktarma türü. */
export function reimportKindOf(fileName) {
  const n = String(fileName || '').toLowerCase()
  if (/\.(reqif|reqifz)$/.test(n)) return 'reqif'
  if (/\.xml$/.test(n)) return 'reqif'
  if (/\.(xlsx|xls|csv)$/.test(n)) return 'spreadsheet'
  return null
}

// --- Word gidiş-dönüş (13 §8) ----------------------------------------------------------------
export const RT_MODES = ['propose', 'apply']
export const RT_COUNT_KEYS = ['edited', 'stale', 'added', 'deleted', 'comments']
export const RT_OPS = ['edit', 'stale', 'skip', 'added', 'deleted', 'comments']

/** Doğrudan uygulama: öğelerde yazma izni (en az bir bileşende write) gerekir. */
export function canApplyRoundTrip(can) {
  try {
    return Boolean(can('write'))
  } catch {
    return false
  }
}

/** Sonuç satırının hedef öğesi: kendi kimliği, yoksa (eklenen paragraf) bağlandığı önceki öğe. */
export function roundTripTarget(r) {
  if (r?.entityId) return { entityType: r.entityType, entityId: r.entityId }
  if (r?.anchor?.entityId) return { entityType: r.anchor.entityType, entityId: r.anchor.entityId }
  return null
}

/** Sonuç satırı bağı: öneri, yorum zinciri, yeni gereksinim ya da (bildirilen silinmiş blok) öğenin kendisi. */
export function roundTripLink(r) {
  if (r.proposalId) return { kind: 'proposal', id: r.proposalId, code: r.proposalCode }
  if (r.threadId) return { kind: 'thread', id: r.threadId }
  if (
    r.entityId &&
    (r.status === 'created' ||
      (r.replayed &&
        r.op === 'added' &&
        r.entityType === 'requirement' &&
        r.status === 'unchanged'))
  )
    return { kind: 'requirement', id: r.entityId }
  if (r.status === 'reported' && roundTripTarget(r))
    return { kind: 'item', id: roundTripTarget(r).entityId }
  return null
}

/** Planlanan işlem (dry run `changes[]`) için kısa tür: 'edit' | 'added' | ... */
export const changeOp = (c) => c?.op || c?.kind || 'edit'

/** Dışa aktarım JSON metni (kayıtlı olmayan kural kümeleri için istemci tarafında). */
export function buildRuleExport({ name, description = '', customer = '', version = 1, rules }) {
  return JSON.stringify(
    {
      format: RULE_EXPORT_FORMAT,
      schema: 1,
      name,
      description,
      customer,
      version,
      exportedAt: new Date().toISOString(),
      rules: cleanRules(rules),
    },
    null,
    2,
  )
}

/** Dosya adına uygun kısa ad. */
export const safeFileName = (s) =>
  String(s || 'kurallar')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\w.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'kurallar'
