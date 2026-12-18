const rows = [
  ['NAV_GROUP_EXISTS', 'Bu adda bir grup zaten var.', 'A group with this name already exists.'],
  ['VIEW_NAME_EXISTS', 'Bu adda bir görünüm zaten var.', 'A view with this name already exists.'],
  [
    'VIEW_LIMIT_REACHED',
    'Bu sayfa için kaydedilebilecek görünüm sınırına ulaşıldı.',
    'The saved view limit for this page has been reached.',
  ],
]

export const NAVIGATION_VIEW_ERROR_KEYS = Object.fromEntries(
  rows.map(([code]) => [code, `err.${code}`]),
)

export const NAVIGATION_VIEW_ERROR_STRINGS = {
  tr: Object.fromEntries(rows.map(([code, tr]) => [NAVIGATION_VIEW_ERROR_KEYS[code], tr])),
  en: Object.fromEntries(rows.map(([code, , en]) => [NAVIGATION_VIEW_ERROR_KEYS[code], en])),
}
