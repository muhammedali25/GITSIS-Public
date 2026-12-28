import { localDay } from '../../utils/format.js'

export const OVERVIEW_DENSITIES = ['comfortable', 'standard', 'compact']
export const MAX_OVERVIEW_RANGE_DAYS = 366
export const MAX_OVERVIEW_VIEW_NAME = 80

const DAY_MS = 86_400_000
const STORAGE_PREFIX = 'gitsis.overview.preferences.v1:'
const datePattern = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const identifier = (value) => typeof value === 'string' && value.trim() !== ''
// Gün metni üzerinde hesap içindir, bugünü localDay verir.
const dayString = (date) => date.toISOString().slice(0, 10)

function widgetList(value) {
  return Array.isArray(value) ? [...new Set(value.filter(identifier))] : []
}

export function isOverviewDay(value) {
  if (typeof value !== 'string' || !datePattern.test(value) || value.startsWith('0000'))
    return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && dayString(date) === value
}

export function validateOverviewRange(from, to) {
  if (!isOverviewDay(from) || !isOverviewDay(to)) return 'invalidDay'
  if (from > to) return 'reversed'
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1 > MAX_OVERVIEW_RANGE_DAYS) return 'tooLong'
  return ''
}

export function isOverviewComparisonDay(day, from, to) {
  return day === '' || (isOverviewDay(day) && day >= from && day <= to)
}

export function isOverviewTarget(value) {
  return value === null || (Number.isFinite(value) && value >= 0 && value <= 100)
}

export function defaultOverviewPrefs(widgetIds, now = new Date()) {
  const to = localDay(now)
  return {
    order: widgetList(widgetIds),
    pinned: [],
    collapsed: [],
    extras: [],
    density: 'standard',
    presentation: false,
    scope: 'project',
    from: dayString(new Date(Date.parse(to) - 29 * DAY_MS)),
    to,
    motion: 'system',
    comparisonDay: '',
    targets: { coverage: null, verified: null },
  }
}

export function normalizeOverviewPrefs(
  value,
  widgetIds,
  fallback = defaultOverviewPrefs(widgetIds),
) {
  const candidate = record(value) ? value : fallback
  const allowed = Array.isArray(widgetIds) ? new Set(widgetList(widgetIds)) : null
  const known = (items) => widgetList(items).filter((id) => !allowed || allowed.has(id))
  const order = known(Array.isArray(candidate.order) ? candidate.order : fallback.order)
  const range = validateOverviewRange(candidate.from, candidate.to) ? fallback : candidate
  const target = (key) => {
    const goal = candidate.targets?.[key]
    return isOverviewTarget(goal) ? goal : (fallback.targets?.[key] ?? null)
  }
  return {
    order: [...new Set([...order, ...(allowed || [])])],
    pinned: known(Array.isArray(candidate.pinned) ? candidate.pinned : fallback.pinned),
    collapsed: known(Array.isArray(candidate.collapsed) ? candidate.collapsed : fallback.collapsed),
    extras: known(candidate.extras),
    density: OVERVIEW_DENSITIES.includes(candidate.density) ? candidate.density : fallback.density,
    presentation:
      typeof candidate.presentation === 'boolean' ? candidate.presentation : fallback.presentation,
    scope: ['project', 'mine'].includes(candidate.scope) ? candidate.scope : fallback.scope,
    from: range.from,
    to: range.to,
    motion: ['system', 'reduced'].includes(candidate.motion) ? candidate.motion : fallback.motion,
    comparisonDay: isOverviewComparisonDay(candidate.comparisonDay, range.from, range.to)
      ? candidate.comparisonDay
      : '',
    targets: { coverage: target('coverage'), verified: target('verified') },
  }
}

export function overviewViewName(value) {
  const name = typeof value === 'string' ? value.trim() : ''
  return name.length <= MAX_OVERVIEW_VIEW_NAME && !/\p{Cc}/u.test(name) ? name : ''
}

export function overviewViewNameKey(name) {
  return name.normalize('NFC').toLowerCase()
}

export function overviewPreferencesKey(projectId, userId) {
  if (!identifier(projectId) || !identifier(userId)) return null
  return STORAGE_PREFIX + JSON.stringify([userId, projectId])
}

function readViews(value, widgetIds) {
  if (!Array.isArray(value)) return []
  const ids = new Set()
  const names = new Set()
  const views = []
  for (const entry of value) {
    if (!record(entry) || !identifier(entry.id) || !record(entry.prefs)) continue
    const name = overviewViewName(entry.name)
    const nameKey = overviewViewNameKey(name)
    if (!name || ids.has(entry.id) || names.has(nameKey)) continue
    ids.add(entry.id)
    names.add(nameKey)
    views.push({ id: entry.id, name, prefs: normalizeOverviewPrefs(entry.prefs, widgetIds) })
  }
  return views
}

export function readOverviewPreferences(key, widgetIds) {
  let saved
  if (key) {
    try {
      saved = JSON.parse(window.localStorage.getItem(key))
    } catch {
      // An unavailable or corrupt store starts with the current scope's defaults.
    }
  }
  return {
    prefs: normalizeOverviewPrefs(saved?.prefs, widgetIds),
    views: readViews(saved?.views, widgetIds),
  }
}

export function writeOverviewPreferences(key, state) {
  try {
    window.localStorage.setItem(key, JSON.stringify(state))
  } catch {
    // Keep the current in-memory preferences if storage is blocked or full.
  }
}
