import { fetchRichImage } from '../../services/qualityService.js'

// Sunucudaki DOC_LIMITS ile aynı adet ve bayt bütçesi. Dosyayı bir kez al,
// ancak gömülü görsel dahil her kullanımın DOM'da hazır olduğunu doğrula.
const MAX_IMAGES = 500
const MAX_BYTES = 32 * 1024 * 1024
const PARALLEL = 4

export function preparePrintContent(nodes) {
  const html = new Map()
  let count = 0
  let bytes = 0
  let references = false
  for (const node of nodes || []) {
    const row = node.kind === 'requirement' ? node.requirement : node.testCase
    if ((node.kind === 'requirement' || node.kind === 'testItem') && !row)
      return { error: 'exportUx.missingItem' }
    const body = node.kind === 'text' || node.kind === 'clause' ? node.body : row?.description
    if (!body) continue
    if (/\bdata-(item|doc)-id=/i.test(body)) references = true
    if (!/<img\b/i.test(body)) {
      html.set(node.id, body)
      continue
    }
    // Sunucunun temizlediği HTML. Pasif şablonda yalnız görselleri ayır.
    // RichContent atıfları çözmeye devam eder. Baskı, ortak çözümleyicinin
    // önbellekte tuttuğu başarısız görsel sonucunu tekrar kullanmaz.
    const template = document.createElement('template')
    template.innerHTML = body
    for (const image of template.content.querySelectorAll('img')) {
      count += 1
      if (count > MAX_IMAGES) return { error: 'exportUx.printLimit' }
      const id = image.getAttribute('data-file-id')
      const src = image.getAttribute('src') || ''
      image.removeAttribute('loading')
      image.removeAttribute('srcset')
      image.removeAttribute('data-gitsis-diagram')
      if (id) {
        image.removeAttribute('src')
        image.removeAttribute('data-file-id')
        image.setAttribute('data-print-file', id)
      } else if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) {
        bytes += Math.ceil((src.length - src.indexOf(',') - 1) * 0.75)
        if (bytes > MAX_BYTES) return { error: 'exportUx.printLimit' }
      } else return { error: 'exportUx.imageFailed' }
    }
    html.set(node.id, template.innerHTML)
  }
  return { html, count, bytes, references }
}

export function printImageJob(root, content, projectId) {
  const images = [...root.querySelectorAll('img')]
  const files = new Map()
  const urls = []
  let bytes = content.bytes
  let stopped = false
  let error = content.error
  for (const image of images) {
    const id = image.getAttribute('data-print-file')
    if (!id) continue
    if (!files.has(id)) files.set(id, [])
    files.get(id).push(image)
  }

  const entries = files.entries()
  async function worker() {
    for (const [id, targets] of entries) {
      if (stopped || error) return
      try {
        const blob = projectId && (await fetchRichImage(projectId, id))
        if (stopped || error) return
        if (!blob?.size) {
          error = 'exportUx.imageFailed'
          return
        }
        bytes += blob.size
        if (bytes > MAX_BYTES) {
          error = 'exportUx.printLimit'
          return
        }
        const url = URL.createObjectURL(blob)
        urls.push(url)
        for (const img of targets) img.src = url
      } catch {
        error = 'exportUx.imageFailed'
      }
    }
  }
  for (let i = 0; i < Math.min(files.size, PARALLEL); i += 1) void worker()

  return {
    status() {
      if (error) return { error }
      if (images.length !== content.count) return { error: 'exportUx.imageFailed' }
      let loaded = 0
      for (const image of images) {
        if (!root.contains(image)) return { error: 'exportUx.imageFailed' }
        if (!image.getAttribute('src') || !image.complete) continue
        if (!(image.naturalWidth > 0)) return { error: 'exportUx.imageFailed' }
        loaded += 1
      }
      if (loaded !== content.count) return { loaded, ready: false }
      if (
        root.querySelectorAll('img').length !== content.count ||
        root.querySelector('.rte-img-missing')
      )
        return { error: 'exportUx.imageFailed' }
      const pending = content.references && root.querySelector('a[data-item-id], a[data-doc-id]')
      return { loaded, ready: !pending }
    },
    stop() {
      stopped = true
      for (const url of urls.splice(0)) URL.revokeObjectURL(url)
    },
  }
}
