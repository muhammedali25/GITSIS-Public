// Canlı istekler arasında yalnız sayaçları ve muafiyet anahtarlarını sakla.
// Yeni bir analizde kayıt kimlikleri değişir, metin düzenlenince konumlar da değişebilir.
export function qualitySnapshot(result) {
  if (!Array.isArray(result?.findings) || result.stale) return null
  const counts = new Map()
  const waived = new Set()
  for (const f of result.findings) {
    if (f.advisory || !f.ruleId || f.ruleId === 'QA-TEST-CRITERIA') continue
    if (f.waived) waived.add(f.spanKey || f.ruleId)
    else counts.set(f.ruleId, (counts.get(f.ruleId) || 0) + 1)
  }
  return { counts, waived, score: result.score, language: result.language }
}

export function qualityResolution(before, after) {
  if (!before || !after || before.language !== after.language) return null
  for (const key of after.waived) if (!before.waived.has(key)) return null
  const closed = new Map()
  let total = 0
  for (const [rule, n] of before.counts) {
    const decrease = n - (after.counts.get(rule) || 0)
    if (decrease <= 0) continue
    closed.set(rule, decrease)
    total += decrease
  }
  if (!total) return null
  const valid = (n) => Number.isInteger(n) && n >= 0 && n <= 100
  const gain =
    valid(before.score) && valid(after.score) ? Math.max(0, after.score - before.score) : 0
  return { closed, total, gain }
}

export function savedResolution(before, after) {
  if (
    !before?.entityId ||
    !after?.entityId ||
    before.entityId !== after.entityId ||
    before.entityType !== after.entityType ||
    before.analyzedVersion !== before.itemVersion ||
    after.analyzedVersion !== after.itemVersion ||
    !(after.itemVersion > before.itemVersion)
  )
    return null
  return qualityResolution(qualitySnapshot(before), qualitySnapshot(after))
}
