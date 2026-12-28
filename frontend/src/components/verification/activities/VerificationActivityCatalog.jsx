import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../../../context/AuthContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import { verificationActivityText } from '../../../i18n/verificationActivityKeys.js'
import {
  createVerificationActivityType,
  listVerificationActivityTypes,
  updateVerificationActivityType,
} from '../../../services/verificationActivityService.js'
import { Badge, Button } from '../../ui/index.js'

const FAMILIES = ['A', 'I', 'D', 'C']
const EMPTY_TYPE = { key: '', nameTr: '', nameEn: '', family: 'A', active: true }
const FIELD =
  'ui-focus min-h-8 w-full rounded border border-ui-field bg-ui-surface px-2 py-1 text-sm'

export default function VerificationActivityCatalog({ projectId }) {
  const scope = useReadAccessScope(projectId)
  return scope.enabled ? <Catalog key={scope.key} projectId={projectId} /> : null
}

function Catalog({ projectId }) {
  const { lang } = useLang()
  const { can, currentUser } = useAuth()
  const expectedActorId = currentUser.id
  const text = (key, variables) => verificationActivityText(lang, key, variables)
  const [rows, setRows] = useState(null)
  const [editor, setEditor] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lifecycle = useRef(null)
  const saving = useRef(false)

  useLayoutEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const { signal } = lifecycle.current
    listVerificationActivityTypes(projectId, { signal, expectedActorId })
      .then((items) => {
        if (!signal.aborted) setRows(items)
      })
      .catch(() => {
        if (!signal.aborted) setError('loadError')
      })
  }, [projectId, expectedActorId])

  const openEditor = (row = EMPTY_TYPE) => {
    setError('')
    setEditor({ ...row })
  }

  const change = (key, value) => setEditor((previous) => ({ ...previous, [key]: value }))

  const save = async (event) => {
    event.preventDefault()
    if (saving.current || !editor || !can('manage_data_model')) return
    const { signal } = lifecycle.current
    saving.current = true
    setBusy(true)
    setError('')
    try {
      const names = { nameTr: editor.nameTr.trim(), nameEn: editor.nameEn.trim() }
      const config = { signal, expectedActorId }
      const saved = editor.version
        ? await updateVerificationActivityType(
            projectId,
            editor.key,
            { ...names, active: editor.active, expectedVersion: editor.version },
            config,
          )
        : await createVerificationActivityType(
            projectId,
            { ...names, key: editor.key, family: editor.family },
            config,
          )
      if (signal.aborted) return
      setRows((items) =>
        [...items.filter((row) => row.key !== saved.key), saved].sort(
          (a, b) => a.family.localeCompare(b.family) || a.key.localeCompare(b.key),
        ),
      )
      setEditor(null)
    } catch (failure) {
      if (signal.aborted) return
      if (failure?.code === 'VERSION_CONFLICT') {
        setError('typeConflict')
        setEditor(null)
        try {
          const items = await listVerificationActivityTypes(projectId, { signal, expectedActorId })
          if (!signal.aborted) setRows(items)
        } catch {
          if (!signal.aborted) setError('loadError')
        }
      } else {
        setError(failure?.code === 'ACTIVITY_TYPE_EXISTS' ? 'typeExists' : 'catalogSaveError')
      }
    } finally {
      if (!signal.aborted) {
        saving.current = false
        setBusy(false)
      }
    }
  }

  const invalid =
    !editor?.nameTr.trim() || !editor?.nameEn.trim() || !/^[a-z][a-z0-9_-]{0,63}$/.test(editor.key)

  return (
    <section className="space-y-3" aria-label={text('catalog')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{text('catalog')}</h2>
        {rows && !editor && can('manage_data_model') && (
          <Button size="sm" onClick={() => openEditor()}>
            {text('addType')}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-ui-err">
          {text(error)}
        </p>
      )}
      {!rows && !error && <p role="status">{text('loading')}</p>}
      {rows && (
        <ul className="divide-y divide-ui-line rounded border border-ui-line">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 p-2">
              <div className="min-w-0">
                <div className="break-words font-semibold">
                  {lang === 'en' ? row.nameEn : row.nameTr}
                </div>
                <div className="text-xs text-ui-text-3">{text(`family.${row.family}`)}</div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={row.active ? 'ok' : 'neutral'}>
                  {text(row.active ? 'active' : 'archived')}
                </Badge>
                {can('manage_data_model') && (
                  <Button
                    size="sm"
                    disabled={busy}
                    aria-label={text('editTypeOf', {
                      name: lang === 'en' ? row.nameEn : row.nameTr,
                    })}
                    onClick={() => openEditor(row)}
                  >
                    {text('editType')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editor && can('manage_data_model') && (
        <form aria-label={text(editor.version ? 'editType' : 'addType')} onSubmit={save}>
          <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span>{text('typeKey')}</span>
              <input
                className={FIELD}
                value={editor.key}
                onChange={(event) => change('key', event.target.value)}
                readOnly={Boolean(editor.version)}
                required
                maxLength={64}
                autoComplete="off"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span>{text('family')}</span>
              <select
                className={FIELD}
                value={editor.family}
                onChange={(event) => change('family', event.target.value)}
                disabled={Boolean(editor.version)}
              >
                {FAMILIES.map((family) => (
                  <option key={family} value={family}>
                    {text(`family.${family}`)}
                  </option>
                ))}
              </select>
            </label>
            {['nameTr', 'nameEn'].map((field) => (
              <label key={field} className="space-y-1 text-sm">
                <span>{text(field)}</span>
                <input
                  className={FIELD}
                  value={editor[field]}
                  onChange={(event) => change(field, event.target.value)}
                  required
                  maxLength={120}
                />
              </label>
            ))}
            {editor.version && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editor.active}
                  onChange={(event) => change('active', event.target.checked)}
                />
                {text('active')}
              </label>
            )}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button size="sm" type="submit" variant="primary" disabled={invalid} loading={busy}>
                {text('save')}
              </Button>
              <Button size="sm" onClick={() => setEditor(null)}>
                {text('cancel')}
              </Button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  )
}
