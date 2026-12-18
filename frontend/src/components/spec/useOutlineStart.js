import { useEffect, useMemo, useState } from 'react'
import * as api from '../../services/apiClient.js'

const base = (pid, target) =>
  `/projects/${encodeURIComponent(pid)}/spec-documents` +
  (target ? '/' + encodeURIComponent(target) : '')

function send(path, payload, file, signal) {
  if (!file) return api.post(path, payload, { signal })
  const form = new FormData()
  form.append('payload', JSON.stringify(payload))
  form.append('file', file)
  return api.upload(path, form, { signal, timeout: 90000 })
}

export function outlineError(err, t) {
  if (err?.code === 'CHANGE_REQUEST_REQUIRED') return t('outline.changeRequired')
  if (err?.code?.startsWith('OUTLINE_')) return t('outline.' + err.code)
  return ''
}

function nested(rows) {
  const groups = new Map()
  for (const row of rows) {
    if (!groups.has(row.parent)) groups.set(row.parent, [])
    groups.get(row.parent).push(row)
  }
  const ordered = []
  function visit(parent, depth, enabled) {
    const group = groups.get(parent) || []
    group.forEach((row, index) => {
      const active = enabled && row.selected
      ordered.push({
        ...row,
        depth,
        active,
        enabled,
        up: group[index - 1]?.key,
        down: group[index + 1]?.key,
      })
      visit(row.key, depth + 1, active)
    })
  }
  visit(null, 0, true)
  return ordered
}

function empty(mode, file) {
  return { mode, file, sourceId: '', descriptions: false, tables: false, keepFormat: false }
}

export function useOutlineStart({
  open,
  projectId,
  targetId,
  level,
  initialFile,
  startTemplate,
  draftKey,
}) {
  const scope = useMemo(
    () => ({ open, projectId, targetId, startTemplate, initialFile, draftKey }),
    [open, projectId, targetId, startTemplate, initialFile, draftKey],
  )
  const [draft, setInput] = useState(null)
  const [result, setPreview] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const current = draft?.scope === scope
  const preview = current ? result : null
  const input = current ? draft : empty('blank')
  useEffect(() => {
    const mode = startTemplate ? 'word' : targetId ? 'document' : 'blank'
    setInput({ ...empty(open ? mode : 'blank', open && startTemplate ? initialFile : null), scope })
    setPreview(null)
  }, [open, targetId, startTemplate, initialFile, scope])

  const { mode, file, sourceId, descriptions, tables, keepFormat } = input
  const path = base(projectId, targetId)
  const hasSource = Boolean(file || sourceId)
  useEffect(() => {
    if (!open || !projectId || (!file && !sourceId)) return
    const controller = new AbortController()
    const { signal } = controller
    setPreview(null)
    const load = async () => {
      try {
        if (file && file.size > 10 * 1024 * 1024) {
          setPreview({ error: { code: 'OUTLINE_LIMIT' } })
          return
        }
        const result = await send(
          path + '/outline-preview',
          { outline: file ? {} : { sourceId } },
          file,
          signal,
        )
        if (!signal.aborted)
          setPreview({ ...result, rows: result.rows.map((row) => ({ ...row, selected: true })) })
      } catch (error) {
        if (!signal.aborted) setPreview({ error })
      }
    }
    load()
    return () => controller.abort()
  }, [open, projectId, path, file, sourceId, attempt])

  const rows = nested(preview?.rows || [])
  const selected = rows.filter((row) => row.active)
  const above = selected.some(
    (row) =>
      Math.max(
        row.level || 1,
        descriptions ? row.textLevel || 1 : 1,
        tables ? row.tableLevel || 1 : 1,
      ) > level,
  )
  const valid =
    current &&
    (mode === 'blank' ||
      Boolean(!above && selected.length && selected.every((row) => row.title.trim())))

  return {
    ...input,
    rows,
    above,
    valid,
    preview,
    loading: hasSource && !preview,
    count: selected.length,
    choose(next, upload = null, id = '') {
      setPreview(null)
      setInput({ ...empty(next, upload), sourceId: id, scope })
      setAttempt((n) => n + 1)
    },
    update(fields) {
      setInput((old) => ({ ...old, ...fields }))
    },
    edit(key, fields) {
      setPreview((old) => ({
        ...old,
        rows: old.rows.map((row) =>
          key === null || row.key === key ? { ...row, ...fields } : row,
        ),
      }))
    },
    swap(a, b) {
      setPreview((old) => {
        const next = [...old.rows]
        const i = next.findIndex((row) => row.key === a)
        const j = next.findIndex((row) => row.key === b)
        if (i < 0 || j < 0 || next[i].parent !== next[j].parent) return old
        next[i] = old.rows[j]
        next[j] = old.rows[i]
        return { ...old, rows: next }
      })
    },
    save(body = {}) {
      const outline = {
        ...(file ? {} : { sourceId }),
        digest: preview.digest,
        descriptions,
        tables,
        keepFormat,
        selection: selected.map(({ key, title }) => ({ key, title: title.trim() })),
      }
      return send(path + (targetId ? '/outline' : ''), { ...body, outline }, file)
    },
  }
}
