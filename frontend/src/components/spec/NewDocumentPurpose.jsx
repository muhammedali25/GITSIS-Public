import { useLang } from '../../context/LanguageContext.jsx'
import { TDK_BY_CONTENT } from '../../services/wordCoverService.js'
import { Field, Input, Select } from '../ui/index.js'

const labels = {
  tr: {
    purpose: 'Dokümanın amacı',
    optional: ' (isteğe bağlı)',
    other: 'Genel doküman şablonu',
    help: 'Bir amaç seçerseniz GİTSİS bölüm başlıklarını ve Word çıktı biçimini otomatik ayarlar.',
    automatic: 'Başlıklar ve Word şablonu otomatik gelir.',
    importHelp: 'Word şablonu seçerek kaynak başlıklarını bölümlerle eşleyebilirsiniz.',
    importLanguage: 'Dil seçimi Word şablonuna uygulanır. Kaynak metni korunur.',
    language: 'Doküman dili',
    periodStart: 'Dönem başlangıcı',
    periodEnd: 'Dönem bitişi',
    missing: 'Rapor döneminin başlangıç ve bitiş tarihlerini girin.',
    invalid: 'Geçerli tarihler girin. Bitiş tarihi başlangıçtan önce olamaz.',
  },
  en: {
    purpose: 'Document purpose',
    optional: ' (optional)',
    other: 'General document template',
    help: 'Choose a purpose to set up section headings and the Word output format automatically.',
    automatic: 'Headings and the Word template are set automatically.',
    importHelp: 'Select a Word template to match source headings to sections.',
    importLanguage: 'The language applies to the Word template. Source text is preserved.',
    language: 'Document language',
    periodStart: 'Period start',
    periodEnd: 'Period end',
    missing: 'Enter the start and end dates of the reporting period.',
    invalid: 'Enter valid dates. The end date cannot be earlier than the start date.',
  },
}

export function periodMessage(lang, period) {
  return period.periodStart && period.periodEnd ? labels[lang].invalid : labels[lang].missing
}

function purposeTitle(t, key) {
  const title = t(`tpl.source.${key}`)
  return title.replace(/^(TDK \w+) · (.+)$/, '$2 · $1')
}

export default function NewDocumentPurpose({
  content,
  value,
  onChange,
  startRef,
  endRef,
  disabled,
  allowedKeys,
  allowGeneral = true,
  importing = false,
}) {
  const { t, lang } = useLang()
  const copy = labels[lang]
  const { language, period } = value
  const options = TDK_BY_CONTENT[content]?.filter(
    (option) => allowedKeys == null || allowedKeys.includes(option),
  )
  if (!options) return null
  const key = options.includes(value.key) ? value.key : ''

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <Field
        label={copy.purpose + (allowGeneral ? copy.optional : '')}
        help={!key && (importing ? copy.importHelp : copy.help)}
      >
        <Select
          data-testid="new-doc-purpose"
          title={key ? purposeTitle(t, key) : undefined}
          value={key}
          required={!allowGeneral}
          onChange={(e) => onChange({ ...value, key: e.target.value })}
        >
          {allowGeneral ? (
            <option value="">{copy.other}</option>
          ) : !key ? (
            <option disabled value="">
              {t('spec.s.chooseAPurpose')}
            </option>
          ) : null}
          {options.map((option) => (
            <option key={option} value={option}>
              {purposeTitle(t, option)}
            </option>
          ))}
        </Select>
      </Field>
      {key && (
        <div className="grid items-end gap-2 min-[440px]:grid-cols-[9rem_1fr]">
          <Field label={copy.language}>
            <Select
              data-testid="new-doc-purpose-language"
              value={language}
              onChange={(e) => onChange({ ...value, language: e.target.value })}
            >
              <option value="tr" lang="tr">
                Türkçe
              </option>
              <option value="en" lang="en">
                English
              </option>
            </Select>
          </Field>
          <p className="text-xs leading-snug text-ui-text-2" aria-live="polite">
            <strong className="block text-ui-text">
              {t(`tpl.source.${key}.hint`).replace(/ · Word$/, '')}
            </strong>
            {importing ? copy.importLanguage : copy.automatic}
          </p>
        </div>
      )}
      {key === 'tdk38' && (
        <div className="grid gap-3 min-[440px]:grid-cols-2">
          {['periodStart', 'periodEnd'].map((field) => {
            const start = field === 'periodStart'
            return (
              <Field key={field} label={copy[field]} className="min-w-0">
                <Input
                  ref={start ? startRef : endRef}
                  data-testid={start ? 'new-doc-period-start' : 'new-doc-period-end'}
                  type="date"
                  required
                  min={start ? '1000-01-01' : period.periodStart || '1000-01-01'}
                  max={start && period.periodEnd ? period.periodEnd : '9999-12-31'}
                  value={period[field]}
                  onChange={(e) =>
                    onChange({ ...value, period: { ...period, [field]: e.target.value } })
                  }
                />
              </Field>
            )
          })}
        </div>
      )}
    </fieldset>
  )
}
