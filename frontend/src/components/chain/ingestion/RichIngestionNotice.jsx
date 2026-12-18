import { useLang } from '../../../context/LanguageContext.jsx'

export default function RichIngestionNotice({ summary, revision = false }) {
  const { t } = useLang()
  const rich = summary?.rich
  if (!rich) return null
  const hasRich = rich.tables > 0 || rich.images > 0
  const hasWarnings = rich.partial > 0 || rich.invalidated > 0 || rich.warnings?.length > 0
  if (!hasRich && !hasWarnings) return null
  return (
    <div
      className="space-y-1 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-xs text-ui-text-2"
      role="status"
    >
      {hasRich && <p>{t('chain.ing.rich.ready', { tables: rich.tables, images: rich.images })}</p>}
      {rich.images > 0 && <p>{t('chain.ing.rich.publish')}</p>}
      {hasWarnings && <p>{t('chain.ing.rich.partial')}</p>}
      {rich.warnings?.includes('DOCX_RICH_UNANCHORED_IMAGE') && (
        <p>{t('chain.ing.rich.unanchored')}</p>
      )}
      {revision && hasRich && <p>{t('chain.ing.rich.revision')}</p>}
    </div>
  )
}
