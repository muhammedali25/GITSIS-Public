import { REQ_TYPE, TEST_TYPE } from '../../utils/constants.js'
import { stepsFromForm, stepsToForm } from '../../utils/testVerification.js'
import {
  draftOf,
  entityKey,
  fieldRule,
  proposedValue,
  sameValue,
  validAttributeKey,
} from './whatIfFields.js'

export const structuralKinds = ['add', 'split', 'reparent', 'delete', 'link_add', 'link_remove']
const itemKinds = ['requirement', 'testcase']
const slots = ['target', 'parent', 'newParent', 'from', 'to']
const localKeyPattern = /^[-a-zA-Z0-9_]{1,100}$/

export const newLocalKey = () => `draft-${crypto.randomUUID()}`
export const isStructural = (op) =>
  structuralKinds.includes(op?.kind) || (op?.kind === 'edit' && Boolean(op.target?.localKey))
export const planRefKey = (ref) =>
  ref?.localKey
    ? `${ref.entityType}:local:${ref.localKey}`
    : ref?.entityId
      ? `${entityKey(ref)}`
      : ''
export const refsIn = (op) => slots.flatMap((slot) => (op[slot] ? [[slot, op[slot]]] : []))
export const realRef = (item) => ({
  entityType: item.entity,
  entityId: item.id,
  baseVersion: item.version,
})
export const isStructureField = (field) =>
  typeof field === 'string' && (field === 'steps' || Boolean(fieldRule(field)))
export const structureFieldDraft = (field, value) =>
  field === 'steps' ? stepsToForm(value) : draftOf(field, value)
export function structureFieldValue(field, raw) {
  if (field !== 'steps') return proposedValue(field, raw)
  if (!Array.isArray(raw)) return { valid: false }
  const result = stepsFromForm(raw)
  return { valid: !result.error, value: result.steps }
}

export function capabilitiesOf(capabilities) {
  const entry = capabilities?.structural
  if (
    !Array.isArray(entry?.kinds) ||
    !Array.isArray(entry?.entityTypes) ||
    !Array.isArray(entry?.linkTypes)
  )
    return null
  const entities = itemKinds.filter((kind) => entry.entityTypes.includes(kind))
  const deleteEntities =
    entry.documentNodeDelete === true ? [...entities, 'documentNode'] : entities
  const types = Object.fromEntries(
    entities.map((kind) => [
      kind,
      Array.isArray(entry.types?.[kind])
        ? entry.types[kind].filter(
            (type) => type === (kind === 'requirement' ? REQ_TYPE.GENERIC : TEST_TYPE.GENERIC),
          )
        : [],
    ]),
  )
  const links = entry.linkTypes.filter((type) => typeof type === 'string' && type)
  const localFields = Object.fromEntries(
    entities.map((kind) => [
      kind,
      (Array.isArray(entry.localFields?.[kind])
        ? entry.localFields[kind]
        : capabilities.operations?.edit?.[kind] || []
      ).filter(isStructureField),
    ]),
  )
  const kinds = structuralKinds.filter((kind) => {
    if (!entry.kinds.includes(kind)) return false
    if (kind === 'add') return Object.values(types).some((list) => list.length)
    if (kind === 'split' || kind === 'reparent') return entities.includes('requirement')
    if (kind.startsWith('link_')) return entities.length > 0 && links.length > 0
    return deleteEntities.length > 0
  })
  if (entry.localEdits === true && entities.some((entity) => localFields[entity].length))
    kinds.push('edit')
  return {
    kinds,
    entities,
    deleteEntities,
    types,
    links,
    localFields,
    customAttributes: capabilities.customAttributes === true,
  }
}

export function localOutputs(operations) {
  const result = new Map()
  const parents = new Map()
  const setParent = (key, parent) => {
    if (parent) parents.set(key, parent)
    else parents.delete(key)
  }
  const childrenOf = (key) => [...parents.keys()].filter((child) => parents.get(child) === key)
  const remember = ({ entityType, localKey, fields }, parent) => {
    if (!itemKinds.includes(entityType) || !localKeyPattern.test(localKey || '')) return
    const ref = { entityType, localKey }
    const key = planRefKey(ref)
    result.set(key, { ref, title: fields?.title, fields: fields || {} })
    setParent(key, parent)
  }
  for (const op of operations) {
    const target = planRefKey(op.target)
    if (op.kind === 'add') remember(op, planRefKey(op.parent))
    if (op.kind === 'split')
      for (const part of op.parts || [])
        remember(
          { ...part, fields: { title: part.title }, entityType: 'requirement' },
          parents.get(target),
        )
    if (op.kind === 'reparent') setParent(target, planRefKey(op.parent))
    if (op.kind === 'delete' && target) {
      const children = childrenOf(target)
      if (op.childPolicy === 'reject' && children.length) continue
      const deleted = new Set([target])
      if (op.childPolicy === 'cascade') {
        for (const key of deleted) for (const child of childrenOf(key)) deleted.add(child)
      }
      if (op.childPolicy === 'reparent') {
        const parent = Object.hasOwn(op, 'newParent')
          ? planRefKey(op.newParent)
          : parents.get(target)
        for (const child of children) setParent(child, parent)
      }
      for (const key of deleted) {
        result.delete(key)
        parents.delete(key)
      }
    }
    if (op.kind === 'edit' && op.target?.localKey) {
      const prior = result.get(target)
      if (prior)
        result.set(target, {
          ...prior,
          title: op.field === 'title' ? op.proposedValue : prior.title,
          fields: { ...prior.fields, [op.field]: op.proposedValue },
        })
    }
  }
  return result
}

export function blankStructure(kind, caps) {
  if (kind === 'add') {
    const entityType = caps.entities.find((entity) => caps.types[entity].length)
    return {
      kind,
      entityType,
      type: caps.types[entityType]?.[0],
      localKey: newLocalKey(),
      fields: { title: '' },
    }
  }
  if (kind === 'split') return { kind, parts: [{ localKey: newLocalKey(), title: '' }] }
  if (kind === 'reparent') return { kind }
  if (kind === 'edit') return { kind, field: '', proposedValue: '' }
  if (kind.startsWith('link_')) return { kind, type: caps.links[0] }
  return { kind, childPolicy: 'reject' }
}

export function referenceLabel(ref, targets, locals, t) {
  if (ref?.localKey) {
    const item = locals.get(planRefKey(ref))
    return [t.virtualItem, item?.title].filter(Boolean).join(' · ')
  }
  const info = ref && targets[entityKey(ref)]
  return [info?.code, info?.title].filter(Boolean).join(' · ') || t[ref?.entityType] || t.target
}

function checkedRef(ref, validKinds, localRows) {
  if (!ref || !validKinds.includes(ref.entityType)) return false
  if (ref.localKey) return localRows.has(planRefKey(ref))
  return Boolean(
    typeof ref.entityId === 'string' &&
    ref.entityId &&
    Number.isSafeInteger(ref.baseVersion) &&
    ref.baseVersion > 0,
  )
}

export function prepareStructure(draft, caps, localRows, rebase = false) {
  if (!caps?.kinds.includes(draft.kind)) return null
  const check = (ref, entities = caps.entities) => checkedRef(ref, entities, localRows)
  const cannotBeSame = (left, right) => planRefKey(left) !== planRefKey(right)
  const supports = (entity, name) => {
    const attribute = name.startsWith('attributes.') && validAttributeKey(name.slice(11))
    return (
      isStructureField(name) &&
      (caps.localFields[entity]?.includes(name) || (caps.customAttributes && attribute))
    )
  }
  const { kind, operationId } = draft
  const op = {
    kind,
    ...(operationId && { operationId }),
    ...(rebase && operationId && { rebase: true }),
  }
  if (kind === 'add') {
    if (
      !caps.types[draft.entityType]?.includes(draft.type) ||
      !localKeyPattern.test(draft.localKey)
    )
      return null
    if (
      draft.parent &&
      (draft.entityType !== 'requirement' || !check(draft.parent, ['requirement']))
    )
      return null
    const fields = {}
    for (const [key, raw] of Object.entries(draft.fields)) {
      if (key !== 'title' && !supports(draft.entityType, key)) return null
      const parsed = structureFieldValue(key, raw)
      if (!parsed.valid) return null
      fields[key] = parsed.value
    }
    if (!fields.title) return null
    return {
      ...op,
      entityType: draft.entityType,
      type: draft.type,
      localKey: draft.localKey,
      fields,
      ...(draft.parent && { parent: draft.parent }),
    }
  }
  if (kind === 'edit') {
    if (
      !draft.target?.localKey ||
      !check(draft.target) ||
      !supports(draft.target.entityType, draft.field)
    )
      return null
    const projected = localRows.get(planRefKey(draft.target)).fields[draft.field]
    const parsed = structureFieldValue(draft.field, draft.proposedValue)
    if (!parsed.valid || (!rebase && sameValue(parsed.value, projected))) return null
    return { ...op, target: draft.target, field: draft.field, proposedValue: parsed.value }
  }
  if (kind === 'split') {
    if (!check(draft.target, ['requirement']) || !draft.parts.length || draft.parts.length > 50)
      return null
    const parts = draft.parts.map((part) => ({ localKey: part.localKey, title: part.title.trim() }))
    if (
      parts.some(
        (part) => !localKeyPattern.test(part.localKey) || !part.title || part.title.length > 500,
      )
    )
      return null
    return { ...op, target: draft.target, parts }
  }
  if (kind === 'reparent') {
    if (
      !check(draft.target, ['requirement']) ||
      (draft.parent !== null &&
        (!check(draft.parent, ['requirement']) || !cannotBeSame(draft.target, draft.parent)))
    )
      return null
    return { ...op, target: draft.target, parent: draft.parent }
  }
  if (kind === 'delete') {
    if (!check(draft.target, caps.deleteEntities)) return null
    if (draft.target.entityType !== 'requirement') return { ...op, target: draft.target }
    const childPolicy = draft.childPolicy ?? 'reject'
    if (!['reject', 'reparent', 'cascade'].includes(childPolicy)) return null
    if (
      childPolicy === 'reparent' &&
      draft.newParent &&
      (!check(draft.newParent, ['requirement']) || !cannotBeSame(draft.target, draft.newParent))
    )
      return null
    return {
      ...op,
      target: draft.target,
      childPolicy,
      ...(childPolicy === 'reparent' &&
        Object.hasOwn(draft, 'newParent') && { newParent: draft.newParent }),
    }
  }
  if (
    !check(draft.from) ||
    !check(draft.to) ||
    !cannotBeSame(draft.from, draft.to) ||
    !caps.links.includes(draft.type)
  )
    return null
  return {
    ...op,
    from: draft.from,
    to: draft.to,
    type: draft.type,
    ...(draft.kind === 'link_remove' && draft.linkId && { linkId: draft.linkId }),
  }
}
