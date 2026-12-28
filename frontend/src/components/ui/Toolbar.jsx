// ============================================================================
//  Toolbar.jsx — Araç çubuğu (role=toolbar). Çocuklar sırayla dizilir; `end`
//  alanı sağa yaslanır.
//
//  ToolbarActions — başlıktaki işlem düğmeleri ve (varsa) üç nokta menüsü:
//    <ToolbarActions menu={<Menu … items={…} />}>
//      <Button variant="primary" …/> <IconButton data-toolbar-keep="" …/> …
//    </ToolbarActions>
//  Tema sınır koymuyorsa çocuklar ve menü olduğu gibi çizilir. Sınır varsa (utils/
//  themeTraits.js) birincil düğme, `data-toolbar-keep` taşıyanlar ve ilk düğmeler görünür
//  (`data-toolbar-keep="icon"` sınıra girmez),
//  kalanı aynı menünün başına yazılı satır olarak girer. Yalnız `onClick` taşıyan Button /
//  IconButton menüye girer; kendi menüsü olan öğe görünür kalır.
// ============================================================================
import { Children, cloneElement, Fragment, isValidElement } from 'react'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { IconMore } from '../common/Icons.jsx'
import { Button, IconButton } from './Button.jsx'
import Menu from './Menu.jsx'
import useMediaQuery from './useMediaQuery.js'

export default function Toolbar({ label, children, end = null, className = '' }) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={`flex flex-wrap items-center gap-2 ${className}`}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      {end && <div className="flex shrink-0 items-center gap-2">{end}</div>}
    </div>
  )
}

// İç içe parçalardaki sıra numaraları çakışır; anahtar dıştaki parçanınkiyle birlikte verilir.
const flatten = (children, prefix = '') =>
  Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [child]
    const key = prefix + child.key
    return child.type === Fragment
      ? flatten(child.props.children, key)
      : [prefix ? cloneElement(child, { key }) : child]
  })
const isAction = (el) =>
  isValidElement(el) &&
  (el.type === Button || el.type === IconButton) &&
  typeof el.props.onClick === 'function'
const textOf = (node) =>
  Children.toArray(node)
    .map((child) =>
      typeof child === 'string' || typeof child === 'number'
        ? String(child)
        : isValidElement(child)
          ? textOf(child.props.children)
          : '',
    )
    .join(' ')
    .replace(/[▴▾]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const nameOf = ({ props }) => props['aria-label'] || props.label || textOf(props.children)

function menuItem(el, index) {
  const { props } = el
  const [first] = Children.toArray(props.children)
  return {
    key: `toolbar-${props['data-testid'] || index}`,
    label: nameOf(el),
    icon: isValidElement(first) ? first : undefined,
    description: props['aria-description'] || props.title,
    shortcut: props.shortcut || undefined,
    disabled: props.disabled,
    testId: props['data-testid'],
    onSelect: () => props.onClick(),
  }
}

export function ToolbarActions({ children, menu = null }) {
  const { maxActions } = useThemeTraits()
  const narrow = useMediaQuery('(max-width: 1023px)')
  if (maxActions === Infinity)
    return (
      <>
        {children}
        {menu}
      </>
    )
  const all = flatten(children)
  // `icon`: sınırdan sayılmaz, simge olarak hep görünür (Geri al / Yinele).
  const kept = (el) => el.props['data-toolbar-keep'] === 'icon'
  const actions = all.filter(isAction)
  const limit = narrow ? 1 : maxActions
  const rank = (el) =>
    el.props.variant === 'primary' ? 0 : 'data-toolbar-keep' in el.props ? 1 : 2
  const free = actions.filter((el) => !kept(el)).sort((a, b) => rank(a) - rank(b))
  const shown = new Set([...actions.filter(kept), ...free.slice(0, limit)])
  // Üç nokta zaten varsa ya da birden çok düğme sığmıyorsa menüye taşınır.
  const rest = actions.filter((el) => !shown.has(el))
  if (rest.length === 1 && !menu) shown.add(rest.pop())
  const moved = rest.map(menuItem)
  const en = typeof document !== 'undefined' && document.documentElement.lang.startsWith('en')
  const own = menu?.props.items || []
  const items = [
    ...moved,
    ...own.map((item, i) => (i === 0 && moved.length ? { ...item, separatorBefore: true } : item)),
  ]
  const separator = (el) => isValidElement(el) && el.props['data-toolbar-separator'] != null
  const alone = all.filter((el) =>
    isAction(el) ? shown.has(el) && el.props.variant === 'primary' : !separator(el),
  )
  // Yan yana işlemler tek kapsülde durur; birincil düğme ayrıdır.
  const grouped = actions.filter((el) => shown.has(el) && el.props.variant !== 'primary')
  return (
    <>
      {alone}
      {(grouped.length > 0 || items.length > 0) && (
        <div className="gx-group">
          {grouped}
          {items.length > 0 &&
            (menu ? (
              cloneElement(menu, { items })
            ) : (
              <Menu
                label={en ? 'More actions' : 'Diğer işlemler'}
                trigger={<IconMore size={16} />}
                items={items}
              />
            ))}
        </div>
      )}
    </>
  )
}
