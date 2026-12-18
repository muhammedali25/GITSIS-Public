// useDropGlow.js — 15: sürüklenen bağ için bırakma hedefi parıltısı. Ayrıntı: traceVisualUtils.js.
import { useCallback, useRef, useState } from 'react'
import { DROP_GLOW_STYLE } from './traceVisualUtils.js'

export default function useDropGlow({ onDropLink, accept } = {}) {
  const [active, setActive] = useState(false)
  const depth = useRef(0) // iç öğelerden gelen dragenter/leave çiftlerini dengeler
  const ok = useCallback(
    (e) => !accept || Array.from(e.dataTransfer?.types || []).includes(accept),
    [accept],
  )
  const props = {
    onDragEnter: (e) => {
      if (!ok(e)) return
      depth.current += 1
      setActive(true)
    },
    onDragOver: (e) => {
      if (ok(e)) e.preventDefault()
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setActive(false)
    },
    onDrop: (e) => {
      e.preventDefault()
      depth.current = 0
      setActive(false)
      onDropLink?.(e.dataTransfer?.getData(accept || 'text/plain') ?? '', e)
    },
    'data-drop-active': active ? 'true' : 'false',
  }
  return { active, props, style: active ? DROP_GLOW_STYLE : undefined }
}
