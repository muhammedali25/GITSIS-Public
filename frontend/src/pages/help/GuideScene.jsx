import { useId } from 'react'
import { GuidePortrait } from './GuidePortrait.jsx'

const stages = [
  ['needs', 0, 146, 52],
  ['system', 1, 225, 150],
  ['arch', 2, 301, 248],
  ['components', 3, 377, 346],
  ['detail', 3, 445, 444],
  ['build', 4, 600, 545],
  ['unit', 5, 755, 444],
  ['interface', 5, 823, 346],
  ['integration', 5, 899, 248],
  ['operation', 5, 975, 150],
  ['accept', 5, 1054, 52],
]
const gates = [
  ['start', 0, 57, 150, 'needs'],
  ['preliminary', 2, 132, 248, 'arch'],
  ['critical', 3, 231, 395, 'detail'],
  ['proof', 5, 969, 395, 'integration'],
  ['production', 6, 1068, 248, 'accept'],
  ['delivery', 6, 1143, 150, 'accept'],
]
export const steps = [
  ...stages.map(([id, phase, x, y], i) => ({
    id,
    phase,
    x,
    y,
    pair: i === 5 ? null : stages[10 - i][0],
    index: i,
    gate: false,
  })),
  ...gates.map(([id, phase, x, y, pair], i) => ({ id, phase, x, y, pair, index: i, gate: true })),
]
export const phases = ['needs', 'system', 'arch', 'components', 'build', 'unit', 'production']
export const label = (id, t) => t('vmg.' + id + '.a') + ' ' + t('vmg.' + id + '.b')

function Stage({ step, t, uid }) {
  const { id, index } = step
  const side = index === 5 ? 'build' : index < 5 ? 'left' : 'right'
  return (
    <>
      <rect
        x="-110"
        y="-33"
        width="220"
        height="66"
        rx="14"
        fill={'url(#' + uid + side + ')'}
        className="vmg-box"
      />
      <rect x="-98" y="-16" width="32" height="32" rx="10" fill="currentColor" opacity=".16" />
      <text x="-82" y="5" textAnchor="middle" fontSize="15" fontWeight="750" fill="currentColor">
        {String(index + 1).padStart(2, '0')}
      </text>
      <text x="-56" y="-4" fill="#f5f9ff" fontSize="13.5" fontWeight="600">
        {t('vmg.' + id + '.a')}
        <tspan x="-56" dy="18">
          {t('vmg.' + id + '.b')}
        </tspan>
      </text>
    </>
  )
}

function Gate({ step, t }) {
  return (
    <>
      <rect className="vmg-gate-bg" x="-54" y="-48" width="108" height="105" rx="18" />
      <g transform="translate(0 -13)">
        <GuidePortrait index={step.index} />
      </g>
      <text y="34" textAnchor="middle" fill="#d6e5fd" fontSize="13.5" fontWeight="600">
        {t('vmg.' + step.id + '.a')}
        <tspan x="0" dy="16">
          {t('vmg.' + step.id + '.b')}
        </tspan>
      </text>
    </>
  )
}

function CheckLine({ step, highlight, t }) {
  const x = step.x + 118
  const y = step.y
  const main = step.index === 0
  return (
    <g
      className={'vmg-pair' + (highlight ? ' is-paired' : '')}
      color={main ? '#e3b8ff' : '#83c8ff'}
      aria-hidden="true"
    >
      <path
        d={'M' + x + ' ' + y + 'H' + (1200 - x)}
        stroke="currentColor"
        strokeWidth="2"
        strokeDasharray="5 6"
      />
      {[1, -1].map((dir) => (
        <path
          key={dir}
          transform={'translate(' + (dir === 1 ? x : 1200 - x) + ' ' + y + ') scale(' + dir + ' 1)'}
          d="M8-5L0 0L8 5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {step.index < 4 ? (
        <g transform={'translate(600 ' + y + ')'}>
          <rect
            x="-66"
            y="-14"
            width="132"
            height="28"
            rx="14"
            fill="#101e39"
            stroke="currentColor"
            strokeOpacity=".6"
          />
          <text y="5" textAnchor="middle" fill="currentColor" fontSize="14" fontWeight="650">
            {t(main ? 'vmg.validation' : 'vmg.verification')}
          </text>
        </g>
      ) : (
        <g transform={'translate(600 ' + y + ')'}>
          <title>{t('vmg.verification')}</title>
          <circle r="13" fill="#102744" stroke="currentColor" />
          <path d="M-6 0L-1 5L7-5" stroke="currentColor" fill="none" strokeWidth="2.5" />
        </g>
      )}
    </g>
  )
}

// The order follows the engineering cycle. Horizontal lines describe traceability, not execution.
export default function GuideScene({ t, current, selected, choose, preview }) {
  const uid = 'vmg' + useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <svg
      viewBox="0 0 1200 600"
      width="1200"
      height="600"
      role="group"
      aria-label={t('vmg.scene')}
      className="vmg-scene"
    >
      <defs>
        {[
          ['left', '#164857', '#12314c'],
          ['right', '#263e79', '#1c2d59'],
          ['build', '#553560', '#342951'],
        ].map(([name, start, end]) => (
          <linearGradient key={name} id={uid + name} x2="1" y2="1">
            <stop stopColor={start} />
            <stop offset="1" stopColor={end} />
          </linearGradient>
        ))}
      </defs>
      {steps.slice(0, 10).map(({ id, x, y }, i) => {
        const next = steps[i + 1]
        const dir = Math.sign(next.y - y)
        const left = x + (next.x - x) * 0.22
        const right = next.x - (next.x - x) * 0.22
        const middle = (next.y + y) / 2
        return (
          <g key={id} aria-hidden="true" fill={i < 5 ? '#65e6cc' : '#93b9ff'}>
            <path
              d={
                'M' +
                left +
                ' ' +
                (y + dir * 32) +
                ' C' +
                left +
                ' ' +
                middle +
                ' ' +
                right +
                ' ' +
                middle +
                ' ' +
                right +
                ' ' +
                (next.y - dir * 42)
              }
              stroke={i < 5 ? '#65e6cc' : '#93b9ff'}
              strokeWidth="2.5"
              fill="none"
            />
            <path
              d="M-5-8L0 0L5-8Z"
              transform={
                'translate(' + right + ' ' + (next.y - dir * 35) + ') scale(1 ' + dir + ')'
              }
            />
          </g>
        )
      })}
      {steps.slice(0, 5).map((step) => (
        <CheckLine
          key={step.id}
          step={step}
          t={t}
          highlight={
            [step.id, step.pair].includes(current.id) || [step.id, step.pair].includes(current.pair)
          }
        />
      ))}
      {steps.map((step) => (
        <g
          key={step.id}
          transform={'translate(' + step.x + ' ' + step.y + ')'}
          role="button"
          aria-label={label(step.id, t)}
          aria-pressed={selected === step.id}
          data-testid={'vmg-' + step.id}
          tabIndex={0}
          color={
            step.gate
              ? '#ffdc92'
              : step.index < 5
                ? '#84f7db'
                : step.index > 5
                  ? '#a5ceff'
                  : '#edbeff'
          }
          className={
            'vmg-stop' +
            (current.id === step.id ? ' is-current' : current.pair === step.id ? ' is-related' : '')
          }
          onMouseEnter={() => preview(step.id)}
          onMouseLeave={() => preview(null)}
          onFocus={() => preview(step.id)}
          onBlur={() => preview(null)}
          onClick={() => choose(step.id)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              choose(step.id)
            }
          }}
        >
          <title>{t('vmg.' + step.id + '.info')}</title>
          {step.gate ? <Gate step={step} t={t} /> : <Stage step={step} t={t} uid={uid} />}
        </g>
      ))}
    </svg>
  )
}
