// ============================================================================
//  chainUtils.js — Belge zinciri ekranlarının saf yardımcıları (React yok):
//  kelime düzeyinde fark, ayıklama işlemlerinin yerel (iyimser) uygulaması,
//  matris satırı birleştirme (rowSpan) ve boşluk tespiti, hata metni.
// ============================================================================

import { candidateDiffStates } from '../../utils/templateUtils.js'
import { PLANNED_METHOD_KEYS } from '../../utils/plannedMethods.js'

// --- Ayıklama kararları --------------------------------------------------------
// Klavye: 1–5. Sıra ve anahtar sözleşmedeki Decision değerleridir.
export const DECISIONS = [
  { key: 'requirement', num: 1, labelKey: 'chain.ing.dec.requirement', tone: 'accent' },
  { key: 'information', num: 2, labelKey: 'chain.ing.dec.information', tone: 'info' },
  { key: 'heading', num: 3, labelKey: 'chain.ing.dec.heading', tone: 'violet' },
  { key: 'reject', num: 4, labelKey: 'chain.ing.dec.reject', tone: 'err' },
  { key: 'clause', num: 5, labelKey: 'chain.ing.dec.clause', tone: 'warn' },
]
export const DECISION_BY_NUM = Object.fromEntries(DECISIONS.map((d) => [String(d.num), d.key]))
export const SUGGESTED_CLASSES = ['requirement', 'information', 'heading']

/** Kural anahtarının Türkçe/İngilizce etiketi. Bilinmeyen kural "Diğer kural" olarak görünür. */
export const RULE_KEYS = [
  'obligation-tr',
  'obligation-en',
  'future-tr',
  'should-en',
  'will-en',
  'measurable',
  'info-marker',
  'reference',
  'no-obligation',
  'too-short',
  'table-type-column',
  'docx-style',
  'numbered-heading',
  'all-caps',
  'keyword-heading',
  'markdown',
  'sheet',
  'table-section',
  'merged',
  'split',
  'numbered-clause',
  'table-row',
  'table-requirement-column',
  'placeholder',
  'word-table',
  'xlsx-appendix',
  'sgd-row',
  'sgd-number',
  'sgd-untyped',
  'tad-word',
  'test-revision',
]
export function ruleLabel(rule, t) {
  if (!rule) return ''
  // Projenin kendi kuralı ("user:…") kural deneme ekranında kimliğiyle aranır.
  if (String(rule).startsWith('user:')) return rule
  return t(`chain.rule.${RULE_KEYS.includes(rule) ? rule : 'other'}`)
}

/** Aday süzgeci (saf): { undecided, lowConf, cls, query, minConf } -> aday listesi. */
export function filterCandidates(list, f = {}) {
  const q = (f.query || '').trim().toLocaleLowerCase('tr')
  return list.filter((c) => {
    if (f.undecided && c.decision) return false
    if (f.lowConf != null && f.lowConf !== '' && !(c.confidence < Number(f.lowConf))) return false
    if (f.cls && c.classification !== f.cls) return false
    if (f.diff && !candidateDiffStates(c).includes(f.diff)) return false
    if (q) {
      const hay =
        `${c.text} ${c.clauseNo} ${c.fullClauseNo} ${c.section} ${c.title}`.toLocaleLowerCase('tr')
      if (!hay.includes(q)) return false
    }
    return true
  })
}

/** Başlık bağlamına göre gruplar: [{ path, key, items }] (belge sırası korunur). */
export function groupByHeading(list) {
  const out = []
  let cur = null
  for (const c of list) {
    const key = (c.headingPath || []).join(' › ')
    if (!cur || cur.key !== key) {
      cur = { key, path: c.headingPath || [], items: [] }
      out.push(cur)
    }
    cur.items.push(c)
  }
  return out
}

/**
 * Gösterilen "seçilen" sayıları (13 §14.4): kayıt tamamlandıysa (bekleyen yerel değişiklik yok) sunucunun
 * `summary.decided` sayıları (kararların açık adlı sayımı); aksi halde (kayıt sürüyor / sunucu özeti yok)
 * yerel sayım. "Önerilen" için `summary.suggested` kullanılır, ikisi karıştırılmaz.
 */
export function decidedTally(list, summary, saveStatus) {
  const local = tallyDecisions(list)
  const d = summary?.decided
  if (!d || saveStatus !== 'saved') return local
  return {
    ...local,
    requirement: d.requirement ?? local.requirement,
    information: d.information ?? local.information,
    heading: d.heading ?? local.heading,
    reject: d.rejected ?? local.reject,
    undecided: d.undecided ?? local.undecided,
  }
}

/** Karar sayıları (yerel özet; sunucu özeti her yanıtta yeniden gelir). */
export function tallyDecisions(list) {
  const n = {
    total: list.length,
    requirement: 0,
    information: 0,
    heading: 0,
    reject: 0,
    clause: 0,
    undecided: 0,
  }
  for (const c of list) {
    if (!c.decision) n.undecided += 1
    else n[c.decision] += 1
  }
  return n
}

/**
 * Sunucudaki `applyOps` ile AYNI anlamlı, yalnız karar/metin işlemlerinin yerel uygulaması
 * (iyimser arayüz). merge/split sunucu yanıtıyla gelir (yerelde uygulanmaz).
 */
export function applyLocalOps(candidates, ops) {
  const list = candidates.map((c) => ({ ...c }))
  const byId = new Map(list.map((c) => [c.id, c]))
  for (const op of ops) {
    if (op.op === 'set') {
      const c = byId.get(op.id)
      if (!c) continue
      if (op.decision !== undefined) c.decision = op.decision
      if (op.replaceRich !== undefined) {
        if (op.replaceRich === null) delete c.replaceRich
        else c.replaceRich = op.replaceRich
      }
      if (op.title !== undefined) c.title = String(op.title).trim()
      if (op.text !== undefined) {
        if (c.originalText === undefined) c.originalText = c.text
        const text = String(op.text).trim()
        if (c.text !== text && c.rich) c.rich = { state: 'invalidated', tables: 0, images: 0 }
        c.text = text
      }
      if (op.clauseNo !== undefined) {
        const clauseNo = (op.clauseNo || '').trim()
        if (c.clauseNo !== clauseNo && c.rich)
          c.rich = { state: 'invalidated', tables: 0, images: 0 }
        c.clauseNo = clauseNo
        c.fullClauseNo = c.clauseNo
      }
    } else if (op.op === 'bulk') {
      for (const id of op.ids) {
        const c = byId.get(id)
        if (c) c.decision = op.decision ?? null
      }
    } else if (op.op === 'acceptSuggestions') {
      const min = op.minConfidence == null ? 0 : Number(op.minConfidence)
      for (const c of list) if (!c.decision && c.confidence >= min) c.decision = c.classification
    }
  }
  return list
}

/** Aynı aday için ardışık `set` işlemlerini tek işlemde birleştirir (yığın küçültme). */
export function coalesceOps(ops) {
  const out = []
  for (const op of ops) {
    const last = out[out.length - 1]
    if (op.op === 'set' && last && last.op === 'set' && last.id === op.id) {
      out[out.length - 1] = { ...last, ...op }
    } else out.push(op)
  }
  return out
}

/** Birleştirme/bölme gibi yapıyı değiştiren işlem var mı (iyimser uygulanamaz). */
export const isStructuralOp = (op) => op.op === 'merge' || op.op === 'split'

// --- Kelime düzeyinde fark -----------------------------------------------------
/** [{ type: 'same'|'del'|'add', text }] — LCS ile, kelime sınırlarında. */
export function wordDiff(before, after) {
  const a = String(before || '')
    .split(/(\s+)/)
    .filter((s) => s !== '')
  const b = String(after || '')
    .split(/(\s+)/)
    .filter((s) => s !== '')
  const n = a.length
  const m = b.length
  if (n * m > 250000)
    return [
      { type: 'del', text: String(before || '') },
      { type: 'add', text: String(after || '') },
    ]
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out = []
  const push = (type, text) => {
    const last = out[out.length - 1]
    if (last && last.type === type) last.text += text
    else out.push({ type, text })
  }
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push('same', a[i])
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) push('del', a[i++])
    else push('add', b[j++])
  }
  while (i < n) push('del', a[i++])
  while (j < m) push('add', b[j++])
  return out
}

// --- Matris yardımcıları -------------------------------------------------------
/**
 * Ardışık eşit anahtarlı hücreleri birleştirir. `keyFn(row)` null ise birleştirme yok.
 * Dönüş: satır başına rowSpan (0 = üstteki hücreye dahil, 1 = tek). `scopeFn(row)` üst
 * sütunun anahtarı: üst grup değişirse alt grup da kesilir.
 */
export function computeSpans(rows, keyFn, scopeFn = () => '') {
  const spans = new Array(rows.length).fill(1)
  let start = -1
  for (let i = 0; i < rows.length; i++) {
    const k = keyFn(rows[i])
    const s = scopeFn(rows[i])
    if (k == null) {
      start = -1
      continue
    }
    const prev = i > 0 ? rows[i - 1] : null
    const same = start >= 0 && prev && keyFn(prev) === k && scopeFn(prev) === s
    if (same) {
      spans[start] += 1
      spans[i] = 0
    } else start = i
  }
  return spans
}

/** İzlenebilirlik satırı için boşluk işaretleri (06 §10.2). */
export function rowGaps(row) {
  const empty = !row.system && !row.subsystemRequirement && !row.test
  return {
    noSystem: !row.system,
    emptyClause: empty,
    noSubsystem: Boolean(row.system) && !row.subsystemRequirement && !row.test,
    noTest: !row.test && !row.testLinked && Boolean(row.subsystemRequirement || row.system),
  }
}

/** Yaprak satırın boşluk dili: 'err' | 'warn' | null (satır vurgusu için). */
export function rowSeverity(row) {
  const g = rowGaps(row)
  if (g.emptyClause || g.noSubsystem || (g.noTest && row.subsystemRequirement)) return 'err'
  if (g.noSystem || g.noTest) return 'warn'
  return null
}

// --- Bağlantılar ---------------------------------------------------------------
/** Şartname görünümüne bağlantı (06 / ajan A sözleşmesi). */
export function specLink(projectId, documentId, requirementId, nodeId) {
  const q = new URLSearchParams()
  if (documentId) q.set('doc', documentId)
  if (requirementId) q.set('item', requirementId)
  else if (nodeId) q.set('node', nodeId)
  const s = q.toString()
  return `/p/${encodeURIComponent(projectId)}/spec-document${s ? `?${s}` : ''}`
}

// --- Hata metni ----------------------------------------------------------------
/** Sözleşme hata kodu -> i18n anahtarı (`chain.err.<KOD>`) varsa onu, yoksa sunucu metnini verir. */
export const CHAIN_ERROR_CODES = [
  'DOCX_RICH_UNVERIFIED',
  'DOCX_HIDDEN_CONTENT',
  'DOCX_IMAGE_UPLOAD_DENIED',
  'DOCX_DESTINATION_CLEARANCE',
  'OCR_REQUIRED',
  'SOURCE_NOT_FOUND',
  'FILE_EMPTY',
  'DOCUMENT_NOT_FOUND',
  'UNSUPPORTED_FORMAT',
  'EXTRACT_FAILED',
  'TEXT_NOT_READY',
  'OCR_FAILED',
  'TOO_MANY_CANDIDATES',
  'INGESTION_NOT_FOUND',
  'INGESTION_NOT_DRAFT',
  'CANDIDATE_NOT_FOUND',
  'INVALID_DECISION',
  'INVALID_OP',
  'CANNOT_MERGE',
  'INVALID_SPLIT',
  'VERSION_CONFLICT',
  'NO_CUSTOMER_TYPE',
  'CODE_IN_USE',
  'INVALID_CODE',
  'INVALID_CLEARANCE',
  'COMPLIANCE_EVIDENCE_REQUIRED',
  'REMARK_REQUIRED',
  'INVALID_STATUS',
  'INVALID_RESPONSIBLE',
  'NOT_CUSTOMER_CLAUSE',
  'NOT_CUSTOMER_DOCUMENT',
  'INVALID_KEY',
  'DOCUMENT_TYPE_EXISTS',
  'DOCUMENT_TYPE_NOT_FOUND',
  'DOCUMENT_TYPE_IN_USE',
  'PROJECT_LEAD_REQUIRED',
  'INVALID_PROFILE',
  'INVALID_FIELD',
  'REVISION_TARGET_CHANGED',
  'TEST_REVISION_COLUMNS',
  'NO_TEST_CHANGES',
  'IMPORT_DOCUMENT_REVIEW',
  'INGESTION_SOURCE_CHANGED',
  'REVISION_AMBIGUOUS',
  'INGESTION_HEADING_LENGTH',
  'INGESTION_EMPTY',
  'INVALID_IMAGE_SELECTION',
  'REVISION_MATCH_LIMIT',
  'INVALID_METHOD',
  'PERMISSION_DENIED',
  'ITEM_LOCKED',
]
export function chainErrorText(err, t, fallback = '') {
  const code = err?.code
  if (code && CHAIN_ERROR_CODES.includes(code)) return t(`chain.err.${code}`)
  return err?.message || fallback
}

/** Destek için istek kimliği. İletinin kendisine eklenmez, beklenen biçimde değilse boş döner. */
export function requestRef(err) {
  const ref = err?.requestId
  return typeof ref === 'string' && /^[a-z0-9_.-]{1,96}$/i.test(ref) ? ref : ''
}

// --- Yöntem / durum etiketleri -------------------------------------------------
// Planlanan doğrulama yöntemi anahtarları tek kaynaktan (kanonik sıra: T, D, A, C, I).
export const METHOD_KEYS = PLANNED_METHOD_KEYS
export const COMPLIANCE_STATUS_KEYS = [
  'compliant',
  'partial',
  'non_compliant',
  'not_applicable',
  'not_assessed',
]
export const COMPLIANCE_TONE = {
  compliant: 'ok',
  partial: 'warn',
  non_compliant: 'err',
  not_applicable: 'neutral',
  not_assessed: 'info',
}
export const TEST_STATUS_TONE = {
  Passed: 'ok',
  Failed: 'err',
  Blocked: 'warn',
  Stale: 'warn',
  'Not Run': 'neutral',
}
export const TEST_STATUS_GLYPH = {
  Passed: '✓',
  Failed: '✕',
  Blocked: '■',
  Stale: '◐',
  'Not Run': '○',
}
export const VERIFICATION_TONE = {
  Verified: 'ok',
  'Partially Verified': 'warn',
  Failed: 'err',
  'Not Verified': 'neutral',
}

// --- Kesinleştirme planı --------------------------------------------------------
/** Karar verilmemiş adayların `undecided` moduna göre ne olacağı (06 §7.3). */
export function commitPlan(candidates, undecided = 'clause') {
  const n = { headings: 0, requirements: 0, texts: 0, clauses: 0, skipped: 0 }
  for (const c of candidates) {
    let d = c.decision
    if (!d) {
      if (c.classification === 'heading') d = 'heading'
      else if (undecided === 'suggested') d = c.classification
      else if (undecided === 'skip') d = 'reject'
      else d = 'clause'
    }
    if (d === 'heading') n.headings += 1
    else if (d === 'requirement') n.requirements += 1
    else if (d === 'information') n.texts += 1
    else if (d === 'clause') n.clauses += 1
    else n.skipped += 1
  }
  return n
}

/** Kesinleştirme isteği gövdesi: boş alanlar gönderilmez. */
export function buildCommitPayload(f, { revision, version }) {
  const out = { undecided: f.undecided || 'clause' }
  if (version != null) out.expectedVersion = version
  if (f.versionLabel?.trim()) out.versionLabel = f.versionLabel.trim()
  if (revision) {
    // The comparison threshold belongs to the reviewed proposal.
    if (f.createChangeRequest) out.createChangeRequest = true
    if (f.dropRemoved) out.dropRemoved = true
  }
  if (!revision && !f.append) {
    // Genel dokümanın şablonu yoktur: yanında dil, dönem, eşleme ya da kapak alanı gönderilmez.
    if (f.purposeKey === 'general') out.purposeKey = 'general'
    else if (f.purposeKey) {
      out.purposeKey = f.purposeKey
      out.purposeLanguage = f.purposeLanguage
      if (f.purposeKey === 'tdk38' && f.purposePeriod) {
        const { periodStart, periodEnd } = f.purposePeriod
        out.purposePeriod = { periodStart, periodEnd }
      }
      if (f.purposeKey !== 'tdk21' && f.purposeMapping) out.purposeMapping = { ...f.purposeMapping }
      if (f.importCover) {
        const cover = {}
        for (const key of ['contractName', 'contractNumber', 'cdrl']) {
          const value = f.importCover[key]
          if (typeof value === 'string' && value.trim()) cover[key] = value.trim()
        }
        if (Object.keys(cover).length) out.importCover = cover
      }
    } else if (f.typeKey) out.typeKey = f.typeKey
    if (f.title?.trim()) out.title = f.title.trim()
    if (f.code?.trim()) out.code = f.code.trim()
    if (f.clearanceLevel) out.clearanceLevel = Number(f.clearanceLevel)
  }
  return out
}

export const stripExt = (name) => String(name || '').replace(/\.[A-Za-z0-9]{1,5}$/, '')

// Dosya adından okunur belge başlığı önerisi: uzantı atılır, tire / alt çizgi boşluğa döner, ilk harf
// büyür ("musteri-teknik_sartnamesi.docx" → "Musteri teknik sartnamesi"). Kullanıcı alanı değiştirebilir.
export const titleFromFileName = (name) => {
  const base = stripExt(name).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return base ? base.charAt(0).toLocaleUpperCase('tr-TR') + base.slice(1) : ''
}

/** Başarılı kayıttan sonra satırın uyarıları (sunucu kuralının yerel yansıması). */
export function warningsAfterSave(row, status, justification, remark) {
  const keep = (row.warnings || []).filter(
    (w) => w === 'NO_SATISFYING_REQUIREMENT' || w === 'SOURCE_REMOVED',
  )
  if (status === 'not_assessed') keep.push('NOT_ASSESSED')
  if (status === 'compliant' && !row.satisfiedBy?.length && !String(justification || '').trim())
    keep.push('COMPLIANT_WITHOUT_EVIDENCE')
  if ((status === 'partial' || status === 'non_compliant') && !String(remark || '').trim())
    keep.push('REMARK_REQUIRED')
  return keep
}

// --- Belge tipleri -----------------------------------------------------------------------
export const DOC_ROLES = [
  'customer',
  'system',
  'subsystem',
  'test-plan',
  'test-description',
  'software-high',
  'software-low',
  'report',
  'generic',
]
export const NODE_KINDS = ['heading', 'requirement', 'text', 'testItem', 'clause']
export const REQ_TYPE_VALUES = ['Requirement']
export const TEST_TYPE_VALUES = ['Test']
export const TYPE_KEY_RE = /^[a-z0-9][a-z0-9-]{1,47}$/

/**
 * Yeni türün anahtarı adından üretilir (sunucudaki `customKeyBase` ile aynı dönüşüm). Addan anahtar
 * çıkmazsa `tur-1`, kullanılmışsa sonuna `-2`, `-3` eklenir.
 */
export function typeKeyFrom(name, taken = []) {
  const used = new Set(taken)
  const base = String(name || '')
    .replace(/[ıİ]/g, 'i')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '')
  const own = TYPE_KEY_RE.test(base)
  let n = 1
  let key = own ? base : 'tur-1'
  while (used.has(key)) key = `${own ? base : 'tur'}-${++n}`
  return key
}

/** Belge tipi formundan istek gövdesi (create: key dahil; update: key hariç). */
export function buildTypeBody(f, { create }) {
  const body = {
    name: f.name.trim(),
    shortCode: f.shortCode.trim(),
    role: f.role,
    description: f.description.trim(),
    nodeKinds: f.nodeKinds,
    reqTypes: [],
    testTypes: [],
    idPrefix: f.idPrefix.trim() || null,
    repeatable: Boolean(f.repeatable),
    optional: Boolean(f.optional),
    generated: Boolean(f.generated),
    isActive: Boolean(f.isActive),
  }
  if (f.sortIndex !== '' && f.sortIndex != null && Number.isFinite(Number(f.sortIndex)))
    body.sortIndex = Math.round(Number(f.sortIndex))
  if (create) body.key = f.key.trim()
  return body
}

export const emptyTypeForm = () => ({
  key: '',
  name: '',
  shortCode: '',
  role: 'generic',
  description: '',
  nodeKinds: ['heading', 'requirement', 'text'],
  reqTypes: [],
  testTypes: [],
  idPrefix: '',
  // Yeni tür birden çok dokümanda kullanılabilir. Kapalı olsaydı ilk dokümandan sonra seçilemezdi.
  repeatable: true,
  optional: false,
  generated: false,
  isActive: true,
  sortIndex: '',
})
export const typeToForm = (ty) => ({
  key: ty.key,
  name: ty.name || '',
  shortCode: ty.shortCode || '',
  role: ty.role || 'generic',
  description: ty.description || '',
  nodeKinds: ty.nodeKinds || [],
  reqTypes: [],
  testTypes: [],
  idPrefix: ty.idPrefix || '',
  repeatable: Boolean(ty.repeatable),
  optional: Boolean(ty.optional),
  generated: Boolean(ty.generated),
  isActive: ty.isActive !== false,
  sortIndex: ty.sortIndex ?? '',
})
