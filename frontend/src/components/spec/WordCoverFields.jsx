import { useLang } from '../../context/LanguageContext.jsx'
import { defaultGroup } from '../../services/wordCoverService.js'
import { Field, Input, Select } from '../ui/index.js'

export function BoundCoverFields({ format, language }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  return (
    <>
      <Field label={en ? 'Document language' : 'Doküman dili'}>
        <output className="block font-medium text-ui-text">
          {language === 'en' ? 'English' : 'Türkçe'}
        </output>
      </Field>
      <Field label={en ? 'Configuration output template' : 'Konfigürasyon çıktı şablonu'}>
        <output className="block font-medium text-ui-text">{t(`tpl.source.${format}`)}</output>
      </Field>
      <p className="text-xs text-ui-text-3 sm:col-span-2">
        {en
          ? 'The purpose and language chosen at creation determine the headings and Word template.'
          : 'Belge oluşturulurken seçilen amaç ve dil, başlıkları ve Word şablonunu belirler.'}
      </p>
    </>
  )
}

export function NumberingFields({ view, kind, value, onChange, invalidCode }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const { mode, level, componentCode, group } = value
  const groups = view.numberingGroups?.[level] || []
  const project = view.projectCode?.trim().replace(/^EH-/i, '')
  const example = ['EH', project, componentCode, group, '001'].filter(Boolean).join('-')
  const changeLevel = (next) => {
    const choices = view.numberingGroups?.[next] || []
    onChange({
      ...value,
      level: next,
      componentCode: '',
      group:
        kind === 'test' || choices.some((g) => g.code === group) ? group : defaultGroup(choices),
    })
  }
  const changeMode = (next) => {
    if (next === 'tdk28') return onChange({ ...value, mode: next })
    onChange({
      mode: 'existing',
      level: 'system',
      componentCode: '',
      group: kind === 'test' ? '' : defaultGroup(view.numberingGroups?.system),
    })
  }
  return (
    <div className="grid gap-3 border-t border-ui-line pt-3 sm:col-span-2 sm:grid-cols-2">
      <Field
        label={en ? 'Numbering for new items' : 'Yeni maddelerin numaralandırması'}
        help={en ? 'Existing IDs stay unchanged.' : 'Mevcut madde numaraları korunur.'}
      >
        <Select value={mode} onChange={(e) => changeMode(e.target.value)}>
          <option value="existing">{en ? 'Current numbering' : 'Mevcut numaralandırma'}</option>
          <option value="tdk28">TDK 28</option>
        </Select>
      </Field>
      {mode === 'tdk28' && (
        <>
          <Field label={en ? 'Level' : 'Seviye'}>
            <Select value={level} onChange={(e) => changeLevel(e.target.value)}>
              <option value="system">{en ? 'System' : 'Sistem'}</option>
              <option value="component">
                {en ? 'Configuration item (CI)' : 'Konfigürasyon elemanı (KE)'}
              </option>
            </Select>
          </Field>
          {level === 'component' && (
            <Field
              label={en ? 'CI code' : 'KE kodu'}
              error={
                invalidCode &&
                (en
                  ? 'Enter 1–16 characters using A–Z and 0–9.'
                  : 'A–Z ve 0–9 kullanarak 1–16 karakter girin.')
              }
            >
              <Input
                required
                pattern="[A-Z0-9]{1,16}"
                maxLength={16}
                value={componentCode}
                onChange={(e) =>
                  onChange({ ...value, componentCode: e.target.value.toUpperCase() })
                }
              />
            </Field>
          )}
          {kind === 'requirement' && groups.length > 0 && (
            <Field
              className="sm:col-span-2"
              label={en ? 'Default requirement group' : 'Varsayılan gereksinim grubu'}
            >
              <Select value={group} onChange={(e) => onChange({ ...value, group: e.target.value })}>
                {!groups.some((g) => g.code === group) && <option value={group}>{group}</option>}
                {groups.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.code} · {g[lang]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <p className="break-words text-xs sm:col-span-2">
            {en ? 'Project code' : 'Proje kodu'} · {view.projectCode || '—'}
            {project && !invalidCode && (
              <>
                {' '}
                · {en ? 'Example' : 'Örnek'} <strong>{example}</strong>
              </>
            )}
          </p>
        </>
      )}
    </div>
  )
}

export function TemplateFields({ fields, details, onChange, invalidPeriod, format }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const dates = fields.filter((f) => f.type === 'date')
  const textFields = fields.filter((f) => f.type !== 'date')
  const period = format === 'tdk38'
  const inputProps = ({ key, max, type }) => ({
    value: details[key] || '',
    onChange: (e) => onChange({ ...details, [key]: e.target.value }),
    maxLength: max,
    placeholder: type === 'date' ? undefined : en ? 'Optional' : 'İsteğe bağlı',
  })
  return (
    <>
      {dates.map((f) => (
        <Field key={f.key} label={f[lang] || f.tr || f.en}>
          <Input
            {...inputProps(f)}
            type="date"
            required={period}
            min={f.key === 'periodEnd' ? details.periodStart : undefined}
            max={f.key === 'periodStart' ? details.periodEnd : undefined}
          />
        </Field>
      ))}
      {invalidPeriod && (
        <p role="alert" className="text-xs text-ui-err sm:col-span-2">
          {en
            ? 'TDK 38 requires two valid dates. The end date must be on or after the start date.'
            : 'TDK 38 için iki geçerli tarih gerekir. Bitiş tarihi başlangıçtan önce olamaz.'}
        </p>
      )}
      {textFields.length > 0 && (
        <details className="rounded-lg border border-ui-line p-3 sm:col-span-2">
          <summary className="ui-focus cursor-pointer font-semibold">
            {t(`tpl.source.${format}`)} · {en ? 'Optional fields' : 'İsteğe bağlı alanlar'}
          </summary>
          <div className="mt-3 grid gap-3">
            {textFields.map((f) => (
              <Field
                key={f.key}
                label={f[lang] || f.tr || f.en}
                help={f.max && `${details[f.key]?.length || 0} / ${f.max}`}
              >
                {f.max <= 200 ? (
                  <Input {...inputProps(f)} />
                ) : (
                  <textarea
                    {...inputProps(f)}
                    rows={3}
                    className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
                  />
                )}
              </Field>
            ))}
          </div>
        </details>
      )}
    </>
  )
}
