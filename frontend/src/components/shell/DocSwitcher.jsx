// ============================================================================
//  DocSwitcher.jsx — Belge değiştirici (2b-3, Y-8): "Belgeler ▾" düğmesi açılır, içinde arama kutusu
//  (combobox) ve belge tipine göre gruplu liste (listbox) + "Son açılanlar". Ok tuşları gezinir, Enter
//  açar, Esc kapatır ve odağı düğmeye iade eder. Açılır pencere body'ye taşınır (alt gezintinin yatay
//  kaydırması kırpmasın).
// ============================================================================
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import useImeKeyDown from '../../hooks/useImeKeyDown.js'
import Tooltip from '../ui/Tooltip.jsx'
import { IconChevron, IconSearch } from '../common/Icons.jsx'
import { docIdOf, groupDocItems } from './docSwitch.js'
import { StarGlyph } from './FavoriteStar.jsx'
import { useActiveProjectId, useFavorites } from './useFavorites.js'

export default function DocSwitcher({ docItems, activeId, typeNames, recentIds, onOpen }) {
  const { t } = useLang()
  const uid = useId()
  const activeProjectId = useActiveProjectId()
  const favs = useFavorites()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const btn = useRef(null)
  const panel = useRef(null)
  const input = useRef(null)
  const list = useRef(null)

  const favoriteIds = useMemo(
    () =>
      favs.list
        .filter((f) => f.entityType === 'document')
        .map((f) => f.entityId)
        .filter((id) => docItems.some((d) => docIdOf(d) === id)),
    [favs.list, docItems],
  )
  const groups = useMemo(
    () => groupDocItems(docItems, { query, typeNames, recentIds, favoriteIds }),
    [docItems, query, typeNames, recentIds, favoriteIds],
  )
  const flat = useMemo(
    () => groups.flatMap((g) => g.items.map((it) => ({ g: g.id, it }))),
    [groups],
  )

  useEffect(() => {
    if (!open) return undefined
    const r = btn.current?.getBoundingClientRect()
    if (r)
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 328)), top: r.bottom + 4 })
    const raf = requestAnimationFrame(() => input.current?.focus())
    const onDown = (e) => {
      if (!panel.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])
  useEffect(() => setActive(0), [open])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active, groups])

  const close = () => {
    setOpen(false)
    setQuery('')
    btn.current?.focus()
  }
  const choose = (entry) => {
    if (!entry) return
    setOpen(false)
    setQuery('')
    onOpen(entry.it)
  }
  const searchKeys = useImeKeyDown((e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => (flat.length ? (a + 1) % flat.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => (flat.length ? (a - 1 + flat.length) % flat.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(flat[active])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  })

  const current = docItems.find((it) => it.id === activeId)
  // Odak arama alanında kalır. İpucunu panelin dışına yerleştirerek seçenekleri açıkta tut.
  const activeTitle = flat[active]?.it.title
  let index = -1
  return (
    <div className="flex shrink-0 items-center">
      <Tooltip label={current?.title} disabled={open}>
        <button
          ref={btn}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          data-testid="doc-switcher"
          className="ui-focus -mb-px inline-flex h-full shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-[13px] font-semibold text-ui-text-2 hover:text-ui-text"
        >
          {t('nav2.docsw.button', { n: docItems.length })}
          <IconChevron size={11} className="rotate-90" />
        </button>
      </Tooltip>
      {open &&
        createPortal(
          <Tooltip label={activeTitle}>
            <div
              ref={panel}
              role="group"
              aria-label={t('nav2.docsw.list')}
              style={{ position: 'fixed', left: pos.left, top: pos.top, width: 320 }}
              className="z-[60] rounded-lg border border-ui-line bg-ui-surface text-ui-text shadow-e2"
              data-testid="doc-switcher-panel"
            >
              <div className="flex items-center gap-2 border-b border-ui-line px-2.5">
                <IconSearch size={14} className="shrink-0 text-ui-text-3" />
                <input
                  ref={input}
                  type="text"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls={`${uid}-list`}
                  aria-autocomplete="list"
                  aria-activedescendant={flat.length ? `${uid}-o-${active}` : undefined}
                  aria-label={t('nav2.docsw.search')}
                  data-ot-arama=""
                  placeholder={t('nav2.docsw.search')}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setActive(0)
                  }}
                  {...searchKeys}
                  data-testid="doc-switcher-input"
                  className="h-9 w-full bg-transparent text-[13px] outline-none placeholder:text-ui-text-3"
                />
              </div>
              <div
                ref={list}
                id={`${uid}-list`}
                role="listbox"
                aria-label={t('nav2.docsw.list')}
                className="max-h-72 overflow-y-auto py-1"
              >
                {flat.length === 0 && (
                  <p role="status" className="px-3 py-4 text-center text-[13px] text-ui-text-3">
                    {t('nav2.docsw.none')}
                  </p>
                )}
                {groups.map((g) => (
                  <div key={g.id} role="group" aria-labelledby={`${uid}-g-${g.id}`}>
                    <div
                      id={`${uid}-g-${g.id}`}
                      className="px-3 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ui-text-3"
                    >
                      {g.id === 'favorites'
                        ? t('fav.group')
                        : g.id === 'recent'
                          ? t('nav2.docsw.recent')
                          : g.name || t('nav2.docsw.noType')}
                    </div>
                    {g.items.map((it) => {
                      index += 1
                      const i = index
                      const sel = i === active
                      return (
                        <div
                          key={`${g.id}:${it.id}`}
                          id={`${uid}-o-${i}`}
                          role="option"
                          aria-selected={sel}
                          data-testid="doc-switcher-option"
                          data-doc={docIdOf(it)}
                          onMouseMove={() => setActive(i)}
                          onClick={() => choose({ g: g.id, it })}
                          className={`mx-1 flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] ${
                            sel ? 'bg-ui-accent-soft text-ui-accent-soft-fg' : 'text-ui-text'
                          }`}
                        >
                          <span className="shrink-0 font-mono text-xs font-bold">{it.label}</span>
                          <span className="min-w-0 flex-1 truncate">
                            {String(it.title || '').replace(`${it.label} — `, '')}
                          </span>
                          {activeProjectId && (
                            <button
                              type="button"
                              tabIndex={-1}
                              data-testid="doc-switcher-fav"
                              aria-pressed={favs.has('document', docIdOf(it))}
                              aria-label={
                                favs.has('document', docIdOf(it)) ? t('fav.remove') : t('fav.add')
                              }
                              onClick={(e) => {
                                e.stopPropagation()
                                favs
                                  .toggle({
                                    projectId: activeProjectId,
                                    entityType: 'document',
                                    entityId: docIdOf(it),
                                    code: it.label,
                                    title: it.title,
                                  })
                                  .catch(() => {})
                              }}
                              className={`shrink-0 rounded p-0.5 hover:bg-ui-surface-3 ${
                                favs.has('document', docIdOf(it))
                                  ? 'text-ui-warn'
                                  : 'text-ui-text-3'
                              }`}
                            >
                              <StarGlyph size={13} filled={favs.has('document', docIdOf(it))} />
                            </button>
                          )}
                          {activeId === it.id && (
                            <span aria-label={t('nav2.docsw.current')} className="text-xs">
                              ●
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </Tooltip>,
          document.body,
        )}
    </div>
  )
}
