import { useLang } from '../../context/LanguageContext.jsx'
import { defaultGroup } from '../../services/wordCoverService.js'
import { Field, Input, Select } from '../ui/index.js'
import { translate } from '../../i18n/translate.js'

export function BoundCoverFields({ format, language }) {
  const { t } = useLang()
  return (
    <>
      <Field label={t('spec.s.documentLanguage')}>
        <output className="block font-medium text-ui-text">
          {translate('spec.s.english', undefined, language)}
        </output>
      </Field>
      <Field label={t('spec.s.configurationOutputTemplate')}>
        <output className="block font-medium text-ui-text">{t(`tpl.source.${format}`)}</output>
      </Field>
      <p className="text-xs text-ui-text-3 sm:col-span-2">
        {t('spec.s.thePurposeAndLanguageChosenAt')}
      </p>
    </>
  )
}

export function NumberingFields({ view, kind, value, onChange, invalidCode }) {
  const { t, lang } = useLang()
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
      <Field label={t('spec.s.numberingForNewItems')} help={t('spec.s.existingIdsStayUnchanged')}>
        <Select value={mode} onChange={(e) => changeMode(e.target.value)}>
          <option value="existing">{t('spec.s.currentNumbering')}</option>
          <option value="tdk28">TDK 28</option>
        </Select>
      </Field>
      {mode === 'tdk28' && (
        <>
          <Field label={t('spec.s.level')}>
            <Select value={level} onChange={(e) => changeLevel(e.target.value)}>
              <option value="system">{t('spec.s.system')}</option>
              <option value="component">{t('spec.s.configurationItemCi')}</option>
            </Select>
          </Field>
          {level === 'component' && (
            <Field
              label={t('spec.s.ciCode')}
              error={invalidCode && t('spec.s.enter116CharactersUsingA')}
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
            <Field className="sm:col-span-2" label={t('spec.s.defaultRequirementGroup')}>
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
            {t('spec.s.projectCode')} · {view.projectCode || '—'}
            {project && !invalidCode && (
              <>
                {' '}
                · {t('spec.s.example')} <strong>{example}</strong>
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
  const dates = fields.filter((f) => f.type === 'date')
  const textFields = fields.filter((f) => f.type !== 'date')
  const period = format === 'tdk38'
  const inputProps = ({ key, max, type }) => ({
    value: details[key] || '',
    onChange: (e) => onChange({ ...details, [key]: e.target.value }),
    maxLength: max,
    placeholder: type === 'date' ? undefined : t('spec.s.optional'),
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
          {t('spec.s.tdk38RequiresTwoValidDates')}
        </p>
      )}
      {textFields.length > 0 && (
        <details className="rounded-lg border border-ui-line p-3 sm:col-span-2">
          <summary className="ui-focus cursor-pointer font-semibold">
            {t(`tpl.source.${format}`)} · {t('spec.s.optionalFields')}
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
