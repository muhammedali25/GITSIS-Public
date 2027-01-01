import { Fragment, useLayoutEffect, useId, useRef, useState } from 'react'
import PreferencesFrame, { FrameSearch } from './PreferencesFrame.jsx'
import { useShell } from '../shell/ShellContext.jsx'
import ToolbarIcon from '../shell/ToolbarIcon.jsx'
import { useLang } from '../../context/LanguageContext.jsx'

const projectSection = (key) => key?.startsWith('project/')

const normalize = (value) =>
  value
    .toLocaleLowerCase('tr-TR')
    .replaceAll('ı', 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

// Navigation only. The selected account form remains mounted when the user
// visits a different category, and the preview links to the same controls.
export default function SettingsRail({ items, active, onSelect, children, workspace }) {
  const { lang } = useLang(),
    en = lang === 'en'
  const { setHelpSheetOpen } = useShell()
  const help = en ? 'Help and resources' : 'Yardım ve kaynaklar'
  const id = useId()
  const [query, setQuery] = useState('')
  const rail = useRef(null)
  const memory = workspace?.settingsRail
  const needle = normalize(query.trim())
  const matches = ([key, label, terms, group]) =>
    normalize([key, label, terms, group].join(' ')).includes(needle)
  const found = items.filter(matches)
  useLayoutEffect(() => {
    if (query) return
    const nav = rail.current
    const carry = memory?.current.position
    if (carry && memory) delete memory.current.position
    if (carry) {
      nav.scrollTop = carry.top
      nav.scrollLeft = carry.left
      const button = Array.from(nav.querySelectorAll('[data-section]')).find(
        (row) => row.dataset.section === carry.key,
      )
      button?.focus({ preventScroll: true })
    }
    const selected = nav.querySelector('[aria-current]')
    if (!selected) return
    const horizontal = getComputedStyle(nav).flexDirection === 'row'
    const outer = nav.getBoundingClientRect()
    const inner = selected.getBoundingClientRect()
    if (!horizontal) {
      const prev = selected.previousElementSibling
      const top = prev?.classList.contains('gp-category')
        ? prev.getBoundingClientRect().top
        : inner.top
      nav.scrollTop +=
        Math.max(0, inner.bottom - outer.bottom + 5) + Math.min(0, top - outer.top - 5)
    } else {
      nav.scrollLeft +=
        Math.max(0, inner.right - outer.right + 5) + Math.min(0, inner.left - outer.left - 5)
    }
  }, [active, query, memory])
  function select(key) {
    const crossRoute = workspace && projectSection(key) !== projectSection(active)
    if (memory && crossRoute) {
      memory.current.position = { key, top: rail.current.scrollTop, left: rail.current.scrollLeft }
    }
    const result = onSelect(key, needle)
    if (memory && crossRoute && result?.then)
      result.then((ok) => {
        if (ok === false) delete memory.current.position
      })
    setQuery('')
  }
  function move(event, group) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const keys = ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Home', 'End']
    if (!keys.includes(event.key)) return
    // Stay in the active form's group. Selecting a row must still run the form's unsaved-change guard.
    const rows = Array.from(rail.current.querySelectorAll('button:not(:disabled)')).filter(
      (button) => button.dataset.group === group && !button.closest('[hidden]'),
    )
    const current = rows.indexOf(event.currentTarget)
    if (current < 0) return
    event.preventDefault()
    const last = rows.length - 1
    const delta = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1
    const next = (current + rows.length + delta) % rows.length
    const target = rows[event.key === 'Home' ? 0 : event.key === 'End' ? last : next]
    if (target === event.currentTarget) return
    target.focus()
    target.click()
  }
  const helpLink = setHelpSheetOpen && (
    <button
      type="button"
      className="ui-focus gp-help-link"
      aria-label={help}
      onClick={() => setHelpSheetOpen(true)}
    >
      <ToolbarIcon name="book" />
      <span>{help}</span>
    </button>
  )
  const searchLabel = en ? 'Search settings' : 'Ayarlarda ara'
  function filterKey(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && found.length) {
      event.preventDefault()
      const option = found.find((item) => !item[4])
      if (option) select(option[0])
    }
    if (event.key === 'Escape' && query) {
      event.stopPropagation()
      event.preventDefault()
      setQuery('')
    }
  }
  const filter = (
    <div className="gp-search-row">
      {workspace ? (
        <FrameSearch
          label={searchLabel}
          aria-controls={id}
          value={query}
          onChange={setQuery}
          onKeyDown={filterKey}
        />
      ) : (
        <input
          type="search"
          autoComplete="off"
          aria-label={searchLabel}
          data-ot-arama=""
          placeholder={searchLabel}
          aria-controls={id}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={filterKey}
        />
      )}
      {!workspace && helpLink}
      {needle && (
        <span role="status" className={workspace ? 'sr-only' : undefined}>
          {found.length === 0
            ? en
              ? 'No matching settings'
              : 'Eşleşen ayar yok'
            : en
              ? found.length + ' results'
              : found.length + ' sonuç'}
        </span>
      )}
    </div>
  )
  function row([key, label, , group, disabled]) {
    return (
      <button
        key={key}
        type="button"
        disabled={disabled}
        data-section={key}
        data-group={group}
        onKeyDown={(event) => move(event, group)}
        onClick={() => select(key)}
        data-testid={projectSection(key) ? 'settings-tab-' + key.slice(8) : undefined}
        aria-current={key === active ? 'location' : undefined}
      >
        {label}
      </button>
    )
  }
  const nav = (
    <nav
      id={id}
      ref={rail}
      className="gp-rail"
      data-settings-glass=""
      aria-label={en ? 'Settings sections' : 'Ayar bölümleri'}
    >
      {found.map((item, index) => (
        <Fragment key={item[0]}>
          {item[3] && item[3] !== found[index - 1]?.[3] && (
            <span className="gp-category" role="heading" aria-level="2">
              {item[3]}
            </span>
          )}
          {row(item)}
        </Fragment>
      ))}
      {!found.length && (
        <button type="button" onClick={() => setQuery('')}>
          {en ? 'Clear search' : 'Aramayı temizle'}
        </button>
      )}
    </nav>
  )
  return (
    <>
      {workspace ? (
        <PreferencesFrame
          {...workspace}
          active={active}
          action={helpLink}
          filter={filter}
          nav={nav}
        >
          {children}
        </PreferencesFrame>
      ) : (
        <div className="gp-settings-layout">
          {filter}
          {nav}
          <div className="gp-settings-content">{children}</div>
        </div>
      )}
    </>
  )
}
