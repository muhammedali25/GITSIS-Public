import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { verificationActivityText } from '../../../i18n/verificationActivityKeys.js'
import { getRequirementVersion } from '../../../services/chainService.js'
import { listDocuments } from '../../../services/dataService.js'
import {
  listVerificationActivityTypes,
  recordRequirementVerificationActivity,
} from '../../../services/verificationActivityService.js'
import { Button } from '../../ui/index.js'
import { parsePlannedMethods } from '../../../utils/plannedMethods.js'
import { libraryFile } from '../../../utils/libraryFile.js'
import SearchSelect from '../../common/SearchSelect.jsx'

const RESULTS = ['Passed', 'Failed', 'Blocked']
const FIELD =
  'ui-focus min-h-8 w-full rounded border border-ui-field bg-ui-surface px-2 py-1 text-sm'
const ERROR_KEY = {
  VERSION_CONFLICT: 'versionConflict',
  NOT_FOUND: 'evidenceUnavailable',
  ACTIVITY_EVIDENCE_CLEARANCE: 'evidenceUnavailable',
  ACTIVITY_TYPE_UNAVAILABLE: 'typeUnavailable',
  ACTIVITY_REQUEST_CONFLICT: 'requestConflict',
}

function requestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export default function ActivityResultForm({
  projectId,
  requirement,
  expectedActorId,
  onCancel,
  onSaved,
}) {
  const { lang, t } = useLang()
  const hintId = useId()
  const text = (key, variables) => verificationActivityText(lang, key, variables)
  const [draft, setDraft] = useState({
    activityTypeKey: '',
    evidenceDocumentId: '',
    result: '',
    notes: '',
  })
  const [options, setOptions] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const lifecycle = useRef(null)
  const typeInput = useRef(null)
  const pending = useRef(false)
  const submission = useRef(null)
  const original = useRef({
    version: Number.isInteger(requirement.version) ? requirement.version : null,
    plannedMethod: requirement.plannedVerificationMethod,
  })

  useLayoutEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => controller.abort()
  }, [])

  const id = requirement.id
  const requirementLevel = requirement.clearanceLevel
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const initial = original.current
    const config = { signal, expectedActorId }
    Promise.all([
      listVerificationActivityTypes(projectId, config),
      listDocuments(projectId, config),
      initial.version ?? getRequirementVersion(projectId, id, config),
    ])
      .then(([catalog, library, version]) => {
        if (signal.aborted) return
        if (!Number.isInteger(version) || version < 1)
          throw new Error('Missing requirement version')
        const types = catalog.filter((entry) => entry.active)
        const documents = Array.isArray(library) ? library : (library?.data ?? [])
        setOptions({ types, documents, version })
        setDraft((previous) => ({
          ...previous,
          // Planlanan yöntemler (çoklu olabilir) bu aileyi içeriyorsa o tür önerilir.
          activityTypeKey:
            types.find((type) => parsePlannedMethods(initial.plannedMethod).includes(type.family))
              ?.key ?? '',
        }))
      })
      .catch(() => {
        if (!signal.aborted) setError('loadError')
      })
    return () => controller.abort()
  }, [id, projectId, expectedActorId])

  useLayoutEffect(() => {
    if (options) typeInput.current?.focus()
  }, [options])

  const eligibleDocuments =
    options?.documents.filter(
      (doc) => requirementLevel == null || doc.clearanceLevel <= requirementLevel,
    ) ?? []

  const changed =
    options && Number.isInteger(requirement.version) && requirement.version !== options.version
  const stale = changed || error === 'versionConflict'
  const requiredNotes = draft.result !== '' && draft.result !== 'Passed'
  function firstMissingField() {
    if (!options?.types.some((entry) => entry.key === draft.activityTypeKey))
      return 'ux262.d.chooseType'
    if (!RESULTS.includes(draft.result)) return 'ux262.d.chooseResult'
    if (!eligibleDocuments.some((doc) => doc.id === draft.evidenceDocumentId))
      return 'ux262.d.chooseEvidence'
    if (requiredNotes && !draft.notes.trim()) return 'ux262.d.enterReason'
    return null
  }

  const missing = firstMissingField()
  const showHint =
    missing && !saving && !stale && options?.types.length > 0 && eligibleDocuments.length > 0

  const update = (key, value) => setDraft((previous) => ({ ...previous, [key]: value }))

  const save = async (event) => {
    event.preventDefault()
    if (pending.current || stale || !options || missing) return
    const { signal } = lifecycle.current
    pending.current = true
    setSaving(true)
    setError('')
    const fields = { ...draft, notes: draft.notes.trim(), expectedVersion: options.version }
    const signature = JSON.stringify(fields)
    if (submission.current?.signature !== signature)
      submission.current = { signature, id: requestId() }
    let recorded
    try {
      recorded = await recordRequirementVerificationActivity(
        projectId,
        id,
        { ...fields, requestId: submission.current.id },
        { signal, expectedActorId },
      )
    } catch (failure) {
      if (!signal.aborted) setError(ERROR_KEY[failure?.code] ?? 'saveError')
    } finally {
      if (!signal.aborted) {
        pending.current = false
        setSaving(false)
      }
    }
    if (recorded && !signal.aborted) onSaved(recorded)
  }

  return (
    <form
      aria-label={text('recordForm')}
      onSubmit={save}
      className="space-y-2 rounded border border-ui-line p-3"
    >
      <h3 className="text-sm font-semibold">{text('recordForm')}</h3>
      {(error || stale) && (
        <p className="text-sm text-ui-err" role="alert">
          {text(stale ? 'versionConflict' : error)}
        </p>
      )}
      {!options && !error && <p role="status">{text('loading')}</p>}
      {options && (
        <>
          <p className="text-xs text-ui-text-3">{text('version', { version: options.version })}</p>
          {!options.types.length && <p className="text-sm">{text('noTypes')}</p>}
          {!eligibleDocuments.length && <p className="text-sm">{text('noDocuments')}</p>}
          <fieldset disabled={saving || stale} className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span>{text('chooseType')}</span>
              <select
                ref={typeInput}
                className={FIELD}
                required
                value={draft.activityTypeKey}
                onChange={(event) => update('activityTypeKey', event.target.value)}
              >
                <option value="">{text('chooseType')}</option>
                {options.types.map((type) => (
                  <option key={type.key} value={type.key}>
                    {lang === 'en' ? type.nameEn : type.nameTr} · {text(`family.${type.family}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span>{text('result')}</span>
              <select
                className={FIELD}
                required
                value={draft.result}
                onChange={(event) => update('result', event.target.value)}
              >
                <option value="">{text('chooseResult')}</option>
                {RESULTS.map((result) => (
                  <option key={result} value={result}>
                    {text(result)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm sm:col-span-2">
              <span>{text('evidence')}</span>
              <SearchSelect
                className={FIELD}
                required
                value={draft.evidenceDocumentId}
                onChange={(event) => update('evidenceDocumentId', event.target.value)}
              >
                <option value="">{text('chooseDocument')}</option>
                {eligibleDocuments.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {libraryFile(doc, t).fileName}
                  </option>
                ))}
              </SearchSelect>
            </label>
            <label className="space-y-1 text-sm sm:col-span-2">
              <span>{text(requiredNotes ? 'notes' : 'optionalNotes')}</span>
              <textarea
                className={FIELD}
                rows={3}
                maxLength={1000}
                required={requiredNotes}
                value={draft.notes}
                onChange={(event) => update('notes', event.target.value)}
              />
            </label>
          </fieldset>
        </>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {showHint && (
          <p id={hintId} role="status" className="mr-auto text-xs text-ui-text-2">
            {t(missing)}
          </p>
        )}
        <Button
          size="sm"
          type="submit"
          variant="primary"
          loading={saving}
          disabled={!options || Boolean(missing) || stale}
          aria-describedby={showHint ? hintId : undefined}
        >
          {text('save')}
        </Button>
        <Button size="sm" disabled={saving} onClick={onCancel}>
          {text('cancel')}
        </Button>
      </div>
    </form>
  )
}
