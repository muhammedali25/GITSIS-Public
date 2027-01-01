import { useId } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'

export default function FocusItemCard({
  title,
  headingRef,
  completed,
  total,
  progressKey,
  position,
  count,
  onPrevious,
  onSkip,
  keysHint,
  extraHint = null,
  actions,
  children,
}) {
  const { t } = useLang()
  const headingId = useId()
  const progressLabel = t(progressKey, { done: completed, total })
  return (
    <section
      aria-labelledby={headingId}
      className="mx-auto w-full max-w-3xl min-w-0 space-y-3 rounded-xl border border-ui-line bg-ui-surface p-3 sm:p-5"
      data-testid="focus-item-card"
    >
      <div className="space-y-1 text-xs text-ui-text-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="font-semibold" role="status">
            {progressLabel}
          </span>
          {count > 0 && (
            <span className="tabular-nums">
              {t('focusReview.position', { position, total: count })}
            </span>
          )}
        </div>
        <progress
          value={completed}
          max={Math.max(total, 1)}
          aria-label={progressLabel}
          className="ot-cubuk block h-2 w-full appearance-none overflow-hidden rounded-full bg-ui-surface-3 [&::-moz-progress-bar]:bg-ui-accent [&::-webkit-progress-bar]:bg-ui-surface-3 [&::-webkit-progress-value]:bg-ui-accent"
        />
      </div>
      <h3
        ref={headingRef}
        id={headingId}
        tabIndex={-1}
        className="ui-focus [overflow-wrap:anywhere] text-base font-semibold text-ui-text"
      >
        {title}
      </h3>
      {children}
      <div className="flex flex-wrap items-center gap-2 border-t border-ui-line pt-3">
        {actions}
        {count > 0 && (
          <div
            aria-label={t('focusReview.navigation')}
            role="group"
            className="ml-auto flex flex-wrap gap-2"
          >
            <Button
              size="sm"
              disabled={!onPrevious}
              onClick={onPrevious}
              aria-keyshortcuts="K ArrowLeft"
              className="motion-reduce:transition-none"
            >
              {t('focusReview.previous')}
            </Button>
            <Button
              size="sm"
              disabled={!onSkip}
              onClick={onSkip}
              aria-keyshortcuts="J ArrowRight"
              className="motion-reduce:transition-none"
            >
              {t('focusReview.skip')}
            </Button>
          </div>
        )}
      </div>
      <p className="text-xs text-ui-text-3">
        {t(keysHint)}
        {extraHint && ` · ${extraHint}`}
      </p>
    </section>
  )
}
