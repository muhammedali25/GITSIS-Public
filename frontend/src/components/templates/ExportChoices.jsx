import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { componentKeyOf } from '../../utils/permissions.js'
import { getModel } from '../../utils/dataModelStore.js'
import { EXPORT_FORMATS, EXPORT_INCLUDES } from '../../utils/documentView.js'

// Sunucudaki exportDocumentHandler en az bir okunabilir gereksinim tipi arar.
// Bağlam yoksa karar yine sunucuda. Bu denetim bir yetki vermez.
export function useExportAccess() {
  const { currentUser, can } = useSafeAuth()
  if (!currentUser) return { denied: false, testsDenied: false }
  const model = getModel()
  const readable = (kind, type) => can('read', componentKeyOf(kind, type))
  return {
    denied: !model.reqTypes({ active: false }).some((type) => readable('requirement', type)),
    testsDenied: !model.testTypes({ active: false }).some((type) => readable('test', type)),
  }
}

export function ExportSummary({ scope, denied, testsDenied, children }) {
  const { t } = useLang()
  return (
    <div
      className="space-y-1 break-words rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2 text-xs text-ui-text-2"
      data-testid="export-summary"
    >
      <p className="font-semibold text-ui-text">{t('docView.export.scope', { scope })}</p>
      {children}
      <p>{t('exportUx.marking')}</p>
      {denied ? (
        <p className="font-semibold text-ui-err" role="alert">
          {t('exportUx.denied')}
        </p>
      ) : testsDenied ? (
        <p className="font-semibold text-ui-warn">{t('exportUx.testsDenied')}</p>
      ) : null}
    </div>
  )
}

export function ExportFormats({ prefix, format, setFormat }) {
  const { t } = useLang()
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-semibold text-ui-text-2">
        {t('docView.export.format')}
      </legend>
      {EXPORT_FORMATS.map((f) => (
        <label key={f} className="flex items-center gap-2 py-0.5 text-[13px]">
          <input
            type="radio"
            name={`${prefix}-format`}
            value={f}
            checked={format === f}
            onChange={() => setFormat(f)}
            data-testid={`${prefix}-format-${f}`}
          />
          {t(`docView.export.${f}`)}
        </label>
      ))}
      {format === 'html' && <p className="mt-1 text-xs text-ui-text-2">{t('exportUx.pdf')}</p>}
    </fieldset>
  )
}

export function PlainOptions({ prefix, include, setInclude, language, setLanguage, testsDenied }) {
  const { t } = useLang()
  const toggle = (key) =>
    setInclude((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
  return (
    <div className="grid gap-3 text-[13px] sm:grid-cols-2">
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-ui-text-2">
          {t('docView.export.include')}
        </legend>
        {EXPORT_INCLUDES.map((k) => (
          <label key={k} className="flex items-center gap-2 py-0.5">
            <input
              type="checkbox"
              checked={include.includes(k) && !(k === 'tests' && testsDenied)}
              disabled={k === 'tests' && testsDenied}
              onChange={() => toggle(k)}
              data-testid={`${prefix}-include-${k}`}
            />
            {t(`docView.export.include.${k}`)}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-ui-text-2">{t('tpl.prof.lang')}</legend>
        {['tr', 'en'].map((l) => (
          <label key={l} className="flex items-center gap-2 py-0.5">
            <input
              type="radio"
              name={`${prefix}-language`}
              checked={language === l}
              onChange={() => setLanguage(l)}
            />
            {l === 'tr' ? 'Türkçe' : 'English'}
          </label>
        ))}
      </fieldset>
    </div>
  )
}
