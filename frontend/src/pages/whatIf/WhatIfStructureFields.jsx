import { useState } from 'react'
import { Button } from '../../components/ui/index.js'
import StepsEditor from '../../components/tests/StepsEditor.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { stepsFromForm } from '../../utils/testVerification.js'
import {
  displayField,
  entityKey,
  fieldLabel,
  sameValue,
  validAttributeKey,
} from './whatIfFields.js'
import {
  newLocalKey,
  planRefKey,
  realRef,
  structureFieldDraft,
  structureFieldValue,
} from './whatIfStructureModel.js'
import TargetPicker from './WhatIfTargetPicker.jsx'
import { field } from './whatIfUi.jsx'
import WhatIfValueInput from './WhatIfValueInput.jsx'

const waitingParent = { entityType: 'pending' }

function StructureValueInput(props) {
  const { t, disabled, name, value, onChange } = props
  const { t: translate } = useLang()
  if (name !== 'steps') return <WhatIfValueInput {...props} />
  const error = stepsFromForm(value).error
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-1">
      <legend className="font-medium">{t.steps}</legend>
      <StepsEditor rows={value} onChange={onChange} />
      {error && (
        <p role="alert" className="text-sm text-ui-err">
          {translate(error.key, { n: error.n })}
        </p>
      )}
    </fieldset>
  )
}

function referenceItem(value, targets) {
  if (!value?.entityId) return null
  const item = targets[entityKey(value)]
  return {
    id: value.entityId,
    entity: value.entityType,
    version: value.baseVersion,
    code: item?.code,
    title: item?.title,
  }
}

export function StructuralReference({ label, value, entities, context, onChoose, purpose }) {
  const { pid, t, actor, disabled, localRows, targets } = context
  const locals = [...localRows.values()].filter(({ ref }) => entities.includes(ref.entityType))
  return (
    <fieldset className="min-w-0 space-y-2 rounded border border-ui-line p-2" disabled={disabled}>
      <legend className="px-1 font-medium">{label}</legend>
      <TargetPicker
        label={t.existingItem}
        pid={pid}
        t={t}
        actor={actor}
        purpose={purpose}
        disabled={disabled}
        entities={entities}
        selected={referenceItem(value, targets)}
        choose={(item) => onChoose(item ? realRef(item) : undefined, item)}
      />
      {locals.length > 0 && (
        <label className="block">
          {t.virtualItem}
          <select
            className={field}
            value={value?.localKey ? planRefKey(value) : ''}
            onChange={(event) => {
              const selected = localRows.get(event.target.value)
              if (selected) onChoose(selected.ref)
              else if (value?.localKey) onChoose(undefined)
            }}
          >
            <option value="">{t.select}</option>
            {locals.map(({ ref, title }) => (
              <option key={planRefKey(ref)} value={planRefKey(ref)}>
                {title || t[ref.entityType]}
              </option>
            ))}
          </select>
        </label>
      )}
    </fieldset>
  )
}

export function ParentReference({ value, allowInherit, rootDefault, context, onChoose }) {
  const { t, disabled } = context
  const choice =
    value === null ? 'root' : value ? 'pick' : allowInherit ? 'inherit' : rootDefault ? 'root' : ''
  return (
    <div className="min-w-0 space-y-2">
      <label className="block">
        {t.parentPlacement}
        <select
          className={field}
          value={choice}
          disabled={disabled}
          onChange={(event) => {
            const next = event.target.value
            onChoose(next === 'root' ? null : next === 'pick' ? waitingParent : undefined)
          }}
        >
          {!allowInherit && !rootDefault && <option value="">{t.selectParentPlacement}</option>}
          {allowInherit && <option value="inherit">{t.inheritParent}</option>}
          <option value="root">{t.moveToRoot}</option>
          <option value="pick">{t.chooseParent}</option>
        </select>
      </label>
      {choice === 'pick' && (
        <StructuralReference
          label={t.parentReference}
          value={value}
          entities={['requirement']}
          context={context}
          onChoose={(ref, item) => onChoose(ref || waitingParent, item)}
        />
      )}
    </div>
  )
}

export function AddStructureFields({ draft, caps, update, context, setRef }) {
  const { t, disabled } = context
  const [attribute, setAttribute] = useState('')
  const enabled = caps.entities.filter((entity) => caps.types[entity].length)
  const optionalFields = (caps.localFields[draft.entityType] || []).filter(
    (key) => key !== 'title' && !Object.hasOwn(draft.fields, key),
  )
  const selectedFields = Object.entries(draft.fields)
  const updateField = (key, value) =>
    update((old) => ({ ...old, fields: { ...old.fields, [key]: value } }))
  function removeField(key) {
    update((old) => {
      const { [key]: _removed, ...fields } = old.fields
      return { ...old, fields }
    })
  }
  const addAttribute = () => {
    if (!validAttributeKey(attribute) || Object.hasOwn(draft.fields, `attributes.${attribute}`))
      return
    updateField(`attributes.${attribute}`, 'null')
    setAttribute('')
  }
  return (
    <div className="min-w-0 space-y-3">
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <label className="block">
          {t.type}
          <select
            className={field}
            value={draft.entityType}
            disabled={disabled}
            onChange={(event) => {
              const entityType = event.target.value
              update(
                (old) => ({
                  kind: old.kind,
                  operationId: old.operationId,
                  localKey: old.localKey,
                  entityType,
                  type: caps.types[entityType][0],
                  fields: { title: old.fields.title },
                }),
                true,
              )
            }}
          >
            {enabled.map((entity) => (
              <option key={entity} value={entity}>
                {t[entity]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {selectedFields.map(([key, value]) => (
        <div key={key} className="min-w-0 space-y-1">
          <StructureValueInput
            name={key}
            value={value}
            title={fieldLabel(key, t)}
            t={t}
            disabled={disabled}
            onChange={(v) => updateField(key, v)}
          />
          {key !== 'title' && (
            <Button disabled={disabled} onClick={() => removeField(key)}>
              {t.remove} · {fieldLabel(key, t)}
            </Button>
          )}
        </div>
      ))}
      {(optionalFields.length > 0 || caps.customAttributes) && (
        <details className="space-y-2">
          <summary className="ui-focus cursor-pointer">{t.addInitialField}</summary>
          <div className="flex flex-wrap gap-2">
            {optionalFields.map((key) => (
              <Button
                key={key}
                disabled={disabled}
                onClick={() => updateField(key, structureFieldDraft(key))}
              >
                {fieldLabel(key, t)}
              </Button>
            ))}
          </div>
          {caps.customAttributes && (
            <div className="space-y-1">
              <label className="block">
                {t.attributeKey}
                <input
                  className={field}
                  value={attribute}
                  disabled={disabled}
                  maxLength={64}
                  onChange={(event) => setAttribute(event.target.value)}
                />
              </label>
              <Button
                disabled={
                  disabled ||
                  !validAttributeKey(attribute) ||
                  Object.hasOwn(draft.fields, `attributes.${attribute}`)
                }
                onClick={addAttribute}
              >
                {t.addAttribute}
              </Button>
            </div>
          )}
        </details>
      )}
      {draft.entityType === 'requirement' && (
        <ParentReference
          rootDefault
          value={draft.parent}
          context={context}
          onChoose={(value, item) => setRef('parent', value, item)}
        />
      )}
    </div>
  )
}

export function LocalEditFields({ draft, caps, context, update }) {
  const { t, localRows, disabled } = context
  const selected = localRows.get(planRefKey(draft.target))
  const isAttribute = draft.field.startsWith('attributes.')
  const fields = (caps.localFields[draft.target?.entityType] || []).filter(
    (key) => !key.startsWith('attributes.'),
  )
  const canWriteValue = Boolean(
    selected &&
    (isAttribute ? validAttributeKey(draft.field.slice(11)) : fields.includes(draft.field)),
  )
  const current = selected?.fields[draft.field]
  const initial = structureFieldDraft(draft.field, current)
  const proposed = structureFieldValue(draft.field, draft.proposedValue)
  const baseline = structureFieldValue(draft.field, initial)
  const dirtyValue =
    canWriteValue &&
    (proposed.valid && baseline.valid
      ? !sameValue(proposed.value, baseline.value)
      : !sameValue(draft.proposedValue, initial))
  const changeField = (name) =>
    update(
      (old) => ({
        ...old,
        field: name,
        proposedValue: structureFieldDraft(name, selected?.fields[name]),
      }),
      dirtyValue,
    )
  return (
    <div className="min-w-0 space-y-2">
      <label className="block">
        {t.virtualItem}
        <select
          className={field}
          value={selected ? planRefKey(selected.ref) : ''}
          disabled={disabled}
          onChange={(event) => {
            const key = event.target.value
            if (key === planRefKey(draft.target)) return
            update(
              (old) => ({ ...old, target: localRows.get(key)?.ref, field: '', proposedValue: '' }),
              dirtyValue,
            )
          }}
        >
          <option value="">{t.select}</option>
          {[...localRows]
            .filter(([, item]) => caps.entities.includes(item.ref.entityType))
            .map(([key, item]) => (
              <option key={key} value={key}>
                {item.title || t[item.ref.entityType]}
              </option>
            ))}
        </select>
      </label>
      {selected && (
        <label className="block">
          {t.scenarioField}
          <select
            className={field}
            value={isAttribute ? 'attribute' : draft.field}
            disabled={disabled}
            onChange={(event) => {
              const next = event.target.value
              if (next !== (isAttribute ? 'attribute' : draft.field))
                changeField(next === 'attribute' ? 'attributes.' : next)
            }}
          >
            <option value="">{t.selectField}</option>
            {fields.map((key) => (
              <option key={key} value={key}>
                {fieldLabel(key, t)}
              </option>
            ))}
            {caps.customAttributes && <option value="attribute">{t.attribute}</option>}
          </select>
        </label>
      )}
      {isAttribute && (
        <label className="block">
          {t.attributeKey}
          <input
            className={field}
            value={draft.field.slice(11)}
            maxLength={64}
            disabled={disabled}
            onChange={(event) => {
              const value = event.target.value
              changeField(`attributes.${value}`)
            }}
          />
        </label>
      )}
      {canWriteValue && (
        <>
          {draft.field !== 'steps' && current !== undefined && (
            <p className="whitespace-pre-wrap break-words">
              {t.currentValue} · {displayField(draft.field, current, t)}
            </p>
          )}
          <StructureValueInput
            name={draft.field}
            value={draft.proposedValue}
            title={t.proposedValue}
            t={t}
            disabled={disabled}
            onChange={(value) => update((old) => ({ ...old, proposedValue: value }))}
          />
        </>
      )}
    </div>
  )
}

export function SplitInputs({ parts, t, disabled, update }) {
  return (
    <fieldset className="min-w-0 space-y-2" disabled={disabled}>
      <legend className="font-medium">{t.splitParts}</legend>
      {parts.map((part, index) => (
        <div className="flex flex-wrap items-end gap-2" key={part.localKey}>
          <label className="min-w-0 flex-1">
            {t.titleField} {index + 1}
            <input
              className={field}
              maxLength={500}
              value={part.title}
              onChange={(event) => {
                const title = event.target.value
                update((draft) => ({
                  ...draft,
                  parts: draft.parts.map((item) =>
                    item.localKey === part.localKey ? { ...item, title } : item,
                  ),
                }))
              }}
            />
          </label>
          <Button
            disabled={parts.length === 1}
            aria-label={`${t.remove} ${t.titleField} ${index + 1}`}
            onClick={() =>
              update((draft) => ({
                ...draft,
                parts: draft.parts.filter((item) => item.localKey !== part.localKey),
              }))
            }
          >
            {t.remove}
          </Button>
        </div>
      ))}
      <Button
        disabled={parts.length >= 50}
        onClick={() => {
          const part = { localKey: newLocalKey(), title: '' }
          update((draft) => ({ ...draft, parts: [...draft.parts, part] }))
        }}
      >
        {t.addSplitPart}
      </Button>
    </fieldset>
  )
}
