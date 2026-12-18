import { useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconInfo } from './Icons.jsx'

// Keep explanatory copy next to its heading, outside the heading's accessible name.
// Counts, active filters, destructive warnings and errors stay in the page itself.
export default function HeadingHelp({ title, help, children }) {
  if (!help || typeof help !== 'string')
    return (
      <>
        {children}
        {help}
      </>
    )
  return (
    <ExpandableHelp title={title} help={help}>
      {children}
    </ExpandableHelp>
  )
}

function ExpandableHelp({ title, help, children }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const id = useId()
  const button = useRef(null)
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        {children}
        <button
          type="button"
          className="ui-focus inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ui-text-3 hover:bg-ui-surface-2 hover:text-ui-text aria-expanded:bg-ui-accent-soft aria-expanded:text-ui-accent-soft-fg"
          ref={button}
          data-heading-help=""
          aria-expanded={open}
          aria-controls={id}
          aria-label={
            typeof title === 'string' ? t('creation.about', { field: title }) : t('creation.help')
          }
          aria-describedby={open ? id : undefined}
          onClick={() => setOpen(!open)}
          onKeyDown={(event) => {
            if (open && event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              setOpen(false)
              button.current?.focus()
            }
          }}
        >
          <IconInfo size={16} />
        </button>
      </div>
      <p
        id={id}
        hidden={!open}
        className="mt-1 max-w-prose text-[13px] leading-relaxed text-ui-text-2 [overflow-wrap:anywhere]"
      >
        {help}
      </p>
    </div>
  )
}
