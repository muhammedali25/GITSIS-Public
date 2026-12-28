import { useLang } from '../../../context/LanguageContext.jsx'

// A source-level warning does not mean any particular item fell back to plain text.
const messages = new Map([
  ['DOCX_FORMAT_PARTIAL', 'format'],
  ['DOCX_NUMBERING_PARTIAL', 'format'],
  ['DOCX_LINK_FLATTENED', 'link'],
  ['DOCX_IMAGE_LAYOUT', 'layout'],
  ['DOCX_IMAGE_CROPPED', 'cropped'],
  ['DOCX_IMAGE_EXTERNAL', 'external'],
  ['DOCX_IMAGE_UNAVAILABLE', 'picture'],
  ['DOCX_IMAGE_UNSUPPORTED', 'picture'],
  ['DOCX_DRAWING_UNSUPPORTED', 'drawing'],
  ['DOCX_IMAGE_LIMIT', 'size'],
  ['DOCX_RICH_LIMIT', 'size'],
  ['DOCX_TABLE_MERGE', 'merged'],
  ['DOCX_TABLE_UNMAPPED', 'unmapped'],
  ['DOCX_CONTENT_UNSUPPORTED', 'content'],
  ['DOCX_HIDDEN_CONTENT', 'hiddenWord'],
  ['DOCX_REVIEW_MARKUP', 'markup'],
])

export default function RichIngestionNotice({ summary, revision = false }) {
  const { t } = useLang()
  const rich = summary?.rich
  if (!rich) return null
  const hasRich = rich.tables > 0 || rich.images > 0
  const warnings = new Set()
  for (const code of rich.warnings || []) {
    if (code === 'DOCX_RICH_UNANCHORED_IMAGE') warnings.add('chain.ing.rich.unanchored')
    else if (code !== 'DOCX_RICH_PARTIAL' || !rich.partial)
      warnings.add('transfer.' + (messages.get(code) || 'verify'))
  }
  const hasWarnings = rich.partial > 0 || rich.invalidated > 0 || warnings.size > 0
  if (!hasRich && !hasWarnings) return null
  return (
    <div
      className="space-y-1 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-xs text-ui-text-2"
      role="status"
    >
      {hasRich && <p>{t('chain.ing.rich.ready', { tables: rich.tables, images: rich.images })}</p>}
      {rich.images > 0 && <p>{t('chain.ing.rich.publish')}</p>}
      {rich.partial > 0 && (
        <p>
          {t('transfer.partial')} · {rich.partial}. {t('transfer.partialWord')}
        </p>
      )}
      {rich.invalidated > 0 && (
        <p>
          {t('transfer.changed')} · {rich.invalidated}
        </p>
      )}
      {[...warnings].map((key) => (
        <p key={key}>{t(key)}</p>
      ))}
      {revision && hasRich && <p>{t('chain.ing.rich.revision')}</p>}
    </div>
  )
}
