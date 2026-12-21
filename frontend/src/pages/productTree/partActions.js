import { documentMenus } from '../../i18n/documentMenus.js'
import { isPendingId } from './dropTarget.js'

export function partActions(
  id,
  {
    tree,
    expanded,
    onToggle,
    onOpen,
    onExplode,
    onGroup,
    groupedCount,
    onAddChild,
    onEdit,
    onRequestLinkDocs,
    onRequestLinkReqs,
    onRequestDelete,
    onLevels,
    onCms,
  },
  t,
) {
  const label = documentMenus(t('lang.code'))
  const pending = isPendingId(id)
  const en = t('lang.code') === 'en'
  const hasKids = tree.childrenOf?.(id)?.length > 0
  const change = (key, text, handler) =>
    tree.canEdit &&
    handler && {
      key,
      label: text,
      onSelect: () => handler(id),
      disabled: pending,
      reason: pending ? t('pt.err.pending') : undefined,
    }
  const remove = change('delete', label.deleteImpact, onRequestDelete)
  return [
    onOpen && { key: 'open', label: label.part, onSelect: () => onOpen(id) },
    hasKids &&
      onExplode && {
        key: 'explode',
        label: en ? 'Exploded View' : 'Patlatılmış Görünüm',
        onSelect: () => onExplode(id),
      },
    onGroup && {
      key: 'group',
      label: groupedCount
        ? (en ? 'Show Grouped Parts' : 'Toplanan Parçaları Göster') + ` (+${groupedCount})`
        : en
          ? 'Group Leaf Parts'
          : 'Alt Dalı Olmayan Parçaları Topla',
      onSelect: () => onGroup(id),
    },
    change('add', label.child, onAddChild),
    change('docs', label.docs, onRequestLinkDocs),
    change('reqs', label.reqs, onRequestLinkReqs),
    change('edit', label.editPart, onEdit),
    hasKids &&
      onToggle && {
        key: 'toggle',
        label: expanded?.has(id) ? label.collapse : label.expand,
        onSelect: () => onToggle(id),
      },
    tree.canManageLevels && onLevels && { key: 'levels', label: label.levels, onSelect: onLevels },
    tree.canEdit && onCms && { key: 'cms', label: label.cms, onSelect: () => onCms(id) },
    remove && { ...remove, danger: true, separatorBefore: true },
  ].filter(Boolean)
}
