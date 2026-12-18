// ============================================================================
//  useItemDeepLink — `?item=<id>` ile ayrıntı modalını URL'ye bağlar.
//   - viewRow değişince URL'deki `item` güncellenir (kapanınca silinir)
//   - URL'de `item` varsa ve kayıt `rows` içinde bulunursa modal açılır
//   - Liste YÜKLENDİKTEN sonra kayıt yine yoksa (çöp kutusunda / okuma izni
//     nedeniyle görünmüyor) sessizce yok sayılmaz: "kayıt bulunamadı ya da
//     görünür değil" bildirimi gösterilir. `probe(id)` (örn. GET /testcases/:id)
//     verilirse önce sunucuya sorulur: 404 / silinmiş -> bildirim; erişilebilir
//     canlı kayıt -> modal açılır.
// ============================================================================
import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { emitNotice } from '../utils/notify.js'

export function useItemDeepLink(rows, viewRow, setViewRow, { ready = false, probe } = {}) {
  const [params, setParams] = useSearchParams()
  const item = params.get('item')
  const viewRef = useRef(viewRow)
  viewRef.current = viewRow
  const prevId = useRef(null)
  const checked = useRef(null)

  // URL -> modal
  useEffect(() => {
    if (!item || viewRef.current?.id === item) return
    const row = (rows || []).find((r) => r.id === item)
    if (row) return setViewRow(row)
    // Bulunamadi: liste yuklenmeden karar verme; ayni kimlik icin YALNIZ BIR kez sor.
    if (!ready || checked.current === item) return
    checked.current = item
    const notFound = () => emitNotice('deeplink.notFound', 'info')
    if (!probe) return notFound()
    let alive = true
    Promise.resolve(probe(item)).then(
      (found) => {
        if (!alive) return
        if (found && !found.deletedAt) setViewRow(found)
        else notFound()
      },
      () => alive && notFound(),
    )
    return () => {
      alive = false
    }
  }, [item, rows, setViewRow, ready, probe])

  // modal -> URL (yalnız açık kayıt DEĞİŞTİĞİNDE; ilk yüklemede derin bağlantıyı silmez)
  useEffect(() => {
    const id = viewRow?.id ?? null
    if (id === prevId.current) return
    prevId.current = id
    if ((params.get('item') || null) === id) return
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (id) next.set('item', id)
        else next.delete('item')
        return next
      },
      { replace: true },
    )
  }, [viewRow, params, setParams])
}
