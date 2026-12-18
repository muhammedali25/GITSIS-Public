import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/ui/index.js'
import { useAuth } from '../../context/AuthContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { getScenarioTargetMetadata } from '../../services/whatIfService.js'
import { confirmLeave } from '../../utils/unsavedChanges.js'
import { entityKey, sameValue } from './whatIfFields.js'
import {
  blankStructure,
  planRefKey,
  prepareStructure,
  refsIn,
  structureFieldDraft,
} from './whatIfStructureModel.js'
import { useDraftGuard, useRead } from './whatIfRequests.js'
import { field, ReadStatus } from './whatIfUi.jsx'
import {
  AddStructureFields,
  LocalEditFields,
  ParentReference,
  SplitInputs,
  StructuralReference,
} from './WhatIfStructureFields.jsx'

function draftFrom(operation, caps) {
  if (!operation) return blankStructure(caps.kinds[0], caps)
  if (operation.kind === 'edit')
    return {
      ...operation,
      proposedValue: structureFieldDraft(operation.field, operation.proposedValue),
    }
  if (operation.kind !== 'add') return operation
  return {
    ...operation,
    fields: Object.fromEntries(
      Object.entries(operation.fields).map(([key, value]) => [
        key,
        structureFieldDraft(key, value),
      ]),
    ),
  }
}

function readMatches(row, ref) {
  return (
    row?.entityType === ref.entityType &&
    row.id === ref.entityId &&
    Number.isInteger(row.version) &&
    row.version > 0 &&
    row.version <= 2_147_483_647
  )
}

function RefreshedContext({ t, loading, rebase, setRebase, disabled }) {
  const result = loading.data
  const mismatch = Boolean(result && result.some(({ value, ref }) => !readMatches(value, ref)))
  return (
    <div className="min-w-0 space-y-2 rounded border border-ui-line p-2">
      <ReadStatus resource={loading} t={t} />
      {mismatch && (
        <div role="alert">
          {t.unavailable} <Button onClick={loading.reload}>{t.retry}</Button>
        </div>
      )}
      {result && !mismatch && (
        <>
          <ul className="space-y-1 text-sm">
            {result.map(({ slot, value }) => (
              <li key={slot} className="break-words">
                {t[`ref.${slot}`]} · {value.code} · {value.title} · {t.baseRevision} {value.version}
              </li>
            ))}
          </ul>
          <label className="block">
            <input
              type="checkbox"
              checked={rebase}
              disabled={disabled}
              onChange={(event) => setRebase(event.target.checked)}
            />{' '}
            {t.acceptStructuralRebase}
          </label>
        </>
      )}
    </div>
  )
}

function LinkFields({ draft, caps, context, update, setRef, model, lang }) {
  const { t, disabled } = context
  return (
    <div className="min-w-0 space-y-2">
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        {['from', 'to'].map((slot) => (
          <StructuralReference
            key={slot}
            label={t[`ref.${slot}`]}
            value={draft[slot]}
            entities={caps.entities}
            context={context}
            onChoose={(value, item) => setRef(slot, value, item)}
          />
        ))}
      </div>
      <label className="block">
        {t.structureLinkType}
        <select
          className={field}
          value={draft.type}
          disabled={disabled}
          onChange={(event) => {
            const type = event.target.value
            update((old) => ({ ...old, type, linkId: undefined }))
          }}
        >
          {caps.links.map((type) => (
            <option key={type} value={type}>
              {model.linkName(type, 'forward', lang) || type}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function TargetOperationFields({ draft, caps, context, setRef, update }) {
  const { t, disabled } = context
  const requirement = draft.target?.entityType === 'requirement'
  const entities = draft.kind === 'delete' ? caps.deleteEntities : ['requirement']
  return (
    <div className="min-w-0 space-y-3">
      <StructuralReference
        label={t.target}
        value={draft.target}
        entities={entities}
        purpose={draft.kind === 'delete' ? 'delete' : undefined}
        context={context}
        onChoose={(value, item) => setRef('target', value, item)}
      />
      {draft.kind === 'delete' && draft.target?.entityType === 'documentNode' && (
        <p className="text-sm text-ui-text-2">{t.outlineDeletionScope}</p>
      )}
      {draft.kind === 'delete' && requirement && (
        <>
          <label className="block">
            {t.childPolicy}
            <select
              className={field}
              value={draft.childPolicy || 'reject'}
              disabled={disabled}
              onChange={(event) => {
                const childPolicy = event.target.value
                update((old) => {
                  const { newParent: _unused, ...rest } = old
                  return { ...rest, childPolicy }
                }, Boolean(draft.newParent))
              }}
            >
              <option value="reject">{t.rejectWithChildren}</option>
              <option value="reparent">{t.moveChildren}</option>
              <option value="cascade">{t.cascadeChildren}</option>
            </select>
          </label>
          {draft.childPolicy === 'reparent' && (
            <ParentReference
              value={draft.newParent}
              allowInherit
              context={context}
              onChoose={(value, item) => setRef('newParent', value, item)}
            />
          )}
        </>
      )}
      {draft.kind === 'reparent' && (
        <ParentReference
          value={draft.parent}
          context={context}
          onChoose={(value, item) => setRef('parent', value, item)}
        />
      )}
      {draft.kind === 'split' && (
        <SplitInputs parts={draft.parts} t={t} disabled={disabled} update={update} />
      )}
    </div>
  )
}

export default function WhatIfStructureEditor({
  pid,
  t,
  caps,
  operation,
  localRows,
  targets,
  saving,
  onSave,
  onCancel,
  formRef,
}) {
  const actor = useAuth().currentUser?.id
  const { model } = useDataModel()
  const [initial] = useState(() => draftFrom(operation, caps))
  const [draft, setDraft] = useState(initial)
  const [picked, setPicked] = useState({})
  const [requested, setRequested] = useState(null)
  const [rebase, setRebase] = useState(false)
  const ask = useRef(null)
  useLayoutEffect(
    () => () => {
      ask.current = null
    },
    [],
  )
  const changed = !sameValue(draft, initial)
  useDraftGuard(changed || rebase)

  const context = { pid, t, actor, localRows, targets: { ...targets, ...picked }, disabled: saving }
  const load = useCallback(
    (signal) =>
      Promise.all(
        requested.map(async ([slot, ref]) => ({
          slot,
          ref,
          value: await getScenarioTargetMetadata(pid, ref.entityType, ref.entityId, signal, actor),
        })),
      ),
    [pid, actor, requested],
  )
  const refresh = useRead(requested ? load : null)
  const verified = refresh.data?.every(({ ref, value }) => readMatches(value, ref))
  const refreshed = Boolean(rebase && verified)
  const reviewedDraft = useMemo(
    () =>
      refreshed
        ? {
            ...draft,
            ...Object.fromEntries(
              refresh.data.map(({ slot, ref, value }) => [
                slot,
                { ...ref, baseVersion: value.version },
              ]),
            ),
          }
        : draft,
    [draft, refresh.data, refreshed],
  )
  const stale = refsIn(draft).some(
    ([, ref]) => ref.entityId && context.targets[entityKey(ref)]?.version !== ref.baseVersion,
  )
  const body = prepareStructure(reviewedDraft, caps, localRows, refreshed)
  const canSave = Boolean(body && !saving && (changed || refreshed) && (!stale || refreshed))

  function applyChange(transform, guard = false) {
    if (ask.current || saving) return
    const apply = () => {
      setDraft(transform)
      setRequested(null)
      setRebase(false)
    }
    if (!guard || !changed) {
      apply()
      return
    }
    const token = {}
    ask.current = token
    confirmLeave().then((accepted) => {
      if (ask.current !== token) return
      ask.current = null
      if (accepted) apply()
    })
  }

  function setRef(slot, value, item) {
    const old = draft[slot]
    if (
      old === value ||
      (value && old && planRefKey(value) && planRefKey(value) === planRefKey(old))
    )
      return
    if (item) setPicked((previous) => ({ ...previous, [entityKey(value)]: item }))
    applyChange((previous) => {
      const next = { ...previous }
      if (value === undefined) delete next[slot]
      else next[slot] = value
      if (slot === 'from' || slot === 'to') delete next.linkId
      if (slot === 'target' && value?.entityType !== 'requirement') delete next.newParent
      return next
    })
  }

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      aria-label={t.structureForm}
      className="ui-focus min-w-0 space-y-3 rounded border border-ui-line p-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (canSave && !ask.current) onSave(body)
      }}
    >
      {operation ? (
        <h3 className="font-semibold">{t[`structure.${draft.kind}`]}</h3>
      ) : (
        <label className="block">
          {t.structureKind}
          <select
            className={field}
            value={draft.kind}
            disabled={saving}
            onChange={(event) => {
              const kind = event.target.value
              if (kind !== draft.kind && caps.kinds.includes(kind)) {
                const next = blankStructure(kind, caps)
                applyChange(() => next, true)
              }
            }}
          >
            {caps.kinds.map((kind) => (
              <option key={kind} value={kind}>
                {t[`structure.${kind}`]}
              </option>
            ))}
          </select>
        </label>
      )}
      {draft.kind === 'add' ? (
        <AddStructureFields
          draft={draft}
          caps={caps}
          update={applyChange}
          model={model}
          lang={t.locale}
          context={context}
          setRef={setRef}
        />
      ) : draft.kind === 'edit' ? (
        <LocalEditFields draft={draft} caps={caps} context={context} update={applyChange} />
      ) : draft.kind.startsWith('link_') ? (
        <LinkFields
          draft={draft}
          caps={caps}
          update={applyChange}
          model={model}
          lang={t.locale}
          context={context}
          setRef={setRef}
        />
      ) : (
        <TargetOperationFields
          draft={draft}
          caps={caps}
          context={context}
          setRef={setRef}
          update={applyChange}
        />
      )}
      {operation && (
        <div className="min-w-0 space-y-2">
          {stale && <p className="text-sm text-ui-warn">{t.structuralVersionChanged}</p>}
          <Button
            disabled={saving || refresh.loading}
            onClick={() => {
              setRequested(refsIn(draft).filter(([, ref]) => ref.entityId))
              setRebase(false)
            }}
          >
            {t.reviewStructuralContext}
          </Button>
          {requested && (
            <RefreshedContext
              t={t}
              loading={refresh}
              rebase={rebase}
              setRebase={setRebase}
              disabled={saving}
            />
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" type="submit" disabled={!canSave}>
          {t.saveOperation}
        </Button>
        <Button onClick={onCancel} disabled={saving}>
          {t.cancel}
        </Button>
      </div>
    </form>
  )
}
