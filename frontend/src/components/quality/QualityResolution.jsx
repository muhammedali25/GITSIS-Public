import { useT } from '../rich/useT.js'
import { ruleKey } from './qualityUtils.js'

/** Giderilen yazım önerisini tek cümleyle söyler. Puan gösterilmez. */
export default function QualityResolution({ change }) {
  const t = useT()
  if (!change) return null
  const { closed, total } = change
  const rule = closed.size === 1 ? closed.keys().next().value : null
  // Sözlükte bulunmayan anahtar olduğu gibi döner.
  const text = (key, fallback) => (t(key) === key ? fallback : t(key))
  return (
    <span
      role="status"
      data-testid="quality-resolution"
      className="inline-flex max-w-full items-center gap-1.5 rounded bg-ui-ok-bg px-2 py-1 text-xs font-medium text-ui-ok"
    >
      <span aria-hidden="true">✓</span>
      <span>
        {rule
          ? text('qa.fixed.' + rule, t('qa.fixed.one', { rule: text(ruleKey(rule), rule) }))
          : t('qa.fixed.many', { n: total })}
      </span>
    </span>
  )
}
