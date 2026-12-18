import { useId, useState } from 'react'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { OVERVIEW_CONTROLS_STRINGS } from '../../i18n/overviewControlsKeys.js'
import { formatDateTime } from '../../utils/format.js'
import {
  isOverviewComparisonDay,
  isOverviewTarget,
  MAX_OVERVIEW_VIEW_NAME,
  OVERVIEW_DENSITIES,
  overviewViewName,
  overviewViewNameKey,
  validateOverviewRange,
} from './overviewPreferences.js'
import { useOverviewPresentation } from './useOverviewPresentation.js'

const NO_VIEWS = []
const TARGET_KEYS = ['coverage', 'verified']
const controlClass = 'input min-h-10 min-w-0'
const labelClass = 'grid min-w-0 gap-1 text-sm text-ui-text-2'
const buttonClass = 'btn-secondary min-h-10'
const errorClass = 'basis-full text-sm text-ui-err'

function OverviewSelect({ message, field, options, value, onChange }) {
  return (
    <label className={labelClass}>
      {message(field)}
      <select
        className={controlClass}
        value={value}
        onChange={(event) => onChange({ [field]: event.target.value })}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {message(option)}
          </option>
        ))}
      </select>
    </label>
  )
}

export function OverviewControls({
  prefs,
  onChange,
  views = NO_VIEWS,
  onSaveView,
  onLoadView,
  onDeleteView,
  onReset,
  onRefresh,
  refreshing,
  asOf,
  onExport,
  exporting,
}) {
  const language = useLangOptional()
  const message = (name) => {
    const key = `overview.controls.${name}`
    const translated = language?.t(key)
    return translated && translated !== key
      ? translated
      : OVERVIEW_CONTROLS_STRINGS[language?.lang || 'tr'][key]
  }
  const [dateDraft, setDateDraft] = useState(null)
  const [targetDraft, setTargetDraft] = useState(null)
  const [viewDraft, setViewDraft] = useState(null)
  const dateErrorId = useId()
  const targetErrorId = useId()
  const nameErrorId = useId()
  const presentationToggle = useOverviewPresentation(prefs.presentation, onChange)

  const sourceDates = `${prefs.from}/${prefs.to}/${prefs.comparisonDay}`
  const dates =
    dateDraft?.views === views && dateDraft.sourceDates === sourceDates ? dateDraft : prefs
  const view = viewDraft?.views === views ? viewDraft : { name: '', selectedId: '', error: '' }
  const selectedId = views.some(({ id }) => id === view.selectedId) ? view.selectedId : ''
  const dateError = dates === dateDraft ? dateDraft.error : ''
  const sourceTargets = `${prefs.targets?.coverage ?? ''}/${prefs.targets?.verified ?? ''}`
  const goals =
    targetDraft?.views === views && targetDraft.sourceTargets === sourceTargets
      ? targetDraft
      : { input: {}, errors: [] }

  const editDate = (key, value) => {
    const { from, to, comparisonDay } = dates
    const next = { from, to, comparisonDay, [key]: value }
    if (
      key !== 'comparisonDay' &&
      !isOverviewComparisonDay(next.comparisonDay, next.from, next.to)
    ) {
      next.comparisonDay = ''
    }
    setDateDraft({ ...next, views, sourceDates, error: '' })
  }

  const applyDates = (event) => {
    event.preventDefault()
    const { from, to, comparisonDay } = dates
    const rangeError = validateOverviewRange(from, to)
    const error =
      rangeError || (isOverviewComparisonDay(comparisonDay, from, to) ? '' : 'invalidComparison')
    if (error) {
      setDateDraft({ from, to, comparisonDay, views, sourceDates, error })
      return
    }
    onChange({ from, to, comparisonDay })
    setDateDraft(null)
  }

  const saveView = (event) => {
    event.preventDefault()
    const name = overviewViewName(view.name)
    const duplicate = views.some(
      (item) => overviewViewNameKey(item.name) === overviewViewNameKey(name),
    )
    if (!name || duplicate) {
      setViewDraft({ ...view, views, error: duplicate ? 'duplicateName' : 'invalidName' })
      return
    }
    onSaveView(name)
    setViewDraft(null)
  }

  const editTarget = (key, input) => {
    const { value: text, valueAsNumber, validity } = input
    const value = validity.badInput ? NaN : text === '' ? null : valueAsNumber
    setTargetDraft({
      views,
      sourceTargets,
      input: { ...goals.input, [key]: { text, value } },
      errors: [],
    })
  }

  const applyTargets = (event) => {
    event.preventDefault()
    const valueFor = (key) =>
      key in goals.input ? goals.input[key].value : (prefs.targets?.[key] ?? null)
    const targets = { coverage: valueFor('coverage'), verified: valueFor('verified') }
    const errors = TARGET_KEYS.filter((key) => !isOverviewTarget(targets[key]))
    if (errors.length) {
      setTargetDraft({ ...goals, views, sourceTargets, errors })
      return
    }
    onChange({ targets })
    setTargetDraft(null)
  }

  const reset = () => {
    setDateDraft(null)
    setTargetDraft(null)
    setViewDraft(null)
    onReset()
  }

  return (
    <section
      aria-label={message('label')}
      className="grid gap-3 rounded-xl border border-ui-line bg-ui-surface p-3"
    >
      <div className="grid items-end gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <OverviewSelect
          message={message}
          field="scope"
          options={['project', 'mine']}
          value={prefs.scope}
          onChange={onChange}
        />
        <OverviewSelect
          message={message}
          field="density"
          options={OVERVIEW_DENSITIES}
          value={prefs.density}
          onChange={onChange}
        />
        <OverviewSelect
          message={message}
          field="motion"
          options={['system', 'reduced']}
          value={prefs.motion}
          onChange={onChange}
        />
        <label className="ui-check-hit flex min-h-10 cursor-pointer items-center gap-2 text-sm text-ui-text-2">
          <input
            ref={presentationToggle}
            type="checkbox"
            checked={prefs.presentation}
            onChange={(event) => onChange({ presentation: event.target.checked })}
          />
          {message('presentation')}
        </label>
      </div>

      <form onSubmit={applyDates} noValidate>
        <fieldset className="grid min-w-0 items-end gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
          <legend className="mb-1 text-sm font-medium text-ui-text">{message('dateRange')}</legend>
          {['from', 'to', 'comparisonDay'].map((key) => {
            const invalid =
              !!dateError &&
              (key === 'comparisonDay'
                ? dateError === 'invalidComparison'
                : dateError !== 'invalidComparison')
            return (
              <label key={key} className={labelClass}>
                {message(key)}
                <input
                  className={controlClass}
                  type="date"
                  value={dates[key]}
                  min={key === 'comparisonDay' ? dates.from : undefined}
                  max={key === 'comparisonDay' ? dates.to : undefined}
                  required={key !== 'comparisonDay'}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? dateErrorId : undefined}
                  onChange={(event) => editDate(key, event.target.value)}
                />
              </label>
            )
          })}
          <button type="submit" className={buttonClass}>
            {message('applyDates')}
          </button>
          {dateError && (
            <p id={dateErrorId} role="alert" className={`${errorClass} col-span-full`}>
              {message(dateError)}
            </p>
          )}
        </fieldset>
      </form>

      <form onSubmit={applyTargets} noValidate>
        <fieldset className="grid min-w-0 items-end gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))_auto]">
          <legend className="mb-1 text-sm font-medium text-ui-text">{message('targets')}</legend>
          {TARGET_KEYS.map((key) => {
            const invalid = goals.errors.includes(key)
            return (
              <label key={key} className={labelClass}>
                {message(`${key}Target`)}
                <input
                  className={controlClass}
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={goals.input[key]?.text ?? prefs.targets?.[key] ?? ''}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? targetErrorId : undefined}
                  onChange={(event) => editTarget(key, event.currentTarget)}
                />
              </label>
            )
          })}
          <button type="submit" className={buttonClass}>
            {message('applyTargets')}
          </button>
          {goals.errors.length > 0 && (
            <p id={targetErrorId} role="alert" className={`${errorClass} col-span-full`}>
              {message('invalidTarget')}
            </p>
          )}
        </fieldset>
      </form>

      <div className="grid items-end gap-2 sm:grid-cols-2">
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <label className={`${labelClass} grow`}>
            {message('views')}
            <select
              className={controlClass}
              value={selectedId}
              onChange={(event) => setViewDraft({ ...view, views, selectedId: event.target.value })}
            >
              <option value="">{message('pickView')}</option>
              {views.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={buttonClass}
            disabled={!selectedId || !onLoadView}
            onClick={() => {
              onLoadView(selectedId)
              setDateDraft(null)
              setTargetDraft(null)
            }}
          >
            {message('load')}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!selectedId || !onDeleteView}
            onClick={() => onDeleteView(selectedId)}
          >
            {message('delete')}
          </button>
        </div>
        <form className="flex min-w-0 flex-wrap items-end gap-2" onSubmit={saveView}>
          <label className={`${labelClass} grow`}>
            {message('viewName')}
            <input
              className={controlClass}
              maxLength={MAX_OVERVIEW_VIEW_NAME}
              value={view.name}
              aria-invalid={!!view.error || undefined}
              aria-describedby={view.error ? nameErrorId : undefined}
              onChange={(event) =>
                setViewDraft({ ...view, views, name: event.target.value, error: '' })
              }
            />
          </label>
          <button type="submit" className={buttonClass} disabled={!onSaveView}>
            {message('save')}
          </button>
          {view.error && (
            <p id={nameErrorId} role="alert" className={errorClass}>
              {message(view.error)}
            </p>
          )}
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-ui-line pt-2">
        <button
          type="button"
          className={buttonClass}
          disabled={!onRefresh || refreshing}
          onClick={() => onRefresh()}
        >
          {message('refresh')}
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!onExport || exporting}
          onClick={() => onExport()}
        >
          {message('export')}
        </button>
        <button type="button" className={buttonClass} disabled={!onReset} onClick={reset}>
          {message('reset')}
        </button>
        <p role="status" className="ml-auto text-sm text-ui-text-3">
          {refreshing
            ? message('refreshing')
            : asOf && (
                <>
                  {message('asOf')} <time dateTime={asOf}>{formatDateTime(asOf)}</time>
                </>
              )}
        </p>
      </div>
    </section>
  )
}

export default OverviewControls
