// CMS köprüsü: gereksinimin "İlgili dokümanlar" alanına CMS Doküman Veri Tabanı'ndan numara ekleme.
// Yalnız CMS bağlantısı hazırsa görünür. Eklenen numara, gereksinim içeriği değiştiğinde CMS'e
// "doküman güncellenmeli" bildirimi gitmesini sağlar (backend/src/cmsBridge.js).
import { useEffect, useRef, useState } from 'react'
import * as api from '../../services/apiClient.js'
import CmsInboundNotice from '../integrations/CmsInboundNotice.jsx'

export default function CmsDocumentSuggest({ projectId, value, onChange }) {
  const [ready, setReady] = useState(false)
  const [q, setQ] = useState('')
  const [items, setItems] = useState([])
  const [state, setState] = useState('idle')
  const seq = useRef(0)
  const base = projectId ? '/projects/' + encodeURIComponent(projectId) + '/cms' : null

  useEffect(() => {
    let active = true
    setReady(false)
    if (base)
      api
        .get(base + '/status')
        .then((d) => active && setReady(Boolean(d?.ready)))
        .catch(() => {})
    return () => {
      active = false
    }
  }, [base])

  useEffect(() => {
    const term = q.trim()
    if (!ready || term.length < 2) {
      setItems([])
      setState('idle')
      return
    }
    const n = ++seq.current
    setState('loading')
    const timer = setTimeout(() => {
      api
        .get(base + '/documents', { q: term, limit: 8 })
        .then((d) => {
          if (n !== seq.current) return
          setItems(Array.isArray(d?.items) ? d.items : [])
          setState('done')
        })
        .catch(() => n === seq.current && setState('error'))
    }, 300)
    return () => clearTimeout(timer)
  }, [q, ready, base])

  if (!ready) return null
  const current = String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const add = (no) => {
    if (!current.some((s) => s.toUpperCase().split(/\s+/)[0] === no.toUpperCase()))
      onChange([...current, no].join(', '))
    setQ('')
  }
  return (
    <div className="mt-2 rounded-lg border border-ui-line p-2" data-testid="cms-doc-suggest">
      <CmsInboundNotice projectId={projectId} numbers={current} />
      <input
        className="input"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="CMS'te doküman ara (numara ya da ad)…"
        aria-label="CMS doküman arama"
        autoComplete="off"
      />
      {state === 'loading' && <p className="mt-1 text-[11px] text-slate-400">CMS'te aranıyor…</p>}
      {state === 'error' && <p className="mt-1 text-[11px] text-amber-600">CMS'e ulaşılamadı.</p>}
      {state === 'done' && !items.length && (
        <p className="mt-1 text-[11px] text-slate-400">Eşleşen doküman yok.</p>
      )}
      {items.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-auto text-xs">
          {items.map((d) => (
            <li key={d.documentId ?? d.documentNo}>
              <button
                type="button"
                className="w-full rounded px-2 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                onClick={() => add(d.documentNo)}
              >
                <span className="font-mono">{d.documentNo}</span> · {d.title}
                {d.version ? <span className="text-slate-400"> · v{d.version}</span> : null}
                {d.status && d.status !== 'active' ? (
                  <span className="text-amber-600"> · {d.status}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
