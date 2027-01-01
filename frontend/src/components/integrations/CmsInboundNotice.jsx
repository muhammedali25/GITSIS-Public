// CMS köprüsü: CMS'ten gelen uyarılar — referans verilen bir CMS dokümanının yeni sürümü yayınlandı ya da
// doküman pasife alındı (backend: GET/POST /projects/:pid/cms/inbound-events, kaynak CmsInboundEvent).
// Yalnız açık uyarı varsa görünür; "Gördüm" uyarıyı kapatır. CMS bağlantısı yoksa hiçbir şey göstermez.
import { formatDateTime } from '../../utils/format.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import * as api from '../../services/apiClient.js'

const numbersOf = (v) =>
  (Array.isArray(v) ? v : String(v || '').split(','))
    .map((s) =>
      String(s || '')
        .trim()
        .split(/\s+/)[0]
        .toUpperCase(),
    )
    .filter((s) => /\d/.test(s))

const EVENT_TEXT = {
  new_version: "CMS'te yeni sürüm yayınlandı",
  inactive: "CMS'te pasife alındı",
  active: "CMS'te yeniden yayında",
}

export default function CmsInboundNotice({ projectId, numbers, compact = false }) {
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const trigger = useRef(null)
  const panel = useRef(null)
  useViewportPopup(open && compact, trigger, panel, { align: 'start' })
  usePopupDismiss(open, trigger, panel, (restore) => {
    setOpen(false)
    if (restore) trigger.current?.focus()
  })
  const key = numbersOf(numbers).join(',')
  const base = projectId ? '/projects/' + encodeURIComponent(projectId) + '/cms' : null

  const load = useCallback(() => {
    if (!base || !key) {
      setItems([])
      return () => {}
    }
    let active = true
    const wanted = key.split(',')
    // Tek numara: sunucu süzer; çok numara: projedeki açık uyarılar alınıp burada süzülür.
    api
      .get(base + '/inbound-events', wanted.length === 1 ? { documentNo: wanted[0] } : {})
      .then((d) => {
        if (!active) return
        const list = Array.isArray(d?.items) ? d.items : []
        setItems(list.filter((x) => wanted.includes(String(x.documentNo || '').toUpperCase())))
      })
      .catch(() => active && setItems([]))
    return () => {
      active = false
    }
  }, [base, key])

  useEffect(() => load(), [load])

  if (!items.length) return null
  const ack = async (id) => {
    try {
      await api.post(base + '/inbound-events/' + encodeURIComponent(id) + '/ack', {})
    } catch {
      /* yetki yoksa ya da zaten kapatıldıysa liste yenilenir */
    }
    load()
  }
  const list = (
    <ul className="space-y-1">
      {items.map((x) => (
        <li key={x.id} className="text-xs">
          <span className="font-mono font-semibold">{x.documentNo}</span> ·{' '}
          {EVENT_TEXT[x.event] || x.event}
          {x.version ? (
            <span>
              {' '}
              ({x.previousVersion ? x.previousVersion + ' → ' : ''}
              {x.version})
            </span>
          ) : null}
          {x.title ? <span className="text-slate-500"> · {x.title}</span> : null}
          <span className="text-slate-400"> · {formatDateTime(x.receivedAt)}</span>
          {x.url && /^https?:\/\//i.test(x.url) ? (
            <a className="ml-1 underline" href={x.url} target="_blank" rel="noopener noreferrer">
              CMS'te aç
            </a>
          ) : null}
          <button
            type="button"
            className="ml-2 rounded border border-amber-400 px-1.5 text-[11px]"
            onClick={() => ack(x.id)}
          >
            Gördüm
          </button>
        </li>
      ))}
    </ul>
  )
  if (compact)
    return (
      <span className="relative" data-testid="cms-inbound-notice">
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
          onClick={() => setOpen((v) => !v)}
          title="CMS'te bu dokümanla ilgili değişiklik var"
        >
          CMS:{' '}
          {items.length === 1
            ? EVENT_TEXT[items[0].event] || 'değişiklik'
            : items.length + ' değişiklik'}
        </button>
        {open && (
          <div
            ref={panel}
            className="fixed z-50 w-[28rem] overflow-y-auto max-w-[80vw] rounded-lg border border-amber-300 bg-white p-2 shadow-lg dark:bg-slate-900"
          >
            {list}
          </div>
        )}
      </span>
    )
  return (
    <div
      className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100"
      data-testid="cms-inbound-notice"
    >
      <p className="mb-1 text-xs font-semibold">
        İlgili CMS dokümanlarında değişiklik var — gereksinimi gözden geçirin:
      </p>
      {list}
    </div>
  )
}
