// ============================================================================
//  FavoriteStar.jsx — Sık kullanılanlara ekle / çıkar yıldızı (madde 23).
//    <FavoriteStar entityType="document" entityId={doc.id} projectId={pid} />
//  entityType: 'document' | 'requirement' | 'testcase'. Belge başlığına (SpecDocument.jsx) ve
//  madde panelinin başlığına bağlanır; palet ve belge değiştirici aynı depoyu kullanır.
//  `variant="row"`: belgenin "Diğer" listesinde WatchToggle'ın satır biçimiyle aynı yazılı düğme.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { emitNotice } from '../../utils/notify.js'
import { Button, Tooltip } from '../ui/index.js'
import { useActiveProjectId, useFavorites } from './useFavorites.js'

export function StarGlyph({ filled, size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8L12 3.5z" />
    </svg>
  )
}

export default function FavoriteStar({
  entityType,
  entityId,
  projectId,
  code = '',
  title = '',
  className = '',
  size = 15,
  variant = 'icon',
}) {
  const { t } = useLang()
  const activeProjectId = useActiveProjectId()
  const { has, isPending, toggle } = useFavorites()
  const pid = projectId ?? activeProjectId
  if (!entityId || !pid) return null
  const on = has(entityType, entityId)
  const busy = isPending(entityType, entityId)
  const label = busy ? t('ux262.e.favoritePending') : on ? t('fav.remove') : t('fav.add')
  const onClick = () =>
    toggle({ projectId: pid, entityType, entityId, code, title }).catch(() =>
      emitNotice('fav.failed'),
    )
  if (variant === 'row')
    return (
      <Button
        className="min-h-[36px] w-full"
        onClick={onClick}
        loading={busy}
        aria-pressed={on}
        data-testid="favorite-star"
      >
        {!busy && <StarGlyph filled={on} size={14} />}
        {label}
      </Button>
    )
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-pressed={on}
        aria-label={label}
        aria-busy={busy}
        disabled={busy}
        data-testid="favorite-star"
        onClick={onClick}
        className={`ui-focus inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-ui-surface-3 ${
          on ? 'text-ui-warn' : 'text-ui-text-3 hover:text-ui-text'
        } ${className}`}
      >
        {busy ? (
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        ) : (
          <StarGlyph filled={on} size={size} />
        )}
      </button>
    </Tooltip>
  )
}
