export function mapModifier(t) {
  const platform =
    typeof navigator === 'undefined' ? '' : navigator.userAgentData?.platform || navigator.platform
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? t('ux262.b.command') : t('ux262.b.ctrl')
}

// HTML maxLength ile aynı birimi kullanır. Sayacı yalnızca son %10'da gösterir.
export function remainingCharacters(t, value, limit) {
  const n = Math.max(0, limit - value.length)
  if (n > limit / 10) return ''
  return t('ux262.b.remaining', { n })
}

/** Dokümanın kısa adı: kod varsa kod, yoksa başlık. */
export const codeOf = (doc) => doc?.shortCode || doc?.code || doc?.title || ''
