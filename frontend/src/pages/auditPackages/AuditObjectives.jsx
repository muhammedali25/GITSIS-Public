import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import Modal from '../../components/common/Modal.jsx'
import { Badge, Button, Input, Select } from '../../components/ui/index.js'
import {
  addAuditAssessment,
  createAuditObjective,
  deleteAuditObjective,
  getAuditObjectives,
  listAuditAssessments,
  seedAuditObjectives,
  updateAuditLevels,
  updateAuditObjective,
} from '../../services/auditPackageService.js'
import { listDocuments } from '../../services/dataService.js'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'
import { libraryFile } from '../../utils/libraryFile.js'
import { componentKeyOf } from '../../utils/permissions.js'
import { projectPath } from '../../utils/routes.js'
import { useAuditAction, useAuditRead } from './auditPackageResources.js'
import {
  AuditError,
  AuditReadState,
  Basis,
  Classification,
  cell,
  formatPackageDate,
  useAuditText,
} from './AuditPackageParts.jsx'
import { formatPercent } from '../../utils/percent.js'

const tones = {
  satisfied: 'ok',
  partial: 'warn',
  missing: 'err',
  not_satisfied: 'err',
  not_applicable: 'neutral',
  manual: 'info',
}
const fieldStyle = 'flex min-w-0 flex-col gap-1 text-sm font-medium'
const textareaStyle = 'ui-focus rounded-md border border-ui-field bg-ui-surface p-2 text-sm'
const linkStyle = 'ui-focus rounded text-ui-accent-soft-fg underline underline-offset-2'
const levelList = (value) =>
  value
    .split(',')
    .map((level) => level.trim())
    .filter(Boolean)

function Result({ status }) {
  const { text } = useAuditText()
  return <Badge tone={tones[status]}>{text(`result.${status}`)}</Badge>
}

function useCatalog(projectId) {
  const load = useCallback((signal) => getAuditObjectives(projectId, signal), [projectId])
  return useAuditRead(load)
}

function ReasonInput({ value, onChange }) {
  const { text } = useAuditText()
  return (
    <label className={fieldStyle}>
      {text('reason')}
      <textarea
        className={textareaStyle}
        required
        minLength={3}
        maxLength={4000}
        rows={3}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function ChoiceGroup({ title, choices, selected, onChange }) {
  return (
    <fieldset className="space-y-1 rounded-md border border-ui-line p-2">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      {choices.map((choice) => (
        <label key={choice.key} className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={selected.includes(choice.key)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...selected, choice.key]
                  : selected.filter((key) => key !== choice.key),
              )
            }
          />
          <span>
            {choice.label}
            {choice.hint && <small className="block text-ui-text-3">{choice.hint}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function ObjectiveFields({ value, editing, catalog, onChange }) {
  const { text } = useAuditText()
  return (
    <>
      <div className="grid gap-2 md:grid-cols-3">
        <label className={fieldStyle}>
          {text('code')}
          <Input
            required
            pattern="[a-z0-9][a-z0-9_.\u002D]{0,39}"
            maxLength={40}
            readOnly={editing}
            value={value.key}
            onChange={(event) => onChange('key', event.target.value)}
          />
        </label>
        <label className={fieldStyle}>
          {text('objective.table')}
          <Input
            required
            maxLength={20}
            value={value.tableRef}
            onChange={(event) => onChange('tableRef', event.target.value)}
          />
        </label>
        <label className={fieldStyle}>
          {text('objective.row')}
          <Input
            maxLength={20}
            value={value.rowRef}
            onChange={(event) => onChange('rowRef', event.target.value)}
          />
        </label>
      </div>
      <label className={fieldStyle}>
        {text('objective.summary')}
        <textarea
          required
          className={textareaStyle}
          rows={3}
          maxLength={600}
          value={value.summary}
          onChange={(event) => onChange('summary', event.target.value)}
        />
      </label>
      {catalog.levels.length > 0 && (
        <ChoiceGroup
          title={text('objective.levels')}
          choices={catalog.levels.map((level) => ({ key: level, label: level }))}
          selected={value.levels}
          onChange={(levels) => onChange('levels', levels)}
        />
      )}
      <div className="grid gap-2 md:grid-cols-2">
        <ChoiceGroup
          title={text('objective.checks')}
          choices={catalog.checkKinds}
          selected={value.checks}
          onChange={(checks) => onChange('checks', checks)}
        />
        <ChoiceGroup
          title={text('objective.evidence')}
          choices={catalog.evidenceKinds}
          selected={value.evidence}
          onChange={(evidence) => onChange('evidence', evidence)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className={fieldStyle}>
          {text('objective.order')}
          <Input
            type="number"
            required
            value={value.sortIndex}
            onChange={(event) => onChange('sortIndex', event.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={value.isActive}
            onChange={(event) => onChange('isActive', event.target.checked)}
          />
          {text('objective.active')}
        </label>
      </div>
    </>
  )
}

function CatalogDialog({ projectId, mode, objective, catalog, onClose, onSaved }) {
  const { text } = useAuditText()
  const [reason, setReason] = useState('')
  const [levels, setLevels] = useState(catalog.levels.join(', '))
  const [draft, setDraft] = useState(() => ({
    key: objective?.key || '',
    tableRef: objective?.tableRef || '',
    rowRef: objective?.rowRef || '',
    summary: objective?.summary || '',
    levels: objective?.levels || [],
    checks: objective?.checks || [],
    evidence: objective?.evidence || [],
    sortIndex: objective?.sortIndex ?? 0,
    isActive: objective?.isActive ?? true,
  }))
  const action = useAuditAction()
  const close = () => {
    if (!action.busy) onClose()
  }
  const titles = {
    levels: 'editLevels',
    seed: catalog.materialized ? 'reseed' : 'seed',
    delete: 'remove',
    add: 'objective.new',
    edit: 'edit',
  }

  function submit(event) {
    event.preventDefault()
    const note = reason.trim()
    if (note.length < 3) return
    const body = { ...draft, sortIndex: Number(draft.sortIndex), reason: note }
    const writes = {
      levels: () => updateAuditLevels(projectId, { levels: levelList(levels), reason: note }),
      seed: () => seedAuditObjectives(projectId, { replace: catalog.materialized, reason: note }),
      delete: () => deleteAuditObjective(projectId, objective?.key, note),
      add: () => createAuditObjective(projectId, body),
      edit: () => updateAuditObjective(projectId, objective?.key, body),
    }
    action.run(writes[mode], onSaved)
  }

  return (
    <Modal
      open
      persistent
      onClose={close}
      title={text(titles[mode])}
      maxWidth="max-w-3xl"
      footer={
        <>
          <Button
            type="submit"
            form="audit-objective-form"
            variant={mode === 'delete' ? 'danger' : 'primary'}
            loading={action.busy}
            disabled={reason.trim().length < 3}
          >
            {text(mode === 'delete' ? 'remove' : 'save')}
          </Button>
          <Button onClick={close} disabled={action.busy}>
            {text('cancel')}
          </Button>
        </>
      }
    >
      <form id="audit-objective-form" className="space-y-3" onSubmit={submit}>
        {mode === 'levels' && (
          <label className={fieldStyle}>
            {text('objective.levels')}
            <Input value={levels} onChange={(event) => setLevels(event.target.value)} />
            <small className="text-ui-text-3">{text('objective.levelsHelp')}</small>
          </label>
        )}
        {(mode === 'add' || mode === 'edit') && (
          <ObjectiveFields
            value={draft}
            editing={mode === 'edit'}
            catalog={catalog}
            onChange={(key, value) => setDraft((previous) => ({ ...previous, [key]: value }))}
          />
        )}
        {mode === 'seed' && catalog.materialized && (
          <p className="text-sm">{text('replaceNotice')}</p>
        )}
        {mode === 'delete' && (
          <p className="text-sm">{text('deleteNotice', { key: objective.key })}</p>
        )}
        <ReasonInput value={reason} onChange={setReason} />
        <AuditError error={action.error} />
      </form>
    </Modal>
  )
}

export function ObjectiveCatalog({ projectId }) {
  const { text } = useAuditText()
  const [dialog, setDialog] = useState(null)
  const resource = useCatalog(projectId)
  const catalog = resource.data
  const names = (values, options) =>
    values.map((key) => options.find((option) => option.key === key)?.label || key).join(', ')

  return (
    <>
      <AuditReadState resource={resource} />
      {catalog && (
        <>
          <section className="space-y-2 rounded-md border border-ui-line p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{text(catalog.materialized ? 'catalogCustom' : 'catalogBuiltIn')}</Badge>
              {catalog.levels.length > 0 && (
                <span className="text-sm">{catalog.levels.join(', ')}</span>
              )}
            </div>
            <p className="text-sm text-ui-text-2">{text('catalogNotice')}</p>
            {catalog.canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setDialog({ mode: 'add' })} variant="primary">
                  {text('objective.new')}
                </Button>
                <Button onClick={() => setDialog({ mode: 'levels' })}>{text('editLevels')}</Button>
                <Button onClick={() => setDialog({ mode: 'seed' })}>
                  {text(catalog.materialized ? 'reseed' : 'seed')}
                </Button>
              </div>
            )}
          </section>
          {!catalog.objectives.length && (
            <p className="text-sm text-ui-text-3">{text('catalogEmpty')}</p>
          )}
          <div className="grid gap-2 lg:grid-cols-2">
            {catalog.objectives.map((objective) => (
              <article
                key={objective.key}
                className="min-w-0 space-y-2 rounded-md border border-ui-line p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <code className="text-sm">{objective.key}</code>
                  <Badge>
                    {[objective.tableRef, objective.rowRef].filter(Boolean).join(' / ')}
                  </Badge>
                  {objective.levels.length > 0 && <Badge>{objective.levels.join(', ')}</Badge>}
                  <Badge tone={objective.isActive ? 'ok' : 'neutral'}>
                    {text(objective.isActive ? 'objective.active' : 'objective.inactive')}
                  </Badge>
                </div>
                <p className="break-words text-sm font-medium">{objective.summary}</p>
                {objective.checks.length > 0 && (
                  <p className="break-words text-xs text-ui-text-2">
                    {names(objective.checks, catalog.checkKinds)}
                  </p>
                )}
                {objective.evidence.length > 0 && (
                  <p className="break-words text-xs text-ui-text-2">
                    {names(objective.evidence, catalog.evidenceKinds)}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setDialog({ mode: 'assessment', objective })}>
                    {text('assessment.history')}
                  </Button>
                  {catalog.canEdit && (
                    <>
                      <Button size="sm" onClick={() => setDialog({ mode: 'edit', objective })}>
                        {text('edit')}
                      </Button>
                      <Button size="sm" onClick={() => setDialog({ mode: 'delete', objective })}>
                        {text('remove')}
                      </Button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
          {dialog?.mode === 'assessment' && (
            <AssessmentDialog
              objective={dialog.objective}
              projectId={projectId}
              canEdit={catalog.canEdit}
              statuses={catalog.assessmentStatuses}
              onClose={() => setDialog(null)}
            />
          )}
          {dialog && dialog.mode !== 'assessment' && (
            <CatalogDialog
              projectId={projectId}
              catalog={catalog}
              {...dialog}
              onClose={() => setDialog(null)}
              onSaved={() => {
                setDialog(null)
                resource.reload()
              }}
            />
          )}
        </>
      )}
    </>
  )
}

function AssessmentForm({ projectId, packageId, objective, statuses, onSaved, onCancel }) {
  const { text, t } = useAuditText()
  const [status, setStatus] = useState(statuses[0]?.key || '')
  const [note, setNote] = useState('')
  const [fileId, setFileId] = useState('')
  const [clearanceLevel, setClearance] = useState(1)
  const action = useAuditAction()
  const loadFiles = useCallback(() => listDocuments(projectId), [projectId])
  const files = useAuditRead(loadFiles)

  function submit(event) {
    event.preventDefault()
    if (!status || note.trim().length < 3) return
    action.run(
      () =>
        addAuditAssessment(
          projectId,
          objective.key,
          { status, note: note.trim(), fileId: fileId || null, clearanceLevel },
          packageId,
        ),
      onSaved,
    )
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-md border border-ui-line p-3">
      <label className={fieldStyle}>
        {text('status')}
        <Select value={status} onChange={(event) => setStatus(event.target.value)}>
          {statuses.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {text(`result.${entry.key}`)}
            </option>
          ))}
        </Select>
      </label>
      <ReasonInput value={note} onChange={setNote} />
      <label className={fieldStyle}>
        {text('assessment.file')}
        <Select value={fileId} onChange={(event) => setFileId(event.target.value)}>
          <option value="">{text('assessment.noFile')}</option>
          {(files.data || []).map((file) => (
            <option key={file.id} value={file.id}>
              {libraryFile(file, t).fileName}
            </option>
          ))}
        </Select>
      </label>
      <AuditReadState resource={files} />
      <label className={fieldStyle}>
        {text('clearance')}
        <Select
          value={clearanceLevel}
          onChange={(event) => setClearance(Number(event.target.value))}
        >
          {CLEARANCE_LEVELS.map((level) => (
            <option key={level} value={level}>
              {clearanceDisplay(level, t)}
            </option>
          ))}
        </Select>
      </label>
      <AuditError error={action.error} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="primary"
          loading={action.busy}
          disabled={!status || note.trim().length < 3}
        >
          {text('save')}
        </Button>
        <Button onClick={onCancel} disabled={action.busy}>
          {text('cancel')}
        </Button>
      </div>
    </form>
  )
}

function AssessmentDialog({ projectId, packageId, objective, canEdit, statuses, onClose }) {
  const { text, lang } = useAuditText()
  const [adding, setAdding] = useState(false)
  const load = useCallback(
    async (signal) => (await listAuditAssessments(projectId, objective.key, signal)).data,
    [projectId, objective.key],
  )
  const history = useAuditRead(load)
  return (
    <Modal
      open
      onClose={onClose}
      title={text('assessment.history')}
      subtitle={objective.summary}
      persistent={adding}
    >
      <div className="space-y-3">
        {packageId && <p className="text-sm text-ui-text-2">{text('assessment.next')}</p>}
        {canEdit && !adding && (
          <Button onClick={() => setAdding(true)}>{text('assessment.add')}</Button>
        )}
        {adding && (
          <AssessmentForm
            projectId={projectId}
            packageId={packageId}
            objective={objective}
            statuses={statuses}
            onSaved={() => {
              setAdding(false)
              history.reload()
            }}
            onCancel={() => setAdding(false)}
          />
        )}
        <AuditReadState resource={history} />
        {history.data && !history.data.length && (
          <p className="text-sm text-ui-text-3">{text('assessment.empty')}</p>
        )}
        <ul className="space-y-2">
          {(history.data || []).map((entry) => (
            <li key={entry.id} className="rounded-md border border-ui-line p-2">
              <div className="flex flex-wrap items-center gap-2">
                <Result status={entry.status} />
                <Classification level={entry.clearanceLevel} />
                <span className="text-xs text-ui-text-3">
                  {[entry.assessedByName, formatPackageDate(entry.createdAt, lang)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{entry.note}</p>
              {entry.fileId && (
                <p className="mt-1 text-xs text-ui-text-3">{text('assessment.file')}</p>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}

function missingHref(projectId, missing, app, baselines) {
  if (!missing.id) return null
  if (missing.entityType === 'baseline') {
    const baseline = baselines?.find((entry) => entry.id === missing.id)
    if (!baseline?.documentId) return null
    const params = new URLSearchParams({ doc: baseline.documentId, baselineId: baseline.id })
    return `${projectPath(projectId, 'spec-baselines')}?${params}`
  }
  if (missing.entityType === 'requirement' || missing.entityType === 'testcase') {
    const isRequirement = missing.entityType === 'requirement'
    const row = (isRequirement ? app?.requirements : app?.testCases)?.find(
      (entry) => entry.id === missing.id,
    )
    if (!row?.type) return null
    const page = componentKeyOf(isRequirement ? 'requirement' : 'test', row.type)
    return `${projectPath(projectId, page)}?${new URLSearchParams({ item: missing.id })}`
  }
  return null
}

function ObjectiveDetails({ objective, checks, projectId, app, baselines, onHistory }) {
  const { text, lang } = useAuditText()
  const totalMissing = objective.checks.reduce((total, check) => total + check.missingCount, 0)
  return (
    <details className="space-y-2">
      <summary className="ui-focus cursor-pointer rounded text-sm font-medium">
        {objective.summary}
      </summary>
      <div className="space-y-3 text-sm">
        {objective.checks.length > 0 && (
          <ul className="space-y-2 rounded-md border border-ui-line p-2">
            {objective.checks.map((check) => (
              <li key={check.kind}>
                <div className="flex flex-wrap items-center gap-2">
                  <span>{check.label}</span>
                  <Result status={check.status} />
                  <Basis value={check.basis} />
                  <span className="text-xs text-ui-text-3">
                    {formatPackageDate(check.at, lang)}
                  </span>
                </div>
                {checks?.[check.kind]?.hidden > 0 && (
                  <span>{text('objective.hidden', { n: checks[check.kind].hidden })}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {objective.missing.length > 0 && (
          <section>
            <h3 className="font-medium">{text('objective.missing')}</h3>
            {totalMissing > objective.missing.length && (
              <p className="text-xs text-ui-text-3">
                {text('objective.missingShown', {
                  shown: objective.missing.length,
                  total: totalMissing,
                })}
              </p>
            )}
            <ul className="list-disc space-y-1 pl-5">
              {objective.missing.map((entry, index) => {
                if (entry.redacted) return <li key={index}>{text('objective.redacted')}</li>
                const href = missingHref(projectId, entry, app, baselines)
                const title =
                  [entry.code, entry.title].filter(Boolean).join(' · ') ||
                  text('objective.redacted')
                return (
                  <li key={index} className="break-words">
                    {href ? (
                      <Link className={linkStyle} to={href}>
                        {title}
                      </Link>
                    ) : (
                      title
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )}
        {objective.evidence.length > 0 && (
          <section>
            <h3 className="font-medium">{text('objective.evidence')}</h3>
            <ul className="space-y-1">
              {objective.evidence.map((entry) => (
                <li key={entry.key}>
                  <span>{entry.label}</span>
                  {entry.files.map((file) => (
                    <code key={file} className="block break-all text-xs">
                      {file}
                    </code>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        )}
        {objective.assessment && (
          <section>
            <h3 className="font-medium">{text('assessment.recorded')}</h3>
            <p className="whitespace-pre-wrap break-words">{objective.assessment.note}</p>
          </section>
        )}
        <Button size="sm" onClick={onHistory}>
          {text('assessment.history')}
        </Button>
      </div>
    </details>
  )
}

export function PackageObjectives({ projectId, packageId, evidence, baselines, app }) {
  const { text, lang } = useAuditText()
  const [reviewing, setReviewing] = useState(null)
  const catalog = useCatalog(projectId)
  if (!evidence?.objectives?.length)
    return <p className="text-sm text-ui-text-3">{text('objectivesEmpty')}</p>

  return (
    <div className="space-y-3">
      {evidence.notice && lang === 'tr' && (
        <p className="text-sm text-ui-text-3">{evidence.notice}</p>
      )}
      {evidence.level && (
        <div className="text-sm">
          {text('level')} · {evidence.level}
        </div>
      )}
      <div className="overflow-x-auto rounded-md border border-ui-line">
        <table className="w-full table-fixed text-sm">
          <caption className="sr-only">{text('objectives')}</caption>
          <thead className="bg-ui-surface-2">
            <tr>
              <th className={`${cell} w-24`}>
                {text('objective.table')} / {text('objective.row')}
              </th>
              <th className={cell}>{text('objective')}</th>
              <th className={`${cell} w-24`}>{text('objective.levels')}</th>
              <th className={`${cell} w-44`}>{text('objective.auto')}</th>
              <th className={`${cell} w-44`}>{text('objective.effective')}</th>
            </tr>
          </thead>
          <tbody>
            {evidence.objectives.map((objective) => (
              <tr key={objective.key}>
                <td className={`${cell} break-words`}>
                  {[objective.tableRef, objective.rowRef].filter(Boolean).join(' / ')}
                </td>
                <td className={`${cell} min-w-72 break-words`}>
                  <ObjectiveDetails
                    objective={objective}
                    checks={evidence.checks}
                    projectId={projectId}
                    app={app}
                    baselines={baselines}
                    onHistory={() => setReviewing(objective)}
                  />
                </td>
                <td className={`${cell} break-words`}>{objective.levels.join(', ') || '—'}</td>
                <td className={cell}>
                  <Result status={objective.status} />
                  {Number.isFinite(objective.ratio) && (
                    <div className="mt-1 flex items-center gap-2">
                      <progress
                        aria-label={text('objective.ratio')}
                        className="ot-cubuk w-16"
                        max={1}
                        value={objective.ratio}
                      />
                      <span className="text-xs">
                        {formatPercent(Math.round(objective.ratio * 100))}
                      </span>
                    </div>
                  )}
                </td>
                <td className={cell}>
                  <Result status={objective.effectiveStatus} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {reviewing && (
        <AssessmentDialog
          key={reviewing.key}
          objective={reviewing}
          projectId={projectId}
          packageId={packageId}
          canEdit={
            catalog.data?.canEdit &&
            catalog.data.objectives.some((objective) => objective.key === reviewing.key)
          }
          statuses={catalog.data?.assessmentStatuses || []}
          onClose={() => setReviewing(null)}
        />
      )}
    </div>
  )
}
