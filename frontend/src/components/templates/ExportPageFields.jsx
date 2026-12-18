import { useLang } from '../../context/LanguageContext.jsx'

const selectClass = 'ui-focus rounded border border-ui-field bg-ui-surface p-1 text-ui-text'
const SECTIONS = ['signatures', 'revisionHistory', 'toc', 'abbreviations', 'glossary', 'matrix']

// Yalnız yerleşik şablon. Bölümler sabit sırada üretilir ve boş seçim geçerlidir.
export default function ExportPageFields({ options, form, page, setPage, frozen }) {
  const { t } = useLang()
  const sections = page.sections ?? form.sections ?? []
  const change = (key, value) => {
    const next = { ...page, [key]: value }
    if (value == null || value === form[key]) delete next[key]
    setPage(next)
  }
  const toggle = (key) => {
    const next = sections.includes(key) ? sections.filter((s) => s !== key) : [...sections, key]
    const original = form.sections || []
    const unchanged = original.length === next.length && next.every((s) => original.includes(s))
    change('sections', unchanged ? null : next)
  }
  return (
    <div className="space-y-3 rounded-md border border-ui-line p-3 text-[13px]">
      <div className="flex flex-wrap gap-4">
        {['pageSize', 'orientation'].map((key) => (
          <label key={key} className="flex items-center gap-2">
            {t(`exportUx.${key}`)}
            <select
              className={selectClass}
              data-testid={`export-${key}`}
              value={page[key] || form[key]}
              onChange={(e) => change(key, e.target.value)}
            >
              {options[`${key}s`].map((value) => (
                <option key={value} value={value}>
                  {key === 'orientation' ? t(`tpl.report.${value}`) : value}
                </option>
              ))}
            </select>
          </label>
        ))}
        {options.marginMm && (
          <label className="flex items-center gap-2">
            {t('exportUx.margin')}
            <select
              className={selectClass}
              data-testid="export-marginMm"
              value={page.marginMm ?? form.marginMm ?? ''}
              onChange={(e) => change('marginMm', Number(e.target.value) || null)}
            >
              {form.marginMm == null && <option value="">{t('exportUx.marginDefault')}</option>}
              {Array.from({ length: 39 }, (_, i) => 12 + i)
                .filter((mm) => mm >= options.marginMm.min && mm <= options.marginMm.max)
                .map((mm) => (
                  <option key={mm} value={mm}>
                    {mm} mm
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
      {options.sections && (
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('exportUx.sections')}
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {SECTIONS.filter((key) => options.sections.includes(key)).map((key) => (
              <label key={key} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={frozen && ['glossary', 'abbreviations'].includes(key)}
                  checked={sections.includes(key)}
                  onChange={() => toggle(key)}
                  data-testid={`export-section-${key}`}
                />
                {t(`exportUx.section.${key}`)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  )
}
