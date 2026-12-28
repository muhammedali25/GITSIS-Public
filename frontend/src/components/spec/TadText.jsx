import { useMemo } from 'react'
import RichTextEditor from '../common/RichTextEditor.jsx'
import RichContent from '../rich/RichContent.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { isTadRich, tadHtml, tadStored } from './tadText.js'

export function TadText({ value }) {
  if (!isTadRich(value)) return <span className="whitespace-pre-wrap">{value}</span>
  return <RichContent html={tadHtml(value)} plain glossary={false} />
}

export function TadTextEditor({
  id,
  testId,
  label,
  value,
  onChange,
  limit,
  itemClearance,
  onUploadDelta,
  readOnly,
}) {
  const { t } = useLang()
  const html = useMemo(() => tadHtml(value), [value])
  return (
    <div className="min-w-0 text-sm font-normal text-ui-text">
      <RichTextEditor
        inputId={id}
        testId={testId}
        ariaLabel={label}
        value={html}
        readOnly={readOnly}
        onChange={(next) => onChange(tadStored(next))}
        onUploadDelta={onUploadDelta}
        itemClearance={itemClearance}
        minHeight={64}
        selectionTools
      />
      {value?.length > limit && (
        <p role="alert" className="mt-1 text-xs text-ui-err">
          {t('spec.s.fieldLimitedToCharactersIncludingFormatting', { limit })}
        </p>
      )}
    </div>
  )
}
