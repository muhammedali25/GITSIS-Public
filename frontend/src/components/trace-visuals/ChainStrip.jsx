import { useState } from 'react'
import { GAP_NODE_CLASS, useTv } from './traceVisualUtils.js'
import '../../styles/motion-trace.css'

export const CHAIN_STEP_KEYS = ['parents', 'requirement', 'children', 'test']

export default function ChainStrip({ steps = [], defaultOpen = null, className = '' }) {
  const t = useTv()
  const [open, setOpen] = useState(defaultOpen)
  return (
    <ol
      aria-label={t('tv.chain.label')}
      data-testid="tv-chain"
      className={`flex flex-wrap items-stretch gap-1 ${className}`}
    >
      {steps.map((s, i) => {
        const count = s.items?.length || 0
        const missing = count === 0
        const isOpen = open === s.key && !missing
        const name = t(`tv.chain.${s.key}`)
        return (
          <li
            key={s.key}
            className="tm-step-in flex items-stretch gap-1"
            style={{ '--tm-i': i }}
            data-testid={`tv-chain-${s.key}`}
          >
            {i > 0 && (
              <span aria-hidden="true" className="self-center text-ui-text-3">
                →
              </span>
            )}
            <div className="min-w-[140px]">
              <button
                type="button"
                disabled={missing}
                aria-expanded={missing ? undefined : isOpen}
                data-gap={missing ? 'true' : 'false'}
                onClick={() => setOpen(isOpen ? null : s.key)}
                className={`flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left text-[12px] ${
                  missing
                    ? GAP_NODE_CLASS
                    : 'border border-ui-line bg-ui-surface text-ui-text hover:bg-ui-surface-2'
                } ${isOpen ? 'ring-2 ring-ui-accent' : ''}`}
              >
                <span className="font-semibold">{name}</span>
                <span className="text-[11px]">
                  {missing ? t('tv.chain.missing', { step: name }) : t('tv.chain.count', { count })}
                </span>
              </button>
              {isOpen && (
                <ul
                  data-testid={`tv-chain-items-${s.key}`}
                  className="mt-1 space-y-0.5 rounded-md border border-ui-line bg-ui-surface px-2 py-1 text-[12px]"
                >
                  {s.items.map((it) => (
                    <li key={it.id} className="flex gap-1.5">
                      <span className="font-mono font-bold text-ui-accent-soft-fg">{it.code}</span>
                      {it.title && (
                        <span className="min-w-0 [overflow-wrap:anywhere] text-ui-text-2">
                          {it.title}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
