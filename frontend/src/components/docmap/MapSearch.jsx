// ============================================================================
//  MapSearch.jsx — Haritada bul (madde 3): küçük arama alanı. Yazdıkça kod / başlığa göre
//  eşleşmeyenler soluklaşır; Enter sıradaki eşleşmeye gider (Shift+Enter öncekine), eşleşme
//  ortalanır ve kısa süre parlar; Escape kapatır (odak açan öğeye döner).
// ============================================================================
import { useEffect, useRef } from 'react'
import useImeKeyDown from '../../hooks/useImeKeyDown.js'
import { IconClose, IconSearch } from '../common/Icons.jsx'

export default function MapSearch({ t, q, count, index, onChange, onStep, onClose }) {
  const ref = useRef(null)
  const searchKeys = useImeKeyDown((e) => {
    e.stopPropagation()
    if (e.key === 'Enter') {
      e.preventDefault()
      onStep(e.shiftKey ? -1 : 1)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  })
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
  }, [])
  const status = !q.trim()
    ? ''
    : count
      ? t('dmap.search.count', { i: index >= 0 ? index + 1 : 0, n: count })
      : t('dmap.search.none')
  return (
    <div
      data-dm-overlay=""
      role="search"
      onPointerDown={(e) => e.stopPropagation()}
      className="dm-chip pointer-events-auto flex items-center gap-1.5 rounded-lg border border-ui-line bg-ui-surface py-1 pl-2 pr-1 shadow-e2"
    >
      <IconSearch size={14} className="shrink-0 text-ui-text-3" />
      <input
        ref={ref}
        type="search"
        value={q}
        aria-label={t('dmap.search.label')}
        aria-describedby="dm-search-help"
        placeholder={t('dmap.search.placeholder')}
        onChange={(e) => onChange(e.target.value)}
        {...searchKeys}
        data-testid="dm-search"
        className="h-7 w-44 bg-transparent text-sm text-ui-text outline-none placeholder:text-ui-text-3"
      />
      <span
        role="status"
        className="min-w-[3rem] text-right text-xs tabular-nums text-ui-text-3"
        data-testid="dm-search-count"
      >
        {status}
      </span>
      <span id="dm-search-help" className="sr-only">
        {t('dmap.search.help')}
      </span>
      <button
        type="button"
        onClick={onClose}
        aria-label={t('dmap.search.close')}
        className="ui-focus inline-flex h-6 w-6 items-center justify-center rounded text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text"
      >
        <IconClose size={12} />
      </button>
    </div>
  )
}
