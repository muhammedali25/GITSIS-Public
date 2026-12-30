import { motionDuration } from '../../utils/motionTempo.js'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { animate as tween } from 'motion/mini'
import { translate } from '../../i18n/translate.js'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import { useQualityReveal } from './useQualityReveal.js'
import { acceptanceScale } from './acceptanceScale.js'
import './quality-motion.css'

const interval = (a, b) => ({
  left: Math.min(a, b) + '%',
  width: Math.abs(a - b) + '%',
  transformOrigin: a < b ? 'left' : 'right',
})

// Only the card being switched needs animation players or preference listeners.
function useConversionMotion(mode) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!mode || !node?.animate || prefersReducedMotion()) return
    if (window.matchMedia?.('(forced-colors: active)')?.matches) return
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const ease = [0.22, 0.7, 0.35, 1]
    const bar = node.querySelector('.qa-expected-bar')
    const marks = Array.from(node.querySelectorAll('.qa-limit-gap, .qa-unit-delta'))
    const sweep = tween(
      bar,
      { transform: ['scaleX(0)', 'scaleX(1)'] },
      { duration: motionDuration(0.6), ease },
    )
    const reveal = tween(
      marks,
      { opacity: [0, 1] },
      { duration: motionDuration(0.26), delay: motionDuration(0.38), ease },
    )
    let active = true
    function stop() {
      if (!active) return
      active = false
      unsubscribe()
      media?.removeEventListener?.('change', stop)
      sweep.cancel()
      reveal.cancel()
      bar.style.removeProperty('transform')
      for (const mark of marks) mark.style.removeProperty('opacity')
    }
    const unsubscribe = subscribeMotion(stop)
    media?.addEventListener?.('change', stop)
    reveal.finished.then(stop, stop)
    return stop
  }, [mode])
  return ref
}

const numbers = {
  tr: new Intl.NumberFormat('tr', { maximumSignificantDigits: 12 }),
  en: new Intl.NumberFormat('en', { maximumSignificantDigits: 12 }),
}

export default function AcceptanceBars({ finding, lang = 'tr', animate }) {
  const scale = acceptanceScale(finding)
  if (!scale) return null
  const { required, expected, step } = finding.data
  const revision = JSON.stringify([finding.id, required, expected, step])
  return <Comparison key={revision} scale={scale} step={step} lang={lang} animate={animate} />
}

function Comparison({ scale, step, lang, animate }) {
  const [mode, setMode] = useState(null)
  const converted = mode === 'common'
  const card = useConversionMotion(mode)
  const chart = useQualityReveal(animate && !mode ? 'initial' : null, 'qa-limits-enter')
  const id = useId()
  const t = (key, vars) => translate(key, vars, lang)
  const { zero, required, expected, difference, unit, direction, expectedUnit } = scale
  const format = (numbers[lang] || numbers.tr).format
  const quantity = (n, symbol) =>
    symbol === '%' && lang === 'tr' ? '%' + format(n) : format(n) + ' ' + symbol
  const original = scale.expectedOp + ' ' + quantity(scale.expectedValue, expectedUnit)
  const common = scale.expectedOp + ' ' + quantity(scale.convertedValue, unit)
  const canConvert = expectedUnit !== unit
  const showDelta = converted || !canConvert
  const amount = format(difference) + ' ' + (unit === '%' ? t('qa.units.points') : unit)
  const sign = direction === 'above' ? '+' : '−'
  const status =
    scale.requiredOp === '='
      ? t('qa.units.target')
      : direction === 'above'
        ? t('qa.units.above')
        : t('qa.units.below')
  return (
    <figure
      ref={card}
      aria-label={t('qa.units.title')}
      className="qa-unit-card my-2 max-w-sm rounded-lg border border-ui-line bg-ui-surface-2 p-2 text-xs text-ui-text"
      data-testid="acceptance-bars"
      data-normalized={converted}
    >
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2">
        <strong>{t('qa.units.title')}</strong>
        {Number.isInteger(step) && step > 0 && (
          <span className="text-ui-text-2">{t('qa.units.step', { step })}</span>
        )}
      </figcaption>
      <dl className="qa-unit-values tabular-nums">
        <div>
          <dt>{t('qa.units.required')}</dt>
          <dd data-testid="acceptance-required">
            {scale.requiredOp} {quantity(scale.requiredValue, unit)}
          </dd>
        </div>
        <div>
          <dt>{t('qa.units.expected')}</dt>
          <dd className="qa-unit-window" id={id}>
            <span
              aria-hidden={converted}
              data-testid={converted ? undefined : 'acceptance-expected'}
            >
              {original}
            </span>
            {canConvert && (
              <span
                aria-hidden={!converted}
                data-testid={converted ? 'acceptance-expected' : undefined}
              >
                {common}
              </span>
            )}
          </dd>
        </div>
      </dl>
      <div
        aria-hidden="true"
        className="mt-2 flex justify-between gap-2 tabular-nums text-ui-text-2"
      >
        <span>{quantity(scale.min, unit)}</span>
        <span>{quantity(scale.max, unit)}</span>
      </div>
      <div ref={chart} className="qa-limits" aria-hidden="true">
        <span className="qa-limit-bar" style={interval(zero, required)} />
        <span className="qa-limit-bar qa-expected-bar" style={interval(zero, expected)} />
        <span className="qa-limit-gap" style={interval(required, expected)} />
        <span className="qa-limit-zero" style={{ left: zero + '%' }} />
        <span
          className="qa-unit-limit"
          data-testid="acceptance-limit"
          style={{ left: required + '%' }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <output aria-live="polite" aria-atomic="true" className="qa-unit-delta tabular-nums">
          <span className="sr-only">
            {t('qa.units.expected')} {converted ? common : original}.{' '}
          </span>
          {showDelta ? status : t('qa.units.difference')} ·{' '}
          <strong data-testid="acceptance-delta" className="text-ui-warn">
            {showDelta && sign}
            {amount}
          </strong>
        </output>
        {canConvert && (
          <button
            type="button"
            className="ui-focus min-h-8 rounded-md border border-ui-line bg-ui-surface px-2 py-1 font-semibold text-ui-accent-soft-fg hover:bg-ui-accent-soft"
            data-testid="acceptance-convert"
            aria-controls={id}
            onClick={() => setMode(converted ? 'original' : 'common')}
          >
            {t(converted ? 'qa.units.resetButton' : 'qa.units.convertButton')}
          </button>
        )}
      </div>
      <p className="mt-1.5 text-ui-text-3">{t('qa.units.advisory')}</p>
    </figure>
  )
}
