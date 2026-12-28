import Mark from '../../components/common/Mark.jsx'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/index.js'
import {
  analyseScenario,
  discardScenario,
  getScenario,
  getScenarioTargetField,
  saveScenarioPlan,
} from '../../services/whatIfService.js'
import { confirmLeave } from '../../utils/unsavedChanges.js'
import { useDraftGuard, useRead, useWrite } from './whatIfRequests.js'
import { errorText } from './whatIfText.js'

import WhatIfAnalysisPanel from './WhatIfAnalysisPanel.jsx'
import WhatIfValueInput from './WhatIfValueInput.jsx'
import TargetPicker from './WhatIfTargetPicker.jsx'
import WhatIfStructureEditor from './WhatIfStructureEditor.jsx'
import WhatIfStructureSummary from './WhatIfStructureSummary.jsx'
import {
  capabilitiesOf,
  isStructural,
  localOutputs,
  referenceLabel,
} from './whatIfStructureModel.js'
import { field, ReadStatus } from './whatIfUi.jsx'
import {
  displayField,
  draftOf,
  entityKey,
  fieldLabel,
  proposedValue,
  sameValue,
  supportedTargets,
  targetFields,
  validAttributeKey,
} from './whatIfFields.js'

function Editor({ pid, row, t, reload, back, selectedAnalysis, selectAnalysis }) {
  const [mode, setMode] = useState(null)
  const [selected, setSelected] = useState(null)
  const [draft, setDraft] = useState(null)
  const [choice, setChoice] = useState('')
  const [attribute, setAttribute] = useState('')
  const [rebasedVersion, setRebasedVersion] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const [dragged, setDragged] = useState(null)
  const { saving, write } = useWrite((failure) => {
    setError(failure)
    if ([401, 403, 404].includes(failure?.status)) reload()
  })
  const discardable = row.allowedActions?.includes('discard')
  const caps = row.capabilities
  const structure = capabilitiesOf(caps)
  const standalone = caps?.targetScope === 'standalone'
  const entities = supportedTargets(caps)
  const ops = row.operations || []
  const fieldOperation = (op) =>
    Boolean(op.target && op.field && ['edit', 'clause_change'].includes(op.kind))
  const understood = ops.every((op) => isStructural(op) || fieldOperation(op))
  const editable = understood && row.allowedActions?.includes('edit')
  const editing = typeof mode === 'number' ? ops[mode] : null
  const activeStructure = isStructural(editing) ? editing : null
  const active = editing && !activeStructure ? editing : null
  const structuralEditor = structure && (mode === 'structure' || activeStructure)
  const targets = row.targets || {}
  const target =
    active?.target ||
    (selected && {
      entityType: selected.entity,
      entityId: selected.id,
      baseVersion: selected.version,
    })
  const live = active ? row.targets?.[entityKey(active.target)] : selected
  const choices = selected ? targetFields(caps, selected.entity, selected.kind) : []
  if (caps?.customAttributes === true && selected && selected.entity !== 'documentNode')
    choices.push({ kind: 'edit', field: 'attribute' })
  const optionKey = (option) => `${option.kind}:${option.field}`
  const option = choices.find((entry) => optionKey(entry) === choice) || choices[0]
  const fieldName =
    active?.field ||
    (option?.field === 'attribute'
      ? validAttributeKey(attribute)
        ? `attributes.${attribute}`
        : null
      : option?.field)
  const targetEntity = target?.entityType
  const targetId = target?.entityId
  const loadValue = useCallback(
    (signal) => getScenarioTargetField(pid, targetEntity, targetId, fieldName, signal),
    [pid, targetEntity, targetId, fieldName],
  )
  const requiresGuardedValue = Boolean(targetId && fieldName && !standalone)
  const currentValue = useRead(requiresGuardedValue ? loadValue : null)
  const returned = currentValue.data
  const detail =
    requiresGuardedValue &&
    returned?.id === targetId &&
    returned.field === fieldName &&
    Number.isInteger(returned.version) &&
    returned.version > 0 &&
    returned.version <= 2_147_483_647 &&
    Object.hasOwn(returned, 'value') &&
    returned.value !== undefined
      ? returned
      : null
  const valueStatus =
    requiresGuardedValue && !currentValue.loading && !currentValue.error && !detail
      ? { ...currentValue, error: { status: 404 } }
      : currentValue
  const liveValue = detail
    ? detail.value
    : standalone && fieldName === 'title'
      ? live?.title
      : undefined
  const liveVersion = detail?.version ?? live?.version
  const stale = Boolean(liveVersion && target && liveVersion !== target.baseVersion)
  const rebase = stale && rebasedVersion === liveVersion
  const canRebase = Boolean(liveVersion && (standalone ? live : detail))
  const preceding =
    mode === 'add' && target
      ? ops.findLast((op) => entityKey(op.target) === entityKey(target) && op.field === fieldName)
      : null
  const startingValue = preceding ? preceding.proposedValue : liveValue
  const raw = draft ?? (active ? draftOf(fieldName, active.proposedValue) : '')
  const proposed = proposedValue(fieldName, raw)
  const dirty = Boolean(reason || rebase || draft !== null)
  useDraftGuard(dirty)
  const formRef = useRef(null)
  const focusId = useId()
  const opener = useRef(null)
  const replacement = useRef(null)
  useLayoutEffect(
    () => () => {
      replacement.current = null
    },
    [],
  )
  useEffect(() => {
    if (mode !== null) {
      formRef.current?.focus()
    } else if (opener.current) {
      document.getElementById(opener.current)?.focus()
      opener.current = null
    }
  }, [mode])
  const openForm = (next) => {
    opener.current = `${focusId}-${next}`
    setMode(next)
  }
  const code = (op, index) => {
    if (isStructural(op))
      return op.kind === 'add'
        ? op.fields?.title
        : referenceLabel(op.target || op.from, targets, localOutputs(ops.slice(0, index)), t)
    return op.target
      ? targets[entityKey(op.target)]?.code || t[op.target.entityType]
      : t.unsupportedOperation
  }
  const canEditOperation = (op) => {
    if (isStructural(op)) return structure?.kinds.includes(op.kind)
    return fieldOperation(op)
  }
  const resetField = () => {
    setDraft(null)
    setRebasedVersion(null)
  }
  const setTarget = (item) => {
    setSelected(item)
    setChoice('')
    setAttribute('')
    resetField()
  }
  const replace = (apply) => {
    if (replacement.current) return
    if (!dirty) {
      apply()
      return
    }
    const pending = {}
    replacement.current = pending
    confirmLeave().then((allowed) => {
      if (replacement.current !== pending) return
      replacement.current = null
      if (allowed) apply()
    })
  }
  const choose = (item) => {
    if (item?.id !== selected?.id || item?.entity !== selected?.entity)
      replace(() => setTarget(item))
  }
  const reset = () => {
    replacement.current = null
    setMode(null)
    setTarget(null)
    setReason('')
    setError(null)
  }
  const valid = Boolean(
    target &&
    fieldName &&
    proposed.valid &&
    (standalone || detail) &&
    (!stale || (canRebase && rebase)) &&
    (active
      ? rebase || !sameValue(active.proposedValue, proposed.value)
      : draft !== null && !sameValue(startingValue, proposed.value)),
  )
  function save(operations) {
    setError(null)
    write(
      (signal, actor) => saveScenarioPlan(pid, row.id, row.version, operations, signal, actor),
      () => {
        reset()
        reload()
      },
    )
  }
  function move(from, to) {
    if (from === to || from == null || !ops[from] || !ops[to]) return
    const ordered = ops.slice()
    ordered.splice(to, 0, ordered.splice(from, 1)[0])
    save(ordered)
  }
  function submit(e) {
    e.preventDefault()
    if (!valid || !editable || replacement.current) return
    const targetRef = rebase ? { ...target, baseVersion: liveVersion } : target
    if (mode === 'add')
      save([
        ...ops,
        { kind: option.kind, field: fieldName, proposedValue: proposed.value, target: targetRef },
      ])
    else if (active)
      save(
        ops.map((op, i) =>
          i === mode ? { ...op, proposedValue: proposed.value, target: targetRef } : op,
        ),
      )
  }
  function runAnalysis() {
    if (!row.allowedActions?.includes('analyse') || !ops.length || mode !== null) return
    setError(null)
    write(
      (signal, actor) => analyseScenario(pid, row.id, row.version, signal, actor),
      (analysis) => {
        selectAnalysis(analysis.id)
        reload()
      },
    )
  }
  const valueHeading = fieldName === 'title' ? t.proposed : t.proposedValue
  const currentHeading = fieldName === 'title' ? t.original : t.currentValue
  const priorHeading = fieldName === 'title' ? t.planned : t.precedingValue
  return (
    <article className="min-w-0 space-y-4" aria-busy={saving}>
      <header>
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="font-mono">{row.code}</span>
          <h2 className="break-words text-xl font-semibold">{row.name}</h2>
        </div>
        <p className="text-sm text-ui-text-3">
          {t[row.visibility]} · {t[row.status] || row.status} · {t.version} {row.planVersion}
        </p>
        {row.description && (
          <p className="mt-2 whitespace-pre-wrap break-words">{row.description}</p>
        )}
      </header>
      <h3 className="font-semibold">{standalone ? t.ops : t.planOperations}</h3>
      {ops.length === 0 && <p>{standalone ? t.noOps : t.noOperations}</p>}
      <ol className="space-y-2">
        {ops.map((op, i) => (
          <li
            key={op.operationId}
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-ui-line p-3"
            draggable={editable && mode === null && !saving}
            onDragStart={() => setDragged(i)}
            onDragEnd={() => setDragged(null)}
            onDragOver={(e) => {
              if (dragged !== null) e.preventDefault()
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (editable && mode === null && !saving) move(dragged, i)
              setDragged(null)
            }}
          >
            <div className="min-w-0">
              <div className="text-sm">
                {i + 1}. <span className="font-mono">{code(op, i)}</span>
                {Number.isInteger(op.target?.baseVersion) &&
                  ` · ${t.base} ${op.target.baseVersion}`}
              </div>
              {isStructural(op) ? (
                <WhatIfStructureSummary
                  operation={op}
                  targets={targets}
                  localRows={localOutputs(ops.slice(0, i))}
                  t={t}
                />
              ) : fieldOperation(op) ? (
                <>
                  {!standalone && (
                    <p className="mt-1 text-sm text-ui-text-3">{fieldLabel(op.field, t)}</p>
                  )}
                  <div className="whitespace-pre-wrap break-words font-medium">
                    {displayField(op.field, op.proposedValue, t)}
                  </div>
                </>
              ) : (
                <p>{t.unsupportedOperation}</p>
              )}
            </div>
            {editable && mode === null && (
              <div className="flex flex-wrap gap-1">
                {canEditOperation(op) && (
                  <Button
                    size="sm"
                    disabled={saving}
                    id={`${focusId}-${i}`}
                    onClick={() => {
                      openForm(i)
                      resetField()
                      setError(null)
                    }}
                  >
                    {standalone
                      ? t.edit
                      : isStructural(op)
                        ? t.editStructureOperation
                        : t.editOperation}
                  </Button>
                )}
                <Button
                  size="sm"
                  aria-label={`${t.up}: ${code(op, i)}`}
                  disabled={saving || i === 0}
                  onClick={() => move(i, i - 1)}
                >
                  <Mark>↑</Mark>
                </Button>
                <Button
                  size="sm"
                  aria-label={`${t.down}: ${code(op, i)}`}
                  disabled={saving || i === ops.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <Mark>↓</Mark>
                </Button>
                <Button
                  disabled={saving}
                  size="sm"
                  onClick={() => save(ops.filter((_, index) => i !== index))}
                >
                  {t.remove}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ol>
      {mode === null && (editable || discardable) && (
        <div className="flex flex-wrap gap-2">
          {editable && entities.length > 0 && (
            <Button
              variant="primary"
              id={`${focusId}-add`}
              disabled={saving || ops.length >= 100}
              onClick={() => openForm('add')}
            >
              {standalone ? t.add : t.addOperation}
            </Button>
          )}
          {editable && structure?.kinds.length > 0 && (
            <Button
              id={`${focusId}-structure`}
              disabled={saving || ops.length >= 100}
              onClick={() => openForm('structure')}
            >
              {t.addStructureOperation}
            </Button>
          )}
          {discardable && (
            <Button id={`${focusId}-discard`} disabled={saving} onClick={() => openForm('discard')}>
              {t.discard}
            </Button>
          )}
        </div>
      )}
      {structuralEditor && (
        <WhatIfStructureEditor
          pid={pid}
          t={t}
          caps={structure}
          operation={activeStructure}
          targets={targets}
          localRows={localOutputs(activeStructure ? ops.slice(0, mode) : ops)}
          saving={saving}
          formRef={formRef}
          onCancel={reset}
          onSave={(op) =>
            save(
              activeStructure ? ops.map((old, index) => (index === mode ? op : old)) : [...ops, op],
            )
          }
        />
      )}
      {(mode === 'add' || active) && (
        <form
          ref={formRef}
          tabIndex={-1}
          aria-label={mode === 'add' ? t.addOperation : t.editOperation}
          onSubmit={submit}
          className="ui-focus min-w-0 space-y-3 rounded border border-ui-line p-3"
        >
          {mode === 'add' && (
            <>
              <p>{standalone ? t.scope : t.readableScope}</p>
              <TargetPicker
                pid={pid}
                t={t}
                disabled={saving}
                selected={selected}
                choose={choose}
                entities={entities}
              />
              {selected && !standalone && (
                <label className="block">
                  {t.scenarioField}
                  <select
                    className={field}
                    value={option ? optionKey(option) : ''}
                    disabled={saving}
                    onChange={(e) => {
                      const value = e.target.value
                      if (option && value === optionKey(option)) return
                      replace(() => {
                        setChoice(value)
                        setAttribute('')
                        resetField()
                      })
                    }}
                  >
                    {!option && <option value="">{t.selectField}</option>}
                    {choices.map((entry) => (
                      <option key={optionKey(entry)} value={optionKey(entry)}>
                        {entry.kind === 'clause_change'
                          ? t.clauseChange
                          : fieldLabel(entry.field, t)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {option?.field === 'attribute' && (
                <label className="block">
                  {t.attributeKey}
                  <input
                    className={field}
                    value={attribute}
                    maxLength={64}
                    disabled={saving}
                    onChange={(e) => {
                      const value = e.target.value
                      if (value === attribute) return
                      replace(() => {
                        setAttribute(value)
                        resetField()
                      })
                    }}
                  />
                </label>
              )}
            </>
          )}
          <ReadStatus resource={valueStatus} t={t} />
          {fieldName && (
            <>
              {preceding && (
                <p className="whitespace-pre-wrap break-words">
                  {priorHeading}: {displayField(fieldName, startingValue, t)}
                </p>
              )}
              {(!preceding || stale) && liveValue !== undefined && (
                <p className="whitespace-pre-wrap break-words">
                  {currentHeading}: {displayField(fieldName, liveValue, t)}
                </p>
              )}
              {stale && (
                <label className="block">
                  <input
                    type="checkbox"
                    checked={rebase}
                    disabled={saving || !canRebase}
                    onChange={(e) => setRebasedVersion(e.target.checked ? liveVersion : null)}
                  />{' '}
                  {t.rebase} ({target.baseVersion} → {liveVersion})
                </label>
              )}
              <WhatIfValueInput
                name={fieldName}
                value={raw}
                onChange={setDraft}
                disabled={saving}
                title={valueHeading}
                t={t}
              />
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" type="submit" disabled={saving || !valid}>
              {standalone ? t.save : t.saveOperation}
            </Button>
            <Button disabled={saving} onClick={reset}>
              {t.cancel}
            </Button>
          </div>
        </form>
      )}
      {mode === 'discard' && (
        <form
          ref={formRef}
          tabIndex={-1}
          className="ui-focus space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            write(
              (signal, actor) => discardScenario(pid, row.id, row.version, reason, signal, actor),
              () => {
                reset()
                reload()
              },
            )
          }}
        >
          <label>
            {t.reason}
            <input
              className={field}
              value={reason}
              maxLength={2000}
              disabled={saving}
              required
              minLength={3}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button type="submit" disabled={saving || reason.trim().length < 3}>
              {t.confirm}
            </Button>
            <Button disabled={saving} onClick={reset}>
              {t.cancel}
            </Button>
          </div>
        </form>
      )}
      {error && (
        <div role="alert">
          {errorText(error, t)}{' '}
          {error.status === 409 && <Button onClick={reload}>{t.reload}</Button>}
        </div>
      )}
      {caps?.analyse === true && (
        <WhatIfAnalysisPanel
          pid={pid}
          row={row}
          t={t}
          disabled={saving || mode !== null || ops.length === 0}
          onRun={runAnalysis}
          selected={selectedAnalysis}
          onSelect={selectAnalysis}
          onConverted={reload}
        />
      )}
      <Button disabled={saving} onClick={back}>
        {t.back}
      </Button>
    </article>
  )
}

export default function WhatIfPlan({ pid, id, t, back }) {
  const [selectedAnalysis, selectAnalysis] = useState('')
  const load = useCallback((signal) => getScenario(pid, id, signal), [pid, id])
  const resource = useRead(load)
  if (!resource.data)
    return (
      <>
        <ReadStatus resource={resource} t={t} />
        <Button onClick={back}>{t.back}</Button>
      </>
    )
  return (
    <Editor
      key={`${resource.data.id}:${resource.data.version}`}
      pid={pid}
      row={resource.data}
      t={t}
      reload={resource.reload}
      back={back}
      selectedAnalysis={selectedAnalysis}
      selectAnalysis={selectAnalysis}
    />
  )
}
