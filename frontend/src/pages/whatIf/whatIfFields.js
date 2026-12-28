import { isTadRich, tadSummary } from '../../components/spec/tadText.js'
import { cleanEditorHtml, plainOfHtml } from '../../utils/richDom.js'
import {
  PLANNED_METHOD_KEYS,
  canonicalPlannedMethods,
  parsePlannedMethods,
} from '../../utils/plannedMethods.js'

export const entityKinds = ['requirement', 'testcase', 'documentNode']
const fields = {
  title: { format: 'text', max: 500 },
  heading: { format: 'text', max: 500, nodeKinds: ['heading'], required: true },
  description: { format: 'html', max: 1_000_000 },
  body: { format: 'html', max: 1_000_000, nodeKinds: ['text', 'clause'] },
  preconditions: { format: 'text', max: 10_000, multiline: true },
  // Çoklu seçim: değer kanonik virgüllü metindir ("T,A"; '' = boş).
  plannedVerificationMethod: { format: 'multi', choices: PLANNED_METHOD_KEYS },
  verificationMethod: {
    format: 'enum',
    choices: ['Test', 'Analysis', 'Demonstration', 'Inspection'],
  },
}
const json = { format: 'json', max: 1_000_000 }
const invalidAttributes = new Set(['__proto__', 'constructor', 'prototype'])

export const sameValue = (left, right) => JSON.stringify(left) === JSON.stringify(right)
export const entityKey = (item) => `${item.entityType}:${item.entityId}`
export const fieldRule = (field) =>
  field?.startsWith('attributes.') ? json : Object.hasOwn(fields, field) ? fields[field] : null

export function supportedTargets(capabilities) {
  return entityKinds.filter(
    (entity) =>
      capabilities?.operations?.edit?.[entity]?.some((field) => Object.hasOwn(fields, field)) ||
      capabilities?.operations?.clause_change?.[entity]?.includes('body') ||
      (capabilities?.customAttributes === true && entity !== 'documentNode'),
  )
}

export function targetFields(capabilities, entity, nodeKind) {
  return ['edit', 'clause_change'].flatMap((kind) =>
    (capabilities?.operations?.[kind]?.[entity] || []).flatMap((field) => {
      if (!Object.hasOwn(fields, field)) return []
      if (fields[field].nodeKinds && !fields[field].nodeKinds.includes(nodeKind)) return []
      if (kind === 'clause_change' && (field !== 'body' || nodeKind !== 'clause')) return []
      return [{ kind, field }]
    }),
  )
}

export const validAttributeKey = (key) =>
  /^[a-z0-9_]{1,64}$/i.test(key) && !invalidAttributes.has(key)

export function fieldLabel(field, t) {
  if (field?.startsWith('attributes.')) return `${t.attribute} · ${field.slice(11)}`
  if (field === 'title') return t.titleField
  // Gereksinim ve testin `description` alanı "Metin"dir; `t.description` senaryo açıklamasıdır.
  if (field === 'description') return t.textField
  return t[field] || field
}

export function draftOf(field, value) {
  if (fieldRule(field)?.format === 'json')
    return value === undefined ? '' : JSON.stringify(value, null, 2)
  if (fieldRule(field)?.format === 'html') return cleanEditorHtml(value || '')
  if (fieldRule(field)?.format === 'multi') return canonicalPlannedMethods(value)
  return value ?? ''
}

export function proposedValue(field, draft) {
  const rule = fieldRule(field)
  if (!rule || typeof draft !== 'string' || draft.includes('\0')) return { valid: false }
  if (rule.format === 'json') {
    try {
      const value = JSON.parse(draft)
      return { valid: JSON.stringify(value).length <= rule.max, value }
    } catch {
      return { valid: false }
    }
  }
  if (rule.format === 'multi') {
    // Bilinmeyen bir anahtar sessizce atılmaz: öneri geçersiz sayılır.
    const tokens = draft.split(',').filter((token) => token.trim() !== '')
    const value = canonicalPlannedMethods(draft)
    return { valid: parsePlannedMethods(draft).length === new Set(tokens).size, value }
  }
  const value = rule.format === 'html' ? cleanEditorHtml(draft) : draft.trim()
  const valid =
    (!rule.required || Boolean(value)) &&
    (!rule.max || value.length <= rule.max) &&
    (!rule.choices || !value || rule.choices.includes(value))
  return { valid, value }
}

export function displayField(field, value, t) {
  if (value === undefined) return '—'
  if (isTadRich(value)) return tadSummary(value) || '—'
  const kind = fieldRule(field)?.format
  if (kind === 'html') return plainOfHtml(cleanEditorHtml(value || '')) || '—'
  if (kind === 'json') return JSON.stringify(value)
  if (kind === 'enum') return t[`method.${value}`] || value || '—'
  if (kind === 'multi') {
    const keys = parsePlannedMethods(value)
    return keys.length ? keys.map((key) => t[`method.${key}`] || key).join(', ') : value || '—'
  }
  return value || '—'
}
