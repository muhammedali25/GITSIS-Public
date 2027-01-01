// ============================================================================
//  DocumentDrawer.jsx — Sağdan açılan, kalıcı olmayan (modal değil) belge çekmecesi. Belgeler
//  kalemlere sürüklenerek ya da seçili kalemde "Bağla" ile bağlanır. Kapanınca odak açana döner.
// ============================================================================
import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, EmptyState, IconButton, Input } from '../../components/ui/index.js'
import { IconCheck, IconClose } from '../../components/common/Icons.jsx'
import { prefersReducedMotion } from '../../utils/motion.js'
import { foldLoose } from '../../utils/search.js'
import { DOCUMENT_MIME, quiet } from './listMoves.js'
import '../../styles/motion-product-tree-panel.css'

const EXIT_MS = motionDuration(200)
const FILTERS = ['all', 'unlinked', 'linked']

function canAnimate() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    !prefersReducedMotion()
  )
}

export default function DocumentDrawer({ tree, open, onClose, selectedId }) {
  const { t } = useLang()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [exiting, setExiting] = useState(false)
  const [shown, setShown] = useState(open)
  const opener = useRef(null)
  const searchRef = useRef(null)
  const canEdit = Boolean(tree.canEdit)

  // Açılırken tetikleyici kaydedilir; kapanırken (çıkış animasyonu bitince) odak ona döner.
  useEffect(() => {
    if (open) {
      opener.current = document.activeElement
      setShown(true)
      setExiting(false)
      searchRef.current?.focus()
      return undefined
    }
    if (!shown) return undefined
    const back = () => {
      setShown(false)
      setExiting(false)
      const el = opener.current
      if (el && document.contains(el)) el.focus?.()
      opener.current = null
    }
    if (!canAnimate()) {
      back()
      return undefined
    }
    setExiting(true)
    const timer = setTimeout(back, sure(EXIT_MS))
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Seçili kalem yokken "Bu kaleme bağlı" süzgeci anlamsızdır: Tümü'ne döner.
  useEffect(() => {
    if (!selectedId && filter === 'linked') setFilter('all')
  }, [selectedId, filter])

  if (!open && !shown) return null

  const selectedName = selectedId && tree.byId?.get(selectedId)?.name
  const linkedHere = new Set(selectedId ? tree.docIdsOf(selectedId) || [] : [])
  const q = foldLoose(query).trim()
  const docs = (tree.documents || []).filter((d) => {
    if (q && !foldLoose(`${d.code} ${d.title}`).includes(q)) return false
    const n = (tree.componentIdsOf(d.id) || []).length
    if (filter === 'unlinked') return n === 0
    if (filter === 'linked') return linkedHere.has(d.id)
    return true
  })

  const toggle = (d) => {
    if (!selectedId) return
    quiet(
      linkedHere.has(d.id)
        ? tree.unlinkDocument(selectedId, d.id)
        : tree.linkDocuments(selectedId, [d.id]),
    )
  }

  return (
    <aside
      role="complementary"
      aria-label={t('ptp.dr.title')}
      data-testid="ptp-drawer"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.stopPropagation()
          onClose?.()
        }
      }}
      className={`pt-side absolute inset-y-0 right-0 flex w-[22rem] max-w-full flex-col border-l border-ui-line bg-ui-surface shadow-e2 ${
        exiting ? 'ptp-drawer-out' : 'ptp-drawer-in'
      }`}
    >
      <header className="flex items-center gap-2 border-b border-ui-line px-3 py-2">
        <h2 className="min-w-0 flex-1 text-[13px] font-semibold text-ui-text">
          {t('ptp.dr.title')}
          {selectedName && <span className="break-words"> · {selectedName}</span>}
        </h2>
        <IconButton label={t('ptp.dr.close')} size="sm" onClick={onClose}>
          <IconClose size={14} />
        </IconButton>
      </header>
      <div className="space-y-2 border-b border-ui-line px-3 py-2">
        <Input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-ot-arama=""
          placeholder={t('ptp.dr.search')}
          aria-label={t('ptp.dr.search')}
        />
        <div role="group" aria-label={t('ptp.dr.filters')} className="flex flex-wrap gap-1">
          {FILTERS.map((f) => {
            const disabled = f === 'linked' && !selectedId
            return (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                disabled={disabled}
                onClick={() => setFilter(f)}
                className={`ui-focus rounded-full border px-2.5 py-0.5 text-xs font-medium disabled:opacity-50 ${
                  filter === f
                    ? 'border-transparent bg-ui-accent-soft text-ui-accent-soft-fg'
                    : 'border-ui-field text-ui-text-2 hover:bg-ui-surface-2'
                }`}
              >
                {t(`ptp.dr.f.${f}`)}
              </button>
            )
          })}
        </div>
        {(q || filter !== 'all') && (
          <p role="status" className="text-xs text-ui-text-2">
            {t('ux262.c.documents', { count: docs.length })}
          </p>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {docs.length === 0 ? (
          <EmptyState title={t('ptp.dr.empty')} illustration="doc" className="py-8" />
        ) : (
          <ul>
            {docs.map((d) => {
              const n = (tree.componentIdsOf(d.id) || []).length
              const linked = linkedHere.has(d.id)
              // Tür ve bağlı kalem sayısı satırda değil, ipucunda.
              const tip = [d.typeCode, n > 0 ? t('ptp.dr.count', { n }) : t('ptp.dr.unlinkedNote')]
                .filter(Boolean)
                .join(' · ')
              return (
                <li
                  key={d.id}
                  draggable={canEdit}
                  title={tip}
                  data-testid={`ptp-doc-${d.id}`}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'link'
                    e.dataTransfer.setData(DOCUMENT_MIME, d.id)
                    e.dataTransfer.setData('text/plain', d.code)
                  }}
                  className={`flex min-h-[36px] items-center gap-2 border-b border-ui-line px-3 py-1.5 hover:bg-ui-surface-2 ${
                    canEdit ? 'cursor-grab active:cursor-grabbing' : ''
                  }`}
                >
                  <span className="min-w-10 shrink-0 font-mono text-xs text-ui-text-2">
                    {d.code}
                  </span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-[13px] text-ui-text">
                    {d.title}
                  </span>
                  {canEdit && selectedId && (
                    <Button
                      size="sm"
                      variant={linked ? 'soft' : 'ghost'}
                      aria-pressed={linked}
                      aria-label={t(linked ? 'ptp.dr.unlinkAria' : 'ptp.dr.linkAria', {
                        code: d.code,
                      })}
                      onClick={() => toggle(d)}
                    >
                      {linked && <IconCheck size={12} />}
                      {t(linked ? 'ptp.dr.linked' : 'ptp.dr.link')}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
