// ============================================================================
//  PanelSection.jsx — madde panelinin açılıp kapanan bölümü (görev tanımı 27 §5).
//  Her bölüm aynı biçimdedir: tam genişlikte başlık düğmesi (aria-expanded) ve
//  altında içerik. Kapalı bölümün içeriği ÇİZİLMEZ (veri istenmez).
// ============================================================================
import { useId } from 'react'
import { IconChevron } from '../common/Icons.jsx'

export default function PanelSection({ id, title, icon: Icon = null, open, onToggle, children }) {
  const uid = useId()
  const bodyId = `${uid}-body`
  const headId = `${uid}-head`
  return (
    <section
      className="gx-panel-section rounded-lg border border-ui-line bg-ui-surface"
      data-section={id}
    >
      <h3>
        <button
          type="button"
          id={headId}
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={onToggle}
          data-testid={`view-subtab-${id}`}
          className="ui-focus flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
        >
          <span
            aria-hidden="true"
            className={`text-ui-text-3 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
          >
            <IconChevron size={14} />
          </span>
          {Icon && <Icon size={14} className="shrink-0 text-ui-text-3" />}
          <span className="min-w-0 flex-1 truncate">{title}</span>
        </button>
      </h3>
      {open && (
        <div
          id={bodyId}
          role="region"
          aria-labelledby={headId}
          className="border-t border-ui-line px-3 py-3"
        >
          {children}
        </div>
      )}
    </section>
  )
}
