import { useLayoutEffect, useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import Menu from '../ui/Menu.jsx'
import { IconDevices } from '../common/glyphs.jsx'
import ToolbarIcon from './ToolbarIcon.jsx'

// Only expose the same destinations as the project navigation. The router
// retains control of permission checks and outstanding edit confirmations.
export function presentationPages(workspaces, navigation) {
  const entries = new Map()
  for (const workspace of workspaces) {
    for (const item of navigation[workspace.id] || []) {
      if (!entries.has(item.id) && !item.hidden && !item.disabled) entries.set(item.id, item)
    }
  }
  return [...entries.values()]
}

export default function PresentationBar({ pages, activeId, pageLabel, onNavigate, onExit }) {
  const en = useLang().lang === 'en'
  const bar = useRef(null)
  const title = en ? 'Presentation' : 'Sunum'
  const exit = en ? 'Exit presentation' : 'Sunumdan çık'
  const previous = en ? 'Previous section' : 'Önceki bölüm'
  const next = en ? 'Next section' : 'Sonraki bölüm'
  const index = pages.findIndex((item) => item.id === activeId)
  const section = pages[index]?.label || pageLabel
  const go = (item) => {
    if (item && item.id !== activeId) onNavigate(item.target?.page || item.id, item.target?.search)
  }
  function navigateWithKeys(event) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      !event.currentTarget.contains(event.target) ||
      !event.target.closest('.gx-present-mid button')
    )
      return
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!step) return
    event.preventDefault()
    event.stopPropagation()
    go(pages[index + step])
  }
  useLayoutEffect(() => {
    bar.current?.querySelector('.gx-present-title')?.focus({ preventScroll: true })
  }, [])
  return (
    <header
      ref={bar}
      className="gx-topbar gx-presentation"
      aria-label={title}
      onKeyDown={navigateWithKeys}
    >
      <div className="gx-bar-actions gx-present-bar">
        <span className="gx-present-brand" title={title}>
          <IconDevices size={16} />
          <span>{title}</span>
        </span>
        <div className="gx-present-mid">
          <button
            type="button"
            className="ui-focus gx-present-arrow"
            title={previous}
            aria-label={previous}
            disabled={index <= 0}
            onClick={() => go(pages[index - 1])}
          >
            <ToolbarIcon name="back" />
          </button>
          <Menu
            label={(en ? 'Sections' : 'Bölümler') + ' · ' + section}
            triggerClassName="ui-focus gx-present-title"
            tooltip={false}
            buttonProps={{ title: section }}
            trigger={
              <>
                <span>{section}</span>
                <ToolbarIcon name="down" size={14} />
              </>
            }
            panelName="presentation"
            panelWidth={288}
            align="viewport-center"
            items={pages.map((item) => ({
              key: item.id,
              label: item.label,
              selected: item.id === activeId,
              trailing: item.id === activeId ? <ToolbarIcon name="check" /> : null,
              onSelect: () => go(item),
            }))}
          />
          <button
            type="button"
            className="ui-focus gx-present-arrow"
            title={next}
            aria-label={next}
            disabled={index + 1 >= pages.length}
            onClick={() => go(pages[index + 1])}
          >
            <ToolbarIcon name="forward" />
          </button>
          <span className="gx-present-count" aria-live="polite">
            {index + 1} / {pages.length}
          </span>
        </div>
        <button
          type="button"
          className="ui-focus gx-present-exit"
          title={exit}
          aria-label={exit}
          aria-keyshortcuts="Escape"
          onClick={onExit}
        >
          <ToolbarIcon name="close" />
          <span>{exit}</span>
          <kbd>Esc</kbd>
        </button>
      </div>
    </header>
  )
}
