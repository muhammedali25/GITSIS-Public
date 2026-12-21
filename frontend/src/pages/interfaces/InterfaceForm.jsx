import { useLang } from '../../context/LanguageContext.jsx'
import MultiSelect from '../../components/common/MultiSelect.jsx'
import { Field, IconButton, Input, Select } from '../../components/ui/index.js'
import { KINDS, LIMITS, linkedOptions, TECHNICAL } from './interfaceModel.js'

export default function InterfaceForm({ id, draft, setDraft, options, busy, onSubmit }) {
  const { t } = useLang()
  const update = (field, value) => setDraft((previous) => ({ ...previous, [field]: value }))
  const control = (field) => ({
    name: field,
    value: draft[field] ?? '',
    onChange: (event) => update(field, event.target.value),
  })
  const required = (key) => t('ifm.' + key) + ' *'
  const endpoint = (field, other) => (
    <Field label={required(field)} className="min-w-0">
      <Select {...control(field)} required>
        <option value="">{t('ifm.choose')}</option>
        {Array.from(options.components, ([value, label]) => (
          <option key={value} value={value} disabled={value === draft[other]}>
            {label}
          </option>
        ))}
      </Select>
    </Field>
  )

  return (
    <form
      id={id}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={required('code')}>
            <Input {...control('code')} required maxLength={LIMITS.code} className="font-mono" />
          </Field>
          <Field label={required('name')}>
            <Input {...control('name')} required maxLength={LIMITS.name} data-modal-initial-focus />
          </Field>
          <div className="col-span-full grid items-end gap-2 sm:grid-cols-[1fr_auto_1fr]">
            {endpoint('sourceId', 'targetId')}
            <IconButton
              label={t('ifm.swap')}
              variant="secondary"
              className="justify-self-center"
              disabled={!draft.sourceId && !draft.targetId}
              onClick={() =>
                setDraft((value) => ({
                  ...value,
                  sourceId: value.targetId,
                  targetId: value.sourceId,
                }))
              }
            >
              <span className="text-lg rotate-90 sm:rotate-0" aria-hidden="true">
                ⇄
              </span>
            </IconButton>
            {endpoint('targetId', 'sourceId')}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 border-t border-ui-line pt-3 sm:grid-cols-3">
          <Field label={required('kind')}>
            <Select {...control('kind')} required>
              {KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t('ifm.' + kind)}
                </option>
              ))}
            </Select>
          </Field>
          {TECHNICAL.map((field) => (
            <Field key={field} label={t('ifm.' + field)}>
              {field === 'periodMs' ? (
                <Input {...control(field)} type="number" min="0" max="2147483647" step="any" />
              ) : (
                <Input {...control(field)} maxLength={LIMITS[field]} />
              )}
            </Field>
          ))}
        </div>
        <Field label={t('ifm.description')}>
          <textarea
            {...control('description')}
            rows={2}
            maxLength={LIMITS.description}
            className="ui-focus block w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
          />
        </Field>
        <div className="space-y-2 border-t border-ui-line pt-3">
          <p className="text-xs text-ui-text-2">{t('ifm.exportHelp')}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {options.groups.map((group) => (
              <div
                key={group.field}
                className="min-w-0 space-y-1 break-words [overflow-wrap:anywhere]"
              >
                <p className="text-xs font-semibold text-ui-text-2">{t('ifm.' + group.key)}</p>
                <MultiSelect
                  label={t('ifm.' + group.key)}
                  value={linkedOptions(draft, group)}
                  options={group.options}
                  emptyLabel={t('ifm.select')}
                  onChange={(ids) => update(group.field, ids)}
                />
              </div>
            ))}
          </div>
        </div>
      </fieldset>
    </form>
  )
}
