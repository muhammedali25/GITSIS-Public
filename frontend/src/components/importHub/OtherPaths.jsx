import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import { IconChevron } from '../common/Icons.jsx'

/**
 * İçe Aktar sayfasındaki tek "Diğer yollar" bölümü. Her satır bir işi başlatır.
 * rows: [{ key, testId, buttonId, icon, title, desc, formats?, effect?, warn?, reason?, possible?, onSelect }]
 * `reason` doluysa satır kapalıdır ve nedeni altında yazar.
 */
export default function OtherPaths({ rows, open, onToggle, busy = false, summaryRef }) {
  const { t } = useLang()
  return (
    <details
      data-testid="import-other"
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
      className="group card overflow-hidden"
    >
      <summary
        ref={summaryRef}
        className="ui-focus flex cursor-pointer items-center gap-3 rounded-xl px-4 py-3 text-[13px] font-semibold leading-5 text-ui-text"
      >
        <IconChevron
          size={16}
          className="shrink-0 group-open:rotate-90 motion-safe:transition-transform"
        />
        {t('hub.other')}
      </summary>
      {/* Geniş ekranda iki eşit sütun; tek kalan son yol bütün satırı kaplar. */}
      <ul aria-label={t('hub.other')} className="grid lg:grid-cols-2">
        {rows.map(({ key, icon: Icon, ...row }) => (
          <li
            key={key}
            data-testid={row.testId}
            className="flex border-t border-ui-line lg:odd:border-r lg:last:odd:col-span-2 lg:last:odd:border-r-0"
          >
            <button
              type="button"
              data-testid={row.buttonId}
              disabled={busy || Boolean(row.reason)}
              onClick={row.onSelect}
              className="ui-focus flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-ui-surface-2 disabled:cursor-not-allowed"
            >
              <Icon size={16} className="mt-0.5 shrink-0 text-ui-text-2" />
              <span className="block min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[13px] font-semibold ${row.reason ? 'text-ui-text-3' : 'text-ui-text'}`}
                  >
                    {row.title}
                  </span>
                  {row.possible && <Badge tone="neutral">{t('nav2.imp.alt')}</Badge>}
                </span>
                <span className="block text-[13px] text-ui-text-2">{row.desc}</span>
                {row.formats && (
                  <span className="mt-1 block text-xs text-ui-text-3">
                    <span className="font-semibold">{t('nav2.imp.formats')}:</span> {row.formats}
                  </span>
                )}
                {row.effect && (
                  <span className="block text-xs text-ui-text-3">
                    <span className="font-semibold">{t('nav2.imp.effect')}:</span> {row.effect}
                  </span>
                )}
                {row.warn && (
                  <span className="mt-1 block text-xs font-semibold text-ui-warn">{row.warn}</span>
                )}
                {row.reason && (
                  <span className="mt-1 block text-xs font-semibold text-ui-text-2">
                    {row.reason}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}
