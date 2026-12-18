import { useId } from 'react'

// Native disabled controls have no handlers, submit behavior or keyboard shortcuts.
export function BetaLabel() {
  return (
    <span className="inline-flex rounded-md bg-ui-accent-soft px-1.5 py-0.5 text-xs font-semibold text-ui-accent-soft-fg">
      Beta
    </span>
  )
}

export function IntegrationPreview({ title, hint, actions, children, testId }) {
  const description = useId()
  return (
    <section
      aria-label={title + ' · Beta'}
      aria-describedby={description}
      className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-ui-text-2"
      data-testid={testId}
    >
      <span className="inline-flex items-center gap-1.5 font-semibold text-ui-text">
        {title} <BetaLabel />
      </span>
      {children}
      {actions.map((label) => (
        <button
          type="button"
          key={label}
          disabled
          aria-describedby={description}
          className="min-h-7 max-w-full cursor-not-allowed rounded-md border border-dashed border-ui-line bg-ui-surface-2 px-2 py-1 text-xs [overflow-wrap:anywhere]"
        >
          {label}
        </button>
      ))}
      <p id={description} className="basis-full leading-relaxed">
        {hint}
      </p>
    </section>
  )
}
