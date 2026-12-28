import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { stripHtml } from '../../utils/format.js'
import RichContent from '../rich/RichContent.jsx'

export default function CommentTextContext({ html }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  if (!html) return null
  return (
    <details
      className="mb-3 rounded-lg bg-ui-surface-2 px-3 py-2 text-sm text-ui-text"
      data-testid="comment-text-context"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="ui-focus cursor-pointer rounded text-xs font-semibold text-ui-text-2">
        {t('spec.s.selectedText')}
        {!open && (
          <span
            data-preserve-case=""
            className="mt-1 line-clamp-2 text-sm font-normal text-ui-text [overflow-wrap:anywhere]"
          >
            {stripHtml(html)}
          </span>
        )}
      </summary>
      {open && (
        <div className="mt-2 max-h-[30dvh] overflow-auto overscroll-contain [overflow-wrap:anywhere]">
          <RichContent html={html} plain glossary={false} />
        </div>
      )}
    </details>
  )
}
