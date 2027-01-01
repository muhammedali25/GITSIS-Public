// Kayıt ve veri durumu yazısı: metin hemen değişir, yalnız yeni yazı belirir (index.css
// `.gx-status-text`). `name` durumun adıdır; saat ya da sayaç tıkı durumu değiştirmez.
import { useRef } from 'react'

export default function StatusText({ name, children }) {
  const first = useRef(name)
  const changed = useRef(false)
  if (name !== first.current) changed.current = true
  return (
    <span key={name} className={changed.current ? 'gx-status-text' : undefined}>
      {children}
    </span>
  )
}
