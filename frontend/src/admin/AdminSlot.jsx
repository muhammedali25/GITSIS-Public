// ============================================================================
//  AdminSlot.jsx — Yönetim sayfasının sayısı (`count`) ve ana işi (`action`) konsolun başlık
//  satırına yerleşir. Satır yoksa (tek başına çizim) çocuklar bulundukları yerde kalır.
//    <AdminSlot name="count">23 kullanıcı</AdminSlot>
// ============================================================================
import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'

const slotId = (name) => 'admin-slot-' + name

export default function AdminSlot({ name, children }) {
  const [host, setHost] = useState(null)
  useLayoutEffect(() => setHost(document.getElementById(slotId(name))), [name])
  return host ? createPortal(children, host) : <>{children}</>
}

/** Başlık satırındaki yer. Kutusu yoktur, çocuklar satırın öğesi olur. */
export function SlotHost({ name, className = '' }) {
  return <span id={slotId(name)} className={`contents ${className}`} />
}
