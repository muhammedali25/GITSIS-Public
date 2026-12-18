import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  defaultOverviewPrefs,
  normalizeOverviewPrefs,
  overviewPreferencesKey,
  overviewViewName,
  overviewViewNameKey,
  readOverviewPreferences,
  writeOverviewPreferences,
} from './overviewPreferences.js'

function scopedState(key, widgetIds) {
  // Keep stored widget IDs until the caller supplies its current widget catalog.
  return { key, data: readOverviewPreferences(key, widgetIds), dirty: false }
}

export function useOverviewPreferences(projectId, userId, widgetIds) {
  const key = overviewPreferencesKey(projectId, userId)
  const widgetKey = Array.isArray(widgetIds) ? JSON.stringify(widgetIds) : null
  const catalog = useMemo(
    () => (widgetKey === null ? undefined : JSON.parse(widgetKey)),
    [widgetKey],
  )
  const [state, setState] = useState(() => scopedState(key, catalog))
  let current = state
  if (state.key !== key) {
    // Replace scoped state during render so no child can render another actor's settings.
    current = scopedState(key, catalog)
    setState(current)
  }

  useEffect(() => {
    if (state.key && state.dirty) writeOverviewPreferences(state.key, state.data)
  }, [state])

  const prefs = useMemo(
    () => normalizeOverviewPrefs(current.data.prefs, catalog),
    [current.data.prefs, catalog],
  )
  const views = current.data.views

  const update = useCallback(
    (change) => {
      if (!key) return
      setState((previous) => {
        if (previous.key !== key) return previous
        const data = change(previous.data)
        return data === previous.data ? previous : { key, data, dirty: true }
      })
    },
    [key],
  )

  const setPrefs = useCallback(
    (patch) => {
      update((data) => {
        const previous = normalizeOverviewPrefs(data.prefs, catalog)
        const next = typeof patch === 'function' ? patch(previous) : patch
        if (!next || typeof next !== 'object' || Array.isArray(next)) return data
        return {
          ...data,
          prefs: normalizeOverviewPrefs({ ...previous, ...next }, catalog, previous),
        }
      })
    },
    [update, catalog],
  )

  const saveView = useCallback(
    (value) => {
      const name = overviewViewName(value)
      if (!name) return
      const nameKey = overviewViewNameKey(name)
      update((data) => {
        if (data.views.some((view) => overviewViewNameKey(view.name) === nameKey)) return data
        let id = nameKey
        while (data.views.some((view) => view.id === id)) id = `${id}_`
        return {
          ...data,
          views: [...data.views, { id, name, prefs: normalizeOverviewPrefs(data.prefs, catalog) }],
        }
      })
    },
    [update, catalog],
  )

  const loadView = useCallback(
    (id) => {
      update((data) => {
        const view = data.views.find((entry) => entry.id === id)
        return view ? { ...data, prefs: normalizeOverviewPrefs(view.prefs, catalog) } : data
      })
    },
    [update, catalog],
  )

  const deleteView = useCallback(
    (id) => {
      update((data) => {
        const remaining = data.views.filter((view) => view.id !== id)
        return remaining.length === data.views.length ? data : { ...data, views: remaining }
      })
    },
    [update],
  )

  const reset = useCallback(() => {
    update((data) => ({ ...data, prefs: defaultOverviewPrefs(catalog) }))
  }, [update, catalog])

  return { prefs, setPrefs, saveView, loadView, deleteView, views, reset }
}

export default useOverviewPreferences
