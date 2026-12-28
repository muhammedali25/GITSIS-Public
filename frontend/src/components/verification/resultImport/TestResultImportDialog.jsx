import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../../../context/AuthContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import useDataModel from '../../../hooks/useDataModel.js'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import {
  applyTestResultImport,
  previewTestResultImport,
} from '../../../services/testResultImportService.js'
import { clearanceDisplay } from '../../../utils/clearance.js'
import { errorText } from '../../../utils/errors.js'
import Modal from '../../common/Modal.jsx'
import { Badge, Button } from '../../ui/index.js'
import { windowTitle } from '../../../utils/uiHeading.js'

const LEVELS = [1, 2, 3, 4] // dört sınıf; döngü etiketi 5 ise (eski kayıt) o da sunulur
const MAX_FILE_SIZE = 5 * 1024 * 1024

// getRandomValues also works on internal HTTP deployments.
function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function ImportRows({ rows, picked, disabled, onPick }) {
  const { t } = useLang()
  return (
    <ul className="max-h-[45vh] divide-y divide-ui-line overflow-y-auto rounded-md border border-ui-line">
      {rows.map((row) => {
        const name = row.name || row.externalId || t('junit.anonymous', { n: row.index + 1 })
        return (
          <li key={row.index} className="flex min-w-0 items-start gap-2 p-2.5">
            <label className="ui-check-hit -mt-0.5">
              <input
                type="checkbox"
                aria-label={t('junit.selection', { name })}
                checked={picked.has(row.index)}
                disabled={disabled || row.status !== 'ready'}
                onChange={() => onPick(row.index)}
              />
            </label>
            <div className="min-w-0 flex-1 space-y-1 text-sm text-ui-text [overflow-wrap:anywhere]">
              <p>
                <strong>{name}</strong>
                {row.externalId && row.externalId !== name && (
                  <span className="ml-2 font-mono text-xs text-ui-text-2">{row.externalId}</span>
                )}
              </p>
              {row.target && (
                <p className="text-xs text-ui-text-2">
                  <span className="font-mono font-semibold">{row.target.code}</span>{' '}
                  {row.target.title}
                </p>
              )}
              <div className="flex flex-wrap gap-1">
                <Badge tone={row.status === 'ready' ? 'ok' : 'warn'}>
                  {t(`junit.${row.status}`)}
                </Badge>
                <Badge>
                  {t(
                    row.sourceResult === 'skipped' ? 'junit.skipped' : `s10.cyc.row.${row.result}`,
                  )}
                </Badge>
                {row.duplicate && <Badge tone="warn">{t('junit.duplicate')}</Badge>}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function ImportDialog({ projectId, cycleId, cycleClearanceLevel, actorId, onClose, onImported }) {
  const { t } = useLang()
  const fileId = useId()
  const fileHelp = useId()
  const labelId = useId()
  const [file, setFile] = useState(null)
  const [level, setLevel] = useState(cycleClearanceLevel)
  const [preview, setPreview] = useState(null)
  const [picked, setPicked] = useState(() => new Set())
  const [submission, setSubmission] = useState(null)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const request = useRef(null)
  useLayoutEffect(() => () => request.current?.abort(), [])

  const start = (action) => {
    if (request.current) return null
    const controller = new AbortController()
    request.current = controller
    setBusy(action)
    setError(null)
    return controller
  }

  const finish = (controller) => {
    if (controller.signal.aborted) return
    request.current = null
    setBusy(null)
  }

  const resetPreview = () => {
    setPreview(null)
    setSubmission(null)
    setPicked(new Set())
    setError(null)
  }

  const generatePreview = async () => {
    if (file.size > MAX_FILE_SIZE) return setError({ code: 'JUNIT_LIMIT' })
    if (!file.name.toLowerCase().endsWith('.xml')) return setError({ code: 'JUNIT_FILE_TYPE' })
    const controller = start('preview')
    if (!controller) return
    try {
      const response = await previewTestResultImport(projectId, cycleId, {
        file,
        clearanceLevel: level,
        expectedActorId: actorId,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (response?.cycleId !== cycleId) throw new Error('Unexpected cycle')
      setPreview(response)
      setPicked(
        new Set(response.rows.filter((row) => row.status === 'ready').map((row) => row.index)),
      )
    } catch (failure) {
      if (!controller.signal.aborted && !failure?.actorChanged) setError(failure)
    } finally {
      finish(controller)
    }
  }

  const apply = async () => {
    const controller = start('apply')
    if (!controller) return
    try {
      const selected = submission || {
        rowIndices: [...picked],
        requestId: newRequestId(),
        expectedActorId: actorId,
      }
      setSubmission(selected)
      const response = await applyTestResultImport(projectId, cycleId, {
        file,
        clearanceLevel: level,
        previewKey: preview.previewKey,
        ...selected,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (response?.cycleId !== cycleId) throw new Error('Unexpected cycle')
      setResult(response)
      onImported?.(response)
    } catch (failure) {
      if (controller.signal.aborted || failure?.actorChanged) return
      if (failure?.code === 'IMPORT_PREVIEW_STALE' || failure?.code === 'IMPORT_EVIDENCE_CLEARANCE')
        resetPreview()
      setError(failure)
    } finally {
      finish(controller)
    }
  }

  const localError = error ? t(`junit.${error.code}`, error.data) : null
  const message =
    localError === `junit.${error?.code}` ? errorText(error, t, t('junit.failed')) : localError
  const close = () => {
    if (busy !== 'apply') onClose?.()
  }
  return (
    <Modal
      open
      persistent
      title={windowTitle(t('junit.title'))}
      onClose={close}
      footer={
        <>
          {!preview && !result && (
            <Button variant="primary" onClick={generatePreview} disabled={!file || Boolean(busy)}>
              {t(busy === 'preview' ? 'junit.loading' : 'junit.preview')}
            </Button>
          )}
          {preview && !result && picked.size > 0 && (
            <Button variant="primary" onClick={apply} disabled={Boolean(busy)}>
              {t(
                busy === 'apply' ? 'junit.importing' : submission ? 'junit.retry' : 'junit.apply',
                { n: picked.size },
              )}
            </Button>
          )}
          <Button onClick={close} disabled={busy === 'apply'}>
            {t(result ? 'common.close' : 'form.cancel')}
          </Button>
        </>
      }
    >
      {result ? (
        <p role="status" className="text-sm text-ui-ok">
          {t('junit.applied', { n: result.applied.length })}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="min-w-0">
            <label htmlFor={fileId} className="label">
              {t('junit.file')}
            </label>
            <input
              id={fileId}
              type="file"
              accept=".xml,application/xml,text/xml"
              aria-describedby={fileHelp}
              className="input w-full min-w-0"
              disabled={Boolean(busy || submission)}
              onChange={(event) => {
                resetPreview()
                setFile(event.target.files[0] || null)
              }}
            />
            <p id={fileHelp} className="mt-1 text-xs text-ui-text-2">
              {t('junit.fileHelp')}
            </p>
          </div>
          <div className="min-w-0">
            <label htmlFor={labelId} className="label">
              {t('junit.clearance')}
            </label>
            <select
              id={labelId}
              value={level}
              className="input max-w-full"
              disabled={Boolean(busy || submission)}
              onChange={(event) => {
                resetPreview()
                setLevel(Number(event.target.value))
              }}
            >
              {(cycleClearanceLevel >= 5
                ? [5]
                : LEVELS.filter((value) => value >= cycleClearanceLevel)
              ).map((value) => (
                <option key={value} value={value}>
                  {clearanceDisplay(value, t)}
                </option>
              ))}
            </select>
          </div>
          {message && (
            <p role="alert" className="text-sm text-ui-err">
              {message}
            </p>
          )}
          {preview && (
            <>
              <p role="status" className="text-sm font-semibold text-ui-text">
                {t('junit.previewCount', preview.counts)}
              </p>
              <p className="rounded-md bg-ui-warn-bg p-2 text-xs text-ui-text">
                {t('junit.publication')}
              </p>
              <ImportRows
                rows={preview.rows}
                picked={picked}
                disabled={Boolean(busy || submission)}
                onPick={(index) =>
                  setPicked((current) => {
                    const next = new Set(current)
                    if (next.has(index)) next.delete(index)
                    else next.add(index)
                    return next
                  })
                }
              />
            </>
          )}
        </div>
      )}
    </Modal>
  )
}

export default function TestResultImportDialog({ open, cycleClearanceLevel = 1, ...props }) {
  const { currentUser } = useAuth()
  const access = useReadAccessScope(props.projectId)
  const { projectId: modelProjectId, version } = useDataModel()
  const modelVersion = modelProjectId === props.projectId ? version : null
  if (!open || !access.enabled || !currentUser?.id || !props.cycleId) return null
  return (
    <ImportDialog
      key={JSON.stringify([access.key, modelVersion, props.cycleId, cycleClearanceLevel])}
      cycleClearanceLevel={cycleClearanceLevel}
      {...props}
      actorId={currentUser.id}
    />
  )
}
