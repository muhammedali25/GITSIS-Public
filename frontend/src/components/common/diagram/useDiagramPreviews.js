import { useEffect } from 'react'
import { decodeDiagram, DIAGRAM_ATTR } from './diagramModel.js'
import { diagramPreviewUrl } from './diagramCanvas.js'
import { cancelTransfer } from './diagramTransfer.js'

// Keep the saved file as the authoritative fallback. Only draw after the file
// resolver has granted access (or the document itself contains an inline PNG).
// The editor serializer discards srcset, preserving the original file and model.
export function useDiagramPreviews(ref, enabled, source = null) {
  useEffect(() => {
    const root = ref.current
    if (!root || !enabled) return
    const previews = new Map()
    let printing = false
    function release(img) {
      const current = previews.get(img)
      if (current) cancelTransfer(img)
      if (current && img.getAttribute('srcset') === current.url) img.removeAttribute('srcset')
      previews.delete(img)
    }
    function refresh() {
      for (const img of previews.keys()) if (!root.contains(img)) release(img)
      const images = source ? [root] : root.querySelectorAll('img[' + DIAGRAM_ATTR + ']')
      for (const img of images) {
        const src = img.getAttribute('src') || ''
        const attr = source || img.getAttribute(DIAGRAM_ATTR)
        const dark = !printing && !!img.closest('.dark')
        const previous = previews.get(img)
        if (previous && previous.src === src && previous.attr === attr && previous.dark === dark)
          continue
        release(img)
        if (
          !src.startsWith('blob:') &&
          !(!img.hasAttribute('data-file-id') && /^data:image\/png;base64,/i.test(src))
        )
          continue
        const model = decodeDiagram(attr)
        if (!model) continue
        try {
          const url = diagramPreviewUrl(model, dark)
          if (!url?.startsWith('data:image/png;base64,')) continue
          previews.set(img, { url, attr, dark, src })
          img.setAttribute('srcset', url)
        } catch {
          // Unsupported canvas, legacy image or unavailable fonts: use the saved PNG.
        }
      }
    }
    const watch = new MutationObserver(refresh)
    watch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-palette'],
    })
    watch.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['src', DIAGRAM_ATTR],
    })
    const before = () => {
      printing = true
      refresh()
    }
    const after = () => {
      printing = false
      refresh()
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    refresh()
    return () => {
      watch.disconnect()
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
      for (const img of previews.keys()) release(img)
    }
  }, [ref, enabled, source])
}
