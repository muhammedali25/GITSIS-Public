import { useLang } from '../../context/LanguageContext.jsx'
import { contentIcons } from '../spec/documentPurposeIcons.js'

export default function ImportKind({ value, onChange, canImportOffice }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  return (
    <fieldset className="mb-4">
      <legend className="mb-2 text-[13px] font-semibold text-ui-text">
        {en ? 'New Document Type' : 'Yeni Doküman Türü'}
      </legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {['requirement', 'test', 'structured', 'text'].map((kind) => {
          const Icon = contentIcons[kind]
          const beta = kind === 'test' || kind === 'structured'
          const disabled = beta || (kind === 'text' && !canImportOffice)
          const selected = kind === value
          return (
            <label
              key={kind}
              className={`flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] font-semibold focus-within:ring-2 focus-within:ring-ui-accent ${disabled ? 'cursor-not-allowed border-ui-line text-ui-text-3' : selected ? 'cursor-pointer border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg' : 'cursor-pointer border-ui-field bg-ui-surface text-ui-text hover:bg-ui-surface-2'}`}
            >
              <Icon size={16} />
              <span className="flex-1">
                {kind === 'text' && !en ? 'Serbest Doküman' : t(`spec.new.content.${kind}`)}
              </span>
              {kind === 'text' && (
                <span className="text-xs font-normal text-ui-text-2">Word · Excel</span>
              )}
              {beta && (
                <span className="rounded-md bg-ui-surface-2 px-1.5 py-0.5 text-[11px] text-ui-text-2">
                  Beta
                </span>
              )}
              <input
                type="radio"
                name="import-kind"
                value={kind}
                data-testid={`import-kind-${kind}`}
                disabled={disabled}
                checked={selected}
                onChange={() => onChange(kind)}
              />
            </label>
          )
        })}
      </div>
      {!canImportOffice && (
        <p className="mt-1 text-xs text-ui-text-2">
          {en
            ? 'You need document import and creation permissions to import Word or Excel files.'
            : 'Word veya Excel dosyası için doküman oluşturma ve içe aktarma yetkileri gerekir.'}
        </p>
      )}
    </fieldset>
  )
}
