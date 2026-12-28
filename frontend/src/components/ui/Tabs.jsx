// ============================================================================
//  Tabs.jsx — Sekmeler. Erişilebilirlik ve klavye davranışı common/Tabs.jsx
//  (TabList + tabPanelProps) üzerindedir; bu dosya tasarım sisteminin görünümünü
//  verir. variant: 'underline' (sayfa/panel sekmesi) · 'segment' (mod seçici).
// ============================================================================
import { useLayoutEffect, useRef } from 'react'
import { glide } from '../../utils/glassMotion.js'
import { prefersReducedMotion } from '../../utils/motion.js'
import { themeTraits, useThemeTraits } from '../../utils/themeTraits.js'
import { TabList, tabPanelProps } from '../common/Tabs.jsx'

// İki biçim aynı boyda (36 px) ve aynı boşluktadır; ViewSwitch de `segment` ölçülerini kullanır.
const TAB_BASE =
  'ui-focus relative inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-semibold transition-colors '
const WRAP = {
  underline: 'gx-tabs flex min-h-9 items-end gap-0.5 border-b border-ui-line',
  segment: 'gx-tabs inline-flex min-h-9 items-center gap-0.5 rounded-lg bg-ui-surface-3 p-0.5',
}
const TAB = {
  underline: (active) =>
    TAB_BASE + (active ? 'text-ui-accent-soft-fg' : 'text-ui-text-2 hover:text-ui-text'),
  segment: (active) =>
    TAB_BASE +
    `rounded-md ${active ? 'bg-ui-surface text-ui-text shadow-e1' : 'text-ui-text-2 hover:text-ui-text'}`,
}
export const SEGMENT = { wrap: WRAP.segment, item: TAB.segment }

// `icon`: üst çubuktaki görünüm seçici, simge kullanan temada yalnız simgedir; adı ipucunda okunur.
const withIcon = (tab) => {
  if (!tab.icon) return tab
  const Icon = tab.icon
  return {
    ...tab,
    iconOnly: true,
    content: (
      <>
        <Icon size={18} />
        <span>{tab.label}</span>
      </>
    ),
  }
}

export function Tabs({ variant = 'underline', className = '', tabs: list, value, ...props }) {
  const { glyphs } = useThemeTraits()
  const tabs = glyphs ? list.map(withIcon) : list
  const marker = useRef(null)
  const previous = useRef(null)
  // Çizgi seçili düğmeye bağlı kalır. Kaydırma ve boyut değişimi için dinleyici gerekmez.
  useLayoutEffect(() => {
    const line = marker.current
    const tab = line?.parentElement
    const from = previous.current
    previous.current = tab
    if (!tab || !from || tab === from || prefersReducedMotion()) return
    if (from.parentElement !== tab.parentElement) return
    if (from.offsetTop !== tab.offsetTop || !from.offsetWidth || !tab.offsetWidth) return
    if (themeTraits().glass)
      return glide(from.getBoundingClientRect(), tab.getBoundingClientRect(), line)
    const delta = from.offsetLeft - tab.offsetLeft
    const scale = from.offsetWidth / tab.offsetWidth
    line.style.setProperty('--gx-tab-from', `translateX(${delta}px) scaleX(${scale})`)
    line.classList.add('gx-tab-slide')
  }, [list, value])

  const indicator = (
    <span
      ref={marker}
      aria-hidden="true"
      data-tab-indicator=""
      className={`pointer-events-none absolute inset-x-0 rounded-full ${variant === 'underline' ? '-bottom-px border-b-2 border-ui-accent' : 'bottom-0'}`}
    />
  )
  return (
    <TabList
      {...props}
      value={value}
      tabs={tabs.map((tab) =>
        tab.key === value
          ? {
              ...tab,
              content: (
                <>
                  {tab.content ?? tab.label}
                  {indicator}
                </>
              ),
            }
          : tab,
      )}
      className={`${WRAP[variant]} ${className}`}
      tabClassName={(active, tab) =>
        TAB[variant](active) + (tab?.disabled ? ' cursor-not-allowed opacity-50' : '')
      }
    />
  )
}

export { tabPanelProps }
export default Tabs
