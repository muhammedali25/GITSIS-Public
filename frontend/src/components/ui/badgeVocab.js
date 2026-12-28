// ============================================================================
//  badgeVocab.js — TEK rozet sözlüğü (05 §5.5). Her aile: değer -> { tone,
//  glyph, labelKey }. Rozet = nokta/simge + Türkçe metin (renk tek başına
//  anlam taşımaz). Renk rolleri tasarım belirteçlerinden gelir (tone).
//  Etiketler mevcut i18n anahtarlarından okunur; yeni terim türetilmez.
// ============================================================================
import { VERIFICATION, VERIFICATION_LABEL_KEY } from '../../utils/verification.js'
import { TEST_VERIFICATION, TEST_VERIFICATION_LABEL_KEY } from '../../utils/testVerification.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import { getModel } from '../../utils/dataModelStore.js'

export const TONES = ['neutral', 'accent', 'ok', 'warn', 'err', 'info', 'violet']

// Tailwind sinif adlari gerçek metin olmalı (dinamik birleştirme tarama dışı kalır).
export const TONE_CLASS = {
  neutral: 'bg-ui-neutral-bg text-ui-neutral',
  accent: 'bg-ui-accent-soft text-ui-accent-soft-fg',
  ok: 'bg-ui-ok-bg text-ui-ok',
  warn: 'bg-ui-warn-bg text-ui-warn',
  err: 'bg-ui-err-bg text-ui-err',
  info: 'bg-ui-info-bg text-ui-info',
  violet: 'bg-ui-violet-bg text-ui-violet',
}

// glyph: renk dışı ikinci sinyal (✓ ! ✕ ▲ ■ ▼ ● ○ ◐ 🔒 metin olarak).
export const BADGE_VOCAB = {
  // Gereksinim doğrulaması (testlerden türetilir).
  verification: {
    // "Test yok" bir başarısızlık değil, eksik iş: sakin ton (kırmızı yalnız "Kaldı").
    [VERIFICATION.UNVERIFIABLE]: {
      tone: 'neutral',
      glyph: '○',
      labelKey: VERIFICATION_LABEL_KEY.unverifiable,
    },
    [VERIFICATION.PENDING]: {
      tone: 'neutral',
      glyph: '○',
      labelKey: VERIFICATION_LABEL_KEY.pending,
    },
    [VERIFICATION.VERIFIED]: { tone: 'ok', glyph: '✓', labelKey: VERIFICATION_LABEL_KEY.verified },
    [VERIFICATION.FAILED]: { tone: 'err', glyph: '✕', labelKey: VERIFICATION_LABEL_KEY.failed },
  },
  // Test doğrulama sonucu (koşumlardan türetilir).
  testResult: {
    [TEST_VERIFICATION.NOT_RUN]: {
      tone: 'neutral',
      glyph: '○',
      labelKey: TEST_VERIFICATION_LABEL_KEY[TEST_VERIFICATION.NOT_RUN],
    },
    [TEST_VERIFICATION.PASSED]: {
      tone: 'ok',
      glyph: '✓',
      labelKey: TEST_VERIFICATION_LABEL_KEY[TEST_VERIFICATION.PASSED],
    },
    [TEST_VERIFICATION.FAILED]: {
      tone: 'err',
      glyph: '✕',
      labelKey: TEST_VERIFICATION_LABEL_KEY[TEST_VERIFICATION.FAILED],
    },
    [TEST_VERIFICATION.BLOCKED]: {
      tone: 'warn',
      glyph: '!',
      labelKey: TEST_VERIFICATION_LABEL_KEY[TEST_VERIFICATION.BLOCKED],
    },
    [TEST_VERIFICATION.STALE]: {
      tone: 'warn',
      glyph: '◐',
      labelKey: TEST_VERIFICATION_LABEL_KEY[TEST_VERIFICATION.STALE],
    },
    [TEST_VERIFICATION.PROVISIONAL]: {
      tone: 'warn',
      glyph: '◷',
      labelKey: TEST_VERIFICATION_LABEL_KEY[TEST_VERIFICATION.PROVISIONAL],
    },
  },
  // Yaşam döngüsü / onay durumu (depolanan değer: Draft, In Review, Approved, Rejected).
  lifecycle: {
    Draft: { tone: 'neutral', glyph: '○', labelKey: 'val.status.Draft' },
    'In Review': { tone: 'info', glyph: '◐', labelKey: 'val.status.In Review' },
    Approved: { tone: 'ok', glyph: '✓', labelKey: 'val.status.Approved' },
    Rejected: { tone: 'err', glyph: '✕', labelKey: 'val.status.Rejected' },
  },
  priority: {
    High: { tone: 'err', glyph: '▲', labelKey: 'val.priority.High' },
    Medium: { tone: 'warn', glyph: '■', labelKey: 'val.priority.Medium' },
    Low: { tone: 'neutral', glyph: '▼', labelKey: 'val.priority.Low' },
  },
  clearance: {
    1: { tone: 'neutral', glyph: '●' },
    2: { tone: 'info', glyph: '●' },
    3: { tone: 'warn', glyph: '●' },
    4: { tone: 'warn', glyph: '●' },
    5: { tone: 'err', glyph: '●' },
  },
  // İz sağlığı (iz sütunları ve panel).
  trace: {
    missing: { tone: 'neutral', glyph: '○', labelKey: 'shell.trace.missing' },
    suspect: { tone: 'warn', glyph: '!', labelKey: 'shell.trace.suspect' },
    linked: { tone: 'ok', glyph: '✓', labelKey: 'shell.trace.linked' },
  },
  level: {
    Requirement: { tone: 'accent', glyph: '', code: 'REQ' },
    Test: { tone: 'warn', glyph: '', code: 'TC' },
  },
}

/** Rozet tanımı; bilinmeyen değerde nötr + ham değer (kullanıcı tanımlı değerler). */
export function vocabEntry(family, value, t) {
  const entry = BADGE_VOCAB[family]?.[value]
  if (family === 'level') {
    // Veri modeli (1b): ozel tip — kod oneki ve ton (seviye / test) modelden.
    const it = getModel().itemType(value)
    if (it) {
      const tone = it.kind === 'test' ? 'warn' : 'accent'
      return { tone, glyph: '', label: it.prefix || entry?.code || String(value) }
    }
  }
  if (!entry) return { tone: 'neutral', glyph: '', label: String(value ?? '') }
  let label = entry.code
  if (!label && entry.labelKey) label = t ? t(entry.labelKey) : entry.labelKey
  if (!label && family === 'clearance') label = clearanceDisplay(value, t)
  return { tone: entry.tone, glyph: entry.glyph, label: label ?? String(value) }
}
