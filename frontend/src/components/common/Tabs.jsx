// ============================================================================
//  Tabs.jsx — Erisilebilir sekme cubugu (WAI-ARIA tabs deseni, FE-28/UI-19).
//    <TabList idPrefix="x" tabs={[{key,label}]} value onChange ariaLabel />
//    <div {...tabPanelProps('x', key)}> ...icerik... </div>
//  * role=tablist/tab, aria-selected, aria-controls (= panel id'si)
//  * Yalniz secili sekme Tab ile odaklanir (roving tabindex); ok tuslari
//    (Sol/Sag, Yukari/Asagi), Home/End sekmeler arasinda gezdirir ve secer.
// ============================================================================
import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useEffect, useLayoutEffect, useRef } from 'react'
import '../../styles/motion-shell.css'

const tabId = (prefix, key) => `${prefix}-tab-${key}`
const panelId = (prefix, key) => `${prefix}-panel-${key}`

/** Sekme paneli icin ARIA ozellikleri (idPrefix + key, TabList ile ayni). */
export function tabPanelProps(prefix, key) {
  return {
    role: 'tabpanel',
    id: panelId(prefix, key),
    'aria-labelledby': tabId(prefix, key),
    tabIndex: 0,
  }
}

export function TabList({
  idPrefix,
  tabs,
  value,
  onChange,
  ariaLabel,
  className = '',
  tabClassName = () => '',
  testIdPrefix,
  as: Tag = 'div',
}) {
  const refs = useRef({})
  // Sekme değişince yeni panel yatay kayarak gelir (sağdaki sekmeye geçişte sağdan, soldakine soldan).
  // Panel bu bileşenin dışında çizildiği için id ile bulunur; ilk çizimde ve tek sekmede çalışmaz.
  const prevKey = useRef(value)
  const slideTimer = useRef(null)
  useLayoutEffect(() => {
    const from = prevKey.current
    prevKey.current = value
    if (from === value || typeof document === 'undefined') return
    const a = tabs.findIndex((tb) => tb.key === from)
    const b = tabs.findIndex((tb) => tb.key === value)
    if (a < 0 || b < 0) return
    const panel = document.getElementById(panelId(idPrefix, value))
    if (!panel) return
    const cls = b > a ? 'sx-tab-in-r' : 'sx-tab-in-l'
    panel.classList.remove('sx-tab-in-r', 'sx-tab-in-l')
    // Sınıfı kaldırıp yeniden eklemek animasyonu yeniden başlatır.
    void panel.offsetWidth
    panel.classList.add(cls)
    clearTimeout(slideTimer.current)
    slideTimer.current = setTimeout(() => panel.classList.remove(cls), sure(motionDuration(300)))
  }, [value, tabs, idPrefix])
  useEffect(() => () => clearTimeout(slideTimer.current), [])
  // Şerit taşıyorsa seçili sekme görünür yere gelir; sayfa düşeyde oynamaz.
  useEffect(() => {
    const tab = refs.current[value]
    const strip = tab?.parentElement
    if (strip && strip.scrollWidth > strip.clientWidth)
      tab.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [value])
  const move = (e, index) => {
    // Devre dışı sekmeler (tab.disabled) klavyeyle atlanır.
    const enabled = tabs.map((tb, i) => (tb.disabled ? -1 : i)).filter((i) => i >= 0)
    if (!enabled.length) return
    const pos = enabled.indexOf(index)
    let next = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = enabled[(pos + 1) % enabled.length]
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = enabled[(pos - 1 + enabled.length) % enabled.length]
    else if (e.key === 'Home') next = enabled[0]
    else if (e.key === 'End') next = enabled[enabled.length - 1]
    if (next === null) return
    e.preventDefault()
    const k = tabs[next].key
    onChange(k)
    refs.current[k]?.focus()
  }
  return (
    <Tag role="tablist" aria-label={ariaLabel} className={className}>
      {tabs.map((tab, i) => {
        const active = tab.key === value
        return (
          <button
            key={tab.key}
            ref={(el) => {
              refs.current[tab.key] = el
            }}
            type="button"
            role="tab"
            id={tabId(idPrefix, tab.key)}
            aria-selected={active}
            aria-controls={panelId(idPrefix, tab.key)}
            tabIndex={active ? 0 : -1}
            aria-disabled={tab.disabled || undefined}
            onClick={() => !tab.disabled && onChange(tab.key)}
            onKeyDown={(e) => move(e, i)}
            data-testid={testIdPrefix ? `${testIdPrefix}${tab.key}` : undefined}
            data-icon-only={tab.iconOnly ? '' : undefined}
            className={tabClassName(active, tab)}
          >
            {tab.content ?? tab.label}
          </button>
        )
      })}
    </Tag>
  )
}
