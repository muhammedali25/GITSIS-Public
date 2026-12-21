import { useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconInfo } from '../common/Icons.jsx'

// Bilgi düğmesini etiketin dışında tutar. Yardım açıldığında alanlar aynı hizada kalır.
export default function CreationField({ label, help, required = false, children }) {
  const { t } = useLang()
  const id = useId()
  const button = useRef(null)
  const [expanded, setExpanded] = useState(false)

  return (
    <div
      className="grid min-w-0 grid-cols-[auto_1fr] content-start items-center gap-x-1 gap-y-1"
      onKeyDown={(event) => {
        if (!expanded || event.key !== 'Escape') return
        event.stopPropagation()
        setExpanded(false)
        button.current.focus()
      }}
    >
      <label className="contents">
        <span className="text-xs font-semibold text-ui-text-2">
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </span>
        <span className="col-span-full row-start-2 min-w-0">{children}</span>
      </label>
      <button
        ref={button}
        type="button"
        aria-label={t('creation.about', { field: label })}
        aria-expanded={expanded}
        aria-controls={id}
        aria-describedby={expanded ? id : undefined}
        onClick={() => setExpanded(!expanded)}
        className="ui-focus col-start-2 row-start-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-ui-text-2 hover:bg-ui-surface-2 aria-expanded:bg-ui-accent-soft aria-expanded:text-ui-accent-soft-fg"
      >
        <IconInfo size={16} />
      </button>
      <p
        id={id}
        hidden={!expanded}
        className="col-span-full rounded-md bg-ui-surface-2 px-2.5 py-2 text-xs leading-relaxed text-ui-text-2"
      >
        {help}
      </p>
    </div>
  )
}
