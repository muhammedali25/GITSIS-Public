// ============================================================================
//  ItemActions.jsx — madde panelinin "İşlemler" bölümü (görev tanımı 27 §5.2):
//  sayfanın verdiği eylemler alt alta, tam genişlikte düğmelerdir; yıkıcı
//  eylemler en alttadır. Yetkisi olmayan eylem listeye hiç gelmez.
//  Eylem: { key, label, onSelect, disabled?, title?, danger? }
// ============================================================================
import { Button } from '../ui/index.js'
import { ITEM_ACTION_ICONS } from '../common/actionIcons.js'

export default function ItemActions({ actions, children = null }) {
  const ordered = [...actions.filter((a) => !a.danger), ...actions.filter((a) => a.danger)]
  return (
    <div className="flex flex-col gap-2" data-testid="item-actions">
      {children}
      {ordered.map((a) => {
        const Icon = ITEM_ACTION_ICONS[a.key]
        return (
          <Button
            key={a.key}
            variant={a.danger ? 'danger' : 'secondary'}
            className="min-h-[36px] w-full"
            disabled={a.disabled}
            title={a.title}
            onClick={a.onSelect}
            data-testid={`item-action-${a.key}`}
          >
            {Icon && <Icon size={14} />}
            {a.label}
          </Button>
        )
      })}
    </div>
  )
}
