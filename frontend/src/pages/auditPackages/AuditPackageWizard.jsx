import { useCallback, useState } from 'react'
import { Badge, Button, Input, Select } from '../../components/ui/index.js'
import { listDocBaselines } from '../../services/docBaselineService.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import {
  createAuditPackage,
  getAuditObjectives,
  preflightAuditPackage,
} from '../../services/auditPackageService.js'
import { useAuditAction, useAuditRead } from './auditPackageResources.js'
import {
  AuditError,
  AuditReadState,
  BaselineCards,
  Basis,
  Classification,
  WarningList,
  formatBytes,
  knownText,
  useAuditText,
} from './AuditPackageParts.jsx'

const flags = [
  'includeHtml',
  'includeAttachments',
  'includeDefects',
  'includeRedline',
  'includeChangeRequests',
  'includeQuality',
  'includeHazards',
  'includeAuditTrail',
]
const defaultOptions = {
  ...Object.fromEntries(flags.map((flag) => [flag, true])),
  attachmentMaxMb: 25,
  auditTrailLimit: 5000,
  template: 'auto',
  level: '',
}
const labelStyle = 'flex min-w-0 flex-col gap-1 text-sm font-medium'

const scopeOf = (baseline) =>
  baseline.documentIds?.length ? baseline.documentIds : [baseline.documentId]
const baselineName = (baseline) =>
  [baseline.name, baseline.versionLabel].filter(Boolean).join(' · ')

function BaselinePicker({ projectId, docId, initialBaselineId, selected, onAdd }) {
  const { text } = useAuditText()
  const [pick, setPick] = useState(initialBaselineId || '')
  const load = useCallback(
    async () => (await listDocBaselines(projectId, docId)).data,
    [projectId, docId],
  )
  const baselines = useAuditRead(load)
  const rows = (baselines.data || []).filter(
    (baseline) => baseline.isBaseline && baseline.scope === 'document',
  )
  const covered = new Set(selected.flatMap(scopeOf))
  const unavailable = (baseline) =>
    selected.length >= 10 || scopeOf(baseline).some((id) => covered.has(id))
  const chosen = rows.find((baseline) => baseline.id === pick)

  function add() {
    if (!chosen || unavailable(chosen)) return
    const previousOptions = rows.filter(
      (other) =>
        other.id !== chosen.id &&
        scopeOf(other).includes(chosen.documentId) &&
        Date.parse(other.createdAt) < Date.parse(chosen.createdAt),
    )
    onAdd({ ...chosen, previousOptions })
    setPick('')
  }

  return (
    <div className="min-w-0 space-y-1">
      <AuditReadState resource={baselines} />
      {baselines.data && !rows.length && (
        <p className="text-xs text-ui-text-3">{text('noBaselines')}</p>
      )}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <label className={`${labelStyle} flex-1`}>
            {text('selectBaseline')}
            <Select value={chosen ? pick : ''} onChange={(event) => setPick(event.target.value)}>
              <option value="">{text('selectBaseline')}</option>
              {rows.map((baseline) => (
                <option key={baseline.id} value={baseline.id} disabled={unavailable(baseline)}>
                  {baselineName(baseline)}
                </option>
              ))}
            </Select>
          </label>
          <Button onClick={add} disabled={!chosen || unavailable(chosen)}>
            {text('addBaseline')}
          </Button>
        </div>
      )}
    </div>
  )
}

function PlannedFileTree({ files }) {
  const folders = new Map()
  for (const file of files) {
    const slash = file.path.lastIndexOf('/')
    const folder = file.path.slice(0, Math.max(0, slash))
    if (!folders.has(folder)) folders.set(folder, [])
    folders.get(folder).push({ ...file, name: file.path.slice(slash + 1) })
  }

  const details = (entries) => (
    <ul className="space-y-1">
      {entries.map((file, index) => (
        <li key={`${file.path}:${index}`} className="flex flex-wrap items-center gap-2">
          <code className="break-all text-xs">{file.name}</code>
          <Basis value={file.basis} />
        </li>
      ))}
    </ul>
  )

  return (
    <ul className="space-y-2 rounded-md border border-ui-line p-3">
      {[...folders].map(([folder, entries]) => (
        <li key={folder}>
          {folder ? (
            <details open>
              <summary className="ui-focus cursor-pointer break-all font-mono text-xs font-medium">
                {folder}/
              </summary>
              <div className="mt-1 border-l border-ui-line pl-3">{details(entries)}</div>
            </details>
          ) : (
            details(entries)
          )}
        </li>
      ))}
    </ul>
  )
}

function PreflightPlan({ plan }) {
  const { text, lang } = useAuditText()
  return (
    <section
      className="min-w-0 space-y-3 rounded-lg border border-ui-line p-4"
      aria-label={text('preflightResult')}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{text('preflightResult')}</h2>
        <Classification level={plan.clearanceLevel} />
        <span className="text-sm">
          {text('estimate', {
            size: formatBytes(plan.estimatedBytes, lang),
            max: formatBytes(plan.maxBytes, lang),
          })}
        </span>
      </div>
      <BaselineCards baselines={plan.baselines} />
      <dl className="flex flex-wrap gap-2">
        {Object.entries(plan.counts || {}).map(([key, count]) => (
          <div key={key} className="rounded bg-ui-surface-2 px-2.5 py-1.5 text-sm">
            <dt className="text-ui-text-3">{knownText(text, `count.${key}`, key)}</dt>
            <dd className="font-semibold">{count}</dd>
          </div>
        ))}
      </dl>
      {plan.files?.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-semibold">{text('plannedFiles')}</h3>
          <PlannedFileTree files={plan.files} />
        </section>
      )}
      {plan.attachments?.skipped?.length > 0 && (
        <section>
          <h3 className="font-semibold">{text('skippedAttachments')}</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            {plan.attachments.skipped.map((attachment, index) => (
              <li key={attachment.attachmentId || index} className="break-words">
                {attachment.fileName && `${attachment.fileName} · `}
                {knownText(text, `attachment.${attachment.code}`, text('error.generic'))}
              </li>
            ))}
          </ul>
        </section>
      )}
      <WarningList warnings={plan.warnings} />
    </section>
  )
}

export default function AuditPackageWizard({
  projectId,
  initialDocId,
  initialBaselineId,
  onCreated,
  onCancel,
}) {
  const { text, lang } = useAuditText()
  const [docId, setDocId] = useState(initialDocId || '')
  const [title, setTitle] = useState('')
  const [selected, setSelected] = useState([])
  const [previous, setPrevious] = useState('')
  const [options, setOptions] = useState(() => ({ ...defaultOptions, lang }))
  const [preflight, setPreflight] = useState(null)
  const action = useAuditAction()

  const loadDocs = useCallback(async () => (await listSpecDocuments(projectId)).data, [projectId])
  const loadCatalog = useCallback((signal) => getAuditObjectives(projectId, signal), [projectId])
  const docs = useAuditRead(loadDocs)
  const catalog = useAuditRead(loadCatalog)
  const selectedDoc = docs.data?.find((doc) => doc.id === docId)
  const levels = catalog.data?.levels || []
  const suggestions = catalog.data?.suggestedLevels || []
  const { attachmentMaxMb, auditTrailLimit, ...packageOptions } = options
  const attachmentLimit = Number(attachmentMaxMb)
  const validAttachments =
    !options.includeAttachments || (attachmentLimit > 0 && attachmentLimit <= 100)
  const body = {
    baselineIds: selected.map((baseline) => baseline.id),
    title: title.trim(),
    previousBaselineId: selected.length === 1 ? previous || null : null,
    options: {
      ...packageOptions,
      level: options.level || null,
      ...(options.includeAttachments ? { attachmentMaxMb: attachmentLimit } : {}),
      ...(options.includeAuditTrail ? { auditTrailLimit: Number(auditTrailLimit) } : {}),
    },
  }
  const planKey = JSON.stringify(body)
  const plan = preflight?.key === planKey ? preflight.plan : null

  function updateOption(key, value) {
    setOptions((current) => ({ ...current, [key]: value }))
    setPreflight(null)
    action.clear()
  }

  function changeSelection(next) {
    setSelected(next)
    setPrevious('')
    setPreflight(null)
    action.clear()
  }

  function handlePreflight(event) {
    event.preventDefault()
    if (!selected.length || !validAttachments) return
    setPreflight(null)
    action.run(
      () => preflightAuditPackage(projectId, body),
      (next) => setPreflight({ key: planKey, plan: next }),
    )
  }

  function create() {
    if (!plan?.canCreate) return
    setPreflight(null)
    action.run(() => createAuditPackage(projectId, body), onCreated)
  }

  return (
    <>
      <form className="space-y-3 rounded-lg border border-ui-line p-4" onSubmit={handlePreflight}>
        <fieldset className="min-w-0 space-y-3" disabled={action.busy}>
          <label className={labelStyle}>
            {text('name')}
            <Input
              value={title}
              maxLength={200}
              onChange={(event) => {
                setTitle(event.target.value)
                setPreflight(null)
                action.clear()
              }}
            />
          </label>
          <div className="grid gap-2 md:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className={labelStyle}>
                {text('document')}
                <Select
                  value={selectedDoc?.id || ''}
                  onChange={(event) => setDocId(event.target.value)}
                >
                  <option value="">{text('selectDocument')}</option>
                  {(docs.data || []).map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {[doc.code, doc.title].filter(Boolean).join(' · ')}
                    </option>
                  ))}
                </Select>
              </label>
              <AuditReadState resource={docs} />
            </div>
            {selectedDoc && (
              <BaselinePicker
                key={docId}
                projectId={projectId}
                docId={docId}
                initialBaselineId={docId === initialDocId ? initialBaselineId : ''}
                selected={selected}
                onAdd={(baseline) => changeSelection([...selected, baseline])}
              />
            )}
          </div>
          <section>
            <h2 className="text-sm font-semibold">{text('selected', { n: selected.length })}</h2>
            {selected.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2">
                {selected.map((baseline) => (
                  <li
                    key={baseline.id}
                    className="flex max-w-full items-center gap-2 rounded border border-ui-line px-2 py-1"
                  >
                    <span className="break-words text-sm">{baselineName(baseline)}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${text('remove')} ${baselineName(baseline)}`}
                      onClick={() =>
                        changeSelection(selected.filter((row) => row.id !== baseline.id))
                      }
                    >
                      {text('remove')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <AuditReadState resource={catalog} />
          <div className="grid gap-3 md:grid-cols-2">
            <label className={labelStyle}>
              {text('level')}
              <Select
                value={options.level}
                onChange={(event) => updateOption('level', event.target.value)}
              >
                <option value="">{text('levelNone')}</option>
                {[...new Set([...levels, ...suggestions])].map((level) => (
                  <option key={level}>{level}</option>
                ))}
              </Select>
              {suggestions.length > 0 && (
                <span className="text-xs text-ui-text-3">
                  {text('suggestions', { levels: suggestions.join(', ') })}
                </span>
              )}
            </label>
            {selected.length === 1 && (
              <label className={labelStyle}>
                {text('previous')}
                <Select
                  value={previous}
                  onChange={(event) => {
                    setPrevious(event.target.value)
                    setPreflight(null)
                    action.clear()
                  }}
                >
                  <option value="">{text('previous.auto')}</option>
                  {selected[0].previousOptions.map((baseline) => (
                    <option key={baseline.id} value={baseline.id}>
                      {baselineName(baseline)}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
          <details className="space-y-2">
            <summary className="ui-focus w-fit cursor-pointer rounded text-sm font-semibold">
              {text('options')}
            </summary>
            <div className="grid gap-2 border-l border-ui-line pl-3 md:grid-cols-2">
              {flags.map((flag) => (
                <label key={flag} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={options[flag]}
                    onChange={(event) => updateOption(flag, event.target.checked)}
                  />
                  {text(`option.${flag}`)}
                </label>
              ))}
              <label className={labelStyle}>
                {text('template')}
                <Select
                  value={options.template}
                  onChange={(event) => updateOption('template', event.target.value)}
                >
                  {['auto', 'default', 'none'].map((value) => (
                    <option key={value} value={value}>
                      {text(`template.${value}`)}
                    </option>
                  ))}
                </Select>
              </label>
              <label className={labelStyle}>
                {text('lang')}
                <Select
                  value={options.lang}
                  onChange={(event) => updateOption('lang', event.target.value)}
                >
                  <option value="tr">Türkçe</option>
                  <option value="en">English</option>
                </Select>
              </label>
              {options.includeAttachments && (
                <label className={labelStyle}>
                  {text('attachmentMaxMb')}
                  <Input
                    type="number"
                    required
                    step="any"
                    min="0"
                    max="100"
                    value={options.attachmentMaxMb}
                    onChange={(event) => updateOption('attachmentMaxMb', event.target.value)}
                  />
                </label>
              )}
              {options.includeAuditTrail && (
                <label className={labelStyle}>
                  {text('auditTrailLimit')}
                  <Input
                    type="number"
                    required
                    min="1"
                    max="20000"
                    value={options.auditTrailLimit}
                    onChange={(event) => updateOption('auditTrailLimit', event.target.value)}
                  />
                </label>
              )}
            </div>
          </details>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            variant="primary"
            disabled={!selected.length || !validAttachments || action.busy}
          >
            {text('preflight')}
          </Button>
          <Button onClick={onCancel} disabled={action.busy}>
            {text('cancel')}
          </Button>
        </div>
        {action.busy && <Badge role="status">{text('loading')}</Badge>}
      </form>
      <AuditError error={action.error} />
      {action.error?.code === 'PREFLIGHT_BLOCKED' && (
        <WarningList warnings={action.error.data?.warnings} />
      )}
      {plan && (
        <>
          <PreflightPlan plan={plan} />
          <Button variant="primary" disabled={!plan.canCreate || action.busy} onClick={create}>
            {text('new')}
          </Button>
        </>
      )}
    </>
  )
}
