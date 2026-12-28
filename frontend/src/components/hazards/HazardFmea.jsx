import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { getHazardFmea, updateHazardFmea } from '../../services/hazardService.js'
import { Button, Field, Input } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import { hazardErrorText } from './hazardErrors.js'
import { windowTitle } from '../../utils/uiHeading.js'

const pageSize = 25
const dimensions = ['severity', 'occurrence', 'detection']
const validDraft = (scores) =>
  dimensions.every((key) => scores[key] === '' || /^(?:[1-9]|10)$/.test(scores[key]))

export default function HazardFmea({ projectId, canManage, actionScope, onOpen }) {
  const { t } = useLang()
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState(null)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const page = result?.offset === offset && result?.refresh === refresh ? result : null

  useEffect(() => {
    const scope = actionScope()
    let current = true
    getHazardFmea(projectId, { offset, limit: pageSize }, scope).then(
      (response) => {
        if (current && !scope.signal.aborted) setResult({ ...response, offset, refresh })
      },
      (err) => {
        if (current && !scope.signal.aborted) setResult({ error: err, offset, refresh })
      },
    )
    return () => {
      current = false
    }
  }, [projectId, actionScope, offset, refresh])

  const edit = (row) => {
    setError(null)
    setDraft({
      row,
      scores: Object.fromEntries(dimensions.map((key) => [key, String(row.scores[key] ?? '')])),
    })
  }
  const close = () => {
    if (saving) return
    if (error?.code === 'VERSION_CONFLICT') setRefresh((n) => n + 1)
    setDraft(null)
  }
  const save = async (event) => {
    event.preventDefault()
    const scope = actionScope()
    if (saving || !validDraft(draft.scores) || scope.signal.aborted) return
    setSaving(true)
    setError(null)
    try {
      const scores = Object.fromEntries(
        dimensions.map((key) => [key, draft.scores[key] === '' ? null : Number(draft.scores[key])]),
      )
      await updateHazardFmea(
        projectId,
        draft.row.id,
        { ...scores, expectedVersion: draft.row.version },
        scope,
      )
      if (scope.signal.aborted) return
      setRefresh((n) => n + 1)
      setDraft(null)
    } catch (err) {
      if (!scope.signal.aborted) setError(err)
    } finally {
      if (!scope.signal.aborted) setSaving(false)
    }
  }

  return (
    <div className="space-y-3" data-testid="hazard-fmea">
      <p className="text-sm text-ui-text-2">{t('hz.fmea.scale')}</p>
      {!page && (
        <p role="status" className="text-sm text-ui-text-2">
          {t('app.loading')}
        </p>
      )}
      {page?.error && (
        <p role="alert" className="text-sm text-ui-err">
          {hazardErrorText(page.error, t, t('hz.loadError'))}
        </p>
      )}
      {page?.data?.length === 0 && <p className="text-sm text-ui-text-2">{t('hz.fmea.empty')}</p>}
      {Boolean(page?.data?.length) && (
        <div className="overflow-x-auto rounded-md border border-ui-line">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{t('hz.view.fmea')}</caption>
            <thead className="bg-ui-surface-2 text-ui-text-2">
              <tr>
                <th className="p-2">{t('hz.title')}</th>
                {dimensions.map((key) => (
                  <th className="p-2" key={key}>
                    {t(`hz.fmea.${key}`)}
                  </th>
                ))}
                <th className="p-2">RPN</th>
                {canManage && (
                  <th className="p-2">
                    <span className="sr-only">{t('hz.fmea.edit')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {page.data.map((row) => (
                <tr key={row.id}>
                  <td className="p-2">
                    <button
                      type="button"
                      className="ui-focus text-left hover:underline"
                      onClick={() => onOpen(row.id)}
                    >
                      <span className="whitespace-nowrap">{row.code}</span> · {row.title}
                    </button>
                  </td>
                  {dimensions.map((key) => (
                    <td className="p-2 tabular-nums" key={key}>
                      {row.scores[key] ?? '—'}
                    </td>
                  ))}
                  <td className="p-2 font-semibold tabular-nums">{row.rpn ?? '—'}</td>
                  {canManage && (
                    <td className="p-2">
                      {!row.locked && (
                        <Button
                          size="sm"
                          onClick={() => edit(row)}
                          aria-label={t('hz.fmea.editNamed', { code: row.code })}
                        >
                          {t('hz.fmea.edit')}
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page?.data && (offset > 0 || page.total > pageSize) && (
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - pageSize))}
          >
            {t('hz.trash.previous')}
          </Button>
          <Button
            size="sm"
            disabled={offset + pageSize >= page.total}
            onClick={() => setOffset(offset + pageSize)}
          >
            {t('hz.trash.next')}
          </Button>
        </div>
      )}
      {draft && (
        <Modal
          open
          persistent
          onClose={close}
          title={windowTitle(t('hz.fmea.editNamed', { code: draft.row.code }))}
          footer={
            <>
              <Button
                type="submit"
                form="hz-fmea-form"
                variant="primary"
                disabled={saving || !validDraft(draft.scores) || error?.code === 'VERSION_CONFLICT'}
              >
                {t('hz.save')}
              </Button>
              <Button type="button" disabled={saving} onClick={close}>
                {t('form.cancel')}
              </Button>
            </>
          }
        >
          <form id="hz-fmea-form" onSubmit={save} className="space-y-3">
            <p className="text-sm text-ui-text-2">{t('hz.fmea.scale')}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {dimensions.map((key) => (
                <Field key={key} label={t(`hz.fmea.${key}`)}>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    step={1}
                    value={draft.scores[key]}
                    disabled={saving}
                    onChange={(event) =>
                      setDraft({ ...draft, scores: { ...draft.scores, [key]: event.target.value } })
                    }
                  />
                </Field>
              ))}
            </div>
            {error && (
              <p role="alert" className="text-sm text-ui-err">
                {hazardErrorText(error, t, t('form.saveError'))}
              </p>
            )}
          </form>
        </Modal>
      )}
    </div>
  )
}
