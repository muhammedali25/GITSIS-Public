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
  // Seçili görünüm saklanmaz, yalnız menünün hangi görünümü değiştireceğini gösterir.
  return { key, data: readOverviewPreferences(key, widgetIds), viewId: '', dirty: false }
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
  const selected = views.find((view) => view.id === current.viewId) || null
  const viewDirty = Boolean(selected) && JSON.stringify(selected.prefs) !== JSON.stringify(prefs)

  // `change` yeni veriyi, gerekiyorsa ikinci öğe olarak seçilecek görünümü döndürür.
  const update = useCallback(
    (change) => {
      if (!key) return
      setState((previous) => {
        if (previous.key !== key) return previous
        const [data, viewId = previous.viewId] = change(previous.data)
        if (data === previous.data)
          return viewId === previous.viewId ? previous : { ...previous, viewId }
        return { key, data, viewId, dirty: true }
      })
    },
    [key],
  )

  const setPrefs = useCallback(
    (patch) => {
      update((data) => {
        const previous = normalizeOverviewPrefs(data.prefs, catalog)
        const next = typeof patch === 'function' ? patch(previous) : patch
        if (!next || typeof next !== 'object' || Array.isArray(next)) return [data]
        return [
          { ...data, prefs: normalizeOverviewPrefs({ ...previous, ...next }, catalog, previous) },
        ]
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
        if (data.views.some((view) => overviewViewNameKey(view.name) === nameKey)) return [data]
        let id = nameKey
        while (data.views.some((view) => view.id === id)) id = `${id}_`
        const view = { id, name, prefs: normalizeOverviewPrefs(data.prefs, catalog) }
        return [{ ...data, views: [...data.views, view] }, id]
      })
    },
    [update, catalog],
  )

  const loadView = useCallback(
    (id) => {
      update((data) => {
        const view = data.views.find((entry) => entry.id === id)
        return view
          ? [{ ...data, prefs: normalizeOverviewPrefs(view.prefs, catalog) }, id]
          : [data, '']
      })
    },
    [update, catalog],
  )

  /** O anki ayarları görünüme yazar. */
  const updateView = useCallback(
    (id) => {
      update((data) => [
        {
          ...data,
          views: data.views.map((view) =>
            view.id === id ? { ...view, prefs: normalizeOverviewPrefs(data.prefs, catalog) } : view,
          ),
        },
      ])
    },
    [update, catalog],
  )

  const renameView = useCallback(
    (id, value) => {
      const name = overviewViewName(value)
      if (!name) return
      const nameKey = overviewViewNameKey(name)
      update((data) =>
        data.views.some((view) => view.id !== id && overviewViewNameKey(view.name) === nameKey)
          ? [data]
          : [
              {
                ...data,
                views: data.views.map((view) => (view.id === id ? { ...view, name } : view)),
              },
            ],
      )
    },
    [update],
  )

  const deleteView = useCallback(
    (id) => {
      update((data) => {
        const remaining = data.views.filter((view) => view.id !== id)
        return remaining.length === data.views.length ? [data] : [{ ...data, views: remaining }]
      })
    },
    [update],
  )

  const reset = useCallback(() => {
    update((data) => [{ ...data, prefs: defaultOverviewPrefs(catalog) }, ''])
  }, [update, catalog])

  return {
    prefs,
    setPrefs,
    views,
    selected,
    viewDirty,
    saveView,
    updateView,
    renameView,
    loadView,
    deleteView,
    reset,
  }
}

export default useOverviewPreferences
