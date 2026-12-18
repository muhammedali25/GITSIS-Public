// ============================================================================
//  visualUtils.js — Kalite kadranı ve doğrulama grafiklerinin saf yardımcıları (yan etkisiz).
// ============================================================================
import { parsePlannedMethods } from '../../utils/plannedMethods.js'
import { TEST_VERIFICATION, testVerificationOf } from '../../utils/testVerification.js'

/** Kadran bölgeleri: skor tonuyla (scoreTone) aynı eşikler. */
export const GAUGE_ZONES = [
  { key: 'err', from: 0, to: 70 },
  { key: 'warn', from: 70, to: 90 },
  { key: 'ok', from: 90, to: 100 },
]

export const clampScore = (v) => {
  const n = Number(v)
  return v == null || Number.isNaN(n) ? null : Math.max(0, Math.min(100, n))
}

export const zoneOf = (score) => {
  const n = clampScore(score)
  if (n == null) return null
  return n >= 90 ? 'ok' : n >= 70 ? 'warn' : 'err'
}

/** Yarım daire üzerinde yüzde -> koordinat (0 sol uç, 100 sağ uç). */
export function gaugePoint(cx, cy, r, pct) {
  const a = Math.PI * (1 - pct / 100)
  return { x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) }
}

/** İki yüzde arasında yay yolu (saat yönünde, üstten). */
export function gaugeArc(cx, cy, r, from, to) {
  const a = gaugePoint(cx, cy, r, from)
  const b = gaugePoint(cx, cy, r, to)
  return `M${a.x.toFixed(2)},${a.y.toFixed(2)} A${r},${r} 0 0 1 ${b.x.toFixed(2)},${b.y.toFixed(2)}`
}

/** Dilim listesi -> yüzdeler (toplam 0 ise hepsi 0); yalnız değeri > 0 olanlar `visible`. */
export function withShares(segments) {
  const total = segments.reduce((a, s) => a + (s.value || 0), 0)
  return {
    total,
    items: segments.map((s) => ({ ...s, pct: total ? (s.value / total) * 100 : 0 })),
  }
}

/** Gereksinimlerin planlanan yöntemlerine göre sayımı; yöntemi olmayanlar `none`. */
export function methodCounts(requirements) {
  const out = { T: 0, A: 0, I: 0, D: 0, C: 0, none: 0 }
  for (const r of requirements || []) {
    const ks = parsePlannedMethods(r?.plannedVerificationMethod)
    if (ks.length === 0) out.none += 1
    for (const k of ks) out[k] += 1
  }
  return out
}

/** Test sonuçlarının sayımı: geçti / kaldı / koşulmadı / diğer (engellendi + eski). */
export function resultCounts(testCases) {
  const out = { passed: 0, failed: 0, notRun: 0, other: 0 }
  for (const tc of testCases || []) {
    const v = testVerificationOf(tc)
    if (v === TEST_VERIFICATION.PASSED) out.passed += 1
    else if (v === TEST_VERIFICATION.FAILED) out.failed += 1
    else if (v === TEST_VERIFICATION.NOT_RUN) out.notRun += 1
    else out.other += 1
  }
  return out
}
