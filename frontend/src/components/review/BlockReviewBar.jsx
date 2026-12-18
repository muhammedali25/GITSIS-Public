// ============================================================================
//  BlockReviewBar.jsx — Şartname bloğunun altındaki ince şerit: açık tartışma sayısı çipi.
//  `meta` useSpecReview'den gelir ({ threads }); çipe basınca kayıt panelinin Tartışmalar sekmesi açılır.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { IconComment } from '../common/Icons.jsx'
import { useSpec } from '../spec/SpecContext.js'

export default function BlockReviewBar({ node, meta }) {
  const { t } = useLang()
  const ctx = useSpec()
  const threads = meta?.threads || 0
  if (!threads) return null
  return (
    <div
      className="flex flex-wrap items-center gap-1.5 px-2 pb-0.5 pt-1"
      data-testid="block-review-bar"
      data-node-id={node.id}
    >
      <button
        type="button"
        onClick={() => ctx.onOpenThreads?.(node.id)}
        data-testid={`thread-chip-${node.id}`}
        title={t('review.thread.chip', { n: threads })}
        className="ui-focus inline-flex h-6 items-center gap-1 rounded-md border border-ui-info/40 bg-ui-info-bg px-1.5 text-xs font-semibold text-ui-info"
      >
        <IconComment size={12} />
        <span className="tabular-nums">{threads}</span>
        <span className="sr-only">{t('review.thread.chip', { n: threads })}</span>
      </button>
    </div>
  )
}
