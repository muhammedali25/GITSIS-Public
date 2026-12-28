import { useLayoutEffect, useState } from 'react'

// Ziyaret özetini App çizer, yerini Genel Bakış verir: özet, sayfanın kendi kartlarından sonra gelir.
let slot = null
const listeners = new Set()

/** Yer ayıran öğenin `ref`i. */
export function setVisitSlot(node) {
  slot = node
  listeners.forEach((notify) => notify(node))
}

export function useVisitSlot() {
  const [node, setNode] = useState(slot)
  // Yer aynı çizimde açılır. Boyamadan önce duyulsun ki özet önce üstte görünüp aşağı atlamasın.
  useLayoutEffect(() => {
    listeners.add(setNode)
    setNode(slot)
    return () => listeners.delete(setNode)
  }, [])
  return node
}
