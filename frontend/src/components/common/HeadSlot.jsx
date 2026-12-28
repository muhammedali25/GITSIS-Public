// ============================================================================
//  HeadSlot.jsx — Başlığını kabuğun çizdiği sayfanın kendi işleri de aynı satıra yerleşir.
//  Kabuk yoksa (sunum, tek başına çizim) çocuklar bulundukları yerde kalır.
//    <HeadSlot><Tabs … /></HeadSlot>
// ============================================================================
import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'

export default function HeadSlot({ children }) {
  const [head, setHead] = useState(null)
  useLayoutEffect(() => setHead(document.querySelector('#main-content > .sx-page-head')), [])
  return head ? (
    createPortal(children, head)
  ) : (
    <div className="flex flex-wrap items-center gap-3">{children}</div>
  )
}
