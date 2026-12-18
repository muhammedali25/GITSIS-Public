// Pano modeli (saf, testli): widget oluşturma, sıra -> ızgara konumu, gövde hazırlama. Sözleşme 16 §8.
import { MAX_WIDGETS } from '../../services/metricsService.js'

const SIZE = {
  counter: { w: 3, h: 1 },
  distribution: { w: 6, h: 2 },
  trend: { w: 6, h: 3 },
  list: { w: 6, h: 3 },
  myWork: { w: 3, h: 1 },
  note: { w: 4, h: 2 },
}

/** Yeni widget (varsayılanlarla); `id` çakışmasın diye mevcut kimlikler dışında üretilir. */
export function newWidget(type, widgets = []) {
  const ids = new Set(widgets.map((w) => w.id))
  let n = widgets.length + 1
  while (ids.has(`w${n}`)) n += 1
  const base = { id: `w${n}`, type, title: '', x: 0, y: widgets.length, ...SIZE[type] }
  if (type === 'counter') return { ...base, metric: 'requirements' }
  if (type === 'distribution') return { ...base, metric: 'testVerdicts' }
  if (type === 'trend') return { ...base, metrics: ['requirements', 'approved'], days: 30 }
  if (type === 'list') return { ...base, source: 'openDefects', limit: 10 }
  if (type === 'note') return { ...base, text: '' }
  return base
}

/** Sıraya göre konum yaz: y = sıra, x = 0 (akış düzeni; genişlik w sütun, 12 sütunlu ızgara). */
export const reflow = (widgets) => widgets.map((w, i) => ({ ...w, x: 0, y: i }))

export function moveWidget(widgets, index, delta) {
  const j = index + delta
  if (j < 0 || j >= widgets.length) return widgets
  const next = [...widgets]
  ;[next[index], next[j]] = [next[j], next[index]]
  return reflow(next)
}

/** Görüntü sırası: y sonra x. */
export const ordered = (widgets) => [...widgets].sort((a, b) => a.y - b.y || a.x - b.x)

export const canAdd = (widgets) => widgets.length < MAX_WIDGETS

/** Sunucuya giden widget (boş başlık / belge anahtarı atılır). */
export function cleanWidget(w) {
  const out = { ...w }
  if (!out.title) delete out.title
  if (!out.documentId) delete out.documentId
  return out
}
export const toBody = (draft, expectedVersion) => ({
  name: draft.name.trim(),
  widgets: reflow(draft.widgets).map(cleanWidget),
  isDefault: Boolean(draft.isDefault),
  ...(expectedVersion != null ? { expectedVersion } : {}),
})
