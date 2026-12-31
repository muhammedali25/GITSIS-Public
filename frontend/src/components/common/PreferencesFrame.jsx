import { DoneButton } from './ButtonMotions.jsx'
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import ToolbarIcon from '../shell/ToolbarIcon.jsx'
import { IconChevron } from './Icons.jsx'

// Exactly one search control per rail or shortcuts card. The clear button
// never submits a surrounding form or takes focus away from the query.
export function FrameSearch({ value, onChange, label, ...props }) {
  const field = useRef(null)
  const { lang } = useLang()
  const clear = lang === 'en' ? 'Clear search' : 'Aramayı temizle'
  return (
    <div className="gx-frame-search">
      <ToolbarIcon name="search" />
      <input
        ref={field}
        type="search"
        autoComplete="off"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...props}
      />
      {value && (
        <button
          type="button"
          aria-label={clear}
          title={clear}
          className="ui-focus"
          onClick={() => {
            onChange('')
            field.current?.focus({ preventScroll: true })
          }}
        >
          <ToolbarIcon name="close" />
        </button>
      )}
    </div>
  )
}

const FooterSlot = createContext(undefined)

// Only the embedded appearance panel shares the page footer. The movable panel
// and the admin dialog retain their own controls.
export function PreviewAction({ children }) {
  const slot = useContext(FooterSlot)
  if (slot === undefined) return <div className="gp-actions">{children}</div>
  return slot ? createPortal(children, slot) : null
}

export default function PreferencesFrame({
  guide = false,
  title,
  label,
  action,
  filter,
  nav,
  active,
  onDone,
  children,
}) {
  const { lang } = useLang()
  const en = lang === 'en'
  const area = useRef(null)
  const [scrolled, setScrolled] = useState(false)
  const [slot, setSlot] = useState(null)
  useLayoutEffect(() => {
    area.current.scrollTop = 0
    setScrolled(false)
  }, [active])
  return (
    <div className="gp-settings-layout gx-prefs-frame">
      <header className="gx-prefs-head">
        <h1>
          <ToolbarIcon name={guide ? 'book' : 'palette'} size={20} />
          {title}
        </h1>
        {label && (
          <nav aria-label={en ? 'Current section' : 'Etkin bölüm'} data-testid="breadcrumbs">
            <IconChevron size={12} />
            <span aria-current="page">{label}</span>
          </nav>
        )}
        {action}
      </header>
      {filter}
      {nav}
      <div
        ref={area}
        tabIndex={0}
        role="region"
        aria-label={title + (label ? ' · ' + label : '')}
        onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 2)}
        className="gp-settings-content"
      >
        <FooterSlot.Provider value={slot}>{children}</FooterSlot.Provider>
      </div>
      <footer className="gx-prefs-foot">
        <span>{label || title}</span>
        {scrolled && (
          <button
            type="button"
            onClick={() => {
              area.current.scrollTop = 0
              area.current.focus({ preventScroll: true })
            }}
          >
            {en ? 'Back to top' : 'Yukarı çık'}
          </button>
        )}
        <div ref={setSlot} hidden={active !== 'account/appearance'} />
        <DoneButton data-testid={guide ? 'help-close' : 'settings-done'} onClick={onDone}>
          {en ? 'Done' : 'Tamam'}
        </DoneButton>
      </footer>
    </div>
  )
}
