import { createContext } from 'react'

export const StepLinks = createContext(null)
const fields = ['tad_steprefs', 'tad_groups']
export function attachStepFields(rows, attributes) {
  const result = rows.map((row) => ({ ...row }))
  for (const key of fields) {
    const raw = attributes?.[key]
    if (!raw) continue
    for (const line of raw.split(/\r?\n(?=[1-9]\d*\. )/)) {
      const m = /^([1-9]\d*)\. (.+)$/s.exec(line)
      const row = m && result[Number(m[1]) - 1]
      if (!row || row[key]) {
        for (const entry of result) delete entry[key]
        break
      }
      row[key] = m[2]
    }
  }
  return result
}
export function stepAttributes(attrs, rows, original) {
  if (!attrs) return attrs
  const out = { ...attrs }
  const active = rows.filter(
    (r) => r.action.trim() || r.expected.trim() || fields.some((k) => r[k]),
  )
  for (const k of fields) {
    const value = active.flatMap((r, i) => (r[k] ? [i + 1 + '. ' + r[k]] : [])).join('\n')
    if (attrs[k] && original && !original.some((r) => r[k])) continue
    if ((attrs[k] || '').replaceAll('\r\n', '\n') !== value) out[k] = value
  }
  return out
}
export const stepCodes = (r) => new Set(r.tad_steprefs?.match(/[\p{L}\p{M}\p{N}._-]+/gu) || [])
export function stepCoverage(rows) {
  const index = new Map()
  rows?.forEach((row, i) => {
    for (const code of stepCodes(row)) {
      if (!index.has(code)) index.set(code, [])
      index.get(code).push(i + 1)
    }
  })
  return index
}
