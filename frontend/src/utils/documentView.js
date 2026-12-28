// ============================================================================
//  documentView.js — Belge Görünümü için saf yardımcılar.
//    - buildDocumentOutline: gereksinim ağacını numaralı (1, 1.1, 1.1.1 …)
//      düz bir okuma sırasına çevirir
//    - buildDocumentExportPath: GET /export/document sorgusunu kurar
//    - exportErrorKey: dışa aktarma hatasını i18n anahtarına çevirir (413)
// ============================================================================

import { isDedicatedType } from './docTypeFeatures.js'

/** Doğal sıralama: "REQ-2" < "REQ-10". */
const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' })
const byCode = (a, b) => collator.compare(a.text_id || '', b.text_id || '')

/**
 * Gereksinim ağacını okuma sırasına dizer ve numaralar.
 *
 * - Ağaç `parentId` ile kurulur; üst kaydı listede olmayan (okuma izni
 *   nedeniyle görünmeyen ya da silinmiş) kayıtlar KÖK sayılır.
 * - Kardeşler kod (`text_id`) doğal sırasıyla dizilir.
 * - `rootId`: yalnızca o kaydın alt ağacı (kök kaydın kendisi dahil, numarası 1).
 * - `types`: yalnızca bu tipler gösterilir; gizlenen bir düğüm numara
 *   TÜKETMEZ, çocukları en yakın görünür atasının altına çıkar.
 * - Döngü (bozuk veri) güvenli: her düğüm en çok bir kez gezilir.
 *
 * @returns {Array<{ id: string, req: object, number: string, depth: number }>}
 */
export function buildDocumentOutline(requirements, { types = null, rootId = null } = {}) {
  const list = requirements || []
  const byId = new Map(list.map((r) => [r.id, r]))
  const children = new Map()
  const roots = []
  for (const r of list) {
    if (r.parentId && byId.has(r.parentId) && r.parentId !== r.id) {
      if (!children.has(r.parentId)) children.set(r.parentId, [])
      children.get(r.parentId).push(r)
    } else {
      roots.push(r)
    }
  }
  const typeSet = types && types.length ? new Set(types) : null
  const out = []
  const seen = new Set()

  const startNodes = rootId ? (byId.has(rootId) ? [byId.get(rootId)] : []) : roots.sort(byCode)

  // Yığınlı DFS (3000+ derin zincirde çağrı yığınını taşırmaz).
  // Çerçeve: { nodes, i, prefix, depth } — prefix görünür atanın numarası.
  const walk = (nodes, counter) => {
    const stack = [{ nodes, i: 0, prefix: '', depth: 0, counter }]
    while (stack.length) {
      const frame = stack[stack.length - 1]
      if (frame.i >= frame.nodes.length) {
        stack.pop()
        continue
      }
      const node = frame.nodes[frame.i++]
      if (seen.has(node.id)) continue
      seen.add(node.id)
      const kids = (children.get(node.id) || []).slice().sort(byCode)
      const visible = !typeSet || typeSet.has(node.type)
      if (visible) {
        frame.counter.n += 1
        const number = frame.prefix ? `${frame.prefix}.${frame.counter.n}` : String(frame.counter.n)
        out.push({ id: node.id, req: node, number, depth: frame.depth })
        stack.push({ nodes: kids, i: 0, prefix: number, depth: frame.depth + 1, counter: { n: 0 } })
      } else {
        // Gizli düğüm: çocuklar aynı numara sayacını ve önekini kullanır.
        stack.push({
          nodes: kids,
          i: 0,
          prefix: frame.prefix,
          depth: frame.depth,
          counter: frame.counter,
        })
      }
    }
  }
  const topCounter = { n: 0 }
  walk(startNodes, topCounter)
  // DÖNGÜ KURTARMA (FE-30): parentId döngüsündeki (a -> b -> a) kayıtların kökü
  // yoktur; yukarıdaki geçişte hiç ziyaret edilmez ve belgeden SESSİZCE
  // kaybolurdu. Ulaşılamayan kayıtlar kod sırasıyla ek kök olarak eklenir.
  if (!rootId) {
    const stranded = list.filter((r) => !seen.has(r.id)).sort(byCode)
    if (stranded.length) walk(stranded, topCounter)
  }
  return out
}

/** Bir kaydın alt ağacındaki kayıt sayısı (kendisi dahil) — alt ağaç seçicisi için. */
export function subtreeRootOptions(requirements) {
  const list = requirements || []
  const hasChild = new Set(list.filter((r) => r.parentId).map((r) => r.parentId))
  return list.filter((r) => hasChild.has(r.id)).sort(byCode)
}

export const EXPORT_FORMATS = ['docx', 'html']
export const EXPORT_INCLUDES = ['tests', 'links', 'attributes', 'history']

// Live views expose officeFormat. Frozen document rows store the original
// format alongside the file hash. Older native files were always DOCX.
export function nativeDocumentFormat(doc) {
  if (doc?.nativeSpreadsheet || doc?.officeFormat === 'xlsx' || doc?.euroOfficeFormat === 'xlsx')
    return 'xlsx'
  if (doc?.nativeWord || doc?.officeFormat === 'docx' || doc?.euroOfficeHash) return 'docx'
  return null
}

/** Doküman türünün ekranda yazılan adı. Dokümana özel türün adı dokümanın adıdır, ikinci kez yazılmaz. */
export const documentTypeName = (doc) =>
  isDedicatedType(doc?.type) ? '' : doc?.type?.name || doc?.typeName || ''

/** Ekranda oluşan dosya adı: `<kod>_<ad>.<biçim>`. Sunucu ad gönderirse o kullanılır. */
export function documentFileName(doc, extension, suffix = '') {
  const parts = [doc?.code, doc?.title, suffix].map((part) =>
    String(part || '')
      .replace(/[\\/:*?"<>|\s]+/g, '_')
      .slice(0, 100)
      .replace(/^[._]+|[._]+$/g, ''),
  )
  return `${parts.filter(Boolean).join('_') || 'GITSIS'}.${extension}`
}

/**
 * GET /projects/:pid/export/document yolunu (sorgu dizesiyle) kurar.
 * Boş / varsayılan seçenekler sorguya yazılmaz.
 */
export function buildDocumentExportPath(
  projectId,
  { format = 'docx', types = [], rootId = null, include = [] } = {},
) {
  const params = new URLSearchParams()
  params.set('format', EXPORT_FORMATS.includes(format) ? format : 'docx')
  const t = (types || []).filter(Boolean)
  if (t.length) params.set('types', t.join(','))
  if (rootId) params.set('rootId', rootId)
  const inc = EXPORT_INCLUDES.filter((k) => (include || []).includes(k))
  if (inc.length) params.set('include', inc.join(','))
  return `/projects/${encodeURIComponent(projectId)}/export/document?${params.toString()}`
}

/** Dışa aktarma hatası -> i18n anahtarı (413 = belge çok büyük). */
export function exportErrorKey(err) {
  if (err?.status === 413) return 'docView.export.tooLarge'
  if (err?.status === 403) return 'docView.export.forbidden'
  return 'docView.export.failed'
}

/**
 * Yazdırılabilir HTML blob olarak (aynı origin'de) yeni sekmede açılır; bu
 * yüzden sayfaya betik çalıştırmayı kapatan bir CSP meta'sı eklenir
 * (savunma derinliği — sunucu zaten temizlenmiş HTML üretir).
 */
export function withNoScriptCsp(html) {
  const meta =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"script-src 'none'; object-src 'none'; base-uri 'none'\">"
  const text = String(html || '')
  const m = /<head[^>]*>/i.exec(text)
  if (m) return text.slice(0, m.index + m[0].length) + meta + text.slice(m.index + m[0].length)
  return meta + text
}
