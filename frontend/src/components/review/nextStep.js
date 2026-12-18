// ============================================================================
//  nextStep.js — Odak kartının "tek kayıt, tek sonraki adım" görünümü için saf
//  yardımcılar. Yalnız zaten yüklü veriyi okur (kampanya öğesi, fark yanıtı,
//  proje bağları ve testleri); yazma yolu yoktur, sunucu kapılarının yerini
//  tutmaz.
//
//  changeSentence : GET …/items/:itemId/diff yanıtından kısa ve DOĞRU bir
//                   cümle. Yalnız kanıtlanabileni söyler: tek ve kısa bir
//                   değişiklikte eski → yeni değeri alıntılar, aksi halde
//                   değişen alanları ve kelime sayılarını verir. Anlam
//                   çıkarımı yapmaz.
//  evidenceFor    : öğeyi doğrulayan testler ve karar için gösterilmesi
//                   gereken kanıt uyarıları (bayat kanıt, şüpheli bağ).
// ============================================================================
import { LINK_TYPE } from '../../utils/constants.js'
import { getModel } from '../../utils/dataModelStore.js'
import { TEST_VERIFICATION, testVerificationOf } from '../../utils/testVerification.js'

const MAX_QUOTE = 40
const CONTEXT_WORDS = 3

const fieldLabel = (t, field) => {
  const key = `review.anchor.field.${field}`
  const label = t(key)
  return label === key ? field : label
}

const scalar = (value) => (value == null ? '' : String(value).trim())

// Değişiklikten hemen önceki, aynı cümleye (tabloda aynı hücreye) ait en çok üç
// kelime ("… eşik değeri").
function contextBefore(ops, index) {
  const previous = ops[index - 1]
  if (!previous || previous.op !== 'eq') return ''
  const sentence = String(previous.text || '')
    .split(/[.!?;:|\n]/)
    .pop()
  const words = sentence.trim().split(/\s+/).filter(Boolean)
  return words.slice(-CONTEXT_WORDS).join(' ')
}

// Tek kısa değişiklik: { kind: 'replace' | 'insert' | 'delete', from, to, context }.
function singleChange(diff) {
  if (!diff || diff.truncated || !Array.isArray(diff.ops)) return null
  const changed = diff.ops.map((op, index) => ({ ...op, index })).filter((op) => op.op !== 'eq')
  if (!changed.length || changed.length > 2) return null
  const [first, second] = changed
  const short = (op) => scalar(op.text).length > 0 && scalar(op.text).length <= MAX_QUOTE
  if (!changed.every(short)) return null
  if (changed.length === 2) {
    if (first.op !== 'del' || second.op !== 'ins' || second.index !== first.index + 1) return null
    return {
      kind: 'replace',
      from: scalar(first.text),
      to: scalar(second.text),
      context: contextBefore(diff.ops, first.index),
    }
  }
  return {
    kind: first.op === 'ins' ? 'insert' : 'delete',
    from: first.op === 'del' ? scalar(first.text) : '',
    to: first.op === 'ins' ? scalar(first.text) : '',
    context: contextBefore(diff.ops, first.index),
  }
}

/**
 * Fark yanıtından kısa değişiklik cümlesi. Fark yoksa `null` döner (çağıran
 * taraf nötr "değişti" işaretini göstermeye devam eder).
 */
export function changeSentence(t, data) {
  const fields = (data?.fields || []).filter(Boolean)
  if (!fields.length) return null
  const content = fields.filter((f) => !(f.formattingOnly || f.diff?.formattingOnly))
  if (!content.length) return t('focusReview.change.formatting')
  const names = content.map((f) => fieldLabel(t, f.field))
  if (content.length === 1) {
    const [f] = content
    const field = names[0]
    const hasTables = Array.isArray(f.tables) && f.tables.length > 0
    const one = hasTables ? null : singleChange(f.diff)
    if (one) {
      const context = one.context ? `… ${one.context} ` : ''
      return t(`focusReview.change.${one.kind}`, { field, context, from: one.from, to: one.to })
    }
    if (!f.diff && !hasTables) {
      const from = scalar(f.from)
      const to = scalar(f.to)
      if (from.length <= MAX_QUOTE && to.length <= MAX_QUOTE && (from || to))
        return t('focusReview.change.value', { field, from: from || '—', to: to || '—' })
    }
    if (hasTables) return t('focusReview.change.table', { field })
    const stats = f.diff?.stats
    if (stats && !f.diff.truncated)
      return t('focusReview.change.words', {
        field,
        inserted: stats.inserted || 0,
        deleted: stats.deleted || 0,
      })
    return t('focusReview.change.field', { field })
  }
  return t('focusReview.change.fields', { fields: [...new Set(names)].join(', ') })
}

const WARNED = new Set(['stale', 'suspect'])

/**
 * Öğeyi doğrulayan testler ve kanıt uyarıları. Yalnız okuyanın görebildiği
 * (yüklü) testleri kullanır; görünmeyen test için "kanıt yok" denmez.
 *
 * @returns {{ tests: Array<{ test, suspect, state }>, warnings: string[] }}
 */
export function evidenceFor({ item, row, links, testCases }) {
  const none = { tests: [], warnings: [] }
  if (!item || !row) return none
  let tests
  if (item.entityType === 'testcase') {
    tests = [{ test: row, suspect: false }]
  } else if (item.entityType === 'requirement') {
    let kinds
    try {
      kinds = new Set(getModel().verificationLinkTypes || [LINK_TYPE.VERIFIES])
    } catch {
      kinds = new Set([LINK_TYPE.VERIFIES])
    }
    const byId = new Map((testCases || []).map((test) => [test.id, test]))
    const seen = new Map()
    for (const link of links || []) {
      if (!kinds.has(link.type) || link.fromId !== row.id) continue
      const test = byId.get(link.toId)
      if (!test) continue
      const suspect = Boolean(link.isSuspect ?? link.suspect)
      const known = seen.get(test.id)
      if (known) known.suspect = known.suspect || suspect
      else seen.set(test.id, { test, suspect })
    }
    tests = [...seen.values()]
  } else return none

  const withState = tests.map((entry) => {
    const verification = testVerificationOf(entry.test)
    const state =
      verification === TEST_VERIFICATION.STALE ? 'stale' : entry.suspect ? 'suspect' : 'plain'
    return { ...entry, verification, state }
  })
  // Uyarılı testler önce; aralarında kod sırası korunur.
  withState.sort((a, b) => Number(WARNED.has(b.state)) - Number(WARNED.has(a.state)))
  const warnings = []
  if (withState.some((entry) => entry.state === 'stale'))
    warnings.push(item.changedSinceStart ? 'staleChanged' : 'stale')
  if (withState.some((entry) => entry.state === 'suspect')) warnings.push('suspect')
  return { tests: withState, warnings }
}

export const hasEvidenceWarning = (entry) => WARNED.has(entry?.state)
