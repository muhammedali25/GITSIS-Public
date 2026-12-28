import { useId, useState } from 'react'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { OVERVIEW_CONTROLS_STRINGS } from '../../i18n/overviewControlsKeys.js'
import { formatDateTime } from '../../utils/format.js'
import { IconChevron, IconDownload } from '../common/Icons.jsx'
import ViewMenu from '../common/ViewMenu.jsx'
import Menu from '../ui/Menu.jsx'
import {
  isOverviewComparisonDay,
  isOverviewTarget,
  OVERVIEW_DENSITIES,
  validateOverviewRange,
} from './overviewPreferences.js'
import { useOverviewPresentation } from './useOverviewPresentation.js'

const NO_VIEWS = []
const TARGET_KEYS = ['coverage', 'verified']
const controlClass = 'input !h-9 min-w-0 !text-[13px]'
const labelClass = 'grid min-w-0 gap-1 text-[13px] text-ui-text-2'
const buttonClass = 'btn-secondary !min-h-9 !text-[13px]'
const errorClass = 'basis-full text-[13px] text-ui-err'
// Bütün satırlar aynı dört sütuna oturur.
const GRID = 'grid min-w-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4'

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
  selectedView = null,
  viewDirty = false,
  onSaveView,
  onUpdateView,
  onRenameView,
  onLoadView,
  onDeleteView,
  onReset,
  onRefresh,
  refreshing,
  asOf,
  onExport, // (format) => void; yalnız ayrıntılı analizde verilir
  canExport = true,
  exporting,
  exportMessage = null, // { error, text }
  children, // sayfanın kendi seçenekleri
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
  const [more, setMore] = useState(false)
  const dateFormId = useId()
  const dateErrorId = useId()
  const targetErrorId = useId()
  const presentationToggle = useOverviewPresentation(prefs.presentation, onChange)

  const sourceDates = `${prefs.from}/${prefs.to}/${prefs.comparisonDay}`
  const dates =
    dateDraft?.views === views && dateDraft.sourceDates === sourceDates ? dateDraft : prefs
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
      if (error === 'invalidComparison') setMore(true)
      return
    }
    onChange({ from, to, comparisonDay })
    setDateDraft(null)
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
    onReset()
  }

  const loadView = (id) => {
    setDateDraft(null)
    setTargetDraft(null)
    onLoadView?.(id)
  }

  const dateField = (key) => {
    const optional = key === 'comparisonDay'
    const invalid = !!dateError && (dateError === 'invalidComparison') === optional
    return (
      <label key={key} className={labelClass}>
        {message(key)}
        <input
          className={controlClass}
          type="date"
          form={dateFormId}
          value={dates[key]}
          min={optional ? dates.from : undefined}
          max={optional ? dates.to : undefined}
          required={!optional}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? dateErrorId : undefined}
          onChange={(event) => editDate(key, event.target.value)}
        />
      </label>
    )
  }

  const tools = (
    <div className="flex flex-wrap items-center justify-end gap-3 sm:col-span-2">
      <button
        type="button"
        className={buttonClass}
        disabled={!onRefresh || refreshing}
        onClick={() => onRefresh()}
      >
        {message('refresh')}
      </button>
      <p role="status" className="order-first text-[13px] text-ui-text-3">
        {refreshing
          ? message('refreshing')
          : asOf && (
              <>
                {message('asOf')} <time dateTime={asOf}>{formatDateTime(asOf)}</time>
              </>
            )}
      </p>
      {onExport && (
        <div className="flex flex-wrap items-center gap-3">
          {exportMessage && (
            <p
              role={exportMessage.error ? 'alert' : 'status'}
              className={`text-[13px] ${exportMessage.error ? 'text-ui-err' : 'text-ui-text-2'}`}
            >
              {exportMessage.text}
            </p>
          )}
          <Menu
            label={message('export')}
            tooltip={false}
            triggerClassName={buttonClass}
            // Hazırlanırken kapatılmaz: kapanan düğme odağı kaybettirir. İkinci basış zaten yok sayılır.
            buttonProps={{ disabled: !canExport, 'aria-busy': exporting || undefined }}
            items={['png', 'svg'].map((format) => ({
              key: format,
              label: message(`export.${format}`),
              icon: <IconDownload size={14} />,
              onSelect: () => onExport(format),
            }))}
            trigger={
              <>
                {message('export')}{' '}
                <IconChevron size={13} className="rotate-90" aria-hidden="true" />
              </>
            }
          />
        </div>
      )}
    </div>
  )

  return (
    <section aria-label={message('label')} className="card grid gap-4 p-[var(--ov-pad,1rem)]">
      <form
        id={dateFormId}
        onSubmit={applyDates}
        noValidate
        aria-label={message('dateRange')}
        className={GRID}
      >
        <OverviewSelect
          message={message}
          field="scope"
          options={['project', 'mine']}
          value={prefs.scope}
          onChange={onChange}
        />
        {['from', 'to'].map(dateField)}
        <button type="submit" className={buttonClass}>
          {message('applyDates')}
        </button>
        {dateError && (
          <p id={dateErrorId} role="alert" className={`${errorClass} col-span-full`}>
            {message(dateError)}
          </p>
        )}
      </form>

      <div className={GRID}>
        <label className={labelClass}>
          {message('views')}
          <select
            className={controlClass}
            value={selectedView?.id || ''}
            onChange={(event) => loadView(event.target.value)}
          >
            <option value="">{message('pickView')}</option>
            {views.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          {onSaveView && (
            <ViewMenu
              className="min-h-9 text-[13px]"
              selected={selectedView}
              dirty={viewDirty}
              canEdit
              names={views.map(({ name }) => name)}
              note={language?.t('sv.browserOnly')}
              onSaveAs={onSaveView}
              onSave={() => onUpdateView(selectedView.id)}
              onRename={(name) => onRenameView(selectedView.id, name)}
              onDelete={() => onDeleteView(selectedView.id)}
            />
          )}
          {children}
        </div>
        {tools}
      </div>

      <details
        className="min-w-0"
        open={more || prefs.presentation}
        onToggle={(event) => setMore(event.currentTarget.open)}
      >
        <summary
          className="ui-focus w-fit cursor-pointer rounded text-[13px] font-semibold text-ui-text"
          // Sunum açma kapama düğmesi içeridedir. Odak ondan çıkamadığı için bölüm sunumda kapanmaz.
          onClick={(event) => prefs.presentation && event.preventDefault()}
        >
          {message('more')}
        </summary>
        <div className="mt-3 grid gap-3">
          <div className={GRID}>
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
            {dateField('comparisonDay')}
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-ui-text-2">
              <input
                ref={presentationToggle}
                type="checkbox"
                checked={prefs.presentation}
                onChange={(event) => onChange({ presentation: event.target.checked })}
              />
              {message('presentation')}
            </label>
          </div>
          <form onSubmit={applyTargets} noValidate>
            <fieldset className={GRID}>
              <legend className="mb-2 text-[13px] font-semibold text-ui-text">
                {message('targets')}
              </legend>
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
          <button
            type="button"
            className={`${buttonClass} justify-self-start`}
            disabled={!onReset}
            onClick={reset}
          >
            {message('reset')}
          </button>
        </div>
      </details>
    </section>
  )
}

export default OverviewControls
