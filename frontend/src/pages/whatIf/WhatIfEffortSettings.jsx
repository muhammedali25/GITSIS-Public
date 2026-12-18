import { useCallback, useState } from 'react'
import { Button } from '../../components/ui/index.js'
import { getScenarioEffortModel, saveScenarioEffortModel } from '../../services/whatIfService.js'
import { confirmLeave } from '../../utils/unsavedChanges.js'
import { coefficientKeys } from './whatIfAnalysisData.js'
import { errorText } from './whatIfText.js'
import { useDraftGuard, useRead, useWrite } from './whatIfRequests.js'
import { field, ReadStatus, WorkbenchSection } from './whatIfUi.jsx'

function EffortEditor({ pid, t, model, reload }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(coefficientKeys.map((key) => [key, String(model.coefficients[key])])),
  )
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const { saving, write } = useWrite(setError)
  const changed = coefficientKeys.some((key) => values[key] !== String(model.coefficients[key]))
  const valid =
    changed &&
    reason.trim().length >= 3 &&
    coefficientKeys.every(
      (key) => /^\d+$/.test(values[key]) && Number(values[key]) <= model.maxCoefficient,
    )
  useDraftGuard(changed || Boolean(reason.trim()))
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!valid) return
        setError(null)
        const coefficients = Object.fromEntries(
          coefficientKeys.map((key) => [key, Number(values[key])]),
        )
        write(
          (signal, actor) =>
            saveScenarioEffortModel(
              pid,
              { expectedVersion: model.version, coefficients, reason: reason.trim() },
              signal,
              actor,
            ),
          reload,
        )
      }}
    >
      <p className="text-sm text-ui-text-2">
        {t.effortModelVersion} {model.version} ·{' '}
        {model.version === 1 ? t.effortDefaults : t.effortFuture}
      </p>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        {coefficientKeys.map((key) => (
          <label key={key} className="block">
            {t[key]} ({t.minutesPerItem})
            <input
              className={field}
              type="number"
              min={0}
              max={model.maxCoefficient}
              step={1}
              value={values[key]}
              disabled={saving}
              onChange={(event) => setValues((old) => ({ ...old, [key]: event.target.value }))}
            />
          </label>
        ))}
      </div>
      <label className="block">
        {t.effortReason}
        <input
          className={field}
          value={reason}
          maxLength={2000}
          disabled={saving}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      {error && (
        <div role="alert">
          {errorText(error, t)}
          {error.status === 409 && (
            <Button
              onClick={async () => {
                if (await confirmLeave()) reload()
              }}
            >
              {t.reload}
            </Button>
          )}
        </div>
      )}
      <Button variant="primary" type="submit" disabled={saving || !valid}>
        {t.saveEffortModel}
      </Button>
    </form>
  )
}

export default function WhatIfEffortSettings({ pid, t }) {
  const load = useCallback((signal) => getScenarioEffortModel(pid, signal), [pid])
  const resource = useRead(load)
  const model = resource.data
  return (
    <WorkbenchSection
      title={t.effortSettings}
      className="max-w-2xl rounded border border-ui-line p-3"
    >
      <ReadStatus resource={resource} t={t} />
      {model && (
        <EffortEditor key={model.version} pid={pid} t={t} model={model} reload={resource.reload} />
      )}
    </WorkbenchSection>
  )
}
