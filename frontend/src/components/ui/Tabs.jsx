// ============================================================================
//  Tabs.jsx — Sekmeler. Erişilebilirlik ve klavye davranışı common/Tabs.jsx
//  (TabList + tabPanelProps) üzerindedir; bu dosya tasarım sisteminin görünümünü
//  verir. variant: 'underline' (sayfa/panel sekmesi) · 'segment' (mod seçici).
// ============================================================================
import { TabList, tabPanelProps } from '../common/Tabs.jsx'

const WRAP = {
  underline: 'flex gap-1 border-b border-ui-line',
  segment: 'inline-flex gap-0.5 rounded-lg bg-ui-surface-3 p-0.5',
}
const TAB = {
  underline: (active) =>
    `ui-focus -mb-px inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-[13px] font-semibold transition-colors ${
      active
        ? 'border-ui-accent text-ui-accent-soft-fg'
        : 'border-transparent text-ui-text-2 hover:text-ui-text'
    }`,
  segment: (active) =>
    `ui-focus inline-flex h-7 items-center rounded-md px-3 text-xs font-semibold transition-colors ${
      active ? 'bg-ui-surface text-ui-text shadow-e1' : 'text-ui-text-2 hover:text-ui-text'
    }`,
}

export function Tabs({ variant = 'underline', className = '', ...props }) {
  return (
    <TabList
      {...props}
      className={`${WRAP[variant]} ${className}`}
      tabClassName={(active, tab) =>
        TAB[variant](active) + (tab?.disabled ? ' cursor-not-allowed opacity-50' : '')
      }
    />
  )
}

export { tabPanelProps }
export default Tabs
