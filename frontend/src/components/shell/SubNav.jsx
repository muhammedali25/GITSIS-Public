// ============================================================================
//  SubNav.jsx — Çalışma alanı içi ikincil gezinme (sekme şeridi). Bugünkü 29
//  düz menü girdisinin yerini alır. Projenin özel menü girdileri (NavManager)
//  burada görünür; bileşen girdileri "Bileşene göre" menüsünde toplanır.
//  Çok sayıda girdi yatay kaydırılır (sayfa yatay taşmaz).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { Menu } from '../ui/index.js'
import { IconChevron, IconComponent, IconPlus } from '../common/Icons.jsx'
import { PAGE_ICONS } from '../common/actionIcons.js'
import DocSwitcher from './DocSwitcher.jsx'
import WorkBadge from './WorkBadge.jsx'
import { useWorkTabMotion } from './shellMotion.js'
import { SECTION_ICONS } from './navigationIcons.jsx'
import { isDocItem, pinnedDocs } from './docSwitch.js'

function flattenComponents(entries, depth = 0, out = []) {
  for (const e of entries) {
    out.push({ ...e, depth })
    if (e.children?.length) flattenComponents(e.children, depth + 1, out)
  }
  return out
}

function DocTab({ it, active, onNavigate }) {
  return (
    <button
      type="button"
      onClick={() => onNavigate(it.target.page, it.target.search)}
      aria-current={active ? 'page' : undefined}
      title={it.title || undefined}
      data-testid={`subnav-${it.id}`}
      className={`ui-focus -mb-px inline-flex shrink-0 items-center border-b-2 px-3 text-[13px] font-semibold transition-colors ${
        active
          ? 'border-ui-accent text-ui-accent-soft-fg'
          : 'border-transparent text-ui-text-2 hover:text-ui-text'
      }`}
    >
      {it.label}
    </button>
  )
}

export default function SubNav({
  items,
  workTabs = false,
  badges = {},
  active,
  onNavigate,
  componentEntries = [],
  onManageMenu = null,
  showComponents = false,
  // 2b-3 (Y-8): belge sekmeleri çoğalınca değiştirici; belge tipi adları ve son açılan belge kimlikleri.
  docTypeNames = {},
  recentDocIds = [],
}) {
  const { t } = useLang()
  const { isProjectLead } = useAuth()
  const comps = showComponents ? flattenComponents(componentEntries) : []
  const compActive = comps.some((c) => c.key === active)
  const visible = items.length > 1 || comps.length > 0 || Boolean(onManageMenu)
  // Camlı temada seçim göstergesi bütün şeritlerde kayan bir damladır.
  const { glass } = useThemeTraits()
  const line = workTabs || glass
  const activeLine = useWorkTabMotion(visible && line ? active : null)
  if (!visible) return null
  const docItems = items.filter(isDocItem)
  const activeDocId = String(active || '').startsWith('spec-doc:') ? String(active).slice(9) : null
  const { pinned, needsSwitcher } = pinnedDocs(docItems, activeDocId, recentDocIds)
  // Sabitlenmemiş belge sekmeleri çizilmez (değiştiriciden açılır); değiştirici ilk belge sekmesinin yerinde durur.
  let switcherDrawn = false
  return (
    <nav
      aria-label={t('shell.subnav')}
      data-testid="shell-subnav"
      data-work-tabs={workTabs || undefined}
      className="gx-subnav flex h-9 shrink-0 items-stretch gap-0.5 overflow-x-auto overflow-y-hidden border-b border-ui-line bg-ui-surface px-2 sm:px-3"
    >
      {items.map((it) => {
        const isActive = active === it.id
        const border = isActive && !line ? 'border-ui-accent' : 'border-transparent'
        const Icon = SECTION_ICONS[it.pageKey] || PAGE_ICONS[it.pageKey]
        if (needsSwitcher && isDocItem(it)) {
          if (!switcherDrawn) {
            switcherDrawn = true
            return (
              <div key="doc-switcher" className="flex items-stretch gap-0.5">
                <DocSwitcher
                  docItems={docItems}
                  activeId={active}
                  typeNames={docTypeNames}
                  recentIds={recentDocIds}
                  onOpen={(d) => onNavigate(d.target.page, d.target.search)}
                />
                {pinned.map((p) => (
                  <DocTab key={p.id} it={p} active={active === p.id} onNavigate={onNavigate} />
                ))}
              </div>
            )
          }
          return null
        }
        return (
          <button
            key={it.id}
            type="button"
            // `target`: kimliği sayfa anahtarı olmayan girdiler (belge sekmeleri: sayfa + sorgu).
            onClick={() =>
              it.target ? onNavigate(it.target.page, it.target.search) : onNavigate(it.id)
            }
            aria-current={isActive ? 'page' : undefined}
            title={it.title || undefined}
            data-testid={`subnav-${it.id}`}
            data-icon-only={workTabs && Icon ? '' : undefined}
            className={`ui-focus -mb-px inline-flex shrink-0 items-center border-b-2 px-3 text-[13px] font-semibold transition-colors ${border} ${
              isActive ? 'text-ui-accent-soft-fg' : 'text-ui-text-2 hover:text-ui-text'
            }`}
          >
            {Icon && <Icon size={14} className="mr-1.5 shrink-0" />}
            {it.label}
            {badges[it.id] && <WorkBadge value={badges[it.id]} />}
            {line && (
              <span
                ref={isActive ? activeLine : null}
                className="gx-work-tab-line"
                aria-hidden="true"
              />
            )}
          </button>
        )
      })}
      {comps.length > 0 && (
        <div className="flex shrink-0 items-center">
          <Menu
            label={t('shell.byComponent')}
            tooltip={false}
            align="start"
            items={comps.map((c) => ({
              key: c.key,
              label: `${'  '.repeat(c.depth)}${c.name} · ${c.count}`,
              onSelect: () => onNavigate(c.key),
            }))}
            triggerClassName={`ui-focus -mb-px inline-flex h-full shrink-0 items-center gap-1.5 border-b-2 px-3 text-[13px] font-semibold ${
              compActive
                ? 'border-ui-accent text-ui-accent-soft-fg'
                : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}
            buttonProps={{ 'data-testid': 'subnav-components' }}
            trigger={
              <>
                <IconComponent size={14} />
                {t('shell.byComponent')}
                <IconChevron size={11} className="rotate-90" />
              </>
            }
          />
        </div>
      )}
      <div className="flex-1" />
      {onManageMenu && isProjectLead && (
        <button
          type="button"
          onClick={onManageMenu}
          data-testid="subnav-manage"
          className="ui-focus inline-flex shrink-0 items-center gap-1 px-3 text-xs font-semibold text-ui-text-3 hover:text-ui-text"
        >
          <IconPlus size={13} />
          {t('nav.manageMenu')}
        </button>
      )}
    </nav>
  )
}
